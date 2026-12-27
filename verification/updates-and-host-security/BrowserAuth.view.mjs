export const title = "OpenQuantum Launch-Token Exchange and Stateless Cookie Auth (L08)";

export const colors = {
  idle: "teal",
  active: "blue",
  closing: "orange",
  error: "pink",
};

export const state = (v) => {
  if (v.servedUnauthenticated) return "Handler served unauthenticated request";
  if (v.servedCrossOrigin) return "Handler served cross-origin request";
  if (v.mintedFromInvalidExchange) return "Cookie minted from invalid token exchange";
  if (v.leakedTokenInRedirect) return "303 redirect leaked launch token";
  if (v.servedOnTokenExchange) return "Handler ran during token exchange";
  if (!v.hasCookie) return `No cookie (secret=${v.activeSecret}, t=${v.now}, last=${v.lastStatus})`;
  const valid =
    !v.cookieTampered &&
    v.cookieSecret === v.activeSecret &&
    v.cookieIssuedAt <= v.now &&
    v.now < v.cookieExpiresAt;
  if (!valid) {
    return `Stale/invalid cookie (auth=${v.cookieAuth}, sec=${v.cookieSecret}/${v.activeSecret}, t=${v.now})`;
  }
  return `Valid cookie (${v.cookieAuth}, sec=${v.cookieSecret}, exp=${v.cookieExpiresAt}, last=${v.lastStatus})`;
};

export const group = (v) => {
  if (
    v.servedUnauthenticated ||
    v.servedCrossOrigin ||
    v.mintedFromInvalidExchange ||
    v.leakedTokenInRedirect ||
    v.servedOnTokenExchange ||
    v.unauthWrongStatus ||
    v.crossOriginWrongStatus
  ) {
    return "error";
  }
  if (!v.hasCookie) return "idle";
  const valid =
    !v.cookieTampered &&
    v.cookieSecret === v.activeSecret &&
    v.cookieIssuedAt <= v.now &&
    v.now < v.cookieExpiresAt;
  return valid ? "active" : "closing";
};

export const step = (action, _from, to) => {
  switch (action) {
    case "HttpRequest":
      if (to.lastStatus === 303 && to.hasCookie) {
        return `GET /?token=... exchanges launch token -> 303 clean / + Set-Cookie (${to.cookieAuth})`;
      }
      if (to.lastStatus === 200) return "authenticated HTTP request serves route handler (200)";
      if (to.lastStatus === 403) return "originRejection rejects cross-origin/malformed request (403)";
      return "authorizeIndex rejects unauthenticated request (401)";
    case "WsUpgradeRequest":
      if (to.lastStatus === 200) return "authenticated same-origin WebSocket upgrade succeeds";
      if (to.lastStatus === 403) return "WebSocket upgrade rejected by originRejection (403)";
      return "WebSocket upgrade rejected as unauthenticated (401)";
    case "TamperCookie":
      return "adversary tampers with HMAC cookie value";
    case "RotateActivationSecret":
      return `activation secret rotates (${to.activeSecret}) while launch token stays process-scoped`;
    case "RestartProcess":
      return `Host process restarts (secret=${to.activeSecret}, launchToken=${to.activeLaunchToken})`;
    case "ClockAdvance":
      return `clock advances to t=${to.now}`;
    case "ClockSkewBack":
      return `clock skews backward to t=${to.now}`;
    case "Done":
      return "quiescent state";
    default:
      return action;
  }
};
