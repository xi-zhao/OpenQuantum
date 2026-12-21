--------------------------- MODULE StorageLock ----------------------------
(*
 * Formal model of OpenQuantum's cross-process lock file mutex `withLock`.
 *
 * Covered source code:
 *   - src/settings/codex/storage.mjs:29-63
 *       withLock(file, action)
 *
 * Every action models one indivisible filesystem syscall or one await boundary
 * in withLock:
 *   - fs.open(lock, "wx", 0o600): atomic exclusive file creation allocating a fresh inode
 *   - handle.writeFile(owner): writes to the process's open file descriptor (even if unlinked!)
 *   - fs.lstat(lock): reads current inode + mtime age
 *   - readOptional(lock): reads current file content at path `lock`
 *   - second readOptional(lock) === raw: re-reads content before unlink
 *   - second fs.lstat(lock).ino === stat.ino: re-reads inode before unlink
 *   - fs.unlink(lock): atomically removes WHATEVER inode currently sits at path `lock`
 *   - finally: handle.close(), readOptional(lock) === owner, fs.unlink(lock)
 *
 * Bounds:
 *   - 2 competing live processes (p1, p2) plus an optional initially-dead stale
 *     lock file from p0 (inode 1).
 *   - MaxCreates = 3 bounds distinct lock file creations per trace.
 *)
EXTENDS Naturals, FiniteSets

CONSTANTS
  MaxCreates    \* Default: 3 (1 optional stale + up to 2 live creates)

Procs == {"p1", "p2"}
AllOwners == {"none", "p0", "p1", "p2"}
Inodes == 0..MaxCreates
Pcs == {
  "try_open",
  "write_owner",
  "held",
  "rel_read",
  "rel_unlink",
  "rec_stat",
  "rec_read",
  "rec_recheck_read",
  "rec_recheck_stat",
  "rec_unlink",
  "done",
  "failed",
  "crashed"
}

VARIABLES
  \* On-disk path `lock` and inode table
  nextIno,        \* 1..(MaxCreates+1): next fresh inode number
  lockIno,        \* Inodes: inode currently linked at path `lock` (0 if absent)
  inoOwner,       \* [1..MaxCreates -> AllOwners]: owner written into each inode ("none" before writeFile)
  inoCreator,     \* [1..MaxCreates -> AllOwners]: process that created each inode via O_CREAT|O_EXCL
  inoAgeStale,    \* [1..MaxCreates -> BOOLEAN]: whether (Date.now() - stat.mtimeMs) > 30000

  \* Per-process state
  pc,             \* [Procs -> Pcs]
  procAlive,      \* [Procs -> BOOLEAN]
  heldIno,        \* [Procs -> Inodes]: inode opened by `handle`
  seenIno,        \* [Procs -> Inodes]: `stat.ino` captured at line 42
  seenStaleAge,   \* [Procs -> BOOLEAN]: age > 30000 captured at line 42
  seenRaw,        \* [Procs -> AllOwners]: `raw` captured at line 43

  \* Ghost safety latch
  unlinkedLiveLock \* BOOLEAN: another process unlinked a live holder's active lock inode

vars == <<
  nextIno, lockIno, inoOwner, inoCreator, inoAgeStale,
  pc, procAlive, heldIno, seenIno, seenStaleAge, seenRaw,
  unlinkedLiveLock
>>

IsLiveOwner(o) ==
  o \in Procs /\ procAlive[o]

LockContent ==
  IF lockIno = 0 THEN "none" ELSE inoOwner[lockIno]

Init ==
  /\ \E staleInit \in {FALSE, TRUE} :
       IF staleInit THEN
         /\ nextIno = 2
         /\ lockIno = 1
         /\ inoCreator = [i \in 1..MaxCreates |-> IF i = 1 THEN "p0" ELSE "none"]
         /\ \E staleWritten \in {FALSE, TRUE} :
              inoOwner = [i \in 1..MaxCreates |-> IF i = 1 /\ staleWritten THEN "p0" ELSE "none"]
         /\ inoAgeStale = [i \in 1..MaxCreates |-> (i = 1)]
       ELSE
         /\ nextIno = 1
         /\ lockIno = 0
         /\ inoCreator = [i \in 1..MaxCreates |-> "none"]
         /\ inoOwner = [i \in 1..MaxCreates |-> "none"]
         /\ inoAgeStale = [i \in 1..MaxCreates |-> FALSE]
  /\ pc = [p \in Procs |-> "try_open"]
  /\ procAlive = [p \in Procs |-> TRUE]
  /\ heldIno = [p \in Procs |-> 0]
  /\ seenIno = [p \in Procs |-> 0]
  /\ seenStaleAge = [p \in Procs |-> FALSE]
  /\ seenRaw = [p \in Procs |-> "none"]
  /\ unlinkedLiveLock = FALSE

\* Time passes: the currently linked lock inode crosses the 30s incomplete-creation window.
ClockAdvance ==
  /\ lockIno > 0
  /\ ~inoAgeStale[lockIno]
  /\ inoAgeStale' = [inoAgeStale EXCEPT ![lockIno] = TRUE]
  /\ UNCHANGED <<
       nextIno, lockIno, inoOwner, inoCreator,
       pc, procAlive, heldIno, seenIno, seenStaleAge, seenRaw,
       unlinkedLiveLock
     >>

\* storage.mjs:36: handle = await fs.open(lock, "wx", 0o600)
TryOpenWx(p) ==
  /\ procAlive[p]
  /\ pc[p] = "try_open"
  /\ IF lockIno = 0 THEN
       /\ IF nextIno <= MaxCreates THEN
            /\ lockIno' = nextIno
            /\ nextIno' = nextIno + 1
            /\ inoCreator' = [inoCreator EXCEPT ![nextIno] = p]
            /\ inoOwner' = [inoOwner EXCEPT ![nextIno] = "none"]
            /\ inoAgeStale' = [inoAgeStale EXCEPT ![nextIno] = FALSE]
            /\ heldIno' = [heldIno EXCEPT ![p] = nextIno]
            /\ pc' = [pc EXCEPT ![p] = "write_owner"]
          ELSE
            \* Bound reached: model deadline timeout exit
            /\ pc' = [pc EXCEPT ![p] = "failed"]
            /\ UNCHANGED <<nextIno, lockIno, inoOwner, inoCreator, inoAgeStale, heldIno>>
     ELSE
       /\ pc' = [pc EXCEPT ![p] = "rec_stat"]
       /\ UNCHANGED <<nextIno, lockIno, inoOwner, inoCreator, inoAgeStale, heldIno>>
  /\ UNCHANGED <<procAlive, seenIno, seenStaleAge, seenRaw, unlinkedLiveLock>>

\* storage.mjs:37: await handle.writeFile(owner)
\* Writes to the open file descriptor `heldIno[p]` (succeeds even if unlinked!).
WriteOwner(p) ==
  /\ procAlive[p]
  /\ pc[p] = "write_owner"
  /\ inoOwner' = [inoOwner EXCEPT ![heldIno[p]] = p]
  /\ pc' = [pc EXCEPT ![p] = "held"]
  /\ UNCHANGED <<
       nextIno, lockIno, inoCreator, inoAgeStale,
       procAlive, heldIno, seenIno, seenStaleAge, seenRaw,
       unlinkedLiveLock
     >>

\* storage.mjs:42: const stat = await fs.lstat(lock)
RecoverStat(p) ==
  /\ procAlive[p]
  /\ pc[p] = "rec_stat"
  /\ IF lockIno = 0 THEN
       \* ENOENT -> catch ignores and loops back to try_open
       /\ pc' = [pc EXCEPT ![p] = "try_open"]
       /\ UNCHANGED <<seenIno, seenStaleAge>>
     ELSE
       /\ seenIno' = [seenIno EXCEPT ![p] = lockIno]
       /\ seenStaleAge' = [seenStaleAge EXCEPT ![p] = inoAgeStale[lockIno]]
       /\ pc' = [pc EXCEPT ![p] = "rec_read"]
  /\ UNCHANGED <<nextIno, lockIno, inoOwner, inoCreator, inoAgeStale, procAlive, heldIno, seenRaw, unlinkedLiveLock>>

\* storage.mjs:43-49: raw = await readOptional(lock); evaluate stale
RecoverRead(p) ==
  /\ procAlive[p]
  /\ pc[p] = "rec_read"
  /\ LET raw == LockContent IN
     /\ seenRaw' = [seenRaw EXCEPT ![p] = raw]
     /\ LET isStale ==
          (raw = "none" /\ seenStaleAge[p]) \/
          (raw # "none" /\ ~IsLiveOwner(raw))
        IN
        IF isStale THEN
          pc' = [pc EXCEPT ![p] = "rec_recheck_read"]
        ELSE
          pc' = [pc EXCEPT ![p] = "try_open"]
  /\ UNCHANGED <<nextIno, lockIno, inoOwner, inoCreator, inoAgeStale, procAlive, heldIno, seenIno, seenStaleAge, unlinkedLiveLock>>

\* storage.mjs:50 (left conjunct): await readOptional(lock) === raw
RecoverRecheckRead(p) ==
  /\ procAlive[p]
  /\ pc[p] = "rec_recheck_read"
  /\ IF LockContent = seenRaw[p] THEN
       pc' = [pc EXCEPT ![p] = "rec_recheck_stat"]
     ELSE
       pc' = [pc EXCEPT ![p] = "try_open"]
  /\ UNCHANGED <<nextIno, lockIno, inoOwner, inoCreator, inoAgeStale, procAlive, heldIno, seenIno, seenStaleAge, seenRaw, unlinkedLiveLock>>

\* storage.mjs:50 (right conjunct): (await fs.lstat(lock)).ino === stat.ino
RecoverRecheckStat(p) ==
  /\ procAlive[p]
  /\ pc[p] = "rec_recheck_stat"
  /\ IF lockIno # 0 /\ lockIno = seenIno[p] THEN
       pc' = [pc EXCEPT ![p] = "rec_unlink"]
     ELSE
       pc' = [pc EXCEPT ![p] = "try_open"]
  /\ UNCHANGED <<nextIno, lockIno, inoOwner, inoCreator, inoAgeStale, procAlive, heldIno, seenIno, seenStaleAge, seenRaw, unlinkedLiveLock>>

\* storage.mjs:50 (body): await fs.unlink(lock)
\* Unlinks WHATEVER inode currently resides at path `lock`!
RecoverUnlink(p) ==
  /\ procAlive[p]
  /\ pc[p] = "rec_unlink"
  /\ IF lockIno # 0 THEN
       /\ unlinkedLiveLock' =
            (unlinkedLiveLock \/
              (\E q \in Procs : q # p /\ procAlive[q] /\ pc[q] \in {"write_owner", "held", "rel_read", "rel_unlink"} /\ heldIno[q] = lockIno))
       /\ lockIno' = 0
     ELSE
       /\ UNCHANGED <<lockIno, unlinkedLiveLock>>
  /\ pc' = [pc EXCEPT ![p] = "try_open"]
  /\ UNCHANGED <<nextIno, inoOwner, inoCreator, inoAgeStale, procAlive, heldIno, seenIno, seenStaleAge, seenRaw>>

\* storage.mjs:57-60: action() finishes, handle.close(), then readOptional(lock) === owner
StartRelease(p) ==
  /\ procAlive[p]
  /\ pc[p] = "held"
  /\ pc' = [pc EXCEPT ![p] = "rel_read"]
  /\ UNCHANGED <<nextIno, lockIno, inoOwner, inoCreator, inoAgeStale, procAlive, heldIno, seenIno, seenStaleAge, seenRaw, unlinkedLiveLock>>

\* storage.mjs:61 (condition): if (await readOptional(lock) === owner)
ReleaseRead(p) ==
  /\ procAlive[p]
  /\ pc[p] = "rel_read"
  /\ IF LockContent = p THEN
       pc' = [pc EXCEPT ![p] = "rel_unlink"]
     ELSE
       pc' = [pc EXCEPT ![p] = "done"]
  /\ UNCHANGED <<nextIno, lockIno, inoOwner, inoCreator, inoAgeStale, procAlive, heldIno, seenIno, seenStaleAge, seenRaw, unlinkedLiveLock>>

\* storage.mjs:61 (body): await fs.unlink(lock)
ReleaseUnlink(p) ==
  /\ procAlive[p]
  /\ pc[p] = "rel_unlink"
  /\ IF lockIno # 0 THEN
       /\ unlinkedLiveLock' =
            (unlinkedLiveLock \/
              (\E q \in Procs : q # p /\ procAlive[q] /\ pc[q] \in {"write_owner", "held", "rel_read", "rel_unlink"} /\ heldIno[q] = lockIno))
       /\ lockIno' = 0
     ELSE
       /\ UNCHANGED <<lockIno, unlinkedLiveLock>>
  /\ pc' = [pc EXCEPT ![p] = "done"]
  /\ UNCHANGED <<nextIno, inoOwner, inoCreator, inoAgeStale, procAlive, heldIno, seenIno, seenStaleAge, seenRaw>>

\* storage.mjs:52: deadline timeout while waiting to acquire
TimeoutFail(p) ==
  /\ procAlive[p]
  /\ pc[p] = "try_open"
  /\ lockIno # 0
  /\ pc' = [pc EXCEPT ![p] = "failed"]
  /\ UNCHANGED <<nextIno, lockIno, inoOwner, inoCreator, inoAgeStale, procAlive, heldIno, seenIno, seenStaleAge, seenRaw, unlinkedLiveLock>>

\* Process dies unexpectedly before releasing lock
ProcessCrash(p) ==
  /\ procAlive[p]
  /\ pc[p] \notin {"done", "failed", "crashed"}
  /\ procAlive' = [procAlive EXCEPT ![p] = FALSE]
  /\ pc' = [pc EXCEPT ![p] = "crashed"]
  /\ UNCHANGED <<nextIno, lockIno, inoOwner, inoCreator, inoAgeStale, heldIno, seenIno, seenStaleAge, seenRaw, unlinkedLiveLock>>

Done ==
  /\ \A p \in Procs : pc[p] \in {"done", "failed", "crashed"}
  /\ UNCHANGED vars

Next ==
  \/ ClockAdvance
  \/ \E p \in Procs :
       \/ TryOpenWx(p)
       \/ WriteOwner(p)
       \/ RecoverStat(p)
       \/ RecoverRead(p)
       \/ RecoverRecheckRead(p)
       \/ RecoverRecheckStat(p)
       \/ RecoverUnlink(p)
       \/ StartRelease(p)
       \/ ReleaseRead(p)
       \/ ReleaseUnlink(p)
       \/ TimeoutFail(p)
       \/ ProcessCrash(p)
  \/ Done

Spec == Init /\ [][Next]_vars

\* ---------------------------------------------------------------------------
\* Safety Invariants
\* ---------------------------------------------------------------------------

TypeOK ==
  /\ nextIno \in 1..(MaxCreates + 1)
  /\ lockIno \in Inodes
  /\ \A i \in 1..MaxCreates :
       /\ inoOwner[i] \in AllOwners
       /\ inoCreator[i] \in AllOwners
       /\ inoAgeStale[i] \in BOOLEAN
  /\ \A p \in Procs :
       /\ pc[p] \in Pcs
       /\ procAlive[p] \in BOOLEAN
       /\ heldIno[p] \in Inodes
       /\ seenIno[p] \in Inodes
       /\ seenStaleAge[p] \in BOOLEAN
       /\ seenRaw[p] \in AllOwners
  /\ unlinkedLiveLock \in BOOLEAN

\* Property 1: At most one live process executes action() under withLock at once.
MutualExclusion ==
  Cardinality({p \in Procs : procAlive[p] /\ pc[p] = "held"}) <= 1

\* Property 2: No process unlinks an active lock inode held by another live process.
LiveLockNeverUnlinkedByOther ==
  ~unlinkedLiveLock

=============================================================================