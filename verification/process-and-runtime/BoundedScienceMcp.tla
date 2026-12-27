----------------------- MODULE BoundedScienceMcp ------------------------
(*
 * Formal model of OpenQuantum's bounded concurrency reservation, ownership-safe
 * finally release, and disconnect/signal abort wiring across local scientific
 * MCP servers (STATE_LIFECYCLES.md protocol C04).
 *
 * Covered source code (sync commit recorded in verify-process-and-runtime):
 *   - src/lib/bounded-science-mcp.mjs:85-131
 *       serveScienceTool (1-slot `let active`; sync check + assign at L93-94
 *       before await preparedPythonLaunch/runLocalJsonProcess/observeResult;
 *       finally `if (controller === active) active = undefined` L124; abort
 *       wired to server.onclose, stdin end, SIGTERM, SIGINT L127-130)
 *   - .agents/skills/pairinteraction-rydberg/mcp/server.mjs:31-69
 *       same 1-slot reservation, finally ownership check L62, and disconnect/
 *       signal abort wiring L65-68 (modeled by "shared_1slot")
 *   - .agents/skills/fatqat-workbench/mcp/server.mjs:26-66
 *       2-slot `const active = new Set()`; sync `active.size >= 2` +
 *       `active.add(controller)` at L32-33 before await preparedPythonLaunch /
 *       runLocalJsonProcess; finally `active.delete(controller)` L57;
 *       abortComputations wired to server.onclose, stdin end, SIGTERM/SIGINT L60-65
 *   - .agents/skills/qdmi-device/mcp/server.mjs:18-54
 *       1-slot `let active`; checks `if (active)` at L24 and synchronously
 *       reserves `controller = new AbortController(); active = controller` at
 *       L25-26 BEFORE `await access(python); await access(driverConfiguration)`
 *       at L27; finally checks `if (active === controller)` at L46; wires
 *       `server.onclose`, `process.stdin.once("end", abort)`, and
 *       SIGTERM/SIGINT at L49-52
 *
 * Roles & Bounds:
 *   - Server kind chosen at Init from {"shared_1slot", "fatqat_2slot", "qdmi_1slot"}.
 *   - 3 concurrent callers (c1, c2, c3) to exercise both 1-slot contention and
 *     2-slot full-capacity rejection (plus invalid-input early throws).
 *   - Transport disconnect via client stdin EOF ("stdin_eof", where MCP SDK's
 *     StdioServerTransport does NOT invoke server.onclose) OR OS signal
 *     ("signal_stop", which calls abort + server.close()).
 *
 * Every action maps to one synchronous block between await points or one
 * event/signal callback in the real Node.js MCP servers.
 *)
EXTENDS FiniteSets, Naturals

Callers == {"c1", "c2", "c3"}
ServerKinds == {"shared_1slot", "fatqat_2slot", "qdmi_1slot"}
CallerPcs == {
  "idle",
  "pre_check_await",  \* qdmi-device/mcp/server.mjs:27 await access(...) after slot reservation
  "running",          \* inside preparedPythonLaunch / runLocalJsonProcess / observeResult
  "done_ok",
  "done_rejected",
  "done_aborted"
}
TransportStates == {"open", "stdin_eof", "signal_stop"}

VARIABLES
  serverKind,               \* ServerKinds
  pc,                       \* [Callers -> CallerPcs]
  activeSlot,               \* Callers \cup {"none"} (1-slot `let active`)
  activeSet,                \* SUBSET Callers (2-slot FatQat `new Set()`)
  hasController,            \* [Callers -> BOOLEAN]: whether caller created AbortController
  aborted,                  \* [Callers -> BOOLEAN]: caller's combined signal aborted
  transportState,           \* TransportStates

  \* Ghost safety latches
  foreignSlotReleased,      \* BOOLEAN: finally cleared another running caller's slot
  completedAfterDisconnect  \* BOOLEAN: caller completed normally after transport closed

vars == <<
  serverKind, pc, activeSlot, activeSet, hasController, aborted,
  transportState, foreignSlotReleased, completedAfterDisconnect
>>

Capacity ==
  IF serverKind = "fatqat_2slot" THEN 2 ELSE 1

\* Active in-flight calls that have passed validation and reserved a server slot
\* (including qdmi_1slot's pre-check await after synchronous slot reservation).
RunningCallers ==
  {c \in Callers : pc[c] \in {"pre_check_await", "running"}}

Init ==
  /\ serverKind \in ServerKinds
  /\ pc = [c \in Callers |-> "idle"]
  /\ activeSlot = "none"
  /\ activeSet = {}
  /\ hasController = [c \in Callers |-> FALSE]
  /\ aborted = [c \in Callers |-> FALSE]
  /\ transportState = "open"
  /\ foreignSlotReleased = FALSE
  /\ completedAfterDisconnect = FALSE

\* Helper modeling `finally` ownership release:
\*   - 1-slot servers (bounded-science-mcp.mjs:124, pairinteraction:62, qdmi:46):
\*       `if (controller === active) active = undefined;`
\*     Note: when a caller throws before allocating `controller` (`hasController[c] = FALSE`),
\*     `controller` is `undefined`, so `controller === active` is true ONLY when `active` is
\*     already `undefined` ("none"), never clearing another caller's slot.
\*   - 2-slot FatQat (fatqat-workbench/mcp/server.mjs:57):
\*       `active.delete(controller)` removes only caller `c`'s own AbortController.
ReleaseOwnSlot(c) ==
  IF serverKind = "fatqat_2slot" THEN
    /\ activeSet' = activeSet \ {c}
    /\ foreignSlotReleased' =
         (foreignSlotReleased \/ \E other \in RunningCallers \ {c} : other \in activeSet /\ other \notin (activeSet \ {c}))
    /\ UNCHANGED activeSlot
  ELSE
    LET matchesActive == (hasController[c] /\ activeSlot = c)
        nextActive == IF matchesActive THEN "none" ELSE activeSlot
    IN
    /\ activeSlot' = nextActive
    /\ foreignSlotReleased' =
         (foreignSlotReleased \/ (activeSlot \in (RunningCallers \ {c}) /\ nextActive # activeSlot))
    /\ UNCHANGED activeSet

\* Step 1a: CallToolRequest arrives with invalid arguments (normalize() throws before
\* reserving a slot, then runs `finally`).
\*   - bounded-science-mcp.mjs:90-92,124; pairinteraction:36,62; qdmi:23,46; fatqat:31,57
CallInvalidInput(c) ==
  /\ transportState = "open"
  /\ pc[c] = "idle"
  /\ pc' = [pc EXCEPT ![c] = "done_rejected"]
  /\ ReleaseOwnSlot(c)
  /\ UNCHANGED <<
       serverKind, hasController, aborted,
       transportState, completedAfterDisconnect
     >>

\* Step 1b: CallToolRequest passes normalize() and checks capacity.
\*   - shared_1slot (bounded-science-mcp.mjs:93-94, pairinteraction:37-38):
\*       sync `if (active) throw`; sync `controller = new AbortController(); active = controller`.
\*   - fatqat_2slot (fatqat-workbench/mcp/server.mjs:32-33):
\*       sync `if (active.size >= 2) throw`; sync `active.add(controller)`.
\*   - qdmi_1slot (qdmi-device/mcp/server.mjs:24-27):
\*       sync `if (active) throw`; sync `controller = new AbortController(); active = controller`
\*       BEFORE yielding at `await access(python); await access(driverConfiguration)`.
CallStart(c) ==
  /\ transportState = "open"
  /\ pc[c] = "idle"
  /\ IF serverKind = "shared_1slot" THEN
       IF activeSlot # "none" THEN
         /\ pc' = [pc EXCEPT ![c] = "done_rejected"]
         /\ ReleaseOwnSlot(c)
         /\ UNCHANGED hasController
       ELSE
         /\ activeSlot' = c
         /\ hasController' = [hasController EXCEPT ![c] = TRUE]
         /\ pc' = [pc EXCEPT ![c] = "running"]
         /\ UNCHANGED <<activeSet, foreignSlotReleased>>
     ELSE IF serverKind = "fatqat_2slot" THEN
       IF Cardinality(activeSet) >= 2 THEN
         /\ pc' = [pc EXCEPT ![c] = "done_rejected"]
         /\ ReleaseOwnSlot(c)
         /\ UNCHANGED hasController
       ELSE
         /\ activeSet' = activeSet \cup {c}
         /\ hasController' = [hasController EXCEPT ![c] = TRUE]
         /\ pc' = [pc EXCEPT ![c] = "running"]
         /\ UNCHANGED <<activeSlot, foreignSlotReleased>>
     ELSE
       \* qdmi_1slot: sync check + sync reservation at L24-26, then awaits fs.access() at L27.
       IF activeSlot # "none" THEN
         /\ pc' = [pc EXCEPT ![c] = "done_rejected"]
         /\ ReleaseOwnSlot(c)
         /\ UNCHANGED hasController
       ELSE
         /\ activeSlot' = c
         /\ hasController' = [hasController EXCEPT ![c] = TRUE]
         /\ pc' = [pc EXCEPT ![c] = "pre_check_await"]
         /\ UNCHANGED <<activeSet, foreignSlotReleased>>
  /\ UNCHANGED <<
       serverKind, aborted, transportState, completedAfterDisconnect
     >>

\* Step 2 (qdmi_1slot only, qdmi-device/mcp/server.mjs:27-35):
\* `await access(python); await access(driverConfiguration)` completes or fails.
\* On access failure, throws into catch and releases own slot in `finally`.
\* If already aborted during access(), `runLocalJsonProcess` throws synchronously at
\* `signal?.throwIfAborted()` (local-json-process.mjs:29) and releases own slot in `finally`.
QdmiFinishPreCheck(c, accessOk) ==
  /\ serverKind = "qdmi_1slot"
  /\ pc[c] = "pre_check_await"
  /\ accessOk \in BOOLEAN
  /\ IF ~accessOk THEN
       /\ pc' = [pc EXCEPT ![c] = "done_rejected"]
       /\ ReleaseOwnSlot(c)
     ELSE IF aborted[c] THEN
       /\ pc' = [pc EXCEPT ![c] = "done_aborted"]
       /\ ReleaseOwnSlot(c)
     ELSE
       /\ pc' = [pc EXCEPT ![c] = "running"]
       /\ UNCHANGED <<activeSlot, activeSet, foreignSlotReleased>>
  /\ UNCHANGED <<
       serverKind, hasController, aborted, transportState,
       completedAfterDisconnect
     >>

\* Step 3a: Client closes stdin (EOF disconnect).
\*   - StdioServerTransport (node_modules/@modelcontextprotocol/sdk/dist/esm/server/stdio.js)
\*     does NOT listen to stdin "end", so server.onclose does not fire on EOF.
\*   - All servers (bounded-science-mcp.mjs:129, pairinteraction:67, fatqat:62,
\*     qdmi:51) wire `process.stdin.once("end", abort)` -> aborts active call(s).
TransportStdinEnd ==
  /\ transportState = "open"
  /\ transportState' = "stdin_eof"
  /\ IF serverKind \in {"shared_1slot", "qdmi_1slot"} THEN
       aborted' = [c \in Callers |-> aborted[c] \/ (activeSlot = c)]
     ELSE
       aborted' = [c \in Callers |-> aborted[c] \/ (c \in activeSet)]
  /\ UNCHANGED <<
       serverKind, pc, activeSlot, activeSet, hasController,
       foreignSlotReleased, completedAfterDisconnect
     >>

\* Step 3b: SIGTERM or SIGINT arrives.
\*   - All servers call `abort()` (aborting `active` / `activeSet`) AND `server.close()`,
\*     whose `_onclose()` aborts MCP SDK's per-request `signal` for all in-flight handlers.
SignalStop ==
  /\ transportState # "signal_stop"
  /\ transportState' = "signal_stop"
  /\ aborted' =
       [c \in Callers |->
         aborted[c] \/ (pc[c] \in {"pre_check_await", "running"})]
  /\ UNCHANGED <<
       serverKind, pc, activeSlot, activeSet, hasController,
       foreignSlotReleased, completedAfterDisconnect
     >>

\* Step 4a: Running call finishes normally (or fails validation) and executes `finally`.
\* Note: a call whose signal was already aborted finishes via CallAbortFinish instead.
CallFinishNormal(c) ==
  /\ pc[c] = "running"
  /\ ~aborted[c]
  /\ pc' = [pc EXCEPT ![c] = "done_ok"]
  /\ completedAfterDisconnect' =
       (completedAfterDisconnect \/ transportState # "open")
  /\ ReleaseOwnSlot(c)
  /\ UNCHANGED <<serverKind, hasController, aborted, transportState>>

\* Step 4b: Aborted call observes AbortSignal, rejects out of runLocalJsonProcess/observeResult,
\* and executes `finally`.
CallAbortFinish(c) ==
  /\ pc[c] = "running"
  /\ aborted[c]
  /\ pc' = [pc EXCEPT ![c] = "done_aborted"]
  /\ ReleaseOwnSlot(c)
  /\ UNCHANGED <<
       serverKind, hasController, aborted, transportState,
       completedAfterDisconnect
     >>

Done ==
  /\ \A c \in Callers : pc[c] \in {"idle", "done_ok", "done_rejected", "done_aborted"}
  /\ UNCHANGED vars

Next ==
  \/ \E c \in Callers :
       \/ CallInvalidInput(c)
       \/ CallStart(c)
       \/ \E ok \in BOOLEAN : QdmiFinishPreCheck(c, ok)
       \/ CallFinishNormal(c)
       \/ CallAbortFinish(c)
  \/ TransportStdinEnd
  \/ SignalStop
  \/ Done

Spec == Init /\ [][Next]_vars

\* ---------------------------------------------------------------------------
\* Safety Invariants
\* ---------------------------------------------------------------------------

TypeOK ==
  /\ serverKind \in ServerKinds
  /\ \A c \in Callers : pc[c] \in CallerPcs
  /\ activeSlot \in (Callers \cup {"none"})
  /\ activeSet \subseteq Callers
  /\ \A c \in Callers : hasController[c] \in BOOLEAN
  /\ \A c \in Callers : aborted[c] \in BOOLEAN
  /\ transportState \in TransportStates
  /\ foreignSlotReleased \in BOOLEAN
  /\ completedAfterDisconnect \in BOOLEAN

\* Property 1 (C04): Concurrent active tool executions never exceed the server's
\* slot budget (1 for shared/pairinteraction/qdmi, 2 for FatQat).
BoundedActiveCalls ==
  Cardinality(RunningCallers) <= Capacity

\* Property 2 (C04): Every running worker is currently tracked in the server's
\* active slot structure (no orphaned active controller overwritten by a racer).
ActiveSlotTracksAllRunning ==
  IF serverKind = "fatqat_2slot" THEN
    RunningCallers = activeSet
  ELSE
    \A c \in RunningCallers : activeSlot = c

\* Property 3 (C04): `finally` releases strictly the caller's own slot, never
\* clearing another running caller's active slot.
FinallyReleasesOnlyOwnSlot ==
  ~foreignSlotReleased

\* Property 4 (C04): Transport disconnect (stdin EOF) or termination signal
\* immediately aborts all running calls; no call completes normally after disconnect.
DisconnectAbortsAllActiveCalls ==
  /\ (transportState # "open" => \A c \in RunningCallers : aborted[c])
  /\ ~completedAfterDisconnect

\* Property 5 (C04): Once all calls have completed, rejected, or aborted, zero
\* active slots remain leaked.
ZeroLeakedSlotsWhenQuiescent ==
  (RunningCallers = {}) => (activeSlot = "none" /\ activeSet = {})

=============================================================================
