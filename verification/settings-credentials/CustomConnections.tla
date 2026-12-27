----------------------- MODULE CustomConnections ------------------------
(*
 * Formal model of OpenQuantum's custom MCP connection lifecycle (B03) and
 * bounded short-lived MCP connections with contract/instance/enabled checks
 * (B04).
 *
 * Covered source code (sync commit recorded in verify-settings-credentials):
 *   - src/settings/codex/application.mjs:332-395
 *       Settings.command (connection.add/update/set/tool.set/remove),
 *       Settings.inventory (contract-change auto-disable under withLock)
 *   - src/settings/codex/connections.mjs:25-111
 *       Connections (bounded active<=2, connect under withLock, probeConnection,
 *       callConnection with contract/instance/enabled re-check, closeClient)
 *
 * Roles & Bounds:
 *   - 1 custom MCP connection whose destination may be updated (bumping
 *     instance 1 -> 2, clearing token, disabling connection and tools),
 *     re-configured, enabled/disabled (up to MaxToggles = 2), or removed.
 *   - 1 remote contract drift event + 1 inventory probe (matching or drifted).
 *   - 3 concurrent MCP callers (k1, k2, k3) competing for Connections.bounded's
 *     2-slot capacity (active <= 2).
 *
 * Every action maps to one indivisible synchronous block or withLock()
 * critical section in application.mjs / connections.mjs.
 *)
EXTENDS Naturals

CONSTANTS
  MaxToggles    \* Default: 2

Callers == {"k1", "k2", "k3"}
CallPcs == {"idle", "admitted", "connected", "running", "done"}

VARIABLES
  \* Custom MCP connection state (settings.json under withLock)
  connExists,         \* BOOLEAN
  connInst,           \* 0..2: 1 initial, 2 after destination update, 0 if removed
  connEnabled,        \* BOOLEAN
  connCredConfigured, \* BOOLEAN: token present in credential store
  connCredInst,       \* 0..2: connection instance for which the token was stored
  connToolEnabled,    \* BOOLEAN: saved tool.enabled flag
  connContractOk,     \* BOOLEAN: remote MCP server tool contract matches saved schema
  toggles,            \* 0..MaxToggles: bound on enable/disable flips
  probed,             \* BOOLEAN: probeConnection -> Settings.inventory ran

  \* Connections.bounded + callConnection state (connections.mjs:25-109)
  activeCount,        \* 0..3: Connections.active (must stay <= 2)
  callPc,             \* [Callers -> CallPcs]
  callSnapInst,       \* [Callers -> 0..2]
  callTokenInst,      \* [Callers -> 0..2]

  \* Ghost safety latches
  crossInstanceTokenRead,   \* BOOLEAN: connect() read token belonging to a different instance
  removedWhileActiveOrCred, \* BOOLEAN: connection.remove deleted enabled or token-holding connection
  callRanInvalid,           \* BOOLEAN: callTool ran with stale instance, drifted contract, or disabled state
  driftedToolKeptEnabled    \* BOOLEAN: inventory kept tool enabled after contract changed

vars == <<
  connExists, connInst, connEnabled, connCredConfigured, connCredInst,
  connToolEnabled, connContractOk, toggles, probed,
  activeCount, callPc, callSnapInst, callTokenInst,
  crossInstanceTokenRead, removedWhileActiveOrCred, callRanInvalid,
  driftedToolKeptEnabled
>>

Init ==
  /\ connExists = TRUE
  /\ connInst = 1
  /\ connEnabled = TRUE
  /\ connCredConfigured = TRUE
  /\ connCredInst = 1
  /\ connToolEnabled = TRUE
  /\ connContractOk = TRUE
  /\ toggles = 0
  /\ probed = FALSE
  /\ activeCount = 0
  /\ callPc = [k \in Callers |-> "idle"]
  /\ callSnapInst = [k \in Callers |-> 0]
  /\ callTokenInst = [k \in Callers |-> 0]
  /\ crossInstanceTokenRead = FALSE
  /\ removedWhileActiveOrCred = FALSE
  /\ callRanInvalid = FALSE
  /\ driftedToolKeptEnabled = FALSE

\* ---------------------------------------------------------------------------
\* 1. Custom MCP connection lifecycle (B03: application.mjs:332-395)
\* ---------------------------------------------------------------------------

\* L337-351: connection.update changes destination under withLock -> removes old token,
\* bumps instance to 2, resets enabled=FALSE and tools=[] (connToolEnabled=FALSE).
ConnectionUpdateDestination ==
  /\ connExists
  /\ connInst = 1
  /\ connInst' = 2
  /\ connEnabled' = FALSE
  /\ connCredConfigured' = FALSE
  /\ connCredInst' = 0
  /\ connToolEnabled' = FALSE
  /\ UNCHANGED <<
       connExists, connContractOk, toggles, probed,
       activeCount, callPc, callSnapInst, callTokenInst,
       crossInstanceTokenRead, removedWhileActiveOrCred, callRanInvalid,
       driftedToolKeptEnabled
     >>

\* Save a new token for the current instance (e.g. after destination update)
ConnectionSaveToken ==
  /\ connExists
  /\ ~connCredConfigured
  /\ connCredConfigured' = TRUE
  /\ connCredInst' = connInst
  /\ UNCHANGED <<
       connExists, connInst, connEnabled, connToolEnabled, connContractOk,
       toggles, probed,
       activeCount, callPc, callSnapInst, callTokenInst,
       crossInstanceTokenRead, removedWhileActiveOrCred, callRanInvalid,
       driftedToolKeptEnabled
     >>

\* Remove token (requires connection disabled, credential-window.mjs:61)
ConnectionRemoveToken ==
  /\ connExists
  /\ ~connEnabled
  /\ connCredConfigured
  /\ connCredConfigured' = FALSE
  /\ connCredInst' = 0
  /\ UNCHANGED <<
       connExists, connInst, connEnabled, connToolEnabled, connContractOk,
       toggles, probed,
       activeCount, callPc, callSnapInst, callTokenInst,
       crossInstanceTokenRead, removedWhileActiveOrCred, callRanInvalid,
       driftedToolKeptEnabled
     >>

\* L352-357: connection.set(enabled) requires token configured to enable
ConnectionToggleEnabled ==
  /\ connExists
  /\ toggles < MaxToggles
  /\ IF ~connEnabled THEN
       /\ connCredConfigured
       /\ connEnabled' = TRUE
     ELSE
       /\ connEnabled' = FALSE
  /\ toggles' = toggles + 1
  /\ UNCHANGED <<
       connExists, connInst, connCredConfigured, connCredInst,
       connToolEnabled, connContractOk, probed,
       activeCount, callPc, callSnapInst, callTokenInst,
       crossInstanceTokenRead, removedWhileActiveOrCred, callRanInvalid,
       driftedToolKeptEnabled
     >>

\* L364-369: connection.remove requires disabled AND token removed
ConnectionRemove ==
  /\ connExists
  /\ ~connEnabled
  /\ ~connCredConfigured
  /\ removedWhileActiveOrCred' = (removedWhileActiveOrCred \/ connEnabled \/ connCredConfigured)
  /\ connExists' = FALSE
  /\ connInst' = 0
  /\ UNCHANGED <<
       connEnabled, connCredConfigured, connCredInst, connToolEnabled,
       connContractOk, toggles, probed,
       activeCount, callPc, callSnapInst, callTokenInst,
       crossInstanceTokenRead, callRanInvalid, driftedToolKeptEnabled
     >>

\* Remote MCP server drifts its tool contract
RemoteContractDrift ==
  /\ connContractOk
  /\ connContractOk' = FALSE
  /\ UNCHANGED <<
       connExists, connInst, connEnabled, connCredConfigured, connCredInst,
       connToolEnabled, toggles, probed,
       activeCount, callPc, callSnapInst, callTokenInst,
       crossInstanceTokenRead, removedWhileActiveOrCred, callRanInvalid,
       driftedToolKeptEnabled
     >>

\* L384-395: Settings.inventory updates tool list under withLock; drifted contracts auto-disable tool
InventoryRefresh ==
  /\ connExists
  /\ ~probed
  /\ probed' = TRUE
  /\ LET nextToolEn == connToolEnabled /\ connContractOk IN
     /\ connToolEnabled' = nextToolEn
     /\ driftedToolKeptEnabled' = (driftedToolKeptEnabled \/ (~connContractOk /\ nextToolEn))
  /\ UNCHANGED <<
       connExists, connInst, connEnabled, connCredConfigured, connCredInst,
       connContractOk, toggles,
       activeCount, callPc, callSnapInst, callTokenInst,
       crossInstanceTokenRead, removedWhileActiveOrCred, callRanInvalid
     >>

\* ---------------------------------------------------------------------------
\* 2. Bounded short-lived MCP connection calls (B04: connections.mjs:27-109)
\* ---------------------------------------------------------------------------

\* L27-31 + L86-90: bounded(active < 2) admits call and snapshots unlocked config
ConnCallAdmit(k) ==
  /\ callPc[k] = "idle"
  /\ activeCount < 2
  /\ connExists
  /\ connEnabled
  /\ connToolEnabled
  /\ activeCount' = activeCount + 1
  /\ callSnapInst' = [callSnapInst EXCEPT ![k] = connInst]
  /\ callPc' = [callPc EXCEPT ![k] = "admitted"]
  /\ UNCHANGED <<
       connExists, connInst, connEnabled, connCredConfigured, connCredInst,
       connToolEnabled, connContractOk, toggles, probed,
       callTokenInst,
       crossInstanceTokenRead, removedWhileActiveOrCred, callRanInvalid,
       driftedToolKeptEnabled
     >>

\* L32-39: connect() checks current.instance === snapInst and resolves token under withLock
ConnCallConnect(k) ==
  /\ callPc[k] = "admitted"
  /\ IF ~connExists \/ connInst # callSnapInst[k] \/ ~connCredConfigured THEN
       /\ activeCount' = activeCount - 1
       /\ callPc' = [callPc EXCEPT ![k] = "done"]
       /\ UNCHANGED <<callTokenInst, crossInstanceTokenRead>>
     ELSE
       /\ callTokenInst' = [callTokenInst EXCEPT ![k] = connCredInst]
       /\ crossInstanceTokenRead' = (crossInstanceTokenRead \/ connCredInst # callSnapInst[k])
       /\ callPc' = [callPc EXCEPT ![k] = "connected"]
       /\ UNCHANGED activeCount
  /\ UNCHANGED <<
       connExists, connInst, connEnabled, connCredConfigured, connCredInst,
       connToolEnabled, connContractOk, toggles, probed,
       callSnapInst,
       removedWhileActiveOrCred, callRanInvalid, driftedToolKeptEnabled
     >>

\* L94-101: listTools contract check + re-read instance & enabled before callTool
ConnCallVerifyAndRun(k) ==
  /\ callPc[k] = "connected"
  /\ IF ~connContractOk \/ ~connExists \/ connInst # callSnapInst[k] \/ ~connEnabled \/ ~connToolEnabled THEN
       /\ activeCount' = activeCount - 1
       /\ callPc' = [callPc EXCEPT ![k] = "done"]
       /\ UNCHANGED callRanInvalid
     ELSE
       /\ callRanInvalid' =
            (callRanInvalid \/ ~connContractOk \/ connInst # callSnapInst[k] \/ ~connEnabled \/ ~connToolEnabled)
       /\ callPc' = [callPc EXCEPT ![k] = "running"]
       /\ UNCHANGED activeCount
  /\ UNCHANGED <<
       connExists, connInst, connEnabled, connCredConfigured, connCredInst,
       connToolEnabled, connContractOk, toggles, probed,
       callSnapInst, callTokenInst,
       crossInstanceTokenRead, removedWhileActiveOrCred, driftedToolKeptEnabled
     >>

\* L108 + L30: finally closes client and decrements active
ConnCallFinish(k) ==
  /\ callPc[k] = "running"
  /\ activeCount' = activeCount - 1
  /\ callPc' = [callPc EXCEPT ![k] = "done"]
  /\ UNCHANGED <<
       connExists, connInst, connEnabled, connCredConfigured, connCredInst,
       connToolEnabled, connContractOk, toggles, probed,
       callSnapInst, callTokenInst,
       crossInstanceTokenRead, removedWhileActiveOrCred, callRanInvalid,
       driftedToolKeptEnabled
     >>

Done ==
  /\ activeCount = 0
  /\ \A k \in Callers : callPc[k] \in {"idle", "done"}
  /\ UNCHANGED vars

Next ==
  \/ ConnectionUpdateDestination
  \/ ConnectionSaveToken
  \/ ConnectionRemoveToken
  \/ ConnectionToggleEnabled
  \/ ConnectionRemove
  \/ RemoteContractDrift
  \/ InventoryRefresh
  \/ \E k \in Callers : ConnCallAdmit(k) \/ ConnCallConnect(k) \/ ConnCallVerifyAndRun(k) \/ ConnCallFinish(k)
  \/ Done

Spec == Init /\ [][Next]_vars

\* ---------------------------------------------------------------------------
\* Safety Invariants
\* ---------------------------------------------------------------------------

TypeOK ==
  /\ connExists \in BOOLEAN
  /\ connInst \in 0..2
  /\ connEnabled \in BOOLEAN
  /\ connCredConfigured \in BOOLEAN
  /\ connCredInst \in 0..2
  /\ connToolEnabled \in BOOLEAN
  /\ connContractOk \in BOOLEAN
  /\ toggles \in 0..MaxToggles
  /\ probed \in BOOLEAN
  /\ activeCount \in 0..3
  /\ \A k \in Callers : callPc[k] \in CallPcs /\ callSnapInst[k] \in 0..2 /\ callTokenInst[k] \in 0..2
  /\ crossInstanceTokenRead \in BOOLEAN
  /\ removedWhileActiveOrCred \in BOOLEAN
  /\ callRanInvalid \in BOOLEAN
  /\ driftedToolKeptEnabled \in BOOLEAN

\* Property 1 (B04): Connections.bounded never exceeds 2 concurrent operations.
ActiveConnectionsBounded ==
  activeCount <= 2

\* Property 2 (B03+B04): Connections.connect() never reads a replacement connection's token.
NoCrossInstanceTokenRead ==
  ~crossInstanceTokenRead

\* Property 3 (B03): connection.remove never deletes an enabled or token-configured connection.
DeleteRequiresDisabledAndNoToken ==
  ~removedWhileActiveOrCred

\* Property 4 (B03+B04): callTool never runs after instance change, contract drift, or disablement.
CallRequiresMatchingInstanceContractAndEnabled ==
  ~callRanInvalid

\* Property 5 (B03): Settings.inventory disables tools whose contract drifted.
InventoryDisablesDriftedTools ==
  ~driftedToolKeptEnabled

=============================================================================
