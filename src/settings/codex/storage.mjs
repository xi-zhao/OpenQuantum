import fs from "node:fs/promises";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";

export const digest = value => createHash("sha256").update(value).digest("hex");
export async function readOptional(file) {
  try {
    const stat = await fs.lstat(file);
    if (!stat.isFile() || stat.isSymbolicLink()) throw new Error("配置必须是普通文件");
    if (stat.size > 2 * 1024 * 1024) throw new Error("配置文件过大");
    return await fs.readFile(file, "utf8");
  } catch (error) { if (error.code === "ENOENT") return ""; throw error; }
}
export async function atomicWrite(file, text, { expected } = {}) {
  await fs.mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
  const existing = await fs.lstat(file).catch(error => { if (error.code === "ENOENT") return null; throw error; });
  if (existing && (!existing.isFile() || existing.isSymbolicLink())) throw new Error("配置必须是普通文件");
  const temporary = `${file}.${randomUUID()}.tmp`;
  try {
    await fs.writeFile(temporary, text, { mode: 0o600, flag: "wx" });
    if (expected !== undefined && await readOptional(file) !== expected) throw new Error("配置正在变化，请刷新后重试");
    const target = await fs.lstat(file).catch(error => { if (error.code === "ENOENT") return null; throw error; });
    if (target && (!target.isFile() || target.isSymbolicLink())) throw new Error("配置必须是普通文件");
    await fs.rename(temporary, file);
  } finally { await fs.rm(temporary, { force: true }); }
}
const LOCK_CONFLICT_CODES = new Set(["EEXIST", "ENOTEMPTY", "EPERM", "EACCES", "EBUSY", "ENOTDIR"]);

function lockPidDead(pid) {
  if (!Number.isSafeInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return false; } catch (failure) { return failure.code === "ESRCH"; }
}

async function recoverStaleLock(lock) {
  let entries;
  try {
    entries = await fs.readdir(lock);
  } catch (error) {
    if (error.code === "ENOENT") return;
    if (error.code === "ENOTDIR") {
      // Recover a legacy flat lock file from an older build. unlink(lock) fails
      // atomically with EISDIR/EPERM if a peer already replaced it with a dir lock.
      try {
        const stat = await fs.lstat(lock);
        if (stat.isSymbolicLink() || !stat.isFile()) return;
        const raw = await readOptional(lock);
        let pid;
        try { pid = JSON.parse(raw).pid; } catch { /* incomplete legacy creation */ }
        const stale = Number.isSafeInteger(pid) && pid > 0
          ? lockPidDead(pid)
          : Date.now() - stat.mtimeMs > 30000;
        if (stale && await readOptional(lock) === raw && (await fs.lstat(lock)).ino === stat.ino) {
          await fs.unlink(lock).catch(unlinkErr => {
            if (!["ENOENT", "EISDIR", "EPERM"].includes(unlinkErr?.code)) throw unlinkErr;
          });
        }
      } catch (failure) {
        if (failure.code !== "ENOENT") throw failure;
      }
      return;
    }
    throw error;
  }
  if (entries.length === 0) {
    await fs.rmdir(lock).catch(() => {});
    return;
  }
  for (const name of entries) {
    const entryPath = path.join(lock, name);
    try {
      const stat = await fs.lstat(entryPath);
      if (stat.isSymbolicLink() || !stat.isFile()) continue;
      const raw = await readOptional(entryPath);
      let pid;
      try { pid = JSON.parse(raw).pid; } catch { /* corrupt/incomplete entry */ }
      const stale = Number.isSafeInteger(pid) && pid > 0
        ? lockPidDead(pid)
        : Date.now() - stat.mtimeMs > 30000;
      if (stale) {
        // Only removes this specific dead owner-<nonce>.json entry; cannot touch a live peer's file.
        await fs.unlink(entryPath).catch(() => {});
      }
    } catch (failure) {
      if (failure.code !== "ENOENT") throw failure;
    }
  }
  // Non-recursive rmdir fails atomically with ENOTEMPTY if any live owner file remains.
  await fs.rmdir(lock).catch(() => {});
}

export async function withLock(file, action) {
  await fs.mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
  const lock = `${file}.openquantum.lock`;
  const deadline = Date.now() + 5000;
  const nonce = randomUUID();
  const ownerFileName = `owner-${nonce}.json`;
  const stageDir = `${lock}.stage.${nonce}`;
  const owner = JSON.stringify({ pid: process.pid, nonce });
  await fs.mkdir(stageDir, { mode: 0o700 });
  let acquired = false;
  try {
    await fs.writeFile(path.join(stageDir, ownerFileName), owner, { mode: 0o600 });
    while (!acquired) {
      try {
        await fs.rename(stageDir, lock);
        acquired = true;
      } catch (error) {
        if (!LOCK_CONFLICT_CODES.has(error?.code)) throw error;
        await recoverStaleLock(lock);
        if (Date.now() >= deadline) throw new Error("另一个设置操作尚未完成，请稍后重试");
        await delay(30);
      }
    }
  } finally {
    if (!acquired) await fs.rm(stageDir, { recursive: true, force: true }).catch(() => {});
  }
  try { return await action(); }
  finally {
    await fs.unlink(path.join(lock, ownerFileName)).catch(() => {});
    await fs.rmdir(lock).catch(() => {});
  }
}
