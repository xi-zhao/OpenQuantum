export const title = "OpenQuantum Scientific Result Projection, Materialization, and Delivery (L06)";

export const colors = {
  idle: "teal",
  active: "blue",
  waiting: "orange",
  error: "pink",
};

export const state = (v) => {
  if (v.acceptanceWithoutBuilder) return "Acceptance surfaced without central Builder";
  if (v.unfinalizedMaterialized) return "Unfinalized or mismatched call materialized";
  if (v.selfPublishCancelled) return "Self-publish triggered self-cancel";
  if (v.staleJobPublished) return "Cancelled or replaced job published Acceptance";
  if (v.evidenceOverwritten) return "Existing evidence overwritten";
  if (v.summaryWithoutReadback) return "Delivery summary returned without verified readback";
  if (v.deliveryClaimedAcceptance) return "Delivery fabricated Acceptance";
  if (v.mode === "delivery") {
    if (v.delivPc === "idle") return "Delivery idle";
    if (v.delivPc === "resolved_path") return "Delivery path resolved";
    if (v.delivPc === "wrote_file") return "Delivery file written, awaiting readback";
    if (v.delivPc === "returned_summary") return "Delivery summary returned (not_evaluated)";
    if (v.delivPc === "returned_raw_fallback") return "Delivery failed closed, raw output retained";
    return "Delivery passed through unchanged";
  }
  if (v.drained) return `Step ${v.stepNum} drained (${v.surfaceNode})`;
  if (v.jobPc === "publishing") return "Self-publishing Acceptance replacement";
  if (v.jobPc === "wrote_acc") return "Acceptance persisted, awaiting publish check";
  if (v.jobPc === "validated_built") return "Validated and built by central Acceptance Builder";
  if (v.jobPc === "wrote_pkg") return "Result package persisted, awaiting readback";
  if (v.jobPc === "queued") return `Materialization queued (${v.surfaceNode})`;
  if (v.inExecutions) return "Candidate registered, awaiting tools/result";
  if (v.candidateSeq !== 0) return "Candidate finalized, awaiting session append";
  if (v.surfaceNode === "raw_obs") return "Raw observations only (no Acceptance)";
  return `Step ${v.stepNum} idle`;
};

export const group = (v) => {
  if (
    v.acceptanceWithoutBuilder ||
    v.unfinalizedMaterialized ||
    v.selfPublishCancelled ||
    v.staleJobPublished ||
    v.evidenceOverwritten ||
    v.summaryWithoutReadback ||
    v.deliveryClaimedAcceptance
  ) {
    return "error";
  }
  if (
    v.jobPc === "queued" ||
    v.jobPc === "wrote_pkg" ||
    v.jobPc === "validated_built" ||
    v.jobPc === "wrote_acc" ||
    v.delivPc === "wrote_file"
  ) {
    return "waiting";
  }
  if (
    v.drained ||
    v.delivPc === "returned_summary" ||
    v.delivPc === "returned_raw_fallback" ||
    v.delivPc === "returned_passthrough" ||
    (v.mode === "materialize" && v.surfaceNode === "none" && !v.inExecutions && v.candidateSeq === 0)
  ) {
    return "idle";
  }
  return "active";
};

export const step = (action, _from, to) => {
  switch (action) {
    case "ExecAbort":
      return "caller aborts exec.signal";
    case "SessionSandboxReadOnly":
      return "session switches to read-only -> cancels candidates and jobs";
    case "SessionCloseOrTurnEnd":
      return "turn/end or session/disposed -> cancels candidates and jobs";
    case "ExternalSurfaceReplace":
      return "external extension replaces surface node -> aborts stale job";
    case "PostExecuteRegisterCandidate":
      return to.inExecutions
        ? "post-execute projects observations and registers unfinalized candidate"
        : "post-execute retains observations without candidate";
    case "ToolsResultFinalize":
      return to.candidateFinalized
        ? "tools/result confirms unchanged final result"
        : "tools/result rejects mutated or failed result";
    case "SessionAppendToolResult":
      return to.jobPc === "queued"
        ? "tool/result appended -> matches call.seq -> queues materialization job"
        : "tool/result appended -> no materialization job started";
    case "MaterializeWritePackage":
      return to.jobPc === "wrote_pkg"
        ? "materializer writes input, artifacts, and result-package via createIfAbsent"
        : "materializer aborts or fails closed before writing package";
    case "MaterializeValidateAndBuild":
      return to.jobPc === "validated_built"
        ? "persisted readback verified -> Validator -> central Acceptance Builder"
        : "readback mismatch or abort -> aborts without Acceptance";
    case "MaterializeWriteAcceptance":
      return to.jobPc === "wrote_acc"
        ? "writes acceptance-report.json and builds Result Commit"
        : "aborted before persisting acceptance-report.json";
    case "JobBeginPublish":
      return to.jobPc === "publishing"
        ? "re-checks signal & surface -> job.publishing=true -> appends replacement"
        : "aborted or surface replaced -> suppresses Acceptance publication";
    case "JobSelfPublishObserver":
      return "session/event sees job.publishing=true -> does not self-cancel";
    case "DrainSession":
      return "drain() settles jobs and clears unmatched candidates";
    case "StartStep2ReusedCallId":
      return "step 2 reuses callId at new call.seq";
    case "DeliveryCheckAndResolve":
      return to.delivPc === "resolved_path"
        ? "delivery checks policy, call/args, and workspace containment"
        : to.delivPc === "returned_passthrough"
          ? "small or ineligible result passed through unchanged"
          : "delivery pre-check fails -> retains complete raw output";
    case "DeliveryWriteFile":
      return to.delivPc === "wrote_file"
        ? "writes full result via createIfAbsent"
        : "collision or write error -> retains complete raw output without overwriting";
    case "DeliveryVerifyReadback":
      return to.delivPc === "returned_summary"
        ? "readback verified -> returns openquantum-science-summary (not_evaluated)"
        : "readback mismatch or abort -> retains complete raw output";
    case "Done":
      return "quiescent state";
    default:
      return action;
  }
};
