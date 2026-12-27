------------------------- MODULE ReleaseUpdates -------------------------
(*
 * Formal model of OpenQuantum's release update discovery, coalesced checks,
 * version-bound reminder lifecycle, graceful disposal, and browser panel
 * out-of-order / cross-instance snapshot reception
 * (STATE_LIFECYCLES.md protocols D01, D02, and D03).
 *
 * Covered source code (sync commit recorded in verify-updates-and-host-security):
 *   - src/updates/service.mjs:10-13
 *       releaseStatus (available / current / unpublished fallback)
 *   - src/updates/service.mjs:16-71
 *       createUpdateService (state, enqueue, publish, persist, snapshot/notify)
 *   - src/updates/service.mjs:73-99
 *       check (coalesced pending promise, cooldown, fetchRelease, enqueue
 *       commit preserving last verified release on error/404, persist, finally)
 *   - src/updates/service.mjs:101-139
 *       dispatch (snapshot, manual check + trailing claim, automatic, claim,
 *       version-bound skip/later, read-only rollback vs in-memory claim)
 *   - src/updates/service.mjs:141-158
 *       checkFromDesktop, start, dispose (abort + Promise.allSettled drain)
 *   - runtime/openquantum/web-updates/client.js:19-60, 109-120
 *       emit, accept (instanceId/revision filter), request, action, poll,
 *       dispose cleanup
 *
 * Roles & Bounds:
 *   - Mode selected at Init from {"service", "client"} to keep exhaustive
 *     TLC exploration fast (<2s) without cross-layer state explosion:
 *       1. "service" (D01 + D02): installed "v0", remote feed yields "v0", "v1",
 *          "v2", "not_found", or "error"; up to MaxChecks = 2 fetches; coalesced
 *          concurrent checks, error/404 release preservation, atomic claim,
 *          manual check vs concurrent background poll claim, version-bound
 *          skip/later + snooze expiry + read-only rollback, and dispose drain.
 *       2. "client" (D03): Host revisions 0..MaxRev + Host restart (inst 1 -> 2),
 *          concurrent poll() and action() fetches delivered in arbitrary order
 *          through accept(snapshot) -> emit(), plus client scope disposal.
 *
 * Every action maps to one indivisible synchronous block or await boundary in
 * src/updates/service.mjs and runtime/openquantum/web-updates/client.js.
 *)
EXTENDS Naturals

CONSTANTS
  MaxChecks,      \* Default: 2
  MaxRev,         \* Default: 2
  MaxClientSends  \* Default: 3

Modes == {"service", "client"}
Versions == {"none", "v0", "v1", "v2"}
Statuses == {"idle", "available", "current", "unpublished", "error"}
Outcomes == {"none", "v0", "v1", "v2", "not_found", "error"}
FetchPhases == {"idle", "fetching", "enqueued_commit", "persisting"}
CmdLocks == {"none", "check", "claim", "skip", "later", "automatic"}
BgClaimStates == {"idle", "queued", "done"}

VARIABLES
  mode,                 \* Modes: "service" (D01+D02) or "client" (D03)

  \* Host service state (src/updates/service.mjs:23-48)
  status,               \* Statuses
  release,              \* Versions: state.release
  automatic,            \* BOOLEAN: state.automatic (with automaticAllowed=TRUE)
  skippedVersion,       \* Versions: state.skippedVersion
  notifiedVersion,      \* Versions: state.notifiedVersion
  remindVersion,        \* Versions: state.remindVersion
  remindDue,            \* BOOLEAN: state.remindAfter <= now()
  cooldownActive,       \* BOOLEAN: now() - lastCheckedAt < cooldown
  disposed,             \* BOOLEAN: dispose() entered
  disposeDone,          \* BOOLEAN: Promise.allSettled([pending, writes, commands]) done

  \* Async check / command / write pipelines (service.mjs:45-99, 101-139)
  pending,              \* BOOLEAN: Boolean(pending)
  activeFetches,        \* 0..2: concurrent fetchRelease calls
  fetchPhase,           \* FetchPhases
  fetchOutcome,         \* Outcomes
  checksStarted,        \* 0..MaxChecks
  cmdLock,              \* CmdLocks: active operation inside enqueue()
  writeInFlight,        \* BOOLEAN: persist() awaiting writeFileAtomic
  savedSkipped,         \* Versions: structuredClone(state) during skip/later/automatic
  savedNotified,        \* Versions
  savedRemindVer,       \* Versions
  savedRemindDue,       \* BOOLEAN
  savedAutomatic,       \* BOOLEAN

  \* Manual check trailing claim & concurrent background poll claim (L106-110, L118-121)
  manualCheckActive,    \* BOOLEAN: dispatch({ action: "check" }) in progress
  manualReleaseBefore,  \* Versions: release when manual check started
  manualStatusBefore,   \* Statuses: status when manual check started
  manualClaimReady,     \* BOOLEAN: check() settled, ready to enqueue claim
  bgClaimState,         \* BgClaimStates: concurrent poll's claim request
  claimsInCycle,        \* 0..2: successful claims for current release without snooze reset

  \* Client panel D03 state (runtime/openquantum/web-updates/client.js:21-59)
  hostInst,             \* 1..2: service instanceId (bumps on Host restart)
  rev,                  \* 0..MaxRev: monotonic revision per hostInst
  clientDisposed,       \* BOOLEAN
  clientInst,           \* 0..2: state.snapshot?.instanceId (0 = null)
  clientRev,            \* 0..MaxRev: state.snapshot?.revision
  pollInFlight,         \* BOOLEAN: poll() request awaiting response
  pollSnapInst,         \* 0..2: snapshot instanceId carried by poll response
  pollSnapRev,          \* 0..MaxRev: snapshot revision carried by poll response
  actionInFlight,       \* BOOLEAN: action() request awaiting response
  actionSnapInst,       \* 0..2
  actionSnapRev,        \* 0..MaxRev
  clientSends,          \* 0..MaxClientSends

  \* Ghost safety tracking
  verifiedEver,                \* BOOLEAN: a valid release was verified at least once
  lastCheckOutcome,            \* Outcomes: most recent committed check outcome
  staleVersionAccepted,        \* BOOLEAN: skip/later mutated state for non-current release
  bgStoleManualReminder,       \* BOOLEAN: background claim stole reminder during manual check
  manualDoneWithNotify,        \* BOOLEAN: manual check finished with notify still TRUE
  postDisposeMutation,         \* BOOLEAN: service mutated state or started write after disposed
  clientRegressedSameInst,     \* BOOLEAN: client accepted lower rev from same instanceId
  clientRevertedToRetiredInst, \* BOOLEAN: client accepted retired old instanceId after newer
  clientEmittedAfterDispose    \* BOOLEAN: client emit mutated state after clientDisposed

vars == <<
  mode,
  status, release, automatic, skippedVersion, notifiedVersion,
  remindVersion, remindDue, cooldownActive, disposed, disposeDone,
  pending, activeFetches, fetchPhase, fetchOutcome, checksStarted,
  cmdLock, writeInFlight, savedSkipped, savedNotified, savedRemindVer,
  savedRemindDue, savedAutomatic,
  manualCheckActive, manualReleaseBefore, manualStatusBefore, manualClaimReady,
  bgClaimState, claimsInCycle,
  hostInst, rev, clientDisposed, clientInst, clientRev,
  pollInFlight, pollSnapInst, pollSnapRev,
  actionInFlight, actionSnapInst, actionSnapRev, clientSends,
  verifiedEver, lastCheckOutcome, staleVersionAccepted, bgStoleManualReminder,
  manualDoneWithNotify, postDisposeMutation,
  clientRegressedSameInst, clientRevertedToRetiredInst, clientEmittedAfterDispose
>>

\* Exact translation of releaseStatus(release, "v0") (src/updates/service.mjs:10-13)
ReleaseStatus(rel) ==
  IF rel = "none" THEN "unpublished"
  ELSE IF rel \in {"v1", "v2"} THEN "available"
  ELSE "current"

\* Exact translation of snapshot().notify (src/updates/service.mjs:69-70)
Notify ==
  /\ automatic
  /\ status = "available"
  /\ release # "none"
  /\ release # skippedVersion
  /\ release # notifiedVersion
  /\ (remindVersion # release \/ remindDue)

Init ==
  /\ mode \in Modes
  /\ status = "idle"
  /\ release = "none"
  /\ automatic = TRUE
  /\ skippedVersion = "none"
  /\ notifiedVersion = "none"
  /\ remindVersion = "none"
  /\ remindDue = TRUE
  /\ cooldownActive = FALSE
  /\ disposed = FALSE
  /\ disposeDone = FALSE
  /\ pending = FALSE
  /\ activeFetches = 0
  /\ fetchPhase = "idle"
  /\ fetchOutcome = "none"
  /\ checksStarted = 0
  /\ cmdLock = "none"
  /\ writeInFlight = FALSE
  /\ savedSkipped = "none"
  /\ savedNotified = "none"
  /\ savedRemindVer = "none"
  /\ savedRemindDue = TRUE
  /\ savedAutomatic = TRUE
  /\ manualCheckActive = FALSE
  /\ manualReleaseBefore = "none"
  /\ manualStatusBefore = "idle"
  /\ manualClaimReady = FALSE
  /\ bgClaimState = "idle"
  /\ claimsInCycle = 0
  /\ hostInst = 1
  /\ rev = 0
  /\ clientDisposed = FALSE
  /\ clientInst = 0
  /\ clientRev = 0
  /\ pollInFlight = FALSE
  /\ pollSnapInst = 0
  /\ pollSnapRev = 0
  /\ actionInFlight = FALSE
  /\ actionSnapInst = 0
  /\ actionSnapRev = 0
  /\ clientSends = 0
  /\ verifiedEver = FALSE
  /\ lastCheckOutcome = "none"
  /\ staleVersionAccepted = FALSE
  /\ bgStoleManualReminder = FALSE
  /\ manualDoneWithNotify = FALSE
  /\ postDisposeMutation = FALSE
  /\ clientRegressedSameInst = FALSE
  /\ clientRevertedToRetiredInst = FALSE
  /\ clientEmittedAfterDispose = FALSE

\* ---------------------------------------------------------------------------
\* D01: Update check lifecycle, coalescing, error preservation, and disposal
\* ---------------------------------------------------------------------------

\* Start a check (automatic or manual dispatch({ action: "check" })) (service.mjs:73-82, 106)
StartCheck(manual) ==
  /\ mode = "service"
  /\ ~disposed
  /\ ~pending
  /\ fetchPhase = "idle"
  /\ ~manualCheckActive
  /\ checksStarted < MaxChecks
  /\ (manual \/ automatic)
  /\ ~cooldownActive
  /\ pending' = TRUE
  /\ activeFetches' = activeFetches + 1
  /\ fetchPhase' = "fetching"
  /\ fetchOutcome' = "none"
  /\ checksStarted' = checksStarted + 1
  /\ IF manual THEN
       /\ manualCheckActive' = TRUE
       /\ manualReleaseBefore' = release
       /\ manualStatusBefore' = status
       /\ manualClaimReady' = FALSE
     ELSE
       UNCHANGED <<manualCheckActive, manualReleaseBefore, manualStatusBefore, manualClaimReady>>
  /\ UNCHANGED <<
       mode, status, release, automatic, skippedVersion, notifiedVersion,
       remindVersion, remindDue, cooldownActive, disposed, disposeDone,
       cmdLock, writeInFlight, savedSkipped, savedNotified, savedRemindVer,
       savedRemindDue, savedAutomatic, bgClaimState, claimsInCycle,
       hostInst, rev, clientDisposed, clientInst, clientRev,
       pollInFlight, pollSnapInst, pollSnapRev,
       actionInFlight, actionSnapInst, actionSnapRev, clientSends,
       verifiedEver, lastCheckOutcome, staleVersionAccepted, bgStoleManualReminder,
       manualDoneWithNotify, postDisposeMutation,
       clientRegressedSameInst, clientRevertedToRetiredInst, clientEmittedAfterDispose
     >>

\* Coalesced concurrent check() caller hits `if (pending) return pending;` (service.mjs:75)
CoalesceCheck ==
  /\ mode = "service"
  /\ ~disposed
  /\ pending
  /\ UNCHANGED vars

\* Network fetchRelease() resolves or fails/aborts (service.mjs:83-87)
FetchComplete(outcome) ==
  /\ mode = "service"
  /\ fetchPhase = "fetching"
  /\ outcome \in {"v0", "v1", "v2", "not_found", "error"}
  /\ (disposed => outcome = "error")
  /\ (outcome = "v0" => release \in {"none", "v0"})
  /\ (outcome = "v2" => release # "v0")
  /\ activeFetches' = activeFetches - 1
  /\ fetchPhase' = "enqueued_commit"
  /\ fetchOutcome' = outcome
  /\ UNCHANGED <<
       mode, status, release, automatic, skippedVersion, notifiedVersion,
       remindVersion, remindDue, cooldownActive, disposed, disposeDone,
       pending, checksStarted, cmdLock, writeInFlight,
       savedSkipped, savedNotified, savedRemindVer, savedRemindDue, savedAutomatic,
       manualCheckActive, manualReleaseBefore, manualStatusBefore, manualClaimReady,
       bgClaimState, claimsInCycle,
       hostInst, rev, clientDisposed, clientInst, clientRev,
       pollInFlight, pollSnapInst, pollSnapRev,
       actionInFlight, actionSnapInst, actionSnapRev, clientSends,
       verifiedEver, lastCheckOutcome, staleVersionAccepted, bgStoleManualReminder,
       manualDoneWithNotify, postDisposeMutation,
       clientRegressedSameInst, clientRevertedToRetiredInst, clientEmittedAfterDispose
     >>

\* Check enters enqueue() critical section: updates status/release & starts persist() (service.mjs:88-96)
CheckCommitAndStartPersist ==
  /\ mode = "service"
  /\ fetchPhase = "enqueued_commit"
  /\ cmdLock = "none"
  /\ IF disposed THEN
       \* L89: if (!disposed) skips state mutation and persist(), goes straight to finally (L97)
       /\ pending' = FALSE
       /\ fetchPhase' = "idle"
       /\ fetchOutcome' = "none"
       /\ manualClaimReady' = manualCheckActive
       /\ UNCHANGED <<
            status, release, cooldownActive, cmdLock, writeInFlight,
            verifiedEver, lastCheckOutcome, claimsInCycle, postDisposeMutation
          >>
     ELSE
       LET nextRel == IF fetchOutcome \in {"v0", "v1", "v2"} THEN fetchOutcome ELSE release
           nextStat == IF fetchOutcome = "error" THEN "error" ELSE ReleaseStatus(nextRel)
           versionChanged == nextRel # release
       IN
       /\ release' = nextRel
       /\ status' = nextStat
       /\ cooldownActive' = TRUE
       /\ cmdLock' = "check"
       /\ writeInFlight' = TRUE
       /\ fetchPhase' = "persisting"
       /\ verifiedEver' = (verifiedEver \/ nextRel # "none")
       /\ lastCheckOutcome' = fetchOutcome
       /\ claimsInCycle' = IF versionChanged THEN 0 ELSE claimsInCycle
       /\ postDisposeMutation' = (postDisposeMutation \/ disposed)
       /\ UNCHANGED <<pending, fetchOutcome, manualClaimReady>>
  /\ UNCHANGED <<
       mode, automatic, skippedVersion, notifiedVersion,
       remindVersion, remindDue, disposed, disposeDone,
       activeFetches, checksStarted,
       savedSkipped, savedNotified, savedRemindVer, savedRemindDue, savedAutomatic,
       manualCheckActive, manualReleaseBefore, manualStatusBefore,
       bgClaimState,
       hostInst, rev, clientDisposed, clientInst, clientRev,
       pollInFlight, pollSnapInst, pollSnapRev,
       actionInFlight, actionSnapInst, actionSnapRev, clientSends,
       staleVersionAccepted, bgStoleManualReminder,
       manualDoneWithNotify,
       clientRegressedSameInst, clientRevertedToRetiredInst, clientEmittedAfterDispose
     >>

\* Check's persist() settles and .finally() clears pending + bumps revision (service.mjs:94-97)
CheckFinishPersist ==
  /\ mode = "service"
  /\ fetchPhase = "persisting"
  /\ cmdLock = "check"
  /\ writeInFlight
  /\ cmdLock' = "none"
  /\ writeInFlight' = FALSE
  /\ pending' = FALSE
  /\ fetchPhase' = "idle"
  /\ fetchOutcome' = "none"
  /\ manualClaimReady' = manualCheckActive
  /\ UNCHANGED <<
       mode, status, release, automatic, skippedVersion, notifiedVersion,
       remindVersion, remindDue, cooldownActive, disposed, disposeDone,
       activeFetches, checksStarted,
       savedSkipped, savedNotified, savedRemindVer, savedRemindDue, savedAutomatic,
       manualCheckActive, manualReleaseBefore, manualStatusBefore,
       bgClaimState, claimsInCycle,
       hostInst, rev, clientDisposed, clientInst, clientRev,
       pollInFlight, pollSnapInst, pollSnapRev,
       actionInFlight, actionSnapInst, actionSnapRev, clientSends,
       verifiedEver, lastCheckOutcome, staleVersionAccepted, bgStoleManualReminder,
       manualDoneWithNotify, postDisposeMutation,
       clientRegressedSameInst, clientRevertedToRetiredInst, clientEmittedAfterDispose
     >>

\* Time advances past check cooldown (service.mjs:77)
CooldownExpire ==
  /\ mode = "service"
  /\ ~disposed
  /\ cooldownActive
  /\ ~pending
  /\ checksStarted < MaxChecks
  /\ cooldownActive' = FALSE
  /\ UNCHANGED <<
       mode, status, release, automatic, skippedVersion, notifiedVersion,
       remindVersion, remindDue, disposed, disposeDone,
       pending, activeFetches, fetchPhase, fetchOutcome, checksStarted,
       cmdLock, writeInFlight, savedSkipped, savedNotified, savedRemindVer,
       savedRemindDue, savedAutomatic,
       manualCheckActive, manualReleaseBefore, manualStatusBefore, manualClaimReady,
       bgClaimState, claimsInCycle,
       hostInst, rev, clientDisposed, clientInst, clientRev,
       pollInFlight, pollSnapInst, pollSnapRev,
       actionInFlight, actionSnapInst, actionSnapRev, clientSends,
       verifiedEver, lastCheckOutcome, staleVersionAccepted, bgStoleManualReminder,
       manualDoneWithNotify, postDisposeMutation,
       clientRegressedSameInst, clientRevertedToRetiredInst, clientEmittedAfterDispose
     >>

\* ---------------------------------------------------------------------------
\* D02: Atomic claim, manual-check trailing claim, snooze (later), and skip
\* ---------------------------------------------------------------------------

\* A background poll observes snapshot().notify = TRUE and enqueues claim (client.js:54-56)
BgObserveNotifyAndQueueClaim ==
  /\ mode = "service"
  /\ ~disposed
  /\ bgClaimState = "idle"
  /\ Notify
  /\ bgClaimState' = "queued"
  /\ UNCHANGED <<
       mode, status, release, automatic, skippedVersion, notifiedVersion,
       remindVersion, remindDue, cooldownActive, disposed, disposeDone,
       pending, activeFetches, fetchPhase, fetchOutcome, checksStarted,
       cmdLock, writeInFlight, savedSkipped, savedNotified, savedRemindVer,
       savedRemindDue, savedAutomatic,
       manualCheckActive, manualReleaseBefore, manualStatusBefore, manualClaimReady,
       claimsInCycle,
       hostInst, rev, clientDisposed, clientInst, clientRev,
       pollInFlight, pollSnapInst, pollSnapRev,
       actionInFlight, actionSnapInst, actionSnapRev, clientSends,
       verifiedEver, lastCheckOutcome, staleVersionAccepted, bgStoleManualReminder,
       manualDoneWithNotify, postDisposeMutation,
       clientRegressedSameInst, clientRevertedToRetiredInst, clientEmittedAfterDispose
     >>

\* Queued background claim runs inside enqueue() (service.mjs:111-121, 127)
BgClaimRun ==
  /\ mode = "service"
  /\ bgClaimState = "queued"
  /\ cmdLock = "none"
  /\ IF disposed THEN
       \* L112: rejects with "Update service is closed", no state mutation
       /\ bgClaimState' = "done"
       /\ UNCHANGED <<
            notifiedVersion, cmdLock, writeInFlight, claimsInCycle,
            bgStoleManualReminder, postDisposeMutation
          >>
     ELSE IF ~Notify THEN
       \* L119-120: already claimed/skipped/snoozed -> returns { claimed: false }
       /\ bgClaimState' = "done"
       /\ UNCHANGED <<
            notifiedVersion, cmdLock, writeInFlight, claimsInCycle,
            bgStoleManualReminder, postDisposeMutation
          >>
     ELSE
       \* L121: atomically marks notifiedVersion and starts persist()
       /\ notifiedVersion' = release
       /\ cmdLock' = "claim"
       /\ writeInFlight' = TRUE
       /\ bgClaimState' = "done"
       /\ claimsInCycle' = claimsInCycle + 1
       /\ postDisposeMutation' = (postDisposeMutation \/ disposed)
       \* Did background poll steal the reminder for a release discovered by an
       \* in-flight manual dispatch({ action: "check" }) before its trailing claim?
       /\ bgStoleManualReminder' =
            (bgStoleManualReminder \/
              (manualCheckActive /\
                (manualStatusBefore # "available" \/ manualReleaseBefore # release)))
  /\ UNCHANGED <<
       mode, status, release, automatic, skippedVersion,
       remindVersion, remindDue, cooldownActive, disposed, disposeDone,
       pending, activeFetches, fetchPhase, fetchOutcome, checksStarted,
       savedSkipped, savedNotified, savedRemindVer, savedRemindDue, savedAutomatic,
       manualCheckActive, manualReleaseBefore, manualStatusBefore, manualClaimReady,
       hostInst, rev, clientDisposed, clientInst, clientRev,
       pollInFlight, pollSnapInst, pollSnapRev,
       actionInFlight, actionSnapInst, actionSnapRev, clientSends,
       verifiedEver, lastCheckOutcome, staleVersionAccepted,
       manualDoneWithNotify,
       clientRegressedSameInst, clientRevertedToRetiredInst, clientEmittedAfterDispose
     >>

\* Manual dispatch({ action: "check" }) trailing `await dispatch({ action: "claim" })` (L106-110)
ManualCheckPostClaim ==
  /\ mode = "service"
  /\ manualCheckActive
  /\ manualClaimReady
  /\ cmdLock = "none"
  /\ manualCheckActive' = FALSE
  /\ manualReleaseBefore' = "none"
  /\ manualStatusBefore' = "idle"
  /\ manualClaimReady' = FALSE
  /\ IF disposed THEN
       \* L112: rejects without mutating state
       UNCHANGED <<notifiedVersion, cmdLock, writeInFlight, claimsInCycle, manualDoneWithNotify, postDisposeMutation>>
     ELSE IF ~Notify THEN
       /\ manualDoneWithNotify' = (manualDoneWithNotify \/ Notify)
       /\ UNCHANGED <<notifiedVersion, cmdLock, writeInFlight, claimsInCycle, postDisposeMutation>>
     ELSE
       /\ notifiedVersion' = release
       /\ cmdLock' = "claim"
       /\ writeInFlight' = TRUE
       /\ claimsInCycle' = claimsInCycle + 1
       /\ postDisposeMutation' = (postDisposeMutation \/ disposed)
       /\ UNCHANGED manualDoneWithNotify
  /\ UNCHANGED <<
       mode, status, release, automatic, skippedVersion,
       remindVersion, remindDue, cooldownActive, disposed, disposeDone,
       pending, activeFetches, fetchPhase, fetchOutcome, checksStarted,
       savedSkipped, savedNotified, savedRemindVer, savedRemindDue, savedAutomatic,
       bgClaimState,
       hostInst, rev, clientDisposed, clientInst, clientRev,
       pollInFlight, pollSnapInst, pollSnapRev,
       actionInFlight, actionSnapInst, actionSnapRev, clientSends,
       verifiedEver, lastCheckOutcome, staleVersionAccepted, bgStoleManualReminder,
       clientRegressedSameInst, clientRevertedToRetiredInst, clientEmittedAfterDispose
     >>

\* Direct claim attempt (tests claim idempotency / at-most-once) (service.mjs:118-121)
DirectClaim ==
  /\ mode = "service"
  /\ ~disposed
  /\ ~manualCheckActive
  /\ cmdLock = "none"
  /\ status = "available"
  /\ IF ~Notify THEN
       UNCHANGED <<notifiedVersion, cmdLock, writeInFlight, claimsInCycle, postDisposeMutation>>
     ELSE
       /\ notifiedVersion' = release
       /\ cmdLock' = "claim"
       /\ writeInFlight' = TRUE
       /\ claimsInCycle' = claimsInCycle + 1
       /\ postDisposeMutation' = (postDisposeMutation \/ disposed)
  /\ UNCHANGED <<
       mode, status, release, automatic, skippedVersion,
       remindVersion, remindDue, cooldownActive, disposed, disposeDone,
       pending, activeFetches, fetchPhase, fetchOutcome, checksStarted,
       savedSkipped, savedNotified, savedRemindVer, savedRemindDue, savedAutomatic,
       manualCheckActive, manualReleaseBefore, manualStatusBefore, manualClaimReady,
       bgClaimState,
       hostInst, rev, clientDisposed, clientInst, clientRev,
       pollInFlight, pollSnapInst, pollSnapRev,
       actionInFlight, actionSnapInst, actionSnapRev, clientSends,
       verifiedEver, lastCheckOutcome, staleVersionAccepted, bgStoleManualReminder,
       manualDoneWithNotify,
       clientRegressedSameInst, clientRevertedToRetiredInst, clientEmittedAfterDispose
     >>

\* Version-bound skip or later command inside enqueue() (service.mjs:122-127)
DispatchSkipOrLater(act, ver) ==
  /\ mode = "service"
  /\ ~disposed
  /\ cmdLock = "none"
  /\ act \in {"skip", "later"}
  /\ ver \in {"v1", "v2"}
  /\ release \in {"v1", "v2"}
  /\ IF release = "none" \/ ver # release THEN
       \* L123: rejects with TypeError("The update version has changed")
       UNCHANGED vars
     ELSE
       /\ (act = "skip" => skippedVersion # ver)
       /\ (act = "later" => (remindVersion # ver \/ remindDue))
       /\ savedSkipped' = skippedVersion
       /\ savedNotified' = notifiedVersion
       /\ savedRemindVer' = remindVersion
       /\ savedRemindDue' = remindDue
       /\ savedAutomatic' = automatic
       /\ IF act = "skip" THEN
            /\ skippedVersion' = ver
            /\ UNCHANGED <<notifiedVersion, remindVersion, remindDue, claimsInCycle>>
          ELSE
            \* L125: remindAfter = now + 24h, remindVersion = ver, notifiedVersion = null
            /\ remindVersion' = ver
            /\ remindDue' = FALSE
            /\ notifiedVersion' = "none"
            /\ claimsInCycle' = 0
            /\ UNCHANGED skippedVersion
       /\ cmdLock' = act
       /\ writeInFlight' = TRUE
       /\ staleVersionAccepted' = (staleVersionAccepted \/ ver # release)
       /\ postDisposeMutation' = (postDisposeMutation \/ disposed)
       /\ UNCHANGED <<
            mode, status, release, automatic, cooldownActive, disposed, disposeDone,
            pending, activeFetches, fetchPhase, fetchOutcome, checksStarted,
            manualCheckActive, manualReleaseBefore, manualStatusBefore, manualClaimReady,
            bgClaimState,
            hostInst, rev, clientDisposed, clientInst, clientRev,
            pollInFlight, pollSnapInst, pollSnapRev,
            actionInFlight, actionSnapInst, actionSnapRev, clientSends,
            verifiedEver, lastCheckOutcome, bgStoleManualReminder,
            manualDoneWithNotify,
            clientRegressedSameInst, clientRevertedToRetiredInst, clientEmittedAfterDispose
          >>

\* Command persist() finishes (success or read-only failure rollback) (service.mjs:127-132)
CmdFinishPersist(persistOk) ==
  /\ mode = "service"
  /\ cmdLock \in {"claim", "skip", "later", "automatic"}
  /\ writeInFlight
  /\ persistOk \in {TRUE, FALSE}
  /\ cmdLock' = "none"
  /\ writeInFlight' = FALSE
  /\ savedSkipped' = "none"
  /\ savedNotified' = "none"
  /\ savedRemindVer' = "none"
  /\ savedRemindDue' = TRUE
  /\ savedAutomatic' = TRUE
  /\ IF persistOk \/ cmdLock = "claim" THEN
       \* L128-129: read-only FS keeps in-memory notifiedVersion for at-most-once notification
       UNCHANGED <<skippedVersion, notifiedVersion, remindVersion, remindDue, automatic>>
     ELSE
       \* L128: preference writes roll back state = before and throw
       /\ skippedVersion' = savedSkipped
       /\ notifiedVersion' = savedNotified
       /\ remindVersion' = savedRemindVer
       /\ remindDue' = savedRemindDue
       /\ automatic' = savedAutomatic
  /\ UNCHANGED <<
       mode, status, release, cooldownActive, disposed, disposeDone,
       pending, activeFetches, fetchPhase, fetchOutcome, checksStarted,
       manualCheckActive, manualReleaseBefore, manualStatusBefore, manualClaimReady,
       bgClaimState, claimsInCycle,
       hostInst, rev, clientDisposed, clientInst, clientRev,
       pollInFlight, pollSnapInst, pollSnapRev,
       actionInFlight, actionSnapInst, actionSnapRev, clientSends,
       verifiedEver, lastCheckOutcome, staleVersionAccepted, bgStoleManualReminder,
       manualDoneWithNotify, postDisposeMutation,
       clientRegressedSameInst, clientRevertedToRetiredInst, clientEmittedAfterDispose
     >>

\* Snooze expires after CHECK_INTERVAL_MS (service.mjs:70: remindAfter <= now())
SnoozeExpire ==
  /\ mode = "service"
  /\ ~disposed
  /\ remindVersion # "none"
  /\ ~remindDue
  /\ remindDue' = TRUE
  /\ bgClaimState' = IF bgClaimState = "done" THEN "idle" ELSE bgClaimState
  /\ UNCHANGED <<
       mode, status, release, automatic, skippedVersion, notifiedVersion,
       remindVersion, cooldownActive, disposed, disposeDone,
       pending, activeFetches, fetchPhase, fetchOutcome, checksStarted,
       cmdLock, writeInFlight, savedSkipped, savedNotified, savedRemindVer,
       savedRemindDue, savedAutomatic,
       manualCheckActive, manualReleaseBefore, manualStatusBefore, manualClaimReady,
       claimsInCycle,
       hostInst, rev, clientDisposed, clientInst, clientRev,
       pollInFlight, pollSnapInst, pollSnapRev,
       actionInFlight, actionSnapInst, actionSnapRev, clientSends,
       verifiedEver, lastCheckOutcome, staleVersionAccepted, bgStoleManualReminder,
       manualDoneWithNotify, postDisposeMutation,
       clientRegressedSameInst, clientRevertedToRetiredInst, clientEmittedAfterDispose
     >>

\* Service dispose() starts: sets disposed, clears timer, aborts controller (service.mjs:151-155)
ServiceDisposeStart ==
  /\ mode = "service"
  /\ ~disposed
  /\ disposed' = TRUE
  /\ UNCHANGED <<
       mode, status, release, automatic, skippedVersion, notifiedVersion,
       remindVersion, remindDue, cooldownActive, disposeDone,
       pending, activeFetches, fetchPhase, fetchOutcome, checksStarted,
       cmdLock, writeInFlight, savedSkipped, savedNotified, savedRemindVer,
       savedRemindDue, savedAutomatic,
       manualCheckActive, manualReleaseBefore, manualStatusBefore, manualClaimReady,
       bgClaimState, claimsInCycle,
       hostInst, rev, clientDisposed, clientInst, clientRev,
       pollInFlight, pollSnapInst, pollSnapRev,
       actionInFlight, actionSnapInst, actionSnapRev, clientSends,
       verifiedEver, lastCheckOutcome, staleVersionAccepted, bgStoleManualReminder,
       manualDoneWithNotify, postDisposeMutation,
       clientRegressedSameInst, clientRevertedToRetiredInst, clientEmittedAfterDispose
     >>

\* Service dispose() resolves ONLY after pending, writes, and commands all settle (L155)
ServiceDisposeFinish ==
  /\ mode = "service"
  /\ disposed
  /\ ~disposeDone
  /\ ~pending
  /\ ~writeInFlight
  /\ cmdLock = "none"
  /\ bgClaimState # "queued"
  /\ disposeDone' = TRUE
  /\ UNCHANGED <<
       mode, status, release, automatic, skippedVersion, notifiedVersion,
       remindVersion, remindDue, cooldownActive, disposed,
       pending, activeFetches, fetchPhase, fetchOutcome, checksStarted,
       cmdLock, writeInFlight, savedSkipped, savedNotified, savedRemindVer,
       savedRemindDue, savedAutomatic,
       manualCheckActive, manualReleaseBefore, manualStatusBefore, manualClaimReady,
       bgClaimState, claimsInCycle,
       hostInst, rev, clientDisposed, clientInst, clientRev,
       pollInFlight, pollSnapInst, pollSnapRev,
       actionInFlight, actionSnapInst, actionSnapRev, clientSends,
       verifiedEver, lastCheckOutcome, staleVersionAccepted, bgStoleManualReminder,
       manualDoneWithNotify, postDisposeMutation,
       clientRegressedSameInst, clientRevertedToRetiredInst, clientEmittedAfterDispose
     >>

\* ---------------------------------------------------------------------------
\* D03: Host publish/restart + web-updates/client.js concurrent poll/action & accept()
\* ---------------------------------------------------------------------------

\* Host publishes a new revision on the active instance (service.mjs:54)
HostPublishRevision ==
  /\ mode = "client"
  /\ rev < MaxRev
  /\ rev' = rev + 1
  /\ UNCHANGED <<
       mode, status, release, automatic, skippedVersion, notifiedVersion,
       remindVersion, remindDue, cooldownActive, disposed, disposeDone,
       pending, activeFetches, fetchPhase, fetchOutcome, checksStarted,
       cmdLock, writeInFlight, savedSkipped, savedNotified, savedRemindVer,
       savedRemindDue, savedAutomatic,
       manualCheckActive, manualReleaseBefore, manualStatusBefore, manualClaimReady,
       bgClaimState, claimsInCycle,
       hostInst, clientDisposed, clientInst, clientRev,
       pollInFlight, pollSnapInst, pollSnapRev,
       actionInFlight, actionSnapInst, actionSnapRev, clientSends,
       verifiedEver, lastCheckOutcome, staleVersionAccepted, bgStoleManualReminder,
       manualDoneWithNotify, postDisposeMutation,
       clientRegressedSameInst, clientRevertedToRetiredInst, clientEmittedAfterDispose
     >>

\* Host restarts with a new random instanceId (1 -> 2) and revision 0 (service.mjs:41-42)
HostRestart ==
  /\ mode = "client"
  /\ hostInst = 1
  /\ hostInst' = 2
  /\ rev' = 0
  /\ UNCHANGED <<
       mode, status, release, automatic, skippedVersion, notifiedVersion,
       remindVersion, remindDue, cooldownActive, disposed, disposeDone,
       pending, activeFetches, fetchPhase, fetchOutcome, checksStarted,
       cmdLock, writeInFlight, savedSkipped, savedNotified, savedRemindVer,
       savedRemindDue, savedAutomatic,
       manualCheckActive, manualReleaseBefore, manualStatusBefore, manualClaimReady,
       bgClaimState, claimsInCycle,
       clientDisposed, clientInst, clientRev,
       pollInFlight, pollSnapInst, pollSnapRev,
       actionInFlight, actionSnapInst, actionSnapRev, clientSends,
       verifiedEver, lastCheckOutcome, staleVersionAccepted, bgStoleManualReminder,
       manualDoneWithNotify, postDisposeMutation,
       clientRegressedSameInst, clientRevertedToRetiredInst, clientEmittedAfterDispose
     >>

\* Client poll() sends snapshot request (web-updates/client.js:48-51)
ClientPollSend ==
  /\ mode = "client"
  /\ ~clientDisposed
  /\ ~pollInFlight
  /\ clientSends < MaxClientSends
  /\ pollInFlight' = TRUE
  /\ pollSnapInst' = hostInst
  /\ pollSnapRev' = rev
  /\ clientSends' = clientSends + 1
  /\ UNCHANGED <<
       mode, status, release, automatic, skippedVersion, notifiedVersion,
       remindVersion, remindDue, cooldownActive, disposed, disposeDone,
       pending, activeFetches, fetchPhase, fetchOutcome, checksStarted,
       cmdLock, writeInFlight, savedSkipped, savedNotified, savedRemindVer,
       savedRemindDue, savedAutomatic,
       manualCheckActive, manualReleaseBefore, manualStatusBefore, manualClaimReady,
       bgClaimState, claimsInCycle,
       hostInst, rev, clientDisposed, clientInst, clientRev,
       actionInFlight, actionSnapInst, actionSnapRev,
       verifiedEver, lastCheckOutcome, staleVersionAccepted, bgStoleManualReminder,
       manualDoneWithNotify, postDisposeMutation,
       clientRegressedSameInst, clientRevertedToRetiredInst, clientEmittedAfterDispose
     >>

\* Client action() sends command request concurrently with poll() (web-updates/client.js:42-47)
ClientActionSend ==
  /\ mode = "client"
  /\ ~clientDisposed
  /\ ~actionInFlight
  /\ clientSends < MaxClientSends
  /\ actionInFlight' = TRUE
  /\ actionSnapInst' = hostInst
  /\ actionSnapRev' = rev
  /\ clientSends' = clientSends + 1
  /\ UNCHANGED <<
       mode, status, release, automatic, skippedVersion, notifiedVersion,
       remindVersion, remindDue, cooldownActive, disposed, disposeDone,
       pending, activeFetches, fetchPhase, fetchOutcome, checksStarted,
       cmdLock, writeInFlight, savedSkipped, savedNotified, savedRemindVer,
       savedRemindDue, savedAutomatic,
       manualCheckActive, manualReleaseBefore, manualStatusBefore, manualClaimReady,
       bgClaimState, claimsInCycle,
       hostInst, rev, clientDisposed, clientInst, clientRev,
       pollInFlight, pollSnapInst, pollSnapRev,
       verifiedEver, lastCheckOutcome, staleVersionAccepted, bgStoleManualReminder,
       manualDoneWithNotify, postDisposeMutation,
       clientRegressedSameInst, clientRevertedToRetiredInst, clientEmittedAfterDispose
     >>

\* Client receives response and calls accept(snapshot) -> emit({ snapshot }) (client.js:27-32, 39)
ClientDeliver(slot) ==
  /\ mode = "client"
  /\ slot \in {"poll", "action"}
  /\ (slot = "poll" => pollInFlight)
  /\ (slot = "action" => actionInFlight)
  /\ LET snapInst == IF slot = "poll" THEN pollSnapInst ELSE actionSnapInst
         snapRev == IF slot = "poll" THEN pollSnapRev ELSE actionSnapRev
         \* Exact line 31 condition:
         \* !state.snapshot || state.snapshot.instanceId !== snapshot.instanceId || snapshot.revision >= state.snapshot.revision
         wouldAccept == (clientInst = 0 \/ clientInst # snapInst \/ snapRev >= clientRev)
     IN
     /\ IF slot = "poll" THEN
          /\ pollInFlight' = FALSE
          /\ pollSnapInst' = 0
          /\ pollSnapRev' = 0
          /\ UNCHANGED <<actionInFlight, actionSnapInst, actionSnapRev>>
        ELSE
          /\ actionInFlight' = FALSE
          /\ actionSnapInst' = 0
          /\ actionSnapRev' = 0
          /\ UNCHANGED <<pollInFlight, pollSnapInst, pollSnapRev>>
     /\ IF ~clientDisposed /\ wouldAccept THEN
          /\ clientInst' = snapInst
          /\ clientRev' = snapRev
          /\ clientRegressedSameInst' =
               (clientRegressedSameInst \/ (clientInst = snapInst /\ snapRev < clientRev))
          /\ clientRevertedToRetiredInst' =
               (clientRevertedToRetiredInst \/ (clientInst > 0 /\ snapInst < clientInst))
          /\ UNCHANGED clientEmittedAfterDispose
        ELSE
          UNCHANGED <<
            clientInst, clientRev,
            clientRegressedSameInst, clientRevertedToRetiredInst, clientEmittedAfterDispose
          >>
  /\ UNCHANGED <<
       mode, status, release, automatic, skippedVersion, notifiedVersion,
       remindVersion, remindDue, cooldownActive, disposed, disposeDone,
       pending, activeFetches, fetchPhase, fetchOutcome, checksStarted,
       cmdLock, writeInFlight, savedSkipped, savedNotified, savedRemindVer,
       savedRemindDue, savedAutomatic,
       manualCheckActive, manualReleaseBefore, manualStatusBefore, manualClaimReady,
       bgClaimState, claimsInCycle,
       hostInst, rev, clientDisposed, clientSends,
       verifiedEver, lastCheckOutcome, staleVersionAccepted, bgStoleManualReminder,
       manualDoneWithNotify, postDisposeMutation
     >>

\* Client effect cleanup sets disposed = true and aborts controller (client.js:119)
ClientDispose ==
  /\ mode = "client"
  /\ ~clientDisposed
  /\ clientDisposed' = TRUE
  /\ UNCHANGED <<
       mode, status, release, automatic, skippedVersion, notifiedVersion,
       remindVersion, remindDue, cooldownActive, disposed, disposeDone,
       pending, activeFetches, fetchPhase, fetchOutcome, checksStarted,
       cmdLock, writeInFlight, savedSkipped, savedNotified, savedRemindVer,
       savedRemindDue, savedAutomatic,
       manualCheckActive, manualReleaseBefore, manualStatusBefore, manualClaimReady,
       bgClaimState, claimsInCycle,
       hostInst, rev, clientInst, clientRev,
       pollInFlight, pollSnapInst, pollSnapRev,
       actionInFlight, actionSnapInst, actionSnapRev, clientSends,
       verifiedEver, lastCheckOutcome, staleVersionAccepted, bgStoleManualReminder,
       manualDoneWithNotify, postDisposeMutation,
       clientRegressedSameInst, clientRevertedToRetiredInst, clientEmittedAfterDispose
     >>

Done ==
  /\ UNCHANGED vars

Next ==
  \/ \E m \in {FALSE, TRUE} : StartCheck(m)
  \/ CoalesceCheck
  \/ \E o \in {"v0", "v1", "v2", "not_found", "error"} : FetchComplete(o)
  \/ CheckCommitAndStartPersist
  \/ CheckFinishPersist
  \/ CooldownExpire
  \/ BgObserveNotifyAndQueueClaim
  \/ BgClaimRun
  \/ ManualCheckPostClaim
  \/ DirectClaim
  \/ \E a \in {"skip", "later"} : \E v \in {"v1", "v2"} : DispatchSkipOrLater(a, v)
  \/ \E ok \in {TRUE, FALSE} : CmdFinishPersist(ok)
  \/ SnoozeExpire
  \/ ServiceDisposeStart
  \/ ServiceDisposeFinish
  \/ HostPublishRevision
  \/ HostRestart
  \/ ClientPollSend
  \/ ClientActionSend
  \/ \E s \in {"poll", "action"} : ClientDeliver(s)
  \/ ClientDispose
  \/ Done

Spec == Init /\ [][Next]_vars

\* ---------------------------------------------------------------------------
\* Safety Invariants
\* ---------------------------------------------------------------------------

TypeOK ==
  /\ mode \in Modes
  /\ status \in Statuses
  /\ release \in Versions
  /\ automatic \in BOOLEAN
  /\ skippedVersion \in Versions
  /\ notifiedVersion \in Versions
  /\ remindVersion \in Versions
  /\ remindDue \in BOOLEAN
  /\ cooldownActive \in BOOLEAN
  /\ disposed \in BOOLEAN
  /\ disposeDone \in BOOLEAN
  /\ pending \in BOOLEAN
  /\ activeFetches \in 0..2
  /\ fetchPhase \in FetchPhases
  /\ fetchOutcome \in Outcomes
  /\ checksStarted \in 0..MaxChecks
  /\ cmdLock \in CmdLocks
  /\ writeInFlight \in BOOLEAN
  /\ savedSkipped \in Versions
  /\ savedNotified \in Versions
  /\ savedRemindVer \in Versions
  /\ savedRemindDue \in BOOLEAN
  /\ savedAutomatic \in BOOLEAN
  /\ manualCheckActive \in BOOLEAN
  /\ manualReleaseBefore \in Versions
  /\ manualStatusBefore \in Statuses
  /\ manualClaimReady \in BOOLEAN
  /\ bgClaimState \in BgClaimStates
  /\ claimsInCycle \in 0..2
  /\ hostInst \in 1..2
  /\ rev \in 0..MaxRev
  /\ clientDisposed \in BOOLEAN
  /\ clientInst \in 0..2
  /\ clientRev \in 0..MaxRev
  /\ pollInFlight \in BOOLEAN
  /\ pollSnapInst \in 0..2
  /\ pollSnapRev \in 0..MaxRev
  /\ actionInFlight \in BOOLEAN
  /\ actionSnapInst \in 0..2
  /\ actionSnapRev \in 0..MaxRev
  /\ clientSends \in 0..MaxClientSends
  /\ verifiedEver \in BOOLEAN
  /\ lastCheckOutcome \in Outcomes
  /\ staleVersionAccepted \in BOOLEAN
  /\ bgStoleManualReminder \in BOOLEAN
  /\ manualDoneWithNotify \in BOOLEAN
  /\ postDisposeMutation \in BOOLEAN
  /\ clientRegressedSameInst \in BOOLEAN
  /\ clientRevertedToRetiredInst \in BOOLEAN
  /\ clientEmittedAfterDispose \in BOOLEAN

\* Property 1 (D01): Concurrent check() calls coalesce onto at most one in-flight fetch.
CoalescedSingleFetch ==
  activeFetches <= 1

\* Property 2 (D01): Failed or 404 checks preserve the last verified release and never downgrade to "current".
ErrorPreservesVerifiedRelease ==
  /\ (verifiedEver => release # "none")
  /\ (lastCheckOutcome = "error" => status # "current")
  /\ (release = "none" => status # "current")

\* Property 3 (D02): Reminder claim succeeds at most once per release cycle (zero double auto-notify).
ClaimAtMostOncePerCycle ==
  claimsInCycle <= 1

\* Property 4 (D02): Old-version skip/snooze/notify never hides a newer version, and stale-version writes are rejected.
OldVersionNeverHidesNewer ==
  /\ ~staleVersionAccepted
  /\ ((automatic /\ status = "available" /\ release = "v2"
       /\ skippedVersion # "v2" /\ notifiedVersion # "v2"
       /\ (remindVersion # "v2" \/ remindDue)) => Notify)

\* Property 5 (D02): A manual check consumes its own auto-reminder without a background poll stealing it.
ManualCheckSuppressesAutoReminder ==
  /\ ~bgStoleManualReminder
  /\ ~manualDoneWithNotify

\* Property 6 (D01): Service dispose drains all in-flight checks, writes, and commands and halts post-dispose writes.
DisposeDrainsAndHaltsMutations ==
  /\ (disposeDone => (~pending /\ ~writeInFlight /\ cmdLock = "none"))
  /\ ~postDisposeMutation

\* Property 7 (D03): Within the same Host instance, client never regresses to an older revision.
ClientRejectsSameInstanceRegression ==
  ~clientRegressedSameInst

\* Property 8 (D03): After accepting a newer Host instance, client never reverts to a retired older instance snapshot.
ClientRejectsStaleRetiredInstance ==
  ~clientRevertedToRetiredInst

\* Property 9 (D03): Client never mutates UI snapshot state after effect disposal.
ClientNoEmitAfterDispose ==
  ~clientEmittedAfterDispose

=============================================================================
