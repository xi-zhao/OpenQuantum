import fs from "node:fs/promises";
import path from "node:path";

async function readOptionalJson(filePath) {
  try {
    return JSON.parse(await fs.readFile(filePath, "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
}

export async function loadDomainIndex(paths) {
  const indexPath = path.join(paths.domainsRoot, "index.json");
  const parsed = await readOptionalJson(indexPath);
  if (!parsed) return { schemaVersion: 1, entries: [] };
  if (parsed.schemaVersion !== 1 || !Array.isArray(parsed.entries)) {
    throw new Error(`Invalid domain index at ${indexPath}`);
  }
  return parsed;
}

export async function loadEnvManifest(paths) {
  const manifestPath = path.join(paths.assetsRoot, "envs", "manifest.json");
  const parsed = await readOptionalJson(manifestPath);
  if (!parsed) return { schemaVersion: 1, environments: {} };
  if (parsed.schemaVersion !== 1 || !parsed.environments || typeof parsed.environments !== "object") {
    throw new Error(`Invalid environment manifest at ${manifestPath}`);
  }
  return parsed;
}

export async function findDomainEntry(paths, id) {
  const index = await loadDomainIndex(paths);
  const entry = index.entries.find(
    (item) => item.id === id || item.sdkId === id || item.experimentId === id,
  );
  if (!entry) return null;
  return {
    ...entry,
    absoluteCardPath: path.join(paths.skillRoot, entry.cardPath),
  };
}

export async function searchDomains(paths, query, limit = 8) {
  const index = await loadDomainIndex(paths);
  const normalized = String(query ?? "").trim().toLowerCase();
  if (!normalized) return index.entries.slice(0, limit);
  const tokens = normalized.split(/\s+/).filter(Boolean);
  const scored = [];
  for (const entry of index.entries) {
    const haystack = [
      entry.id,
      entry.domain,
      entry.title,
      entry.summary,
      entry.sdkId ?? "",
      entry.experimentId ?? "",
      ...(entry.keywords ?? []),
    ].join(" ").toLowerCase();
    let score = 0;
    if (entry.id.toLowerCase() === normalized || entry.experimentId?.toLowerCase() === normalized) score += 100;
    if (haystack.includes(normalized)) score += 20;
    for (const token of tokens) {
      if (haystack.includes(token)) score += 5;
    }
    if (score > 0) scored.push({ score, entry });
  }
  scored.sort((a, b) => b.score - a.score || a.entry.id.localeCompare(b.entry.id));
  return scored.slice(0, limit).map((item) => item.entry);
}

export async function findEnvSpec(paths, id) {
  const manifest = await loadEnvManifest(paths);
  return Object.hasOwn(manifest.environments, id) ? manifest.environments[id] : null;
}
