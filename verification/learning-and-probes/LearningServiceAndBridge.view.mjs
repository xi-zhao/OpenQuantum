export const title = "OpenQuantum Learning Service, Iframe Bridge, Pro Session & PPTX Import (L03 + L04 + L07 + L11)";

export const colors = {
  idle: "teal",
  active: "blue",
  closing: "orange",
  error: "pink",
};

export const state = (v) => {
  if (v.l03PublishedAfterDispose) return "L03 open() published descriptor AFTER dispose()";
  if (v.l03OverlapOldInstance) return "L03 reopen started before old instance closed";
  if (v.l03LeakedOnDispose) return "L03 dispose() resolved with live resources";
  if (v.l04LoadedWithoutHandshake) return "L04 loaded=true without verified peer handshake";
  if (v.l04StaleEffectPublished) return "L04 stale effect published state/reply";
  if (v.l07FabricatedRunnerFailed) return "L07 transport failure fabricated runner failed";
  if (v.l07TerminalShowedStreamClose) return "L07 terminal runner showed stream-closed error";
  if (v.l11WrongFolderSaved) return "L11 PPTX saved into switched folder";
  if (v.l11SuccessBeforeOnImported) return "L11 PPTX reported success before onImported";
  if (v.mode === "l03_service") {
    if (v.svcDisposePc === "disposed") return "L03 disposed cleanly";
    if (v.svcStopped) return `L03 disposing (open=${v.svcOpenPc}, worker=${v.svcWorkerState})`;
    return `L03 ${v.svcOpenPc} (inst=${v.svcInstance}, desc=${v.svcDescriptor})`;
  }
  if (v.mode === "l04_client_bridge") {
    if (v.cliError) return `L04 error banner (attempt=${v.cliAttempt})`;
    if (v.cliLoaded) return `L04 verified handshake ready (attempt=${v.cliAttempt})`;
    return `L04 waiting (attempt=${v.cliAttempt}, svc=${v.cliServiceGen}, fails=${v.cliMonFailures})`;
  }
  if (v.mode === "l07_pro_session") {
    return `L07 runner=${v.proRunnerStatus} (sse=${v.proSseOpen}, err=${v.proConnError})`;
  }
  return `L11 PPTX ${v.pptxPc} (captured=${v.pptxCapturedFolder}, cur=${v.pptxCurrentFolder})`;
};

export const group = (v) => {
  if (
    v.l03PublishedAfterDispose ||
    v.l03OverlapOldInstance ||
    v.l03LeakedOnDispose ||
    v.l04LoadedWithoutHandshake ||
    v.l04StaleEffectPublished ||
    v.l07FabricatedRunnerFailed ||
    v.l07TerminalShowedStreamClose ||
    v.l11WrongFolderSaved ||
    v.l11SuccessBeforeOnImported
  ) {
    return "error";
  }
  if (v.svcStopped || v.cliError || v.proConnError !== "none") return "closing";
  if (
    (v.mode === "l03_service" && v.svcDisposePc === "disposed") ||
    (v.mode === "l04_client_bridge" && v.cliLoaded) ||
    (v.mode === "l11_pptx_import" && v.pptxPc === "toast_success")
  ) {
    return "idle";
  }
  return "active";
};

export const step = (action, _from, to) => {
  switch (action) {
    case "SvcStatusReadOnly":
      return "service.status() performs read-only probe";
    case "SvcBecomeUnhealthy":
      return "OpenMAIC status endpoint becomes unavailable";
    case "SvcOpenStart":
      return `service.open() enters ${to.svcOpenPc}`;
    case "SvcOpenAfterStatusCheck":
      return to.svcOpenPc === "done_ok"
        ? "service.open() reuses healthy instance"
        : "service.open() tears down unhealthy instance before reopen";
    case "SvcOpenDrainAndStartDb":
      return to.svcOpenPc === "creating_db"
        ? `old instance closed -> starts DB for instance ${to.svcInstance}`
        : "service.open() aborts after closing because stopped=true";
    case "SvcOpenAfterDbStartGw":
      return to.svcOpenPc === "creating_gw"
        ? "DB ready -> creates model gateway"
        : "stopped during DB init -> closes DB";
    case "SvcOpenAfterGwForkWorker":
      return to.svcOpenPc === "waiting_ready"
        ? "gateway ready -> forks ui-worker and awaits waitForLearningUi"
        : "stopped during gateway init -> closes gateway & DB";
    case "SvcReadinessResolve":
      return "waitForLearningUi resolves and queues continuation at L230";
    case "SvcOpenPublishDescriptor":
      return to.l03PublishedAfterDispose
        ? "open() published descriptor on DISPOSED service!"
        : to.svcOpenPc === "draining_err"
          ? "open() sees stopped/aborted after readiness -> cleans up and throws without publishing"
          : `open() publishes descriptor for instance ${to.svcDescriptor}`;
    case "SvcReadinessFail":
      return "waitForLearningUi rejects -> catch stops worker & closes services";
    case "SvcOpenFinishErrDrain":
      return "open() catch finishes awaiting closeServices()";
    case "SvcWorkerExit":
      return "ui-worker exits -> reapAppGroup reaps Next group, clears descriptor, closes services";
    case "SvcWorkerClose":
      return "ui-worker stdio closes -> owned.appClosed resolves";
    case "SvcDbClose":
      return "Postgres database worker exits and closes";
    case "SvcDisposeStart":
      return "service.dispose() sets stopped=true, aborts startup, stops worker, closes services";
    case "SvcDisposeFinish":
      return "service.dispose() drains starting and closing cleanly";
    case "CliOpenSettle":
      return "open-ui effect settles (dropped if stale attempt)";
    case "CliIframeOnLoad":
      return "iframe DOM onload fires (does NOT set loaded=true)";
    case "CliForeignMessage":
      return "untrusted origin/source postMessage rejected";
    case "CliVerifiedHandshake":
      return "verified peer theme ready message sets loaded=true";
    case "CliMonitorTick":
      return `watchLearningUi check (failures=${to.cliMonFailures})`;
    case "CliStaleMonitorReturn":
      return "aborted monitor check returns without calling onUnavailable";
    case "CliBridgeStart":
      return "bridge receives verified library request";
    case "CliBridgeReply":
      return "bridge replies only if effect not disposed";
    case "CliUserRetry":
      return "user clicks Retry -> bumps attempt and aborts stale effects";
    case "ProMetadataFail":
      return `Pro metadata error (connError=${to.proConnError}, sseOpen=${to.proSseOpen})`;
    case "ProSseCaughtUp":
      return "Pro SSE caught_up attaches and clears transient error";
    case "ProRunnerAdvance":
      return `Pro runner status -> ${to.proRunnerStatus}`;
    case "ProSseClosed":
      return "Pro SSE stream closed (ignored if runner terminal)";
    case "ProSwitchSession":
      return "user switches Pro conversation -> isCurrent=false";
    case "PptxTriggerPicker":
      return `PPTX picker captures ${to.pptxCapturedFolder}`;
    case "PptxSwitchFolder":
      return `user switches current folder to ${to.pptxCurrentFolder}`;
    case "PptxSelectFile":
      return "user chooses PPTX file";
    case "PptxParseResult":
      return `PPTX parse -> ${to.pptxPc}`;
    case "PptxOnImportedSettle":
      return `PPTX onImported -> ${to.pptxPc} (savedFolder=${to.pptxSavedFolder})`;
    case "PptxEmitSuccess":
      return "PPTX toast.success emitted after onImported resolved";
    case "Done":
      return "quiescent state";
    default:
      return action;
  }
};
