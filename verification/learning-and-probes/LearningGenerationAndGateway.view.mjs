export const title = "OpenQuantum Learning Generation and Model Gateway (L01 + L05)";

export const colors = {
  idle: "teal",
  active: "blue",
  retrying: "orange",
  error: "pink",
};

export const state = (v) => {
  if (v.genConcurrentExec || v.genRunningCount > 1) return "Concurrent course generation violated active mutex";
  if (v.genCalledModelOnExistingDoc) return "Model invoked despite existing course document";
  if (v.genRetriedFailedSameTurn) return "Failed course retried in same Harness turn";
  if (v.genBudgetExceeded) return "Bridge exceeded model call budget";
  if (v.genPublishedAfterAbort) return "Aborted generation persisted course document";
  if (v.gwCapExceeded || v.gwActiveSlots > 2) return "Model gateway exceeded concurrency cap";
  if (v.gwHttpErrAfterHeaders) return "HTTP error written after SSE headers sent";
  if (v.gwSuccessWithoutFinish) return "Gateway reported success on raw EOF without finish";
  if (v.outFinalizedWithStaleOrErr) return "Outline finalized with stale failed prefix";
  if (v.mode === "l01_generation") {
    if (v.genActive) return `L01 generating (turn=${v.genTurn}, doc=${v.genDocExists})`;
    if (v.genFailedTurn === v.genTurn) return `L01 blocked after turn ${v.genTurn} failure`;
    return `L01 idle (turn=${v.genTurn}, doc=${v.genDocExists})`;
  }
  if (v.gwDisposed) return `L05 gateway disposed (slots=${v.gwActiveSlots})`;
  if (v.outPc === "retry_pending") return `L05 outline retry pending (attempt=${v.outAttempt})`;
  if (v.gwActiveSlots > 0) return `L05 streaming (slots=${v.gwActiveSlots}, outline=${v.outPc})`;
  return `L05 idle (outline=${v.outPc})`;
};

export const group = (v) => {
  if (
    v.genConcurrentExec ||
    v.genCalledModelOnExistingDoc ||
    v.genRetriedFailedSameTurn ||
    v.genBudgetExceeded ||
    v.genPublishedAfterAbort ||
    v.gwCapExceeded ||
    v.gwHttpErrAfterHeaders ||
    v.gwSuccessWithoutFinish ||
    v.outFinalizedWithStaleOrErr
  ) {
    return "error";
  }
  if (v.gwDisposed || v.outPc === "retry_pending" || v.genFailedTurn === v.genTurn) return "retrying";
  if (v.genActive || v.gwActiveSlots > 0) return "active";
  return "idle";
};

export const step = (action, _from, to) => {
  switch (action) {
    case "GenStart":
      return to.genActive
        ? `classroomTool enters application.generate (turn ${to.genTurn})`
        : `classroomTool rejects concurrent/same-turn retry (turn ${to.genTurn})`;
    case "GenReadCourse":
      return to.genRunningCount > 0
        ? "application.generate starts SDK generation"
        : "application.generate reuses existing document or exits on abort";
    case "GenAbort":
      return "caller AbortSignal aborts generation";
    case "GenBridgeCall":
      return to.genActive
        ? "createHarnessAiCall completes bounded llm.stream call"
        : "createHarnessAiCall hits budget/error/abort and records failedAttempts";
    case "GenSaveAndFinish":
      return to.genDocExists
        ? "application.generate saves course.document and releases active"
        : "application.generate aborts before save and releases active";
    case "GenAdvanceTurn":
      return `Harness advances to turn ${to.genTurn} for explicit retry`;
    case "GwAdmit":
      return `model-gateway handles request (active slots=${to.gwActiveSlots})`;
    case "GwEmptyOrUsageChunk":
      return "empty delta/usage arrives without sending SSE headers";
    case "GwUsefulDelta":
      return "non-empty delta starts SSE headers and appends outline prefix";
    case "GwValidFinishAndComplete":
      return `gateway finishes with valid finish chunk (slots=${to.gwActiveSlots})`;
    case "GwFailOrRawEof":
      return "gateway catches provider error or raw EOF; outline retry clears failed prefix";
    case "GwClientClose":
      return "client disconnects -> controller.abort() propagates to llm.stream";
    case "GwDispose":
      return "gateway.dispose() aborts all active controllers and closes server";
    case "GwFinishAborted":
      return `aborted stream releases controller slot (slots=${to.gwActiveSlots})`;
    case "Done":
      return "quiescent state";
    default:
      return action;
  }
};
