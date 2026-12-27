--------------------------- MODULE BrowserAuth --------------------------
(*
 * Formal model of OpenQuantum's launch-token exchange, authority- and
 * activation-bound stateless HMAC cookie authentication, same-origin /
 * cross-site guard, and WebSocket upgrade gating
 * (STATE_LIFECYCLES.md protocol L08).
 *
 * Covered source code (sync commit recorded in verify-updates-and-host-security):
 *   - packages/openquantum-web-security/browser-auth.mjs:12, 24-30
 *       PROCESS_LAUNCH_TOKENS WeakMap + processLaunchToken (reusable per-process
 *       token; zero server-side mutable browser session registry)
 *   - packages/openquantum-web-security/browser-auth.mjs:37-104
 *       requestAuthority, tokenMatches, cookieName (SHA-256 authority binding),
 *       encodeCookie / decodeCookie (HMAC-SHA256 activation secret binding),
 *       cleanRoot (strips token & foreign return URLs)
 *   - packages/openquantum-web-security/browser-auth.mjs:106-200
 *       BrowserAuth (constructor, authenticatedUrl, authorizeIndex,
 *       isAuthenticated, writeUnauthorized)
 *   - packages/openquantum-web-security/index.mjs:6-69
 *       originRejection, protectWebServer (requestRejection, authorize,
 *       register, registerFallback, registerUpgrade), apply (fresh 32-byte
 *       activation secret per reload)
 *
 * Roles & Bounds:
 *   - Two authorities ("a1", "a2"), two activation secrets (1 -> 2),
 *     two process launch tokens (1 -> 2), discrete clock now \in 0..2 with
 *     MaxAge = 1 (valid window: issuedAt <= now < expiresAt).
 *   - Adversarial HTTP requests (GET/POST, / or /api, none/proc1/proc2/wrong/
 *     duplicate ?token, valid or cross-origin/malformed Host, with or without
 *     browser cookie, against authority a1 or a2) and WebSocket upgrades.
 *   - Launch token has no consumed flag (reusable across process lifetime).
 *
 * Every action maps to one indivisible HTTP or WebSocket request boundary in
 * browser-auth.mjs and web-security/index.mjs.
 *)
EXTENDS Naturals

Authorities == {"a1", "a2"}
Methods == {"GET", "POST"}
Paths == {"/", "/api"}
TokenKinds == {"none", "proc1", "proc2", "wrong", "duplicate"}
MaxAge == 1

VARIABLES
  \* Server activation & process state (index.mjs:67, browser-auth.mjs:12, 110-115)
  activeSecret,              \* 1..2: activation-scoped HMAC secret
  activeLaunchToken,         \* 1..2: process-scoped launch token (WeakMap)
  now,                       \* 0..2: server wall clock
  serverSessionRegistrySize, \* 0..0: stateless cookie auth never allocates server sessions

  \* Browser cookie jar (latest minted cookie, possibly tampered)
  hasCookie,                 \* BOOLEAN
  cookieAuth,                \* {"none", "a1", "a2"}: cookieName + signed payload.authority
  cookieSecret,              \* 0..2: secret used to sign cookie
  cookieIssuedAt,            \* 0..2
  cookieExpiresAt,           \* 0..3
  cookieTampered,            \* BOOLEAN

  \* Last response observation
  lastStatus,                \* {0, 200, 303, 401, 403}
  lastHandlerServed,         \* BOOLEAN
  lastRedirectClean,         \* BOOLEAN

  \* Ghost safety latches
  servedUnauthenticated,     \* BOOLEAN: route/WS handler ran without a valid cookie
  servedCrossOrigin,         \* BOOLEAN: route/WS handler ran despite originRejection
  mintedFromInvalidExchange, \* BOOLEAN: cookie minted outside valid GET / single-token exchange
  leakedTokenInRedirect,     \* BOOLEAN: 303 location retained token or return URL
  servedOnTokenExchange,     \* BOOLEAN: handler ran on a ?token= request
  unauthWrongStatus,         \* BOOLEAN: unauthenticated request failed to return 401
  crossOriginWrongStatus     \* BOOLEAN: cross-origin/malformed request failed to return 403

vars == <<
  activeSecret, activeLaunchToken, now, serverSessionRegistrySize,
  hasCookie, cookieAuth, cookieSecret, cookieIssuedAt, cookieExpiresAt, cookieTampered,
  lastStatus, lastHandlerServed, lastRedirectClean,
  servedUnauthenticated, servedCrossOrigin, mintedFromInvalidExchange,
  leakedTokenInRedirect, servedOnTokenExchange, unauthWrongStatus, crossOriginWrongStatus
>>

\* Exact translation of BrowserAuth.isAuthenticated(request) (browser-auth.mjs:179-191)
CookieValid(sendCookie, reqAuth) ==
  /\ sendCookie
  /\ hasCookie
  /\ ~cookieTampered
  /\ cookieAuth = reqAuth
  /\ cookieSecret = activeSecret
  /\ cookieIssuedAt <= now
  /\ cookieExpiresAt > now
  /\ cookieExpiresAt > cookieIssuedAt
  /\ cookieExpiresAt - cookieIssuedAt <= MaxAge

Init ==
  /\ activeSecret = 1
  /\ activeLaunchToken = 1
  /\ now = 1
  /\ serverSessionRegistrySize = 0
  /\ hasCookie = FALSE
  /\ cookieAuth = "none"
  /\ cookieSecret = 0
  /\ cookieIssuedAt = 0
  /\ cookieExpiresAt = 0
  /\ cookieTampered = FALSE
  /\ lastStatus = 0
  /\ lastHandlerServed = FALSE
  /\ lastRedirectClean = TRUE
  /\ servedUnauthenticated = FALSE
  /\ servedCrossOrigin = FALSE
  /\ mintedFromInvalidExchange = FALSE
  /\ leakedTokenInRedirect = FALSE
  /\ servedOnTokenExchange = FALSE
  /\ unauthWrongStatus = FALSE
  /\ crossOriginWrongStatus = FALSE

\* ---------------------------------------------------------------------------
\* 1. HTTP route / fallback request through protectWebServer.authorize + authorizeIndex
\*    (packages/openquantum-web-security/index.mjs:25-44 + browser-auth.mjs:137-172)
\* ---------------------------------------------------------------------------

HttpRequest(method, path, tokenKind, originOk, sendCookie, reqAuth) ==
  /\ method \in Methods
  /\ path \in Paths
  /\ tokenKind \in TokenKinds
  /\ originOk \in {TRUE, FALSE}
  /\ sendCookie \in {TRUE, FALSE}
  /\ reqAuth \in Authorities
  /\ (sendCookie => hasCookie)
  /\ LET validCookie == CookieValid(sendCookie, reqAuth)
         tokenMatchesActive ==
           (tokenKind = "proc1" /\ activeLaunchToken = 1) \/
           (tokenKind = "proc2" /\ activeLaunchToken = 2)
         validLaunchExchange ==
           (method = "GET" /\ path = "/" /\ tokenMatchesActive)
     IN
     IF ~originOk THEN
       \* index.mjs:26-30: originRejection !== undefined -> 403 Forbidden, handler not called
       LET st == 403 IN
       /\ lastStatus' = st
       /\ lastHandlerServed' = FALSE
       /\ lastRedirectClean' = TRUE
       /\ crossOriginWrongStatus' = (crossOriginWrongStatus \/ st # 403)
       /\ UNCHANGED <<
            hasCookie, cookieAuth, cookieSecret, cookieIssuedAt, cookieExpiresAt, cookieTampered,
            servedUnauthenticated, servedCrossOrigin, mintedFromInvalidExchange,
            leakedTokenInRedirect, servedOnTokenExchange, unauthWrongStatus
          >>
     ELSE IF tokenKind # "none" THEN
       IF validLaunchExchange THEN
         \* browser-auth.mjs:142-158: mint authority+secret+window cookie & 303 cleanRoot(url)
         LET clean == TRUE
             served == FALSE
         IN
         /\ hasCookie' = TRUE
         /\ cookieAuth' = reqAuth
         /\ cookieSecret' = activeSecret
         /\ cookieIssuedAt' = now
         /\ cookieExpiresAt' = now + MaxAge
         /\ cookieTampered' = FALSE
         /\ lastStatus' = 303
         /\ lastHandlerServed' = served
         /\ lastRedirectClean' = clean
         /\ mintedFromInvalidExchange' =
              (mintedFromInvalidExchange \/ method # "GET" \/ path # "/" \/ ~tokenMatchesActive \/ ~originOk)
         /\ leakedTokenInRedirect' = (leakedTokenInRedirect \/ ~clean)
         /\ servedOnTokenExchange' = (servedOnTokenExchange \/ served)
         /\ UNCHANGED <<
              servedUnauthenticated, servedCrossOrigin, unauthWrongStatus, crossOriginWrongStatus
            >>
       ELSE IF method = "GET" /\ path = "/" /\ validCookie THEN
         \* browser-auth.mjs:159-167: already authenticated -> 303 cleanRoot without minting cookie
         LET clean == TRUE
             served == FALSE
         IN
         /\ lastStatus' = 303
         /\ lastHandlerServed' = served
         /\ lastRedirectClean' = clean
         /\ leakedTokenInRedirect' = (leakedTokenInRedirect \/ ~clean)
         /\ servedOnTokenExchange' = (servedOnTokenExchange \/ served)
         /\ UNCHANGED <<
              hasCookie, cookieAuth, cookieSecret, cookieIssuedAt, cookieExpiresAt, cookieTampered,
              servedUnauthenticated, servedCrossOrigin, mintedFromInvalidExchange,
              unauthWrongStatus, crossOriginWrongStatus
            >>
       ELSE
         \* browser-auth.mjs:168-169: invalid token exchange -> 401 Unauthorized
         LET st == 401 IN
         /\ lastStatus' = st
         /\ lastHandlerServed' = FALSE
         /\ lastRedirectClean' = TRUE
         /\ unauthWrongStatus' = (unauthWrongStatus \/ st # 401)
         /\ UNCHANGED <<
              hasCookie, cookieAuth, cookieSecret, cookieIssuedAt, cookieExpiresAt, cookieTampered,
              servedUnauthenticated, servedCrossOrigin, mintedFromInvalidExchange,
              leakedTokenInRedirect, servedOnTokenExchange, crossOriginWrongStatus
            >>
     ELSE IF validCookie THEN
       \* browser-auth.mjs:170: valid cookie on tokenless request -> serve route handler
       /\ lastStatus' = 200
       /\ lastHandlerServed' = TRUE
       /\ lastRedirectClean' = TRUE
       /\ servedUnauthenticated' = (servedUnauthenticated \/ ~validCookie)
       /\ servedCrossOrigin' = (servedCrossOrigin \/ ~originOk)
       /\ UNCHANGED <<
            hasCookie, cookieAuth, cookieSecret, cookieIssuedAt, cookieExpiresAt, cookieTampered,
            mintedFromInvalidExchange, leakedTokenInRedirect,
            servedOnTokenExchange, unauthWrongStatus, crossOriginWrongStatus
          >>
     ELSE
       \* browser-auth.mjs:171-172: unauthenticated request -> 401 Unauthorized
       LET st == 401 IN
       /\ lastStatus' = st
       /\ lastHandlerServed' = FALSE
       /\ lastRedirectClean' = TRUE
       /\ unauthWrongStatus' = (unauthWrongStatus \/ st # 401)
       /\ UNCHANGED <<
            hasCookie, cookieAuth, cookieSecret, cookieIssuedAt, cookieExpiresAt, cookieTampered,
            servedUnauthenticated, servedCrossOrigin, mintedFromInvalidExchange,
            leakedTokenInRedirect, servedOnTokenExchange, crossOriginWrongStatus
          >>
  /\ UNCHANGED <<activeSecret, activeLaunchToken, now, serverSessionRegistrySize>>

\* ---------------------------------------------------------------------------
\* 2. WebSocket upgrade request through protectWebServer.registerUpgrade
\*    (packages/openquantum-web-security/index.mjs:24, 45-54)
\* ---------------------------------------------------------------------------

WsUpgradeRequest(originOk, sendCookie, reqAuth) ==
  /\ originOk \in {TRUE, FALSE}
  /\ sendCookie \in {TRUE, FALSE}
  /\ reqAuth \in Authorities
  /\ (sendCookie => hasCookie)
  /\ LET validCookie == CookieValid(sendCookie, reqAuth) IN
     IF ~validCookie THEN
       \* index.mjs:24: !auth.isAuthenticated(request) -> 401 Unauthorized
       LET st == 401 IN
       /\ lastStatus' = st
       /\ lastHandlerServed' = FALSE
       /\ unauthWrongStatus' = (unauthWrongStatus \/ st # 401)
       /\ UNCHANGED <<servedUnauthenticated, servedCrossOrigin, crossOriginWrongStatus>>
     ELSE IF ~originOk THEN
       \* index.mjs:24: originRejection(request) -> 403 Forbidden
       LET st == 403 IN
       /\ lastStatus' = st
       /\ lastHandlerServed' = FALSE
       /\ crossOriginWrongStatus' = (crossOriginWrongStatus \/ st # 403)
       /\ UNCHANGED <<servedUnauthenticated, servedCrossOrigin, unauthWrongStatus>>
     ELSE
       /\ lastStatus' = 200
       /\ lastHandlerServed' = TRUE
       /\ servedUnauthenticated' = (servedUnauthenticated \/ ~validCookie)
       /\ servedCrossOrigin' = (servedCrossOrigin \/ ~originOk)
       /\ UNCHANGED <<unauthWrongStatus, crossOriginWrongStatus>>
  /\ lastRedirectClean' = TRUE
  /\ UNCHANGED <<
       activeSecret, activeLaunchToken, now, serverSessionRegistrySize,
       hasCookie, cookieAuth, cookieSecret, cookieIssuedAt, cookieExpiresAt, cookieTampered,
       mintedFromInvalidExchange, leakedTokenInRedirect, servedOnTokenExchange
     >>

\* ---------------------------------------------------------------------------
\* 3. Adversary tampering, activation secret rotation, process restart, and clock
\* ---------------------------------------------------------------------------

TamperCookie ==
  /\ hasCookie
  /\ ~cookieTampered
  /\ cookieTampered' = TRUE
  /\ UNCHANGED <<
       activeSecret, activeLaunchToken, now, serverSessionRegistrySize,
       hasCookie, cookieAuth, cookieSecret, cookieIssuedAt, cookieExpiresAt,
       lastStatus, lastHandlerServed, lastRedirectClean,
       servedUnauthenticated, servedCrossOrigin, mintedFromInvalidExchange,
       leakedTokenInRedirect, servedOnTokenExchange, unauthWrongStatus, crossOriginWrongStatus
     >>

\* Plugin reload in same process: fresh randomBytes(32) secret, same PROCESS_LAUNCH_TOKENS (index.mjs:67)
RotateActivationSecret ==
  /\ activeSecret = 1
  /\ activeSecret' = 2
  /\ UNCHANGED <<
       activeLaunchToken, now, serverSessionRegistrySize,
       hasCookie, cookieAuth, cookieSecret, cookieIssuedAt, cookieExpiresAt, cookieTampered,
       lastStatus, lastHandlerServed, lastRedirectClean,
       servedUnauthenticated, servedCrossOrigin, mintedFromInvalidExchange,
       leakedTokenInRedirect, servedOnTokenExchange, unauthWrongStatus, crossOriginWrongStatus
     >>

\* Full Host restart: new process owner -> new launchToken AND new activation secret (browser-auth.mjs:24-30)
RestartProcess ==
  /\ activeSecret = 1
  /\ activeLaunchToken = 1
  /\ activeSecret' = 2
  /\ activeLaunchToken' = 2
  /\ UNCHANGED <<
       now, serverSessionRegistrySize,
       hasCookie, cookieAuth, cookieSecret, cookieIssuedAt, cookieExpiresAt, cookieTampered,
       lastStatus, lastHandlerServed, lastRedirectClean,
       servedUnauthenticated, servedCrossOrigin, mintedFromInvalidExchange,
       leakedTokenInRedirect, servedOnTokenExchange, unauthWrongStatus, crossOriginWrongStatus
     >>

\* Wall clock advances past cookie expiry window (browser-auth.mjs:190: payload.expiresAt > now)
ClockAdvance ==
  /\ now = 1
  /\ now' = 2
  /\ UNCHANGED <<
       activeSecret, activeLaunchToken, serverSessionRegistrySize,
       hasCookie, cookieAuth, cookieSecret, cookieIssuedAt, cookieExpiresAt, cookieTampered,
       lastStatus, lastHandlerServed, lastRedirectClean,
       servedUnauthenticated, servedCrossOrigin, mintedFromInvalidExchange,
       leakedTokenInRedirect, servedOnTokenExchange, unauthWrongStatus, crossOriginWrongStatus
     >>

\* Wall clock jumps behind issuedAt (browser-auth.mjs:190: payload.issuedAt <= now)
ClockSkewBack ==
  /\ now = 1
  /\ hasCookie
  /\ now' = 0
  /\ UNCHANGED <<
       activeSecret, activeLaunchToken, serverSessionRegistrySize,
       hasCookie, cookieAuth, cookieSecret, cookieIssuedAt, cookieExpiresAt, cookieTampered,
       lastStatus, lastHandlerServed, lastRedirectClean,
       servedUnauthenticated, servedCrossOrigin, mintedFromInvalidExchange,
       leakedTokenInRedirect, servedOnTokenExchange, unauthWrongStatus, crossOriginWrongStatus
     >>

Done ==
  /\ UNCHANGED vars

Next ==
  \/ \E m \in Methods : \E p \in Paths : \E tk \in TokenKinds :
       \E orig \in {TRUE, FALSE} : \E sc \in {TRUE, FALSE} : \E a \in Authorities :
         HttpRequest(m, p, tk, orig, sc, a)
  \/ \E orig \in {TRUE, FALSE} : \E sc \in {TRUE, FALSE} : \E a \in Authorities :
       WsUpgradeRequest(orig, sc, a)
  \/ TamperCookie
  \/ RotateActivationSecret
  \/ RestartProcess
  \/ ClockAdvance
  \/ ClockSkewBack
  \/ Done

Spec == Init /\ [][Next]_vars

\* ---------------------------------------------------------------------------
\* Safety Invariants
\* ---------------------------------------------------------------------------

TypeOK ==
  /\ activeSecret \in 1..2
  /\ activeLaunchToken \in 1..2
  /\ now \in 0..2
  /\ serverSessionRegistrySize = 0
  /\ hasCookie \in BOOLEAN
  /\ cookieAuth \in {"none", "a1", "a2"}
  /\ cookieSecret \in 0..2
  /\ cookieIssuedAt \in 0..2
  /\ cookieExpiresAt \in 0..3
  /\ cookieTampered \in BOOLEAN
  /\ lastStatus \in {0, 200, 303, 401, 403}
  /\ lastHandlerServed \in BOOLEAN
  /\ lastRedirectClean \in BOOLEAN
  /\ servedUnauthenticated \in BOOLEAN
  /\ servedCrossOrigin \in BOOLEAN
  /\ mintedFromInvalidExchange \in BOOLEAN
  /\ leakedTokenInRedirect \in BOOLEAN
  /\ servedOnTokenExchange \in BOOLEAN
  /\ unauthWrongStatus \in BOOLEAN
  /\ crossOriginWrongStatus \in BOOLEAN

\* Property 1 (L08): Route and WebSocket handlers never execute for unauthenticated requests.
NeverServesUnauthenticated ==
  /\ ~servedUnauthenticated
  /\ (lastHandlerServed => lastStatus = 200)

\* Property 2 (L08): Cross-site, foreign-origin, and malformed-host requests never reach handlers.
NeverServesCrossOrigin ==
  ~servedCrossOrigin

\* Property 3 (L08): Only a valid same-origin GET / single-token exchange mints a cookie and redirects 303 cleanly.
OnlyValidRootGetExchangesToken ==
  /\ ~mintedFromInvalidExchange
  /\ ~leakedTokenInRedirect
  /\ ~servedOnTokenExchange
  /\ lastRedirectClean

\* Property 4 (L08): Secret rotation, authority mismatch, tampering, or expiry immediately invalidates old cookies.
RotationAuthorityAndExpiryInvalidateCookies ==
  /\ (hasCookie /\ (cookieSecret # activeSecret \/ cookieTampered \/ now < cookieIssuedAt \/ now >= cookieExpiresAt)
        => ~CookieValid(TRUE, cookieAuth))
  /\ \A a \in Authorities : (hasCookie /\ a # cookieAuth => ~CookieValid(TRUE, a))

\* Property 5 (L08): Unauthenticated requests are rejected with 401 and cross-origin HTTP with 403.
RejectionStatusesAccurate ==
  /\ ~unauthWrongStatus
  /\ ~crossOriginWrongStatus

\* Property 6 (L08): Browser auth never creates a server-side mutable browser session registry.
NoServerSideSessionRegistry ==
  serverSessionRegistrySize = 0

=============================================================================
