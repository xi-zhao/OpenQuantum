----------------------- MODULE CredentialPermits ------------------------
(*
 * Formal model of OpenQuantum's single-use credential permits across all three
 * transports: encrypted app channel (credential-channel.mjs), cross-origin
 * field bridge (credential-bridge.mjs), and standalone loopback window
 * (credential-window.mjs), sharing credential-requests.mjs and
 * credential-field-write.mjs (STATE_LIFECYCLES.md protocol B05 + B03 instance).
 *
 * Covered source code (sync commit recorded in verify-settings-credentials):
 *   - src/settings/codex/credential-requests.mjs:9-44
 *       createCredentialRequests (issue, peek, consume, has, isClosed, close)
 *   - src/settings/codex/credential-channel.mjs:9-49
 *       createCredentialChannel (prepare, commit: sync consume -> decrypt ->
 *       if (isClosed()) -> writeCredentialField(..., { isClosed }))
 *   - src/settings/codex/credential-bridge.mjs:16-62
 *       createCredentialBridge (issue, handle: sync consume -> body stream ->
 *       if (isClosed()) -> writeCredentialField(..., { isClosed }))
 *   - src/settings/codex/credential-window.mjs:10-96
 *       createCredentialWindow (/credential: peek -> withLock -> re-check peek
 *       -> async read -> re-check connInst & consume -> write credential)
 *   - src/settings/codex/credential-field-write.mjs:9-42
 *       writeCredentialField (withLock -> check isClosed & expires -> async
 *       serviceValues -> re-check isClosed & expires -> saveServiceValues)
 *
 * Roles & Bounds:
 *   - 2 concurrent submitters (s1, s2) racing with the SAME issued nonce.
 *   - Transport chosen at Init from {"channel", "bridge", "window"}.
 *   - Concurrent permit expiry, window/channel close(), and connection
 *     destination update (bumping connection.instance 1 -> 2).
 *
 * Every action maps to one indivisible synchronous block between await points
 * or one mutually exclusive critical section inside withLock(settings.file).
 *)
EXTENDS Naturals

Submitters == {"s1", "s2"}
PermitKinds == {"channel", "bridge", "window"}
SubPcs == {"idle", "async_work", "await_lock", "in_lock_read", "done_ok", "done_rejected"}

VARIABLES
  permitKind,         \* PermitKinds: "channel", "bridge", or "window"
  permitInMap,        \* BOOLEAN: nonce currently present in requests Map
  permitExpired,      \* BOOLEAN: Date.now() > session.expires
  permitClosed,       \* BOOLEAN: requests.close() / channel.close() called
  permitInst,         \* 1..2: connection.instance bound into window permit (1)
  connInst,           \* 1..2: current connection.instance in settings.json
  connCredInst,       \* 0..2: connection instance whose token was written
  permitWrites,       \* 0..2: total credential writes completed for this nonce
  subPc,              \* [Submitters -> SubPcs]

  \* Ghost safety latches
  writeAfterExpiry,        \* BOOLEAN: credential written after permitExpired=TRUE
  writeAfterClose,         \* BOOLEAN: credential written after permitClosed=TRUE
  crossInstanceTokenWrite  \* BOOLEAN: window wrote token after connection.instance changed

vars == <<
  permitKind, permitInMap, permitExpired, permitClosed, permitInst,
  connInst, connCredInst, permitWrites, subPc,
  writeAfterExpiry, writeAfterClose, crossInstanceTokenWrite
>>

Init ==
  /\ permitKind \in PermitKinds
  /\ permitInMap = TRUE
  /\ permitExpired = FALSE
  /\ permitClosed = FALSE
  /\ permitInst = 1
  /\ connInst = 1
  /\ connCredInst = 0
  /\ permitWrites = 0
  /\ subPc = [s \in Submitters |-> "idle"]
  /\ writeAfterExpiry = FALSE
  /\ writeAfterClose = FALSE
  /\ crossInstanceTokenWrite = FALSE

PermitExpire ==
  /\ ~permitExpired
  /\ permitExpired' = TRUE
  /\ UNCHANGED <<
       permitKind, permitInMap, permitClosed, permitInst,
       connInst, connCredInst, permitWrites, subPc,
       writeAfterExpiry, writeAfterClose, crossInstanceTokenWrite
     >>

PermitClose ==
  /\ ~permitClosed
  /\ permitClosed' = TRUE
  /\ permitInMap' = FALSE
  /\ UNCHANGED <<
       permitKind, permitExpired, permitInst,
       connInst, connCredInst, permitWrites, subPc,
       writeAfterExpiry, writeAfterClose, crossInstanceTokenWrite
     >>

\* B03 connection.update replaces destination -> bumps connection.instance 1 -> 2
ConnectionReplaceInstance ==
  /\ connInst = 1
  /\ connInst' = 2
  /\ UNCHANGED <<
       permitKind, permitInMap, permitExpired, permitClosed, permitInst,
       connCredInst, permitWrites, subPc,
       writeAfterExpiry, writeAfterClose, crossInstanceTokenWrite
     >>

\* Step 1: request arrives.
\*   - channel (L28) and bridge (L46): synchronous requests.consume(nonce) BEFORE await.
\*   - window (L33-36): reads body and calls requests.peek(nonce) before withLock.
SubmitStart(s) ==
  /\ subPc[s] = "idle"
  /\ IF permitKind \in {"channel", "bridge"} THEN
       IF permitInMap /\ ~permitExpired /\ ~permitClosed THEN
         /\ permitInMap' = FALSE
         /\ subPc' = [subPc EXCEPT ![s] = "async_work"]
       ELSE
         /\ subPc' = [subPc EXCEPT ![s] = "done_rejected"]
         /\ UNCHANGED permitInMap
     ELSE
       IF permitInMap /\ ~permitExpired /\ ~permitClosed THEN
         /\ subPc' = [subPc EXCEPT ![s] = "await_lock"]
         /\ UNCHANGED permitInMap
       ELSE
         /\ subPc' = [subPc EXCEPT ![s] = "done_rejected"]
         /\ UNCHANGED permitInMap
  /\ UNCHANGED <<
       permitKind, permitExpired, permitClosed, permitInst,
       connInst, connCredInst, permitWrites,
       writeAfterExpiry, writeAfterClose, crossInstanceTokenWrite
     >>

\* Step 2 (channel & bridge only): async decrypt (channel L32) or body stream (bridge L51) finishes.
\*   - Both channel (L41) and bridge (L53) check isClosed() before entering writeCredentialField.
SubmitEnterWriteLock(s) ==
  /\ subPc[s] = "async_work"
  /\ permitKind \in {"channel", "bridge"}
  /\ IF permitClosed THEN
       subPc' = [subPc EXCEPT ![s] = "done_rejected"]
     ELSE
       subPc' = [subPc EXCEPT ![s] = "await_lock"]
  /\ UNCHANGED <<
       permitKind, permitInMap, permitExpired, permitClosed, permitInst,
       connInst, connCredInst, permitWrites,
       writeAfterExpiry, writeAfterClose, crossInstanceTokenWrite
     >>

\* Step 3: acquires withLock(settings.file) (mutually exclusive) and runs pre-read checks
\*   before awaiting serviceValues() / settings.read().
\*   - channel & bridge (credential-field-write.mjs:14-33): checks isClosed() and session.expires.
\*   - window (credential-window.mjs:37-43): re-checks requests.peek() (inMap + not closed + not expired).
SubmitAcquireLockRead(s) ==
  /\ subPc[s] = "await_lock"
  /\ ~\E q \in Submitters : subPc[q] = "in_lock_read"
  /\ IF permitKind \in {"channel", "bridge"} THEN
       IF permitClosed \/ permitExpired THEN
         subPc' = [subPc EXCEPT ![s] = "done_rejected"]
       ELSE
         subPc' = [subPc EXCEPT ![s] = "in_lock_read"]
     ELSE
       IF ~permitInMap \/ permitExpired \/ permitClosed THEN
         subPc' = [subPc EXCEPT ![s] = "done_rejected"]
       ELSE
         subPc' = [subPc EXCEPT ![s] = "in_lock_read"]
  /\ UNCHANGED <<
       permitKind, permitInMap, permitExpired, permitClosed, permitInst,
       connInst, connCredInst, permitWrites,
       writeAfterExpiry, writeAfterClose, crossInstanceTokenWrite
     >>

\* Step 4: resumes inside withLock(settings.file) after async store/settings read and commits write.
\*   - channel & bridge (credential-field-write.mjs:34-39): re-checks isClosed() and session.expires
\*     immediately before saveServiceValues() (writeField fast path has no await after Step 3).
\*   - window (credential-window.mjs:54-66): checks connInst = permitInst and calls requests.consume()
\*     immediately before saving the credential.
SubmitWriteUnderLock(s) ==
  /\ subPc[s] = "in_lock_read"
  /\ IF permitKind \in {"channel", "bridge"} THEN
       IF permitClosed \/ permitExpired THEN
         /\ subPc' = [subPc EXCEPT ![s] = "done_rejected"]
         /\ UNCHANGED <<
              permitInMap, connCredInst, permitWrites,
              writeAfterExpiry, writeAfterClose, crossInstanceTokenWrite
            >>
       ELSE
         /\ permitWrites' = permitWrites + 1
         /\ writeAfterExpiry' = (writeAfterExpiry \/ permitExpired)
         /\ writeAfterClose' = (writeAfterClose \/ permitClosed)
         /\ subPc' = [subPc EXCEPT ![s] = "done_ok"]
         /\ UNCHANGED <<permitInMap, connCredInst, crossInstanceTokenWrite>>
     ELSE
       IF ~permitInMap \/ permitExpired \/ permitClosed \/ connInst # permitInst THEN
         /\ subPc' = [subPc EXCEPT ![s] = "done_rejected"]
         /\ UNCHANGED <<
              permitInMap, connCredInst, permitWrites,
              writeAfterExpiry, writeAfterClose, crossInstanceTokenWrite
            >>
       ELSE
         /\ permitInMap' = FALSE
         /\ permitWrites' = permitWrites + 1
         /\ connCredInst' = connInst
         /\ writeAfterExpiry' = (writeAfterExpiry \/ permitExpired)
         /\ writeAfterClose' = (writeAfterClose \/ permitClosed)
         /\ crossInstanceTokenWrite' = (crossInstanceTokenWrite \/ connInst # permitInst)
         /\ subPc' = [subPc EXCEPT ![s] = "done_ok"]
  /\ UNCHANGED <<
       permitKind, permitExpired, permitClosed, permitInst, connInst
     >>

Done ==
  /\ \A s \in Submitters : subPc[s] \in {"idle", "done_ok", "done_rejected"}
  /\ UNCHANGED vars

Next ==
  \/ PermitExpire
  \/ PermitClose
  \/ ConnectionReplaceInstance
  \/ \E s \in Submitters :
       \/ SubmitStart(s)
       \/ SubmitEnterWriteLock(s)
       \/ SubmitAcquireLockRead(s)
       \/ SubmitWriteUnderLock(s)
  \/ Done

Spec == Init /\ [][Next]_vars

\* ---------------------------------------------------------------------------
\* Safety Invariants
\* ---------------------------------------------------------------------------

TypeOK ==
  /\ permitKind \in PermitKinds
  /\ permitInMap \in BOOLEAN
  /\ permitExpired \in BOOLEAN
  /\ permitClosed \in BOOLEAN
  /\ permitInst \in 1..2
  /\ connInst \in 1..2
  /\ connCredInst \in 0..2
  /\ permitWrites \in 0..2
  /\ \A s \in Submitters : subPc[s] \in SubPcs
  /\ writeAfterExpiry \in BOOLEAN
  /\ writeAfterClose \in BOOLEAN
  /\ crossInstanceTokenWrite \in BOOLEAN

\* Property 1 (B05): A single-use nonce authorizes at most one credential write (zero replay).
NonceUsedAtMostOnce ==
  permitWrites <= 1

\* Property 2 (B05): An expired permit never writes a credential.
NoExpiredWrite ==
  ~writeAfterExpiry

\* Property 3 (B05): Once a credential window/channel has closed, in-flight submissions never write a credential.
NoWriteAfterClose ==
  ~writeAfterClose

\* Property 4 (B03+B05): A standalone window permit never writes a token onto a replaced connection instance.
NoCrossInstanceTokenWrite ==
  ~crossInstanceTokenWrite

=============================================================================
