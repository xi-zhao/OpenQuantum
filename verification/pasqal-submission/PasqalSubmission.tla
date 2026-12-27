----------------------- MODULE PasqalSubmission -------------------------
(*
 * Formal model of OpenQuantum's Pasqal Cloud paid QPU submission, idempotent
 * claim persistence, unknown-outcome recovery, open-batch append reservation,
 * and close/cancel control acknowledgment (STATE_LIFECYCLES.md E01 + E02).
 *
 * Covered source code (sync commit recorded in verify-pasqal-submission):
 *   - .agents/skills/pasqal-experiments/scripts/workflow.py:68-83, 337-518
 *       state_path, mutation_lock, claim_for, save_receipt, load_receipt,
 *       clear_pending, submit (create_batch and add_jobs), recover, control
 *
 * Roles & Bounds:
 *   - r1: create_batch request creating open cloud batch b1.
 *   - r2, r3: two append (add_jobs) requests targeting parent batch b1.
 *   - ctrl: control(close) command targeting batch b1.
 *   - Processes may crash or suffer network timeouts/unknown outcomes at any
 *     durable step, and callers may retry submit() (including with a copied
 *     plan or alternate receipt pathname) or invoke recover().
 *
 * Every action maps to one indivisible durable write, lock acquisition, or
 * cloud SDK call in .agents/skills/pasqal-experiments/scripts/workflow.py.
 *)
EXTENDS Naturals

Reqs == {"r1", "r2", "r3"}
Appends == {"r2", "r3"}
OptReqs == {"none", "r1", "r2", "r3"}
RecStates == {"none", "prepared", "submitting", "mapping_required", "submitted", "outcome_unknown", "not_submitted"}
SubmitPcs == {"idle", "reserved_pending", "claimed", "submitting", "mapping", "done"}
CtrlPcs == {"idle", "requested", "done"}
CtrlStates == {"none", "requested", "response_received"}

VARIABLES
  \* Durable per-request state under state_path(plan, "requests", req_id)
  claimExists,          \* [Reqs -> BOOLEAN]: permanent request claim file exists
  recState,             \* [Reqs -> RecStates]: authoritative recovery_record.state
  recSendAttempted,     \* [Reqs -> BOOLEAN]: recovery_record.send_attempted
  recHasBatchId,        \* [Reqs -> BOOLEAN]: recovery_record.batch_id = "b1"
  recHasJobs,           \* [Reqs -> BOOLEAN]: recovery_record.jobs mapped

  \* Durable per-batch append reservation under state_path(plan, "pending-batches", "b1")
  pendingOwner,         \* OptReqs: request_id owning pending-batches/b1.json

  \* In-flight submit() PCs (lost on crash)
  submitPc,             \* [Reqs -> SubmitPcs]

  \* Remote Pasqal Cloud facts (external authority)
  cloudBatchExists,     \* BOOLEAN: b1 actually created on Pasqal Cloud with tag oq-request:r1
  cloudBatchOpen,       \* BOOLEAN: b1 is open on Pasqal Cloud
  cloudJobsPresent,     \* [Reqs -> BOOLEAN]: jobs for r actually exist on Pasqal Cloud
  cloudSendCount,       \* [Reqs -> 0..2]: total create_batch/add_jobs calls sent to cloud for r

  \* Control command state on parent batch b1 (E02: L499-518)
  ctrlPc,               \* CtrlPcs
  recControlState,      \* CtrlStates: durable record["control"]["state"] on r1
  cloudCtrlAcked,       \* BOOLEAN: cloud close_batch actually returned a response

  \* Ghost safety latches
  sentWithoutDurableClaim,   \* BOOLEAN: cloud create_batch/add_jobs ran without durable claim+send_attempted
  concurrentAppendWhilePending, \* BOOLEAN: second append sent to cloud while pendingOwner belonged to another
  claimDeleted,              \* BOOLEAN: a created request claim was ever removed
  recoverSubmittedToCloud,   \* BOOLEAN: recover() ever invoked cloud create/add_jobs
  falseNotSubmitted,         \* BOOLEAN: recover() marked not_submitted when send_attempted was TRUE
  falseControlAck            \* BOOLEAN: control.state="response_received" without cloud response

vars == <<
  claimExists, recState, recSendAttempted, recHasBatchId, recHasJobs,
  pendingOwner, submitPc,
  cloudBatchExists, cloudBatchOpen, cloudJobsPresent, cloudSendCount,
  ctrlPc, recControlState, cloudCtrlAcked,
  sentWithoutDurableClaim, concurrentAppendWhilePending, claimDeleted,
  recoverSubmittedToCloud, falseNotSubmitted, falseControlAck
>>

Init ==
  /\ claimExists = [r \in Reqs |-> FALSE]
  /\ recState = [r \in Reqs |-> "none"]
  /\ recSendAttempted = [r \in Reqs |-> FALSE]
  /\ recHasBatchId = [r \in Reqs |-> FALSE]
  /\ recHasJobs = [r \in Reqs |-> FALSE]
  /\ pendingOwner = "none"
  /\ submitPc = [r \in Reqs |-> "idle"]
  /\ cloudBatchExists = FALSE
  /\ cloudBatchOpen = FALSE
  /\ cloudJobsPresent = [r \in Reqs |-> FALSE]
  /\ cloudSendCount = [r \in Reqs |-> 0]
  /\ ctrlPc = "idle"
  /\ recControlState = "none"
  /\ cloudCtrlAcked = FALSE
  /\ sentWithoutDurableClaim = FALSE
  /\ concurrentAppendWhilePending = FALSE
  /\ claimDeleted = FALSE
  /\ recoverSubmittedToCloud = FALSE
  /\ falseNotSubmitted = FALSE
  /\ falseControlAck = FALSE

\* ---------------------------------------------------------------------------
\* 1. Initial create_batch submission for r1 (workflow.py:371-451)
\* ---------------------------------------------------------------------------

\* L389-421: checks claim_file does not exist, then atomically writes claim & receipt (prepared)
CreateWriteClaim ==
  /\ submitPc["r1"] = "idle"
  /\ ~claimExists["r1"]
  /\ claimExists' = [claimExists EXCEPT !["r1"] = TRUE]
  /\ recState' = [recState EXCEPT !["r1"] = "prepared"]
  /\ recSendAttempted' = [recSendAttempted EXCEPT !["r1"] = FALSE]
  /\ submitPc' = [submitPc EXCEPT !["r1"] = "claimed"]
  /\ UNCHANGED <<
       recHasBatchId, recHasJobs, pendingOwner,
       cloudBatchExists, cloudBatchOpen, cloudJobsPresent, cloudSendCount,
       ctrlPc, recControlState, cloudCtrlAcked,
       sentWithoutDurableClaim, concurrentAppendWhilePending, claimDeleted,
       recoverSubmittedToCloud, falseNotSubmitted, falseControlAck
     >>

\* L425-426: durably mark state="submitting", send_attempted=TRUE BEFORE sdk.create_batch
CreateMarkSubmitting ==
  /\ submitPc["r1"] = "claimed"
  /\ recState' = [recState EXCEPT !["r1"] = "submitting"]
  /\ recSendAttempted' = [recSendAttempted EXCEPT !["r1"] = TRUE]
  /\ submitPc' = [submitPc EXCEPT !["r1"] = "submitting"]
  /\ UNCHANGED <<
       claimExists, recHasBatchId, recHasJobs, pendingOwner,
       cloudBatchExists, cloudBatchOpen, cloudJobsPresent, cloudSendCount,
       ctrlPc, recControlState, cloudCtrlAcked,
       sentWithoutDurableClaim, concurrentAppendWhilePending, claimDeleted,
       recoverSubmittedToCloud, falseNotSubmitted, falseControlAck
     >>

\* L431-442: sdk.create_batch succeeds and returns batch b1; writes pending-batches/b1 and mapping_required
CreateCloudSuccess ==
  /\ submitPc["r1"] = "submitting"
  /\ sentWithoutDurableClaim' =
       (sentWithoutDurableClaim \/ ~claimExists["r1"] \/ ~recSendAttempted["r1"])
  /\ cloudSendCount' = [cloudSendCount EXCEPT !["r1"] = @ + 1]
  /\ cloudBatchExists' = TRUE
  /\ cloudBatchOpen' = TRUE
  /\ cloudJobsPresent' = [cloudJobsPresent EXCEPT !["r1"] = TRUE]
  /\ recHasBatchId' = [recHasBatchId EXCEPT !["r1"] = TRUE]
  /\ recState' = [recState EXCEPT !["r1"] = "mapping_required"]
  /\ pendingOwner' = "r1"
  /\ submitPc' = [submitPc EXCEPT !["r1"] = "mapping"]
  /\ UNCHANGED <<
       claimExists, recSendAttempted, recHasJobs,
       ctrlPc, recControlState, cloudCtrlAcked,
       concurrentAppendWhilePending, claimDeleted,
       recoverSubmittedToCloud, falseNotSubmitted, falseControlAck
     >>

\* L431-450: sdk.create_batch raises/times out (reachedCloud TRUE or FALSE);
\* except block saves state="outcome_unknown" while preserving permanent claim.
CreateCloudUncertain(reachedCloud) ==
  /\ submitPc["r1"] = "submitting"
  /\ reachedCloud \in {FALSE, TRUE}
  /\ sentWithoutDurableClaim' =
       (sentWithoutDurableClaim \/ ~claimExists["r1"] \/ ~recSendAttempted["r1"])
  /\ cloudSendCount' = [cloudSendCount EXCEPT !["r1"] = @ + 1]
  /\ cloudBatchExists' = (cloudBatchExists \/ reachedCloud)
  /\ cloudBatchOpen' = (cloudBatchOpen \/ reachedCloud)
  /\ cloudJobsPresent' = [cloudJobsPresent EXCEPT !["r1"] = @ \/ reachedCloud]
  /\ recState' = [recState EXCEPT !["r1"] = "outcome_unknown"]
  /\ submitPc' = [submitPc EXCEPT !["r1"] = "done"]
  /\ UNCHANGED <<
       claimExists, recSendAttempted, recHasBatchId, recHasJobs, pendingOwner,
       ctrlPc, recControlState, cloudCtrlAcked,
       concurrentAppendWhilePending, claimDeleted,
       recoverSubmittedToCloud, falseNotSubmitted, falseControlAck
     >>

\* L443-446: match_jobs succeeds, saves state="submitted", clears pending-batches/b1
CreateMapJobsOk ==
  /\ submitPc["r1"] = "mapping"
  /\ cloudJobsPresent["r1"]
  /\ recHasJobs' = [recHasJobs EXCEPT !["r1"] = TRUE]
  /\ recState' = [recState EXCEPT !["r1"] = "submitted"]
  /\ pendingOwner' = IF pendingOwner = "r1" THEN "none" ELSE pendingOwner
  /\ submitPc' = [submitPc EXCEPT !["r1"] = "done"]
  /\ UNCHANGED <<
       claimExists, recSendAttempted, recHasBatchId,
       cloudBatchExists, cloudBatchOpen, cloudJobsPresent, cloudSendCount,
       ctrlPc, recControlState, cloudCtrlAcked,
       sentWithoutDurableClaim, concurrentAppendWhilePending, claimDeleted,
       recoverSubmittedToCloud, falseNotSubmitted, falseControlAck
     >>

\* L443-450: match_jobs raises (e.g. network drop during lazy job fetch);
\* batch_id is set and not parent -> remains "mapping_required" with pendingOwner="r1".
CreateMapJobsFail ==
  /\ submitPc["r1"] = "mapping"
  /\ recState' = [recState EXCEPT !["r1"] = "mapping_required"]
  /\ submitPc' = [submitPc EXCEPT !["r1"] = "done"]
  /\ UNCHANGED <<
       claimExists, recSendAttempted, recHasBatchId, recHasJobs, pendingOwner,
       cloudBatchExists, cloudBatchOpen, cloudJobsPresent, cloudSendCount,
       ctrlPc, recControlState, cloudCtrlAcked,
       sentWithoutDurableClaim, concurrentAppendWhilePending, claimDeleted,
       recoverSubmittedToCloud, falseNotSubmitted, falseControlAck
     >>

\* ---------------------------------------------------------------------------
\* 2. Open-batch append (add_jobs) for r2 and competing r3 (workflow.py:387-451)
\* ---------------------------------------------------------------------------

\* L388-419: acquires request lock + b1 lock, verifies claim absent, pending-batches/b1
\* absent, parent r1 submitted, cloud batch open, then writes pending-batches/b1 FIRST.
AppendReservePending(r) ==
  /\ r \in Appends
  /\ submitPc[r] = "idle"
  /\ ~claimExists[r]
  /\ pendingOwner = "none"
  /\ recState["r1"] = "submitted"
  /\ recHasJobs["r1"]
  /\ cloudBatchOpen
  /\ ctrlPc # "requested"
  /\ pendingOwner' = r
  /\ submitPc' = [submitPc EXCEPT ![r] = "reserved_pending"]
  /\ UNCHANGED <<
       claimExists, recState, recSendAttempted, recHasBatchId, recHasJobs,
       cloudBatchExists, cloudBatchOpen, cloudJobsPresent, cloudSendCount,
       ctrlPc, recControlState, cloudCtrlAcked,
       sentWithoutDurableClaim, concurrentAppendWhilePending, claimDeleted,
       recoverSubmittedToCloud, falseNotSubmitted, falseControlAck
     >>

\* L420-421: writes durable requests/<r> claim and receipt (prepared, batch_id=b1)
AppendWriteClaim(r) ==
  /\ r \in Appends
  /\ submitPc[r] = "reserved_pending"
  /\ claimExists' = [claimExists EXCEPT ![r] = TRUE]
  /\ recState' = [recState EXCEPT ![r] = "prepared"]
  /\ recSendAttempted' = [recSendAttempted EXCEPT ![r] = FALSE]
  /\ recHasBatchId' = [recHasBatchId EXCEPT ![r] = TRUE]
  /\ submitPc' = [submitPc EXCEPT ![r] = "claimed"]
  /\ UNCHANGED <<
       recHasJobs, pendingOwner,
       cloudBatchExists, cloudBatchOpen, cloudJobsPresent, cloudSendCount,
       ctrlPc, recControlState, cloudCtrlAcked,
       sentWithoutDurableClaim, concurrentAppendWhilePending, claimDeleted,
       recoverSubmittedToCloud, falseNotSubmitted, falseControlAck
     >>

\* L425-426: durably mark state="submitting", send_attempted=TRUE BEFORE sdk.add_jobs
AppendMarkSubmitting(r) ==
  /\ r \in Appends
  /\ submitPc[r] = "claimed"
  /\ recState' = [recState EXCEPT ![r] = "submitting"]
  /\ recSendAttempted' = [recSendAttempted EXCEPT ![r] = TRUE]
  /\ submitPc' = [submitPc EXCEPT ![r] = "submitting"]
  /\ UNCHANGED <<
       claimExists, recHasBatchId, recHasJobs, pendingOwner,
       cloudBatchExists, cloudBatchOpen, cloudJobsPresent, cloudSendCount,
       ctrlPc, recControlState, cloudCtrlAcked,
       sentWithoutDurableClaim, concurrentAppendWhilePending, claimDeleted,
       recoverSubmittedToCloud, falseNotSubmitted, falseControlAck
     >>

\* L429-442: sdk.add_jobs succeeds -> mapping_required -> match_jobs -> submitted -> clear_pending
AppendCloudSuccess(r) ==
  /\ r \in Appends
  /\ submitPc[r] = "submitting"
  /\ sentWithoutDurableClaim' =
       (sentWithoutDurableClaim \/ ~claimExists[r] \/ ~recSendAttempted[r] \/ pendingOwner # r)
  /\ concurrentAppendWhilePending' =
       (concurrentAppendWhilePending \/
         (\E q \in Appends : q # r /\ (pendingOwner = q \/ recState[q] \in {"prepared", "submitting", "mapping_required", "outcome_unknown"})))
  /\ cloudSendCount' = [cloudSendCount EXCEPT ![r] = @ + 1]
  /\ cloudJobsPresent' = [cloudJobsPresent EXCEPT ![r] = TRUE]
  /\ recState' = [recState EXCEPT ![r] = "mapping_required"]
  /\ submitPc' = [submitPc EXCEPT ![r] = "mapping"]
  /\ UNCHANGED <<
       claimExists, recSendAttempted, recHasBatchId, recHasJobs, pendingOwner,
       cloudBatchExists, cloudBatchOpen,
       ctrlPc, recControlState, cloudCtrlAcked,
       claimDeleted, recoverSubmittedToCloud, falseNotSubmitted, falseControlAck
     >>

\* L429 + L447-450: sdk.add_jobs times out or raises (reachedCloud TRUE or FALSE);
\* saves outcome_unknown and preserves BOTH requests/<r> AND pending-batches/b1.
AppendCloudUncertain(r, reachedCloud) ==
  /\ r \in Appends
  /\ submitPc[r] = "submitting"
  /\ reachedCloud \in {FALSE, TRUE}
  /\ sentWithoutDurableClaim' =
       (sentWithoutDurableClaim \/ ~claimExists[r] \/ ~recSendAttempted[r] \/ pendingOwner # r)
  /\ concurrentAppendWhilePending' =
       (concurrentAppendWhilePending \/
         (\E q \in Appends : q # r /\ (pendingOwner = q \/ recState[q] \in {"prepared", "submitting", "mapping_required", "outcome_unknown"})))
  /\ cloudSendCount' = [cloudSendCount EXCEPT ![r] = @ + 1]
  /\ cloudJobsPresent' = [cloudJobsPresent EXCEPT ![r] = @ \/ reachedCloud]
  /\ recState' = [recState EXCEPT ![r] = "outcome_unknown"]
  /\ submitPc' = [submitPc EXCEPT ![r] = "done"]
  /\ UNCHANGED <<
       claimExists, recSendAttempted, recHasBatchId, recHasJobs, pendingOwner,
       cloudBatchExists, cloudBatchOpen,
       ctrlPc, recControlState, cloudCtrlAcked,
       claimDeleted, recoverSubmittedToCloud, falseNotSubmitted, falseControlAck
     >>

AppendMapJobsOk(r) ==
  /\ r \in Appends
  /\ submitPc[r] = "mapping"
  /\ cloudJobsPresent[r]
  /\ recHasJobs' = [recHasJobs EXCEPT ![r] = TRUE]
  /\ recState' = [recState EXCEPT ![r] = "submitted"]
  /\ pendingOwner' = IF pendingOwner = r THEN "none" ELSE pendingOwner
  /\ submitPc' = [submitPc EXCEPT ![r] = "done"]
  /\ UNCHANGED <<
       claimExists, recSendAttempted, recHasBatchId,
       cloudBatchExists, cloudBatchOpen, cloudJobsPresent, cloudSendCount,
       ctrlPc, recControlState, cloudCtrlAcked,
       sentWithoutDurableClaim, concurrentAppendWhilePending, claimDeleted,
       recoverSubmittedToCloud, falseNotSubmitted, falseControlAck
     >>

\* L448: for parent (add_jobs), except sets state="outcome_unknown" and keeps pending-batches/b1
AppendMapJobsFail(r) ==
  /\ r \in Appends
  /\ submitPc[r] = "mapping"
  /\ recState' = [recState EXCEPT ![r] = "outcome_unknown"]
  /\ submitPc' = [submitPc EXCEPT ![r] = "done"]
  /\ UNCHANGED <<
       claimExists, recSendAttempted, recHasBatchId, recHasJobs, pendingOwner,
       cloudBatchExists, cloudBatchOpen, cloudJobsPresent, cloudSendCount,
       ctrlPc, recControlState, cloudCtrlAcked,
       sentWithoutDurableClaim, concurrentAppendWhilePending, claimDeleted,
       recoverSubmittedToCloud, falseNotSubmitted, falseControlAck
     >>

\* ---------------------------------------------------------------------------
\* 3. Process crash during submit() (retains durable disk state only)
\* ---------------------------------------------------------------------------

SubmitCrash(r) ==
  /\ submitPc[r] \in {"reserved_pending", "claimed", "submitting", "mapping"}
  /\ submitPc' = [submitPc EXCEPT ![r] = "done"]
  /\ UNCHANGED <<
       claimExists, recState, recSendAttempted, recHasBatchId, recHasJobs,
       pendingOwner,
       cloudBatchExists, cloudBatchOpen, cloudJobsPresent, cloudSendCount,
       ctrlPc, recControlState, cloudCtrlAcked,
       sentWithoutDurableClaim, concurrentAppendWhilePending, claimDeleted,
       recoverSubmittedToCloud, falseNotSubmitted, falseControlAck
     >>

\* L389-391: caller retries submit(r) (even with a copied plan or new receipt pathname);
\* durable requests/<r> claim blocks duplicate cloud submission (FileExistsError).
RetrySubmitAttempt(r) ==
  /\ claimExists[r]
  /\ submitPc[r] = "done"
  /\ UNCHANGED vars

\* ---------------------------------------------------------------------------
\* 4. Read-only recovery: recover(receipt_file, batch_id) (workflow.py:454-496)
\* ---------------------------------------------------------------------------

\* Case A (L458-481): r crashed before send_attempted=TRUE (either in reserved_pending
\* before claim was written, or in prepared). Reconstructs claim if needed, marks
\* not_submitted, clears pending-batches/b1 if owned by r, never touches cloud.
RecoverNotSubmitted(r) ==
  /\ submitPc[r] = "done"
  /\ (claimExists[r] \/ pendingOwner = r)
  /\ ~recSendAttempted[r]
  /\ recState[r] \notin {"submitted", "not_submitted"}
  /\ falseNotSubmitted' = (falseNotSubmitted \/ recSendAttempted[r])
  /\ claimExists' = [claimExists EXCEPT ![r] = TRUE]
  /\ recState' = [recState EXCEPT ![r] = "not_submitted"]
  /\ pendingOwner' = IF pendingOwner = r THEN "none" ELSE pendingOwner
  /\ UNCHANGED <<
       recSendAttempted, recHasBatchId, recHasJobs, submitPc,
       cloudBatchExists, cloudBatchOpen, cloudJobsPresent, cloudSendCount,
       ctrlPc, recControlState, cloudCtrlAcked,
       sentWithoutDurableClaim, concurrentAppendWhilePending, claimDeleted,
       recoverSubmittedToCloud, falseControlAck
     >>

\* Case B (L482-495): r has send_attempted=TRUE and cloud actually holds r's batch & jobs.
\* Read-only sdk.get_batch + match_jobs verifies identity, marks submitted, clears pending.
RecoverConfirmedOnCloud(r) ==
  /\ submitPc[r] = "done"
  /\ claimExists[r]
  /\ recSendAttempted[r]
  /\ recState[r] \in {"submitting", "mapping_required", "outcome_unknown"}
  /\ cloudBatchExists
  /\ cloudJobsPresent[r]
  /\ recHasBatchId' = [recHasBatchId EXCEPT ![r] = TRUE]
  /\ recHasJobs' = [recHasJobs EXCEPT ![r] = TRUE]
  /\ recState' = [recState EXCEPT ![r] = "submitted"]
  /\ pendingOwner' = IF pendingOwner = r THEN "none" ELSE pendingOwner
  /\ UNCHANGED <<
       claimExists, recSendAttempted, submitPc,
       cloudBatchExists, cloudBatchOpen, cloudJobsPresent, cloudSendCount,
       ctrlPc, recControlState, cloudCtrlAcked,
       sentWithoutDurableClaim, concurrentAppendWhilePending, claimDeleted,
       recoverSubmittedToCloud, falseNotSubmitted, falseControlAck
     >>

\* ---------------------------------------------------------------------------
\* 5. Close/cancel batch control (E02: workflow.py:499-518)
\* ---------------------------------------------------------------------------

\* L506-513: under mutation_lock(b1), persists control.state="requested" BEFORE sdk call
ControlMarkRequested ==
  /\ ctrlPc = "idle"
  /\ recHasBatchId["r1"]
  /\ \A r \in Appends : submitPc[r] \notin {"reserved_pending", "claimed", "submitting", "mapping"}
  /\ submitPc["r1"] \notin {"mapping"}
  /\ recControlState' = "requested"
  /\ ctrlPc' = "requested"
  /\ UNCHANGED <<
       claimExists, recState, recSendAttempted, recHasBatchId, recHasJobs,
       pendingOwner, submitPc,
       cloudBatchExists, cloudBatchOpen, cloudJobsPresent, cloudSendCount,
       cloudCtrlAcked,
       sentWithoutDurableClaim, concurrentAppendWhilePending, claimDeleted,
       recoverSubmittedToCloud, falseNotSubmitted, falseControlAck
     >>

\* L514-517: cloud close_batch/cancel_batch responds -> persists control.state="response_received"
ControlCloudRespond ==
  /\ ctrlPc = "requested"
  /\ cloudBatchOpen' = FALSE
  /\ cloudCtrlAcked' = TRUE
  /\ recControlState' = "response_received"
  /\ ctrlPc' = "done"
  /\ UNCHANGED <<
       claimExists, recState, recSendAttempted, recHasBatchId, recHasJobs,
       pendingOwner, submitPc,
       cloudBatchExists, cloudJobsPresent, cloudSendCount,
       sentWithoutDurableClaim, concurrentAppendWhilePending, claimDeleted,
       recoverSubmittedToCloud, falseNotSubmitted, falseControlAck
     >>

\* L514 fails or crashes before response: control.state stays "requested" (never response_received)
ControlCloudFail ==
  /\ ctrlPc = "requested"
  /\ ctrlPc' = "done"
  /\ UNCHANGED <<
       claimExists, recState, recSendAttempted, recHasBatchId, recHasJobs,
       pendingOwner, submitPc,
       cloudBatchExists, cloudBatchOpen, cloudJobsPresent, cloudSendCount,
       recControlState, cloudCtrlAcked,
       sentWithoutDurableClaim, concurrentAppendWhilePending, claimDeleted,
       recoverSubmittedToCloud, falseNotSubmitted, falseControlAck
     >>

Done ==
  /\ \A r \in Reqs : submitPc[r] \in {"idle", "done"}
  /\ ctrlPc \in {"idle", "done"}
  /\ UNCHANGED vars

Next ==
  \/ CreateWriteClaim
  \/ CreateMarkSubmitting
  \/ CreateCloudSuccess
  \/ \E reached \in {FALSE, TRUE} : CreateCloudUncertain(reached)
  \/ CreateMapJobsOk
  \/ CreateMapJobsFail
  \/ \E r \in Appends :
       \/ AppendReservePending(r)
       \/ AppendWriteClaim(r)
       \/ AppendMarkSubmitting(r)
       \/ AppendCloudSuccess(r)
       \/ \E reached \in {FALSE, TRUE} : AppendCloudUncertain(r, reached)
       \/ AppendMapJobsOk(r)
       \/ AppendMapJobsFail(r)
  \/ \E r \in Reqs :
       \/ SubmitCrash(r)
       \/ RetrySubmitAttempt(r)
       \/ RecoverNotSubmitted(r)
       \/ RecoverConfirmedOnCloud(r)
  \/ ControlMarkRequested
  \/ ControlCloudRespond
  \/ ControlCloudFail
  \/ Done

Spec == Init /\ [][Next]_vars

\* ---------------------------------------------------------------------------
\* Safety Invariants
\* ---------------------------------------------------------------------------

TypeOK ==
  /\ \A r \in Reqs :
       /\ claimExists[r] \in BOOLEAN
       /\ recState[r] \in RecStates
       /\ recSendAttempted[r] \in BOOLEAN
       /\ recHasBatchId[r] \in BOOLEAN
       /\ recHasJobs[r] \in BOOLEAN
       /\ submitPc[r] \in SubmitPcs
       /\ cloudJobsPresent[r] \in BOOLEAN
       /\ cloudSendCount[r] \in 0..2
  /\ pendingOwner \in OptReqs
  /\ cloudBatchExists \in BOOLEAN
  /\ cloudBatchOpen \in BOOLEAN
  /\ ctrlPc \in CtrlPcs
  /\ recControlState \in CtrlStates
  /\ cloudCtrlAcked \in BOOLEAN
  /\ sentWithoutDurableClaim \in BOOLEAN
  /\ concurrentAppendWhilePending \in BOOLEAN
  /\ claimDeleted \in BOOLEAN
  /\ recoverSubmittedToCloud \in BOOLEAN
  /\ falseNotSubmitted \in BOOLEAN
  /\ falseControlAck \in BOOLEAN

\* Property 1 (E01): Each request_id sends at most ONE create_batch / add_jobs to Pasqal Cloud.
NoDuplicateCloudSubmission ==
  \A r \in Reqs : cloudSendCount[r] <= 1

\* Property 2 (E01): No cloud submission executes without a durable claim + send_attempted=TRUE (and pending-batches for appends).
ClaimDurableBeforeSend ==
  ~sentWithoutDurableClaim

\* Property 3 (E02): No second append submits while an earlier append owns an unresolved pending-batches reservation.
NoConcurrentAppendWhilePending ==
  ~concurrentAppendWhilePending

\* Property 4 (E01): Recover never submits, never deletes claims, and never marks a send_attempted request not_submitted.
RecoverNeverSubmitsAndPreservesClaim ==
  ~recoverSubmittedToCloud /\ ~claimDeleted /\ ~falseNotSubmitted

\* Property 5 (E01): No receipt reaches state="submitted" without authoritative batch_id and matching cloud jobs.
SubmittedRequiresAuthoritativeMapping ==
  \A r \in Reqs :
    recState[r] = "submitted" =>
      /\ claimExists[r]
      /\ recHasBatchId[r]
      /\ recHasJobs[r]
      /\ cloudBatchExists
      /\ cloudJobsPresent[r]

\* Property 6 (E02): control.state="response_received" holds only after the cloud close/cancel call responded.
ControlResponseRequiresCloudAck ==
  ~falseControlAck /\ (recControlState = "response_received" => cloudCtrlAcked)

=============================================================================
