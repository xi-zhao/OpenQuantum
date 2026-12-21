export const title = "OpenQuantum CLI Prepare Lock (acquirePrepareLock)";

export const colors = {
  idle: "teal",
  active: "blue",
  recovering: "orange",
  error: "pink",
};

function lockSummary(v) {
  if (!v.dirPresent) return "Unlocked";
  const owner = v.dirOwner === "none" ? "unwritten" : `owner=${v.dirOwner}`;
  const age = v.dirAgeStale ? "stale" : "fresh";
  return `Dir by ${v.dirCreator} (${owner}, ${age})`;
}

function procSummary(v, p) {
  if (!v.procAlive[p]) return "Crashed";
  switch (v.pc[p]) {
    case "try_mkdir": return `Try mkdir (#${v.attempt[p]})`;
    case "write_owner": return "Writing owner.json";
    case "held": return "In critical section";
    case "rel_read": return "Release: reading owner";
    case "rel_rm": return "Release: removing dir";
    case "eexist_read": return "EEXIST: reading owner";
    case "eexist_stat": return "EEXIST: checking mtime";
    case "eexist_rename": return "EEXIST: renaming to graveyard";
    case "eexist_rm_graveyard": return "EEXIST: removing graveyard";
    case "done": return "Done";
    case "failed": return "Failed";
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
  if (["p1", "p2"].some((p) => ["eexist_read", "eexist_stat", "eexist_rename", "eexist_rm_graveyard"].includes(v.pc[p]))) {
    return "recovering";
  }
  if (heldCount === 1 || v.dirPresent) return "active";
  return "idle";
};

export const step = (action, from, to) => {
  const actor = ["p1", "p2"].find((p) => from.pc[p] !== to.pc[p] || from.attempt[p] !== to.attempt[p] || from.procAlive[p] !== to.procAlive[p]) ?? "";
  switch (action) {
    case "ClockAdvance":
      return "clock crosses staleGraceMs";
    case "TryMkdir":
      return to.pc[actor] === "write_owner" ? `${actor} creates lockDir` : `${actor} hits EEXIST on lockDir`;
    case "WriteOwner":
      return to.pc[actor] === "held" ? `${actor} writes owner.json and enters CS` : `${actor} writeFile hits ENOENT`;
    case "EexistRead":
      return `${actor} reads existing owner.json (${to.seenOwner[actor]})`;
    case "EexistStat":
      return to.pc[actor] === "failed" ? `${actor} sees fresh init dir and aborts` : `${actor} sees stale dir`;
    case "EexistRename":
      return to.graveyard[actor] ? `${actor} renames lockDir to graveyard` : `${actor} rename hits ENOENT and retries`;
    case "EexistRmGraveyard":
      return `${actor} removes graveyard and retries`;
    case "StartRelease":
      return `${actor} begins release`;
    case "ReleaseRead":
      return to.pc[actor] === "rel_rm" ? `${actor} confirms own token` : `${actor} sees foreign token and skips rm`;
    case "ReleaseRm":
      return `${actor} removes lockDir`;
    case "ProcessCrash":
      return `${actor} crashes`;
    case "Done":
      return null;
    default:
      return action;
  }
};
