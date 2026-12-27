export const title = "OpenQuantum Credential Field Cards and Standalone Window Forms (B06)";

export const colors = {
  idle: "teal",
  active: "blue",
  locked: "orange",
  error: "pink",
};

export const state = (v) => {
  if (v.draftLeakedOnComplete) return "Secret draft remained after submit completion";
  if (v.draftLeakedOnPageHide) return "Secret draft survived pagehide";
  if (v.autoRetriedWrite) return "Credential write auto-retried on failure";
  if (v.unconfirmedRemoval) return "Credential removed without confirmation";
  if (v.windowSecondSubmit) return "Standalone window submitted twice";
  if (v.concurrentCardWrite) return "Overlapping inline credential writes";
  if (v.formKind === "card") {
    if (v.pc === "card_committing") return `Card committing ${v.op} (draft cleared)`;
    if (v.pc === "card_refreshing") return "Card refreshing snapshot (draft cleared)";
    if (v.pc === "card_sealing") return `Card sealing ${v.op}`;
    if (v.pc === "card_preparing") return `Card preparing ${v.op}`;
    if (v.cardPageHidden) return "Card hidden (drafts cleared)";
    if (v.cardConfirmRemoval) return "Card awaiting remove confirmation";
    return v.draftInMap ? "Card editing secret draft" : "Card idle";
  }
  if (v.pc === "win_loading") return "Window loading /credential-info";
  if (v.pc === "win_load_failed") return "Window load failed (locked)";
  if (v.pc === "win_submitting") return `Window posting ${v.op}`;
  if (v.pc === "win_locked_ok") return "Window locked after success (inputs cleared)";
  if (v.pc === "win_locked_err") return "Window locked after error (inputs cleared)";
  return v.inputHasSecret ? "Window ready (secret entered)" : "Window ready";
};

export const group = (v) => {
  if (
    v.draftLeakedOnComplete ||
    v.draftLeakedOnPageHide ||
    v.autoRetriedWrite ||
    v.unconfirmedRemoval ||
    v.windowSecondSubmit ||
    v.concurrentCardWrite
  ) {
    return "error";
  }
  if (
    v.cardPageHidden ||
    v.pc === "win_locked_ok" ||
    v.pc === "win_locked_err" ||
    v.pc === "win_load_failed"
  ) {
    return "locked";
  }
  if (
    v.pc === "card_idle" && !v.draftInMap && !v.cardConfirmRemoval
  ) {
    return "idle";
  }
  if (v.pc === "win_ready" && !v.inputHasSecret) return "idle";
  return "active";
};

export const step = (action, _from, to) => {
  switch (action) {
    case "CardTypeSecret":
      return "user enters secret into inline card (stored in drafts Map)";
    case "CardPageHide":
      return "pagehide fires -> clearCredentialDrafts() clears drafts Map";
    case "CardArmRemoveConfirm":
      return "first Remove click arms confirmRemoval gate without sending RPC";
    case "CardCancelRemove":
      return "Cancel clears confirmRemoval gate";
    case "CardStartWrite":
      return `inline card starts ${to.op} (pending added, controls disabled)`;
    case "CardBlockedWhilePending":
      return "duplicate click ignored while field is pending";
    case "CardPrepareOk":
      return "credential.field.prepare returns one-time public key & nonce";
    case "CardPrepareOrSealFail":
      return "prepare/seal fails -> finally clears input & drafts, starts read-only refresh";
    case "CardSealAndCommit":
      return "sealCredentialField completes -> clears input & drafts, sends commit";
    case "CardCommitOutcome":
      return to.cardFallbackOffered
        ? "commit fails/unknown -> no retry, fallback offered, read-only refresh"
        : "commit completes -> clears input/drafts/pending, read-only refresh";
    case "CardRefreshFinish":
      return "read-only refresh completes (no write retried)";
    case "WinLoadFinish":
      return to.winReady
        ? "/credential-info resolves -> window ready=true"
        : "/credential-info fails -> window remains locked (ready=false)";
    case "WinTypeSecret":
      return "user enters secret in standalone window";
    case "WinSubmitEmptySet":
      return "empty set submit returns early without POSTing /credential";
    case "WinSubmitSet":
      return "window sets submitting=true and POSTs /credential (set)";
    case "WinClickRemove":
      return to.winSubmitting
        ? "user confirms remove dialog -> window POSTs /credential (remove)"
        : "user cancels confirm dialog -> remove aborted";
    case "WinBlockedSubmitAttempt":
      return "second/concurrent submit blocked by !ready || submitting";
    case "WinPostOutcome":
      return to.pc === "win_locked_ok"
        ? "window POST succeeds -> ready=false, inputs cleared, submitting=false"
        : "window POST fails -> ready=false (locked), inputs cleared, submitting=false";
    case "Done":
      return "quiescent state";
    default:
      return action;
  }
};
