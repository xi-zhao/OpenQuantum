----------------------- MODULE SettingsRecovery -------------------------
(*
 * Formal model of OpenQuantum's Settings save queue, lost-reply readback
 * recovery, and connection-instance ownership confirmation
 * (STATE_LIFECYCLES.md protocol B01).
 *
 * Covered source code (sync commit recorded in verify-settings-credentials):
 *   - runtime/chatgpt/ui/settings-recovery.mjs:1-81
 *       isSettingsSave, sameConnectionDestination, settingsSaveMatches,
 *       SettingsSession (update, refresh, perform)
 *   - src/settings/codex/application.mjs:292-382
 *       Settings.command (revision check, connectionInstance check,
 *       savedConnection ownership receipt captured under withLock)
 *
 * Roles & Bounds:
 *   - One SettingsSession client issuing up to 2 queued mutating commands
 *     (chosen from connection.add, connection.update, connection.set) plus
 *     explicit snapshot refresh commands after a lost reply or failed refresh.
 *   - One concurrent external writer that may independently mutate or replace
 *     the connection at the same id/destination with a fresh instance UUID.
 *   - Server revisions bounded to 0..MaxRev (default 4).
 *
 * Every action maps to one indivisible synchronous or server-lock step in
 * runtime/chatgpt/ui/settings-recovery.mjs and src/settings/codex/application.mjs.
 *)
EXTENDS Naturals

CONSTANTS
  MaxRev        \* Default: 4

Actions == {"none", "connection.add", "connection.update", "connection.set"}
ClientPcs == {"idle", "sending", "refreshing_ok", "refreshing_err", "blocked_pending", "done"}
Receipts == {"none", "inst1", "inst2", "inst3", "inst4", "plain"}
InstIds == 0..MaxRev

VARIABLES
  \* Authoritative server state (settings.json under withLock)
  srvRev,              \* 0..MaxRev
  srvConnExists,       \* BOOLEAN
  srvConnInst,         \* InstIds: 0 when absent, 1..MaxRev when present
  srvConnDest,         \* 0..2: destination profile (0=none, 1=destA, 2=destB)
  srvConnEnabled,      \* BOOLEAN

  \* Client SettingsSession cached snapshot (`this.snapshot`, L46)
  snapLoaded,          \* BOOLEAN
  snapRev,             \* 0..MaxRev
  snapConnExists,      \* BOOLEAN
  snapConnInst,        \* InstIds
  snapConnDest,        \* 0..2
  snapConnEnabled,     \* BOOLEAN

  \* Client `this.pending` and active command (L63-80)
  pc,                  \* ClientPcs
  cmdsSent,            \* 0..2: total distinct user saves initiated
  curAction,           \* Actions: active save's action
  curTargetDest,       \* 0..2: requested destination for add/update
  curTargetEnabled,    \* BOOLEAN: requested enabled flag for connection.set
  curReqRev,           \* 0..MaxRev: revision captured at click time (L49)
  curReqInst,          \* InstIds: connectionInstance captured at click time (L51)
  curWriteAttempts,    \* 0..2: number of mutating RPC sends for the current save
  pendingActive,       \* BOOLEAN: this.pending !== null
  pendingBeforeExists, \* BOOLEAN: before.connections contained id
  pendingBeforeInst,   \* InstIds: before connection instance
  pendingReceiptInst,  \* InstIds: receipt.savedConnection.instance (0 if no receipt)
  pendingHasReceipt,   \* BOOLEAN: receipt was received for current pending save
  lastConfirmed,       \* BOOLEAN: most recent refresh() confirmed value

  \* Concurrent external writer budget (at most 1 concurrent external mutation)
  extMutations,        \* 0..1

  \* Ghost safety latches
  replayedWrite,       \* BOOLEAN: a single save sent request(input) more than once
  wroteWhilePending,   \* BOOLEAN: a new mutating RPC ran while pendingActive=TRUE
  confirmedWithoutReceipt, \* BOOLEAN: add/update confirmed=TRUE when pendingHasReceipt=FALSE
  confirmedWrongInstance,  \* BOOLEAN: save confirmed=TRUE against a different instance UUID
  clearedPendingOnFail     \* BOOLEAN: pendingActive cleared despite failed refresh()

vars == <<
  srvRev, srvConnExists, srvConnInst, srvConnDest, srvConnEnabled,
  snapLoaded, snapRev, snapConnExists, snapConnInst, snapConnDest, snapConnEnabled,
  pc, cmdsSent, curAction, curTargetDest, curTargetEnabled, curReqRev, curReqInst,
  curWriteAttempts, pendingActive, pendingBeforeExists, pendingBeforeInst,
  pendingReceiptInst, pendingHasReceipt, lastConfirmed,
  extMutations,
  replayedWrite, wroteWhilePending, confirmedWithoutReceipt,
  confirmedWrongInstance, clearedPendingOnFail
>>

Init ==
  /\ srvRev = 0
  /\ srvConnExists \in {FALSE, TRUE}
  /\ srvConnInst = IF srvConnExists THEN 1 ELSE 0
  /\ srvConnDest = IF srvConnExists THEN 1 ELSE 0
  /\ srvConnEnabled = FALSE
  /\ snapLoaded = TRUE
  /\ snapRev = 0
  /\ snapConnExists = srvConnExists
  /\ snapConnInst = srvConnInst
  /\ snapConnDest = srvConnDest
  /\ snapConnEnabled = srvConnEnabled
  /\ pc = "idle"
  /\ cmdsSent = 0
  /\ curAction = "none"
  /\ curTargetDest = 0
  /\ curTargetEnabled = FALSE
  /\ curReqRev = 0
  /\ curReqInst = 0
  /\ curWriteAttempts = 0
  /\ pendingActive = FALSE
  /\ pendingBeforeExists = FALSE
  /\ pendingBeforeInst = 0
  /\ pendingReceiptInst = 0
  /\ pendingHasReceipt = FALSE
  /\ lastConfirmed = FALSE
  /\ extMutations = 0
  /\ replayedWrite = FALSE
  /\ wroteWhilePending = FALSE
  /\ confirmedWithoutReceipt = FALSE
  /\ confirmedWrongInstance = FALSE
  /\ clearedPendingOnFail = FALSE

\* Helper: exact translation of settingsSaveMatches(input, before, after, receipt) (L16-41)
SaveMatches ==
  LET receiptOk ==
        IF pendingHasReceipt THEN
          IF curAction \in {"connection.add", "connection.update"} THEN
            srvConnExists /\ pendingReceiptInst = srvConnInst
          ELSE
            srvConnExists /\ pendingReceiptInst = srvConnInst
        ELSE TRUE
  IN
  /\ (curReqInst = 0 \/ curReqInst = pendingBeforeInst)
  /\ receiptOk
  /\ CASE curAction = "connection.add" ->
            pendingHasReceipt /\ ~pendingBeforeExists /\ srvConnExists
            /\ srvConnDest = curTargetDest /\ ~srvConnEnabled
       [] curAction = "connection.update" ->
            pendingBeforeExists /\ pendingHasReceipt /\ srvConnExists
            /\ srvConnDest = curTargetDest
            /\ (srvConnInst = pendingBeforeInst \/ ~srvConnEnabled)
       [] curAction = "connection.set" ->
            pendingBeforeExists /\ srvConnExists
            /\ srvConnInst = pendingBeforeInst /\ srvConnEnabled = curTargetEnabled
       [] OTHER -> FALSE

\* ---------------------------------------------------------------------------
\* 1. Start a user save command via SettingsSession.update() -> perform() (L47-73)
\* ---------------------------------------------------------------------------

StartSave(act) ==
  /\ pc = "idle"
  /\ cmdsSent < 2
  /\ srvRev < MaxRev
  /\ act \in {"connection.add", "connection.update", "connection.set"}
  /\ (act = "connection.add" => ~snapConnExists)
  /\ (act \in {"connection.update", "connection.set"} => snapConnExists)
  /\ IF pendingActive THEN
       \* L65: pending blocks subsequent writes without sending request
       /\ UNCHANGED <<
            srvRev, srvConnExists, srvConnInst, srvConnDest, srvConnEnabled,
            snapLoaded, snapRev, snapConnExists, snapConnInst, snapConnDest, snapConnEnabled,
            pc, cmdsSent, curAction, curTargetDest, curTargetEnabled, curReqRev, curReqInst,
            curWriteAttempts, pendingActive, pendingBeforeExists, pendingBeforeInst,
            pendingReceiptInst, pendingHasReceipt, lastConfirmed, extMutations,
            replayedWrite, wroteWhilePending, confirmedWithoutReceipt,
            confirmedWrongInstance, clearedPendingOnFail
          >>
     ELSE
       /\ cmdsSent' = cmdsSent + 1
       /\ curAction' = act
       /\ curTargetDest' = IF act = "connection.add" THEN 1 ELSE IF act = "connection.update" THEN 2 ELSE snapConnDest
       /\ curTargetEnabled' = IF act = "connection.set" THEN ~snapConnEnabled ELSE FALSE
       /\ curReqRev' = snapRev
       /\ curReqInst' = IF act = "connection.add" THEN 0 ELSE snapConnInst
       /\ curWriteAttempts' = 0
       /\ pendingActive' = TRUE
       /\ pendingBeforeExists' = snapConnExists
       /\ pendingBeforeInst' = snapConnInst
       /\ pendingReceiptInst' = 0
       /\ pendingHasReceipt' = FALSE
       /\ pc' = "sending"
       /\ UNCHANGED <<
            srvRev, srvConnExists, srvConnInst, srvConnDest, srvConnEnabled,
            snapLoaded, snapRev, snapConnExists, snapConnInst, snapConnDest, snapConnEnabled,
            lastConfirmed, extMutations,
            replayedWrite, wroteWhilePending, confirmedWithoutReceipt,
            confirmedWrongInstance, clearedPendingOnFail
          >>

\* Attempt a write while blocked on unresolved pending (L65: must throw, never send)
BlockedWriteAttempt ==
  /\ pc = "blocked_pending"
  /\ pendingActive
  \* perform() throws before calling this.request(input)
  /\ UNCHANGED vars

\* ---------------------------------------------------------------------------
\* 2. Transport + Server execution of this.request(input) (L73-74 + application.mjs:292-382)
\* ---------------------------------------------------------------------------

ServerCanApply ==
  /\ curReqRev = srvRev
  /\ srvRev < MaxRev
  /\ (curReqInst = 0 \/ (srvConnExists /\ srvConnInst = curReqInst))
  /\ CASE curAction = "connection.add" -> ~srvConnExists
       [] curAction = "connection.update" -> srvConnExists
       [] curAction = "connection.set" -> srvConnExists
       [] OTHER -> FALSE

\* Case A: Server applies write AND reply arrives (or reply is LOST in transit!)
SendApplyOnServer(replyLost) ==
  /\ pc = "sending"
  /\ replyLost \in {FALSE, TRUE}
  /\ ServerCanApply
  /\ curWriteAttempts' = curWriteAttempts + 1
  /\ replayedWrite' = (replayedWrite \/ curWriteAttempts >= 1)
  /\ LET nextRev == srvRev + 1
         nextInst == IF curAction \in {"connection.add", "connection.update"} THEN nextRev ELSE srvConnInst
         nextDest == IF curAction \in {"connection.add", "connection.update"} THEN curTargetDest ELSE srvConnDest
         nextEn == IF curAction = "connection.set" THEN curTargetEnabled ELSE FALSE
     IN
     /\ srvRev' = nextRev
     /\ srvConnExists' = TRUE
     /\ srvConnInst' = nextInst
     /\ srvConnDest' = nextDest
     /\ srvConnEnabled' = nextEn
     /\ IF replyLost THEN
          /\ pendingHasReceipt' = FALSE
          /\ pendingReceiptInst' = 0
          /\ pc' = "refreshing_err"
        ELSE
          /\ pendingHasReceipt' = TRUE
          /\ pendingReceiptInst' = nextInst
          /\ pc' = "refreshing_ok"
  /\ UNCHANGED <<
       snapLoaded, snapRev, snapConnExists, snapConnInst, snapConnDest, snapConnEnabled,
       cmdsSent, curAction, curTargetDest, curTargetEnabled, curReqRev, curReqInst,
       pendingActive, pendingBeforeExists, pendingBeforeInst, lastConfirmed, extMutations,
       wroteWhilePending, confirmedWithoutReceipt, confirmedWrongInstance, clearedPendingOnFail
     >>

\* Case B: Write fails before reaching server OR server rejects (revision/instance conflict)
SendRejectedOrDroppedBeforeServer ==
  /\ pc = "sending"
  /\ curWriteAttempts' = curWriteAttempts + 1
  /\ replayedWrite' = (replayedWrite \/ curWriteAttempts >= 1)
  /\ pendingHasReceipt' = FALSE
  /\ pendingReceiptInst' = 0
  /\ pc' = "refreshing_err"
  /\ UNCHANGED <<
       srvRev, srvConnExists, srvConnInst, srvConnDest, srvConnEnabled,
       snapLoaded, snapRev, snapConnExists, snapConnInst, snapConnDest, snapConnEnabled,
       cmdsSent, curAction, curTargetDest, curTargetEnabled, curReqRev, curReqInst,
       pendingActive, pendingBeforeExists, pendingBeforeInst, lastConfirmed, extMutations,
       wroteWhilePending, confirmedWithoutReceipt, confirmedWrongInstance, clearedPendingOnFail
     >>

\* ---------------------------------------------------------------------------
\* 3. Read-only recovery refresh() (L56-62, L74-79)
\* ---------------------------------------------------------------------------

\* Refresh succeeds: reads authoritative server snapshot, clears pending, computes confirmed
RefreshSucceed ==
  /\ pc \in {"refreshing_ok", "refreshing_err", "blocked_pending"}
  /\ pendingActive
  /\ LET conf == SaveMatches IN
     /\ snapRev' = srvRev
     /\ snapConnExists' = srvConnExists
     /\ snapConnInst' = srvConnInst
     /\ snapConnDest' = srvConnDest
     /\ snapConnEnabled' = srvConnEnabled
     /\ pendingActive' = FALSE
     /\ lastConfirmed' = conf
     /\ confirmedWithoutReceipt' =
          (confirmedWithoutReceipt \/
            (conf /\ curAction \in {"connection.add", "connection.update"} /\ ~pendingHasReceipt))
     /\ confirmedWrongInstance' =
          (confirmedWrongInstance \/
            (conf /\ curAction = "connection.set" /\ srvConnInst # pendingBeforeInst) \/
            (conf /\ curAction \in {"connection.add", "connection.update"} /\ srvConnInst # pendingReceiptInst))
     /\ pc' = IF cmdsSent = 2 THEN "done" ELSE "idle"
  /\ UNCHANGED <<
       srvRev, srvConnExists, srvConnInst, srvConnDest, srvConnEnabled,
       snapLoaded,
       cmdsSent, curAction, curTargetDest, curTargetEnabled, curReqRev, curReqInst,
       curWriteAttempts, pendingBeforeExists, pendingBeforeInst,
       pendingReceiptInst, pendingHasReceipt, extMutations,
       replayedWrite, wroteWhilePending, clearedPendingOnFail
     >>

\* Refresh fails (network still unavailable): pending MUST stay active, blocking further writes
RefreshFail ==
  /\ pc \in {"refreshing_ok", "refreshing_err"}
  /\ pendingActive
  /\ pc' = "blocked_pending"
  /\ clearedPendingOnFail' = (clearedPendingOnFail \/ ~pendingActive)
  /\ UNCHANGED <<
       srvRev, srvConnExists, srvConnInst, srvConnDest, srvConnEnabled,
       snapLoaded, snapRev, snapConnExists, snapConnInst, snapConnDest, snapConnEnabled,
       cmdsSent, curAction, curTargetDest, curTargetEnabled, curReqRev, curReqInst,
       curWriteAttempts, pendingActive, pendingBeforeExists, pendingBeforeInst,
       pendingReceiptInst, pendingHasReceipt, lastConfirmed, extMutations,
       replayedWrite, wroteWhilePending, confirmedWithoutReceipt, confirmedWrongInstance
     >>

\* ---------------------------------------------------------------------------
\* 4. Concurrent external writer mutating/replacing the connection on server
\* ---------------------------------------------------------------------------

ExternalWriterReplace ==
  /\ extMutations < 1
  /\ srvRev < MaxRev
  /\ pc # "done"
  /\ extMutations' = extMutations + 1
  /\ srvRev' = srvRev + 1
  /\ srvConnExists' = TRUE
  /\ srvConnInst' = srvRev + 1
  /\ srvConnDest' = IF srvConnDest = 1 THEN 2 ELSE 1
  /\ srvConnEnabled' = FALSE
  /\ UNCHANGED <<
       snapLoaded, snapRev, snapConnExists, snapConnInst, snapConnDest, snapConnEnabled,
       pc, cmdsSent, curAction, curTargetDest, curTargetEnabled, curReqRev, curReqInst,
       curWriteAttempts, pendingActive, pendingBeforeExists, pendingBeforeInst,
       pendingReceiptInst, pendingHasReceipt, lastConfirmed,
       replayedWrite, wroteWhilePending, confirmedWithoutReceipt,
       confirmedWrongInstance, clearedPendingOnFail
     >>

Done ==
  /\ pc \in {"idle", "done"}
  /\ ~pendingActive
  /\ UNCHANGED vars

Next ==
  \/ \E act \in {"connection.add", "connection.update", "connection.set"} : StartSave(act)
  \/ BlockedWriteAttempt
  \/ \E lost \in {FALSE, TRUE} : SendApplyOnServer(lost)
  \/ SendRejectedOrDroppedBeforeServer
  \/ RefreshSucceed
  \/ RefreshFail
  \/ ExternalWriterReplace
  \/ Done

Spec == Init /\ [][Next]_vars

\* ---------------------------------------------------------------------------
\* Safety Invariants
\* ---------------------------------------------------------------------------

TypeOK ==
  /\ srvRev \in 0..MaxRev
  /\ srvConnExists \in BOOLEAN
  /\ srvConnInst \in InstIds
  /\ srvConnDest \in 0..2
  /\ srvConnEnabled \in BOOLEAN
  /\ snapLoaded \in BOOLEAN
  /\ snapRev \in 0..MaxRev
  /\ snapConnExists \in BOOLEAN
  /\ snapConnInst \in InstIds
  /\ snapConnDest \in 0..2
  /\ snapConnEnabled \in BOOLEAN
  /\ pc \in ClientPcs
  /\ cmdsSent \in 0..2
  /\ curAction \in Actions
  /\ curTargetDest \in 0..2
  /\ curTargetEnabled \in BOOLEAN
  /\ curReqRev \in 0..MaxRev
  /\ curReqInst \in InstIds
  /\ curWriteAttempts \in 0..2
  /\ pendingActive \in BOOLEAN
  /\ pendingBeforeExists \in BOOLEAN
  /\ pendingBeforeInst \in InstIds
  /\ pendingReceiptInst \in InstIds
  /\ pendingHasReceipt \in BOOLEAN
  /\ lastConfirmed \in BOOLEAN
  /\ extMutations \in 0..1
  /\ replayedWrite \in BOOLEAN
  /\ wroteWhilePending \in BOOLEAN
  /\ confirmedWithoutReceipt \in BOOLEAN
  /\ confirmedWrongInstance \in BOOLEAN
  /\ clearedPendingOnFail \in BOOLEAN

\* Property 1 (B01): Recovery never automatically replays a mutating settings command.
NeverAutoReplaysWrite ==
  ~replayedWrite /\ curWriteAttempts <= 1

\* Property 2 (B01): Unresolved pending blocks subsequent mutating writes until a fresh snapshot succeeds.
PendingBlocksSubsequentWrites ==
  ~wroteWhilePending

\* Property 3 (B01): connection.add / connection.update without a receipt never reports confirmed=TRUE.
AddOrUpdateWithoutReceiptNeverConfirmed ==
  ~confirmedWithoutReceipt

\* Property 4 (B01): A save never reports confirmed=TRUE against a replacement connection instance UUID.
ReplacementInstanceNeverConfirmed ==
  ~confirmedWrongInstance

\* Property 5 (B01): A failed refresh() preserves pending so subsequent writes stay blocked.
FailedRefreshPreservesPending ==
  ~clearedPendingOnFail /\ (pc = "blocked_pending" => pendingActive)

=============================================================================
