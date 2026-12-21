--------------------------- MODULE StorageLock ----------------------------
(*
 * Formal model of OpenQuantum's cross-process stage-and-publish directory mutex
 * `withLock` (including backwards-compatible recovery of a legacy flat lock file).
 *
 * Covered source code (sync commit recorded in verify-file-locks):
 *   - src/settings/codex/storage.mjs:29-115
 *       recoverStaleLock(lock), withLock(file, action)
 *
 * Protocol:
 *   1. Each caller creates private `${lock}.stage.${nonce}` containing unique
 *      `owner-${nonce}.json` (`{ pid, nonce }`) before touching `lock`.
 *   2. Atomic publish via `fs.rename(stageDir, lock)` (POSIX empty-dir replace
 *      and Windows empty-dir conflict are both modeled nondeterministically).
 *   3. Stale recovery:
 *      - If `lock` is a directory: reads `readdir(lock)`, unlinks ONLY dead
 *        `owner-<dead>.json` filenames, and calls non-recursive `rmdir(lock)`
 *        (fails atomically with ENOTEMPTY if any live peer's owner file exists).
 *      - If `lock` is a legacy flat file from an older build (`ENOTDIR`): checks
 *        dead PID and calls `fs.unlink(lock)`, which fails atomically with
 *        EISDIR/EPERM if a peer already replaced it with a directory lock.
 *   4. Release leaves `action()` first, unlinks ONLY own `owner-${nonce}.json`,
 *      then calls non-recursive `rmdir(lock)`.
 *
 * Bounds:
 *   - 2 competing live processes (p1, p2) plus optional dead p0 (either legacy
 *     flat lock file or dead directory lock) at Init.
 *   - MaxAcquires = 3 bounds total successful publishes per trace.
 *)
EXTENDS Naturals, FiniteSets

CONSTANTS
  MaxCreates    \* Bound on total lock acquisitions in a trace (default: 3)

Procs == {"p1", "p2"}
AllOwners == {"p0", "p1", "p2"}
OptOwners == {"none", "p0", "p1", "p2"}
LockKinds == {"none", "dir", "legacy_file"}
Pcs == {
  "try_rename",
  "held",
  "rel_unlink",
  "rel_rmdir",
  "rec_readdir",
  "rec_legacy_unlink",
  "rec_read_entry",
  "rec_unlink_entry",
  "rec_rmdir",
  "done",
  "failed",
  "crashed"
}

VARIABLES
  \* On-disk state at `${file}.openquantum.lock`
  acquires,      \* 0..MaxCreates: total successful publishes
  lockKind,      \* LockKinds: absent, new directory lock, or legacy flat file
  dirFiles,      \* SUBSET AllOwners: `owner-<o>.json` files inside directory lock
  legacyOwner,   \* OptOwners: owner of legacy flat file when lockKind = "legacy_file"

  \* Per-process state
  pc,            \* [Procs -> Pcs]
  procAlive,     \* [Procs -> BOOLEAN]
  seenEntry,     \* [Procs -> OptOwners]

  \* Ghost safety latch
  unlinkedLiveLock \* BOOLEAN: another process unlinked/removed a live holder's lock

vars == <<
  acquires, lockKind, dirFiles, legacyOwner,
  pc, procAlive, seenEntry, unlinkedLiveLock
>>

IsLiveOwner(o) ==
  o \in Procs /\ procAlive[o]

Init ==
  /\ acquires = 0
  /\ lockKind \in LockKinds
  /\ IF lockKind = "dir" THEN
       /\ dirFiles \in {{}, {"p0"}}
       /\ legacyOwner = "none"
     ELSE IF lockKind = "legacy_file" THEN
       /\ dirFiles = {}
       /\ legacyOwner = "p0"
     ELSE
       /\ dirFiles = {}
       /\ legacyOwner = "none"
  /\ pc = [p \in Procs |-> "try_rename"]
  /\ procAlive = [p \in Procs |-> TRUE]
  /\ seenEntry = [p \in Procs |-> "none"]
  /\ unlinkedLiveLock = FALSE

\* storage.mjs:96: await fs.rename(stageDir, lock)
TryPublishRename(p) ==
  /\ procAlive[p]
  /\ pc[p] = "try_rename"
  /\ IF lockKind = "none" \/ (lockKind = "dir" /\ dirFiles = {}) THEN
       IF acquires < MaxCreates THEN
         /\ unlinkedLiveLock' =
              (unlinkedLiveLock \/
                (\E q \in Procs : q # p /\ procAlive[q] /\ pc[q] = "held"))
         /\ acquires' = acquires + 1
         /\ lockKind' = "dir"
         /\ dirFiles' = {p}
         /\ legacyOwner' = "none"
         /\ pc' = [pc EXCEPT ![p] = "held"]
       ELSE
         /\ pc' = [pc EXCEPT ![p] = "failed"]
         /\ UNCHANGED <<acquires, lockKind, dirFiles, legacyOwner, unlinkedLiveLock>>
     ELSE
       \* Non-empty dir (ENOTEMPTY/EEXIST) or legacy flat file (ENOTDIR)
       /\ pc' = [pc EXCEPT ![p] = "rec_readdir"]
       /\ UNCHANGED <<acquires, lockKind, dirFiles, legacyOwner, unlinkedLiveLock>>
  /\ UNCHANGED <<procAlive, seenEntry>>

\* Windows rename semantics: rename onto an empty dir may also fail EEXIST/EPERM
TryPublishRenameFailOnEmpty(p) ==
  /\ procAlive[p]
  /\ pc[p] = "try_rename"
  /\ lockKind = "dir"
  /\ dirFiles = {}
  /\ pc' = [pc EXCEPT ![p] = "rec_readdir"]
  /\ UNCHANGED <<acquires, lockKind, dirFiles, legacyOwner, procAlive, seenEntry, unlinkedLiveLock>>

\* storage.mjs:37-65: recoverStaleLock(lock) starts with readdir(lock)
RecoverReaddir(p) ==
  /\ procAlive[p]
  /\ pc[p] = "rec_readdir"
  /\ IF lockKind = "none" THEN
       /\ pc' = [pc EXCEPT ![p] = "try_rename"]
       /\ UNCHANGED seenEntry
     ELSE IF lockKind = "legacy_file" THEN
       \* ENOTDIR: legacy flat file owned by dead p0 -> check & unlink
       /\ pc' = [pc EXCEPT ![p] = "rec_legacy_unlink"]
       /\ UNCHANGED seenEntry
     ELSE IF dirFiles = {} THEN
       /\ pc' = [pc EXCEPT ![p] = "rec_rmdir"]
       /\ UNCHANGED seenEntry
     ELSE
       /\ \E e \in dirFiles :
            /\ seenEntry' = [seenEntry EXCEPT ![p] = e]
            /\ pc' = [pc EXCEPT ![p] = "rec_read_entry"]
  /\ UNCHANGED <<acquires, lockKind, dirFiles, legacyOwner, procAlive, unlinkedLiveLock>>

\* storage.mjs:51-53: unlink legacy flat lock file.
\* On POSIX & Windows, unlink(lock) atomically fails (EISDIR/EPERM) if lock is now a directory!
RecoverLegacyUnlink(p) ==
  /\ procAlive[p]
  /\ pc[p] = "rec_legacy_unlink"
  /\ IF lockKind = "legacy_file" THEN
       /\ lockKind' = "none"
       /\ legacyOwner' = "none"
     ELSE
       \* Directory lock is immune to fs.unlink(lock)!
       /\ UNCHANGED <<lockKind, legacyOwner>>
  /\ pc' = [pc EXCEPT ![p] = "try_rename"]
  /\ UNCHANGED <<acquires, dirFiles, procAlive, seenEntry, unlinkedLiveLock>>

\* storage.mjs:67-80: inspect entry file inside directory lock
RecoverReadEntry(p) ==
  /\ procAlive[p]
  /\ pc[p] = "rec_read_entry"
  /\ LET e == seenEntry[p] IN
     IF lockKind # "dir" \/ e \notin dirFiles THEN
       pc' = [pc EXCEPT ![p] = "rec_rmdir"]
     ELSE IF IsLiveOwner(e) THEN
       \* Live owner -> wait and retry (never unlink!)
       pc' = [pc EXCEPT ![p] = "try_rename"]
     ELSE
       pc' = [pc EXCEPT ![p] = "rec_unlink_entry"]
  /\ UNCHANGED <<acquires, lockKind, dirFiles, legacyOwner, procAlive, seenEntry, unlinkedLiveLock>>

\* storage.mjs:78: unlink ONLY the specific dead owner-<nonce>.json entry
RecoverUnlinkEntry(p) ==
  /\ procAlive[p]
  /\ pc[p] = "rec_unlink_entry"
  /\ LET e == seenEntry[p] IN
     IF lockKind = "dir" /\ e \in dirFiles THEN
       /\ unlinkedLiveLock' =
            (unlinkedLiveLock \/
              (\E q \in Procs : q # p /\ procAlive[q] /\ pc[q] = "held" /\ e = q))
       /\ dirFiles' = dirFiles \ {e}
     ELSE
       /\ UNCHANGED <<dirFiles, unlinkedLiveLock>>
  /\ pc' = [pc EXCEPT ![p] = "rec_rmdir"]
  /\ UNCHANGED <<acquires, lockKind, legacyOwner, procAlive, seenEntry>>

\* storage.mjs:64, 84: non-recursive rmdir(lock) -> fails atomically if non-empty
RecoverRmdir(p) ==
  /\ procAlive[p]
  /\ pc[p] = "rec_rmdir"
  /\ IF lockKind = "dir" /\ dirFiles = {} THEN
       /\ unlinkedLiveLock' =
            (unlinkedLiveLock \/
              (\E q \in Procs : q # p /\ procAlive[q] /\ pc[q] = "held"))
       /\ lockKind' = "none"
     ELSE
       /\ UNCHANGED <<lockKind, unlinkedLiveLock>>
  /\ pc' = [pc EXCEPT ![p] = "try_rename"]
  /\ UNCHANGED <<acquires, dirFiles, legacyOwner, procAlive, seenEntry>>

\* storage.mjs:109: action() completes and enters finally
StartRelease(p) ==
  /\ procAlive[p]
  /\ pc[p] = "held"
  /\ pc' = [pc EXCEPT ![p] = "rel_unlink"]
  /\ UNCHANGED <<acquires, lockKind, dirFiles, legacyOwner, procAlive, seenEntry, unlinkedLiveLock>>

\* storage.mjs:111: unlink ONLY own owner-<nonce>.json
ReleaseUnlink(p) ==
  /\ procAlive[p]
  /\ pc[p] = "rel_unlink"
  /\ IF lockKind = "dir" /\ p \in dirFiles THEN
       dirFiles' = dirFiles \ {p}
     ELSE
       UNCHANGED dirFiles
  /\ pc' = [pc EXCEPT ![p] = "rel_rmdir"]
  /\ UNCHANGED <<acquires, lockKind, legacyOwner, procAlive, seenEntry, unlinkedLiveLock>>

\* storage.mjs:112: non-recursive rmdir(lock)
ReleaseRmdir(p) ==
  /\ procAlive[p]
  /\ pc[p] = "rel_rmdir"
  /\ IF lockKind = "dir" /\ dirFiles = {} THEN
       /\ unlinkedLiveLock' =
            (unlinkedLiveLock \/
              (\E q \in Procs : q # p /\ procAlive[q] /\ pc[q] = "held"))
       /\ lockKind' = "none"
     ELSE
       /\ UNCHANGED <<lockKind, unlinkedLiveLock>>
  /\ pc' = [pc EXCEPT ![p] = "done"]
  /\ UNCHANGED <<acquires, dirFiles, legacyOwner, procAlive, seenEntry>>

\* storage.mjs:102: 5s deadline expires while waiting on contention
TimeoutFail(p) ==
  /\ procAlive[p]
  /\ pc[p] = "try_rename"
  /\ lockKind # "none"
  /\ pc' = [pc EXCEPT ![p] = "failed"]
  /\ UNCHANGED <<acquires, lockKind, dirFiles, legacyOwner, procAlive, seenEntry, unlinkedLiveLock>>

ProcessCrash(p) ==
  /\ procAlive[p]
  /\ pc[p] \notin {"done", "failed", "crashed"}
  /\ procAlive' = [procAlive EXCEPT ![p] = FALSE]
  /\ pc' = [pc EXCEPT ![p] = "crashed"]
  /\ UNCHANGED <<acquires, lockKind, dirFiles, legacyOwner, seenEntry, unlinkedLiveLock>>

Done ==
  /\ \A p \in Procs : pc[p] \in {"done", "failed", "crashed"}
  /\ UNCHANGED vars

Next ==
  \/ \E p \in Procs :
       \/ TryPublishRename(p)
       \/ TryPublishRenameFailOnEmpty(p)
       \/ RecoverReaddir(p)
       \/ RecoverLegacyUnlink(p)
       \/ RecoverReadEntry(p)
       \/ RecoverUnlinkEntry(p)
       \/ RecoverRmdir(p)
       \/ StartRelease(p)
       \/ ReleaseUnlink(p)
       \/ ReleaseRmdir(p)
       \/ TimeoutFail(p)
       \/ ProcessCrash(p)
  \/ Done

Spec == Init /\ [][Next]_vars

\* ---------------------------------------------------------------------------
\* Safety Invariants (unchanged from bug-finding baseline)
\* ---------------------------------------------------------------------------

TypeOK ==
  /\ acquires \in 0..MaxCreates
  /\ lockKind \in LockKinds
  /\ dirFiles \subseteq AllOwners
  /\ legacyOwner \in OptOwners
  /\ \A p \in Procs :
       /\ pc[p] \in Pcs
       /\ procAlive[p] \in BOOLEAN
       /\ seenEntry[p] \in OptOwners
  /\ unlinkedLiveLock \in BOOLEAN

\* Property 1: At most one live process executes action() under withLock at once.
MutualExclusion ==
  Cardinality({p \in Procs : procAlive[p] /\ pc[p] = "held"}) <= 1

\* Property 2: No process unlinks an active lock held by another live process.
LiveLockNeverUnlinkedByOther ==
  ~unlinkedLiveLock

=============================================================================