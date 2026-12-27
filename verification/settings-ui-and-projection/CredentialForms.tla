----------------------- MODULE CredentialForms --------------------------
(*
 * Formal model of OpenQuantum's credential field cards and standalone loopback
 * credential window form submission lifecycle (STATE_LIFECYCLES.md protocol B06).
 *
 * Covered source code (sync commit recorded in verify-settings-ui-and-projection):
 *   - runtime/chatgpt/ui/credential-cards.mjs:8-15, 92-135, 145-162
 *       drafts/pending/failures module stores, clearCredentialDrafts on pagehide,
 *       renderField -> write(operation): pending guard (L99), non-empty set check
 *       (L101), confirmRemoval two-step gate + Cancel (L102-111), prepare (L116),
 *       sealCredentialField (L117), pre-commit draft/input clearing (L118),
 *       attempted flag (L119), commit (L120-123), catch no-retry error handling
 *       (L124-128), finally clearing + pending.delete + read-only refresh (L129-133)
 *   - src/settings/codex/credential-ui.mjs:18-78
 *       ready/submitting/inputs/removals state (L20-22), send(action):
 *       ready/submitting guard (L30), empty set early return (L37-41),
 *       post("/credential") (L42), ready=false on both success (L44) and catch
 *       (L47), finally clearing inputs & resetting submitting (L48-51),
 *       #remove confirm() gate (L54-56), /credential-info ready init (L57-78)
 *
 * Roles & Bounds:
 *   - Surface chosen at Init from {"card", "window"}.
 *   - Inline card ("card"): up to MaxWrites = 2 sequential user-initiated write
 *     attempts (set or confirmed remove), concurrent click while pending,
 *     pagehide event, and all commit outcomes (200, 400/409, 403, 500, network).
 *   - Standalone window ("window"): /credential-info load (ok or fail), typing,
 *     empty set submit, non-empty set submit, confirmed/cancelled remove,
 *     concurrent or post-outcome second submit attempts, and all POST outcomes.
 *
 * Every action maps to one indivisible synchronous block between await points
 * or one browser event handler in credential-cards.mjs and credential-ui.mjs.
 *)
EXTENDS Naturals

CONSTANTS
  MaxWrites     \* Default: 2

FormKinds == {"card", "window"}
Pcs == {
  "card_idle", "card_preparing", "card_sealing", "card_committing", "card_refreshing",
  "win_loading", "win_ready", "win_submitting", "win_locked_ok", "win_locked_err", "win_load_failed"
}
Ops == {"none", "set", "remove"}
CardCommitOutcomes == {"ok_200", "err_400_409", "err_403", "err_500", "network_err"}
WinPostOutcomes == {"ok_200", "http_err", "network_err"}

VARIABLES
  formKind,             \* FormKinds: "card" or "window"
  pc,                   \* Pcs
  op,                   \* Ops: active submission operation

  \* Secret input & draft state
  draftInMap,           \* BOOLEAN: credential-cards.mjs drafts.has(field.name)
  inputHasSecret,       \* BOOLEAN: DOM input.value.trim() !== ""

  \* Inline card state (credential-cards.mjs:8-15, 97-134)
  cardPending,          \* BOOLEAN: pending.has(field.name)
  cardConfirmRemoval,   \* BOOLEAN: local confirmRemoval gate (L97, L102-111)
  cardAttempted,        \* BOOLEAN: local attempted flag (L114, L119, L121)
  cardFallbackOffered,  \* BOOLEAN: failures.has(field.name) (L123, L126)
  cardPageHidden,       \* BOOLEAN: window pagehide event fired (L15)
  cardWritesCount,      \* 0..MaxWrites: total user writes initiated on card
  commitsThisOp,        \* 0..2: commit/POST calls dispatched in current operation

  \* Standalone window state (credential-ui.mjs:22-78)
  winReady,             \* BOOLEAN: ready flag (L22, L44, L47, L73)
  winSubmitting,        \* BOOLEAN: submitting flag (L22, L31, L50)
  winAttempted,         \* BOOLEAN: a /credential POST has been dispatched
  winPostsTotal,        \* 0..2: total /credential POSTs sent in window lifetime

  \* Ghost safety latches
  draftLeakedOnComplete,\* BOOLEAN: submit completed while draft or input still non-empty
  draftLeakedOnPageHide,\* BOOLEAN: pagehide left drafts Map non-empty
  autoRetriedWrite,     \* BOOLEAN: single submission dispatched >1 commit/POST
  unconfirmedRemoval,   \* BOOLEAN: remove write started without user confirmation
  concurrentCardWrite,  \* BOOLEAN: second card write entered while pending=TRUE
  windowSecondSubmit    \* BOOLEAN: standalone window sent >1 /credential POST

vars == <<
  formKind, pc, op,
  draftInMap, inputHasSecret,
  cardPending, cardConfirmRemoval, cardAttempted, cardFallbackOffered,
  cardPageHidden, cardWritesCount, commitsThisOp,
  winReady, winSubmitting, winAttempted, winPostsTotal,
  draftLeakedOnComplete, draftLeakedOnPageHide, autoRetriedWrite,
  unconfirmedRemoval, concurrentCardWrite, windowSecondSubmit
>>

Init ==
  /\ formKind \in FormKinds
  /\ pc = IF formKind = "card" THEN "card_idle" ELSE "win_loading"
  /\ op = "none"
  /\ draftInMap = FALSE
  /\ inputHasSecret = FALSE
  /\ cardPending = FALSE
  /\ cardConfirmRemoval = FALSE
  /\ cardAttempted = FALSE
  /\ cardFallbackOffered = FALSE
  /\ cardPageHidden = FALSE
  /\ cardWritesCount = 0
  /\ commitsThisOp = 0
  /\ winReady = FALSE
  /\ winSubmitting = FALSE
  /\ winAttempted = FALSE
  /\ winPostsTotal = 0
  /\ draftLeakedOnComplete = FALSE
  /\ draftLeakedOnPageHide = FALSE
  /\ autoRetriedWrite = FALSE
  /\ unconfirmedRemoval = FALSE
  /\ concurrentCardWrite = FALSE
  /\ windowSecondSubmit = FALSE

\* ===========================================================================
\* Surface 1: Inline Credential Cards (runtime/chatgpt/ui/credential-cards.mjs)
\* ===========================================================================

\* User types secret into field input (L157: drafts.set(field.name, value))
CardTypeSecret ==
  /\ formKind = "card"
  /\ pc = "card_idle"
  /\ ~cardPending
  /\ ~cardPageHidden
  /\ ~inputHasSecret
  /\ draftInMap' = TRUE
  /\ inputHasSecret' = TRUE
  /\ UNCHANGED <<
       formKind, pc, op,
       cardPending, cardConfirmRemoval, cardAttempted, cardFallbackOffered,
       cardPageHidden, cardWritesCount, commitsThisOp,
       winReady, winSubmitting, winAttempted, winPostsTotal,
       draftLeakedOnComplete, draftLeakedOnPageHide, autoRetriedWrite,
       unconfirmedRemoval, concurrentCardWrite, windowSecondSubmit
     >>

\* Browser pagehide event -> clearCredentialDrafts() -> drafts.clear() (L14-15)
CardPageHide ==
  /\ formKind = "card"
  /\ ~cardPageHidden
  /\ LET nextDraft == FALSE IN
     /\ cardPageHidden' = TRUE
     /\ draftInMap' = nextDraft
     /\ draftLeakedOnPageHide' = (draftLeakedOnPageHide \/ nextDraft)
  /\ UNCHANGED <<
       formKind, pc, op, inputHasSecret,
       cardPending, cardConfirmRemoval, cardAttempted, cardFallbackOffered,
       cardWritesCount, commitsThisOp,
       winReady, winSubmitting, winAttempted, winPostsTotal,
       draftLeakedOnComplete, autoRetriedWrite,
       unconfirmedRemoval, concurrentCardWrite, windowSecondSubmit
     >>

\* First Remove click arms confirmRemoval gate without sending any RPC (L102-111)
CardArmRemoveConfirm ==
  /\ formKind = "card"
  /\ pc = "card_idle"
  /\ ~cardPending
  /\ ~cardConfirmRemoval
  /\ ~cardPageHidden
  /\ cardConfirmRemoval' = TRUE
  /\ UNCHANGED <<
       formKind, pc, op, draftInMap, inputHasSecret,
       cardPending, cardAttempted, cardFallbackOffered,
       cardPageHidden, cardWritesCount, commitsThisOp,
       winReady, winSubmitting, winAttempted, winPostsTotal,
       draftLeakedOnComplete, draftLeakedOnPageHide, autoRetriedWrite,
       unconfirmedRemoval, concurrentCardWrite, windowSecondSubmit
     >>

\* Cancel button clears confirmRemoval gate (L106-108)
CardCancelRemove ==
  /\ formKind = "card"
  /\ pc = "card_idle"
  /\ ~cardPending
  /\ cardConfirmRemoval
  /\ ~cardPageHidden
  /\ cardConfirmRemoval' = FALSE
  /\ UNCHANGED <<
       formKind, pc, op, draftInMap, inputHasSecret,
       cardPending, cardAttempted, cardFallbackOffered,
       cardPageHidden, cardWritesCount, commitsThisOp,
       winReady, winSubmitting, winAttempted, winPostsTotal,
       draftLeakedOnComplete, draftLeakedOnPageHide, autoRetriedWrite,
       unconfirmedRemoval, concurrentCardWrite, windowSecondSubmit
     >>

\* Start write("set") with non-empty input or confirmed write("remove") (L98-116)
CardStartWrite(operation) ==
  /\ formKind = "card"
  /\ pc = "card_idle"
  /\ ~cardPending
  /\ ~cardPageHidden
  /\ cardWritesCount < MaxWrites
  /\ operation \in {"set", "remove"}
  /\ (operation = "set" => inputHasSecret)          \* L101: empty input returns early
  /\ (operation = "remove" => cardConfirmRemoval)   \* L102: confirmation required
  /\ cardPending' = TRUE
  /\ cardConfirmRemoval' = FALSE
  /\ op' = operation
  /\ cardAttempted' = FALSE
  /\ commitsThisOp' = 0
  /\ cardWritesCount' = cardWritesCount + 1
  /\ pc' = "card_preparing"
  /\ unconfirmedRemoval' = (unconfirmedRemoval \/ (operation = "remove" /\ ~cardConfirmRemoval))
  /\ concurrentCardWrite' = (concurrentCardWrite \/ cardPending)
  /\ UNCHANGED <<
       formKind, draftInMap, inputHasSecret,
       cardFallbackOffered, cardPageHidden,
       winReady, winSubmitting, winAttempted, winPostsTotal,
       draftLeakedOnComplete, draftLeakedOnPageHide, autoRetriedWrite,
       windowSecondSubmit
     >>

\* Duplicate click while pending is blocked synchronously at L99
CardBlockedWhilePending ==
  /\ formKind = "card"
  /\ cardPending
  /\ UNCHANGED vars

\* credential.field.prepare succeeds -> proceed to sealCredentialField (L116-117)
CardPrepareOk ==
  /\ formKind = "card"
  /\ pc = "card_preparing"
  /\ pc' = "card_sealing"
  /\ UNCHANGED <<
       formKind, op, draftInMap, inputHasSecret,
       cardPending, cardConfirmRemoval, cardAttempted, cardFallbackOffered,
       cardPageHidden, cardWritesCount, commitsThisOp,
       winReady, winSubmitting, winAttempted, winPostsTotal,
       draftLeakedOnComplete, draftLeakedOnPageHide, autoRetriedWrite,
       unconfirmedRemoval, concurrentCardWrite, windowSecondSubmit
     >>

\* prepare or sealCredentialField throws -> catch (L124-128) + finally clear (L129)
CardPrepareOrSealFail ==
  /\ formKind = "card"
  /\ pc \in {"card_preparing", "card_sealing"}
  /\ LET nextInput == FALSE
         nextDraft == FALSE
     IN
     /\ inputHasSecret' = nextInput
     /\ draftInMap' = nextDraft
     /\ cardPending' = FALSE
     /\ cardFallbackOffered' = TRUE
     /\ pc' = "card_refreshing"
     /\ draftLeakedOnComplete' = (draftLeakedOnComplete \/ nextInput \/ nextDraft)
  /\ UNCHANGED <<
       formKind, op, cardConfirmRemoval, cardAttempted,
       cardPageHidden, cardWritesCount, commitsThisOp,
       winReady, winSubmitting, winAttempted, winPostsTotal,
       draftLeakedOnPageHide, autoRetriedWrite,
       unconfirmedRemoval, concurrentCardWrite, windowSecondSubmit
     >>

\* sealCredentialField finishes -> clears input & drafts BEFORE commit RPC (L117-120)
CardSealAndCommit ==
  /\ formKind = "card"
  /\ pc = "card_sealing"
  /\ inputHasSecret' = FALSE
  /\ draftInMap' = FALSE
  /\ cardAttempted' = TRUE
  /\ commitsThisOp' = commitsThisOp + 1
  /\ autoRetriedWrite' = (autoRetriedWrite \/ commitsThisOp >= 1)
  /\ pc' = "card_committing"
  /\ UNCHANGED <<
       formKind, op, cardPending, cardConfirmRemoval, cardFallbackOffered,
       cardPageHidden, cardWritesCount,
       winReady, winSubmitting, winAttempted, winPostsTotal,
       draftLeakedOnComplete, draftLeakedOnPageHide,
       unconfirmedRemoval, concurrentCardWrite, windowSecondSubmit
     >>

\* credential.field.commit settles (200, 400/409, 403, 500, or network error)
\* -> catch (L124-128) + finally clears input/drafts/pending (L129), enters read-only refresh (L131)
CardCommitOutcome(outcome) ==
  /\ formKind = "card"
  /\ pc = "card_committing"
  /\ outcome \in CardCommitOutcomes
  /\ LET nextInput == FALSE
         nextDraft == FALSE
         nextAttempted == outcome \in {"ok_200", "err_500", "network_err"}
         nextFallback == outcome \in {"err_403", "err_500", "network_err"}
     IN
     /\ inputHasSecret' = nextInput
     /\ draftInMap' = nextDraft
     /\ cardPending' = FALSE
     /\ cardAttempted' = nextAttempted
     /\ cardFallbackOffered' = nextFallback
     /\ pc' = "card_refreshing"
     /\ draftLeakedOnComplete' = (draftLeakedOnComplete \/ nextInput \/ nextDraft)
  /\ UNCHANGED <<
       formKind, op, cardConfirmRemoval,
       cardPageHidden, cardWritesCount, commitsThisOp,
       winReady, winSubmitting, winAttempted, winPostsTotal,
       draftLeakedOnPageHide, autoRetriedWrite,
       unconfirmedRemoval, concurrentCardWrite, windowSecondSubmit
     >>

\* Read-only refresh() in finally completes (ok or failed) -> never retries commit (L131-132)
CardRefreshFinish(refreshOk) ==
  /\ formKind = "card"
  /\ pc = "card_refreshing"
  /\ refreshOk \in {TRUE, FALSE}
  /\ pc' = "card_idle"
  /\ op' = "none"
  /\ commitsThisOp' = 0
  /\ UNCHANGED <<
       formKind, draftInMap, inputHasSecret,
       cardPending, cardConfirmRemoval, cardAttempted, cardFallbackOffered,
       cardPageHidden, cardWritesCount,
       winReady, winSubmitting, winAttempted, winPostsTotal,
       draftLeakedOnComplete, draftLeakedOnPageHide, autoRetriedWrite,
       unconfirmedRemoval, concurrentCardWrite, windowSecondSubmit
     >>

\* ===========================================================================
\* Surface 2: Standalone Credential Window (src/settings/codex/credential-ui.mjs)
\* ===========================================================================

\* Initial POST /credential-info finishes (L57-78)
WinLoadFinish(ok) ==
  /\ formKind = "window"
  /\ pc = "win_loading"
  /\ ok \in {TRUE, FALSE}
  /\ winReady' = ok
  /\ pc' = IF ok THEN "win_ready" ELSE "win_load_failed"
  /\ UNCHANGED <<
       formKind, op, draftInMap, inputHasSecret,
       cardPending, cardConfirmRemoval, cardAttempted, cardFallbackOffered,
       cardPageHidden, cardWritesCount, commitsThisOp,
       winSubmitting, winAttempted, winPostsTotal,
       draftLeakedOnComplete, draftLeakedOnPageHide, autoRetriedWrite,
       unconfirmedRemoval, concurrentCardWrite, windowSecondSubmit
     >>

\* User types secret into window input while ready and not submitting
WinTypeSecret ==
  /\ formKind = "window"
  /\ pc = "win_ready"
  /\ winReady
  /\ ~winSubmitting
  /\ ~inputHasSecret
  /\ inputHasSecret' = TRUE
  /\ UNCHANGED <<
       formKind, pc, op, draftInMap,
       cardPending, cardConfirmRemoval, cardAttempted, cardFallbackOffered,
       cardPageHidden, cardWritesCount, commitsThisOp,
       winReady, winSubmitting, winAttempted, winPostsTotal,
       draftLeakedOnComplete, draftLeakedOnPageHide, autoRetriedWrite,
       unconfirmedRemoval, concurrentCardWrite, windowSecondSubmit
     >>

\* Empty set submit returns early without POSTing /credential (L37-41, L48-51)
WinSubmitEmptySet ==
  /\ formKind = "window"
  /\ pc = "win_ready"
  /\ winReady
  /\ ~winSubmitting
  /\ ~inputHasSecret
  /\ UNCHANGED vars

\* Non-empty set submit -> submitting=true, POST /credential (L29-42)
WinSubmitSet ==
  /\ formKind = "window"
  /\ pc = "win_ready"
  /\ winReady
  /\ ~winSubmitting
  /\ inputHasSecret
  /\ winSubmitting' = TRUE
  /\ winAttempted' = TRUE
  /\ op' = "set"
  /\ commitsThisOp' = 1
  /\ winPostsTotal' = winPostsTotal + 1
  /\ autoRetriedWrite' = (autoRetriedWrite \/ commitsThisOp >= 1)
  /\ windowSecondSubmit' = (windowSecondSubmit \/ winPostsTotal >= 1)
  /\ pc' = "win_submitting"
  /\ UNCHANGED <<
       formKind, draftInMap, inputHasSecret,
       cardPending, cardConfirmRemoval, cardAttempted, cardFallbackOffered,
       cardPageHidden, cardWritesCount,
       winReady,
       draftLeakedOnComplete, draftLeakedOnPageHide,
       unconfirmedRemoval, concurrentCardWrite
     >>

\* #remove button click: confirm() gate required before send("remove") (L54-56)
WinClickRemove(confirmed) ==
  /\ formKind = "window"
  /\ pc = "win_ready"
  /\ winReady
  /\ ~winSubmitting
  /\ confirmed \in {TRUE, FALSE}
  /\ IF ~confirmed THEN
       UNCHANGED vars
     ELSE
       /\ winSubmitting' = TRUE
       /\ winAttempted' = TRUE
       /\ op' = "remove"
       /\ commitsThisOp' = 1
       /\ winPostsTotal' = winPostsTotal + 1
       /\ autoRetriedWrite' = (autoRetriedWrite \/ commitsThisOp >= 1)
       /\ windowSecondSubmit' = (windowSecondSubmit \/ winPostsTotal >= 1)
       /\ pc' = "win_submitting"
       /\ UNCHANGED <<
            formKind, draftInMap, inputHasSecret,
            cardPending, cardConfirmRemoval, cardAttempted, cardFallbackOffered,
            cardPageHidden, cardWritesCount,
            winReady,
            draftLeakedOnComplete, draftLeakedOnPageHide,
            unconfirmedRemoval, concurrentCardWrite
          >>

\* Second or concurrent submit attempt while !ready || submitting -> blocked at L30
WinBlockedSubmitAttempt ==
  /\ formKind = "window"
  /\ (~winReady \/ winSubmitting)
  /\ UNCHANGED vars

\* POST /credential finishes (200, HTTP error, or network error):
\*   ready = false on BOTH success (L44) and catch (L47);
\*   finally clears inputs and sets submitting = false (L48-51). Never retries.
WinPostOutcome(outcome) ==
  /\ formKind = "window"
  /\ pc = "win_submitting"
  /\ outcome \in WinPostOutcomes
  /\ LET nextInput == FALSE IN
     /\ winReady' = FALSE
     /\ winSubmitting' = FALSE
     /\ inputHasSecret' = nextInput
     /\ op' = "none"
     /\ commitsThisOp' = 0
     /\ pc' = IF outcome = "ok_200" THEN "win_locked_ok" ELSE "win_locked_err"
     /\ draftLeakedOnComplete' = (draftLeakedOnComplete \/ nextInput)
  /\ UNCHANGED <<
       formKind, draftInMap,
       cardPending, cardConfirmRemoval, cardAttempted, cardFallbackOffered,
       cardPageHidden, cardWritesCount,
       winAttempted, winPostsTotal,
       draftLeakedOnPageHide, autoRetriedWrite,
       unconfirmedRemoval, concurrentCardWrite, windowSecondSubmit
     >>

Done ==
  /\ \/ (formKind = "card" /\ pc = "card_idle" /\ (cardPageHidden \/ cardWritesCount = MaxWrites))
     \/ (formKind = "window" /\ pc \in {"win_locked_ok", "win_locked_err", "win_load_failed"})
  /\ UNCHANGED vars

Next ==
  \/ CardTypeSecret
  \/ CardPageHide
  \/ CardArmRemoveConfirm
  \/ CardCancelRemove
  \/ \E o \in {"set", "remove"} : CardStartWrite(o)
  \/ CardBlockedWhilePending
  \/ CardPrepareOk
  \/ CardPrepareOrSealFail
  \/ CardSealAndCommit
  \/ \E out \in CardCommitOutcomes : CardCommitOutcome(out)
  \/ \E ok \in {TRUE, FALSE} : CardRefreshFinish(ok)
  \/ \E ok \in {TRUE, FALSE} : WinLoadFinish(ok)
  \/ WinTypeSecret
  \/ WinSubmitEmptySet
  \/ WinSubmitSet
  \/ \E conf \in {TRUE, FALSE} : WinClickRemove(conf)
  \/ WinBlockedSubmitAttempt
  \/ \E out \in WinPostOutcomes : WinPostOutcome(out)
  \/ Done

Spec == Init /\ [][Next]_vars

\* ---------------------------------------------------------------------------
\* Safety Invariants
\* ---------------------------------------------------------------------------

TypeOK ==
  /\ formKind \in FormKinds
  /\ pc \in Pcs
  /\ op \in Ops
  /\ draftInMap \in BOOLEAN
  /\ inputHasSecret \in BOOLEAN
  /\ cardPending \in BOOLEAN
  /\ cardConfirmRemoval \in BOOLEAN
  /\ cardAttempted \in BOOLEAN
  /\ cardFallbackOffered \in BOOLEAN
  /\ cardPageHidden \in BOOLEAN
  /\ cardWritesCount \in 0..MaxWrites
  /\ commitsThisOp \in 0..2
  /\ winReady \in BOOLEAN
  /\ winSubmitting \in BOOLEAN
  /\ winAttempted \in BOOLEAN
  /\ winPostsTotal \in 0..2
  /\ draftLeakedOnComplete \in BOOLEAN
  /\ draftLeakedOnPageHide \in BOOLEAN
  /\ autoRetriedWrite \in BOOLEAN
  /\ unconfirmedRemoval \in BOOLEAN
  /\ concurrentCardWrite \in BOOLEAN
  /\ windowSecondSubmit \in BOOLEAN

\* Property 1 (B06): Secret input & draft Map are cleared on submit completion (success, error, or unknown failure).
SecretDraftClearedOnCompletion ==
  /\ ((formKind = "card" /\ pc \in {"card_committing", "card_refreshing"}) => (~draftInMap /\ ~inputHasSecret))
  /\ ((formKind = "window" /\ pc \in {"win_locked_ok", "win_locked_err"}) => ~inputHasSecret)
  /\ ~draftLeakedOnComplete

\* Property 2 (B06): pagehide clears secret drafts in credential-cards.mjs.
SecretDraftClearedOnPageHide ==
  (cardPageHidden => ~draftInMap) /\ ~draftLeakedOnPageHide

\* Property 3 (B06): Network or server errors never auto-retry a credential write.
NeverAutoRetriesWrite ==
  ~autoRetriedWrite /\ commitsThisOp <= 1

\* Property 4 (B06): Credential removal always requires explicit user confirmation first.
RemovalRequiresConfirmation ==
  ~unconfirmedRemoval

\* Property 5 (B06): Standalone window enforces single-submission lockout after any outcome.
WindowSingleSubmissionLockout ==
  formKind = "window" =>
    /\ winPostsTotal <= 1
    /\ ~windowSecondSubmit
    /\ (winAttempted /\ pc # "win_submitting" => (~winReady /\ ~winSubmitting))

\* Property 6 (B06): Inline card pending guard prevents overlapping writes on the same field.
NoConcurrentCardWrite ==
  ~concurrentCardWrite

=============================================================================
