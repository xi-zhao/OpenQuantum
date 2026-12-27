----------------------- MODULE PreparationPoller ------------------------
(*
 * Formal model of OpenQuantum's Settings page preparation progress poller and
 * DOM lifecycle integration (STATE_LIFECYCLES.md protocol B02).
 *
 * Covered source code (sync commit recorded in verify-settings-ui-and-projection):
 *   - runtime/chatgpt/ui/preparation-poller.mjs:4-42
 *       PreparationPoller (#timer, #reading, #needed, #suspended,
 *       update, setSuspended, #schedule, #poll)
 *   - runtime/chatgpt/ui/app.mjs:29-37, 88-104, 105-136, 437-443, 1101-1107
 *       canPoll (!busy && !settingsSession.pending && !editing),
 *       refresh (updateSnapshot({ action: "snapshot" })), onError,
 *       setSuspended(document.hidden), pagehide/pageshow/visibilitychange,
 *       updateSnapshot calling preparationPoller.update(snapshot) before
 *       checking !result.confirmed across button, credential, and host paths.
 *
 * Roles & Bounds:
 *   - One PreparationPoller instance owned by one settings page.
 *   - Snapshots arrive from UI actions ("button"), credential refreshes
 *     ("credential"), unconfirmed saves ("unconfirmed_save"), host notifications
 *     ("host_notification"), or in-flight poll reads.
 *   - Up to MaxPolls = 2 poll reads initiated per trace.
 *   - Reversible page hide/show (visibilitychange / pageshow) and terminal
 *     pagehide / dispose.
 *
 * Every action maps to one indivisible synchronous block between await points
 * or one browser event callback in preparation-poller.mjs and app.mjs.
 *)
EXTENDS Naturals

CONSTANTS
  MaxPolls      \* Default: 2

EnvStates == {"idle", "preparing", "cancelling"}
SnapshotSources == {"button", "credential", "host_notification", "unconfirmed_save"}
ReadPhases == {"idle", "in_flight", "snap_applied"}
Blockers == {"busy", "pending", "editing"}

VARIABLES
  \* PreparationPoller internal fields (preparation-poller.mjs:5-8)
  needed,                 \* BOOLEAN: this.#needed
  suspended,              \* BOOLEAN: this.#suspended
  reading,                \* BOOLEAN: this.#reading
  timerCount,             \* 0..2: number of active scheduled timers

  \* Settings page environment (app.mjs:17, 29-37)
  disposed,               \* BOOLEAN: terminal pagehide / teardown occurred
  busy,                   \* BOOLEAN: app.mjs busy flag during run()
  sessionPending,         \* BOOLEAN: settingsSession.pending !== null
  editing,                \* BOOLEAN: document.activeElement matches input/textarea

  \* In-flight refresh() tracking (preparation-poller.mjs:37-40, app.mjs:31, 88-93)
  activeReads,            \* 0..2: concurrent refresh() invocations in flight
  readPhase,              \* ReadPhases
  pollsStarted,           \* 0..MaxPolls: total poll reads started

  \* Ghost safety latches
  polledWhileBlocked,     \* BOOLEAN: refresh() started when canPoll() was FALSE
  sharedRequestCancelled, \* BOOLEAN: hide/dispose cancelled an in-flight refresh()
  restartedWhileSuspended,\* BOOLEAN: timer armed while suspended=TRUE
  errorWhileSuspended,    \* BOOLEAN: onError() invoked while suspended=TRUE
  polledAfterDispose,     \* BOOLEAN: refresh() started after disposed=TRUE
  missedHostPolling       \* BOOLEAN: host preparing/cancelling snapshot failed to arm timer

vars == <<
  needed, suspended, reading, timerCount,
  disposed, busy, sessionPending, editing,
  activeReads, readPhase, pollsStarted,
  polledWhileBlocked, sharedRequestCancelled, restartedWhileSuspended,
  errorWhileSuspended, polledAfterDispose, missedHostPolling
>>

\* Exact translation of app.mjs:30 canPoll()
CanPoll == ~busy /\ ~sessionPending /\ ~editing

\* Exact translation of preparation-poller.mjs:26-31 #schedule()
\* clearTimeout(this.#timer); this.#timer = undefined;
\* if (!this.#needed || this.#suspended || this.#reading) return;
\* this.#timer = setTimeout(() => this.#poll(), 1500);
ScheduleTimer(n, s, r) ==
  IF n /\ ~s /\ ~r THEN 1 ELSE 0

Init ==
  /\ needed = FALSE
  /\ suspended \in {FALSE, TRUE}   \* app.mjs:34 setSuspended(document.hidden)
  /\ reading = FALSE
  /\ timerCount = 0
  /\ disposed = FALSE
  /\ busy = FALSE
  /\ sessionPending = FALSE
  /\ editing = FALSE
  /\ activeReads = 0
  /\ readPhase = "idle"
  /\ pollsStarted = 0
  /\ polledWhileBlocked = FALSE
  /\ sharedRequestCancelled = FALSE
  /\ restartedWhileSuspended = FALSE
  /\ errorWhileSuspended = FALSE
  /\ polledAfterDispose = FALSE
  /\ missedHostPolling = FALSE

\* ---------------------------------------------------------------------------
\* 1. Snapshot arrives via updateSnapshot() -> preparationPoller.update(snapshot)
\*    (app.mjs:88-93, 114, 439, 1104; preparation-poller.mjs:16-19)
\*    Includes button saves, credential refreshes, unconfirmed saves (update runs
\*    before throw at app.mjs:91-93), and late host notifications.
\* ---------------------------------------------------------------------------
ReceiveSnapshot(src, envState) ==
  /\ src \in SnapshotSources
  /\ envState \in EnvStates
  /\ (~disposed \/ src = "host_notification")
  /\ LET nextNeeded == envState \in {"preparing", "cancelling"}
         nextTimer == ScheduleTimer(nextNeeded, suspended, reading)
     IN
     /\ needed' = nextNeeded
     /\ timerCount' = nextTimer
     /\ restartedWhileSuspended' = (restartedWhileSuspended \/ (suspended /\ nextTimer > 0))
     /\ missedHostPolling' =
          (missedHostPolling \/
            (src = "host_notification" /\ nextNeeded /\ ~suspended /\ ~reading /\ nextTimer # 1))
  /\ UNCHANGED <<
       suspended, reading, disposed, busy, sessionPending, editing,
       activeReads, readPhase, pollsStarted,
       polledWhileBlocked, sharedRequestCancelled, errorWhileSuspended, polledAfterDispose
     >>

\* ---------------------------------------------------------------------------
\* 2. UI blockers toggle: user edits input, run() sets busy, or pending flips
\*    (app.mjs:30, 107, 130)
\* ---------------------------------------------------------------------------
ToggleBlocker(kind) ==
  /\ ~disposed
  /\ kind \in Blockers
  /\ busy' = IF kind = "busy" THEN ~busy ELSE busy
  /\ sessionPending' = IF kind = "pending" THEN ~sessionPending ELSE sessionPending
  /\ editing' = IF kind = "editing" THEN ~editing ELSE editing
  /\ UNCHANGED <<
       needed, suspended, reading, timerCount, disposed,
       activeReads, readPhase, pollsStarted,
       polledWhileBlocked, sharedRequestCancelled, restartedWhileSuspended,
       errorWhileSuspended, polledAfterDispose, missedHostPolling
     >>

\* ---------------------------------------------------------------------------
\* 3. Reversible visibilitychange / pageshow -> setSuspended(document.hidden)
\*    (app.mjs:36-37; preparation-poller.mjs:21-24)
\*    Stops future timer scheduling without cancelling an in-flight shared read.
\* ---------------------------------------------------------------------------
SetVisibility(hidden) ==
  /\ ~disposed
  /\ hidden \in {TRUE, FALSE}
  /\ suspended # hidden
  /\ LET nextTimer == ScheduleTimer(needed, hidden, reading) IN
     /\ suspended' = hidden
     /\ timerCount' = nextTimer
     /\ restartedWhileSuspended' = (restartedWhileSuspended \/ (hidden /\ nextTimer > 0))
  /\ UNCHANGED <<
       needed, reading, disposed, busy, sessionPending, editing,
       activeReads, readPhase, pollsStarted,
       polledWhileBlocked, sharedRequestCancelled, errorWhileSuspended,
       polledAfterDispose, missedHostPolling
     >>

\* ---------------------------------------------------------------------------
\* 4. Terminal pagehide / dispose -> setSuspended(true)
\*    (app.mjs:35; preparation-poller.mjs:21-24)
\*    Clears pending timer without cancelling an in-flight shared read.
\* ---------------------------------------------------------------------------
DisposePage ==
  /\ ~disposed
  /\ LET nextTimer == ScheduleTimer(needed, TRUE, reading) IN
     /\ disposed' = TRUE
     /\ suspended' = TRUE
     /\ timerCount' = nextTimer
     /\ restartedWhileSuspended' = (restartedWhileSuspended \/ nextTimer > 0)
  /\ UNCHANGED <<
       needed, reading, busy, sessionPending, editing,
       activeReads, readPhase, pollsStarted,
       polledWhileBlocked, sharedRequestCancelled, errorWhileSuspended,
       polledAfterDispose, missedHostPolling
     >>

\* ---------------------------------------------------------------------------
\* 5. Scheduled 1500ms timer fires -> #poll() synchronous prefix
\*    (preparation-poller.mjs:33-38)
\*    L34: this.#timer = undefined;
\*    L35: if (!this.#needed || this.#suspended) return;
\*    L36: if (!this.canPoll()) { this.#schedule(); return; }
\*    L37-38: this.#reading = true; await this.refresh();
\* ---------------------------------------------------------------------------
TimerFire ==
  /\ timerCount > 0
  /\ pollsStarted < MaxPolls
  /\ LET clearedTimer == timerCount - 1 IN
     IF ~needed \/ suspended THEN
       /\ timerCount' = clearedTimer
       /\ UNCHANGED <<
            needed, suspended, reading, disposed, busy, sessionPending, editing,
            activeReads, readPhase, pollsStarted,
            polledWhileBlocked, sharedRequestCancelled, restartedWhileSuspended,
            errorWhileSuspended, polledAfterDispose, missedHostPolling
          >>
     ELSE IF ~CanPoll THEN
       \* Deferred without losing the polling loop: re-arms single timer, starts no read
       LET nextTimer == ScheduleTimer(needed, suspended, reading) IN
       /\ timerCount' = nextTimer
       /\ restartedWhileSuspended' = (restartedWhileSuspended \/ (suspended /\ nextTimer > 0))
       /\ UNCHANGED <<
            needed, suspended, reading, disposed, busy, sessionPending, editing,
            activeReads, readPhase, pollsStarted,
            polledWhileBlocked, sharedRequestCancelled, errorWhileSuspended,
            polledAfterDispose, missedHostPolling
          >>
     ELSE
       /\ timerCount' = clearedTimer
       /\ reading' = TRUE
       /\ activeReads' = activeReads + 1
       /\ readPhase' = "in_flight"
       /\ pollsStarted' = pollsStarted + 1
       /\ polledWhileBlocked' = (polledWhileBlocked \/ ~CanPoll)
       /\ polledAfterDispose' = (polledAfterDispose \/ disposed)
       /\ UNCHANGED <<
            needed, suspended, disposed, busy, sessionPending, editing,
            sharedRequestCancelled, restartedWhileSuspended,
            errorWhileSuspended, missedHostPolling
          >>

\* ---------------------------------------------------------------------------
\* 6. Inside in-flight refresh(): updateSnapshot() delivers snapshot and calls
\*    preparationPoller.update(snapshot) while #reading is still TRUE
\*    (app.mjs:31, 90-91; preparation-poller.mjs:16-19)
\* ---------------------------------------------------------------------------
PollDeliverSnapshot(envState) ==
  /\ readPhase = "in_flight"
  /\ envState \in EnvStates
  /\ LET nextNeeded == envState \in {"preparing", "cancelling"}
         nextTimer == ScheduleTimer(nextNeeded, suspended, reading)
     IN
     /\ needed' = nextNeeded
     /\ timerCount' = nextTimer
     /\ readPhase' = "snap_applied"
     /\ restartedWhileSuspended' = (restartedWhileSuspended \/ (suspended /\ nextTimer > 0))
  /\ UNCHANGED <<
       suspended, reading, disposed, busy, sessionPending, editing,
       activeReads, pollsStarted,
       polledWhileBlocked, sharedRequestCancelled, errorWhileSuspended,
       polledAfterDispose, missedHostPolling
     >>

\* ---------------------------------------------------------------------------
\* 7. In-flight refresh() resolves -> finally { #reading = false; #schedule(); }
\*    (preparation-poller.mjs:40)
\* ---------------------------------------------------------------------------
PollFinishOk ==
  /\ readPhase = "snap_applied"
  /\ LET nextTimer == ScheduleTimer(needed, suspended, FALSE) IN
     /\ reading' = FALSE
     /\ activeReads' = activeReads - 1
     /\ readPhase' = "idle"
     /\ timerCount' = nextTimer
     /\ restartedWhileSuspended' = (restartedWhileSuspended \/ (suspended /\ nextTimer > 0))
  /\ UNCHANGED <<
       needed, suspended, disposed, busy, sessionPending, editing,
       pollsStarted,
       polledWhileBlocked, sharedRequestCancelled, errorWhileSuspended,
       polledAfterDispose, missedHostPolling
     >>

\* ---------------------------------------------------------------------------
\* 8. In-flight refresh() rejects -> catch { if (!#suspended) onError(); }
\*    finally { #reading = false; #schedule(); }
\*    (preparation-poller.mjs:39-40)
\* ---------------------------------------------------------------------------
PollFinishError ==
  /\ readPhase = "in_flight"
  /\ LET reportedError == ~suspended
         nextTimer == ScheduleTimer(needed, suspended, FALSE)
     IN
     /\ reading' = FALSE
     /\ activeReads' = activeReads - 1
     /\ readPhase' = "idle"
     /\ timerCount' = nextTimer
     /\ errorWhileSuspended' = (errorWhileSuspended \/ (reportedError /\ suspended))
     /\ restartedWhileSuspended' = (restartedWhileSuspended \/ (suspended /\ nextTimer > 0))
  /\ UNCHANGED <<
       needed, suspended, disposed, busy, sessionPending, editing,
       pollsStarted,
       polledWhileBlocked, sharedRequestCancelled,
       polledAfterDispose, missedHostPolling
     >>

Done ==
  /\ disposed
  /\ activeReads = 0
  /\ timerCount = 0
  /\ UNCHANGED vars

Next ==
  \/ \E src \in SnapshotSources, env \in EnvStates : ReceiveSnapshot(src, env)
  \/ \E kind \in Blockers : ToggleBlocker(kind)
  \/ \E hidden \in {TRUE, FALSE} : SetVisibility(hidden)
  \/ DisposePage
  \/ TimerFire
  \/ \E env \in EnvStates : PollDeliverSnapshot(env)
  \/ PollFinishOk
  \/ PollFinishError
  \/ Done

Spec == Init /\ [][Next]_vars

\* ---------------------------------------------------------------------------
\* Safety Invariants
\* ---------------------------------------------------------------------------

TypeOK ==
  /\ needed \in BOOLEAN
  /\ suspended \in BOOLEAN
  /\ reading \in BOOLEAN
  /\ timerCount \in 0..2
  /\ disposed \in BOOLEAN
  /\ busy \in BOOLEAN
  /\ sessionPending \in BOOLEAN
  /\ editing \in BOOLEAN
  /\ activeReads \in 0..2
  /\ readPhase \in ReadPhases
  /\ pollsStarted \in 0..MaxPolls
  /\ polledWhileBlocked \in BOOLEAN
  /\ sharedRequestCancelled \in BOOLEAN
  /\ restartedWhileSuspended \in BOOLEAN
  /\ errorWhileSuspended \in BOOLEAN
  /\ polledAfterDispose \in BOOLEAN
  /\ missedHostPolling \in BOOLEAN

\* Property 1 (B02): At most one poll read is in flight at any time, and no timer is armed while reading.
SingleInFlightRead ==
  activeReads <= 1 /\ (reading <=> activeReads = 1) /\ (reading => timerCount = 0)

\* Property 2 (B02): At most one polling timer is scheduled at any time.
SingleTimer ==
  timerCount <= 1

\* Property 3 (B02): Any preparing/cancelling snapshot (including host notifications) arms polling when active and idle;
\* an idle/completed snapshot disarms polling.
NeededSnapshotDrivesPolling ==
  /\ ((needed /\ ~suspended /\ ~reading) => timerCount = 1)
  /\ (~needed => timerCount = 0)
  /\ ~missedHostPolling

\* Property 4 (B02): Editing, busy commands, or pending settings writes suppress poll reads without breaking scheduling.
BlockedStateSuppressesPollRead ==
  ~polledWhileBlocked

\* Property 5 (B02): Hiding the page stops future scheduling without cancelling an in-flight shared settings request.
HidePausesWithoutCancellingRequest ==
  ~sharedRequestCancelled /\ (suspended => timerCount = 0)

\* Property 6 (B02): A late response or error arriving after page hide never restarts the polling loop or fires onError.
LateResponseAfterHideNeverRestarts ==
  ~restartedWhileSuspended /\ ~errorWhileSuspended

\* Property 7 (B02): Disposing the page stops polling cleanly with no armed timer and no post-dispose reads.
DisposeStopsCleanly ==
  disposed => (suspended /\ timerCount = 0 /\ ~polledAfterDispose)

=============================================================================
