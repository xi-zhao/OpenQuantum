--------------------- MODULE ProbeAndSiteLifecycle ------------------------
(*
 * Formal model of OpenQuantum's host/CDP probe request-ID correlation &
 * disconnect cleanup (G01) and marketing site copy feedback timer, animation
 * moving Set, and prefers-reduced-motion observer/animation handling (G02).
 *
 * Covered source code (sync commit recorded in verify-learning-and-probes):
 *   - G01 (three probe transports):
 *     - scripts/probe-codex-host.mjs:8-52
 *         probeHostPlugin: pending Map, hostError latch (L14-18), fail()
 *         rejecting all pending + clearing timers via wrapped reject (L15, L38),
 *         call() rejecting immediately on hostError (L35), timeout deleting
 *         pending entry (L37).
 *     - scripts/verify-codex-plugin-host.mjs:20-77
 *         skills(): pending Map (L23), line handler deleting id + clearTimeout
 *         (L24-29), call() timeout rejecting WITHOUT pending.delete(id) (L32),
 *         NO child exit/error listener wired to reject pending on disconnect!
 *     - scripts/lib/desktop-settings-smoke.mjs:9-30, 89-94
 *         verifyDesktopSettingsScrolling(): pending Map (L10), message handler
 *         deleting id + clearTimeout (L12-18), fail() on socket error/close
 *         clearing pending WITHOUT recording a disconnected latch (L19-23),
 *         command() sending on an already-closed WHATWG WebSocket without
 *         throwing (Node 24 readyState === 3) -> new entry hangs until 15s timeout!
 *   - G02:
 *     - site/main.mjs:9, 39-59, 72-128
 *         Copy button async clipboard + uncancelled 2400ms setTimeout (L39-59);
 *         moving Set animation cleanup via animation.finished.then/catch (L72-79);
 *         IntersectionObserver scoped inside `if (!reduceMotion.matches)` (L81-101)
 *         so reduceMotion change listener (L123-128) cancels moving animations
 *         and clears hero transform, but NEVER calls observer.disconnect().
 *         Note: STATE_LIFECYCLES.md G02 documents non-rebuild on reduceMotion
 *         true -> false (when page loaded with reduceMotion=true) as intentional.
 *
 * Roles & Bounds:
 *   - Branching at Init via `mode \in {"g01_probe_host", "g01_verify_host",
 *     "g01_settings_smoke", "g02_site_ui"}`:
 *     - Each G01 mode models 2 request IDs (1, 2) with response, error,
 *       timeout, and host disconnect (both mid-flight and before a new call).
 *     - g02_site_ui models up to 2 clicks on a copy button, up to 2 animations
 *       in `moving` Set, an IntersectionObserver, and up to MaxRmFlips = 2
 *       reduceMotion preference toggles (starting from either FALSE or TRUE).
 *
 * Every action maps to one synchronous block or event handler in the real code.
 *)
EXTENDS Naturals

CONSTANTS
  MaxRmFlips  \* Default: 2

Modes == {"g01_probe_host", "g01_verify_host", "g01_settings_smoke", "g02_site_ui"}
G01Modes == {"g01_probe_host", "g01_verify_host", "g01_settings_smoke"}
ReqIds == {1, 2}
ReqStates == {
  "idle", "pending", "resolved", "rejected_err", "rejected_timeout", "rejected_disconnect"
}
Clicks == {1, 2}
Anims == {1, 2}
AnimStates == {"idle", "running", "cancelling", "done"}

VARIABLES
  mode,

  \* G01: host/CDP probe request-ID correlation & disconnect state
  hostAlive,            \* BOOLEAN: child process or WebSocket currently open
  hostErrorLatched,     \* BOOLEAN: fail() recorded a persistent hostError flag
  reqState,             \* [ReqIds -> ReqStates]
  inPendingMap,         \* [ReqIds -> BOOLEAN]: pending.has(id)
  timerActive,          \* [ReqIds -> BOOLEAN]: setTimeout handle live

  \* G02: site/main.mjs copy timer, animation moving Set & reduceMotion
  copyClicks,           \* 0..2: number of copy clicks performed
  copyTimerActive,      \* [Clicks -> BOOLEAN]: active 2400ms timer per click
  copyDomState,         \* {"idle", "done", "selected"}: button.dataset.state
  rmMatches,            \* BOOLEAN: reduceMotion.matches
  rmFlips,              \* 0..MaxRmFlips: number of preference change events
  obsConnected,         \* BOOLEAN: IntersectionObserver currently observing
  animState,            \* [Anims -> AnimStates]
  animInMoving,         \* [Anims -> BOOLEAN]: moving.has(animation)

  \* Ghost safety latches
  disconnectLeftInFlight,    \* BOOLEAN: host disconnect left an already-pending request hanging
  postDisconnectCallHung,    \* BOOLEAN: call() after host disconnect registered a hanging pending entry
  copyTruncatedByStaleTimer, \* BOOLEAN: click 1 timer cleared feedback while click 2 timer live
  animStartedWhileRm         \* BOOLEAN: element.animate called while reduceMotion.matches=TRUE

vars == <<
  mode,
  hostAlive, hostErrorLatched, reqState, inPendingMap, timerActive,
  copyClicks, copyTimerActive, copyDomState, rmMatches, rmFlips,
  obsConnected, animState, animInMoving,
  disconnectLeftInFlight, postDisconnectCallHung,
  copyTruncatedByStaleTimer, animStartedWhileRm
>>

Init ==
  /\ mode \in Modes
  /\ hostAlive = TRUE
  /\ hostErrorLatched = FALSE
  /\ reqState = [id \in ReqIds |-> "idle"]
  /\ inPendingMap = [id \in ReqIds |-> FALSE]
  /\ timerActive = [id \in ReqIds |-> FALSE]
  /\ copyClicks = 0
  /\ copyTimerActive = [c \in Clicks |-> FALSE]
  /\ copyDomState = "idle"
  /\ rmMatches \in IF mode = "g02_site_ui" THEN {FALSE, TRUE} ELSE {FALSE}
  /\ rmFlips = 0
  \* site/main.mjs:81-101: observer created only when !reduceMotion.matches at load
  /\ obsConnected = (mode = "g02_site_ui" /\ ~rmMatches)
  /\ animState = [a \in Anims |-> "idle"]
  /\ animInMoving = [a \in Anims |-> FALSE]
  /\ disconnectLeftInFlight = FALSE
  /\ postDisconnectCallHung = FALSE
  /\ copyTruncatedByStaleTimer = FALSE
  /\ animStartedWhileRm = FALSE

\* ===========================================================================
\* PART 1: G01 Host / CDP Probes
\*         probe-codex-host.mjs, verify-codex-plugin-host.mjs, desktop-settings-smoke.mjs
\* ===========================================================================

\* Send RPC request with fresh serial id (id = 1, then id = 2):
\*   - probe-codex-host.mjs:34-40 checks `if (hostError) return reject(hostError)`
\*   - verify-codex-plugin-host.mjs:30-34 & desktop-settings-smoke.mjs:24-28 have
\*     NO disconnect check; sending after close registers a hanging pending entry!
ProbeSend(id) ==
  /\ mode \in G01Modes
  /\ id \in ReqIds
  /\ reqState[id] = "idle"
  /\ (id = 2 => reqState[1] # "idle")
  /\ IF mode = "g01_probe_host" /\ hostErrorLatched THEN
       /\ reqState' = [reqState EXCEPT ![id] = "rejected_disconnect"]
       /\ UNCHANGED <<inPendingMap, timerActive, postDisconnectCallHung>>
     ELSE
       /\ reqState' = [reqState EXCEPT ![id] = "pending"]
       /\ inPendingMap' = [inPendingMap EXCEPT ![id] = TRUE]
       /\ timerActive' = [timerActive EXCEPT ![id] = TRUE]
       /\ postDisconnectCallHung' = (postDisconnectCallHung \/ ~hostAlive)
  /\ UNCHANGED <<
       mode, hostAlive, hostErrorLatched,
       copyClicks, copyTimerActive, copyDomState, rmMatches, rmFlips,
       obsConnected, animState, animInMoving,
       disconnectLeftInFlight, copyTruncatedByStaleTimer, animStartedWhileRm
     >>

\* Response or RPC error arrives for a pending request while host is alive:
\*   - probe-codex-host.mjs:25-32,38 / verify-codex-plugin-host.mjs:24-29 /
\*     desktop-settings-smoke.mjs:12-18 all delete id from pending & clearTimeout.
ProbeReply(id, isErr) ==
  /\ mode \in G01Modes
  /\ id \in ReqIds
  /\ isErr \in {TRUE, FALSE}
  /\ hostAlive
  /\ reqState[id] = "pending"
  /\ inPendingMap[id]
  /\ reqState' = [reqState EXCEPT ![id] = IF isErr THEN "rejected_err" ELSE "resolved"]
  /\ inPendingMap' = [inPendingMap EXCEPT ![id] = FALSE]
  /\ timerActive' = [timerActive EXCEPT ![id] = FALSE]
  /\ UNCHANGED <<
       mode, hostAlive, hostErrorLatched,
       copyClicks, copyTimerActive, copyDomState, rmMatches, rmFlips,
       obsConnected, animState, animInMoving,
       disconnectLeftInFlight, postDisconnectCallHung,
       copyTruncatedByStaleTimer, animStartedWhileRm
     >>

\* Timeout fires for a pending request:
\*   - probe-codex-host.mjs:37 & desktop-settings-smoke.mjs:26 delete id from pending.
\*   - verify-codex-plugin-host.mjs:32 calls reject() WITHOUT pending.delete(id)!
ProbeTimeout(id) ==
  /\ mode \in G01Modes
  /\ id \in ReqIds
  /\ reqState[id] = "pending"
  /\ timerActive[id]
  /\ reqState' = [reqState EXCEPT ![id] = "rejected_timeout"]
  /\ timerActive' = [timerActive EXCEPT ![id] = FALSE]
  /\ IF mode = "g01_verify_host" THEN
       \* REAL BUG at verify-codex-plugin-host.mjs:32: timeout omits pending.delete(id)
       UNCHANGED inPendingMap
     ELSE
       inPendingMap' = [inPendingMap EXCEPT ![id] = FALSE]
  /\ UNCHANGED <<
       mode, hostAlive, hostErrorLatched,
       copyClicks, copyTimerActive, copyDomState, rmMatches, rmFlips,
       obsConnected, animState, animInMoving,
       disconnectLeftInFlight, postDisconnectCallHung,
       copyTruncatedByStaleTimer, animStartedWhileRm
     >>

\* Host process exits / errors OR WebSocket closes / errors:
\*   - probe-codex-host.mjs:15-18: latches hostError, rejects all pending, clears timers & map.
\*   - verify-codex-plugin-host.mjs:20-34: NO exit/error handler -> pending stays hanging!
\*   - desktop-settings-smoke.mjs:19-23: rejects current pending & clears map, NO hostError latch!
ProbeHostDisconnect ==
  /\ mode \in G01Modes
  /\ hostAlive
  /\ hostAlive' = FALSE
  /\ CASE mode = "g01_probe_host" ->
            /\ hostErrorLatched' = TRUE
            /\ reqState' = [id \in ReqIds |-> IF reqState[id] = "pending" THEN "rejected_disconnect" ELSE reqState[id]]
            /\ inPendingMap' = [id \in ReqIds |-> FALSE]
            /\ timerActive' = [id \in ReqIds |-> FALSE]
            /\ UNCHANGED disconnectLeftInFlight
       [] mode = "g01_verify_host" ->
            \* REAL BUG at verify-codex-plugin-host.mjs:20-34: no disconnect listener
            /\ disconnectLeftInFlight' = (disconnectLeftInFlight \/ (\E id \in ReqIds : reqState[id] = "pending"))
            /\ UNCHANGED <<hostErrorLatched, reqState, inPendingMap, timerActive>>
       [] mode = "g01_settings_smoke" ->
            \* Clears current pending, but omits hostError latch (desktop-settings-smoke.mjs:19-23)
            /\ reqState' = [id \in ReqIds |-> IF reqState[id] = "pending" THEN "rejected_disconnect" ELSE reqState[id]]
            /\ inPendingMap' = [id \in ReqIds |-> FALSE]
            /\ timerActive' = [id \in ReqIds |-> FALSE]
            /\ UNCHANGED <<hostErrorLatched, disconnectLeftInFlight>>
  /\ UNCHANGED <<
       mode,
       copyClicks, copyTimerActive, copyDomState, rmMatches, rmFlips,
       obsConnected, animState, animInMoving,
       postDisconnectCallHung, copyTruncatedByStaleTimer, animStartedWhileRm
     >>

\* ===========================================================================
\* PART 2: G02 site/main.mjs Copy Feedback Timer, Animations & reduceMotion
\* ===========================================================================

\* site/main.mjs:44-58: click copy button -> async writeText -> sets dataset.state
\* and schedules a fresh 2400ms timer WITHOUT clearing any previous timer!
SiteCopyClick(copied) ==
  /\ mode = "g02_site_ui"
  /\ copied \in {TRUE, FALSE}
  /\ copyClicks < 2
  /\ LET c == copyClicks + 1 IN
     /\ copyClicks' = c
     /\ copyDomState' = IF copied THEN "done" ELSE "selected"
     /\ copyTimerActive' = [copyTimerActive EXCEPT ![c] = TRUE]
  /\ UNCHANGED <<
       mode, hostAlive, hostErrorLatched, reqState, inPendingMap, timerActive,
       rmMatches, rmFlips, obsConnected, animState, animInMoving,
       disconnectLeftInFlight, postDisconnectCallHung,
       copyTruncatedByStaleTimer, animStartedWhileRm
     >>

\* site/main.mjs:57: 2400ms timer fires -> clears dataset.state & restores label
\* unconditionally, even if a newer click's timer is still active!
SiteCopyTimerFire(c) ==
  /\ mode = "g02_site_ui"
  /\ c \in Clicks
  /\ copyTimerActive[c]
  /\ copyTimerActive' = [copyTimerActive EXCEPT ![c] = FALSE]
  /\ copyDomState' = "idle"
  /\ copyTruncatedByStaleTimer' =
       (copyTruncatedByStaleTimer \/ (c = 1 /\ copyClicks = 2 /\ copyTimerActive[2]))
  /\ UNCHANGED <<
       mode, hostAlive, hostErrorLatched, reqState, inPendingMap, timerActive,
       copyClicks, rmMatches, rmFlips, obsConnected, animState, animInMoving,
       disconnectLeftInFlight, postDisconnectCallHung,
       animStartedWhileRm
     >>

\* site/main.mjs:73-78: move() creates animation only if !reduceMotion.matches
\* and adds it to moving Set.
SiteStartAnimation(a) ==
  /\ mode = "g02_site_ui"
  /\ a \in Anims
  /\ animState[a] = "idle"
  /\ IF rmMatches THEN
       \* L74: `if (!element?.animate || reduceMotion.matches) return;`
       UNCHANGED <<animState, animInMoving, animStartedWhileRm>>
     ELSE
       /\ animState' = [animState EXCEPT ![a] = "running"]
       /\ animInMoving' = [animInMoving EXCEPT ![a] = TRUE]
       /\ animStartedWhileRm' = (animStartedWhileRm \/ rmMatches)
  /\ UNCHANGED <<
       mode, hostAlive, hostErrorLatched, reqState, inPendingMap, timerActive,
       copyClicks, copyTimerActive, copyDomState, rmMatches, rmFlips, obsConnected,
       disconnectLeftInFlight, postDisconnectCallHung, copyTruncatedByStaleTimer
     >>

\* site/main.mjs:77: animation.finished resolves (natural completion) or rejects
\* (after animation.cancel()) -> moving.delete(animation).
SiteAnimationSettle(a) ==
  /\ mode = "g02_site_ui"
  /\ a \in Anims
  /\ animState[a] \in {"running", "cancelling"}
  /\ animState' = [animState EXCEPT ![a] = "done"]
  /\ animInMoving' = [animInMoving EXCEPT ![a] = FALSE]
  /\ UNCHANGED <<
       mode, hostAlive, hostErrorLatched, reqState, inPendingMap, timerActive,
       copyClicks, copyTimerActive, copyDomState, rmMatches, rmFlips, obsConnected,
       disconnectLeftInFlight, postDisconnectCallHung,
       copyTruncatedByStaleTimer, animStartedWhileRm
     >>

\* site/main.mjs:123-128: reduceMotion change event.
\*   - When event.matches = TRUE: cancels every animation in moving Set (L125)
\*     and clears hero-field transform; DOES NOT call observer.disconnect() because
\*     `const observer` (L88) is block-scoped inside L81-121!
\*   - When event.matches = FALSE: returns immediately (L124); intentionally does
\*     not rebuild observer when initially loaded with reduceMotion=TRUE.
SiteReduceMotionToggle ==
  /\ mode = "g02_site_ui"
  /\ rmFlips < MaxRmFlips
  /\ rmFlips' = rmFlips + 1
  /\ rmMatches' = ~rmMatches
  /\ IF ~rmMatches THEN
       \* FALSE -> TRUE: cancel all running animations in moving Set; observer stays connected!
       animState' = [a \in Anims |-> IF animState[a] = "running" THEN "cancelling" ELSE animState[a]]
     ELSE
       UNCHANGED animState
  /\ UNCHANGED <<
       mode, hostAlive, hostErrorLatched, reqState, inPendingMap, timerActive,
       copyClicks, copyTimerActive, copyDomState, obsConnected, animInMoving,
       disconnectLeftInFlight, postDisconnectCallHung,
       copyTruncatedByStaleTimer, animStartedWhileRm
     >>

Done ==
  /\ IF mode \in G01Modes THEN
       \A id \in ReqIds : reqState[id] # "pending"
     ELSE
       /\ (\A c \in Clicks : ~copyTimerActive[c])
       /\ (\A a \in Anims : animState[a] \in {"idle", "done"})
  /\ UNCHANGED vars

Next ==
  \/ \E id \in ReqIds : ProbeSend(id)
  \/ \E id \in ReqIds, e \in {TRUE, FALSE} : ProbeReply(id, e)
  \/ \E id \in ReqIds : ProbeTimeout(id)
  \/ ProbeHostDisconnect
  \/ \E ok \in {TRUE, FALSE} : SiteCopyClick(ok)
  \/ \E c \in Clicks : SiteCopyTimerFire(c)
  \/ \E a \in Anims : SiteStartAnimation(a) \/ SiteAnimationSettle(a)
  \/ SiteReduceMotionToggle
  \/ Done

Spec == Init /\ [][Next]_vars

\* ---------------------------------------------------------------------------
\* Safety Invariants
\* ---------------------------------------------------------------------------

TypeOK ==
  /\ mode \in Modes
  /\ hostAlive \in BOOLEAN
  /\ hostErrorLatched \in BOOLEAN
  /\ \A id \in ReqIds :
       /\ reqState[id] \in ReqStates
       /\ inPendingMap[id] \in BOOLEAN
       /\ timerActive[id] \in BOOLEAN
  /\ copyClicks \in 0..2
  /\ \A c \in Clicks : copyTimerActive[c] \in BOOLEAN
  /\ copyDomState \in {"idle", "done", "selected"}
  /\ rmMatches \in BOOLEAN
  /\ rmFlips \in 0..MaxRmFlips
  /\ obsConnected \in BOOLEAN
  /\ \A a \in Anims : animState[a] \in AnimStates /\ animInMoving[a] \in BOOLEAN
  /\ disconnectLeftInFlight \in BOOLEAN
  /\ postDisconnectCallHung \in BOOLEAN
  /\ copyTruncatedByStaleTimer \in BOOLEAN
  /\ animStartedWhileRm \in BOOLEAN

\* Property 1 (G01): Matched response or RPC error clears both pending entry and timer.
ResponseClearsPendingAndTimer ==
  \A id \in ReqIds :
    reqState[id] \in {"resolved", "rejected_err"} => (~inPendingMap[id] /\ ~timerActive[id])

\* Property 2 (G01): Timeout clears both pending entry and timer.
\* (EXPOSES REAL BUG in scripts/verify-codex-plugin-host.mjs:32: timeout rejects without pending.delete(id).)
TimeoutClearsPendingAndTimer ==
  \A id \in ReqIds :
    reqState[id] = "rejected_timeout" => (~inPendingMap[id] /\ ~timerActive[id])

\* Property 3 (G01): Host disconnect immediately rejects every already in-flight pending request.
\* (EXPOSES REAL BUG in scripts/verify-codex-plugin-host.mjs:20-34: missing child exit/error listener.)
HostDisconnectRejectsPending ==
  ~disconnectLeftInFlight

\* Property 4 (G01): Requests issued after host disconnect reject immediately without hanging in pending.
\* (EXPOSES REAL BUGS in scripts/lib/desktop-settings-smoke.mjs:19-28 [no disconnected latch; Node 24
\*  WebSocket.send on CLOSED does not throw] and scripts/verify-codex-plugin-host.mjs:30-34.)
PostDisconnectCallRejectsImmediately ==
  ~postDisconnectCallHung

\* Property 4 (G02): Every finished or cancelled animation is removed from the moving Set.
AnimationSetDrainsAfterFinishOrCancel ==
  \A a \in Anims : animState[a] = "done" => ~animInMoving[a]

\* Property 5 (G02): move() never starts an animation while prefers-reduced-motion is active.
NoAnimationStartedWhileReducedMotion ==
  ~animStartedWhileRm

\* Property 6 (G02): Enabling prefers-reduced-motion cancels all active animations in moving Set.
ReduceMotionCancelsActiveAnimations ==
  rmMatches => \A a \in Anims : animState[a] # "running"

\* Property 7 (G02): Repeated copy click feedback is not truncated early by a stale prior timer.
\* (EXPOSES REAL BUG in site/main.mjs:57: setTimeout handle is never cleared on repeated clicks.)
CopyFeedbackNotTruncatedByStaleTimer ==
  ~copyTruncatedByStaleTimer

\* Property 8 (G02): Enabling prefers-reduced-motion disconnects the IntersectionObserver.
\* (EXPOSES REAL DISCREPANCY/BUG in site/main.mjs:81-101, 123-128: `const observer` is block-scoped
\*  and never disconnected in the reduceMotion change listener; note true->false non-rebuild when
\*  loaded with reduceMotion=true is intentional and satisfies this invariant.)
ReduceMotionDisconnectsObserver ==
  rmMatches => ~obsConnected

=============================================================================
