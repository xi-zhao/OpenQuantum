import { createServer } from "node:http";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { settingsRequest, prepareSettingsDocument } from "./server.mjs";

function matchesBearer(header, expectedToken) {
  if (typeof header !== "string") return false;
  const expected = `Bearer ${expectedToken}`;
  const left = Buffer.from(header);
  const right = Buffer.from(expected);
  return left.length === right.length && timingSafeEqual(left, right);
}

// Local preview is an explicit developer entry, never a public MCP deployment.
export async function startPreview(context) {
  const token = randomBytes(32).toString("hex");
  let origin;
  const server = createServer(async (request, response) => {
    const connectSrc = context.credentialWindow?.origin ? `'self' ${context.credentialWindow.origin}` : "'self'";
    const send = (status, body, type = "application/json") => {
      const isHtml = type.startsWith("text/html");
      const csp = isHtml
        ? `default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src 'self' data:; font-src data:; connect-src ${connectSrc}; frame-ancestors 'none'; base-uri 'none'; form-action 'none'`
        : "default-src 'none'; frame-ancestors 'none'";
      response.writeHead(status, {
        "content-type": type,
        "cache-control": "no-store",
        "x-content-type-options": "nosniff",
        "x-frame-options": "DENY",
        "referrer-policy": "no-referrer",
        "content-security-policy": csp,
      });
      response.end(type === "application/json" ? JSON.stringify(body) : body);
    };
    if (request.headers.host !== new URL(origin).host) return send(403, { error: "Forbidden" });
    if (request.method === "GET" && request.url === "/") return send(200, prepareSettingsDocument(context.html, context.credentialWindow?.origin), "text/html; charset=utf-8");
    const fetchSite = request.headers["sec-fetch-site"];
    if (fetchSite !== undefined && fetchSite !== "same-origin" && fetchSite !== "none") return send(403, { error: "Forbidden" });
    if (request.method !== "POST" || request.url !== "/settings" || request.headers.origin !== origin || !matchesBearer(request.headers.authorization, token) || !request.headers["content-type"]?.startsWith("application/json")) return send(403, { error: "Forbidden" });
    try {
      let body = "";
      for await (const chunk of request) { body += chunk; if (Buffer.byteLength(body) > 32768) return send(413, { error: "Request too large" }); }
      send(200, await settingsRequest(context, JSON.parse(body)));
    } catch (error) { send(400, { error: error.message }); }
  });
  server.requestTimeout = 15000;
  await new Promise((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
  origin = `http://127.0.0.1:${server.address().port}`;
  return { url: `${origin}/#preview=${token}`, close() { server.closeAllConnections(); return new Promise(resolve => server.close(resolve)); } };
}
