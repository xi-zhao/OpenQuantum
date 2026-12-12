import { randomBytes } from "node:crypto";
import { createServer } from "node:http";
import { readBodyUtf8 } from "./credential-entry.mjs";
import { validateActionInput } from "./server.mjs";

export async function startBrandPreview({ state, html }) {
  const token = randomBytes(32).toString("hex");
  let origin;
  const server = createServer(async (request, response) => {
    const send = (status, body, type = "application/json") => {
      if (response.headersSent || response.writableEnded) return;
      response.writeHead(status, {
        "content-type": type,
        "cache-control": "no-store",
        "x-content-type-options": "nosniff",
        "referrer-policy": "no-referrer",
      });
      response.end(type === "application/json" ? JSON.stringify(body) : body);
    };
    try {
      if (!origin || request.headers.host !== new URL(origin).host) return send(403, { error: "Forbidden" });
      if (request.method === "GET" && request.url === "/") {
        return send(200, html, "text/html; charset=utf-8");
      }
      if (
        request.method !== "POST"
        || request.url !== "/brand"
        || request.headers.origin !== origin
        || request.headers.authorization !== `Bearer ${token}`
        || !request.headers["content-type"]?.startsWith("application/json")
      ) {
        return send(403, { error: "Forbidden" });
      }
      const body = await readBodyUtf8(request, 32768);
      const parsed = validateActionInput(JSON.parse(body));
      send(200, await state.handleAction(parsed));
    } catch (error) {
      if (error?.statusCode === 413) {
        return send(413, { error: "Request too large" });
      }
      send(400, { error: error instanceof Error ? error.message : String(error) });
    }
  });
  server.requestTimeout = 15000;
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  origin = `http://127.0.0.1:${server.address().port}`;
  return {
    origin,
    token,
    url: `${origin}/#preview=${token}`,
    close() {
      server.closeAllConnections();
      return new Promise((resolve) => server.close(resolve));
    },
  };
}
