import { createHash } from "node:crypto";
import { projectRoot as openQuantumProjectRoot } from "../project-root.mjs";
import path from "node:path";
import { pathToFileURL } from "node:url";

import {
  dispatchRuntimeReadinessCommand,
} from "./runtime-readiness.mjs";

const MAX_REQUEST_BYTES = 64 * 1024;
const MAX_DEFAULT_MODEL_FIELD_LENGTH = 256;
const LOOPBACK_HOST = /^(?:localhost|127(?:\.\d{1,3}){3}|\[::1\])(?::\d{1,5})?$/i;
const SETTINGS_MODULE = "src/settings/server/project-settings.mjs";
const CHANNELS_MODULE = "src/channels/cc-connect.mjs";

export const name = "openquantum-web-capabilities";
export const inject = ["webServer", "connection", "credentials", "skills", "tools", "llm"];

function json(response, status, value) {
  const body = `${JSON.stringify(value)}\n`;
  response.writeHead(status, {
    "cache-control": "no-store",
    "content-length": Buffer.byteLength(body),
    "content-type": "application/json; charset=utf-8",
  });
  response.end(body);
}

export function capabilityRequestBoundary(
  request,
  { surface = "Capability settings", maxBytes = MAX_REQUEST_BYTES, requestRejection, trustedHost = process.env.OPENQUANTUM_TRUSTED_HOST } = {},
) {
  if (request.method !== "POST") {
    return { status: 405, error: `${surface} requires POST` };
  }
  const mediaType = String(request.headers["content-type"] ?? "")
    .toLowerCase()
    .split(";", 1)[0]
    .trim();
  if (mediaType !== "application/json") {
    return { status: 415, error: `${surface} require application/json` };
  }
  const host = request.headers.host;
  const originValue = request.headers.origin;
  const fetchSite = request.headers["sec-fetch-site"];
  if (
    typeof host !== "string" ||
    (typeof originValue !== "string" && !(originValue === undefined && fetchSite === undefined && LOOPBACK_HOST.test(host))) ||
    (fetchSite !== undefined && fetchSite !== "same-origin")
  ) {
    return {
      status: 403,
      error: `${surface} require a same-origin browser request`,
    };
  }
  const trustedPublicHost = trustedHost?.toLowerCase();
  if (!LOOPBACK_HOST.test(host) && host.toLowerCase() !== trustedPublicHost) {
    return { status: 403, error: `${surface} host is not trusted` };
  }
  try {
    const origin = originValue === undefined ? null : new URL(originValue);
    if (origin && (
      !["http:", "https:"].includes(origin.protocol) ||
      origin.host.toLowerCase() !== host.toLowerCase()
    )) {
      throw new Error("origin mismatch");
    }
  } catch {
    return { status: 403, error: `${surface} origin is not trusted` };
  }
  // Host/Origin headers are only a CSRF fence. Harness owns authentication,
  // including native Desktop forwarding without browser Origin headers.
  if (typeof requestRejection !== "function") return { status: 401, error: `${surface} require Harness authentication` };
  const rejection = requestRejection(request);
  if (rejection !== undefined) {
    return { status: rejection === 403 ? 403 : 401, error: `${surface} request is not authenticated or trusted` };
  }
  const declaredLength = Number(request.headers["content-length"]);
  if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
    return { status: 413, error: `${surface} request is too large` };
  }
  return null;
}

async function readJson(request) {
  const chunks = [];
  let received = 0;
  for await (const chunk of request) {
    const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    received += bytes.length;
    if (received > MAX_REQUEST_BYTES) {
      const error = new Error("Capability settings request is too large");
      error.code = "REQUEST_TOO_LARGE";
      throw error;
    }
    chunks.push(bytes);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

async function settingsModule(projectRoot) {
  return import(
    pathToFileURL(path.join(projectRoot, SETTINGS_MODULE)).href
  );
}

async function channelsModule(projectRoot) {
  return import(
    pathToFileURL(path.join(projectRoot, CHANNELS_MODULE)).href
  );
}

export async function dispatchCapabilityCommand(
  projectRoot,
  command,
  { credentials } = {},
) {
  const settings = await settingsModule(projectRoot);
  return settings.executeProjectSettingsCommand(projectRoot, command, {
    credentials,
  });
}

export async function dispatchMessageChannelCommand(projectRoot, command) {
  const channels = await channelsModule(projectRoot);
  return channels.executeMessageChannelCommand(projectRoot, command);
}

export function createCapabilitySettingsHandler({
  projectRoot = openQuantumProjectRoot,
  dispatch = dispatchCapabilityCommand,
  surface = "Capability settings",
  failureMessage = "能力设置暂时不可用",
  requestRejection,
} = {}) {
  return async (request, response) => {
    const boundary = capabilityRequestBoundary(request, { surface, requestRejection });
    if (boundary !== null) {
      json(response, boundary.status, { error: boundary.error });
      return;
    }
    try {
      const command = await readJson(request);
      json(response, 200, await dispatch(projectRoot, command));
    } catch (error) {
      if (error?.code === "REQUEST_TOO_LARGE") {
        json(response, 413, { error: error.message });
        return;
      }
      if (error?.name === "ProjectSettingsConflictError") {
        json(response, 409, { error: error.message });
        return;
      }
      if (error?.name === "DesktopPresetConflictError") {
        json(response, 409, { error: error.message, code: "DESKTOP_PRESET_CONFLICT", projectSaved: error.projectSaved === true });
        return;
      }
      if (error instanceof SyntaxError || error instanceof TypeError) {
        json(response, 400, { error: error.message });
        return;
      }
      console.error(`OpenQuantum ${surface.toLowerCase()} failed`, error);
      json(response, 500, { error: failureMessage });
    }
  };
}

export function createRuntimeReadinessHandler({
  projectRoot = openQuantumProjectRoot,
  dispatch,
  requestRejection,
} = {}) {
  if (typeof dispatch !== "function") {
    throw new TypeError("Runtime readiness handler requires dispatch()");
  }
  return createCapabilitySettingsHandler({
    projectRoot,
    dispatch,
    requestRejection,
    surface: "Runtime readiness",
    failureMessage: "运行状态暂时不可用",
  });
}

function isPlainObject(value) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function hasAsciiControlChar(value) {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code <= 0x1F || code === 0x7F) return true;
  }
  return false;
}

function validateDefaultModelField(value, field) {
  if (typeof value !== "string") {
    throw new TypeError(`默认模型 ${field} 必须是字符串`);
  }
  if (value.length > MAX_DEFAULT_MODEL_FIELD_LENGTH) {
    throw new TypeError(`默认模型 ${field} 长度不能超过 ${MAX_DEFAULT_MODEL_FIELD_LENGTH}`);
  }
  if (hasAsciiControlChar(value)) {
    throw new TypeError(`默认模型 ${field} 不能包含控制字符`);
  }
  const trimmed = value.trim();
  if (value.length > 0 && trimmed.length === 0) {
    throw new TypeError(`默认模型 ${field} 不能仅包含空白字符`);
  }
  return trimmed;
}

function selectionRevision(provider, model) {
  return createHash("sha256")
    .update(JSON.stringify([provider, model]))
    .digest("hex")
    .slice(0, 16);
}

function serializeDefaultModelSelection(selection) {
  const provider = typeof selection?.provider === "string" ? selection.provider : "";
  const model = typeof selection?.model === "string" ? selection.model : "";
  return {
    provider,
    model,
    revision: selectionRevision(provider, model),
  };
}

function validateExpectedRevision(value) {
  if (typeof value !== "string" || value.length === 0 || value.length > 64 || hasAsciiControlChar(value)) {
    throw new TypeError("默认模型 expectedRevision 格式无效");
  }
  return value;
}

class DefaultModelConflictError extends Error {
  constructor() {
    super("默认模型已被其他会话更新，请刷新后重试");
    this.name = "ProjectSettingsConflictError";
  }
}

export async function dispatchDefaultModelCommand(command, { agentDefaultModel, llm } = {}) {
  if (
    !agentDefaultModel ||
    typeof agentDefaultModel.currentSelection !== "function" ||
    typeof agentDefaultModel.saveSelection !== "function"
  ) {
    throw new Error("Default model service is unavailable");
  }
  if (!isPlainObject(command)) {
    throw new TypeError("默认模型命令必须是 JSON 对象");
  }
  const keys = Object.keys(command);
  if (command.action === "get") {
    if (keys.length !== 1 || !Object.hasOwn(command, "action")) {
      throw new TypeError("默认模型读取命令包含多余字段");
    }
    return serializeDefaultModelSelection(agentDefaultModel.currentSelection());
  }
  if (command.action === "set") {
    const allowedKeys = new Set(["action", "provider", "model", "expectedRevision"]);
    if (
      !Object.hasOwn(command, "action") ||
      !Object.hasOwn(command, "provider") ||
      !Object.hasOwn(command, "model") ||
      keys.some((key) => !allowedKeys.has(key))
    ) {
      throw new TypeError("默认模型保存命令仅接受 action、provider、model 和可选 expectedRevision 字段");
    }
    const provider = validateDefaultModelField(command.provider, "provider");
    const model = validateDefaultModelField(command.model, "model");
    if ((provider === "") !== (model === "")) {
      throw new TypeError("默认模型 provider 和 model 必须同时为空或同时非空");
    }
    const current = serializeDefaultModelSelection(agentDefaultModel.currentSelection());
    if (Object.hasOwn(command, "expectedRevision") && command.expectedRevision !== undefined) {
      const expected = validateExpectedRevision(command.expectedRevision);
      if (expected !== current.revision) {
        throw new DefaultModelConflictError();
      }
    }
    if (provider !== "" && llm && typeof llm.listProviders === "function") {
      const providers = await llm.listProviders();
      const registered = Array.isArray(providers)
        && providers.some((entry) => (typeof entry === "string" ? entry : entry?.id) === provider);
      if (!registered) {
        throw new TypeError("指定的默认模型提供方未注册或不可用");
      }
      if (typeof llm.listModels === "function") {
        const models = await llm.listModels(provider);
        if (Array.isArray(models) && models.length > 0 && !models.some((entry) => (typeof entry === "string" ? entry : entry?.id) === model)) {
          throw new TypeError("指定的默认模型不在该提供方的可用列表中");
        }
      }
    }
    await agentDefaultModel.saveSelection({ provider, model });
    return serializeDefaultModelSelection(agentDefaultModel.currentSelection());
  }
  throw new TypeError("未知默认模型命令");
}

export function createDefaultModelHandler({
  projectRoot = openQuantumProjectRoot,
  agentDefaultModel,
  llm,
  requestRejection,
} = {}) {
  if (
    !agentDefaultModel ||
    typeof agentDefaultModel.currentSelection !== "function" ||
    typeof agentDefaultModel.saveSelection !== "function"
  ) {
    throw new TypeError("Default model handler requires agentDefaultModel");
  }
  return createCapabilitySettingsHandler({
    projectRoot,
    requestRejection,
    surface: "Default model settings",
    failureMessage: "默认模型设置暂时不可用",
    dispatch: (_root, command) => dispatchDefaultModelCommand(command, { agentDefaultModel, llm }),
  });
}

export function apply(ctx, { channels = true, adaptive = false } = {}) {
  const requestRejection = (request) => ctx.openquantumWebSecurity ? ctx.openquantumWebSecurity.requestRejection(request) : ctx.connection.requestRejection(request);
  if (!channels) ctx.effect(() => ctx.webServer.tapIndex(html => html.replace("</head>", '<meta name="openquantum-channels" content="disabled" />\n</head>')), "openquantum: capability navigation");
  const capabilityHandler = createCapabilitySettingsHandler({
    requestRejection,
    dispatch: (projectRoot, command) =>
      dispatchCapabilityCommand(projectRoot, command, {
        credentials: ctx.credentials,
      }),
  });
  const channelHandler = createCapabilitySettingsHandler({
    requestRejection,
    dispatch: dispatchMessageChannelCommand,
    surface: "Message channel settings",
    failureMessage: "消息渠道设置暂时不可用",
  });
  const runtimeReadinessHandler = createRuntimeReadinessHandler({
    requestRejection,
    dispatch: (projectRoot, command) =>
      dispatchRuntimeReadinessCommand(projectRoot, command, { ctx }),
  });
  const routes = [
    ...(!adaptive ? [["/openquantum/api/capabilities", capabilityHandler, "openquantum: capability settings API"]] : []),
    ["/openquantum/api/channels", channelHandler, "openquantum: message channel settings API"],
    ["/openquantum/api/runtime-readiness", runtimeReadinessHandler, "openquantum: runtime readiness API"],
  ];
  for (const [routePath, handler, label] of routes) {
    ctx.effect(() => ctx.webServer.register({
        kind: "exact",
        path: routePath,
        handler,
      }), label);
  }
  if (typeof ctx.inject === "function") {
    ctx.inject(["agentDefaultModel"], (scope) => {
      const defaultModelHandler = createDefaultModelHandler({
        requestRejection,
        agentDefaultModel: scope.agentDefaultModel,
        llm: ctx.llm,
      });
      scope.effect(
        () => scope.webServer.register({
          kind: "exact",
          path: "/openquantum/api/default-model",
          handler: defaultModelHandler,
        }),
        "openquantum: default model API",
      );
    });
  }
}
