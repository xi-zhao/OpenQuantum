import { projectRoot as openQuantumProjectRoot } from "../project-root.mjs";
import path from "node:path";
import { pathToFileURL } from "node:url";
const { capabilityRequestBoundary } = await import(pathToFileURL(path.join(openQuantumProjectRoot, "runtime/openquantum/web-capabilities/index.mjs")).href);

export const inject = ["webServer", "connection", "llm", "agentDefaultModel", "attachments"];
const MAX_BYTES = 128 * 1024;

const json = (response, status, value) => {
  response.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" });
  response.end(JSON.stringify(value));
};

export function createLearningHandler({ dispatch, openUi, uiStatus, requestRejection }) {
  return async (request, response) => {
    const rejected = capabilityRequestBoundary(request, { surface: "Quantum Learning", maxBytes: MAX_BYTES, requestRejection });
    if (rejected) { json(response, rejected.status, { error: rejected.error }); return; }
    try {
      let bytes = 0;
      const chunks = [];
      for await (const chunk of request) {
        bytes += chunk.length;
        if (bytes > MAX_BYTES) { json(response, 413, { error: "建课材料超过大小限制" }); return; }
        chunks.push(chunk);
      }
      const command = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      const parentOrigin = request.headers.origin || `http://${request.headers.host}`;
      const result = command?.action === "open-ui" && openUi
        ? await openUi(parentOrigin)
        : command?.action === "ui-status" && uiStatus ? await uiStatus(parentOrigin)
          : await dispatch(command);
      json(response, 200, result);
    } catch (error) {
      const badRequest = error instanceof TypeError || error instanceof SyntaxError;
      json(response, badRequest ? 400 : 500, { error: badRequest ? error.message : "课堂存储暂时不可用" });
    }
  };
}

export function apply(ctx, { showEntry = false } = {}) {
  if (!showEntry && typeof ctx.webServer?.tapIndex === "function") {
    ctx.effect(
      () => ctx.webServer.tapIndex((html) => html.includes('name="openquantum-learning-entry"')
        ? html
        : html.replace("</head>", '<meta name="openquantum-learning-entry" content="hidden" />\n</head>')),
      "openquantum: hide retired learning sidebar entry",
    );
  }
  const application = import(pathToFileURL(path.join(openQuantumProjectRoot, "src/learning/application.mjs")).href)
    .then((module) => module.learningApplication(openQuantumProjectRoot));
  const ui = import(pathToFileURL(path.join(openQuantumProjectRoot, "src/learning/ui-service.mjs")).href)
    .then((module) => module.createLearningUiService(openQuantumProjectRoot, { llm: ctx.llm, selection: () => ctx.agentDefaultModel.currentSelection(), attachments: ctx.attachments }));
  ctx.effect(() => () => ui.then((service) => service.dispose()), "openquantum: OpenMAIC UI lifecycle");
  ctx.effect(() => ctx.webServer.register({
    path: "/openquantum/api/learning", exact: true,
    handler: createLearningHandler({
      requestRejection: (request) => ctx.openquantumWebSecurity ? ctx.openquantumWebSecurity.requestRejection(request) : ctx.connection.requestRejection(request),
      dispatch: async (command) => (await application).dispatch(command),
      openUi: async (origin) => (await ui).open(origin),
      uiStatus: async (origin) => (await ui).status(origin),
    }),
  }), "openquantum: quantum learning API");
}
