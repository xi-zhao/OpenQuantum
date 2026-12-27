import fs from "node:fs/promises";
import path from "node:path";
import { parse } from "yaml";
import { readSdkLibraries } from "../../lib/sdk-access.mjs";
import { parseSkillFrontmatter } from "./openai-yaml.mjs";

const EXPERIMENT_FOR_CAPABILITY = Object.freeze({
  "quantum-ground-state": "qgs",
  "quantum-circuit-verification": "qcec",
  "qec-memory-experiment": "qec-memory",
  "quantum-information-audit": "density-matrix",
});

const CLI_RUN_CAPABILITIES = new Set([
  "quantum-ground-state",
  "quantum-circuit-verification",
  "qec-memory-experiment",
]);

const CLI_VERIFY_CAPABILITIES = new Set([
  "quantum-ground-state",
  "quantum-circuit-verification",
  "qec-memory-experiment",
  "quantum-information-audit",
]);

const DEFAULT_BUNDLED_ENV_IDS = Object.freeze([
  "quantum-circuit-verification",
  "qec-memory-experiment",
]);

const EXCLUDED_LEGACY_SKILLS = new Set(["platform-diagnostics"]);

const CREDENTIAL_CAPABILITIES = new Set([
  "qiskit-ibm-runtime",
  "qiskit-ibm-transpiler",
  "qpanda-runtime",
  "quantum-hardware",
  "oqc-cloud",
  "fieldqkit-hardware",
  "quantuminspire-cloud",
  "pasqal-experiments",
  "superstaq-compilation",
  "qctrl-workbench",
  "classiq-synthesis",
  "aqt-workbench",
]);

// Independent factual summaries for tool/MCP-only capabilities (no SKILL.md)
// and GPL-3.0-only upstream wrappers (never copy upstream GPL text).
const INDEPENDENT_SUMMARIES = Object.freeze({
  "mitiq-error-mitigation": "Error mitigation reference (ZNE, PEC, CDR, REM) for comparing bias, variance, and sampling overhead under local noise models.",
  "quantum-practices": "Quantum research engineering best practices, convention checks, and reproducibility guidance.",
  "quantum-learning": "Interactive quantum computing teaching workflows and structured concept explanations.",
  "qiskit-ibm-runtime": "IBM Quantum Runtime cloud backend discovery, calibration inspection, and Estimator/Sampler job workflow (requires IBM credentials; disabled by default).",
  "qiskit-ibm-transpiler": "IBM Quantum AI transpiler routing and Clifford/linear/Pauli synthesis workflow (requires IBM credentials; disabled by default).",
  "qiskit-gym": "Reinforcement-learning circuit synthesis environments for permutations, linear functions, and Clifford circuits (opt-in external service).",
  "qpanda-runtime": "Origin Quantum QPanda cloud task and backend workflow (requires user credentials; disabled by default).",
  "quantum-hardware": "Multi-vendor quantum hardware catalog, device calibration history, and job submission adapter (requires user credentials; disabled by default).",
  "metriq-data": "Quantum computing benchmark dataset lookup from Metriq community submissions.",
});

const LICENSE_NOTES = Object.freeze({
  "mitiq-error-mitigation": "Upstream wrapper in source repo is GPL-3.0-only; metadata entry only, no GPL code or text bundled.",
});

const DOMAIN_BILINGUAL_KEYWORDS = Object.freeze({
  qec: ["量子纠错", "纠错", "稳定子", "解码", "error-correction"],
  circuit: ["量子电路", "量子线路", "编译", "路由", "模拟", "circuit"],
  variational: ["变分算法", "哈密顿量", "基态", "激发态", "梯度", "variational"],
  chemistry: ["量子化学", "分子", "费米子", "张量网络", "多体", "chemistry"],
  dynamics: ["量子动力学", "脉冲", "测控", "开放量子系统", "中性原子", "光学", "dynamics"],
  optimization: ["组合优化", "退火", "量子机器学习", "optimization", "qml"],
  hardware: ["量子硬件", "量子云", "真机后端", "hardware", "cloud"],
  audit: ["审计", "验证", "形式化", "密度矩阵", "表征", "误差缓解", "audit"],
  general: ["通用", "工作流", "选型", "原生sdk", "workflow"],
});

const CAPABILITY_EXTRA_KEYWORDS = Object.freeze({
  "quantum-ground-state": ["基态", "基态能量", "量子基态", "vqe", "pauli", "hamiltonian", "qgs", "二量子位"],
  "quantum-circuit-verification": ["电路等价", "线路等价", "等价验证", "全局相位", "qcec", "openqasm", "mqt"],
  "qec-memory-experiment": ["表面码", "旋转表面码", "表面码存储", "逻辑错误率", "阈值", "stim", "pymatching", "mwpm", "qec-memory"],
  "quantum-information-audit": ["密度矩阵", "纠缠", "部分转置", "负性", "negativity", "纯度", "purity", "ppt", "toqito", "density-matrix", "量子信息审计"],
  "pulser-dynamics": ["里德堡", "中性原子", "光镊", "脉冲动力学", "pulser", "qutip", "rydberg", "c6"],
  "bloqade-analog": ["里德堡", "中性原子", "模拟量子计算", "bloqade", "quera"],
  "lean-physics": ["形式化证明", "形式化验证", "定理证明", "lean", "lean4", "mathlib", "physlib", "公理审计"],
  "mitiq-error-mitigation": ["误差缓解", "噪声缓解", "zne", "pec", "cdr", "rem", "mitiq"],
  "pyzx-optimization": ["zx演算", "线路优化", "t门优化", "clifford+t", "pyzx"],
  "quantum-molecular-dmrg": ["dmrg", "分子基态", "张量网络", "量子化学", "pyscf", "quimb"],
  "tenpy-ground-state": ["dmrg", "自旋链", "基态", "张量网络", "tenpy"],
  "hamiltonian-simulation": ["哈密顿量模拟", "时间演化", "trotter", "qdrift"],
  "quantum-qaoa": ["qaoa", "maxcut", "组合优化", "图割"],
  "qpanda-qubo": ["qubo", "组合优化", "qaoa", "本源"],
  "ocean-optimization": ["qubo", "ising", "退火", "dwave", "组合优化"],
  "native-sdk": ["原生sdk", "自定义研究", "python", "julia", "evidence.py"],
});

function classifyDomain(id, description = "") {
  const idLower = id.toLowerCase();
  // Match explicit capability ID patterns first so circuit optimizers mentioning
  // "Clifford+T" in their descriptions are not misclassified as QEC.
  if (/(pyzx|qbraid|qmap|pytket|qsteed|qsyn|staq|superstaq|compact-optimization|classiq-synthesis|qiskit-ibm-transpiler|qiskit-gym|qiskit-circuit-workbench|circuit-verification|ddsim|qualtran|resource-estimation|debugger|qrisp|qlasskit|guppy|braket|cudaq|mimiq|myqlm|pyquil|qcompute|qibo|qsim|qutrunk|spinqit|yao-circuits|catalyst-compilation|hadamard|grover|qft|qpe|shor|simon|discrete-log|hidden-shift|superposition|mottonen|multiplexer|amplitude)/.test(idLower)) {
    return "circuit";
  }
  if (/(qec|surface|chromobius|ldpc|emlint|deltakit|tesseract|pecos|tqec|mwpf|tsim|clifft|quantumclifford|qldpc)/.test(idLower)) {
    return "qec";
  }
  if (/(information-audit|pygsti|randomized-measurements|lean-physics|paulie|mitiq|quairkit|metriq)/.test(idLower)) {
    return "audit";
  }
  if (/(vqe|qaoa|vqd|ground-state|qsp|qsvt|hhl|vqls|aqc|trotter|qdrift|hamiltonian|taylor|lcu|gradient|parameter-shift|finite-difference|spsa|reverse|linear-combination|qfi|openqarp|qcut|cartan|eigensolver|quri-parts|pauli$)/.test(idLower)) {
    return "variational";
  }
  if (/(chem|fermion|pychemiq|openfermion|sqd|slowquant|dmrg|tenpy|symmer|hubbard|ising|mps|tnqs|rcmps|paulistrings|monoprop|qcarchive)/.test(idLower)) {
    return "chemistry";
  }
  if (/(pulser|bloqade|rydberg|pairinteraction|arc-rydberg|dynamiqs|oqupy|tjm|qblox|laboneq|qililab|qua-programs|oqc-qat|qctrl|fatqat|qmclaw|quantumcontrol|josephson|jaxquantum|perceval|lightworks|mrmustard|piquasso|merlin|cvqnn|heat-|advection|glued-trees|simqn|netqasm|quantumsavory)/.test(idLower)) {
    return "dynamics";
  }
  if (/(qubo|ocean|openjij|kaiwu|qpanda-qubo|qcover|kernel|vqnet|qiskit-machine-learning|squlearn|vqc|qcbm|cqlib|pennylane|deepquantum|mindquantum|tensorcircuit)/.test(idLower)) {
    return "optimization";
  }
  if (/(hardware|cloud|fieldqkit|ionq|iqm|aqt|pasqal|quantuminspire|qdmi|alicebob|qoolqit|ibm-runtime|qpanda-runtime)/.test(idLower)) {
    return "hardware";
  }
  if (/(native-sdk|sdk-workbench|sdk-advisor|quantum-algorithms|quantum-guide|quantum-practices|quantum-learning)/.test(idLower)) {
    return "general";
  }
  const text = `${idLower} ${description.toLowerCase()}`;
  if (/(qec|surface code|syndrome|stabilizer)/.test(text)) return "qec";
  if (/(chemistry|fermion|molecule|dmrg)/.test(text)) return "chemistry";
  if (/(photonic|pulse|rydberg|lindblad|control)/.test(text)) return "dynamics";
  if (/(circuit|qasm|transpil|compil)/.test(text)) return "circuit";
  return "general";
}

function buildKeywords({ id, domain, sdk, experimentId, dependencyGroups = [] }) {
  const parts = new Set([
    ...id.split("-").filter((token) => token.length > 1),
    domain,
    ...(experimentId ? [experimentId] : []),
    ...(sdk?.id ? [sdk.id] : []),
    ...(sdk?.modules ?? []).map((item) => item.toLowerCase()),
    ...dependencyGroups.map((item) => item.toLowerCase()),
    ...(DOMAIN_BILINGUAL_KEYWORDS[domain] ?? []),
    ...(CAPABILITY_EXTRA_KEYWORDS[id] ?? []),
  ]);
  return [...parts];
}

function resolveSdkMapping(id, { sdkById, algorithmEntries }) {
  if (id === "quantum-sdk-workbench") {
    return {
      sdkId: null,
      multiSdk: true,
      supportedSdkCount: sdkById.size,
      language: "python/julia/lean",
      modules: [],
      dependencyGroups: [],
    };
  }
  if (id === "pasqal-experiments") {
    const sdk = sdkById.get("pulser-dynamics") ?? null;
    return {
      sdkId: sdk?.id ?? "pulser-dynamics",
      multiSdk: false,
      language: sdk?.language ?? "python",
      modules: sdk?.modules ?? [],
      dependencyGroups: [],
    };
  }
  if (sdkById.has(id)) {
    const sdk = sdkById.get(id);
    return {
      sdkId: sdk.id,
      multiSdk: false,
      language: sdk.language ?? null,
      modules: sdk.modules ?? [],
      dependencyGroups: [],
    };
  }
  if (algorithmEntries.has(id)) {
    const sdk = sdkById.get("quantum-algorithms") ?? null;
    const guide = algorithmEntries.get(id);
    const groups = guide?.dependencyGroups
      ?? (id === "quantum-guide-simulators-pennylane" ? ["pennylane"] : []);
    return {
      sdkId: "quantum-algorithms",
      multiSdk: false,
      language: sdk?.language ?? "python",
      modules: sdk?.modules ?? [],
      dependencyGroups: [...groups],
    };
  }
  return {
    sdkId: null,
    multiSdk: false,
    language: id === "quantum-ground-state" ? "js" : null,
    modules: [],
    dependencyGroups: [],
  };
}

function buildActions({ id, sdkId, multiSdk, hasL3Validator, bundledEnvSet }) {
  const prepare = id === "quantum-ground-state"
    ? "not_required"
    : sdkId && bundledEnvSet.has(sdkId)
      ? "bundled"
      : (sdkId || multiSdk)
        ? "not_bundled"
        : "not_required";
  const compute = CLI_RUN_CAPABILITIES.has(id)
    ? "cli_run"
    : (sdkId || multiSdk)
      ? "native_sdk"
      : "reference_only";
  const verify = CLI_VERIFY_CAPABILITIES.has(id)
    ? "cli_verify"
    : id === "lean-physics"
      ? "lean_formal"
      : hasL3Validator
        ? "independent_script"
        : "none";
  return { discover: true, prepare, compute, verify };
}

export async function projectDomains({
  root,
  contentDomainsDir,
  outputDomainsDir,
  outputCatalogPath,
  commit,
  bundledEnvIds = DEFAULT_BUNDLED_ENV_IDS,
}) {
  const bundledEnvSet = new Set(bundledEnvIds);
  await fs.mkdir(outputDomainsDir, { recursive: true });
  await fs.mkdir(path.dirname(outputCatalogPath), { recursive: true });

  const policy = parse(await fs.readFile(path.join(root, ".agents/capability-packages.yml"), "utf8"));
  const sdkLibraries = await readSdkLibraries(root);
  const sdkById = new Map(sdkLibraries.map((entry) => [entry.id, entry]));
  const algorithms = JSON.parse(
    await fs.readFile(path.join(root, "examples/quantum-algorithms/coverage.json"), "utf8"),
  );
  const algorithmEntries = new Map(algorithms.guides.map((entry) => [entry.skill, entry]));

  const curatedFiles = (await fs.readdir(contentDomainsDir).catch(() => []))
    .filter((file) => file.endsWith(".md"))
    .sort();
  const curatedMap = new Map();
  for (const file of curatedFiles) {
    const id = file.replace(/\.md$/, "");
    const raw = await fs.readFile(path.join(contentDomainsDir, file), "utf8");
    await fs.writeFile(path.join(outputDomainsDir, file), raw, "utf8");
    const titleMatch = raw.match(/^#\s+(.+)$/m);
    curatedMap.set(id, {
      file,
      title: titleMatch ? titleMatch[1].trim() : id,
    });
  }

  const entries = [];
  const emitted = new Set();

  // Emit curated native-sdk general workflow card first if present.
  if (curatedMap.has("native-sdk")) {
    const curated = curatedMap.get("native-sdk");
    entries.push({
      id: "native-sdk",
      domain: "general",
      title: curated.title,
      summary: "General native Python/Julia SDK research workflow with evidence.py and independent verification checks.",
      keywords: buildKeywords({ id: "native-sdk", domain: "general", sdk: null, experimentId: null }),
      cardPath: `domains/${curated.file}`,
      sdkId: null,
      dependencyGroups: [],
      language: "python/julia",
      modules: [],
      experimentId: null,
      actions: {
        discover: true,
        prepare: "not_required",
        compute: "native_sdk",
        verify: "independent_script",
      },
      hasValidator: false,
      requiresCredentials: false,
      licenseNote: null,
      upstreamUrl: `https://github.com/xi-zhao/OpenQuantum/tree/${commit}/.agents/skills/quantum-sdk-workbench`,
    });
    emitted.add("native-sdk");
  }

  // Emit structured metadata for every research capability in capability-packages.yml
  // without projecting dirty legacy SKILL.md bodies or copying GPL derivative text.
  for (const pkg of policy.packages) {
    const id = pkg.id;
    if (emitted.has(id) || EXCLUDED_LEGACY_SKILLS.has(id)) continue;

    const curated = curatedMap.get(id) ?? null;
    const skillPath = path.join(root, ".agents/skills", id, "SKILL.md");
    let hasSkillMd = false;
    let rawDescription = INDEPENDENT_SUMMARIES[id] ?? null;

    if (!rawDescription) {
      try {
        const rawSkill = await fs.readFile(skillPath, "utf8");
        hasSkillMd = true;
        const frontmatter = parseSkillFrontmatter(rawSkill, skillPath);
        rawDescription = String(frontmatter.description ?? pkg.description ?? id)
          .replace(/\s+/g, " ")
          .trim();
      } catch (error) {
        if (error.code !== "ENOENT") throw error;
        rawDescription = String(pkg.description ?? id).replace(/\s+/g, " ").trim();
      }
    } else {
      hasSkillMd = await fs.access(skillPath).then(() => true).catch(() => false);
    }

    const mapping = resolveSdkMapping(id, { sdkById, algorithmEntries });
    const domain = classifyDomain(id, rawDescription);
    const experimentId = EXPERIMENT_FOR_CAPABILITY[id] ?? null;
    const hasL3Validator = pkg.level === "L3";
    const actions = buildActions({
      id,
      sdkId: mapping.sdkId,
      multiSdk: mapping.multiSdk,
      hasL3Validator,
      bundledEnvSet,
    });
    const sdk = mapping.sdkId ? sdkById.get(mapping.sdkId) ?? null : null;

    entries.push({
      id,
      domain,
      title: curated?.title ?? id,
      summary: rawDescription.slice(0, 220),
      keywords: buildKeywords({
        id,
        domain,
        sdk,
        experimentId,
        dependencyGroups: mapping.dependencyGroups,
      }),
      cardPath: curated ? `domains/${curated.file}` : null,
      sdkId: mapping.sdkId,
      ...(mapping.multiSdk ? { multiSdk: true, supportedSdkCount: mapping.supportedSdkCount } : {}),
      dependencyGroups: mapping.dependencyGroups,
      language: mapping.language,
      modules: mapping.modules,
      experimentId,
      actions,
      hasValidator: Boolean(experimentId || hasL3Validator),
      requiresCredentials: CREDENTIAL_CAPABILITIES.has(id),
      licenseNote: LICENSE_NOTES[id] ?? null,
      upstreamUrl: hasSkillMd
        ? `https://github.com/xi-zhao/OpenQuantum/tree/${commit}/.agents/skills/${id}`
        : `https://github.com/xi-zhao/OpenQuantum/blob/${commit}/.agents/capability-packages.yml`,
    });
    emitted.add(id);
  }

  entries.sort((a, b) => {
    const aCurated = a.cardPath ? 0 : 1;
    const bCurated = b.cardPath ? 0 : 1;
    return aCurated - bCurated || a.id.localeCompare(b.id);
  });

  await fs.writeFile(
    outputCatalogPath,
    `${JSON.stringify({ schemaVersion: 1, entries }, null, 2)}\n`,
    "utf8",
  );
  return { count: entries.length, curatedCount: curatedMap.size };
}
