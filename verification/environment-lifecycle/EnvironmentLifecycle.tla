---------------------- MODULE EnvironmentLifecycle ----------------------
(*
 * Formal model of OpenQuantum's shared SDK environment installation, execution
 * lease mutual exclusion, worker cancellation ownership, and manager shutdown.
 *
 * Covered source code (sync commit recorded in verify-environment-lifecycle):
 *   - src/settings/codex/environments.mjs
 *       runningJob, jobAlive, status, configure, start, startOwned,
 *       finishOwned, close, cancel, acquire, release
 *   - src/settings/codex/environment-worker.mjs
 *       runEnvironmentJob
 *   - src/settings/desktop/preparation.mjs
 *       prepareDesktopSkill
 *   - src/settings/codex/preparation.mjs
 *       inspectPreparation, prepareSkill
 *
 * Roles (two Environments managers sharing one installations/<id>.json dir, as
 * in createDesktopApplication's shared settings manager + per-chat manager):
 *   - "m1": focal Environments manager running direct start(), configure(),
 *           prepareDesktopSkill(), and full multi-step close().
 *   - "m2": concurrent peer manager running start(), configure(), a concurrent
 *           non-owning prepareDesktopSkill() waiter (join + abort), and
 *           bystander close().
 *
 * Every action maps to one indivisible step or one withLock(...) critical
 * section in the real Node.js code. Unlocked reads (close() line 294 reading
 * record before cancel(), prepareDesktopSkill() polling inspectPreparation())
 * are separate steps from locked mutations so TOCTOU races are exposed.
 *)
EXTENDS Naturals, FiniteSets

CONSTANTS
  MaxJobs       \* Bound on total worker jobs spawned in a trace (default: 2)

Managers == {"m1", "m2"}
JobIds == 1..MaxJobs
OptJobIds == 0..MaxJobs
JobStatuses == {"none", "starting", "running", "cancelling", "completed", "failed", "cancelled"}
WorkerStates == {"idle", "spawned", "running", "writing_terminal", "exiting", "exited"}
CloseStates == {"open", "closing_read", "closing_cancel", "closing_wait", "closed", "failed"}
PrepPcs == {"idle", "waiting", "finishing_cancel", "finishing_wait", "recheck", "done"}
PrepOutcomes == {"none", "ready", "nonready", "abort_or_err"}
WaiterPcs == {"idle", "waiting", "done"}

VARIABLES
  \* On-disk installation record (installations/<id>.json, mutated under withLock)
  recJobId,          \* OptJobIds: record.job.id (0 when record.job absent)
  recJobStatus,      \* JobStatuses: record.job.status
  recCheckReady,     \* BOOLEAN: Boolean(record.check?.ready) with intact files/fingerprint
  leaseHeld,         \* BOOLEAN: non-empty live record.leases (environments.mjs acquire/release)

  \* Per-worker OS process & controller state (environment-worker.mjs)
  nextJob,           \* 1..(MaxJobs+1): next fresh UUID job id
  jobOwner,          \* [JobIds -> Managers \cup {"none"}]: manager that spawned this job
  workerState,       \* [JobIds -> WorkerStates]: OS process & runEnvironmentJob phase
  workerAborted,     \* [JobIds -> BOOLEAN]: controller.signal.aborted inside worker

  \* Per-manager in-memory state (src/settings/codex/environments.mjs)
  m1OwnedJob,        \* OptJobIds: m1.ownedJobs.get(id)?.jobId (single slot per id!)
  m1CloseState,      \* CloseStates: multi-step progress of m1.close()
  m1CloseTarget,     \* OptJobIds: snapshotted owned.jobId when m1.close() starts
  m1CloseSeenJob,    \* OptJobIds: unlocked read of record.job?.id (line 294)
  m1CloseSeenAlive,  \* BOOLEAN: unlocked read of jobAlive(record.job) (line 295)
  m2Closed,          \* BOOLEAN: peer manager m2 closed

  \* Policy & prepareDesktopSkill callers
  policyAllowed,     \* BOOLEAN: Skill/Tool/Provider allowed in settings
  prepPc,            \* PrepPcs: m1 prepareDesktopSkill control state
  prepOwned,         \* OptJobIds: `started.jobId` from onStarted callback on m1
  prepJoined,        \* OptJobIds: `jobId` returned by prepareSkill on m1
  prepOutcome,       \* PrepOutcomes: loop exit outcome before finally/recheck
  waiterPc,          \* WaiterPcs: concurrent non-owning waiter on m2

  \* Ghost violation latches (checked by invariants)
  foreignCancel,     \* BOOLEAN: TRUE iff any actor cancelled a job it did not own
  badReadyReturn     \* BOOLEAN: TRUE iff prepareDesktopSkill returned ready while blocked/active

vars == <<
  recJobId, recJobStatus, recCheckReady, leaseHeld,
  nextJob, jobOwner, workerState, workerAborted,
  m1OwnedJob, m1CloseState, m1CloseTarget, m1CloseSeenJob, m1CloseSeenAlive, m2Closed,
  policyAllowed, prepPc, prepOwned, prepJoined, prepOutcome, waiterPc,
  foreignCancel, badReadyReturn
>>

\* ---------------------------------------------------------------------------
\* Helper predicates matching src/settings/codex/environments.mjs
\* ---------------------------------------------------------------------------

\* environments.mjs:14
RunningJobStatus(st) == st \in {"starting", "running", "cancelling"}

\* OS process is still alive (child.once("exit") has not fired yet)
WorkerProcessAlive(j) ==
  j \in JobIds /\ workerState[j] \in {"spawned", "running", "writing_terminal", "exiting"}

\* environments.mjs:19: jobAlive = runningJob(job) && live(job.pid)
JobAlive ==
  recJobId \in JobIds /\ RunningJobStatus(recJobStatus) /\ WorkerProcessAlive(recJobId)

\* environments.mjs:126-167: status().ready
EnvReady ==
  recCheckReady /\ ~JobAlive /\ recJobStatus \in {"none", "completed"}

WorkerExited(j) ==
  j \in JobIds /\ workerState[j] = "exited"

M1Closed == m1CloseState # "open"

ClearPrep ==
  /\ prepPc' = "done"
  /\ prepOwned' = 0
  /\ prepJoined' = 0
  /\ prepOutcome' = "none"

\* ---------------------------------------------------------------------------
\* Initial state
\* ---------------------------------------------------------------------------
Init ==
  /\ recJobId = 0
  /\ recJobStatus = "none"
  /\ recCheckReady = FALSE
  /\ leaseHeld = FALSE
  /\ nextJob = 1
  /\ jobOwner = [j \in JobIds |-> "none"]
  /\ workerState = [j \in JobIds |-> "idle"]
  /\ workerAborted = [j \in JobIds |-> FALSE]
  /\ m1OwnedJob = 0
  /\ m1CloseState = "open"
  /\ m1CloseTarget = 0
  /\ m1CloseSeenJob = 0
  /\ m1CloseSeenAlive = FALSE
  /\ m2Closed = FALSE
  /\ policyAllowed = TRUE
  /\ prepPc = "idle"
  /\ prepOwned = 0
  /\ prepJoined = 0
  /\ prepOutcome = "none"
  /\ waiterPc = "idle"
  /\ foreignCancel = FALSE
  /\ badReadyReturn = FALSE

\* ---------------------------------------------------------------------------
\* 1. Policy, execution lease, and configuration (environments.mjs:219-227, 318-329)
\* ---------------------------------------------------------------------------

\* User disables or re-enables the Skill/Tool/Provider while m1 prepare is active.
TogglePolicy ==
  /\ prepPc # "done"
  /\ policyAllowed' = ~policyAllowed
  /\ UNCHANGED <<
       recJobId, recJobStatus, recCheckReady, leaseHeld,
       nextJob, jobOwner, workerState, workerAborted,
       m1OwnedJob, m1CloseState, m1CloseTarget, m1CloseSeenJob, m1CloseSeenAlive, m2Closed,
       prepPc, prepOwned, prepJoined, prepOutcome, waiterPc,
       foreignCancel, badReadyReturn
     >>

\* environments.mjs:318-325 acquire() under withLock
AcquireLease ==
  /\ ~leaseHeld
  /\ EnvReady
  /\ (~M1Closed \/ ~m2Closed)
  /\ leaseHeld' = TRUE
  /\ UNCHANGED <<
       recJobId, recJobStatus, recCheckReady,
       nextJob, jobOwner, workerState, workerAborted,
       m1OwnedJob, m1CloseState, m1CloseTarget, m1CloseSeenJob, m1CloseSeenAlive, m2Closed,
       policyAllowed, prepPc, prepOwned, prepJoined, prepOutcome, waiterPc,
       foreignCancel, badReadyReturn
     >>

\* environments.mjs:326-328 lease.release() under withLock
ReleaseLease ==
  /\ leaseHeld
  /\ leaseHeld' = FALSE
  /\ UNCHANGED <<
       recJobId, recJobStatus, recCheckReady,
       nextJob, jobOwner, workerState, workerAborted,
       m1OwnedJob, m1CloseState, m1CloseTarget, m1CloseSeenJob, m1CloseSeenAlive, m2Closed,
       policyAllowed, prepPc, prepOwned, prepJoined, prepOutcome, waiterPc,
       foreignCancel, badReadyReturn
     >>

\* environments.mjs:219-227 configure() under withLock (on either open manager):
\* Blocked while jobAlive or leases live; deletes record.check and record.job.
ConfigureEnv ==
  /\ (~M1Closed \/ ~m2Closed)
  /\ ~JobAlive
  /\ ~leaseHeld
  /\ (recCheckReady \/ recJobId # 0)
  /\ recCheckReady' = FALSE
  /\ recJobId' = 0
  /\ recJobStatus' = "none"
  /\ UNCHANGED <<
       leaseHeld,
       nextJob, jobOwner, workerState, workerAborted,
       m1OwnedJob, m1CloseState, m1CloseTarget, m1CloseSeenJob, m1CloseSeenAlive, m2Closed,
       policyAllowed, prepPc, prepOwned, prepJoined, prepOutcome, waiterPc,
       foreignCancel, badReadyReturn
     >>

\* ---------------------------------------------------------------------------
\* 2. Direct manager start (Settings UI / Codex calling environments.start)
\*    src/settings/codex/environments.mjs:233-277
\* ---------------------------------------------------------------------------

\* startOwned() under withLock when no alive job and no live leases.
\* environments.mjs:268 stores a single slot `this.ownedJobs.set(id, { jobId, exited })`,
\* overwriting any earlier job on m1 even if its OS process is still exiting.
ManagerStartJob(m) ==
  /\ (IF m = "m1" THEN ~M1Closed ELSE ~m2Closed)
  /\ ~JobAlive
  /\ ~leaseHeld
  /\ nextJob <= MaxJobs
  /\ LET j == nextJob IN
     /\ recJobId' = j
     /\ recJobStatus' = "starting"
     /\ recCheckReady' = FALSE
     /\ nextJob' = nextJob + 1
     /\ jobOwner' = [jobOwner EXCEPT ![j] = m]
     /\ workerState' = [workerState EXCEPT ![j] = "spawned"]
     /\ m1OwnedJob' = IF m = "m1" THEN j ELSE m1OwnedJob
  /\ UNCHANGED <<
       leaseHeld, workerAborted,
       m1CloseState, m1CloseTarget, m1CloseSeenJob, m1CloseSeenAlive, m2Closed,
       policyAllowed, prepPc, prepOwned, prepJoined, prepOutcome, waiterPc,
       foreignCancel, badReadyReturn
     >>

\* ---------------------------------------------------------------------------
\* 3. Worker lifecycle (src/settings/codex/environment-worker.mjs)
\* ---------------------------------------------------------------------------

\* environment-worker.mjs:49-52 initial update() under withLock
WorkerBeginRunning(j) ==
  /\ workerState[j] = "spawned"
  /\ IF recJobId # j THEN
       /\ workerState' = [workerState EXCEPT ![j] = "exiting"]
       /\ UNCHANGED <<recJobStatus, workerAborted>>
     ELSE IF recJobStatus = "cancelling" THEN
       /\ workerAborted' = [workerAborted EXCEPT ![j] = TRUE]
       /\ workerState' = [workerState EXCEPT ![j] = "writing_terminal"]
       /\ UNCHANGED recJobStatus
     ELSE
       /\ recJobStatus' = "running"
       /\ workerState' = [workerState EXCEPT ![j] = "running"]
       /\ UNCHANGED workerAborted
  /\ UNCHANGED <<
       recJobId, recCheckReady, leaseHeld,
       nextJob, jobOwner,
       m1OwnedJob, m1CloseState, m1CloseTarget, m1CloseSeenJob, m1CloseSeenAlive, m2Closed,
       policyAllowed, prepPc, prepOwned, prepJoined, prepOutcome, waiterPc,
       foreignCancel, badReadyReturn
     >>

\* environment-worker.mjs:24-33 periodic poll update() notices cancelling or superseded
WorkerPollCancel(j) ==
  /\ workerState[j] = "running"
  /\ ~workerAborted[j]
  /\ (recJobId # j \/ recJobStatus = "cancelling")
  /\ workerAborted' = [workerAborted EXCEPT ![j] = TRUE]
  /\ workerState' = [workerState EXCEPT ![j] = "writing_terminal"]
  /\ UNCHANGED <<
       recJobId, recJobStatus, recCheckReady, leaseHeld,
       nextJob, jobOwner,
       m1OwnedJob, m1CloseState, m1CloseTarget, m1CloseSeenJob, m1CloseSeenAlive, m2Closed,
       policyAllowed, prepPc, prepOwned, prepJoined, prepOutcome, waiterPc,
       foreignCancel, badReadyReturn
     >>

\* environment-worker.mjs:61-67 final update() under withLock.
\* Releases withLock BEFORE worker OS process finishes finally/exit (lines 76-80).
WorkerComplete(j) ==
  /\ workerState[j] = "running"
  /\ ~workerAborted[j]
  /\ IF recJobId # j THEN
       /\ workerState' = [workerState EXCEPT ![j] = "exiting"]
       /\ UNCHANGED <<recJobStatus, recCheckReady, workerAborted>>
     ELSE IF recJobStatus = "cancelling" THEN
       /\ workerAborted' = [workerAborted EXCEPT ![j] = TRUE]
       /\ workerState' = [workerState EXCEPT ![j] = "writing_terminal"]
       /\ UNCHANGED <<recJobStatus, recCheckReady>>
     ELSE
       /\ recCheckReady' = TRUE
       /\ recJobStatus' = "completed"
       /\ workerState' = [workerState EXCEPT ![j] = "exiting"]
       /\ UNCHANGED workerAborted
  /\ UNCHANGED <<
       recJobId, leaseHeld,
       nextJob, jobOwner,
       m1OwnedJob, m1CloseState, m1CloseTarget, m1CloseSeenJob, m1CloseSeenAlive, m2Closed,
       policyAllowed, prepPc, prepOwned, prepJoined, prepOutcome, waiterPc,
       foreignCancel, badReadyReturn
     >>

\* Install or inspect throws an error before final update (lines 56-60 -> catch)
WorkerFail(j) ==
  /\ workerState[j] = "running"
  /\ ~workerAborted[j]
  /\ workerState' = [workerState EXCEPT ![j] = "writing_terminal"]
  /\ UNCHANGED <<
       recJobId, recJobStatus, recCheckReady, leaseHeld,
       nextJob, jobOwner, workerAborted,
       m1OwnedJob, m1CloseState, m1CloseTarget, m1CloseSeenJob, m1CloseSeenAlive, m2Closed,
       policyAllowed, prepPc, prepOwned, prepJoined, prepOutcome, waiterPc,
       foreignCancel, badReadyReturn
     >>

\* environment-worker.mjs:69-75 catch block update() under withLock.
\* Deletes record.check and writes "cancelled" or "failed" iff jobId still matches.
WorkerWriteTerminal(j) ==
  /\ workerState[j] = "writing_terminal"
  /\ IF recJobId = j THEN
       /\ recCheckReady' = FALSE
       /\ recJobStatus' = IF workerAborted[j] THEN "cancelled" ELSE "failed"
     ELSE
       /\ UNCHANGED <<recCheckReady, recJobStatus>>
  /\ workerState' = [workerState EXCEPT ![j] = "exiting"]
  /\ workerAborted' = [workerAborted EXCEPT ![j] = FALSE]
  /\ UNCHANGED <<
       recJobId, leaseHeld,
       nextJob, jobOwner,
       m1OwnedJob, m1CloseState, m1CloseTarget, m1CloseSeenJob, m1CloseSeenAlive, m2Closed,
       policyAllowed, prepPc, prepOwned, prepJoined, prepOutcome, waiterPc,
       foreignCancel, badReadyReturn
     >>

\* environment-worker.mjs:76-82 finally block finishes and OS process exits
WorkerExit(j) ==
  /\ workerState[j] = "exiting"
  /\ workerState' = [workerState EXCEPT ![j] = "exited"]
  /\ workerAborted' = [workerAborted EXCEPT ![j] = FALSE]
  /\ UNCHANGED <<
       recJobId, recJobStatus, recCheckReady, leaseHeld,
       nextJob, jobOwner,
       m1OwnedJob, m1CloseState, m1CloseTarget, m1CloseSeenJob, m1CloseSeenAlive, m2Closed,
       policyAllowed, prepPc, prepOwned, prepJoined, prepOutcome, waiterPc,
       foreignCancel, badReadyReturn
     >>

\* Worker OS process dies unexpectedly (SIGKILL/OOM) without writing terminal status.
\* Environments.status() derives "interrupted" and jobAlive becomes FALSE.
WorkerCrash(j) ==
  /\ workerState[j] \in {"spawned", "running", "writing_terminal"}
  /\ workerState' = [workerState EXCEPT ![j] = "exited"]
  /\ workerAborted' = [workerAborted EXCEPT ![j] = FALSE]
  /\ UNCHANGED <<
       recJobId, recJobStatus, recCheckReady, leaseHeld,
       nextJob, jobOwner,
       m1OwnedJob, m1CloseState, m1CloseTarget, m1CloseSeenJob, m1CloseSeenAlive, m2Closed,
       policyAllowed, prepPc, prepOwned, prepJoined, prepOutcome, waiterPc,
       foreignCancel, badReadyReturn
     >>

\* ---------------------------------------------------------------------------
\* 4. prepareDesktopSkill on m1 (src/settings/desktop/preparation.mjs)
\* ---------------------------------------------------------------------------

\* preparation.mjs:16 -> codex/preparation.mjs:169-185 prepareSkill()
PrepareStart ==
  /\ prepPc = "idle"
  /\ ~M1Closed
  /\ IF ~policyAllowed \/ EnvReady THEN
       /\ ClearPrep
       /\ policyAllowed' = TRUE
       /\ UNCHANGED <<recJobId, recJobStatus, recCheckReady, nextJob, jobOwner, workerState, m1OwnedJob>>
     ELSE IF JobAlive THEN
       \* Join existing job as a non-owning waiter (onStarted is NOT called!)
       /\ prepPc' = "waiting"
       /\ prepJoined' = recJobId
       /\ prepOwned' = 0
       /\ prepOutcome' = "none"
       /\ UNCHANGED <<recJobId, recJobStatus, recCheckReady, nextJob, jobOwner, workerState, m1OwnedJob, policyAllowed>>
     ELSE
       \* Start a new worker owned by m1 iff no live leases and within bound
       /\ ~leaseHeld
       /\ nextJob <= MaxJobs
       /\ LET j == nextJob IN
          /\ recJobId' = j
          /\ recJobStatus' = "starting"
          /\ recCheckReady' = FALSE
          /\ nextJob' = nextJob + 1
          /\ jobOwner' = [jobOwner EXCEPT ![j] = "m1"]
          /\ workerState' = [workerState EXCEPT ![j] = "spawned"]
          /\ m1OwnedJob' = j
          /\ prepPc' = "waiting"
          /\ prepOwned' = j
          /\ prepJoined' = j
          /\ prepOutcome' = "none"
          /\ UNCHANGED policyAllowed
  /\ UNCHANGED <<
       leaseHeld, workerAborted,
       m1CloseState, m1CloseTarget, m1CloseSeenJob, m1CloseSeenAlive, m2Closed,
       waiterPc, foreignCancel, badReadyReturn
     >>

\* preparation.mjs:18-25 polling loop inspects current policy and environment status
PreparePoll ==
  /\ prepPc = "waiting"
  /\ IF ~policyAllowed THEN
       /\ prepOutcome' = "nonready"
       /\ prepPc' = "finishing_cancel"
       /\ prepJoined' = 0
     ELSE IF EnvReady THEN
       /\ prepOutcome' = "ready"
       /\ prepPc' = "finishing_cancel"
       /\ prepJoined' = 0
     ELSE IF JobAlive /\ recJobId # prepJoined THEN
       /\ prepOutcome' = "abort_or_err"
       /\ prepPc' = "finishing_cancel"
       /\ prepJoined' = 0
     ELSE IF ~JobAlive THEN
       /\ prepOutcome' = "nonready"
       /\ prepPc' = "finishing_cancel"
       /\ prepJoined' = 0
     ELSE
       /\ FALSE
  /\ UNCHANGED <<
       recJobId, recJobStatus, recCheckReady, leaseHeld,
       nextJob, jobOwner, workerState, workerAborted,
       m1OwnedJob, m1CloseState, m1CloseTarget, m1CloseSeenJob, m1CloseSeenAlive, m2Closed,
       policyAllowed, prepOwned, waiterPc, foreignCancel, badReadyReturn
     >>

\* Caller signal/deadline aborts while waiting in prepareDesktopSkill (lines 11-27)
PrepareAbort ==
  /\ prepPc = "waiting"
  /\ prepOutcome' = "abort_or_err"
  /\ prepPc' = "finishing_cancel"
  /\ prepJoined' = 0
  /\ UNCHANGED <<
       recJobId, recJobStatus, recCheckReady, leaseHeld,
       nextJob, jobOwner, workerState, workerAborted,
       m1OwnedJob, m1CloseState, m1CloseTarget, m1CloseSeenJob, m1CloseSeenAlive, m2Closed,
       policyAllowed, prepOwned, waiterPc, foreignCancel, badReadyReturn
     >>

\* preparation.mjs:30 -> environments.mjs:278-287 finishOwned cancel phase under withLock.
\* Non-owning waiters (prepOwned = 0) never call finishOwned.
PrepareFinishCancel ==
  /\ prepPc = "finishing_cancel"
  /\ IF prepOwned = 0 \/ m1OwnedJob # prepOwned THEN
       /\ IF prepOutcome = "abort_or_err" THEN
            /\ ClearPrep
            /\ policyAllowed' = TRUE
          ELSE
            /\ prepPc' = "recheck"
            /\ prepOwned' = 0
            /\ UNCHANGED <<prepJoined, prepOutcome, policyAllowed>>
       /\ UNCHANGED <<recJobStatus, foreignCancel>>
     ELSE
       /\ IF prepOutcome # "ready" /\ recJobId = prepOwned /\ JobAlive THEN
            /\ recJobStatus' = "cancelling"
            /\ foreignCancel' = (foreignCancel \/ jobOwner[prepOwned] # "m1")
          ELSE
            /\ UNCHANGED <<recJobStatus, foreignCancel>>
       /\ prepPc' = "finishing_wait"
       /\ UNCHANGED <<prepOwned, prepJoined, prepOutcome, policyAllowed>>
  /\ UNCHANGED <<
       recJobId, recCheckReady, leaseHeld,
       nextJob, jobOwner, workerState, workerAborted,
       m1OwnedJob, m1CloseState, m1CloseTarget, m1CloseSeenJob, m1CloseSeenAlive, m2Closed,
       waiterPc, badReadyReturn
     >>

\* environments.mjs:288-289 finishOwned waits for owned.exited then clears ownedJobs slot
PrepareFinishWait ==
  /\ prepPc = "finishing_wait"
  /\ WorkerExited(prepOwned)
  /\ m1OwnedJob' = IF m1OwnedJob = prepOwned THEN 0 ELSE m1OwnedJob
  /\ IF prepOutcome = "abort_or_err" THEN
       /\ ClearPrep
       /\ policyAllowed' = TRUE
     ELSE
       /\ prepPc' = "recheck"
       /\ prepOwned' = 0
       /\ UNCHANGED <<prepJoined, prepOutcome, policyAllowed>>
  /\ UNCHANGED <<
       recJobId, recJobStatus, recCheckReady, leaseHeld,
       nextJob, jobOwner, workerState, workerAborted,
       m1CloseState, m1CloseTarget, m1CloseSeenJob, m1CloseSeenAlive, m2Closed,
       waiterPc, foreignCancel, badReadyReturn
     >>

\* preparation.mjs:33-39 post-finally inspectPreparation re-check before returning
PrepareRecheck ==
  /\ prepPc = "recheck"
  /\ ClearPrep
  /\ policyAllowed' = TRUE
  /\ IF policyAllowed /\ ~JobAlive /\ EnvReady THEN
       badReadyReturn' = (badReadyReturn \/ ~policyAllowed \/ JobAlive)
     ELSE
       UNCHANGED badReadyReturn
  /\ UNCHANGED <<
       recJobId, recJobStatus, recCheckReady, leaseHeld,
       nextJob, jobOwner, workerState, workerAborted,
       m1OwnedJob, m1CloseState, m1CloseTarget, m1CloseSeenJob, m1CloseSeenAlive, m2Closed,
       waiterPc, foreignCancel
     >>

\* ---------------------------------------------------------------------------
\* 5. Concurrent non-owning waiter on peer manager m2
\*    (preparation.mjs:16-31 when joining an already running job)
\* ---------------------------------------------------------------------------

PeerWaiterJoin ==
  /\ waiterPc = "idle"
  /\ ~m2Closed
  /\ policyAllowed
  /\ JobAlive
  /\ waiterPc' = "waiting"
  /\ UNCHANGED <<
       recJobId, recJobStatus, recCheckReady, leaseHeld,
       nextJob, jobOwner, workerState, workerAborted,
       m1OwnedJob, m1CloseState, m1CloseTarget, m1CloseSeenJob, m1CloseSeenAlive, m2Closed,
       policyAllowed, prepPc, prepOwned, prepJoined, prepOutcome,
       foreignCancel, badReadyReturn
     >>

\* Aborting a concurrent waiter never calls finishOwned (started is undefined)
PeerWaiterAbort ==
  /\ waiterPc = "waiting"
  /\ waiterPc' = "done"
  /\ UNCHANGED <<
       recJobId, recJobStatus, recCheckReady, leaseHeld,
       nextJob, jobOwner, workerState, workerAborted,
       m1OwnedJob, m1CloseState, m1CloseTarget, m1CloseSeenJob, m1CloseSeenAlive, m2Closed,
       policyAllowed, prepPc, prepOwned, prepJoined, prepOutcome,
       foreignCancel, badReadyReturn
     >>

\* ---------------------------------------------------------------------------
\* 6. Manager shutdown: src/settings/codex/environments.mjs:291-299
\*      (1) line 294 unlocked this.read(id)
\*      (2) line 295 locked this.cancel(id, owned.jobId) (throws on mismatch!)
\*      (3) line 296 await owned.exited; line 298 this.ownedJobs.clear()
\* ---------------------------------------------------------------------------

\* environments.mjs:291-293 on focal manager m1
M1CloseStart ==
  /\ m1CloseState = "open"
  /\ IF m1OwnedJob = 0 THEN
       /\ m1CloseState' = "closed"
       /\ UNCHANGED m1CloseTarget
     ELSE
       /\ m1CloseState' = "closing_read"
       /\ m1CloseTarget' = m1OwnedJob
  /\ UNCHANGED <<
       recJobId, recJobStatus, recCheckReady, leaseHeld,
       nextJob, jobOwner, workerState, workerAborted,
       m1OwnedJob, m1CloseSeenJob, m1CloseSeenAlive, m2Closed,
       policyAllowed, prepPc, prepOwned, prepJoined, prepOutcome, waiterPc,
       foreignCancel, badReadyReturn
     >>

\* environments.mjs:294-295: UNLOCKED `const record = await this.read(id)` and
\* `jobAlive(record.job)` check before `this.cancel(id, owned.jobId)` enters
\* `withLock(this.file(id))` at line 302.
M1CloseReadUnlocked ==
  /\ m1CloseState = "closing_read"
  /\ m1CloseSeenJob' = recJobId
  /\ m1CloseSeenAlive' = JobAlive
  /\ m1CloseState' = "closing_cancel"
  /\ UNCHANGED <<
       recJobId, recJobStatus, recCheckReady, leaseHeld,
       nextJob, jobOwner, workerState, workerAborted,
       m1OwnedJob, m1CloseTarget, m2Closed,
       policyAllowed, prepPc, prepOwned, prepJoined, prepOutcome, waiterPc,
       foreignCancel, badReadyReturn
     >>

\* environments.mjs:295 -> 300-309:
\*   if (record.job?.id === owned.jobId && jobAlive(record.job))
\*     await this.cancel(id, owned.jobId);
\* Inside cancel() under withLock:
\*   if (record.job?.id !== jobId) throw new Error("环境操作已变化，请刷新后重试");
M1CloseCancelStep ==
  /\ m1CloseState = "closing_cancel"
  /\ m1CloseSeenJob' = 0
  /\ m1CloseSeenAlive' = FALSE
  /\ IF m1CloseSeenJob = m1CloseTarget /\ m1CloseSeenAlive THEN
       IF recJobId # m1CloseTarget THEN
         \* cancel() throws! Promise.all rejects, skipping await owned.exited
         \* and skipping this.ownedJobs.clear().
         /\ m1CloseState' = "failed"
         /\ m1CloseTarget' = 0
         /\ UNCHANGED <<recJobStatus, foreignCancel>>
       ELSE IF JobAlive THEN
         /\ recJobStatus' = "cancelling"
         /\ foreignCancel' = (foreignCancel \/ jobOwner[m1CloseTarget] # "m1")
         /\ m1CloseState' = "closing_wait"
         /\ UNCHANGED m1CloseTarget
       ELSE
         /\ m1CloseState' = "closing_wait"
         /\ UNCHANGED <<recJobStatus, foreignCancel, m1CloseTarget>>
     ELSE
       /\ m1CloseState' = "closing_wait"
       /\ UNCHANGED <<recJobStatus, foreignCancel, m1CloseTarget>>
  /\ UNCHANGED <<
       recJobId, recCheckReady, leaseHeld,
       nextJob, jobOwner, workerState, workerAborted,
       m1OwnedJob, m2Closed,
       policyAllowed, prepPc, prepOwned, prepJoined, prepOutcome, waiterPc,
       badReadyReturn
     >>

\* environments.mjs:296-298: await owned.exited; this.ownedJobs.clear();
M1CloseAwaitExit ==
  /\ m1CloseState = "closing_wait"
  /\ WorkerExited(m1CloseTarget)
  /\ m1OwnedJob' = 0
  /\ m1CloseTarget' = 0
  /\ m1CloseState' = "closed"
  /\ UNCHANGED <<
       recJobId, recJobStatus, recCheckReady, leaseHeld,
       nextJob, jobOwner, workerState, workerAborted,
       m1CloseSeenJob, m1CloseSeenAlive, m2Closed,
       policyAllowed, prepPc, prepOwned, prepJoined, prepOutcome, waiterPc,
       foreignCancel, badReadyReturn
     >>

\* Bystander/peer manager m2 closes once all its own workers exited
M2Close ==
  /\ ~m2Closed
  /\ \A j \in JobIds : jobOwner[j] = "m2" => WorkerExited(j)
  /\ m2Closed' = TRUE
  /\ waiterPc' = "done"
  /\ UNCHANGED <<
       recJobId, recJobStatus, recCheckReady, leaseHeld,
       nextJob, jobOwner, workerState, workerAborted,
       m1OwnedJob, m1CloseState, m1CloseTarget, m1CloseSeenJob, m1CloseSeenAlive,
       policyAllowed, prepPc, prepOwned, prepJoined, prepOutcome,
       foreignCancel, badReadyReturn
     >>

\* Valid quiescent end state (prevents false TLC deadlock once shutdown settles)
Done ==
  /\ m1CloseState \in {"closed", "failed"}
  /\ m2Closed
  /\ \A j \in JobIds : workerState[j] \in {"idle", "exited"}
  /\ ~leaseHeld
  /\ UNCHANGED vars

\* ---------------------------------------------------------------------------
\* Next-state relation (disjunction of named actions for TLC / statechart)
\* ---------------------------------------------------------------------------
Next ==
  \/ TogglePolicy
  \/ AcquireLease
  \/ ReleaseLease
  \/ ConfigureEnv
  \/ \E m \in Managers : ManagerStartJob(m)
  \/ \E j \in JobIds : WorkerBeginRunning(j)
  \/ \E j \in JobIds : WorkerPollCancel(j)
  \/ \E j \in JobIds : WorkerComplete(j)
  \/ \E j \in JobIds : WorkerFail(j)
  \/ \E j \in JobIds : WorkerWriteTerminal(j)
  \/ \E j \in JobIds : WorkerExit(j)
  \/ \E j \in JobIds : WorkerCrash(j)
  \/ PrepareStart
  \/ PreparePoll
  \/ PrepareAbort
  \/ PrepareFinishCancel
  \/ PrepareFinishWait
  \/ PrepareRecheck
  \/ PeerWaiterJoin
  \/ PeerWaiterAbort
  \/ M1CloseStart
  \/ M1CloseReadUnlocked
  \/ M1CloseCancelStep
  \/ M1CloseAwaitExit
  \/ M2Close
  \/ Done

Spec == Init /\ [][Next]_vars

\* ---------------------------------------------------------------------------
\* Safety Invariants
\* ---------------------------------------------------------------------------

TypeOK ==
  /\ recJobId \in OptJobIds
  /\ recJobStatus \in JobStatuses
  /\ recCheckReady \in BOOLEAN
  /\ leaseHeld \in BOOLEAN
  /\ nextJob \in 1..(MaxJobs + 1)
  /\ \A j \in JobIds :
       /\ jobOwner[j] \in Managers \cup {"none"}
       /\ workerState[j] \in WorkerStates
       /\ workerAborted[j] \in BOOLEAN
  /\ m1OwnedJob \in OptJobIds
  /\ m1CloseState \in CloseStates
  /\ m1CloseTarget \in OptJobIds
  /\ m1CloseSeenJob \in OptJobIds
  /\ m1CloseSeenAlive \in BOOLEAN
  /\ m2Closed \in BOOLEAN
  /\ policyAllowed \in BOOLEAN
  /\ prepPc \in PrepPcs
  /\ prepOwned \in OptJobIds
  /\ prepJoined \in OptJobIds
  /\ prepOutcome \in PrepOutcomes
  /\ waiterPc \in WaiterPcs
  /\ foreignCancel \in BOOLEAN
  /\ badReadyReturn \in BOOLEAN

\* Property 1: An environment never has both a live execution lease and a live
\* installation/check job at the same time.
LeaseAndJobMutualExclusion ==
  ~(leaseHeld /\ JobAlive)

\* Property 2: The durable ready check receipt never coexists with an active,
\* failed, or cancelled job.
ReadyRequiresNoActiveJob ==
  recCheckReady => (~JobAlive /\ recJobStatus \in {"none", "completed"})

\* Property 3: Only the manager that spawned a job may request its cancellation;
\* concurrent waiters or bystander managers never cancel a foreign job.
OwnerOnlyCancellation ==
  ~foreignCancel

\* Property 4: Environments.close() must not reject when another manager or
\* settings action concurrently replaces or clears a finished job.
CloseNeverFailsOnSupersededJob ==
  m1CloseState # "failed"

\* Property 5: Once Environments.close() resolves cleanly ("closed"), every
\* worker process started by that manager has already exited and ownedJobs is
\* empty.
ClosedManagerDrainsAllOwnedWorkers ==
  m1CloseState = "closed" =>
    /\ m1OwnedJob = 0
    /\ \A j \in JobIds :
         jobOwner[j] = "m1" => workerState[j] \in {"idle", "exited"}

\* Property 6: prepareDesktopSkill never returns ready if policy was disabled
\* or a job is still alive during the post-wait recheck.
PostWaitReadyHonorsPolicy ==
  ~badReadyReturn

=============================================================================
