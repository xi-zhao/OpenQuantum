import { lstat, readFile, readdir, realpath, rm, stat } from "node:fs/promises";
import path from "node:path";
import { writeFileAtomic } from "@deepseek-ai/dsh-atomic-write";
import { assertNoLinks, sha256 } from "./desktop-distribution.mjs";

export const DESKTOP_EXTENSIONS = {
  security: ["packages/openquantum-web-security", "harness-web-security"],
  executionBoundary: ["runtime/openquantum/execution-boundary", "harness-execution-boundary"],
  capabilityHost: ["runtime/openquantum/capability-host", "harness-capability-host"],
  branding: ["packages/openquantum-web-branding", "harness-web-branding"],
  capabilities: ["runtime/openquantum/web-capabilities", "harness-web-capabilities"],
  learning: ["runtime/openquantum/web-learning", "harness-web-learning"],
  locales: ["runtime/openquantum/web-locales", "harness-web-locales"],
  updates: ["runtime/openquantum/web-updates", "harness-web-updates"],
};

export const DESKTOP_EXTENSION_RECEIPT = ".openquantum-extensions.json";
export const DESKTOP_EXTENSION_RECEIPT_SCHEMA_VERSION = 2;
export const REQUIRED_EXTENSION_OUTPUTS = Object.freeze([
  "harness-web-learning/client.js",
  "harness-web-locales/client.js",
  "harness-web-capabilities/client.js",
]);

const BUILD_SCRIPT_SOURCES = Object.freeze([
  "scripts/lib/build-learning-client.mjs",
  "scripts/lib/build-locale-client.mjs",
  "scripts/lib/build-capability-client.mjs",
  "scripts/lib/desktop-extension-preparation.mjs",
]);

const SHA256_HEX = /^[a-f0-9]{64}$/;

function isSafeRelativePosix(relativePath) {
  if (typeof relativePath !== "string" || !relativePath || relativePath.includes("\\") || relativePath.includes("\0")) {
    return false;
  }
  if (path.posix.isAbsolute(relativePath) || path.posix.normalize(relativePath) !== relativePath) {
    return false;
  }
  return !relativePath.split("/").some(segment => !segment || segment === "." || segment === "..");
}

async function readProductVersion(projectRoot) {
  const manifestPath = path.join(projectRoot, "package.json");
  const raw = await readFile(manifestPath, "utf8").catch(error => {
    if (error.code === "ENOENT") return null;
    throw error;
  });
  if (raw === null) return null;
  const manifest = JSON.parse(raw);
  return typeof manifest?.version === "string" && manifest.version.length > 0 ? manifest.version : null;
}

async function readEsbuildVersion(projectRoot) {
  const manifestPath = path.join(projectRoot, "node_modules/esbuild/package.json");
  const raw = await readFile(manifestPath, "utf8").catch(error => {
    if (error.code === "ENOENT") return null;
    throw error;
  });
  if (raw === null) return null;
  const manifest = JSON.parse(raw);
  return typeof manifest?.version === "string" && manifest.version.length > 0 ? manifest.version : null;
}

async function visitTree(root, relative, entries, { prefix = "", exclude = new Set() } = {}) {
  const filename = path.join(root, relative);
  const info = await lstat(filename);
  if (info.isSymbolicLink()) throw new Error(`Refusing to reuse an extension link: ${filename}`);
  const entryKey = prefix ? `${prefix}:${relative}` : relative;
  if (info.isDirectory()) {
    entries.push([entryKey, "directory"]);
    for (const name of (await readdir(filename)).sort()) {
      if (exclude.has(name)) continue;
      await visitTree(root, path.posix.join(relative, name), entries, { prefix, exclude });
    }
  } else if (info.isFile()) {
    entries.push([entryKey, info.mode & 0o777, sha256(await readFile(filename))]);
  } else {
    throw new Error(`Unsupported Desktop extension file: ${filename}`);
  }
}

async function hashOptionalFile(projectRoot, relative, entries) {
  const filename = path.join(projectRoot, relative);
  const info = await lstat(filename).catch(error => {
    if (error.code === "ENOENT") return null;
    throw error;
  });
  if (!info) {
    entries.push([relative, "absent"]);
    return;
  }
  if (info.isSymbolicLink()) throw new Error(`Refusing to reuse an extension link: ${filename}`);
  if (!info.isFile()) throw new Error(`Unsupported Desktop extension source: ${filename}`);
  entries.push([relative, info.mode & 0o777, sha256(await readFile(filename))]);
}

export async function computeExtensionSourceDigest(projectRoot) {
  const entries = [];
  for (const relative of ["package.json", "package-lock.json", ...BUILD_SCRIPT_SOURCES]) {
    await hashOptionalFile(projectRoot, relative, entries);
  }
  for (const [source] of Object.values(DESKTOP_EXTENSIONS)) {
    await visitTree(projectRoot, source, entries, { exclude: new Set(["node_modules"]) });
  }
  return sha256(JSON.stringify(entries));
}

async function hashWorkspaceInput(projectRoot, relativePath) {
  if (!isSafeRelativePosix(relativePath)) return null;
  const resolvedRoot = path.resolve(projectRoot);
  const fullPath = path.resolve(resolvedRoot, relativePath);
  if (fullPath !== resolvedRoot && !fullPath.startsWith(`${resolvedRoot}${path.sep}`)) return null;
  const fromNodeModules = relativePath.startsWith("node_modules/");
  const info = await (fromNodeModules ? stat(fullPath) : lstat(fullPath)).catch(error => {
    if (["ENOENT", "ENOTDIR"].includes(error.code)) return null;
    throw error;
  });
  if (!info) return null;
  if (!fromNodeModules && info.isSymbolicLink()) return null;
  if (!info.isFile()) return null;
  return sha256(await readFile(fullPath));
}

async function hashSourceInputs(projectRoot, inputPaths) {
  if (!Array.isArray(inputPaths)) throw new Error("Extension build inputs must be an array");
  const normalized = new Set();
  for (const raw of inputPaths) {
    if (typeof raw !== "string" || !raw) {
      throw new Error("Invalid extension build input path");
    }
    const candidate = path.posix.normalize(raw.replaceAll("\\", "/"));
    if (!isSafeRelativePosix(candidate)) {
      throw new Error(`Unsafe extension build input path: ${raw}`);
    }
    normalized.add(candidate);
  }
  const hashed = [];
  for (const relativePath of [...normalized].sort()) {
    const digest = await hashWorkspaceInput(projectRoot, relativePath);
    if (!digest) throw new Error(`Extension build input could not be verified: ${relativePath}`);
    hashed.push([relativePath, digest]);
  }
  return hashed;
}

async function verifySourceInputs(projectRoot, sourceInputs) {
  if (!Array.isArray(sourceInputs) || sourceInputs.length === 0) return false;
  for (const entry of sourceInputs) {
    if (!Array.isArray(entry) || entry.length !== 2) return false;
    const [relativePath, expectedDigest] = entry;
    if (!isSafeRelativePosix(relativePath) || typeof expectedDigest !== "string" || !SHA256_HEX.test(expectedDigest)) {
      return false;
    }
    const actualDigest = await hashWorkspaceInput(projectRoot, relativePath);
    if (actualDigest !== expectedDigest) return false;
  }
  return true;
}

export async function extensionOutputDigest(extensionRoot, extraOutputs = []) {
  const files = [];
  try {
    for (const [, name] of Object.values(DESKTOP_EXTENSIONS)) {
      await visitTree(extensionRoot, name, files);
    }
    for (const required of REQUIRED_EXTENSION_OUTPUTS) {
      const filename = path.join(extensionRoot, required);
      const info = await lstat(filename);
      if (info.isSymbolicLink()) throw new Error(`Refusing to reuse an extension link: ${filename}`);
      if (!info.isFile() || info.size === 0) return null;
    }
    for (const extra of extraOutputs) {
      for (const name of extra.names) {
        await visitTree(extra.root, name, files, { prefix: extra.label });
      }
    }
  } catch (error) {
    if (["ENOENT", "ENOTDIR"].includes(error.code)) return null;
    throw error;
  }
  return sha256(JSON.stringify(files));
}

/** Plan deterministic content-hash reuse for materialized Harness extensions.
 * Installed Desktop launches supply a verified distribution manifest digest;
 * workspace/dev launches compute a deterministic digest over extension sources,
 * product/build metadata, and esbuild's exact transitive input graph.
 */
export async function planDesktopExtensions({
  harnessHome,
  projectRoot,
  profileName = "desktop",
  extensionRoot = path.join(harnessHome, ".openquantum-extensions"),
  receiptPath = path.join(harnessHome, DESKTOP_EXTENSION_RECEIPT),
  extraOutputs = [],
  sourceDigest,
  force = false,
}) {
  await assertNoLinks(receiptPath);
  const productVersion = await readProductVersion(projectRoot);
  const esbuildVersion = await readEsbuildVersion(projectRoot);
  const sourceMode = sourceDigest ? "distribution" : "workspace";
  const effectiveSourceDigest = sourceDigest || await computeExtensionSourceDigest(projectRoot);
  const dependencies = await realpath(path.join(projectRoot, "node_modules")).catch(error => {
    if (error.code === "ENOENT") return null;
    throw error;
  });
  const identity = sha256(JSON.stringify({
    schemaVersion: DESKTOP_EXTENSION_RECEIPT_SCHEMA_VERSION,
    profileName,
    productVersion,
    sourceMode,
    sourceDigest: effectiveSourceDigest,
    projectRoot: path.resolve(projectRoot),
    extensionRoot: path.resolve(extensionRoot),
    dependencies,
    esbuildVersion,
    executable: process.execPath,
    node: process.version,
    platform: process.platform,
    arch: process.arch,
  }));
  let reused = false;
  if (!force) {
    const receipt = await readFile(receiptPath, "utf8").then(JSON.parse).catch(error => {
      if (error.code === "ENOENT" || error instanceof SyntaxError) return null;
      throw error;
    });
    const receiptValid = Boolean(
      receipt && typeof receipt === "object" && !Array.isArray(receipt)
      && receipt.schemaVersion === DESKTOP_EXTENSION_RECEIPT_SCHEMA_VERSION
      && receipt.profileName === profileName
      && receipt.productVersion === productVersion
      && receipt.sourceMode === sourceMode
      && receipt.identity === identity
      && typeof receipt.outputDigest === "string" && SHA256_HEX.test(receipt.outputDigest),
    );
    if (receiptValid && (sourceMode === "distribution" || await verifySourceInputs(projectRoot, receipt.sourceInputs))) {
      reused = await extensionOutputDigest(extensionRoot, extraOutputs) === receipt.outputDigest;
    }
  }
  return {
    reused,
    receiptPath,
    identity,
    sourceMode,
    productVersion,
    profileName,
    async invalidate() { await rm(receiptPath, { force: true }); },
    async complete({ sourceInputs = [] } = {}) {
      if (reused) return;
      const outputDigest = await extensionOutputDigest(extensionRoot, extraOutputs);
      if (!outputDigest) throw new Error("Desktop extensions are incomplete after preparation");
      let hashedInputs;
      if (sourceMode === "workspace") {
        hashedInputs = await hashSourceInputs(projectRoot, sourceInputs);
        if (hashedInputs.length === 0) throw new Error("Desktop extension build inputs were not recorded");
      }
      const payload = {
        schemaVersion: DESKTOP_EXTENSION_RECEIPT_SCHEMA_VERSION,
        profileName,
        productVersion,
        sourceMode,
        identity,
        ...(hashedInputs ? { sourceInputs: hashedInputs } : {}),
        outputDigest,
      };
      await writeFileAtomic(receiptPath, `${JSON.stringify(payload, null, 2)}\n`, { mode: 0o600, dirMode: 0o700 });
    },
  };
}
