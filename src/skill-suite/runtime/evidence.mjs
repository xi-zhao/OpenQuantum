import { createHash, randomBytes } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";

export const MAX_STDOUT_BYTES = 16 * 1024;

export function sha256Hex(value) {
  return createHash("sha256").update(value).digest("hex");
}

export function canonicalJson(value) {
  return `${JSON.stringify(value, null, 2)}\n`;
}

export async function writeFileAtomic(filePath, content) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const tempPath = `${filePath}.${process.pid}.${randomBytes(4).toString("hex")}.tmp`;
  await fs.writeFile(tempPath, content, "utf8");
  await fs.rename(tempPath, filePath);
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

export async function writeVerificationOutput({ outDir, verificationOutput }) {
  const target = path.join(path.resolve(outDir), "evidence", "observations.json");
  await writeFileAtomic(target, canonicalJson(verificationOutput));
  return target;
}

export function buildVerifyOutput({
  experiment,
  requestSha256,
  factsSha256,
  claim,
  observations,
  independentReferenceUsed,
  limitations = [],
}) {
  const hasFail = observations.some((item) => item.status === "fail");
  const hasWarn = observations.some((item) => item.status === "warn");
  const status = hasFail
    ? "has_failures"
    : hasWarn
      ? "has_warnings"
      : !independentReferenceUsed
        ? "incomplete"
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
      observations,
    },
    scientificAcceptance: "not_evaluated",
    acceptanceNote: "Standalone CLI verification produces independent observations only; Harness Result Package v1.1 provenance is not evaluated.",
    limitations,
  };
}

export function verificationExitCode(verifyOutput) {
  if (verifyOutput.verification.status === "has_failures") return 2;
  if (!verifyOutput.verification.independentReferenceUsed || verifyOutput.verification.status === "incomplete") return 3;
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
