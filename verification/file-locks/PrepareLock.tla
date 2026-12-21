--------------------------- MODULE PrepareLock ----------------------------
(*
 * Formal model of OpenQuantum's cross-platform stage-and-publish directory mutex
 * acquirePrepareLock used by standalone `oq prepare`.
 *
 * Covered source code (sync commit recorded in verify-file-locks):
 *   - src/skill-suite/runtime/env-store.mjs:109-172
 *       acquirePrepareLock(lockDir, { fsOps, isAlive, staleGraceMs })
 *
 * Protocol (works on APFS, ext4, NTFS, exFAT, FAT32):
 *   1. Each caller creates a private staging dir `${lockDir}.stage.${token}`
 *      and writes its unique `owner-${token}.json` BEFORE touching `lockDir`.
 *   2. Atomic publish via `rename(stageDir, lockDir)`:
 *      - Succeeds atomically if `lockDir` is absent (all OSes) or an empty
 *        directory (POSIX; on Windows an empty dir also returns EEXIST/EPERM,
 *        both behaviors are modeled nondeterministically below).
 *      - Fails atomically with ENOTEMPTY/EEXIST whenever `lockDir` is non-empty.
 *   3. Stale recovery reads `readdir(lockDir)`, inspects each entry's PID,
 *      unlinks ONLY that specific dead entry filename `owner-<dead>.json`,
 *      and calls non-recursive `rmdir(lockDir)` (fails atomically with
 *      ENOTEMPTY if a live peer published a non-empty dir).
 *   4. Release leaves CS first, unlinks ONLY its own `owner-${token}.json`,
 *      then calls non-recursive `rmdir(lockDir)`.
 *
 * Bounds:
 *   - 2 competing live processes (p1, p2) plus an optional initially-dead
 *     holder (p0) whose stale lock directory (with dead owner file or empty)
 *     may already exist at Init.
 *   - MaxAttempts = 3 matches `for (let attempt = 0; attempt < 3; attempt++)`.
 *)
EXTENDS Naturals, FiniteSets

CONSTANTS
  MaxAttempts   \* Default: 3 (env-store.mjs:126)

Procs == {"p1", "p2"}
AllOwners == {"p0", "p1", "p2"}
OptOwners == {"none", "p0", "p1", "p2"}
Pcs == {
  "try_rename",
  "held",
  "rel_unlink",
  "rel_rmdir",
  "rec_readdir",
  "rec_read_entry",
  "rec_unlink_entry",
  "rec_rmdir",
  "done",
  "failed",
  "crashed"
}

VARIABLES
  \* On-disk state at `lockDir`
  dirPresent,    \* BOOLEAN: whether `lockDir` currently exists
  dirCreator,    \* OptOwners: process that published the current `lockDir`
  dirFiles,      \* SUBSET AllOwners: `owner-<o>.json` files currently inside `lockDir`

  \* Per-process state (private stageDir already holds owner-<p>.json before loop)
  pc,            \* [Procs -> Pcs]
  attempt,       \* [Procs -> 0..MaxAttempts]
  procAlive,     \* [Procs -> BOOLEAN]
  seenEntry,     \* [Procs -> OptOwners]: specific dead/live entry name read from readdir

  \* Ghost safety latches (never cleared once violated)
  evictedLiveHolder,    \* BOOLEAN: another process unlinked/removed a live holder's file or dir
  overwroteLiveOwner    \* BOOLEAN: a process overwrote another live holder's owner file

vars == <<
  dirPresent, dirCreator, dirFiles,
  pc, attempt, procAlive, seenEntry,
  evictedLiveHolder, overwroteLiveOwner
>>

IsLiveOwner(o) ==
  o \in Procs /\ procAlive[o]

Init ==
  /\ dirPresent \in {FALSE, TRUE}
  /\ IF dirPresent THEN
       /\ dirCreator = "p0"
       /\ dirFiles \in {{}, {"p0"}}
     ELSE
       /\ dirCreator = "none"
       /\ dirFiles = {}
  /\ pc = [p \in Procs |-> "try_rename"]
  /\ attempt = [p \in Procs |-> 0]
  /\ procAlive = [p \in Procs |-> TRUE]
  /\ seenEntry = [p \in Procs |-> "none"]
  /\ evictedLiveHolder = FALSE
  /\ overwroteLiveOwner = FALSE

\* env-store.mjs:128: await fsOps.rename(stageDir, lockDir)
\* Atomic publish succeeds when lockDir is absent, or (on POSIX) when lockDir is empty.
TryPublishRename(p) ==
  /\ procAlive[p]
  /\ pc[p] = "try_rename"
  /\ IF attempt[p] >= MaxAttempts THEN
       /\ pc' = [pc EXCEPT ![p] = "failed"]
       /\ UNCHANGED <<dirPresent, dirCreator, dirFiles, evictedLiveHolder, overwroteLiveOwner>>
     ELSE IF ~dirPresent \/ dirFiles = {} THEN
       \* Note: dirFiles = {} can never belong to a live holder in "held"
       /\ evictedLiveHolder' =
            (evictedLiveHolder \/
              (\E q \in Procs : q # p /\ procAlive[q] /\ pc[q] = "held"))
       /\ dirPresent' = TRUE
       /\ dirCreator' = p
       /\ dirFiles' = {p}
       /\ pc' = [pc EXCEPT ![p] = "held"]
       /\ UNCHANGED overwroteLiveOwner
     ELSE
       \* Non-empty lockDir -> atomic ENOTEMPTY / EEXIST on all OSes
       /\ pc' = [pc EXCEPT ![p] = "rec_readdir"]
       /\ UNCHANGED <<dirPresent, dirCreator, dirFiles, evictedLiveHolder, overwroteLiveOwner>>
  /\ UNCHANGED <<attempt, procAlive, seenEntry>>

\* Windows rename semantics: rename(stageDir, emptyLockDir) may also fail EEXIST/EPERM
TryPublishRenameFailOnEmpty(p) ==
  /\ procAlive[p]
  /\ pc[p] = "try_rename"
  /\ attempt[p] < MaxAttempts
  /\ dirPresent
  /\ dirFiles = {}
  /\ pc' = [pc EXCEPT ![p] = "rec_readdir"]
  /\ UNCHANGED <<dirPresent, dirCreator, dirFiles, attempt, procAlive, seenEntry, evictedLiveHolder, overwroteLiveOwner>>

\* env-store.mjs:136-148: readdir(lockDir) after conflict
RecReaddir(p) ==
  /\ procAlive[p]
  /\ pc[p] = "rec_readdir"
  /\ IF ~dirPresent THEN
       \* ENOENT -> continue to next attempt
       /\ attempt' = [attempt EXCEPT ![p] = attempt[p] + 1]
       /\ pc' = [pc EXCEPT ![p] = "try_rename"]
       /\ UNCHANGED seenEntry
     ELSE IF dirFiles = {} THEN
       /\ pc' = [pc EXCEPT ![p] = "rec_rmdir"]
       /\ UNCHANGED <<attempt, seenEntry>>
     ELSE
       /\ \E e \in dirFiles :
            /\ seenEntry' = [seenEntry EXCEPT ![p] = e]
            /\ pc' = [pc EXCEPT ![p] = "rec_read_entry"]
       /\ UNCHANGED attempt
  /\ UNCHANGED <<dirPresent, dirCreator, dirFiles, procAlive, evictedLiveHolder, overwroteLiveOwner>>

\* env-store.mjs:150-161: readFile(lockDir/owner-<e>.json) and check isAlive(pid)
RecReadEntry(p) ==
  /\ procAlive[p]
  /\ pc[p] = "rec_read_entry"
  /\ LET e == seenEntry[p] IN
     IF ~dirPresent \/ e \notin dirFiles THEN
       \* Entry vanished before read; proceed to rmdir/retry
       /\ pc' = [pc EXCEPT ![p] = "rec_rmdir"]
     ELSE IF IsLiveOwner(e) THEN
       \* Live owner detected -> throw immediately (line 153)
       /\ pc' = [pc EXCEPT ![p] = "failed"]
     ELSE
       \* Proven dead owner -> unlink ONLY this specific entry filename
       /\ pc' = [pc EXCEPT ![p] = "rec_unlink_entry"]
  /\ UNCHANGED <<dirPresent, dirCreator, dirFiles, attempt, procAlive, seenEntry, evictedLiveHolder, overwroteLiveOwner>>

\* env-store.mjs:162: unlink(path.join(lockDir, name)) on the specific dead entry filename
RecUnlinkEntry(p) ==
  /\ procAlive[p]
  /\ pc[p] = "rec_unlink_entry"
  /\ LET e == seenEntry[p] IN
     IF dirPresent /\ e \in dirFiles THEN
       /\ evictedLiveHolder' =
            (evictedLiveHolder \/
              (\E q \in Procs : q # p /\ procAlive[q] /\ pc[q] = "held" /\ e = q))
       /\ dirFiles' = dirFiles \ {e}
     ELSE
       \* ENOENT because newer live holder has a different owner-<token>.json filename!
       /\ UNCHANGED <<dirFiles, evictedLiveHolder>>
  /\ pc' = [pc EXCEPT ![p] = "rec_rmdir"]
  /\ UNCHANGED <<dirPresent, dirCreator, attempt, procAlive, seenEntry, overwroteLiveOwner>>

\* env-store.mjs:146, 164: non-recursive rmdir(lockDir) -> succeeds ONLY if empty!
RecRmdir(p) ==
  /\ procAlive[p]
  /\ pc[p] = "rec_rmdir"
  /\ IF dirPresent /\ dirFiles = {} THEN
       /\ evictedLiveHolder' =
            (evictedLiveHolder \/
              (\E q \in Procs : q # p /\ procAlive[q] /\ pc[q] = "held"))
       /\ dirPresent' = FALSE
       /\ dirCreator' = "none"
     ELSE
       \* ENOTEMPTY or ENOENT -> leave live non-empty dir untouched
       /\ UNCHANGED <<dirPresent, dirCreator, evictedLiveHolder>>
  /\ attempt' = [attempt EXCEPT ![p] = attempt[p] + 1]
  /\ pc' = [pc EXCEPT ![p] = "try_rename"]
  /\ UNCHANGED <<dirFiles, procAlive, seenEntry, overwroteLiveOwner>>

\* Caller finishes critical section and calls release()
StartRelease(p) ==
  /\ procAlive[p]
  /\ pc[p] = "held"
  /\ pc' = [pc EXCEPT ![p] = "rel_unlink"]
  /\ UNCHANGED <<dirPresent, dirCreator, dirFiles, attempt, procAlive, seenEntry, evictedLiveHolder, overwroteLiveOwner>>

\* env-store.mjs:131: unlink(path.join(lockDir, ownerFileName)) -> only own token file
ReleaseUnlink(p) ==
  /\ procAlive[p]
  /\ pc[p] = "rel_unlink"
  /\ IF dirPresent /\ p \in dirFiles THEN
       dirFiles' = dirFiles \ {p}
     ELSE
       UNCHANGED dirFiles
  /\ pc' = [pc EXCEPT ![p] = "rel_rmdir"]
  /\ UNCHANGED <<dirPresent, dirCreator, attempt, procAlive, seenEntry, evictedLiveHolder, overwroteLiveOwner>>

\* env-store.mjs:132: non-recursive rmdir(lockDir) -> fails atomically if peer published
ReleaseRmdir(p) ==
  /\ procAlive[p]
  /\ pc[p] = "rel_rmdir"
  /\ IF dirPresent /\ dirFiles = {} THEN
       /\ evictedLiveHolder' =
            (evictedLiveHolder \/
              (\E q \in Procs : q # p /\ procAlive[q] /\ pc[q] = "held"))
       /\ dirPresent' = FALSE
       /\ dirCreator' = "none"
     ELSE
       /\ UNCHANGED <<dirPresent, dirCreator, evictedLiveHolder>>
  /\ pc' = [pc EXCEPT ![p] = "done"]
  /\ UNCHANGED <<dirFiles, attempt, procAlive, seenEntry, overwroteLiveOwner>>

ProcessCrash(p) ==
  /\ procAlive[p]
  /\ pc[p] \notin {"done", "failed", "crashed"}
  /\ procAlive' = [procAlive EXCEPT ![p] = FALSE]
  /\ pc' = [pc EXCEPT ![p] = "crashed"]
  /\ UNCHANGED <<dirPresent, dirCreator, dirFiles, attempt, seenEntry, evictedLiveHolder, overwroteLiveOwner>>

Done ==
  /\ \A p \in Procs : pc[p] \in {"done", "failed", "crashed"}
  /\ UNCHANGED vars

Next ==
  \/ \E p \in Procs :
       \/ TryPublishRename(p)
       \/ TryPublishRenameFailOnEmpty(p)
       \/ RecReaddir(p)
       \/ RecReadEntry(p)
       \/ RecUnlinkEntry(p)
       \/ RecRmdir(p)
       \/ StartRelease(p)
       \/ ReleaseUnlink(p)
       \/ ReleaseRmdir(p)
       \/ ProcessCrash(p)
  \/ Done

Spec == Init /\ [][Next]_vars

\* ---------------------------------------------------------------------------
\* Safety Invariants (unchanged from bug-finding baseline)
\* ---------------------------------------------------------------------------

TypeOK ==
  /\ dirPresent \in BOOLEAN
  /\ dirCreator \in OptOwners
  /\ dirFiles \subseteq AllOwners
  /\ \A p \in Procs :
       /\ pc[p] \in Pcs
       /\ attempt[p] \in 0..MaxAttempts
       /\ procAlive[p] \in BOOLEAN
       /\ seenEntry[p] \in OptOwners
  /\ evictedLiveHolder \in BOOLEAN
  /\ overwroteLiveOwner \in BOOLEAN

\* Property 1: At most one live process holds the prepare lock at any instant.
MutualExclusion ==
  Cardinality({p \in Procs : procAlive[p] /\ pc[p] = "held"}) <= 1

\* Property 2: No process renames or removes a lock directory owned by a live holder.
LiveOwnerNotEvicted ==
  ~evictedLiveHolder

\* Property 3: No process overwrites another live holder's owner.json metadata.
OwnerFileIntegrity ==
  ~overwroteLiveOwner

=============================================================================