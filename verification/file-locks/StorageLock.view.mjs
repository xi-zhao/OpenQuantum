export const title = "OpenQuantum Storage File Lock (withLock)";

export const colors = {
  idle: "teal",
  active: "blue",
  recovering: "orange",
  error: "pink",
};

function lockSummary(v) {
  if (v.lockKind === "none") return "Unlocked";
  if (v.lockKind === "legacy_file") return `Legacy flat file (${v.legacyOwner})`;
  const files = [...(v.dirFiles ?? [])].sort();
  if (files.length === 0) return "Empty lock dir";
  return `Dir [${files.map((f) => `owner-${f}`).join(", ")}]`;
}

function procSummary(v, p) {
  if (!v.procAlive[p]) return "Crashed";
  switch (v.pc[p]) {
    case "try_rename": return "Publish rename";
    case "held": return "In action()";
    case "rel_unlink": return "Release: unlink own nonce";
    case "rel_rmdir": return "Release: non-recursive rmdir";
    case "rec_readdir": return "Recover: readdir";
    case "rec_legacy_unlink": return "Recover: unlink legacy file";
    case "rec_read_entry": return `Recover: inspect ${v.seenEntry[p]}`;
    case "rec_unlink_entry": return `Recover: unlink dead ${v.seenEntry[p]}`;
    case "rec_rmdir": return "Recover: non-recursive rmdir";
    case "done": return "Done";
    case "failed": return "Timed out";
    default: return v.pc[p];
  }
}

export const state = (v) => ({
  Lock: lockSummary(v),
  P1: procSummary(v, "p1"),
  P2: procSummary(v, "p2"),
});

export const group = (v) => {
  const heldCount = ["p1", "p2"].filter((p) => v.procAlive[p] && v.pc[p] === "held").length;
  if (heldCount > 1 || v.unlinkedLiveLock) return "error";
  if (["p1", "p2"].some((p) => v.pc[p].startsWith("rec_"))) return "recovering";
  if (heldCount === 1 || v.lockKind !== "none") return "active";
  return "idle";
};

export const step = (action, from, to) => {
  const actor = ["p1", "p2"].find((p) => from.pc[p] !== to.pc[p] || from.procAlive[p] !== to.procAlive[p]) ?? "";
  switch (action) {
    case "TryPublishRename":
      return to.pc[actor] === "held" ? `${actor} publishes stageDir into lock` : `${actor} hits lock conflict`;
    case "TryPublishRenameFailOnEmpty":
      return `${actor} rename fails on empty dir (Windows semantics)`;
    case "RecoverReaddir":
      return `${actor} inspects lock path`;
    case "RecoverLegacyUnlink":
      return `${actor} attempts unlink on legacy flat file`;
    case "RecoverReadEntry":
      return `${actor} checks owner-${to.seenEntry[actor]} liveness`;
    case "RecoverUnlinkEntry":
      return `${actor} unlinks dead owner-${to.seenEntry[actor]}`;
    case "RecoverRmdir":
      return `${actor} attempts non-recursive rmdir(lock)`;
    case "StartRelease":
      return `${actor} exits action()`;
    case "ReleaseUnlink":
      return `${actor} unlinks own owner-${actor}`;
    case "ReleaseRmdir":
      return `${actor} runs non-recursive rmdir(lock)`;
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
