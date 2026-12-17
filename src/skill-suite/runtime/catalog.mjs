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
  const catalogPath = path.join(paths.assetsRoot, "catalog.json");
  const legacyIndexPath = path.join(paths.domainsRoot, "index.json");
  let chosenPath = catalogPath;
  let parsed = await readOptionalJson(catalogPath);
  if (!parsed) {
    chosenPath = legacyIndexPath;
    parsed = await readOptionalJson(legacyIndexPath);
  }
  if (!parsed) return { schemaVersion: 1, entries: [] };
  if (parsed.schemaVersion !== 1 || !Array.isArray(parsed.entries)) {
    throw new Error(`Invalid domain index at ${chosenPath}`);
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
  const entry = index.entries.find((item) => item.id === id)
    ?? index.entries.find((item) => item.experimentId === id)
    ?? index.entries.find((item) => item.sdkId === id);
  if (!entry) return null;
  return {
    ...entry,
    absoluteCardPath: entry.cardPath ? path.join(paths.skillRoot, entry.cardPath) : null,
  };
}

function cjkBigrams(text) {
  const runs = text.match(/[\u4e00-\u9fff]+/g) ?? [];
  const grams = new Set();
  for (const run of runs) {
    if (run.length === 1) {
      grams.add(run);
      continue;
    }
    for (let index = 0; index < run.length - 1; index += 1) {
      grams.add(run.slice(index, index + 2));
    }
  }
  return [...grams];
}

export async function searchDomains(paths, query, limit = 8) {
  const index = await loadDomainIndex(paths);
  const normalized = String(query ?? "").trim().toLowerCase();
  if (!normalized) return index.entries.slice(0, limit);
  const tokens = normalized.split(/[\s,，、/|+]+/).filter(Boolean);
  const bigrams = cjkBigrams(normalized);
  const scored = [];
  for (const entry of index.entries) {
    const idLower = String(entry.id ?? "").toLowerCase();
    const expLower = String(entry.experimentId ?? "").toLowerCase();
    const sdkLower = String(entry.sdkId ?? "").toLowerCase();
    const keywords = (entry.keywords ?? []).map((item) => String(item).toLowerCase());
    const modules = (entry.modules ?? []).map((item) => String(item).toLowerCase());
    const primaryHaystack = [
      idLower,
      expLower,
      sdkLower,
      String(entry.domain ?? "").toLowerCase(),
      String(entry.title ?? "").toLowerCase(),
      ...keywords,
      ...modules,
    ].join(" ");
    const fullHaystack = `${primaryHaystack} ${String(entry.summary ?? "").toLowerCase()}`;

    let score = 0;
    if (idLower === normalized || expLower === normalized || sdkLower === normalized) {
      score += 120;
    }
    if (keywords.includes(normalized) || modules.includes(normalized)) {
      score += 80;
    }
    if (primaryHaystack.includes(normalized)) {
      score += 35;
    } else if (fullHaystack.includes(normalized)) {
      score += 20;
    }
    for (const token of tokens) {
      if (keywords.includes(token) || idLower === token || expLower === token) {
        score += 25;
      } else if (primaryHaystack.includes(token)) {
        score += 10;
      } else if (fullHaystack.includes(token)) {
        score += 5;
      }
    }
    if (bigrams.length > 0) {
      let gramHits = 0;
      for (const gram of bigrams) {
        if (primaryHaystack.includes(gram)) gramHits += 2;
        else if (fullHaystack.includes(gram)) gramHits += 1;
      }
      score += Math.min(24, gramHits * 3);
    }
    if (score > 0) {
      if (entry.experimentId) score += 10;
      if (entry.cardPath) score += 6;
      if (entry.actions?.verify === "cli_verify") score += 4;
      scored.push({ score, entry });
    }
  }
  scored.sort((a, b) => b.score - a.score || a.entry.id.localeCompare(b.entry.id));
  return scored.slice(0, limit).map((item) => item.entry);
}

export async function findEnvSpec(paths, id) {
  const manifest = await loadEnvManifest(paths);
  return Object.hasOwn(manifest.environments, id) ? manifest.environments[id] : null;
}
