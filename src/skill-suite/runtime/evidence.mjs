import { createHash, randomBytes } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";

export const MAX_STDOUT_BYTES = 16 * 1024;

export function sha256Hex(value) {
  return createHash("sha256").update(value).digest("hex");
}

function sortKeysDeep(value) {
  if (Array.isArray(value)) {
    return value.map(sortKeysDeep);
  }
  if (value && typeof value === "object") {
    const out = {};
    for (const key of Object.keys(value).sort()) {
      const child = value[key];
      if (child !== undefined) {
        out[key] = sortKeysDeep(child);
      }
    }
    return out;
  }
  return value;
}

export function canonicalJson(value) {
  return `${JSON.stringify(sortKeysDeep(value), null, 2)}\n`;
}

export async function writeFileAtomic(filePath, content) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const tempPath = `${filePath}.${process.pid}.${randomBytes(4).toString("hex")}.tmp`;
  await fs.writeFile(tempPath, content, "utf8");
  await fs.rename(tempPath, filePath);
}

async function fileExists(filePath) {
  try {
    await fs.access(filePath);
    return true;
  } catch (error) {
    if (error.code === "ENOENT") return false;
    throw error;
  }
}

export async function writeExperimentRun({
  outDir,
  experimentId,
  request,
  environment,
  facts,
  summary,
}) {
  const resolvedOut = path.resolve(outDir);
  if (
    await fileExists(path.join(resolvedOut, "results", "facts.json"))
    || await fileExists(path.join(resolvedOut, "evidence", "observations.json"))
    || await fileExists(path.join(resolvedOut, "summary.json"))
  ) {
    throw new Error(`Refusing to overwrite existing experiment directory "${resolvedOut}". Pass a fresh --out directory.`);
  }

  const requestText = canonicalJson(request);
  const environmentText = canonicalJson(environment);
  const factsText = canonicalJson(facts);
  const requestSha256 = sha256Hex(requestText);
  const environmentSha256 = sha256Hex(environmentText);
  const factsSha256 = sha256Hex(factsText);

  await writeFileAtomic(path.join(resolvedOut, "request.json"), requestText);
  await writeFileAtomic(path.join(resolvedOut, "environment.json"), environmentText);
  await writeFileAtomic(path.join(resolvedOut, "results", "facts.json"), factsText);

  const checksums = [
    `${requestSha256}  request.json`,
    `${environmentSha256}  environment.json`,
    `${factsSha256}  results/facts.json`,
  ].join("\n") + "\n";
  await writeFileAtomic(path.join(resolvedOut, "evidence", "checksums.sha256"), checksums);

  const fullSummary = {
    schemaVersion: 1,
    experiment: experimentId,
    execution: "completed",
    outDir: resolvedOut,
    requestSha256,
    factsSha256,
    files: {
      request: path.join(resolvedOut, "request.json"),
      environment: path.join(resolvedOut, "environment.json"),
      facts: path.join(resolvedOut, "results", "facts.json"),
      checksums: path.join(resolvedOut, "evidence", "checksums.sha256"),
    },
    summary,
    scientificAcceptance: "not_evaluated",
  };
  await writeFileAtomic(path.join(resolvedOut, "summary.json"), canonicalJson(fullSummary));
  return fullSummary;
}

export async function writeVerificationOutput({ targetPath, verificationOutput }) {
  const resolved = path.resolve(targetPath);
  if (await fileExists(resolved)) {
    throw new Error(`Refusing to overwrite existing verification output "${resolved}". Pass a new --verification-out path.`);
  }
  await writeFileAtomic(resolved, canonicalJson(verificationOutput));
  return resolved;
}

export async function verifyRunDirectoryIntegrity({
  outDir,
  experimentId,
  externalRequestSha256,
  factsSha256,
}) {
  const resolvedOut = path.resolve(outDir);
  const issues = [];

  const checksumsPath = path.join(resolvedOut, "evidence", "checksums.sha256");
  let checksumsRaw = null;
  try {
    checksumsRaw = await fs.readFile(checksumsPath, "utf8");
  } catch {
    issues.push("Missing evidence/checksums.sha256");
  }

  const expectedFiles = ["request.json", "environment.json", "results/facts.json"];
  const recorded = new Map();
  if (checksumsRaw !== null) {
    for (const line of checksumsRaw.split(/\r?\n/)) {
      if (!line.trim()) continue;
      const match = line.match(/^([a-f0-9]{64})\s{2}(.+)$/);
      if (!match) {
        issues.push(`Malformed checksum line: ${line}`);
        continue;
      }
      recorded.set(match[2], match[1]);
    }
    for (const rel of expectedFiles) {
      if (!recorded.has(rel)) {
        issues.push(`checksums.sha256 missing required entry ${rel}`);
        continue;
      }
      const full = path.join(resolvedOut, rel);
      try {
        const bytes = await fs.readFile(full);
        const actual = sha256Hex(bytes);
        if (actual !== recorded.get(rel)) {
          issues.push(`Digest mismatch for ${rel}: expected ${recorded.get(rel)}, got ${actual}`);
        }
      } catch {
        issues.push(`Missing artifact file ${rel}`);
      }
    }
  }

  try {
    const storedRequest = JSON.parse(await fs.readFile(path.join(resolvedOut, "request.json"), "utf8"));
    const storedReqSha = sha256Hex(canonicalJson(storedRequest));
    if (storedReqSha !== externalRequestSha256) {
      issues.push("Stored request.json does not match external --request canonical SHA-256");
    }
  } catch {
    issues.push("Invalid or missing request.json");
  }

  try {
    const storedSummary = JSON.parse(await fs.readFile(path.join(resolvedOut, "summary.json"), "utf8"));
    if (storedSummary.experiment !== experimentId) {
      issues.push(`summary.json experiment "${storedSummary.experiment}" does not match "${experimentId}"`);
    }
    if (storedSummary.requestSha256 !== externalRequestSha256) {
      issues.push("summary.json requestSha256 does not match external --request");
    }
    if (storedSummary.factsSha256 !== factsSha256) {
      issues.push("summary.json factsSha256 does not match results/facts.json");
    }
  } catch {
    issues.push("Invalid or missing summary.json");
  }

  return {
    id: "directory.integrity",
    status: issues.length === 0 ? "pass" : "fail",
    detail: issues.length === 0
      ? "Run directory checksums, request.json, environment.json, summary.json, and results/facts.json are consistent."
      : issues.join("; "),
  };
}

export function buildVerifyOutput({
  experiment,
  requestSha256,
  factsSha256,
  claim,
  observations,
  independentReferenceUsed,
  requiredChecks = [],
  limitations = [],
}) {
  const byId = new Map(observations.map((item) => [item.id, item]));
  const missingRequired = requiredChecks.filter((id) => {
    const found = byId.get(id);
    return !found || found.status === "not_checked";
  });
  const hasFail = observations.some((item) => item.status === "fail");
  const hasWarn = observations.some((item) => item.status === "warn");
  const status = hasFail
    ? "has_failures"
    : !independentReferenceUsed || missingRequired.length > 0
      ? "incomplete"
      : hasWarn
        ? "has_warnings"
        : "all_checked_passed";

  return {
    schemaVersion: 1,
    experiment,
    execution: "completed",
    requestSha256,
    factsSha256,
    claim,
    verification: {
      status,
      independentReferenceUsed: Boolean(independentReferenceUsed),
      ...(missingRequired.length > 0 ? { missingRequiredChecks: missingRequired } : {}),
      observations,
    },
    scientificAcceptance: "not_evaluated",
    acceptanceNote: "Standalone CLI verification produces independent observations only; Harness Result Package v1.1 provenance is not evaluated.",
    limitations,
  };
}

export function verificationExitCode(verifyOutput) {
  const status = verifyOutput.verification.status;
  if (status === "has_failures") return 2;
  if (!verifyOutput.verification.independentReferenceUsed || status === "incomplete" || status === "has_warnings") return 3;
  return 0;
}

export function boundedStdoutJson(payload, maxBytes = MAX_STDOUT_BYTES) {
  const text = `${JSON.stringify(payload, null, 2)}\n`;
  if (Buffer.byteLength(text, "utf8") <= maxBytes) return text;

  if (Array.isArray(payload.matches)) {
    const trimmed = [...payload.matches];
    while (trimmed.length > 0) {
      trimmed.pop();
      const candidate = `${JSON.stringify({
        schemaVersion: payload.schemaVersion ?? 1,
        query: payload.query ?? "",
        matches: trimmed,
        totalMatches: payload.matches.length,
        truncatedForStdout: true,
        note: "Matches trimmed to stay within the 16 KiB stdout budget; narrow --search or pass a smaller --limit.",
      }, null, 2)}\n`;
      if (Buffer.byteLength(candidate, "utf8") <= maxBytes) return candidate;
    }
  }

  const compact = {
    schemaVersion: payload.schemaVersion ?? 1,
    experiment: payload.experiment ?? null,
    execution: payload.execution ?? null,
    outDir: payload.outDir ?? null,
    requestSha256: payload.requestSha256 ?? null,
    factsSha256: payload.factsSha256 ?? null,
    claim: payload.claim ? { type: payload.claim.type ?? null, verdict: payload.claim.verdict ?? null } : undefined,
    verification: payload.verification ? {
      status: payload.verification.status,
      independentReferenceUsed: payload.verification.independentReferenceUsed,
      observations: payload.verification.observations.map((item) => ({
        id: item.id,
        status: item.status,
      })),
    } : undefined,
    files: payload.files ?? undefined,
    observationsPath: payload.observationsPath ?? undefined,
    scientificAcceptance: payload.scientificAcceptance ?? "not_evaluated",
    truncatedForStdout: true,
    note: payload.outDir || payload.observationsPath
      ? "Full evidence was written to disk; stdout was truncated to stay within the 16 KiB context budget."
      : "Output was truncated to stay within the 16 KiB context budget.",
  };
  const compactText = `${JSON.stringify(compact, null, 2)}\n`;
  if (Buffer.byteLength(compactText, "utf8") <= maxBytes) return compactText;

  const minimal = `${JSON.stringify({
    schemaVersion: payload.schemaVersion ?? 1,
    experiment: payload.experiment ?? null,
    verificationStatus: payload.verification?.status ?? null,
    scientificAcceptance: payload.scientificAcceptance ?? "not_evaluated",
    truncatedForStdout: true,
  }, null, 2)}\n`;
  return minimal;
}
