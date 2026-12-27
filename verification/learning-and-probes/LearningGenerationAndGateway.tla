------------------- MODULE LearningGenerationAndGateway -------------------
(*
 * Formal model of OpenQuantum's Quantum Learning classroom generation
 * lifecycle (L01) and private OpenMAIC model gateway + outline retry stream
 * recovery (L05).
 *
 * Covered source code (sync commit recorded in verify-learning-and-probes):
 *   - src/learning/application.mjs:51-128
 *       createLearningApplication: active Set mutual exclusion (L52, L107-108,
 *       L125), read/sessionId check (L110-111), existing document reuse (L112),
 *       signal.throwIfAborted guards (L113, L115), atomic save (L123).
 *   - runtime/openquantum/agent-presets/openquantum/learning-tools.mjs:13-92
 *       createHarnessAiCall: 15-call bridge budget (L20, L25), abort checks
 *       (L24, L33), finish(stop) + non-empty requirement (L36-39, L46).
 *       classroomTool: failedAttempts WeakMap same-turn retry guard (L52,
 *       L80-88).
 *   - src/learning/model-gateway.mjs:88-184
 *       createModelGateway: 6-slot controllers cap (L90, L96-97, L170),
 *       client close abort (L99-100), SSE headersSent gate on useful deltas
 *       only (L123-132, L136-147), valid finish requirement rejecting raw EOF
 *       (L102, L148-159), HTTP error only before headersSent (L166-167),
 *       dispose() aborting all active controllers (L183).
 *   - scripts/lib/openmaic-ui-source.mjs:129-144
 *       app/api/generate/scene-outlines-stream/route.ts overlay: fullStream
 *       error handling throwing instead of finalizing parsed prefix (L136-138),
 *       retry catch clearing parsedOutlines/languageDirective/courseTitle
 *       before next attempt (L139-143).
 *
 * Roles & Bounds:
 *   - Branching at Init via `mode \in {"l01_generation", "l05_gateway_outline"}`:
 *     - l01_generation: 2 concurrent callers (g1, g2) targeting 1 session-bound
 *       course across turns 1..MaxTurns (2), scaled BridgeBudget = 2 (models
 *       real 15-call `++calls > 15` pre-increment guard), existing doc TRUE/FALSE.
 *     - l05_gateway_outline: 3 concurrent gateway requests (r1 = outline stream
 *       consumer with up to MaxOutlineAttempts = 2, r2 & r3 = concurrent
 *       requests) competing for scaled GatewayCap = 2 (models real 6-slot
 *       `controllers.size >= 6` guard), with empty/usage deltas, useful deltas,
 *       valid finish, provider error, raw EOF, client close, and dispose().
 *
 * Every action maps to one indivisible synchronous block between await points
 * in the real Node.js / Next.js code.
 *)
EXTENDS Naturals

CONSTANTS
  BridgeBudget,       \* Default: 2 (models real 15-call cap in learning-tools.mjs:25)
  MaxTurns,           \* Default: 2
  GatewayCap,         \* Default: 2 (models real 6-slot cap in model-gateway.mjs:96)
  MaxOutlineAttempts  \* Default: 2 (models real 3-attempt loop in route.ts)

Modes == {"l01_generation", "l05_gateway_outline"}
GenCallers == {"g1", "g2"}
GenPcs == {"idle", "reading", "generating", "done_ok", "done_reused", "done_err"}
GwReqs == {"r1", "r2", "r3"}
GwPcs == {"idle", "streaming", "done_ok", "done_http_err", "done_sse_err", "done_429", "done_aborted"}
OutlinePcs == {"idle", "running", "retry_pending", "done", "failed"}

VARIABLES
  mode,

  \* L01: classroom generation state (application.mjs + learning-tools.mjs)
  genTurn,            \* 1..MaxTurns: current Harness turn
  genDocExists,       \* BOOLEAN: course.document persisted on disk
  genActive,          \* BOOLEAN: active.has(courseId)
  genRunningCount,    \* 0..2: callers concurrently inside generate() body
  genFailedTurn,      \* 0..MaxTurns: failedAttempts.get(agent) turn for courseId
  genPc,              \* [GenCallers -> GenPcs]
  genCallTurn,        \* [GenCallers -> 0..MaxTurns]
  genAborted,         \* [GenCallers -> BOOLEAN]
  genBridgeCalls,     \* [GenCallers -> 0..BridgeBudget+1]
  genBridgeExecuted,  \* [GenCallers -> 0..BridgeBudget+1]

  \* L05: model gateway + outline retry state (model-gateway.mjs + openmaic-ui-source.mjs)
  gwDisposed,         \* BOOLEAN: gateway.dispose() called
  gwActiveSlots,      \* 0..3: controllers.size
  reqPc,              \* [GwReqs -> GwPcs]
  reqStreamed,        \* [GwReqs -> BOOLEAN]: body.stream === true
  reqHeadersSent,     \* [GwReqs -> BOOLEAN]: res.headersSent
  reqAborted,         \* [GwReqs -> BOOLEAN]: controller.signal.aborted
  reqValidFinish,     \* [GwReqs -> BOOLEAN]: valid finish chunk observed
  outAttempt,         \* 0..MaxOutlineAttempts: outline retry attempt counter (bound to r1)
  outParsedPrefix,    \* BOOLEAN: parsedOutlines.length > 0 in current attempt
  outStalePrefix,     \* BOOLEAN: parsedOutlines still holds un-cleared prefix from a failed attempt
  outPc,              \* OutlinePcs

  \* Ghost safety latches
  genConcurrentExec,             \* BOOLEAN: >1 caller simultaneously inside generate()
  genCalledModelOnExistingDoc,   \* BOOLEAN: model invoked despite existing course.document
  genRetriedFailedSameTurn,      \* BOOLEAN: entered application.generate on already-failed turn
  genBudgetExceeded,             \* BOOLEAN: llm.stream ran past BridgeBudget
  genPublishedAfterAbort,        \* BOOLEAN: save(course) persisted after signal aborted
  gwCapExceeded,                 \* BOOLEAN: controllers.size exceeded GatewayCap
  gwHttpErrAfterHeaders,         \* BOOLEAN: HTTP error status written after res.headersSent
  gwSuccessWithoutFinish,        \* BOOLEAN: stream completed OK without valid finish chunk
  outFinalizedWithStaleOrErr     \* BOOLEAN: outline finalized with stale prefix or after error

vars == <<
  mode,
  genTurn, genDocExists, genActive, genRunningCount, genFailedTurn,
  genPc, genCallTurn, genAborted, genBridgeCalls, genBridgeExecuted,
  gwDisposed, gwActiveSlots, reqPc, reqStreamed, reqHeadersSent,
  reqAborted, reqValidFinish, outAttempt, outParsedPrefix, outStalePrefix, outPc,
  genConcurrentExec, genCalledModelOnExistingDoc, genRetriedFailedSameTurn,
  genBudgetExceeded, genPublishedAfterAbort,
  gwCapExceeded, gwHttpErrAfterHeaders, gwSuccessWithoutFinish,
  outFinalizedWithStaleOrErr
>>

Init ==
  /\ mode \in Modes
  /\ genTurn = 1
  /\ genDocExists \in IF mode = "l01_generation" THEN {FALSE, TRUE} ELSE {FALSE}
  /\ genActive = FALSE
  /\ genRunningCount = 0
  /\ genFailedTurn = 0
  /\ genPc = [c \in GenCallers |-> "idle"]
  /\ genCallTurn = [c \in GenCallers |-> 0]
  /\ genAborted = [c \in GenCallers |-> FALSE]
  /\ genBridgeCalls = [c \in GenCallers |-> 0]
  /\ genBridgeExecuted = [c \in GenCallers |-> 0]
  /\ gwDisposed = FALSE
  /\ gwActiveSlots = 0
  /\ reqPc = [r \in GwReqs |-> "idle"]
  /\ reqStreamed = [r \in GwReqs |-> IF r = "r1" THEN TRUE ELSE (r = "r2")]
  /\ reqHeadersSent = [r \in GwReqs |-> FALSE]
  /\ reqAborted = [r \in GwReqs |-> FALSE]
  /\ reqValidFinish = [r \in GwReqs |-> FALSE]
  /\ outAttempt = 0
  /\ outParsedPrefix = FALSE
  /\ outStalePrefix = FALSE
  /\ outPc = "idle"
  /\ genConcurrentExec = FALSE
  /\ genCalledModelOnExistingDoc = FALSE
  /\ genRetriedFailedSameTurn = FALSE
  /\ genBudgetExceeded = FALSE
  /\ genPublishedAfterAbort = FALSE
  /\ gwCapExceeded = FALSE
  /\ gwHttpErrAfterHeaders = FALSE
  /\ gwSuccessWithoutFinish = FALSE
  /\ outFinalizedWithStaleOrErr = FALSE

\* ===========================================================================
\* PART 1: L01 Classroom Generation, Failed-Attempt Guard & 15-Call Budget
\*         src/learning/application.mjs + learning-tools.mjs
\* ===========================================================================

\* learning-tools.mjs:80-88 + application.mjs:106-108:
\*   Synchronous entry: check failedAttempts.get(agent) === `${turn}:${courseId}`,
\*   then synchronously check active.has(id) and reserve active.add(id) before
\*   the first await (read(id)).
GenStart(c) ==
  /\ mode = "l01_generation"
  /\ genPc[c] = "idle"
  /\ IF genFailedTurn = genTurn THEN
       \* L83: same-turn retry blocked before calling application.generate
       /\ genPc' = [genPc EXCEPT ![c] = "done_err"]
       /\ UNCHANGED <<genActive, genFailedTurn, genCallTurn, genRetriedFailedSameTurn>>
     ELSE IF genActive THEN
       \* application.mjs:107 throws -> learning-tools.mjs:88 records failedAttempts
       /\ genPc' = [genPc EXCEPT ![c] = "done_err"]
       /\ genFailedTurn' = genTurn
       /\ genCallTurn' = [genCallTurn EXCEPT ![c] = genTurn]
       /\ UNCHANGED <<genActive, genRetriedFailedSameTurn>>
     ELSE
       /\ genRetriedFailedSameTurn' = (genRetriedFailedSameTurn \/ (genFailedTurn = genTurn))
       /\ genActive' = TRUE
       /\ genCallTurn' = [genCallTurn EXCEPT ![c] = genTurn]
       /\ genPc' = [genPc EXCEPT ![c] = "reading"]
       /\ UNCHANGED genFailedTurn
  /\ UNCHANGED <<
       mode, genTurn, genDocExists, genRunningCount, genAborted,
       genBridgeCalls, genBridgeExecuted,
       gwDisposed, gwActiveSlots, reqPc, reqStreamed, reqHeadersSent,
       reqAborted, reqValidFinish, outAttempt, outParsedPrefix, outStalePrefix, outPc,
       genConcurrentExec, genCalledModelOnExistingDoc, genBudgetExceeded,
       genPublishedAfterAbort, gwCapExceeded, gwHttpErrAfterHeaders,
       gwSuccessWithoutFinish, outFinalizedWithStaleOrErr
     >>

\* application.mjs:110-114:
\*   await read(id): if course.document already exists, reuse and release active
\*   in finally (0 model calls); else check signal.throwIfAborted() and enter generate().
GenReadCourse(c) ==
  /\ mode = "l01_generation"
  /\ genPc[c] = "reading"
  /\ IF genDocExists THEN
       /\ genActive' = FALSE
       /\ genPc' = [genPc EXCEPT ![c] = "done_reused"]
       /\ UNCHANGED <<genRunningCount, genFailedTurn, genConcurrentExec>>
     ELSE IF genAborted[c] THEN
       /\ genActive' = FALSE
       /\ genFailedTurn' = genCallTurn[c]
       /\ genPc' = [genPc EXCEPT ![c] = "done_err"]
       /\ UNCHANGED <<genRunningCount, genConcurrentExec>>
     ELSE
       /\ genRunningCount' = genRunningCount + 1
       /\ genConcurrentExec' = (genConcurrentExec \/ genRunningCount >= 1)
       /\ genPc' = [genPc EXCEPT ![c] = "generating"]
       /\ UNCHANGED <<genActive, genFailedTurn>>
  /\ UNCHANGED <<
       mode, genTurn, genDocExists, genCallTurn, genAborted,
       genBridgeCalls, genBridgeExecuted,
       gwDisposed, gwActiveSlots, reqPc, reqStreamed, reqHeadersSent,
       reqAborted, reqValidFinish, outAttempt, outParsedPrefix, outStalePrefix, outPc,
       genCalledModelOnExistingDoc, genRetriedFailedSameTurn, genBudgetExceeded,
       genPublishedAfterAbort, gwCapExceeded, gwHttpErrAfterHeaders,
       gwSuccessWithoutFinish, outFinalizedWithStaleOrErr
     >>

\* External abort of caller's AbortSignal (exec.signal or 600s timeout, L84)
GenAbort(c) ==
  /\ mode = "l01_generation"
  /\ genPc[c] \in {"reading", "generating"}
  /\ ~genAborted[c]
  /\ genAborted' = [genAborted EXCEPT ![c] = TRUE]
  /\ UNCHANGED <<
       mode, genTurn, genDocExists, genActive, genRunningCount, genFailedTurn,
       genPc, genCallTurn, genBridgeCalls, genBridgeExecuted,
       gwDisposed, gwActiveSlots, reqPc, reqStreamed, reqHeadersSent,
       reqAborted, reqValidFinish, outAttempt, outParsedPrefix, outStalePrefix, outPc,
       genConcurrentExec, genCalledModelOnExistingDoc, genRetriedFailedSameTurn,
       genBudgetExceeded, genPublishedAfterAbort,
       gwCapExceeded, gwHttpErrAfterHeaders, gwSuccessWithoutFinish,
       outFinalizedWithStaleOrErr
     >>

\* learning-tools.mjs:23-47:
\*   One bridge.aiCall() step: checks signal.throwIfAborted() (L24),
\*   pre-increments calls and enforces ++calls <= BridgeBudget (L25),
\*   and checks finish(stop) + non-empty result (L36-46).
GenBridgeCall(c, streamOk) ==
  /\ mode = "l01_generation"
  /\ genPc[c] = "generating"
  /\ streamOk \in {TRUE, FALSE}
  /\ genBridgeCalls[c] <= BridgeBudget
  /\ IF genAborted[c] THEN
       /\ genActive' = FALSE
       /\ genRunningCount' = genRunningCount - 1
       /\ genFailedTurn' = genCallTurn[c]
       /\ genPc' = [genPc EXCEPT ![c] = "done_err"]
       /\ UNCHANGED <<
            genBridgeCalls, genBridgeExecuted,
            genCalledModelOnExistingDoc, genBudgetExceeded
          >>
     ELSE IF genBridgeCalls[c] + 1 > BridgeBudget THEN
       \* L25: ++calls > 15 throws BEFORE invoking llm.stream
       /\ genBridgeCalls' = [genBridgeCalls EXCEPT ![c] = genBridgeCalls[c] + 1]
       /\ genActive' = FALSE
       /\ genRunningCount' = genRunningCount - 1
       /\ genFailedTurn' = genCallTurn[c]
       /\ genPc' = [genPc EXCEPT ![c] = "done_err"]
       /\ UNCHANGED <<genBridgeExecuted, genCalledModelOnExistingDoc, genBudgetExceeded>>
     ELSE
       /\ genBridgeCalls' = [genBridgeCalls EXCEPT ![c] = genBridgeCalls[c] + 1]
       /\ genBridgeExecuted' = [genBridgeExecuted EXCEPT ![c] = genBridgeExecuted[c] + 1]
       /\ genCalledModelOnExistingDoc' = (genCalledModelOnExistingDoc \/ genDocExists)
       /\ genBudgetExceeded' = (genBudgetExceeded \/ genBridgeExecuted[c] + 1 > BridgeBudget)
       /\ IF streamOk THEN
            UNCHANGED <<genActive, genRunningCount, genFailedTurn, genPc>>
          ELSE
            \* Provider error, non-stop finish, or raw EOF without finish (L37, L46)
            /\ genActive' = FALSE
            /\ genRunningCount' = genRunningCount - 1
            /\ genFailedTurn' = genCallTurn[c]
            /\ genPc' = [genPc EXCEPT ![c] = "done_err"]
  /\ UNCHANGED <<
       mode, genTurn, genDocExists, genCallTurn, genAborted,
       gwDisposed, gwActiveSlots, reqPc, reqStreamed, reqHeadersSent,
       reqAborted, reqValidFinish, outAttempt, outParsedPrefix, outStalePrefix, outPc,
       genConcurrentExec, genRetriedFailedSameTurn, genPublishedAfterAbort,
       gwCapExceeded, gwHttpErrAfterHeaders, gwSuccessWithoutFinish,
       outFinalizedWithStaleOrErr
     >>

\* application.mjs:115-125:
\*   After generate() returns, re-checks signal.throwIfAborted() (L115), saves
\*   course.document atomically (L123), and releases active.delete(id) (L125).
GenSaveAndFinish(c) ==
  /\ mode = "l01_generation"
  /\ genPc[c] = "generating"
  /\ genBridgeExecuted[c] >= 1
  /\ IF genAborted[c] THEN
       /\ genActive' = FALSE
       /\ genRunningCount' = genRunningCount - 1
       /\ genFailedTurn' = genCallTurn[c]
       /\ genPc' = [genPc EXCEPT ![c] = "done_err"]
       /\ UNCHANGED <<genDocExists, genPublishedAfterAbort>>
     ELSE
       /\ genPublishedAfterAbort' = (genPublishedAfterAbort \/ genAborted[c])
       /\ genDocExists' = TRUE
       /\ genActive' = FALSE
       /\ genRunningCount' = genRunningCount - 1
       /\ genPc' = [genPc EXCEPT ![c] = "done_ok"]
       /\ UNCHANGED genFailedTurn
  /\ UNCHANGED <<
       mode, genTurn, genCallTurn, genAborted, genBridgeCalls, genBridgeExecuted,
       gwDisposed, gwActiveSlots, reqPc, reqStreamed, reqHeadersSent,
       reqAborted, reqValidFinish, outAttempt, outParsedPrefix, outStalePrefix, outPc,
       genConcurrentExec, genCalledModelOnExistingDoc, genRetriedFailedSameTurn,
       genBudgetExceeded, gwCapExceeded, gwHttpErrAfterHeaders,
       gwSuccessWithoutFinish, outFinalizedWithStaleOrErr
     >>

\* Harness starts Turn 2 (explicit user retry after Turn 1 failure, learning-tools.mjs:80)
GenAdvanceTurn ==
  /\ mode = "l01_generation"
  /\ genTurn < MaxTurns
  /\ genFailedTurn = genTurn
  /\ ~genActive
  /\ genTurn' = genTurn + 1
  /\ UNCHANGED <<
       mode, genDocExists, genActive, genRunningCount, genFailedTurn,
       genPc, genCallTurn, genAborted, genBridgeCalls, genBridgeExecuted,
       gwDisposed, gwActiveSlots, reqPc, reqStreamed, reqHeadersSent,
       reqAborted, reqValidFinish, outAttempt, outParsedPrefix, outStalePrefix, outPc,
       genConcurrentExec, genCalledModelOnExistingDoc, genRetriedFailedSameTurn,
       genBudgetExceeded, genPublishedAfterAbort,
       gwCapExceeded, gwHttpErrAfterHeaders, gwSuccessWithoutFinish,
       outFinalizedWithStaleOrErr
     >>

\* ===========================================================================
\* PART 2: L05 Model Gateway Concurrency, SSE/HTTP Boundary, Abort & Outline Retry
\*         src/learning/model-gateway.mjs + scripts/lib/openmaic-ui-source.mjs
\* ===========================================================================

\* model-gateway.mjs:96-102:
\*   Synchronous slot check `if (controllers.size >= 6) -> 429`, else add
\*   controller to Set before awaiting body/stream.
GwAdmit(r) ==
  /\ mode = "l05_gateway_outline"
  /\ ~gwDisposed
  /\ IF r = "r1" THEN
       /\ outPc \in {"idle", "retry_pending"}
       /\ reqPc[r] \in {"idle", "done_http_err", "done_sse_err", "done_429"}
       /\ outAttempt < MaxOutlineAttempts
     ELSE
       reqPc[r] = "idle"
  /\ IF gwActiveSlots >= GatewayCap THEN
       /\ reqPc' = [reqPc EXCEPT ![r] = "done_429"]
       /\ IF r = "r1" THEN
            \* Outline attempt got HTTP 429 -> catch clears prefix and retries if attempts remain
            /\ outAttempt' = outAttempt + 1
            /\ outParsedPrefix' = FALSE
            /\ outStalePrefix' = FALSE
            /\ outPc' = IF outAttempt + 1 < MaxOutlineAttempts THEN "retry_pending" ELSE "failed"
          ELSE
            UNCHANGED <<outAttempt, outParsedPrefix, outStalePrefix, outPc>>
       /\ UNCHANGED <<gwActiveSlots, reqHeadersSent, reqAborted, reqValidFinish, gwCapExceeded>>
     ELSE
       /\ gwActiveSlots' = gwActiveSlots + 1
       /\ gwCapExceeded' = (gwCapExceeded \/ gwActiveSlots + 1 > GatewayCap)
       /\ reqPc' = [reqPc EXCEPT ![r] = "streaming"]
       /\ reqHeadersSent' = [reqHeadersSent EXCEPT ![r] = FALSE]
       /\ reqAborted' = [reqAborted EXCEPT ![r] = FALSE]
       /\ reqValidFinish' = [reqValidFinish EXCEPT ![r] = FALSE]
       /\ IF r = "r1" THEN
            /\ outAttempt' = outAttempt + 1
            /\ outPc' = "running"
            /\ UNCHANGED <<outParsedPrefix, outStalePrefix>>
          ELSE
            UNCHANGED <<outAttempt, outParsedPrefix, outStalePrefix, outPc>>
  /\ UNCHANGED <<
       mode, genTurn, genDocExists, genActive, genRunningCount, genFailedTurn,
       genPc, genCallTurn, genAborted, genBridgeCalls, genBridgeExecuted,
       gwDisposed, reqStreamed,
       genConcurrentExec, genCalledModelOnExistingDoc, genRetriedFailedSameTurn,
       genBudgetExceeded, genPublishedAfterAbort,
       gwHttpErrAfterHeaders, gwSuccessWithoutFinish, outFinalizedWithStaleOrErr
     >>

\* model-gateway.mjs:136-147:
\*   Empty text/reasoning delta or usage chunk does NOT call write(), so
\*   res.headersSent stays FALSE and startup errors remain HTTP errors.
GwEmptyOrUsageChunk(r) ==
  /\ mode = "l05_gateway_outline"
  /\ reqPc[r] = "streaming"
  /\ ~reqAborted[r]
  /\ ~reqHeadersSent[r]
  /\ UNCHANGED vars

\* model-gateway.mjs:123-144:
\*   Useful non-empty text/reasoning/tool-call delta calls write(): sets
\*   res.headersSent = TRUE for streamed requests; for outline consumer r1,
\*   appends to parsedOutlines prefix.
GwUsefulDelta(r) ==
  /\ mode = "l05_gateway_outline"
  /\ reqPc[r] = "streaming"
  /\ ~reqAborted[r]
  /\ ~reqHeadersSent[r]
  /\ reqHeadersSent' = [reqHeadersSent EXCEPT ![r] = reqStreamed[r]]
  /\ IF r = "r1" THEN
       outParsedPrefix' = TRUE
     ELSE
       UNCHANGED outParsedPrefix
  /\ UNCHANGED <<
       mode, genTurn, genDocExists, genActive, genRunningCount, genFailedTurn,
       genPc, genCallTurn, genAborted, genBridgeCalls, genBridgeExecuted,
       gwDisposed, gwActiveSlots, reqPc, reqStreamed, reqAborted, reqValidFinish,
       outAttempt, outStalePrefix, outPc,
       genConcurrentExec, genCalledModelOnExistingDoc, genRetriedFailedSameTurn,
       genBudgetExceeded, genPublishedAfterAbort,
       gwCapExceeded, gwHttpErrAfterHeaders, gwSuccessWithoutFinish,
       outFinalizedWithStaleOrErr
     >>

\* model-gateway.mjs:148-159, 169-172:
\*   Valid finish chunk ("stop" | "tool-calls" | "max-tokens") received;
\*   completes response (200 SSE [DONE] or 200 JSON) and releases controller slot.
GwValidFinishAndComplete(r) ==
  /\ mode = "l05_gateway_outline"
  /\ reqPc[r] = "streaming"
  /\ ~reqAborted[r]
  /\ reqValidFinish' = [reqValidFinish EXCEPT ![r] = TRUE]
  /\ reqHeadersSent' = [reqHeadersSent EXCEPT ![r] = TRUE]
  /\ gwSuccessWithoutFinish' = (gwSuccessWithoutFinish \/ FALSE)
  /\ gwActiveSlots' = gwActiveSlots - 1
  /\ reqPc' = [reqPc EXCEPT ![r] = "done_ok"]
  /\ IF r = "r1" THEN
       /\ outPc' = "done"
       /\ outFinalizedWithStaleOrErr' = (outFinalizedWithStaleOrErr \/ outStalePrefix)
     ELSE
       UNCHANGED <<outPc, outFinalizedWithStaleOrErr>>
  /\ UNCHANGED <<
       mode, genTurn, genDocExists, genActive, genRunningCount, genFailedTurn,
       genPc, genCallTurn, genAborted, genBridgeCalls, genBridgeExecuted,
       gwDisposed, reqStreamed, reqAborted,
       outAttempt, outParsedPrefix, outStalePrefix,
       genConcurrentExec, genCalledModelOnExistingDoc, genRetriedFailedSameTurn,
       genBudgetExceeded, genPublishedAfterAbort,
       gwCapExceeded, gwHttpErrAfterHeaders
     >>

\* model-gateway.mjs:149-168, 169-172 + openmaic-ui-source.mjs:136-143:
\*   Provider yields finish(error) OR stream terminates at raw EOF with
\*   finish === "error" (L157 throws "incomplete-model-response").
\*   - Before headersSent: writes HTTP 502 JSON error (L166).
\*   - After headersSent: writes SSE error frame + [DONE] (L167), never HTTP error.
\*   - Outline consumer r1: fullStream sees error part -> throws -> catch resets
\*     parsedOutlines = [] before retrying (L139-143).
GwFailOrRawEof(r) ==
  /\ mode = "l05_gateway_outline"
  /\ reqPc[r] = "streaming"
  /\ ~reqAborted[r]
  /\ gwActiveSlots' = gwActiveSlots - 1
  /\ IF ~reqHeadersSent[r] THEN
       /\ gwHttpErrAfterHeaders' = (gwHttpErrAfterHeaders \/ reqHeadersSent[r])
       /\ reqPc' = [reqPc EXCEPT ![r] = "done_http_err"]
     ELSE
       /\ reqPc' = [reqPc EXCEPT ![r] = "done_sse_err"]
       /\ UNCHANGED gwHttpErrAfterHeaders
  /\ IF r = "r1" THEN
       \* openmaic-ui-source.mjs:139-143 clears parsedOutlines/languageDirective/courseTitle
       /\ outParsedPrefix' = FALSE
       /\ outStalePrefix' = FALSE
       /\ outPc' = IF outAttempt < MaxOutlineAttempts THEN "retry_pending" ELSE "failed"
     ELSE
       UNCHANGED <<outParsedPrefix, outStalePrefix, outPc>>
  /\ UNCHANGED <<
       mode, genTurn, genDocExists, genActive, genRunningCount, genFailedTurn,
       genPc, genCallTurn, genAborted, genBridgeCalls, genBridgeExecuted,
       gwDisposed, reqStreamed, reqHeadersSent, reqAborted, reqValidFinish,
       outAttempt,
       genConcurrentExec, genCalledModelOnExistingDoc, genRetriedFailedSameTurn,
       genBudgetExceeded, genPublishedAfterAbort,
       gwCapExceeded, gwSuccessWithoutFinish, outFinalizedWithStaleOrErr
     >>

\* model-gateway.mjs:99-100:
\*   Client closes connection before res.writableEnded -> controller.abort().
GwClientClose(r) ==
  /\ mode = "l05_gateway_outline"
  /\ reqPc[r] = "streaming"
  /\ ~reqAborted[r]
  /\ reqAborted' = [reqAborted EXCEPT ![r] = TRUE]
  /\ UNCHANGED <<
       mode, genTurn, genDocExists, genActive, genRunningCount, genFailedTurn,
       genPc, genCallTurn, genAborted, genBridgeCalls, genBridgeExecuted,
       gwDisposed, gwActiveSlots, reqPc, reqStreamed, reqHeadersSent, reqValidFinish,
       outAttempt, outParsedPrefix, outStalePrefix, outPc,
       genConcurrentExec, genCalledModelOnExistingDoc, genRetriedFailedSameTurn,
       genBudgetExceeded, genPublishedAfterAbort,
       gwCapExceeded, gwHttpErrAfterHeaders, gwSuccessWithoutFinish,
       outFinalizedWithStaleOrErr
     >>

\* model-gateway.mjs:183:
\*   dispose() synchronously aborts every controller in controllers Set and closes server.
GwDispose ==
  /\ mode = "l05_gateway_outline"
  /\ ~gwDisposed
  /\ gwDisposed' = TRUE
  /\ reqAborted' =
       [r \in GwReqs |-> IF reqPc[r] = "streaming" THEN TRUE ELSE reqAborted[r]]
  /\ UNCHANGED <<
       mode, genTurn, genDocExists, genActive, genRunningCount, genFailedTurn,
       genPc, genCallTurn, genAborted, genBridgeCalls, genBridgeExecuted,
       gwActiveSlots, reqPc, reqStreamed, reqHeadersSent, reqValidFinish,
       outAttempt, outParsedPrefix, outStalePrefix, outPc,
       genConcurrentExec, genCalledModelOnExistingDoc, genRetriedFailedSameTurn,
       genBudgetExceeded, genPublishedAfterAbort,
       gwCapExceeded, gwHttpErrAfterHeaders, gwSuccessWithoutFinish,
       outFinalizedWithStaleOrErr
     >>

\* model-gateway.mjs:135, 160-172:
\*   Aborted stream catches AbortError, releases controller slot in finally.
GwFinishAborted(r) ==
  /\ mode = "l05_gateway_outline"
  /\ reqPc[r] = "streaming"
  /\ reqAborted[r]
  /\ gwActiveSlots' = gwActiveSlots - 1
  /\ reqPc' = [reqPc EXCEPT ![r] = "done_aborted"]
  /\ IF r = "r1" THEN
       /\ outParsedPrefix' = FALSE
       /\ outStalePrefix' = FALSE
       /\ outPc' = "failed"
     ELSE
       UNCHANGED <<outParsedPrefix, outStalePrefix, outPc>>
  /\ UNCHANGED <<
       mode, genTurn, genDocExists, genActive, genRunningCount, genFailedTurn,
       genPc, genCallTurn, genAborted, genBridgeCalls, genBridgeExecuted,
       gwDisposed, reqStreamed, reqHeadersSent, reqAborted, reqValidFinish,
       outAttempt,
       genConcurrentExec, genCalledModelOnExistingDoc, genRetriedFailedSameTurn,
       genBudgetExceeded, genPublishedAfterAbort,
       gwCapExceeded, gwHttpErrAfterHeaders, gwSuccessWithoutFinish,
       outFinalizedWithStaleOrErr
     >>

Done ==
  /\ IF mode = "l01_generation" THEN
       /\ ~genActive
       /\ genRunningCount = 0
       /\ \A c \in GenCallers : genPc[c] \in {"idle", "done_ok", "done_reused", "done_err"}
     ELSE
       /\ gwActiveSlots = 0
       /\ \A r \in GwReqs : reqPc[r] # "streaming"
  /\ UNCHANGED vars

Next ==
  \/ \E c \in GenCallers :
       \/ GenStart(c)
       \/ GenReadCourse(c)
       \/ GenAbort(c)
       \/ \E ok \in {TRUE, FALSE} : GenBridgeCall(c, ok)
       \/ GenSaveAndFinish(c)
  \/ GenAdvanceTurn
  \/ \E r \in GwReqs :
       \/ GwAdmit(r)
       \/ GwEmptyOrUsageChunk(r)
       \/ GwUsefulDelta(r)
       \/ GwValidFinishAndComplete(r)
       \/ GwFailOrRawEof(r)
       \/ GwClientClose(r)
       \/ GwFinishAborted(r)
  \/ GwDispose
  \/ Done

Spec == Init /\ [][Next]_vars

\* ---------------------------------------------------------------------------
\* Safety Invariants
\* ---------------------------------------------------------------------------

TypeOK ==
  /\ mode \in Modes
  /\ genTurn \in 1..MaxTurns
  /\ genDocExists \in BOOLEAN
  /\ genActive \in BOOLEAN
  /\ genRunningCount \in 0..2
  /\ genFailedTurn \in 0..MaxTurns
  /\ \A c \in GenCallers :
       /\ genPc[c] \in GenPcs
       /\ genCallTurn[c] \in 0..MaxTurns
       /\ genAborted[c] \in BOOLEAN
       /\ genBridgeCalls[c] \in 0..(BridgeBudget + 1)
       /\ genBridgeExecuted[c] \in 0..(BridgeBudget + 1)
  /\ gwDisposed \in BOOLEAN
  /\ gwActiveSlots \in 0..3
  /\ \A r \in GwReqs :
       /\ reqPc[r] \in GwPcs
       /\ reqStreamed[r] \in BOOLEAN
       /\ reqHeadersSent[r] \in BOOLEAN
       /\ reqAborted[r] \in BOOLEAN
       /\ reqValidFinish[r] \in BOOLEAN
  /\ outAttempt \in 0..MaxOutlineAttempts
  /\ outParsedPrefix \in BOOLEAN
  /\ outStalePrefix \in BOOLEAN
  /\ outPc \in OutlinePcs
  /\ genConcurrentExec \in BOOLEAN
  /\ genCalledModelOnExistingDoc \in BOOLEAN
  /\ genRetriedFailedSameTurn \in BOOLEAN
  /\ genBudgetExceeded \in BOOLEAN
  /\ genPublishedAfterAbort \in BOOLEAN
  /\ gwCapExceeded \in BOOLEAN
  /\ gwHttpErrAfterHeaders \in BOOLEAN
  /\ gwSuccessWithoutFinish \in BOOLEAN
  /\ outFinalizedWithStaleOrErr \in BOOLEAN

\* Property 1 (L01): In-instance `active` Set prevents concurrent generation of the same course.
ActiveCourseMutualExclusion ==
  genRunningCount <= 1 /\ ~genConcurrentExec

\* Property 2 (L01): A course with an existing persisted document is reused with 0 model calls.
ExistingDocumentReusedWithoutModel ==
  ~genCalledModelOnExistingDoc

\* Property 3 (L01): A failed generation attempt blocks automatic same-turn retry for that course.
FailedAttemptBlocksSameTurnRetry ==
  ~genRetriedFailedSameTurn

\* Property 4 (L01): One bridge never executes more than BridgeBudget (15 in prod) llm.stream calls.
BridgeBudgetBounded ==
  (\A c \in GenCallers : genBridgeExecuted[c] <= BridgeBudget) /\ ~genBudgetExceeded

\* Property 5 (L01): An aborted generation never publishes a classroom document.
AbortNeverPublishesCourse ==
  ~genPublishedAfterAbort

\* Property 6 (L05): Gateway active controllers never exceed GatewayCap (6 in prod).
GatewayConcurrencyBounded ==
  gwActiveSlots <= GatewayCap /\ ~gwCapExceeded

\* Property 7 (L05): HTTP error responses (400/502) are sent only before SSE headersSent.
HttpErrorOnlyBeforeHeadersSent ==
  ~gwHttpErrAfterHeaders

\* Property 8 (L05): A gateway stream never reports success without a valid finish chunk (raw EOF fails).
RawEofNeverSucceeds ==
  ~gwSuccessWithoutFinish /\ (\A r \in GwReqs : reqPc[r] = "done_ok" => reqValidFinish[r])

\* Property 9 (L05): gateway.dispose() synchronously propagates abort to every active stream.
DisposeAbortsAllActiveStreams ==
  gwDisposed => \A r \in GwReqs : reqPc[r] = "streaming" => reqAborted[r]

\* Property 10 (L05): Outline retry clears prior failed prefix and never finalizes stale/error output.
OutlineRetryClearsFailedPrefix ==
  ~outFinalizedWithStaleOrErr /\ (outPc = "retry_pending" => ~outParsedPrefix /\ ~outStalePrefix)

=============================================================================
