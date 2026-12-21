--------------------------- MODULE PrepareLock ----------------------------
(*
 * Formal model of OpenQuantum's cross-platform directory mutex acquirePrepareLock
 * used by standalone `oq prepare`.
 *
 * Covered source code:
 *   - src/skill-suite/runtime/env-store.mjs:109-148
 *       acquirePrepareLock(lockDir, { fsOps, isAlive, staleGraceMs })
 *
 * Every action corresponds to one indivisible filesystem syscall or one await
 * boundary in acquirePrepareLock:
 *   - mkdir(lockDir): atomic directory creation (succeeds iff absent; else EEXIST)
 *   - writeFile(lockDir/owner.json): writes caller's token & pid into current lockDir
 *   - readFile(lockDir/owner.json): reads owner metadata after EEXIST or during release
 *   - stat(lockDir): checks directory mtime age against staleGraceMs when owner.json absent
 *   - rename(lockDir, graveyard): atomically moves WHATEVER directory sits at lockDir
 *   - rm(graveyard): removes caller's renamed graveyard directory
 *   - rm(lockDir): removes WHATEVER directory sits at lockDir during release
 *
 * Bounds:
 *   - 2 competing live processes (p1, p2) plus an optional dead process (p0)
 *     whose stale lock directory may already exist at Init.
 *   - MaxAttempts = 3 matches `for (let attempt = 0; attempt < 3; attempt++)`.
 *)
EXTENDS Naturals, FiniteSets

CONSTANTS
  MaxAttempts   \* Default: 3 (env-store.mjs:115)

Procs == {"p1", "p2"}
AllOwners == {"none", "p0", "p1", "p2"}
Pcs == {
  "idle",
  "try_mkdir",
  "write_owner",
  "held",
  "rel_read",
  "rel_rm",
  "eexist_read",
  "eexist_stat",
  "eexist_rename",
  "eexist_rm_graveyard",
  "done",
  "failed",
  "crashed"
}

VARIABLES
  \* On-disk directory state at `lockDir`
  dirPresent,    \* BOOLEAN: whether `lockDir` currently exists
  dirCreator,    \* AllOwners: which process created the current directory instance at `lockDir`
  dirOwner,      \* AllOwners: token/pid stored in `lockDir/owner.json` ("none" if not written yet)
  dirAgeStale,   \* BOOLEAN: whether (Date.now() - stat.mtimeMs) >= staleGraceMs

  \* Per-process state
  pc,            \* [Procs -> Pcs]
  attempt,       \* [Procs -> 0..MaxAttempts]
  procAlive,     \* [Procs -> BOOLEAN]
  seenOwner,     \* [Procs -> AllOwners]: `existing` read at line 127 or `current` read at line 120
  graveyard,     \* [Procs -> BOOLEAN]: whether `${lockDir}.stale.${token}` exists

  \* Ghost safety latches (never cleared once violated)
  evictedLiveHolder,    \* BOOLEAN: another process renamed/removed a live holder's lockDir
  overwroteLiveOwner    \* BOOLEAN: a process overwrote another live holder's owner.json

vars == <<
  dirPresent, dirCreator, dirOwner, dirAgeStale,
  pc, attempt, procAlive, seenOwner, graveyard,
  evictedLiveHolder, overwroteLiveOwner
>>

IsLiveOwner(o) ==
  o \in Procs /\ procAlive[o]

Init ==
  /\ dirPresent \in {FALSE, TRUE}
  /\ IF dirPresent THEN
       /\ dirCreator = "p0"
       /\ dirOwner \in {"none", "p0"}
       /\ dirAgeStale = TRUE
     ELSE
       /\ dirCreator = "none"
       /\ dirOwner = "none"
       /\ dirAgeStale = FALSE
  /\ pc = [p \in Procs |-> "try_mkdir"]
  /\ attempt = [p \in Procs |-> 0]
  /\ procAlive = [p \in Procs |-> TRUE]
  /\ seenOwner = [p \in Procs |-> "none"]
  /\ graveyard = [p \in Procs |-> FALSE]
  /\ evictedLiveHolder = FALSE
  /\ overwroteLiveOwner = FALSE

\* Time passes: an existing lockDir's mtime crosses staleGraceMs (5000 ms).
ClockAdvance ==
  /\ dirPresent
  /\ ~dirAgeStale
  /\ dirAgeStale' = TRUE
  /\ UNCHANGED <<
       dirPresent, dirCreator, dirOwner,
       pc, attempt, procAlive, seenOwner, graveyard,
       evictedLiveHolder, overwroteLiveOwner
     >>

\* env-store.mjs:117: await fsOps.mkdir(lockDir)
TryMkdir(p) ==
  /\ procAlive[p]
  /\ pc[p] = "try_mkdir"
  /\ IF attempt[p] >= MaxAttempts THEN
       /\ pc' = [pc EXCEPT ![p] = "failed"]
       /\ UNCHANGED <<dirPresent, dirCreator, dirOwner, dirAgeStale>>
     ELSE IF ~dirPresent THEN
       /\ dirPresent' = TRUE
       /\ dirCreator' = p
       /\ dirOwner' = "none"
       /\ dirAgeStale' = FALSE
       /\ pc' = [pc EXCEPT ![p] = "write_owner"]
     ELSE
       /\ pc' = [pc EXCEPT ![p] = "eexist_read"]
       /\ UNCHANGED <<dirPresent, dirCreator, dirOwner, dirAgeStale>>
  /\ UNCHANGED <<attempt, procAlive, seenOwner, graveyard, evictedLiveHolder, overwroteLiveOwner>>

\* env-store.mjs:118: await fsOps.writeFile(ownerFile, payload, ...)
\* Writes to path `lockDir/owner.json`. If `lockDir` was evicted and recreated by
\* another process before this write runs, this writes into the new lockDir!
WriteOwner(p) ==
  /\ procAlive[p]
  /\ pc[p] = "write_owner"
  /\ IF dirPresent THEN
       /\ overwroteLiveOwner' =
            (overwroteLiveOwner \/ (dirCreator # p /\ IsLiveOwner(dirCreator)))
       /\ dirOwner' = p
       /\ pc' = [pc EXCEPT ![p] = "held"]
     ELSE
       \* ENOENT on writeFile (propagates out of catch since error.code !== EEXIST)
       /\ pc' = [pc EXCEPT ![p] = "failed"]
       /\ UNCHANGED <<dirOwner, overwroteLiveOwner>>
  /\ UNCHANGED <<dirPresent, dirCreator, dirAgeStale, attempt, procAlive, seenOwner, graveyard, evictedLiveHolder>>

\* env-store.mjs:127-130: readFile(ownerFile) after EEXIST; if existing && isAlive(existing.pid), throw
EexistRead(p) ==
  /\ procAlive[p]
  /\ pc[p] = "eexist_read"
  /\ LET current == IF dirPresent THEN dirOwner ELSE "none" IN
     /\ seenOwner' = [seenOwner EXCEPT ![p] = current]
     /\ IF current # "none" /\ IsLiveOwner(current) THEN
          pc' = [pc EXCEPT ![p] = "failed"]
        ELSE IF current = "none" THEN
          pc' = [pc EXCEPT ![p] = "eexist_stat"]
        ELSE
          \* existing present and dead -> go straight to rename(lockDir, graveyard)
          pc' = [pc EXCEPT ![p] = "eexist_rename"]
  /\ UNCHANGED <<dirPresent, dirCreator, dirOwner, dirAgeStale, attempt, procAlive, graveyard, evictedLiveHolder, overwroteLiveOwner>>

\* env-store.mjs:131-136: when !existing, stat(lockDir) and throw if age < staleGraceMs
EexistStat(p) ==
  /\ procAlive[p]
  /\ pc[p] = "eexist_stat"
  /\ IF dirPresent /\ ~dirAgeStale THEN
       pc' = [pc EXCEPT ![p] = "failed"]
     ELSE
       pc' = [pc EXCEPT ![p] = "eexist_rename"]
  /\ UNCHANGED <<dirPresent, dirCreator, dirOwner, dirAgeStale, attempt, procAlive, seenOwner, graveyard, evictedLiveHolder, overwroteLiveOwner>>

\* env-store.mjs:137-144: unconditional fsOps.rename(lockDir, graveyard)
\* Atomically moves WHATEVER directory currently resides at `lockDir`.
EexistRename(p) ==
  /\ procAlive[p]
  /\ pc[p] = "eexist_rename"
  /\ IF dirPresent THEN
       /\ evictedLiveHolder' =
            (evictedLiveHolder \/
              (\E q \in Procs : q # p /\ procAlive[q] /\ pc[q] \in {"write_owner", "held", "rel_read", "rel_rm"} /\ dirCreator = q))
       /\ dirPresent' = FALSE
       /\ dirCreator' = "none"
       /\ dirOwner' = "none"
       /\ dirAgeStale' = FALSE
       /\ graveyard' = [graveyard EXCEPT ![p] = TRUE]
       /\ pc' = [pc EXCEPT ![p] = "eexist_rm_graveyard"]
       /\ UNCHANGED attempt
     ELSE
       \* ENOENT on rename -> continue to next attempt (line 141)
       /\ attempt' = [attempt EXCEPT ![p] = attempt[p] + 1]
       /\ pc' = [pc EXCEPT ![p] = "try_mkdir"]
       /\ UNCHANGED <<dirPresent, dirCreator, dirOwner, dirAgeStale, graveyard, evictedLiveHolder>>
  /\ UNCHANGED <<procAlive, seenOwner, overwroteLiveOwner>>

\* env-store.mjs:145: await fsOps.rm(graveyard, { recursive: true, force: true })
EexistRmGraveyard(p) ==
  /\ procAlive[p]
  /\ pc[p] = "eexist_rm_graveyard"
  /\ graveyard' = [graveyard EXCEPT ![p] = FALSE]
  /\ attempt' = [attempt EXCEPT ![p] = attempt[p] + 1]
  /\ pc' = [pc EXCEPT ![p] = "try_mkdir"]
  /\ UNCHANGED <<dirPresent, dirCreator, dirOwner, dirAgeStale, procAlive, seenOwner, evictedLiveHolder, overwroteLiveOwner>>

\* Caller finishes critical section and invokes the returned release() function
StartRelease(p) ==
  /\ procAlive[p]
  /\ pc[p] = "held"
  /\ pc' = [pc EXCEPT ![p] = "rel_read"]
  /\ UNCHANGED <<dirPresent, dirCreator, dirOwner, dirAgeStale, attempt, procAlive, seenOwner, graveyard, evictedLiveHolder, overwroteLiveOwner>>

\* env-store.mjs:120: const current = await fsOps.readFile(ownerFile, "utf8")...
ReleaseRead(p) ==
  /\ procAlive[p]
  /\ pc[p] = "rel_read"
  /\ LET current == IF dirPresent THEN dirOwner ELSE "none" IN
     /\ seenOwner' = [seenOwner EXCEPT ![p] = current]
     /\ IF current = p THEN
          pc' = [pc EXCEPT ![p] = "rel_rm"]
        ELSE
          pc' = [pc EXCEPT ![p] = "done"]
  /\ UNCHANGED <<dirPresent, dirCreator, dirOwner, dirAgeStale, attempt, procAlive, graveyard, evictedLiveHolder, overwroteLiveOwner>>

\* env-store.mjs:121-122: if (current?.token === token) await fsOps.rm(lockDir, ...)
ReleaseRm(p) ==
  /\ procAlive[p]
  /\ pc[p] = "rel_rm"
  /\ IF dirPresent THEN
       /\ evictedLiveHolder' =
            (evictedLiveHolder \/
              (\E q \in Procs : q # p /\ procAlive[q] /\ pc[q] \in {"write_owner", "held", "rel_read", "rel_rm"} /\ dirCreator = q))
       /\ dirPresent' = FALSE
       /\ dirCreator' = "none"
       /\ dirOwner' = "none"
       /\ dirAgeStale' = FALSE
     ELSE
       /\ UNCHANGED <<dirPresent, dirCreator, dirOwner, dirAgeStale, evictedLiveHolder>>
  /\ pc' = [pc EXCEPT ![p] = "done"]
  /\ UNCHANGED <<attempt, procAlive, seenOwner, graveyard, overwroteLiveOwner>>

\* Process dies unexpectedly (SIGKILL / OOM) at any point before done/failed
ProcessCrash(p) ==
  /\ procAlive[p]
  /\ pc[p] \notin {"done", "failed", "crashed"}
  /\ procAlive' = [procAlive EXCEPT ![p] = FALSE]
  /\ pc' = [pc EXCEPT ![p] = "crashed"]
  /\ UNCHANGED <<dirPresent, dirCreator, dirOwner, dirAgeStale, attempt, seenOwner, graveyard, evictedLiveHolder, overwroteLiveOwner>>

Done ==
  /\ \A p \in Procs : pc[p] \in {"done", "failed", "crashed"}
  /\ UNCHANGED vars

Next ==
  \/ ClockAdvance
  \/ \E p \in Procs :
       \/ TryMkdir(p)
       \/ WriteOwner(p)
       \/ EexistRead(p)
       \/ EexistStat(p)
       \/ EexistRename(p)
       \/ EexistRmGraveyard(p)
       \/ StartRelease(p)
       \/ ReleaseRead(p)
       \/ ReleaseRm(p)
       \/ ProcessCrash(p)
  \/ Done

Spec == Init /\ [][Next]_vars

\* ---------------------------------------------------------------------------
\* Safety Invariants
\* ---------------------------------------------------------------------------

TypeOK ==
  /\ dirPresent \in BOOLEAN
  /\ dirCreator \in AllOwners
  /\ dirOwner \in AllOwners
  /\ dirAgeStale \in BOOLEAN
  /\ \A p \in Procs :
       /\ pc[p] \in Pcs
       /\ attempt[p] \in 0..MaxAttempts
       /\ procAlive[p] \in BOOLEAN
       /\ seenOwner[p] \in AllOwners
       /\ graveyard[p] \in BOOLEAN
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