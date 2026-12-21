export const title = "OpenQuantum CLI Prepare Lock (acquirePrepareLock)";

export const colors = {
  idle: "teal",
  active: "blue",
  recovering: "orange",
  error: "pink",
};

function lockSummary(v) {
  if (!v.dirPresent) return "Unlocked";
  const files = [...(v.dirFiles ?? [])].sort();
  if (files.length === 0) return `Empty dir (by ${v.dirCreator})`;
  return `Dir [${files.map((f) => `owner-${f}`).join(", ")}]`;
}

function procSummary(v, p) {
  if (!v.procAlive[p]) return "Crashed";
  switch (v.pc[p]) {
    case "try_rename": return `Publish rename (#${v.attempt[p]})`;
    case "held": return "In critical section";
    case "rel_unlink": return "Release: unlink own token";
    case "rel_rmdir": return "Release: non-recursive rmdir";
    case "rec_readdir": return "Conflict: readdir";
    case "rec_read_entry": return `Conflict: inspect ${v.seenEntry[p]}`;
    case "rec_unlink_entry": return `Conflict: unlink dead ${v.seenEntry[p]}`;
    case "rec_rmdir": return "Conflict: non-recursive rmdir";
    case "done": return "Done";
    case "failed": return "Rejected";
    default: return v.pc[p];
  }
}

export const state = (v) => ({
  LockDir: lockSummary(v),
  P1: procSummary(v, "p1"),
  P2: procSummary(v, "p2"),
});

export const group = (v) => {
  const heldCount = ["p1", "p2"].filter((p) => v.procAlive[p] && v.pc[p] === "held").length;
  if (heldCount > 1 || v.evictedLiveHolder || v.overwroteLiveOwner) return "error";
  if (["p1", "p2"].some((p) => v.pc[p].startsWith("rec_"))) return "recovering";
  if (heldCount === 1 || v.dirPresent) return "active";
  return "idle";
};

export const step = (action, from, to) => {
  const actor = ["p1", "p2"].find((p) => from.pc[p] !== to.pc[p] || from.attempt[p] !== to.attempt[p] || from.procAlive[p] !== to.procAlive[p]) ?? "";
  switch (action) {
    case "TryPublishRename":
      return to.pc[actor] === "held" ? `${actor} publishes stageDir into lockDir` : `${actor} hits non-empty lockDir`;
    case "TryPublishRenameFailOnEmpty":
      return `${actor} rename fails on empty dir (Windows semantics)`;
    case "RecReaddir":
      return `${actor} lists lockDir entries`;
    case "RecReadEntry":
      return to.pc[actor] === "failed" ? `${actor} sees live owner and aborts` : `${actor} sees dead owner ${to.seenEntry[actor]}`;
    case "RecUnlinkEntry":
      return `${actor} unlinks dead owner-${to.seenEntry[actor]}`;
    case "RecRmdir":
      return `${actor} attempts non-recursive rmdir(lockDir)`;
    case "StartRelease":
      return `${actor} exits critical section`;
    case "ReleaseUnlink":
      return `${actor} unlinks own owner-${actor}`;
    case "ReleaseRmdir":
      return `${actor} runs non-recursive rmdir(lockDir)`;
    case "ProcessCrash":
      return `${actor} crashes`;
    case "Done":
      return null;
    default:
      return action;
  }
};
