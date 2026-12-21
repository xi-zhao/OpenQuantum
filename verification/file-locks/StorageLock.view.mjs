export const title = "OpenQuantum Storage File Lock (withLock)";

export const colors = {
  idle: "teal",
  active: "blue",
  recovering: "orange",
  error: "pink",
};

function lockSummary(v) {
  if (v.lockIno === 0) return "Unlocked";
  const ino = v.lockIno;
  const owner = v.inoOwner[ino] === "none" ? "unwritten" : `owner=${v.inoOwner[ino]}`;
  const age = v.inoAgeStale[ino] ? "stale" : "fresh";
  return `ino ${ino} by ${v.inoCreator[ino]} (${owner}, ${age})`;
}

function procSummary(v, p) {
  if (!v.procAlive[p]) return "Crashed";
  switch (v.pc[p]) {
    case "try_open": return "Try open(wx)";
    case "write_owner": return `Writing fd ino ${v.heldIno[p]}`;
    case "held": return `In action() (ino ${v.heldIno[p]})`;
    case "rel_read": return "Release: reading lock";
    case "rel_unlink": return "Release: unlinking lock";
    case "rec_stat": return "Recover: lstat(lock)";
    case "rec_read": return "Recover: readOptional";
    case "rec_recheck_read": return "Recover: recheck content";
    case "rec_recheck_stat": return "Recover: recheck ino";
    case "rec_unlink": return "Recover: unlink(lock)";
    case "done": return "Done";
    case "failed": return "Timed out";
    default: return v.pc[p];
  }
}

export const state = (v) => ({
  LockFile: lockSummary(v),
  P1: procSummary(v, "p1"),
  P2: procSummary(v, "p2"),
});

export const group = (v) => {
  const heldCount = ["p1", "p2"].filter((p) => v.procAlive[p] && v.pc[p] === "held").length;
  if (heldCount > 1 || v.unlinkedLiveLock) return "error";
  if (["p1", "p2"].some((p) => v.pc[p].startsWith("rec_"))) return "recovering";
  if (heldCount === 1 || v.lockIno > 0) return "active";
  return "idle";
};

export const step = (action, from, to) => {
  const actor = ["p1", "p2"].find((p) => from.pc[p] !== to.pc[p] || from.procAlive[p] !== to.procAlive[p]) ?? "";
  switch (action) {
    case "ClockAdvance":
      return "clock crosses 30s incomplete-creation window";
    case "TryOpenWx":
      return to.pc[actor] === "write_owner" ? `${actor} opens fresh lock ino ${to.heldIno[actor]}` : `${actor} hits EEXIST`;
    case "WriteOwner":
      return `${actor} writes owner to fd ino ${to.heldIno[actor]} and enters action()`;
    case "RecoverStat":
      return `${actor} lstats lock (ino ${to.seenIno[actor]})`;
    case "RecoverRead":
      return `${actor} reads lock (${to.seenRaw[actor]})`;
    case "RecoverRecheckRead":
      return `${actor} rechecks content before unlink`;
    case "RecoverRecheckStat":
      return `${actor} rechecks inode before unlink`;
    case "RecoverUnlink":
      return `${actor} unlinks lock path`;
    case "StartRelease":
      return `${actor} finishes action()`;
    case "ReleaseRead":
      return `${actor} verifies lock content before unlink`;
    case "ReleaseUnlink":
      return `${actor} unlinks own lock`;
    case "TimeoutFail":
      return `${actor} hits 5s deadline`;
    case "ProcessCrash":
      return `${actor} crashes`;
    case "Done":
      return null;
    default:
      return action;
  }
};
