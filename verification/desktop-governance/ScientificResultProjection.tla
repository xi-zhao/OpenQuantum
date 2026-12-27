------------------- MODULE ScientificResultProjection -------------------
(*
 * Formal model of OpenQuantum's scientific result candidate lifecycle,
 * committed log materialization, central Acceptance Builder publication,
 * self-publish vs external-replacement handling, and large-result delivery
 * readback (STATE_LIFECYCLES.md protocol L06).
 *
 * Covered source code (sync commit recorded in verify-desktop-governance):
 *   - runtime/openquantum/agent-presets/openquantum/scientific-result-projection.mjs:34-178
 *       matchingCallEvent, matchesResult, sessions WeakMap (candidates/jobs),
 *       executions WeakMap, drain(), cancel(), tools/post-execute, tools/result
 *       (candidate.finalized), session/event (turn/end, sandbox/mode read-only,
 *       replace with !job.publishing guard, tool/result append -> deferred job
 *       -> signal/surface checks -> job.publishing = true -> session.append),
 *       agent/pre-step, agent/turn-stopping, session/disposed.
 *   - runtime/openquantum/agent-presets/openquantum/scientific-result-materializer.mjs:109-445
 *       resultDirectory(resultRoot, sessionId, callId, callEventSeq),
 *       resolveContainedTarget, writeNewText (createIfAbsent), readPersistedJson
 *       (bytes + sha256 readback), prepared.validate on readback data,
 *       central buildAcceptanceReport, loadAcceptanceReport, buildResultCommit.
 *   - runtime/openquantum/agent-presets/openquantum/science-result-delivery.mjs:26-87
 *       saveResult (read-only check, recorded tool/call + args match,
 *       session+callId+call.seq path, containment check, createIfAbsent /
 *       collision rejection, exact readback verification, abort check) and
 *       tools/post-execute (summary with scientificValidation=not_evaluated,
 *       raw output fallback on error, never fabricating Acceptance).
 *
 * Roles & Bounds:
 *   - Mode chosen at Init from {"materialize", "delivery"} (disjoint in real
 *     code: delivery only activates for scientificValidation="not_evaluated",
 *     projection adapters activate for observations_available / ground-state).
 *   - "materialize": Step 1 executes a full candidate -> finalize -> log append
 *     -> deferred materialization -> central Acceptance Builder -> self-publish
 *     lifecycle under concurrent external surface replacement, exec abort,
 *     sandbox read-only switch, turn/end or session/disposed, finalizer
 *     mutation/error, and materializer fault (escape / readback mismatch).
 *     After drain(), Step 2 may reuse the SAME callId at a new callEvent.seq
 *     (seq 3 vs seq 1) to verify (session, callId, call.seq) isolation.
 *   - "delivery": Large not_evaluated tool result runs saveResult() with
 *     concurrent read-only policy, escape/bad-call, collision with different
 *     content, readback corruption, and exec abort.
 *
 * Every action maps to one indivisible synchronous block between await points
 * or one synchronous event observer in the real JS code.
 *)
EXTENDS Naturals

Modes == {"materialize", "delivery"}
JobPcs == {
  "none",
  "queued",
  "wrote_pkg",
  "validated_built",
  "wrote_acc",
  "publishing",
  "done_published",
  "done_aborted"
}
SurfaceStates == {"none", "raw_obs", "external_replaced", "self_accepted"}
DeliveryPcs == {
  "idle",
  "resolved_path",
  "wrote_file",
  "returned_summary",
  "returned_raw_fallback",
  "returned_passthrough"
}

VARIABLES
  mode,                        \* Modes: "materialize" or "delivery"
  sandboxWritable,             \* BOOLEAN: sandboxPolicy.mode # "read-only"
  sessionClosed,               \* BOOLEAN: turn/end or session/disposed occurred
  execAborted,                 \* BOOLEAN: exec.signal.aborted

  \* --- Mode 1: scientific-result-projection.mjs + materializer.mjs ---
  stepNum,                     \* 1..2: step 1 (callSeq=1) or step 2 reusing same callId (callSeq=3)
  inExecutions,                \* BOOLEAN: executions.has(exec) (projection.mjs:63, 103, 114-116)
  candidateSeq,                \* {0, 1, 3}: callEvent.seq stored in state.candidates (0=none)
  candidateFinalized,          \* BOOLEAN: candidate.finalized (projection.mjs:101, 117)
  surfaceNode,                 \* SurfaceStates: active resultEvent.seq surface representation
  jobPc,                       \* JobPcs: deferred materialization job state
  jobAborted,                  \* BOOLEAN: job.abort.signal.aborted
  jobPublishing,               \* BOOLEAN: job.publishing (projection.mjs:143, 161)
  centralBuilderRan,           \* BOOLEAN: central buildAcceptanceReport executed after readback
  dir1State,                   \* {"empty", "pkg", "acc"}: evidence dir for (session, callId, seq=1)
  dir2State,                   \* {"empty", "pkg", "acc"}: evidence dir for (session, callId, seq=3)
  drained,                     \* BOOLEAN: drain() completed at agent/pre-step or turn-stopping

  \* --- Mode 2: science-result-delivery.mjs ---
  delivPc,                     \* DeliveryPcs
  delivFileState,              \* {"empty", "foreign", "written_ok", "written_corrupt"}
  delivReadbackOk,             \* BOOLEAN: saved === content verified at delivery.mjs:52-53

  \* --- Ghost safety latches ---
  acceptanceWithoutBuilder,    \* BOOLEAN: Acceptance surfaced without central Acceptance Builder
  unfinalizedMaterialized,     \* BOOLEAN: job started without finalized matching candidate
  selfPublishCancelled,        \* BOOLEAN: self-publish replace triggered job.abort.abort()
  staleJobPublished,           \* BOOLEAN: Acceptance published after abort/close/external replace
  evidenceOverwritten,         \* BOOLEAN: step 2 or delivery overwrote existing distinct evidence
  summaryWithoutReadback,      \* BOOLEAN: delivery returned summary without verified readback
  deliveryClaimedAcceptance    \* BOOLEAN: delivery path fabricated Acceptance

vars == <<
  mode, sandboxWritable, sessionClosed, execAborted,
  stepNum, inExecutions, candidateSeq, candidateFinalized, surfaceNode,
  jobPc, jobAborted, jobPublishing, centralBuilderRan,
  dir1State, dir2State, drained,
  delivPc, delivFileState, delivReadbackOk,
  acceptanceWithoutBuilder, unfinalizedMaterialized, selfPublishCancelled,
  staleJobPublished, evidenceOverwritten, summaryWithoutReadback,
  deliveryClaimedAcceptance
>>

ActiveCallSeq == IF stepNum = 1 THEN 1 ELSE 3
JobSignalAborted == execAborted \/ jobAborted

Init ==
  /\ mode \in Modes
  /\ sandboxWritable \in {TRUE, FALSE}
  /\ sessionClosed = FALSE
  /\ execAborted = FALSE
  /\ stepNum = 1
  /\ inExecutions = FALSE
  /\ candidateSeq = 0
  /\ candidateFinalized = FALSE
  /\ surfaceNode = "none"
  /\ jobPc = "none"
  /\ jobAborted = FALSE
  /\ jobPublishing = FALSE
  /\ centralBuilderRan = FALSE
  /\ dir1State = "empty"
  /\ dir2State = "empty"
  /\ drained = FALSE
  /\ delivPc = "idle"
  /\ delivFileState \in {"empty", "foreign"}
  /\ (mode = "materialize" => delivFileState = "empty")
  /\ delivReadbackOk = FALSE
  /\ acceptanceWithoutBuilder = FALSE
  /\ unfinalizedMaterialized = FALSE
  /\ selfPublishCancelled = FALSE
  /\ staleJobPublished = FALSE
  /\ evidenceOverwritten = FALSE
  /\ summaryWithoutReadback = FALSE
  /\ deliveryClaimedAcceptance = FALSE

\* ===========================================================================
\* Asynchronous environment / session events
\* ===========================================================================

ExecAbort ==
  /\ ~execAborted
  /\ IF mode = "materialize" THEN
       (inExecutions \/ candidateSeq # 0 \/
         (jobPc \in {"queued", "wrote_pkg", "validated_built", "wrote_acc"} /\ ~jobAborted))
     ELSE
       delivPc \in {"idle", "resolved_path", "wrote_file"}
  /\ execAborted' = TRUE
  /\ UNCHANGED <<
       mode, sandboxWritable, sessionClosed,
       stepNum, inExecutions, candidateSeq, candidateFinalized, surfaceNode,
       jobPc, jobAborted, jobPublishing, centralBuilderRan,
       dir1State, dir2State, drained,
       delivPc, delivFileState, delivReadbackOk,
       acceptanceWithoutBuilder, unfinalizedMaterialized, selfPublishCancelled,
       staleJobPublished, evidenceOverwritten, summaryWithoutReadback,
       deliveryClaimedAcceptance
     >>

\* session/event: sandbox/mode switches to read-only -> cancel(state) (projection.mjs:126-129)
SessionSandboxReadOnly ==
  /\ mode = "materialize"
  /\ sandboxWritable
  /\ ~sessionClosed
  /\ (candidateSeq # 0 \/ (jobPc \in {"queued", "wrote_pkg", "validated_built", "wrote_acc"} /\ ~JobSignalAborted))
  /\ sandboxWritable' = FALSE
  /\ candidateSeq' = 0
  /\ jobAborted' = IF jobPc \in {"queued", "wrote_pkg", "validated_built", "wrote_acc"} THEN TRUE ELSE jobAborted
  /\ UNCHANGED <<
       mode, sessionClosed, execAborted,
       stepNum, inExecutions, candidateFinalized, surfaceNode,
       jobPc, jobPublishing, centralBuilderRan,
       dir1State, dir2State, drained,
       delivPc, delivFileState, delivReadbackOk,
       acceptanceWithoutBuilder, unfinalizedMaterialized, selfPublishCancelled,
       staleJobPublished, evidenceOverwritten, summaryWithoutReadback,
       deliveryClaimedAcceptance
     >>

\* session/event: turn/end or session/disposed -> cancel(state) (projection.mjs:126-129, 174-177)
SessionCloseOrTurnEnd ==
  /\ mode = "materialize"
  /\ ~sessionClosed
  /\ (candidateSeq # 0 \/ (jobPc \in {"queued", "wrote_pkg", "validated_built", "wrote_acc"} /\ ~JobSignalAborted))
  /\ sessionClosed' = TRUE
  /\ candidateSeq' = 0
  /\ jobAborted' = IF jobPc \in {"queued", "wrote_pkg", "validated_built", "wrote_acc"} THEN TRUE ELSE jobAborted
  /\ UNCHANGED <<
       mode, sandboxWritable, execAborted,
       stepNum, inExecutions, candidateFinalized, surfaceNode,
       jobPc, jobPublishing, centralBuilderRan,
       dir1State, dir2State, drained,
       delivPc, delivFileState, delivReadbackOk,
       acceptanceWithoutBuilder, unfinalizedMaterialized, selfPublishCancelled,
       staleJobPublished, evidenceOverwritten, summaryWithoutReadback,
       deliveryClaimedAcceptance
     >>

\* External extension replaces event.seq on the session surface (projection.mjs:130-135):
\*   if (event.surfaceOp?.op === "replace") {
\*     for (const seq of event.sourceEventSeqs ?? []) {
\*       const job = state.jobs.get(seq);
\*       if (job && !job.publishing) job.abort.abort();
\*     }
\*   }
ExternalSurfaceReplace ==
  /\ mode = "materialize"
  /\ surfaceNode = "raw_obs"
  /\ jobPc \in {"queued", "wrote_pkg", "validated_built", "wrote_acc"}
  /\ ~JobSignalAborted
  /\ surfaceNode' = "external_replaced"
  /\ jobAborted' = IF ~jobPublishing THEN TRUE ELSE jobAborted
  /\ UNCHANGED <<
       mode, sandboxWritable, sessionClosed, execAborted,
       stepNum, inExecutions, candidateSeq, candidateFinalized,
       jobPc, jobPublishing, centralBuilderRan,
       dir1State, dir2State, drained,
       delivPc, delivFileState, delivReadbackOk,
       acceptanceWithoutBuilder, unfinalizedMaterialized, selfPublishCancelled,
       staleJobPublished, evidenceOverwritten, summaryWithoutReadback,
       deliveryClaimedAcceptance
     >>

\* ===========================================================================
\* Mode 1: scientific-result-projection.mjs + scientific-result-materializer.mjs
\* ===========================================================================

\* Step 1: tools/post-execute (projection.mjs:82-109).
\* Emits only computational observations (NEVER Acceptance!), registers unfinalized
\* candidate keyed by callEvent.seq in state.candidates and executions WeakMap.
PostExecuteRegisterCandidate(argsMatch) ==
  /\ mode = "materialize"
  /\ ~sessionClosed
  /\ ~drained
  /\ ~inExecutions
  /\ candidateSeq = 0
  /\ surfaceNode = "none"
  /\ jobPc = "none"
  /\ argsMatch \in BOOLEAN
  /\ IF argsMatch /\ ~execAborted THEN
       /\ inExecutions' = TRUE
       /\ candidateSeq' = ActiveCallSeq
       /\ candidateFinalized' = FALSE
       /\ UNCHANGED surfaceNode
     ELSE
       \* Mismatched recorded args or aborted exec -> retains observations only, no candidate
       /\ surfaceNode' = "raw_obs"
       /\ UNCHANGED <<inExecutions, candidateSeq, candidateFinalized>>
  /\ UNCHANGED <<
       mode, sandboxWritable, sessionClosed, execAborted,
       stepNum, jobPc, jobAborted, jobPublishing, centralBuilderRan,
       dir1State, dir2State, drained,
       delivPc, delivFileState, delivReadbackOk,
       acceptanceWithoutBuilder, unfinalizedMaterialized, selfPublishCancelled,
       staleJobPublished, evidenceOverwritten, summaryWithoutReadback,
       deliveryClaimedAcceptance
     >>

\* Step 2: tools/result (projection.mjs:113-121).
\* Finalizes candidate ONLY if !isError /\ !aborted /\ canonical value & content unchanged;
\* otherwise deletes candidate from state.candidates.
ToolsResultFinalize(finalValid) ==
  /\ mode = "materialize"
  /\ inExecutions
  /\ finalValid \in BOOLEAN
  /\ inExecutions' = FALSE
  /\ LET ok == finalValid /\ ~execAborted IN
     /\ candidateFinalized' = ok
     /\ IF ~ok THEN candidateSeq' = 0 ELSE UNCHANGED candidateSeq
  /\ UNCHANGED <<
       mode, sandboxWritable, sessionClosed, execAborted,
       stepNum, surfaceNode, jobPc, jobAborted, jobPublishing, centralBuilderRan,
       dir1State, dir2State, drained,
       delivPc, delivFileState, delivReadbackOk,
       acceptanceWithoutBuilder, unfinalizedMaterialized, selfPublishCancelled,
       staleJobPublished, evidenceOverwritten, summaryWithoutReadback,
       deliveryClaimedAcceptance
     >>

\* Step 3: session/event observes tool/result append (projection.mjs:136-147).
\* Matches candidate by sourceEventSeqs[0] === callEvent.seq, deletes candidate,
\* verifies matchesResult (including candidate.finalized /\ !exec.signal.aborted),
\* and schedules deferred job in state.jobs.
SessionAppendToolResult(sourceMatches) ==
  /\ mode = "materialize"
  /\ surfaceNode = "none"
  /\ jobPc = "none"
  /\ (inExecutions \/ candidateSeq # 0 \/ drained = FALSE)
  /\ sourceMatches \in BOOLEAN
  /\ surfaceNode' = "raw_obs"
  /\ IF candidateSeq = ActiveCallSeq /\ sourceMatches THEN
       \* L138-140: delete candidate unconditionally, then check matchesResult()
       /\ candidateSeq' = 0
       /\ IF candidateFinalized /\ ~execAborted /\ ~sessionClosed THEN
            /\ jobPc' = "queued"
            /\ jobAborted' = FALSE
            /\ jobPublishing' = FALSE
            /\ unfinalizedMaterialized' =
                 (unfinalizedMaterialized \/ ~candidateFinalized \/ ~sourceMatches)
          ELSE
            /\ jobPc' = "done_aborted"
            /\ UNCHANGED <<jobAborted, jobPublishing, unfinalizedMaterialized>>
     ELSE
       \* No matching candidate -> raw observations retained, no job started
       /\ jobPc' = "done_aborted"
       /\ UNCHANGED <<candidateSeq, jobAborted, jobPublishing, unfinalizedMaterialized>>
  /\ UNCHANGED <<
       mode, sandboxWritable, sessionClosed, execAborted,
       stepNum, inExecutions, candidateFinalized, centralBuilderRan,
       dir1State, dir2State, drained,
       delivPc, delivFileState, delivReadbackOk,
       acceptanceWithoutBuilder, selfPublishCancelled,
       staleJobPublished, evidenceOverwritten, summaryWithoutReadback,
       deliveryClaimedAcceptance
     >>

\* Step 4: Deferred job starts and materializer writes input/artifacts/result-package.json
\* via createIfAbsent inside contained (session, callId, callSeq) directory
\* (projection.mjs:147-155; materializer.mjs:214-370).
MaterializeWritePackage(fault) ==
  /\ mode = "materialize"
  /\ jobPc = "queued"
  /\ fault \in BOOLEAN
  /\ IF JobSignalAborted \/ surfaceNode # "raw_obs" \/ ~sandboxWritable \/ fault THEN
       \* Aborted, externally replaced, read-only, or workspace escape -> fails closed
       /\ jobPc' = "done_aborted"
       /\ UNCHANGED <<dir1State, dir2State, evidenceOverwritten>>
     ELSE
       /\ jobPc' = "wrote_pkg"
       /\ IF stepNum = 1 THEN
            /\ evidenceOverwritten' = (evidenceOverwritten \/ dir1State # "empty")
            /\ dir1State' = "pkg"
            /\ UNCHANGED dir2State
          ELSE
            \* Reused callId at seq=3 writes to dir2, leaving dir1 untouched!
            /\ evidenceOverwritten' = (evidenceOverwritten \/ dir2State # "empty")
            /\ dir2State' = "pkg"
            /\ UNCHANGED dir1State
  /\ UNCHANGED <<
       mode, sandboxWritable, sessionClosed, execAborted,
       stepNum, inExecutions, candidateSeq, candidateFinalized, surfaceNode,
       jobAborted, jobPublishing, centralBuilderRan, drained,
       delivPc, delivFileState, delivReadbackOk,
       acceptanceWithoutBuilder, unfinalizedMaterialized, selfPublishCancelled,
       staleJobPublished, summaryWithoutReadback, deliveryClaimedAcceptance
     >>

\* Step 5: Materializer reads back persisted JSON + sha256 digests, runs Validator,
\* and derives Acceptance ONLY via central buildAcceptanceReport()
\* (materializer.mjs:372-401).
MaterializeValidateAndBuild(readbackValid) ==
  /\ mode = "materialize"
  /\ jobPc = "wrote_pkg"
  /\ readbackValid \in BOOLEAN
  /\ IF JobSignalAborted \/ ~readbackValid THEN
       /\ jobPc' = "done_aborted"
       /\ UNCHANGED centralBuilderRan
     ELSE
       /\ jobPc' = "validated_built"
       /\ centralBuilderRan' = TRUE
  /\ UNCHANGED <<
       mode, sandboxWritable, sessionClosed, execAborted,
       stepNum, inExecutions, candidateSeq, candidateFinalized, surfaceNode,
       jobAborted, jobPublishing, dir1State, dir2State, drained,
       delivPc, delivFileState, delivReadbackOk,
       acceptanceWithoutBuilder, unfinalizedMaterialized, selfPublishCancelled,
       staleJobPublished, evidenceOverwritten, summaryWithoutReadback,
       deliveryClaimedAcceptance
     >>

\* Step 6: Materializer writes acceptance-report.json via createIfAbsent, reloads via
\* loadAcceptanceReport(), and builds Result Commit (materializer.mjs:402-444).
MaterializeWriteAcceptance ==
  /\ mode = "materialize"
  /\ jobPc = "validated_built"
  /\ IF JobSignalAborted THEN
       /\ jobPc' = "done_aborted"
       /\ UNCHANGED <<dir1State, dir2State>>
     ELSE
       /\ jobPc' = "wrote_acc"
       /\ IF stepNum = 1 THEN
            /\ dir1State' = "acc"
            /\ UNCHANGED dir2State
          ELSE
            /\ dir2State' = "acc"
            /\ UNCHANGED dir1State
  /\ UNCHANGED <<
       mode, sandboxWritable, sessionClosed, execAborted,
       stepNum, inExecutions, candidateSeq, candidateFinalized, surfaceNode,
       jobAborted, jobPublishing, centralBuilderRan, drained,
       delivPc, delivFileState, delivReadbackOk,
       acceptanceWithoutBuilder, unfinalizedMaterialized, selfPublishCancelled,
       staleJobPublished, evidenceOverwritten, summaryWithoutReadback,
       deliveryClaimedAcceptance
     >>

\* Step 7: Projection re-checks signal & surface, sets job.publishing = TRUE,
\* and calls session.append(..., { surfaceOp: { op: "replace" }, sourceEventSeqs: [event.seq] })
\* (projection.mjs:156-165).
JobBeginPublish ==
  /\ mode = "materialize"
  /\ jobPc = "wrote_acc"
  /\ IF JobSignalAborted \/ surfaceNode # "raw_obs" THEN
       \* L156-157: signal.throwIfAborted(); if (!session.surface.nodes.includes(event.seq)) return;
       /\ jobPc' = "done_aborted"
       /\ UNCHANGED <<
            jobPublishing, surfaceNode, acceptanceWithoutBuilder, staleJobPublished
          >>
     ELSE
       /\ jobPublishing' = TRUE
       /\ jobPc' = "publishing"
       /\ surfaceNode' = "self_accepted"
       /\ acceptanceWithoutBuilder' = (acceptanceWithoutBuilder \/ ~centralBuilderRan)
       /\ staleJobPublished' =
            (staleJobPublished \/ JobSignalAborted \/ sessionClosed \/ surfaceNode # "raw_obs")
  /\ UNCHANGED <<
       mode, sandboxWritable, sessionClosed, execAborted,
       stepNum, inExecutions, candidateSeq, candidateFinalized,
       jobAborted, centralBuilderRan, dir1State, dir2State, drained,
       delivPc, delivFileState, delivReadbackOk,
       unfinalizedMaterialized, selfPublishCancelled,
       evidenceOverwritten, summaryWithoutReadback, deliveryClaimedAcceptance
     >>

\* Step 8: Synchronous session/event observer invoked by JobBeginPublish's session.append()
\* (projection.mjs:130-135), followed by `.finally(() => state.jobs.delete(event.seq))` (L166).
\* Because job.publishing = TRUE, `if (job && !job.publishing) job.abort.abort()` does NOT
\* self-cancel the job!
JobSelfPublishObserver ==
  /\ mode = "materialize"
  /\ jobPc = "publishing"
  /\ LET wouldSelfCancel == ~jobPublishing IN
     /\ selfPublishCancelled' = (selfPublishCancelled \/ wouldSelfCancel)
     /\ jobAborted' = (jobAborted \/ wouldSelfCancel)
     /\ jobPublishing' = FALSE
     /\ jobPc' = "done_published"
  /\ UNCHANGED <<
       mode, sandboxWritable, sessionClosed, execAborted,
       stepNum, inExecutions, candidateSeq, candidateFinalized, surfaceNode,
       centralBuilderRan, dir1State, dir2State, drained,
       delivPc, delivFileState, delivReadbackOk,
       acceptanceWithoutBuilder, unfinalizedMaterialized,
       staleJobPublished, evidenceOverwritten, summaryWithoutReadback,
       deliveryClaimedAcceptance
     >>

\* Step 9: agent/pre-step or agent/turn-stopping calls drain(session) (projection.mjs:69-75, 169-173).
\* Awaits all jobs in state.jobs, then clears state.candidates so unmatched candidates
\* cannot leak into a later step with a reused callId.
DrainSession ==
  /\ mode = "materialize"
  /\ ~drained
  /\ (surfaceNode # "none" \/ candidateSeq # 0 \/ sessionClosed)
  /\ jobPc \in {"none", "done_published", "done_aborted"}
  /\ ~inExecutions
  /\ candidateSeq' = 0
  /\ drained' = TRUE
  /\ UNCHANGED <<
       mode, sandboxWritable, sessionClosed, execAborted,
       stepNum, inExecutions, candidateFinalized, surfaceNode,
       jobPc, jobAborted, jobPublishing, centralBuilderRan,
       dir1State, dir2State,
       delivPc, delivFileState, delivReadbackOk,
       acceptanceWithoutBuilder, unfinalizedMaterialized, selfPublishCancelled,
       staleJobPublished, evidenceOverwritten, summaryWithoutReadback,
       deliveryClaimedAcceptance
     >>

\* Step 10: After Step 1 published and drained cleanly, Step 2 reuses the SAME callId
\* at callEvent.seq = 3 (testing distinct (session, callId, call.seq) directory isolation).
StartStep2ReusedCallId ==
  /\ mode = "materialize"
  /\ stepNum = 1
  /\ drained
  /\ ~sessionClosed
  /\ ~execAborted
  /\ sandboxWritable
  /\ dir1State = "acc"
  /\ stepNum' = 2
  /\ drained' = FALSE
  /\ surfaceNode' = "none"
  /\ jobPc' = "none"
  /\ jobAborted' = FALSE
  /\ jobPublishing' = FALSE
  /\ centralBuilderRan' = FALSE
  /\ candidateSeq' = 0
  /\ candidateFinalized' = FALSE
  /\ UNCHANGED <<
       mode, sandboxWritable, sessionClosed, execAborted,
       inExecutions, dir1State, dir2State,
       delivPc, delivFileState, delivReadbackOk,
       acceptanceWithoutBuilder, unfinalizedMaterialized, selfPublishCancelled,
       staleJobPublished, evidenceOverwritten, summaryWithoutReadback,
       deliveryClaimedAcceptance
     >>

\* ===========================================================================
\* Mode 2: runtime/openquantum/agent-presets/openquantum/science-result-delivery.mjs
\* ===========================================================================

\* Step 1: tools/post-execute checks eligibility, not_evaluated envelope, summary need,
\* sandboxWritable, recorded tool/call + args, and workspace containment (delivery.mjs:26-42, 58-76).
DeliveryCheckAndResolve(eligibleLarge, precheckOk) ==
  /\ mode = "delivery"
  /\ delivPc = "idle"
  /\ eligibleLarge \in BOOLEAN
  /\ precheckOk \in BOOLEAN
  /\ IF ~eligibleLarge THEN
       \* Small or ineligible result passes through untouched (delivery.mjs:62-76)
       delivPc' = "returned_passthrough"
     ELSE IF ~sandboxWritable \/ ~precheckOk \/ execAborted THEN
       \* Read-only, missing call, args mismatch, workspace escape, or abort ->
       \* catch retains complete raw output without claiming saved or Acceptance (delivery.mjs:82-85)
       delivPc' = "returned_raw_fallback"
     ELSE
       delivPc' = "resolved_path"
  /\ UNCHANGED <<
       mode, sandboxWritable, sessionClosed, execAborted,
       stepNum, inExecutions, candidateSeq, candidateFinalized, surfaceNode,
       jobPc, jobAborted, jobPublishing, centralBuilderRan,
       dir1State, dir2State, drained,
       delivFileState, delivReadbackOk,
       acceptanceWithoutBuilder, unfinalizedMaterialized, selfPublishCancelled,
       staleJobPublished, evidenceOverwritten, summaryWithoutReadback,
       deliveryClaimedAcceptance
     >>

\* Step 2: saveResult reads existing target and writes via createIfAbsent (delivery.mjs:44-51).
\* Never overwrites colliding foreign data!
DeliveryWriteFile(writeOk, corruptAfterWrite) ==
  /\ mode = "delivery"
  /\ delivPc = "resolved_path"
  /\ writeOk \in BOOLEAN
  /\ corruptAfterWrite \in BOOLEAN
  /\ IF execAborted \/ delivFileState = "foreign" \/ ~writeOk THEN
       \* Collision with differing content (L51) or disk error -> fallback, file untouched!
       /\ delivPc' = "returned_raw_fallback"
       /\ UNCHANGED <<delivFileState, evidenceOverwritten>>
     ELSE
       /\ delivPc' = "wrote_file"
       /\ evidenceOverwritten' = (evidenceOverwritten \/ delivFileState = "foreign")
       /\ delivFileState' = IF corruptAfterWrite THEN "written_corrupt" ELSE "written_ok"
  /\ UNCHANGED <<
       mode, sandboxWritable, sessionClosed, execAborted,
       stepNum, inExecutions, candidateSeq, candidateFinalized, surfaceNode,
       jobPc, jobAborted, jobPublishing, centralBuilderRan,
       dir1State, dir2State, drained,
       delivReadbackOk,
       acceptanceWithoutBuilder, unfinalizedMaterialized, selfPublishCancelled,
       staleJobPublished, summaryWithoutReadback, deliveryClaimedAcceptance
     >>

\* Step 3: saveResult reads back saved file and verifies saved === content /\ !aborted
\* (delivery.mjs:52-55, 77-85). Emits openquantum-science-summary (NOT Acceptance) only
\* on verified readback; otherwise falls back to raw output.
DeliveryVerifyReadback ==
  /\ mode = "delivery"
  /\ delivPc = "wrote_file"
  /\ IF delivFileState = "written_ok" /\ ~execAborted THEN
       /\ delivReadbackOk' = TRUE
       /\ delivPc' = "returned_summary"
       /\ summaryWithoutReadback' = (summaryWithoutReadback \/ delivFileState # "written_ok" \/ execAborted)
       /\ deliveryClaimedAcceptance' = deliveryClaimedAcceptance
     ELSE
       /\ delivPc' = "returned_raw_fallback"
       /\ UNCHANGED <<delivReadbackOk, summaryWithoutReadback, deliveryClaimedAcceptance>>
  /\ UNCHANGED <<
       mode, sandboxWritable, sessionClosed, execAborted,
       stepNum, inExecutions, candidateSeq, candidateFinalized, surfaceNode,
       jobPc, jobAborted, jobPublishing, centralBuilderRan,
       dir1State, dir2State, drained,
       delivFileState,
       acceptanceWithoutBuilder, unfinalizedMaterialized, selfPublishCancelled,
       staleJobPublished, evidenceOverwritten
     >>

Done ==
  /\ IF mode = "materialize" THEN
       drained /\ jobPc \in {"none", "done_published", "done_aborted"}
     ELSE
       delivPc \in {"returned_summary", "returned_raw_fallback", "returned_passthrough"}
  /\ UNCHANGED vars

Next ==
  \/ ExecAbort
  \/ SessionSandboxReadOnly
  \/ SessionCloseOrTurnEnd
  \/ ExternalSurfaceReplace
  \/ \E b \in BOOLEAN : PostExecuteRegisterCandidate(b)
  \/ \E b \in BOOLEAN : ToolsResultFinalize(b)
  \/ \E b \in BOOLEAN : SessionAppendToolResult(b)
  \/ \E b \in BOOLEAN : MaterializeWritePackage(b)
  \/ \E b \in BOOLEAN : MaterializeValidateAndBuild(b)
  \/ MaterializeWriteAcceptance
  \/ JobBeginPublish
  \/ JobSelfPublishObserver
  \/ DrainSession
  \/ StartStep2ReusedCallId
  \/ \E e, p \in BOOLEAN : DeliveryCheckAndResolve(e, p)
  \/ \E w, c \in BOOLEAN : DeliveryWriteFile(w, c)
  \/ DeliveryVerifyReadback
  \/ Done

Spec == Init /\ [][Next]_vars

\* ---------------------------------------------------------------------------
\* Safety Invariants (STATE_LIFECYCLES.md L06)
\* ---------------------------------------------------------------------------

TypeOK ==
  /\ mode \in Modes
  /\ sandboxWritable \in BOOLEAN
  /\ sessionClosed \in BOOLEAN
  /\ execAborted \in BOOLEAN
  /\ stepNum \in 1..2
  /\ inExecutions \in BOOLEAN
  /\ candidateSeq \in {0, 1, 3}
  /\ candidateFinalized \in BOOLEAN
  /\ surfaceNode \in SurfaceStates
  /\ jobPc \in JobPcs
  /\ jobAborted \in BOOLEAN
  /\ jobPublishing \in BOOLEAN
  /\ centralBuilderRan \in BOOLEAN
  /\ dir1State \in {"empty", "pkg", "acc"}
  /\ dir2State \in {"empty", "pkg", "acc"}
  /\ drained \in BOOLEAN
  /\ delivPc \in DeliveryPcs
  /\ delivFileState \in {"empty", "foreign", "written_ok", "written_corrupt"}
  /\ delivReadbackOk \in BOOLEAN
  /\ acceptanceWithoutBuilder \in BOOLEAN
  /\ unfinalizedMaterialized \in BOOLEAN
  /\ selfPublishCancelled \in BOOLEAN
  /\ staleJobPublished \in BOOLEAN
  /\ evidenceOverwritten \in BOOLEAN
  /\ summaryWithoutReadback \in BOOLEAN
  /\ deliveryClaimedAcceptance \in BOOLEAN

\* Property 1 (L06): Raw tool execution completion never claims Acceptance without
\* persisted readback, Validator execution, and central Acceptance Builder.
RawCompletionNeverClaimsAcceptance ==
  /\ ~acceptanceWithoutBuilder
  /\ (surfaceNode = "self_accepted") => centralBuilderRan

\* Property 2 (L06): Materialization never starts without finalized matching call/result.
OnlyFinalizedMatchingCallMaterializes ==
  ~unfinalizedMaterialized

\* Property 3 (L06): Publishing Acceptance (job.publishing=TRUE) never self-cancels via session/event.
SelfPublishNeverSelfCancels ==
  ~selfPublishCancelled

\* Property 4 (L06): A cancelled, read-only, closed, or externally replaced job never publishes Acceptance.
CancelledOrReplacedNeverPublishesAcceptance ==
  ~staleJobPublished

\* Property 5 (L06): Reused callIds bind distinct (session, callId, call.seq) directories and never overwrite prior evidence.
SessionCallSeqBindingPreserved ==
  ~evidenceOverwritten

\* Property 6 (L06): Large-result delivery verifies readback before emitting summary and never fabricates Acceptance.
DeliveryReadbackVerifiedAndNoAcceptance ==
  /\ ~summaryWithoutReadback
  /\ ~deliveryClaimedAcceptance
  /\ (delivPc = "returned_summary") => (delivReadbackOk /\ delivFileState = "written_ok")

\* Property 7 (L06): Once drain() completes at step/turn boundary, no job or candidate remains pending.
DrainLeavesNoDanglingState ==
  drained => (jobPc \in {"none", "done_published", "done_aborted"} /\ candidateSeq = 0)

=============================================================================
