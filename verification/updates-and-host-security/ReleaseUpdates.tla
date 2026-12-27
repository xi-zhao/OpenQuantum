------------------------- MODULE ReleaseUpdates -------------------------
(*
 * Formal model of OpenQuantum's release update discovery, coalesced checks,
 * version-bound reminder lifecycle, graceful disposal, and browser panel
 * out-of-order / cross-instance snapshot reception
 * (STATE_LIFECYCLES.md protocols D01, D02, and D03).
 *
 * Covered source code (sync commit recorded in verify-updates-and-host-security):
 *   - src/updates/service.mjs:11-14
 *       releaseStatus (available / current / unpublished fallback)
 *   - src/updates/service.mjs:17-73
 *       createUpdateService (state, claimOnComplete, enqueue, publish, persist,
 *       snapshot/notify)
 *   - src/updates/service.mjs:75-114
 *       runCheck / check (coalesced pending promise + claimOnComplete upgrade,
 *       cooldown, fetchRelease, enqueue commit preserving last verified release
 *       on error/404, atomic claimOnComplete before/after persist, finally)
 *   - src/updates/service.mjs:116-158
 *       dispatch (snapshot, manual check + cooldown/post-dispose claim,
 *       automatic, claim, version-bound skip/later, read-only rollback vs
 *       in-memory claim)
 *   - src/updates/service.mjs:160-177
 *       checkFromDesktop, start, dispose (abort + Promise.allSettled drain)
 *   - runtime/openquantum/web-updates/client.js:19-79, 128-139
 *       emit, accept (retiredInstances + request sequence + revision filter),
 *       request, action, poll (skips rejected snapshots), dispose cleanup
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
FetchPhases == {"idle", "fetching", "enqueued_commit", "persisting", "persisting_claim"}
CmdLocks == {"none", "check", "claim", "skip", "later", "automatic"}
BgClaimStates == {"idle", "queued", "done"}

VARIABLES
  mode,                 \* Modes: "service" (D01+D02) or "client" (D03)

  \* Host service state (src/updates/service.mjs:23-50)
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

  \* Async check / command / write pipelines (service.mjs:45-114, 116-153)
  pending,              \* BOOLEAN: Boolean(pending)
  claimOnComplete,      \* BOOLEAN: manual dispatch({ action: "check" }) atomic claim latch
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

  \* Manual check trailing claim & concurrent background poll claim (L121-125, L133-136)
  manualCheckActive,    \* BOOLEAN: dispatch({ action: "check" }) in progress
  manualReleaseBefore,  \* Versions: release when manual check started
  manualStatusBefore,   \* Statuses: status when manual check started
  manualClaimReady,     \* BOOLEAN: check() settled, ready to enqueue trailing claim
  bgClaimState,         \* BgClaimStates: concurrent poll's claim request
  claimsInCycle,        \* 0..2: successful claims for current release without snooze reset

  \* Client panel D03 state (runtime/openquantum/web-updates/client.js:21-79)
  hostInst,             \* 1..2: service instanceId (bumps on Host restart)
  rev,                  \* 0..MaxRev: monotonic revision per hostInst
  clientDisposed,       \* BOOLEAN
  clientInst,           \* 0..2: state.snapshot?.instanceId (0 = null)
  clientRev,            \* 0..MaxRev: state.snapshot?.revision
  retiredInstances,     \* SUBSET {1, 2}: retiredInstances Set in client.js
  acceptedSeq,          \* 0..MaxClientSends: highest accepted request seq
  pollInFlight,         \* BOOLEAN: poll() request awaiting response
  pollSnapInst,         \* 0..2: snapshot instanceId carried by poll response
  pollSnapRev,          \* 0..MaxRev: snapshot revision carried by poll response
  pollSnapSeq,          \* 0..MaxClientSends: request seq of in-flight poll
  actionInFlight,       \* BOOLEAN: action() request awaiting response
  actionSnapInst,       \* 0..2
  actionSnapRev,        \* 0..MaxRev
  actionSnapSeq,        \* 0..MaxClientSends: request seq of in-flight action
  clientSends,          \* 0..MaxClientSends (= nextRequestSeq)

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
  pending, claimOnComplete, activeFetches, fetchPhase, fetchOutcome, checksStarted,
  cmdLock, writeInFlight, savedSkipped, savedNotified, savedRemindVer,
  savedRemindDue, savedAutomatic,
  manualCheckActive, manualReleaseBefore, manualStatusBefore, manualClaimReady,
  bgClaimState, claimsInCycle,
  hostInst, rev, clientDisposed, clientInst, clientRev,
  retiredInstances, acceptedSeq,
  pollInFlight, pollSnapInst, pollSnapRev, pollSnapSeq,
  actionInFlight, actionSnapInst, actionSnapRev, actionSnapSeq, clientSends,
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
  /\ claimOnComplete = FALSE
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
  /\ retiredInstances = {}
  /\ acceptedSeq = 0
  /\ pollInFlight = FALSE
  /\ pollSnapInst = 0
  /\ pollSnapRev = 0
  /\ pollSnapSeq = 0
  /\ actionInFlight = FALSE
  /\ actionSnapInst = 0
  /\ actionSnapRev = 0
  /\ actionSnapSeq = 0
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

\* Start a check (automatic check() or manual dispatch({ action: "check" })) (service.mjs:74-88, 121)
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
  /\ claimOnComplete' = manual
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
       retiredInstances, acceptedSeq,
       pollInFlight, pollSnapInst, pollSnapRev, pollSnapSeq,
       actionInFlight, actionSnapInst, actionSnapRev, actionSnapSeq, clientSends,
       verifiedEver, lastCheckOutcome, staleVersionAccepted, bgStoleManualReminder,
       manualDoneWithNotify, postDisposeMutation,
       clientRegressedSameInst, clientRevertedToRetiredInst, clientEmittedAfterDispose
     >>

\* Coalesced concurrent check() / manual dispatch({ action: "check" }) hits `if (pending)` (service.mjs:76-79)
CoalesceCheck(manual) ==
  /\ mode = "service"
  /\ ~disposed
  /\ pending
  /\ IF ~manual THEN
       UNCHANGED vars
     ELSE
       /\ ~manualCheckActive
       /\ claimOnComplete' = TRUE
       /\ manualCheckActive' = TRUE
       /\ manualReleaseBefore' = release
       /\ manualStatusBefore' = status
       /\ manualClaimReady' = FALSE
       /\ UNCHANGED <<
            mode, status, release, automatic, skippedVersion, notifiedVersion,
            remindVersion, remindDue, cooldownActive, disposed, disposeDone,
            pending, activeFetches, fetchPhase, fetchOutcome, checksStarted,
            cmdLock, writeInFlight, savedSkipped, savedNotified, savedRemindVer,
            savedRemindDue, savedAutomatic, bgClaimState, claimsInCycle,
            hostInst, rev, clientDisposed, clientInst, clientRev,
            retiredInstances, acceptedSeq,
            pollInFlight, pollSnapInst, pollSnapRev, pollSnapSeq,
            actionInFlight, actionSnapInst, actionSnapRev, actionSnapSeq, clientSends,
            verifiedEver, lastCheckOutcome, staleVersionAccepted, bgStoleManualReminder,
            manualDoneWithNotify, postDisposeMutation,
            clientRegressedSameInst, clientRevertedToRetiredInst, clientEmittedAfterDispose
          >>

\* Network fetchRelease() resolves or fails/aborts (service.mjs:89-93)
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
       pending, claimOnComplete, checksStarted, cmdLock, writeInFlight,
       savedSkipped, savedNotified, savedRemindVer, savedRemindDue, savedAutomatic,
       manualCheckActive, manualReleaseBefore, manualStatusBefore, manualClaimReady,
       bgClaimState, claimsInCycle,
       hostInst, rev, clientDisposed, clientInst, clientRev,
       retiredInstances, acceptedSeq,
       pollInFlight, pollSnapInst, pollSnapRev, pollSnapSeq,
       actionInFlight, actionSnapInst, actionSnapRev, actionSnapSeq, clientSends,
       verifiedEver, lastCheckOutcome, staleVersionAccepted, bgStoleManualReminder,
       manualDoneWithNotify, postDisposeMutation,
       clientRegressedSameInst, clientRevertedToRetiredInst, clientEmittedAfterDispose
     >>

\* Check enters enqueue() critical section: updates status/release, atomically claims if claimOnComplete, starts persist() (service.mjs:94-105)
CheckCommitAndStartPersist ==
  /\ mode = "service"
  /\ fetchPhase = "enqueued_commit"
  /\ cmdLock = "none"
  /\ IF disposed THEN
       \* L95: if (!disposed) skips state mutation and persist(), goes straight to finally (L111)
       /\ pending' = FALSE
       /\ claimOnComplete' = FALSE
       /\ fetchPhase' = "idle"
       /\ fetchOutcome' = "none"
       /\ manualCheckActive' = FALSE
       /\ manualReleaseBefore' = "none"
       /\ manualStatusBefore' = "idle"
       /\ manualClaimReady' = FALSE
       /\ UNCHANGED <<
            status, release, notifiedVersion, cooldownActive, cmdLock, writeInFlight,
            verifiedEver, lastCheckOutcome, claimsInCycle, postDisposeMutation
          >>
     ELSE
       LET nextRel == IF fetchOutcome \in {"v0", "v1", "v2"} THEN fetchOutcome ELSE release
           nextStat == IF fetchOutcome = "error" THEN "error" ELSE ReleaseStatus(nextRel)
           versionChanged == nextRel # release
           nextNotify ==
             /\ automatic
             /\ nextStat = "available"
             /\ nextRel # "none"
             /\ nextRel # skippedVersion
             /\ nextRel # notifiedVersion
             /\ (remindVersion # nextRel \/ remindDue)
           atomicClaim == claimOnComplete /\ nextNotify
           baseClaims == IF versionChanged THEN 0 ELSE claimsInCycle
       IN
       /\ release' = nextRel
       /\ status' = nextStat
       /\ notifiedVersion' = IF atomicClaim THEN nextRel ELSE notifiedVersion
       /\ cooldownActive' = TRUE
       /\ cmdLock' = "check"
       /\ writeInFlight' = TRUE
       /\ fetchPhase' = "persisting"
       /\ verifiedEver' = (verifiedEver \/ nextRel # "none")
       /\ lastCheckOutcome' = fetchOutcome
       /\ claimsInCycle' = IF atomicClaim THEN baseClaims + 1 ELSE baseClaims
       /\ postDisposeMutation' = (postDisposeMutation \/ disposed)
       /\ UNCHANGED <<
            pending, claimOnComplete, fetchOutcome,
            manualCheckActive, manualReleaseBefore, manualStatusBefore, manualClaimReady
          >>
  /\ UNCHANGED <<
       mode, automatic, skippedVersion,
       remindVersion, remindDue, disposed, disposeDone,
       activeFetches, checksStarted,
       savedSkipped, savedNotified, savedRemindVer, savedRemindDue, savedAutomatic,
       bgClaimState,
       hostInst, rev, clientDisposed, clientInst, clientRev,
       retiredInstances, acceptedSeq,
       pollInFlight, pollSnapInst, pollSnapRev, pollSnapSeq,
       actionInFlight, actionSnapInst, actionSnapRev, actionSnapSeq, clientSends,
       staleVersionAccepted, bgStoleManualReminder,
       manualDoneWithNotify,
       clientRegressedSameInst, clientRevertedToRetiredInst, clientEmittedAfterDispose
     >>

\* Check's persist() settles: handles mid-persist coalesced claimOnComplete before .finally() resolves pending (service.mjs:104-111, 121-124)
CheckFinishPersist ==
  /\ mode = "service"
  /\ fetchPhase \in {"persisting", "persisting_claim"}
  /\ cmdLock = "check"
  /\ writeInFlight
  /\ IF fetchPhase = "persisting" /\ ~disposed /\ claimOnComplete /\ Notify THEN
       \* L105-108: manual check coalesced during persist() -> atomically claim inside enqueue() before releasing commands
       /\ notifiedVersion' = release
       /\ claimsInCycle' = claimsInCycle + 1
       /\ fetchPhase' = "persisting_claim"
       /\ postDisposeMutation' = (postDisposeMutation \/ disposed)
       /\ UNCHANGED <<
            cmdLock, writeInFlight, pending, claimOnComplete, fetchOutcome,
            manualCheckActive, manualReleaseBefore, manualStatusBefore, manualClaimReady,
            manualDoneWithNotify
          >>
     ELSE
       \* L111 & L124: .finally() clears pending/claimOnComplete; manual dispatch({ action: "check" }) resolves directly
       /\ cmdLock' = "none"
       /\ writeInFlight' = FALSE
       /\ pending' = FALSE
       /\ claimOnComplete' = FALSE
       /\ fetchPhase' = "idle"
       /\ fetchOutcome' = "none"
       /\ manualCheckActive' = FALSE
       /\ manualReleaseBefore' = "none"
       /\ manualStatusBefore' = "idle"
       /\ manualClaimReady' = FALSE
       /\ manualDoneWithNotify' = (manualDoneWithNotify \/ (manualCheckActive /\ ~disposed /\ Notify))
       /\ UNCHANGED <<notifiedVersion, claimsInCycle, postDisposeMutation>>
  /\ UNCHANGED <<
       mode, status, release, automatic, skippedVersion,
       remindVersion, remindDue, cooldownActive, disposed, disposeDone,
       activeFetches, checksStarted,
       savedSkipped, savedNotified, savedRemindVer, savedRemindDue, savedAutomatic,
       bgClaimState,
       hostInst, rev, clientDisposed, clientInst, clientRev,
       retiredInstances, acceptedSeq,
       pollInFlight, pollSnapInst, pollSnapRev, pollSnapSeq,
       actionInFlight, actionSnapInst, actionSnapRev, actionSnapSeq, clientSends,
       verifiedEver, lastCheckOutcome, staleVersionAccepted, bgStoleManualReminder,
       clientRegressedSameInst, clientRevertedToRetiredInst, clientEmittedAfterDispose
     >>

\* Time advances past check cooldown (service.mjs:81)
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
       pending, claimOnComplete, activeFetches, fetchPhase, fetchOutcome, checksStarted,
       cmdLock, writeInFlight, savedSkipped, savedNotified, savedRemindVer,
       savedRemindDue, savedAutomatic,
       manualCheckActive, manualReleaseBefore, manualStatusBefore, manualClaimReady,
       bgClaimState, claimsInCycle,
       hostInst, rev, clientDisposed, clientInst, clientRev,
       retiredInstances, acceptedSeq,
       pollInFlight, pollSnapInst, pollSnapRev, pollSnapSeq,
       actionInFlight, actionSnapInst, actionSnapRev, actionSnapSeq, clientSends,
       verifiedEver, lastCheckOutcome, staleVersionAccepted, bgStoleManualReminder,
       manualDoneWithNotify, postDisposeMutation,
       clientRegressedSameInst, clientRevertedToRetiredInst, clientEmittedAfterDispose
     >>

\* ---------------------------------------------------------------------------
\* D02: Atomic claim, manual-check trailing claim, snooze (later), and skip
\* ---------------------------------------------------------------------------

\* A background poll observes snapshot().notify = TRUE and enqueues claim (client.js:70-76)
BgObserveNotifyAndQueueClaim ==
  /\ mode = "service"
  /\ ~disposed
  /\ bgClaimState = "idle"
  /\ Notify
  /\ bgClaimState' = "queued"
  /\ UNCHANGED <<
       mode, status, release, automatic, skippedVersion, notifiedVersion,
       remindVersion, remindDue, cooldownActive, disposed, disposeDone,
       pending, claimOnComplete, activeFetches, fetchPhase, fetchOutcome, checksStarted,
       cmdLock, writeInFlight, savedSkipped, savedNotified, savedRemindVer,
       savedRemindDue, savedAutomatic,
       manualCheckActive, manualReleaseBefore, manualStatusBefore, manualClaimReady,
       claimsInCycle,
       hostInst, rev, clientDisposed, clientInst, clientRev,
       retiredInstances, acceptedSeq,
       pollInFlight, pollSnapInst, pollSnapRev, pollSnapSeq,
       actionInFlight, actionSnapInst, actionSnapRev, actionSnapSeq, clientSends,
       verifiedEver, lastCheckOutcome, staleVersionAccepted, bgStoleManualReminder,
       manualDoneWithNotify, postDisposeMutation,
       clientRegressedSameInst, clientRevertedToRetiredInst, clientEmittedAfterDispose
     >>

\* Queued background claim runs inside enqueue() (service.mjs:126-136, 142)
BgClaimRun ==
  /\ mode = "service"
  /\ bgClaimState = "queued"
  /\ cmdLock = "none"
  /\ IF disposed THEN
       \* L127: rejects with "Update service is closed", no state mutation
       /\ bgClaimState' = "done"
       /\ UNCHANGED <<
            notifiedVersion, cmdLock, writeInFlight, claimsInCycle,
            bgStoleManualReminder, postDisposeMutation
          >>
     ELSE IF ~Notify THEN
       \* L134-135: already claimed/skipped/snoozed -> returns { claimed: false }
       /\ bgClaimState' = "done"
       /\ UNCHANGED <<
            notifiedVersion, cmdLock, writeInFlight, claimsInCycle,
            bgStoleManualReminder, postDisposeMutation
          >>
     ELSE
       \* L136: atomically marks notifiedVersion and starts persist()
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
       pending, claimOnComplete, activeFetches, fetchPhase, fetchOutcome, checksStarted,
       savedSkipped, savedNotified, savedRemindVer, savedRemindDue, savedAutomatic,
       manualCheckActive, manualReleaseBefore, manualStatusBefore, manualClaimReady,
       hostInst, rev, clientDisposed, clientInst, clientRev,
       retiredInstances, acceptedSeq,
       pollInFlight, pollSnapInst, pollSnapRev, pollSnapSeq,
       actionInFlight, actionSnapInst, actionSnapRev, actionSnapSeq, clientSends,
       verifiedEver, lastCheckOutcome, staleVersionAccepted,
       manualDoneWithNotify,
       clientRegressedSameInst, clientRevertedToRetiredInst, clientEmittedAfterDispose
     >>

\* Manual dispatch({ action: "check" }) during cooldown: no fetch starts; queues fallback claim (service.mjs:81, 121-129)
ManualCheckCooldownStart ==
  /\ mode = "service"
  /\ ~disposed
  /\ ~pending
  /\ fetchPhase = "idle"
  /\ ~manualCheckActive
  /\ cooldownActive
  /\ manualCheckActive' = TRUE
  /\ manualReleaseBefore' = release
  /\ manualStatusBefore' = status
  /\ manualClaimReady' = TRUE
  /\ UNCHANGED <<
       mode, status, release, automatic, skippedVersion, notifiedVersion,
       remindVersion, remindDue, cooldownActive, disposed, disposeDone,
       pending, claimOnComplete, activeFetches, fetchPhase, fetchOutcome, checksStarted,
       cmdLock, writeInFlight, savedSkipped, savedNotified, savedRemindVer,
       savedRemindDue, savedAutomatic, bgClaimState, claimsInCycle,
       hostInst, rev, clientDisposed, clientInst, clientRev,
       retiredInstances, acceptedSeq,
       pollInFlight, pollSnapInst, pollSnapRev, pollSnapSeq,
       actionInFlight, actionSnapInst, actionSnapRev, actionSnapSeq, clientSends,
       verifiedEver, lastCheckOutcome, staleVersionAccepted, bgStoleManualReminder,
       manualDoneWithNotify, postDisposeMutation,
       clientRegressedSameInst, clientRevertedToRetiredInst, clientEmittedAfterDispose
     >>

\* Manual dispatch({ action: "check" }) cooldown fallback `await dispatch({ action: "claim" })` (L125-129)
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
       \* L127: rejects without mutating state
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
       pending, claimOnComplete, activeFetches, fetchPhase, fetchOutcome, checksStarted,
       savedSkipped, savedNotified, savedRemindVer, savedRemindDue, savedAutomatic,
       bgClaimState,
       hostInst, rev, clientDisposed, clientInst, clientRev,
       retiredInstances, acceptedSeq,
       pollInFlight, pollSnapInst, pollSnapRev, pollSnapSeq,
       actionInFlight, actionSnapInst, actionSnapRev, actionSnapSeq, clientSends,
       verifiedEver, lastCheckOutcome, staleVersionAccepted, bgStoleManualReminder,
       clientRegressedSameInst, clientRevertedToRetiredInst, clientEmittedAfterDispose
     >>

\* Direct claim attempt (tests claim idempotency / at-most-once) (service.mjs:133-136)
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
       pending, claimOnComplete, activeFetches, fetchPhase, fetchOutcome, checksStarted,
       savedSkipped, savedNotified, savedRemindVer, savedRemindDue, savedAutomatic,
       manualCheckActive, manualReleaseBefore, manualStatusBefore, manualClaimReady,
       bgClaimState,
       hostInst, rev, clientDisposed, clientInst, clientRev,
       retiredInstances, acceptedSeq,
       pollInFlight, pollSnapInst, pollSnapRev, pollSnapSeq,
       actionInFlight, actionSnapInst, actionSnapRev, actionSnapSeq, clientSends,
       verifiedEver, lastCheckOutcome, staleVersionAccepted, bgStoleManualReminder,
       manualDoneWithNotify,
       clientRegressedSameInst, clientRevertedToRetiredInst, clientEmittedAfterDispose
     >>

\* Version-bound skip or later command inside enqueue() (service.mjs:137-142)
DispatchSkipOrLater(act, ver) ==
  /\ mode = "service"
  /\ ~disposed
  /\ cmdLock = "none"
  /\ act \in {"skip", "later"}
  /\ ver \in {"v1", "v2"}
  /\ release \in {"v1", "v2"}
  /\ IF release = "none" \/ ver # release THEN
       \* L138: rejects with TypeError("The update version has changed")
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
            \* L140: remindAfter = now + 24h, remindVersion = ver, notifiedVersion = null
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
            pending, claimOnComplete, activeFetches, fetchPhase, fetchOutcome, checksStarted,
            manualCheckActive, manualReleaseBefore, manualStatusBefore, manualClaimReady,
            bgClaimState,
            hostInst, rev, clientDisposed, clientInst, clientRev,
            retiredInstances, acceptedSeq,
            pollInFlight, pollSnapInst, pollSnapRev, pollSnapSeq,
            actionInFlight, actionSnapInst, actionSnapRev, actionSnapSeq, clientSends,
            verifiedEver, lastCheckOutcome, bgStoleManualReminder,
            manualDoneWithNotify,
            clientRegressedSameInst, clientRevertedToRetiredInst, clientEmittedAfterDispose
          >>

\* Command persist() finishes (success or read-only failure rollback) (service.mjs:142-147)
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
       \* L143-144: read-only FS keeps in-memory notifiedVersion for at-most-once notification
       UNCHANGED <<skippedVersion, notifiedVersion, remindVersion, remindDue, automatic>>
     ELSE
       \* L143: preference writes roll back state = before and throw
       /\ skippedVersion' = savedSkipped
       /\ notifiedVersion' = savedNotified
       /\ remindVersion' = savedRemindVer
       /\ remindDue' = savedRemindDue
       /\ automatic' = savedAutomatic
  /\ UNCHANGED <<
       mode, status, release, cooldownActive, disposed, disposeDone,
       pending, claimOnComplete, activeFetches, fetchPhase, fetchOutcome, checksStarted,
       manualCheckActive, manualReleaseBefore, manualStatusBefore, manualClaimReady,
       bgClaimState, claimsInCycle,
       hostInst, rev, clientDisposed, clientInst, clientRev,
       retiredInstances, acceptedSeq,
       pollInFlight, pollSnapInst, pollSnapRev, pollSnapSeq,
       actionInFlight, actionSnapInst, actionSnapRev, actionSnapSeq, clientSends,
       verifiedEver, lastCheckOutcome, staleVersionAccepted, bgStoleManualReminder,
       manualDoneWithNotify, postDisposeMutation,
       clientRegressedSameInst, clientRevertedToRetiredInst, clientEmittedAfterDispose
     >>

\* Snooze expires after CHECK_INTERVAL_MS (service.mjs:71: remindAfter <= now())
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
       pending, claimOnComplete, activeFetches, fetchPhase, fetchOutcome, checksStarted,
       cmdLock, writeInFlight, savedSkipped, savedNotified, savedRemindVer,
       savedRemindDue, savedAutomatic,
       manualCheckActive, manualReleaseBefore, manualStatusBefore, manualClaimReady,
       claimsInCycle,
       hostInst, rev, clientDisposed, clientInst, clientRev,
       retiredInstances, acceptedSeq,
       pollInFlight, pollSnapInst, pollSnapRev, pollSnapSeq,
       actionInFlight, actionSnapInst, actionSnapRev, actionSnapSeq, clientSends,
       verifiedEver, lastCheckOutcome, staleVersionAccepted, bgStoleManualReminder,
       manualDoneWithNotify, postDisposeMutation,
       clientRegressedSameInst, clientRevertedToRetiredInst, clientEmittedAfterDispose
     >>

\* Service dispose() starts: sets disposed, clears timer, aborts controller (service.mjs:165-169)
ServiceDisposeStart ==
  /\ mode = "service"
  /\ ~disposed
  /\ disposed' = TRUE
  /\ UNCHANGED <<
       mode, status, release, automatic, skippedVersion, notifiedVersion,
       remindVersion, remindDue, cooldownActive, disposeDone,
       pending, claimOnComplete, activeFetches, fetchPhase, fetchOutcome, checksStarted,
       cmdLock, writeInFlight, savedSkipped, savedNotified, savedRemindVer,
       savedRemindDue, savedAutomatic,
       manualCheckActive, manualReleaseBefore, manualStatusBefore, manualClaimReady,
       bgClaimState, claimsInCycle,
       hostInst, rev, clientDisposed, clientInst, clientRev,
       retiredInstances, acceptedSeq,
       pollInFlight, pollSnapInst, pollSnapRev, pollSnapSeq,
       actionInFlight, actionSnapInst, actionSnapRev, actionSnapSeq, clientSends,
       verifiedEver, lastCheckOutcome, staleVersionAccepted, bgStoleManualReminder,
       manualDoneWithNotify, postDisposeMutation,
       clientRegressedSameInst, clientRevertedToRetiredInst, clientEmittedAfterDispose
     >>

\* Service dispose() resolves ONLY after pending, writes, and commands all settle (L169)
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
       pending, claimOnComplete, activeFetches, fetchPhase, fetchOutcome, checksStarted,
       cmdLock, writeInFlight, savedSkipped, savedNotified, savedRemindVer,
       savedRemindDue, savedAutomatic,
       manualCheckActive, manualReleaseBefore, manualStatusBefore, manualClaimReady,
       bgClaimState, claimsInCycle,
       hostInst, rev, clientDisposed, clientInst, clientRev,
       retiredInstances, acceptedSeq,
       pollInFlight, pollSnapInst, pollSnapRev, pollSnapSeq,
       actionInFlight, actionSnapInst, actionSnapRev, actionSnapSeq, clientSends,
       verifiedEver, lastCheckOutcome, staleVersionAccepted, bgStoleManualReminder,
       manualDoneWithNotify, postDisposeMutation,
       clientRegressedSameInst, clientRevertedToRetiredInst, clientEmittedAfterDispose
     >>

\* ---------------------------------------------------------------------------
\* D03: Host publish/restart + web-updates/client.js concurrent poll/action & accept()
\* ---------------------------------------------------------------------------

\* Host publishes a new revision on the active instance (service.mjs:55)
HostPublishRevision ==
  /\ mode = "client"
  /\ rev < MaxRev
  /\ rev' = rev + 1
  /\ UNCHANGED <<
       mode, status, release, automatic, skippedVersion, notifiedVersion,
       remindVersion, remindDue, cooldownActive, disposed, disposeDone,
       pending, claimOnComplete, activeFetches, fetchPhase, fetchOutcome, checksStarted,
       cmdLock, writeInFlight, savedSkipped, savedNotified, savedRemindVer,
       savedRemindDue, savedAutomatic,
       manualCheckActive, manualReleaseBefore, manualStatusBefore, manualClaimReady,
       bgClaimState, claimsInCycle,
       hostInst, clientDisposed, clientInst, clientRev,
       retiredInstances, acceptedSeq,
       pollInFlight, pollSnapInst, pollSnapRev, pollSnapSeq,
       actionInFlight, actionSnapInst, actionSnapRev, actionSnapSeq, clientSends,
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
       pending, claimOnComplete, activeFetches, fetchPhase, fetchOutcome, checksStarted,
       cmdLock, writeInFlight, savedSkipped, savedNotified, savedRemindVer,
       savedRemindDue, savedAutomatic,
       manualCheckActive, manualReleaseBefore, manualStatusBefore, manualClaimReady,
       bgClaimState, claimsInCycle,
       clientDisposed, clientInst, clientRev,
       retiredInstances, acceptedSeq,
       pollInFlight, pollSnapInst, pollSnapRev, pollSnapSeq,
       actionInFlight, actionSnapInst, actionSnapRev, actionSnapSeq, clientSends,
       verifiedEver, lastCheckOutcome, staleVersionAccepted, bgStoleManualReminder,
       manualDoneWithNotify, postDisposeMutation,
       clientRegressedSameInst, clientRevertedToRetiredInst, clientEmittedAfterDispose
     >>

\* Client poll() sends snapshot request with seq = ++nextRequestSeq (web-updates/client.js:52-70)
ClientPollSend ==
  /\ mode = "client"
  /\ ~clientDisposed
  /\ ~pollInFlight
  /\ clientSends < MaxClientSends
  /\ pollInFlight' = TRUE
  /\ pollSnapInst' = hostInst
  /\ pollSnapRev' = rev
  /\ pollSnapSeq' = clientSends + 1
  /\ clientSends' = clientSends + 1
  /\ UNCHANGED <<
       mode, status, release, automatic, skippedVersion, notifiedVersion,
       remindVersion, remindDue, cooldownActive, disposed, disposeDone,
       pending, claimOnComplete, activeFetches, fetchPhase, fetchOutcome, checksStarted,
       cmdLock, writeInFlight, savedSkipped, savedNotified, savedRemindVer,
       savedRemindDue, savedAutomatic,
       manualCheckActive, manualReleaseBefore, manualStatusBefore, manualClaimReady,
       bgClaimState, claimsInCycle,
       hostInst, rev, clientDisposed, clientInst, clientRev,
       retiredInstances, acceptedSeq,
       actionInFlight, actionSnapInst, actionSnapRev, actionSnapSeq,
       verifiedEver, lastCheckOutcome, staleVersionAccepted, bgStoleManualReminder,
       manualDoneWithNotify, postDisposeMutation,
       clientRegressedSameInst, clientRevertedToRetiredInst, clientEmittedAfterDispose
     >>

\* Client action() sends command request concurrently with poll() (web-updates/client.js:52-66)
ClientActionSend ==
  /\ mode = "client"
  /\ ~clientDisposed
  /\ ~actionInFlight
  /\ clientSends < MaxClientSends
  /\ actionInFlight' = TRUE
  /\ actionSnapInst' = hostInst
  /\ actionSnapRev' = rev
  /\ actionSnapSeq' = clientSends + 1
  /\ clientSends' = clientSends + 1
  /\ UNCHANGED <<
       mode, status, release, automatic, skippedVersion, notifiedVersion,
       remindVersion, remindDue, cooldownActive, disposed, disposeDone,
       pending, claimOnComplete, activeFetches, fetchPhase, fetchOutcome, checksStarted,
       cmdLock, writeInFlight, savedSkipped, savedNotified, savedRemindVer,
       savedRemindDue, savedAutomatic,
       manualCheckActive, manualReleaseBefore, manualStatusBefore, manualClaimReady,
       bgClaimState, claimsInCycle,
       hostInst, rev, clientDisposed, clientInst, clientRev,
       retiredInstances, acceptedSeq,
       pollInFlight, pollSnapInst, pollSnapRev, pollSnapSeq,
       verifiedEver, lastCheckOutcome, staleVersionAccepted, bgStoleManualReminder,
       manualDoneWithNotify, postDisposeMutation,
       clientRegressedSameInst, clientRevertedToRetiredInst, clientEmittedAfterDispose
     >>

\* Client receives response and calls accept(snapshot, seq) -> emit({ snapshot }) (client.js:33-60)
ClientDeliver(slot) ==
  /\ mode = "client"
  /\ slot \in {"poll", "action"}
  /\ (slot = "poll" => pollInFlight)
  /\ (slot = "action" => actionInFlight)
  /\ LET snapInst == IF slot = "poll" THEN pollSnapInst ELSE actionSnapInst
         snapRev == IF slot = "poll" THEN pollSnapRev ELSE actionSnapRev
         snapSeq == IF slot = "poll" THEN pollSnapSeq ELSE actionSnapSeq
         \* Exact translation of accept(snapshot, seq) (client.js:33-50):
         isRetired == snapInst \in retiredInstances
         isDiffInst == clientInst # 0 /\ clientInst # snapInst
         staleDiffInst == isDiffInst /\ snapSeq < acceptedSeq
         sameInstRegress == clientInst = snapInst /\ snapRev < clientRev
         wouldAccept == ~clientDisposed /\ ~isRetired /\ ~staleDiffInst /\ ~sameInstRegress
     IN
     /\ IF slot = "poll" THEN
          /\ pollInFlight' = FALSE
          /\ pollSnapInst' = 0
          /\ pollSnapRev' = 0
          /\ pollSnapSeq' = 0
          /\ UNCHANGED <<actionInFlight, actionSnapInst, actionSnapRev, actionSnapSeq>>
        ELSE
          /\ actionInFlight' = FALSE
          /\ actionSnapInst' = 0
          /\ actionSnapRev' = 0
          /\ actionSnapSeq' = 0
          /\ UNCHANGED <<pollInFlight, pollSnapInst, pollSnapRev, pollSnapSeq>>
     /\ IF ~clientDisposed /\ ~isRetired /\ staleDiffInst THEN
          \* L36-39: out-of-order response from older unretired instance -> retire and reject
          /\ retiredInstances' = retiredInstances \cup {snapInst}
          /\ UNCHANGED <<
               clientInst, clientRev, acceptedSeq,
               clientRegressedSameInst, clientRevertedToRetiredInst, clientEmittedAfterDispose
             >>
        ELSE IF wouldAccept THEN
          /\ clientInst' = snapInst
          /\ clientRev' = snapRev
          /\ retiredInstances' = IF isDiffInst THEN retiredInstances \cup {clientInst} ELSE retiredInstances
          /\ acceptedSeq' = IF isDiffInst \/ snapSeq > acceptedSeq THEN snapSeq ELSE acceptedSeq
          /\ clientRegressedSameInst' =
               (clientRegressedSameInst \/ (clientInst = snapInst /\ snapRev < clientRev))
          /\ clientRevertedToRetiredInst' =
               (clientRevertedToRetiredInst \/ (clientInst > 0 /\ snapInst < clientInst))
          /\ UNCHANGED clientEmittedAfterDispose
        ELSE
          UNCHANGED <<
            clientInst, clientRev, retiredInstances, acceptedSeq,
            clientRegressedSameInst, clientRevertedToRetiredInst, clientEmittedAfterDispose
          >>
  /\ UNCHANGED <<
       mode, status, release, automatic, skippedVersion, notifiedVersion,
       remindVersion, remindDue, cooldownActive, disposed, disposeDone,
       pending, claimOnComplete, activeFetches, fetchPhase, fetchOutcome, checksStarted,
       cmdLock, writeInFlight, savedSkipped, savedNotified, savedRemindVer,
       savedRemindDue, savedAutomatic,
       manualCheckActive, manualReleaseBefore, manualStatusBefore, manualClaimReady,
       bgClaimState, claimsInCycle,
       hostInst, rev, clientDisposed, clientSends,
       verifiedEver, lastCheckOutcome, staleVersionAccepted, bgStoleManualReminder,
       manualDoneWithNotify, postDisposeMutation
     >>

\* Client effect cleanup sets disposed = true and aborts controller (client.js:138)
ClientDispose ==
  /\ mode = "client"
  /\ ~clientDisposed
  /\ clientDisposed' = TRUE
  /\ UNCHANGED <<
       mode, status, release, automatic, skippedVersion, notifiedVersion,
       remindVersion, remindDue, cooldownActive, disposed, disposeDone,
       pending, claimOnComplete, activeFetches, fetchPhase, fetchOutcome, checksStarted,
       cmdLock, writeInFlight, savedSkipped, savedNotified, savedRemindVer,
       savedRemindDue, savedAutomatic,
       manualCheckActive, manualReleaseBefore, manualStatusBefore, manualClaimReady,
       bgClaimState, claimsInCycle,
       hostInst, rev, clientInst, clientRev,
       retiredInstances, acceptedSeq,
       pollInFlight, pollSnapInst, pollSnapRev, pollSnapSeq,
       actionInFlight, actionSnapInst, actionSnapRev, actionSnapSeq, clientSends,
       verifiedEver, lastCheckOutcome, staleVersionAccepted, bgStoleManualReminder,
       manualDoneWithNotify, postDisposeMutation,
       clientRegressedSameInst, clientRevertedToRetiredInst, clientEmittedAfterDispose
     >>

Done ==
  /\ UNCHANGED vars

Next ==
  \/ \E m \in {FALSE, TRUE} : StartCheck(m)
  \/ \E m \in {FALSE, TRUE} : CoalesceCheck(m)
  \/ \E o \in {"v0", "v1", "v2", "not_found", "error"} : FetchComplete(o)
  \/ CheckCommitAndStartPersist
  \/ CheckFinishPersist
  \/ CooldownExpire
  \/ BgObserveNotifyAndQueueClaim
  \/ BgClaimRun
  \/ ManualCheckCooldownStart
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
  /\ claimOnComplete \in BOOLEAN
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
  /\ retiredInstances \subseteq {1, 2}
  /\ acceptedSeq \in 0..MaxClientSends
  /\ pollInFlight \in BOOLEAN
  /\ pollSnapInst \in 0..2
  /\ pollSnapRev \in 0..MaxRev
  /\ pollSnapSeq \in 0..MaxClientSends
  /\ actionInFlight \in BOOLEAN
  /\ actionSnapInst \in 0..2
  /\ actionSnapRev \in 0..MaxRev
  /\ actionSnapSeq \in 0..MaxClientSends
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
