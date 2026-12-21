export const title = "OpenQuantum Pasqal Cloud Submission, Recovery, Append, and Control";

export const colors = {
  idle: "teal",
  active: "blue",
  pending: "orange",
  error: "pink",
};

export const state = (v) => {
  const dup = Object.values(v.cloudSendCount || {}).some((c) => c > 1);
  if (dup) return "Duplicate paid cloud submission";
  if (v.sentWithoutDurableClaim) return "Cloud send without durable claim";
  if (v.concurrentAppendWhilePending) return "Concurrent append bypassed pending reservation";
  if (v.falseNotSubmitted) return "Send-attempted request marked not_submitted";
  if (v.falseControlAck || (v.recControlState === "response_received" && !v.cloudCtrlAcked)) {
    return "Control response reported without cloud ack";
  }
  if (v.recControlState === "response_received") return "Batch closed (response received)";
  if (v.recControlState === "requested") return "Batch close/cancel requested";
  if (v.pendingOwner !== "none") return `Pending batch reservation (${v.pendingOwner})`;
  if (v.recState?.r1 === "submitted") return "Parent batch submitted";
  if (v.recState?.r1 === "outcome_unknown") return "Parent submission outcome unknown";
  if (v.recState?.r1 === "mapping_required") return "Parent batch mapping required";
  return "Idle";
};

export const group = (v) => {
  const dup = Object.values(v.cloudSendCount || {}).some((c) => c > 1);
  if (
    dup ||
    v.sentWithoutDurableClaim ||
    v.concurrentAppendWhilePending ||
    v.falseNotSubmitted ||
    v.falseControlAck
  ) {
    return "error";
  }
  if (v.pendingOwner !== "none" || v.recState?.r1 === "outcome_unknown" || v.recControlState === "requested") {
    return "pending";
  }
  if (v.recState?.r1 === "none") return "idle";
  return "active";
};

export const step = (action, _from, to) => {
  switch (action) {
    case "CreateWriteClaim":
      return "submit(r1) writes durable request claim and prepared receipt";
    case "CreateMarkSubmitting":
      return "submit(r1) persists state=submitting and send_attempted=true";
    case "CreateCloudSuccess":
      return "sdk.create_batch returns batch b1 and writes pending-batches/b1";
    case "CreateCloudUncertain":
      return to.cloudBatchExists
        ? "sdk.create_batch times out after reaching cloud (outcome_unknown)"
        : "sdk.create_batch fails before reaching cloud (outcome_unknown)";
    case "CreateMapJobsOk":
      return "match_jobs(r1) confirms jobs, saves submitted, clears pending";
    case "CreateMapJobsFail":
      return "match_jobs(r1) fails; stays mapping_required with pending reservation";
    case "AppendReservePending":
      return `submit(${to.pendingOwner}) writes pending-batches/b1 reservation`;
    case "AppendWriteClaim":
      return "append writes durable request claim and prepared receipt";
    case "AppendMarkSubmitting":
      return "append persists state=submitting and send_attempted=true";
    case "AppendCloudSuccess":
      return "sdk.add_jobs returns batch (mapping_required)";
    case "AppendCloudUncertain":
      return "sdk.add_jobs times out/fails (outcome_unknown; pending kept)";
    case "AppendMapJobsOk":
      return "match_jobs confirms append jobs, saves submitted, clears pending";
    case "AppendMapJobsFail":
      return "match_jobs fails on append (outcome_unknown; pending kept)";
    case "SubmitCrash":
      return "process crashes during submit (durable state remains on disk)";
    case "RetrySubmitAttempt":
      return "retry submit() blocked by permanent request claim";
    case "RecoverNotSubmitted":
      return "recover() confirms send_attempted=false -> not_submitted and clears pending";
    case "RecoverConfirmedOnCloud":
      return "recover() verifies cloud batch/jobs read-only -> submitted and clears pending";
    case "ControlMarkRequested":
      return "control() persists control.state=requested under batch lock";
    case "ControlCloudRespond":
      return "sdk.close_batch responds -> persists control.state=response_received";
    case "ControlCloudFail":
      return "sdk.close_batch fails/crashes -> control.state stays requested";
    case "Done":
      return "quiescent state";
    default:
      return action;
  }
};
