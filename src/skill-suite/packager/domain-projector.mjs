import fs from "node:fs/promises";
import path from "node:path";
import { parse } from "yaml";
import { readSdkLibraries } from "../../lib/sdk-access.mjs";
import { parseSkillFrontmatter } from "./openai-yaml.mjs";

const EXPERIMENT_FOR_CAPABILITY = Object.freeze({
  "quantum-ground-state": "qgs",
  "quantum-circuit-verification": "qcec",
  "qec-memory-experiment": "qec-memory",
});

const EXCLUDED_LEGACY_SKILLS = new Set(["platform-diagnostics"]);

const FORBIDDEN_HOST_REPLACEMENTS = [
  [/`mcp__[a-z0-9_]+`/gi, "`oq.mjs`"],
  [/\bmcp__[a-z0-9_]+\b/gi, "`oq.mjs`"],
  [/`(?:find_openquantum_skills|prepare_openquantum_skill|execute_openquantum_tool|open_openquantum_settings)`/g, "`oq.mjs`"],
  [/\b(?:find_openquantum_skills|prepare_openquantum_skill|execute_openquantum_tool|open_openquantum_settings)\b/g, "`oq.mjs`"],
  [/Desktop\s*执行约定/g, "OpenQuantum mode 执行约定"],
  [/`node\s+scripts\/(?:setup-[a-z0-9-]+|sdk-access)\.mjs[^`]*`/g, "`oq.mjs prepare` / `oq.mjs inspect`"],
  [/\bnode\s+scripts\/(?:setup-[a-z0-9-]+|sdk-access)\.mjs\b/g, "`oq.mjs`"],
  [/`npm\s+run\s+capability:[a-z0-9:-]+`/g, "`oq.mjs prepare`"],
  [/\bnpm\s+run\s+capability:[a-z0-9:-]+\b/g, "`oq.mjs prepare`"],
  [/Harness\s+MCP\s+Client/g, "独立本地 CLI（`oq.mjs`）"],
];

function classifyDomain(id, description = "") {
  const text = `${id} ${description}`.toLowerCase();
  if (/(qec|surface|chromobius|ldpc|emlint|deltakit|tesseract|pecos|tqec|mwpf|tsim|stabilizer|clifford)/.test(text)) return "qec";
  if (/(circuit|qasm|qcec|qmap|pytket|pyzx|qbraid|qsteed|qsyn|staq|ddsim|qualtran|resource|debugger|qrisp|qlasskit|guppy|braket|cudaq|mimiq|myqlm|pyquil|qcompute|qibo|qsim|qutrunk|spinqit|yao|hadamard|grover|qft|qpe|shor|simon|discrete-log|hidden-shift|superposition|mottonen|multiplexer|amplitude)/.test(text)) return "circuit";
  if (/(vqe|qaoa|vqd|ground-state|qsp|qsvt|hhl|vqls|aqc|trotter|qdrift|hamiltonian|taylor|lcu|gradient|parameter-shift|finite-difference|spsa|reverse|linear-combination|qfi|flow-vqe|openqarp|qcut|compact|cartan|eigensolver)/.test(text)) return "variational";
  if (/(chem|fermion|pychemiq|openfermion|sqd|slowquant|dmrg|tenpy|symmer|hubbard|ising|mps|tnqs|rcmps|paulistrings|monoprop|qcarchive|qdk-chemistry)/.test(text)) return "chemistry";
  if (/(pulser|bloqade|rydberg|pairinteraction|arc-rydberg|dynamiqs|oqupy|tjm|qblox|laboneq|qililab|qua-programs|oqc-qat|qctrl|fatqat|qmclaw|quantumcontrol|josephson|jaxquantum|perceval|lightworks|mrmustard|piquasso|merlin|cvqnn|photonic|optics|heat-|advection|glued-trees|simqn|netqasm|quantumsavory)/.test(text)) return "dynamics";
  if (/(qubo|ocean|openjij|kaiwu|qpanda|qcover|qml|kernel|vqnet|qiskit-machine-learning|squlearn|vqc|qcbm|cqlib|pennylane|deepquantum|mindquantum|tensorcircuit)/.test(text)) return "optimization";
  if (/(hardware|cloud|fieldqkit|ionq|iqm|aqt|oqc-cloud|pasqal|superstaq|quantuminspire|qdmi|alicebob|classiq|qoolqit)/.test(text)) return "hardware";
  if (/(audit|information-audit|pygsti|randomized-measurements|lean-physics|paulie)/.test(text)) return "audit";
  return "general";
}

function stripFrontmatter(markdown) {
  return markdown.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, "");
}

function sanitizeDomainBody(rawBody, capabilityId, commit) {
  let body = stripFrontmatter(rawBody);
  // Rewrite repository-relative markdown links to pinned source URLs so no
  // link ever escapes the installed skill root.
  body = body.replace(/\]\(([^\s)]+)\)/g, (match, href) => {
    if (/^(?:[a-z]+:|#)/i.test(href)) return match;
    const normalized = path.posix.normalize(path.posix.join(".agents/skills", capabilityId, href));
    if (normalized.startsWith("../")) {
      return `](https://github.com/xi-zhao/OpenQuantum/tree/${commit})`;
    }
    return `](https://github.com/xi-zhao/OpenQuantum/blob/${commit}/${normalized})`;
  });
  for (const [pattern, replacement] of FORBIDDEN_HOST_REPLACEMENTS) {
    body = body.replace(pattern, replacement);
  }
  return body.trim();
}

function keywordsFor(id, domain, sdk) {
  const parts = new Set([
    ...id.split("-").filter((token) => token.length > 1),
    domain,
    ...(sdk?.modules ?? []).map((item) => item.toLowerCase()),
  ]);
  return [...parts].slice(0, 12);
}

export async function projectDomains({ root, contentDomainsDir, outputDomainsDir, commit }) {
  await fs.mkdir(outputDomainsDir, { recursive: true });
  const policy = parse(await fs.readFile(path.join(root, ".agents/capability-packages.yml"), "utf8"));
  const sdkLibraries = await readSdkLibraries(root);
  const sdkById = new Map(sdkLibraries.map((entry) => [entry.id, entry]));

  const curatedFiles = (await fs.readdir(contentDomainsDir).catch(() => []))
    .filter((file) => file.endsWith(".md"))
    .sort();
  const curatedIds = new Set(curatedFiles.map((file) => file.replace(/\.md$/, "")));

  const entries = [];
  const emitted = new Set();

  for (const file of curatedFiles) {
    const id = file.replace(/\.md$/, "");
    const raw = await fs.readFile(path.join(contentDomainsDir, file), "utf8");
    await fs.writeFile(path.join(outputDomainsDir, file), raw, "utf8");
    const sdk = sdkById.get(id) ?? null;
    const titleMatch = raw.match(/^#\s+(.+)$/m);
    const title = titleMatch ? titleMatch[1].trim() : id;
    const pkg = policy.packages.find((item) => item.id === id) ?? null;
    const domain = id === "native-sdk" ? "general" : classifyDomain(id, title);
    entries.push({
      id,
      domain,
      title,
      summary: id === "native-sdk"
        ? "General native Python/Julia SDK research workflow with evidence.py and independent checks."
        : (pkg?.description ?? title).slice(0, 160),
      keywords: keywordsFor(id, domain, sdk),
      cardPath: `domains/${file}`,
      sdkId: sdk?.id ?? null,
      language: id === "quantum-ground-state" ? "js" : (sdk?.language ?? null),
      experimentId: EXPERIMENT_FOR_CAPABILITY[id] ?? null,
      hasValidator: Boolean(EXPERIMENT_FOR_CAPABILITY[id] || pkg?.level === "L3"),
    });
    emitted.add(id);
  }

  for (const pkg of policy.packages) {
    const id = pkg.id;
    if (emitted.has(id) || EXCLUDED_LEGACY_SKILLS.has(id)) continue;
    const skillPath = path.join(root, ".agents/skills", id, "SKILL.md");
    let rawSkill;
    try {
      rawSkill = await fs.readFile(skillPath, "utf8");
    } catch (error) {
      if (error.code === "ENOENT") continue;
      throw error;
    }
    const frontmatter = parseSkillFrontmatter(rawSkill, skillPath);
    const description = String(frontmatter.description ?? pkg.description ?? id).replace(/\s+/g, " ").trim();
    const sdk = sdkById.get(id) ?? null;
    const domain = classifyDomain(id, description);
    const cleanedBody = sanitizeDomainBody(rawSkill, id, commit);
    const header = [
      `# Domain Reference: ${id}`,
      "",
      `- **Domain**: \`${domain}\``,
      `- **SDK ID**: ${sdk ? `\`${sdk.id}\` (${sdk.language})` : "none (reference or workflow)"}`,
      ...(sdk?.modules?.length ? [`- **Modules**: ${sdk.modules.map((m) => `\`${m}\``).join(", ")}`] : []),
      "- **Usage**: Apply under `openquantum-mode`; run `oq.mjs inspect` before preparing any locked environment. Never claim scientific acceptance from execution alone.",
      "",
      "---",
      "",
    ].join("\n");
    const cardFile = `${id}.md`;
    await fs.writeFile(path.join(outputDomainsDir, cardFile), `${header}${cleanedBody}\n`, "utf8");
    entries.push({
      id,
      domain,
      title: id,
      summary: description.slice(0, 160),
      keywords: keywordsFor(id, domain, sdk),
      cardPath: `domains/${cardFile}`,
      sdkId: sdk?.id ?? null,
      language: sdk?.language ?? null,
      experimentId: EXPERIMENT_FOR_CAPABILITY[id] ?? null,
      hasValidator: pkg.level === "L3",
    });
    emitted.add(id);
  }

  entries.sort((a, b) => {
    const aCurated = curatedIds.has(a.id) ? 0 : 1;
    const bCurated = curatedIds.has(b.id) ? 0 : 1;
    return aCurated - bCurated || a.id.localeCompare(b.id);
  });

  await fs.writeFile(
    path.join(outputDomainsDir, "index.json"),
    `${JSON.stringify({ schemaVersion: 1, entries }, null, 2)}\n`,
    "utf8",
  );
  return { count: entries.length, curatedCount: curatedIds.size };
}
