import { confinedMcpLaunch, protectExecutionRoots } from "../../../runtime/openquantum/agent-presets/openquantum/execution-boundary.mjs";
import fs from "node:fs/promises";
import path from "node:path";
import { Service } from "@deepseek-ai/cordis";
import { createDesktopApplication } from "./application.mjs";
import { createCapabilitySettingsHandler } from "../../../runtime/openquantum/web-capabilities/index.mjs";
import { collectDoctorReport } from "../../skill-suite/runtime/cli.mjs";

export function createDoctorHandler({ root, requestRejection, collect = collectDoctorReport }) {
  return createCapabilitySettingsHandler({
    requestRejection,
    projectRoot: root,
    surface: "OpenQuantum doctor",
    failureMessage: "环境检测暂时不可用",
    dispatch: async (_root, command) => {
      if (!command || typeof command !== "object" || command.action !== "snapshot") {
        throw new TypeError('Doctor endpoint requires { action: "snapshot" }');
      }
      return collect({ skillRoot: path.join(root, "dist/skills-suite/skills/oq-mode") });
    },
  });
}

export async function apply(ctx, { root, nodeExecutable, directory = path.join(process.env.DSH_HOME, ".openquantum/capabilities") }) {
  const application = await createDesktopApplication({ root, directory, nodeExecutable, credentials: ctx.credentials,
    confine: launch => confinedMcpLaunch(ctx.get("sandbox"), launch) });
  // Desktop prepares environments under its settings directory. Protect their
  // actual interpreter targets too, including environments installed later.
  protectExecutionRoots(ctx, { root, environment: application.settings.environments.environment });
  class CapabilityInterface extends Service {
    constructor() { super(ctx, "openquantumCapabilities"); this.application = application; }
  }
  new CapabilityInterface();
  ctx.effect(() => () => application.close(), "openquantum: drain preparations and calls");
  ctx.on("credentials/reference-updated", () => application.settings.changed());
  const desktopHtmlPath = path.join(root, "dist/desktop/app.html");
  const htmlPath = await fs.access(desktopHtmlPath).then(() => desktopHtmlPath, () => path.join(root, "dist/chatgpt/app.html"));
  const source = await fs.readFile(htmlPath, "utf8");
  const html = source.replace("<head>", '<head><meta name="openquantum-host" content="Desktop">');
  const requestRejection = (request) => ctx.openquantumWebSecurity ? ctx.openquantumWebSecurity.requestRejection(request) : ctx.connection.requestRejection(request);
  ctx.effect(() => ctx.webServer.tapIndex(value => value.replace("</head>", '<meta name="openquantum-on-demand" content="true"></head>')));
  ctx.effect(() => ctx.webServer.register({ kind: "exact", path: "/openquantum/settings", handler(request, response) {
    if (request.method !== "GET") { response.writeHead(405); response.end(); return; }
    response.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff", "referrer-policy": "no-referrer", "x-frame-options": "SAMEORIGIN" });
    response.end(html);
  } }));
  ctx.effect(() => ctx.webServer.register({ kind: "exact", path: "/openquantum/api/preparation", handler: createCapabilitySettingsHandler({
    requestRejection,
    projectRoot: root, surface: "OpenQuantum settings", dispatch: (_root, command) => application.request(command),
  }) }));
  ctx.effect(() => ctx.webServer.register({ kind: "exact", path: "/openquantum/api/oq-doctor", handler: createDoctorHandler({ root, requestRejection }) }));
}
