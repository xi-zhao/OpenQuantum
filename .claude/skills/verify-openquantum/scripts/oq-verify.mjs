#!/usr/bin/env node
/**
 * Self-contained OpenQuantum verification harness (Node 24 built-ins + Chrome CDP).
 *
 * Subcommands:
 *   launch   --run-dir DIR [--mode desktop-web|web] [--port 0] [--with-mock-llm] [--mock-reply TEXT] [--timeout-ms 45000]
 *   doctor   --run-dir DIR
 *   browser  --run-dir DIR <click|fill|select|press|wait|reload|snapshot|screenshot|eval> [options]
 *   api      --run-dir DIR --path /openquantum/api/... [--method POST] [--body JSON] [--out FILE]
 *   cli      --run-dir DIR [--out FILE] -- <oq args...>
 *   cleanup  --run-dir DIR
 */
import { execFileSync, spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import fsp from "node:fs/promises";
import http from "node:http";
import net from "node:net";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath, pathToFileURL } from "node:url";

const SCRIPT_PATH = fileURLToPath(import.meta.url);
const REPO_ROOT = path.resolve(path.dirname(SCRIPT_PATH), "../../../..");
const CHROME_CANDIDATES = [
  process.env.CHROME_BIN,
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/Applications/Chromium.app/Contents/MacOS/Chromium",
  "google-chrome",
  "chromium",
  "chromium-browser",
].filter(Boolean);

function parseCli(argv) {
  const dash = argv.indexOf("--");
  const head = dash >= 0 ? argv.slice(0, dash) : argv;
  const passthrough = dash >= 0 ? argv.slice(dash + 1) : [];
  const positionals = [];
  const flags = {};
  for (let i = 0; i < head.length; i += 1) {
    const token = head[i];
    if (!token.startsWith("--")) {
      positionals.push(token);
      continue;
    }
    const eq = token.indexOf("=");
    if (eq > 0) {
      flags[token.slice(2, eq)] = token.slice(eq + 1);
      continue;
    }
    const key = token.slice(2);
    const next = head[i + 1];
    if (next === undefined || next.startsWith("--")) {
      flags[key] = true;
    } else {
      flags[key] = next;
      i += 1;
    }
  }
  return { positionals, flags, passthrough };
}

function requireFlag(flags, name) {
  const value = flags[name];
  if (typeof value !== "string" || value.length === 0) {
    throw new Error(`Missing required flag --${name}`);
  }
  return value;
}

function isPidAlive(pid) {
  if (!Number.isSafeInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error?.code !== "ESRCH";
  }
}

async function stopProcessGroup(pid) {
  if (!Number.isSafeInteger(pid) || pid <= 0) return;
  const target = process.platform === "win32" ? pid : -pid;
  for (const signal of ["SIGTERM", "SIGKILL"]) {
    if (!isPidAlive(pid)) return;
    try {
      process.kill(target, signal);
    } catch (error) {
      if (error?.code === "ESRCH") {
        try {
          process.kill(pid, signal);
        } catch {
          return;
        }
      }
    }
    const deadline = Date.now() + (signal === "SIGTERM" ? 2500 : 2000);
    while (Date.now() < deadline) {
      if (!isPidAlive(pid)) return;
      await delay(50);
    }
  }
}

function findFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : 0;
      server.close((err) => (err ? reject(err) : resolve(port)));
    });
  });
}

function resolveChromeBinary() {
  for (const candidate of CHROME_CANDIDATES) {
    if (candidate.includes(path.sep)) {
      if (fs.existsSync(candidate)) return candidate;
      continue;
    }
    const found = spawnSync(process.platform === "win32" ? "where" : "which", [candidate], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
    if (found.status === 0 && found.stdout.trim()) {
      return found.stdout.trim().split(/\r?\n/)[0];
    }
  }
  throw new Error("Chrome or Chromium binary not found. Set CHROME_BIN to a valid Chrome executable.");
}

function currentGitHead() {
  try {
    return execFileSync("git", ["rev-parse", "--short", "HEAD"], {
      cwd: REPO_ROOT,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return "unknown";
  }
}

function resolveCanonicalPath(rawPath) {
  const abs = path.resolve(rawPath);
  const parts = [];
  let cursor = abs;
  while (!fs.existsSync(cursor)) {
    const parent = path.dirname(cursor);
    if (parent === cursor) break;
    parts.unshift(path.basename(cursor));
    cursor = parent;
  }
  const realBase = fs.existsSync(cursor) ? fs.realpathSync(cursor) : cursor;
  return parts.length ? path.join(realBase, ...parts) : realBase;
}

function readState(runDir) {
  const statePath = path.join(resolveCanonicalPath(runDir), "state.json");
  if (!fs.existsSync(statePath)) {
    throw new Error(`No verification instance found at ${statePath}. Run "launch" first.`);
  }
  return JSON.parse(fs.readFileSync(statePath, "utf8"));
}

function writeJsonFile(filePath, value) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

function redactToken(text) {
  return String(text).replace(/([?&]token=)[^\s"'&]+/gi, "$1[redacted]");
}

async function runMockLlmServer(flags) {
  const port = Number(requireFlag(flags, "port"));
  const replyText = typeof flags.reply === "string" && flags.reply ? flags.reply : "OPENQUANTUM_MOCK_LLM_OK";
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", `http://127.0.0.1:${port}`);
    if (req.method === "GET" && url.pathname === "/health") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ ok: true }));
      return;
    }
    if (req.method === "GET" && (url.pathname === "/v1/models" || url.pathname === "/models")) {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({
        object: "list",
        data: [
          { id: "mock-quantum-chat", object: "model", owned_by: "openquantum-verify" },
          { id: "mock-quantum-reasoner", object: "model", owned_by: "openquantum-verify" },
        ],
      }));
      return;
    }
    if (req.method === "POST" && (url.pathname === "/v1/chat/completions" || url.pathname === "/chat/completions")) {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      let body = {};
      try {
        body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      } catch {
        body = {};
      }
      const model = typeof body.model === "string" ? body.model : "mock-quantum-chat";
      if (body.stream === false) {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({
          id: "chatcmpl-oq-verify",
          object: "chat.completion",
          created: Math.floor(Date.now() / 1000),
          model,
          choices: [{ index: 0, message: { role: "assistant", content: replyText }, finish_reason: "stop" }],
          usage: { prompt_tokens: 8, completion_tokens: 4, total_tokens: 12 },
        }));
        return;
      }
      res.writeHead(200, {
        "content-type": "text/event-stream; charset=utf-8",
        "cache-control": "no-cache",
      });
      const first = {
        id: "chatcmpl-oq-verify",
        object: "chat.completion.chunk",
        created: Math.floor(Date.now() / 1000),
        model,
        choices: [{ index: 0, delta: { role: "assistant", content: replyText }, finish_reason: null }],
      };
      const done = {
        id: "chatcmpl-oq-verify",
        object: "chat.completion.chunk",
        created: Math.floor(Date.now() / 1000),
        model,
        choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
        usage: { prompt_tokens: 8, completion_tokens: 4, total_tokens: 12 },
      };
      res.write(`data: ${JSON.stringify(first)}\n\n`);
      res.write(`data: ${JSON.stringify(done)}\n\n`);
      res.end("data: [DONE]\n\n");
      return;
    }
    res.writeHead(404, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: `Mock LLM unhandled route: ${req.method} ${url.pathname}` }));
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", resolve);
  });
  for (const sig of ["SIGINT", "SIGTERM"]) {
    process.once(sig, () => {
      server.closeAllConnections?.();
      server.close(() => process.exit(0));
    });
  }
}

class CdpClient {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.socket = null;
    this.nextId = 0;
    this.pending = new Map();
  }

  async connect(timeoutMs = 5000) {
    this.socket = new WebSocket(this.wsUrl);
    this.socket.addEventListener("message", (event) => {
      const msg = JSON.parse(event.data);
      if (msg.id === undefined) return;
      const entry = this.pending.get(msg.id);
      if (!entry) return;
      this.pending.delete(msg.id);
      clearTimeout(entry.timer);
      if (msg.error) {
        entry.reject(new Error(`CDP ${entry.method}: ${msg.error.message}`));
      } else if (msg.result?.exceptionDetails) {
        const text =
          msg.result.exceptionDetails.exception?.description ||
          msg.result.exceptionDetails.text ||
          "Evaluation threw an exception";
        entry.reject(new Error(`Browser eval error: ${text}`));
      } else {
        entry.resolve(msg.result);
      }
    });
    const abortAll = (reason) => {
      for (const entry of this.pending.values()) {
        clearTimeout(entry.timer);
        entry.reject(new Error(reason));
      }
      this.pending.clear();
    };
    this.socket.addEventListener("close", () => abortAll("CDP socket closed"));
    this.socket.addEventListener("error", () => abortAll("CDP socket error"));
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("CDP connection timed out")), timeoutMs);
      this.socket.addEventListener("open", () => { clearTimeout(timer); resolve(); }, { once: true });
      this.socket.addEventListener("error", () => { clearTimeout(timer); reject(new Error("CDP connection failed")); }, { once: true });
    });
  }

  send(method, params = {}, timeoutMs = 15000) {
    return new Promise((resolve, reject) => {
      const id = ++this.nextId;
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`CDP timeout: ${method}`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer, method });
      this.socket.send(JSON.stringify({ id, method, params }));
    });
  }

  async evaluate(expression) {
    const res = await this.send("Runtime.evaluate", {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    return res.result?.value;
  }

  close() {
    if (this.socket && this.socket.readyState <= WebSocket.OPEN) {
      this.socket.close();
    }
  }
}

async function openCdp(state) {
  const targets = await (await fetch(`http://127.0.0.1:${state.cdpPort}/json/list`, {
    signal: AbortSignal.timeout(4000),
  })).json();
  const page = targets.find((t) => t.type === "page" && t.webSocketDebuggerUrl);
  if (!page) throw new Error("No Chrome page target available over CDP");
  const cdp = new CdpClient(page.webSocketDebuggerUrl);
  await cdp.connect();
  return cdp;
}

class FatalConditionError extends Error {}

async function waitForCondition(fn, { timeoutMs = 15000, intervalMs = 100, label = "condition" } = {}) {
  const deadline = Date.now() + timeoutMs;
  let lastError = null;
  while (Date.now() < deadline) {
    try {
      const value = await fn();
      if (value) return value;
    } catch (error) {
      if (error instanceof FatalConditionError) throw error;
      lastError = error;
    }
    await delay(intervalMs);
  }
  const suffix = lastError ? ` (last error: ${lastError.message})` : "";
  throw new Error(`Timed out waiting for ${label} after ${timeoutMs}ms${suffix}`);
}

const DOM_FINDER_LIB = `
function resolveDoc(frameSelector) {
  if (!frameSelector) return document;
  const frame = document.querySelector(frameSelector);
  if (!frame || !frame.contentDocument) return null;
  return frame.contentDocument;
}
function isVisible(el) {
  if (!el || el.hidden || el.closest("[inert]")) return false;
  const style = el.ownerDocument.defaultView.getComputedStyle(el);
  if (style.display === "none" || style.visibility === "hidden" || Number(style.opacity) === 0) return false;
  const rect = el.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}
function accessibleName(el) {
  const aria = el.getAttribute("aria-label");
  if (aria && aria.trim()) return aria.trim();
  const labelledBy = el.getAttribute("aria-labelledby");
  if (labelledBy) {
    const parts = labelledBy.split(/\\s+/).map((id) => el.ownerDocument.getElementById(id)?.textContent?.trim()).filter(Boolean);
    if (parts.length) return parts.join(" ");
  }
  if (el.id) {
    const lbl = el.ownerDocument.querySelector('label[for="' + CSS.escape(el.id) + '"]');
    if (lbl?.textContent?.trim()) return lbl.textContent.trim();
  }
  const parentLabel = el.closest("label");
  if (parentLabel && ["INPUT", "SELECT", "TEXTAREA"].includes(el.tagName)) {
    const clone = parentLabel.cloneNode(true);
    for (const c of clone.querySelectorAll("input,select,textarea")) c.remove();
    const txt = clone.textContent?.trim();
    if (txt) return txt;
  }
  if (el.getAttribute("title")) return el.getAttribute("title").trim();
  if (el.getAttribute("placeholder") && ["INPUT", "TEXTAREA"].includes(el.tagName)) return el.getAttribute("placeholder").trim();
  return (el.textContent || "").replace(/\\s+/g, " ").trim();
}
function implicitRole(el) {
  const explicit = el.getAttribute("role");
  if (explicit) return explicit;
  const tag = el.tagName;
  if (tag === "BUTTON") return "button";
  if (tag === "A" && el.hasAttribute("href")) return "link";
  if (tag === "SELECT") return "combobox";
  if (tag === "TEXTAREA") return "textbox";
  if (tag === "INPUT") {
    const type = (el.getAttribute("type") || "text").toLowerCase();
    if (type === "checkbox") return "checkbox";
    if (type === "radio") return "radio";
    if (type === "search") return "searchbox";
    if (type === "button" || type === "submit") return "button";
    return "textbox";
  }
  if (/^H[1-6]$/.test(tag)) return "heading";
  return "";
}
function findTarget(doc, opts) {
  if (!doc) return null;
  const root = opts.within ? (Array.from(doc.querySelectorAll(opts.within)).find(isVisible) || doc.querySelector(opts.within)) : doc;
  if (!root) return null;
  if (opts.selector) {
    const all = Array.from(root.querySelectorAll(opts.selector));
    return all.find(isVisible) || all[0] || null;
  }
  if (opts.role) {
    const all = Array.from(root.querySelectorAll("*")).filter((el) => isVisible(el) && implicitRole(el) === opts.role);
    if (!opts.name) return all[0] || null;
    const exact = all.find((el) => accessibleName(el) === opts.name);
    if (exact) return exact;
    return all.find((el) => accessibleName(el).includes(opts.name)) || null;
  }
  if (opts.text) {
    const all = Array.from(root.querySelectorAll("button,a,label,span,p,h1,h2,h3,h4,div,li,summary")).filter((el) => isVisible(el));
    const exact = all.find((el) => (el.textContent || "").replace(/\\s+/g, " ").trim() === opts.text);
    if (exact) return exact;
    return all.find((el) => (el.textContent || "").includes(opts.text)) || null;
  }
  return null;
}
`;

async function importRepoModule(relPath) {
  return import(pathToFileURL(path.join(REPO_ROOT, relPath)).href);
}

async function isSkillSuiteBuiltCurrent() {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, "package.json"), "utf8"));
    const releasePath = path.join(REPO_ROOT, "dist/skills-suite/release.json");
    const catalogPath = path.join(REPO_ROOT, "dist/skills-suite/skills/oq-mode/assets/catalog.json");
    if (!fs.existsSync(releasePath) || !fs.existsSync(catalogPath)) return false;
    const release = JSON.parse(fs.readFileSync(releasePath, "utf8"));
    if (release.version !== pkg.version) return false;
    const { SUITE_TOP_LEVEL_SKILLS } = await importRepoModule("src/skill-suite/runtime/installer.mjs");
    for (const skill of SUITE_TOP_LEVEL_SKILLS) {
      if (!fs.existsSync(path.join(REPO_ROOT, "dist/skills-suite/skills", skill, "SKILL.md"))) return false;
    }
    return true;
  } catch {
    return false;
  }
}

async function prepareDesktopWebHome(dshHome) {
  const desktopArtifacts = path.join(REPO_ROOT, "dist/desktop");
  if (!fs.existsSync(path.join(desktopArtifacts, "app.html")) || !fs.existsSync(path.join(desktopArtifacts, "capabilities.json"))) {
    const { buildChatgpt } = await importRepoModule("scripts/build-chatgpt.mjs");
    await buildChatgpt({ root: REPO_ROOT, output: desktopArtifacts, host: "desktop" });
  }
  if (!(await isSkillSuiteBuiltCurrent())) {
    const { buildSkillSuite } = await importRepoModule("scripts/build-skill-suite.mjs");
    await buildSkillSuite({ root: REPO_ROOT, verify: false });
  }
  const { prepareOpenQuantumHarnessHome } = await importRepoModule("scripts/lib/prepare-harness-home.mjs");
  const { desktopPreset } = await importRepoModule("scripts/lib/desktop-profile-config.mjs");
  const { desktopModelRoutes, desktopModelDefault } = await importRepoModule("scripts/lib/desktop-model-routes.mjs");
  const { productUiOverlay } = await importRepoModule("scripts/lib/product-ui-policy.mjs");

  await prepareOpenQuantumHarnessHome({ harnessHome: dshHome, projectRoot: REPO_ROOT, profileName: "web" });

  // Switch the isolated preset to on-demand capability loading (matching Desktop)
  // so fresh sessions start without requiring optional Python MCP installs first.
  const presetSource = await fsp.readFile(path.join(REPO_ROOT, "runtime/openquantum/agent-presets/openquantum/agent.cordis.yml"), "utf8");
  await fsp.writeFile(
    path.join(dshHome, ".agent-presets/openquantum/agent.cordis.yml"),
    desktopPreset(presetSource, REPO_ROOT, process.execPath, { onDemand: true }),
    "utf8",
  );

  // Prune untouched placeholder routes independently of any developer <repo>/.env
  // so empty DSH_HOME always boots with zero pre-configured gateways.
  const routesPath = path.join(dshHome, "profiles/model-routes.cordis.yml");
  const routesSource = await fsp.readFile(routesPath, "utf8");
  const cleanedEnv = {
    ...process.env,
    OPENQUANTUM_PUBLIC_API_KEY: "",
    OPENQUANTUM_PRIVATE_API_KEY: "",
    OPENQUANTUM_PUBLIC_BASE_URL: "",
    OPENQUANTUM_PRIVATE_BASE_URL: "",
  };
  const pruned = await desktopModelRoutes(routesSource, dshHome, dshHome, cleanedEnv);
  await fsp.writeFile(routesPath, pruned.content, "utf8");

  const patchPath = path.join(dshHome, "cordis.patch.yml");
  const deploymentPatch = await fsp.readFile(path.join(REPO_ROOT, "runtime/openquantum/cordis.patch.yml"), "utf8");
  const effectivePatch = desktopModelDefault(deploymentPatch, pruned.content, pruned.removed);
  const uiOverlay = await productUiOverlay(REPO_ROOT, { desktop: true });
  const desktopWebOverlay = [
    "- insert:",
    "    - id: openquantum-capability-host",
    "      name: '@openquantum/harness-capability-host'",
    "      inject: [credentials, webServer, connection, tools, sandboxPolicy]",
    "- id: openquantum-web-branding",
    "  config:",
    "    minimalUi: true",
    "    minimalSettings: true",
    "- id: openquantum-web-capabilities",
    "  config:",
    "    channels: false",
    "    adaptive: true",
    "- id: openquantum-web-learning",
    "  disabled: true",
  ].join("\n");
  await fsp.writeFile(patchPath, `${effectivePatch}\n${desktopWebOverlay}\n${uiOverlay}\n`, "utf8");
}

async function cmdLaunch(flags) {
  const runDir = resolveCanonicalPath(requireFlag(flags, "run-dir"));
  const mode = typeof flags.mode === "string" ? flags.mode : "desktop-web";
  if (mode !== "desktop-web" && mode !== "web") {
    throw new Error(`Invalid --mode "${mode}". Use "desktop-web" (default) or "web".`);
  }
  const harnessBin = path.join(REPO_ROOT, "node_modules/@deepseek-ai/dsh/lib/bin.js");
  if (!fs.existsSync(harnessBin)) {
    throw new Error(`Missing DeepSeek Harness binary at ${harnessBin}. Run "npm ci" in ${REPO_ROOT} first.`);
  }
  const timeoutMs = Number(flags["timeout-ms"] ?? 45000);
  const port = flags.port && Number(flags.port) > 0 ? Number(flags.port) : await findFreePort();
  const cdpPort = await findFreePort();
  const origin = `http://127.0.0.1:${port}`;
  const dshHome = path.join(runDir, "dsh");
  const oqHome = path.join(runDir, "oq-home");
  const workspaceDir = path.join(runDir, "workspace");
  const chromeProfile = path.join(runDir, "chrome-profile");
  const logsDir = path.join(runDir, "logs");
  fs.mkdirSync(dshHome, { recursive: true, mode: 0o700 });
  fs.mkdirSync(oqHome, { recursive: true, mode: 0o700 });
  fs.mkdirSync(workspaceDir, { recursive: true, mode: 0o700 });
  fs.mkdirSync(chromeProfile, { recursive: true, mode: 0o700 });
  fs.mkdirSync(logsDir, { recursive: true, mode: 0o700 });

  const startedPids = [];
  let mockLlmPid = null;
  let mockLlmUrl = null;
  let harnessPid = null;
  let chromePid = null;

  try {
    if (mode === "desktop-web") {
      await prepareDesktopWebHome(dshHome);
    }

    if (flags["with-mock-llm"]) {
      const mockPort = await findFreePort();
      mockLlmUrl = `http://127.0.0.1:${mockPort}`;
      const mockLog = fs.openSync(path.join(logsDir, "mock-llm.log"), "a", 0o600);
      const mockChild = spawn(
        process.execPath,
        [SCRIPT_PATH, "__mock-llm", "--port", String(mockPort), ...(typeof flags["mock-reply"] === "string" ? ["--reply", flags["mock-reply"]] : [])],
        { cwd: REPO_ROOT, detached: true, stdio: ["ignore", mockLog, mockLog] },
      );
      fs.closeSync(mockLog);
      mockChild.unref();
      mockLlmPid = mockChild.pid;
      startedPids.push(mockLlmPid);
      await waitForCondition(async () => {
        const res = await fetch(`${mockLlmUrl}/health`, { signal: AbortSignal.timeout(1000) });
        return res.ok;
      }, { timeoutMs: 8000, label: "mock LLM server" });
    }

    const harnessLogPath = path.join(logsDir, "harness.log");
    const harnessArgs = mode === "desktop-web"
      ? [harnessBin, "web", "--host", "127.0.0.1", "--port", String(port), "--trusted-host", `127.0.0.1:${port}`]
      : [path.join(REPO_ROOT, "scripts/run-harness.mjs"), "--port", String(port), "--trusted-host", `127.0.0.1:${port}`];
    const harnessEnv = {
      ...process.env,
      DSH_HOME: dshHome,
      OPENQUANTUM_HOME: oqHome,
      OPENQUANTUM_CONFIG_PATH: path.join(oqHome, "config.json"),
      OPENQUANTUM_CACHE_DIR: path.join(oqHome, "cache"),
      OPENQUANTUM_WORKSPACE_ROOT: workspaceDir,
      OPENQUANTUM_NODE_EXECUTABLE: process.execPath,
      OPENQUANTUM_PUBLIC_API_KEY: "",
      OPENQUANTUM_PRIVATE_API_KEY: "",
      OPENQUANTUM_PUBLIC_BASE_URL: "",
      OPENQUANTUM_PRIVATE_BASE_URL: "",
      DSH_TELEMETRY_DISABLED: "1",
      // Force Harness's shipped in-browser directory picker instead of OS modal pickers.
      SSH_TTY: process.env.SSH_TTY || "oq-verify-browse",
    };
    delete harnessEnv.OPENQUANTUM_UPDATE_CHECK;
    const harnessChild = spawn(
      process.execPath,
      harnessArgs,
      {
        cwd: REPO_ROOT,
        detached: true,
        env: harnessEnv,
        stdio: ["ignore", "pipe", "pipe"],
      },
    );
    harnessPid = harnessChild.pid;
    startedPids.push(harnessPid);

    let launchUrl = null;
    let exitedCode = null;
    const logStream = fs.createWriteStream(harnessLogPath, { flags: "a", mode: 0o600 });
    const handleChunk = (chunk) => {
      const text = chunk.toString("utf8");
      const match = text.match(/https?:\/\/127\.0\.0\.1:\d+\/\?token=[^\s]+/);
      if (match && !launchUrl) launchUrl = match[0];
      logStream.write(redactToken(text));
    };
    harnessChild.stdout.on("data", handleChunk);
    harnessChild.stderr.on("data", handleChunk);
    harnessChild.once("exit", (code) => { exitedCode = code ?? 1; });

    await waitForCondition(async () => {
      if (exitedCode !== null) throw new FatalConditionError(`Harness exited early with code ${exitedCode}; inspect ${harnessLogPath}`);
      return Boolean(launchUrl);
    }, { timeoutMs, label: "dsh web launch URL" });

    harnessChild.stdout.destroy();
    harnessChild.stderr.destroy();
    logStream.end();
    harnessChild.unref();

    // Exchange one-time-style launch token for authority-bound session cookie
    const authRes = await fetch(launchUrl, { redirect: "manual", signal: AbortSignal.timeout(5000) });
    if (authRes.status !== 303) {
      throw new Error(`Expected 303 cookie redirect from launch URL, got ${authRes.status}`);
    }
    const setCookie = authRes.headers.get("set-cookie") || "";
    const cookie = setCookie.split(";")[0]?.trim();
    if (!cookie || !cookie.startsWith("dsh-auth-")) {
      throw new Error("Harness did not issue expected dsh-auth cookie");
    }

    // Verify readiness API answers 200 before launching Chrome
    const readyRes = await fetch(`${origin}/openquantum/api/runtime-readiness`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie, origin },
      body: JSON.stringify({ action: "snapshot" }),
      signal: AbortSignal.timeout(5000),
    });
    if (!readyRes.ok) {
      throw new Error(`Runtime readiness endpoint failed with HTTP ${readyRes.status}`);
    }

    const chromeBin = resolveChromeBinary();
    const chromeLog = fs.openSync(path.join(logsDir, "chrome.log"), "a", 0o600);
    const chromeChild = spawn(
      chromeBin,
      [
        "--headless=new",
        "--disable-gpu",
        "--no-first-run",
        "--no-default-browser-check",
        "--lang=zh-CN",
        "--window-size=1280,840",
        `--remote-debugging-port=${cdpPort}`,
        `--user-data-dir=${chromeProfile}`,
        "about:blank",
      ],
      {
        cwd: REPO_ROOT,
        detached: true,
        env: { ...process.env, LANG: "zh_CN.UTF-8", LC_ALL: "zh_CN.UTF-8", LANGUAGE: "zh_CN:zh" },
        stdio: ["ignore", chromeLog, chromeLog],
      },
    );
    fs.closeSync(chromeLog);
    chromeChild.unref();
    chromePid = chromeChild.pid;
    startedPids.push(chromePid);

    await waitForCondition(async () => {
      const list = await (await fetch(`http://127.0.0.1:${cdpPort}/json/list`, { signal: AbortSignal.timeout(1000) })).json();
      return Array.isArray(list) && list.some((t) => t.type === "page" && t.webSocketDebuggerUrl);
    }, { timeoutMs: 12000, label: "Chrome CDP endpoint" });

    const state = {
      runDir,
      mode,
      repoRoot: REPO_ROOT,
      port,
      origin,
      cdpPort,
      harnessPid,
      chromePid,
      mockLlmPid,
      mockLlmUrl,
      dshHome,
      oqHome,
      workspaceDir,
      cookie,
      gitHead: currentGitHead(),
      startedAt: new Date().toISOString(),
    };

    const cdp = await openCdp(state);
    try {
      await cdp.send("Page.enable");
      await cdp.send("Page.navigate", { url: launchUrl });
      await waitForCondition(async () => {
        const info = await cdp.evaluate(`({
          origin: location.origin,
          search: location.search,
          ready: Boolean(document.querySelector(".oq-brand-name, .oq-settings-trigger, [data-composer-seat] textarea")),
          title: document.title
        })`);
        return info && info.origin === origin && info.search === "" && info.ready;
      }, { timeoutMs: 25000, label: "OpenQuantum workbench UI ready" });
    } finally {
      cdp.close();
    }

    const statePath = path.join(runDir, "state.json");
    fs.writeFileSync(statePath, `${JSON.stringify(state, null, 2)}\n`, { mode: 0o600 });

    console.log(JSON.stringify({
      ok: true,
      mode,
      runDir,
      origin,
      dshHome,
      oqHome,
      workspaceDir,
      mockLlmUrl,
      harnessPid,
      chromePid,
      mockLlmPid,
      gitHead: state.gitHead,
    }, null, 2));
  } catch (error) {
    for (const pid of startedPids.reverse()) {
      await stopProcessGroup(pid);
    }
    throw error;
  }
}

async function cmdDoctor(flags) {
  const runDir = resolveCanonicalPath(requireFlag(flags, "run-dir"));
  const state = readState(runDir);
  const checks = {
    harnessAlive: isPidAlive(state.harnessPid),
    chromeAlive: isPidAlive(state.chromePid),
    mockLlmHealthy: state.mockLlmUrl ? false : "not_configured",
    unauthRejected: false,
    indexHealthy: false,
    readinessApiHealthy: false,
    browserReady: false,
    cliSuiteBuilt: await isSkillSuiteBuiltCurrent(),
  };
  let readinessSummary = null;
  let browserInfo = null;

  if (state.mockLlmUrl) {
    try {
      const r = await fetch(`${state.mockLlmUrl}/health`, { signal: AbortSignal.timeout(2000) });
      checks.mockLlmHealthy = r.ok;
    } catch {
      checks.mockLlmHealthy = false;
    }
  }

  try {
    const unauth = await fetch(`${state.origin}/`, { signal: AbortSignal.timeout(3000) });
    checks.unauthRejected = unauth.status === 401;
  } catch {
    checks.unauthRejected = false;
  }

  try {
    const idx = await fetch(`${state.origin}/`, {
      headers: { cookie: state.cookie },
      signal: AbortSignal.timeout(3000),
    });
    const html = await idx.text();
    checks.indexHealthy = idx.status === 200 && html.includes("OpenQuantum");
  } catch {
    checks.indexHealthy = false;
  }

  try {
    const ready = await fetch(`${state.origin}/openquantum/api/runtime-readiness`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie: state.cookie, origin: state.origin },
      body: JSON.stringify({ action: "snapshot" }),
      signal: AbortSignal.timeout(5000),
    });
    if (ready.ok) {
      const body = await ready.json();
      checks.readinessApiHealthy = Array.isArray(body?.checks);
      readinessSummary = (body?.checks ?? []).map((c) => ({ id: c.id, state: c.state, count: c.items?.length ?? 0 }));
    }
  } catch {
    checks.readinessApiHealthy = false;
  }

  if (checks.chromeAlive) {
    try {
      const cdp = await openCdp(state);
      try {
        browserInfo = await cdp.evaluate(`({
          origin: location.origin,
          pathname: location.pathname,
          search: location.search,
          lang: document.documentElement.lang,
          title: document.title,
          hasBrand: Boolean(document.querySelector(".oq-brand-name")),
          hasComposer: Boolean(document.querySelector("[data-composer-seat] textarea")),
          hasMinimalSettingsTrigger: Boolean(document.querySelector(".oq-settings-trigger"))
        })`);
        checks.browserReady = Boolean(
          browserInfo &&
          browserInfo.origin === state.origin &&
          browserInfo.search === "" &&
          (browserInfo.hasBrand || browserInfo.hasComposer || browserInfo.hasMinimalSettingsTrigger),
        );
      } finally {
        cdp.close();
      }
    } catch {
      checks.browserReady = false;
    }
  }

  const ok = Object.values(checks).every((v) => v === true || v === "not_configured");
  console.log(JSON.stringify({
    ok,
    mode: state.mode ?? "web",
    origin: state.origin,
    runDir: state.runDir,
    dshHome: state.dshHome,
    mockLlmUrl: state.mockLlmUrl,
    gitHead: state.gitHead,
    currentHead: currentGitHead(),
    checks,
    browserInfo,
    readinessSummary,
  }, null, 2));
  if (!ok) process.exitCode = 1;
}

async function cmdBrowser(action, flags) {
  const runDir = resolveCanonicalPath(requireFlag(flags, "run-dir"));
  const state = readState(runDir);
  const timeoutMs = Number(flags["timeout-ms"] ?? 12000);
  const frameSelector = typeof flags.frame === "string" ? flags.frame : null;
  const targetOpts = {
    within: typeof flags.within === "string" ? flags.within : null,
    selector: typeof flags.selector === "string" ? flags.selector : null,
    role: typeof flags.role === "string" ? flags.role : null,
    name: typeof flags.name === "string" ? flags.name : null,
    text: typeof flags.text === "string" ? flags.text : null,
  };

  const cdp = await openCdp(state);
  try {
    if (action === "click") {
      const clicked = await waitForCondition(async () => cdp.evaluate(`(() => {
        ${DOM_FINDER_LIB}
        const doc = resolveDoc(${JSON.stringify(frameSelector)});
        const el = findTarget(doc, ${JSON.stringify(targetOpts)});
        if (!el || el.disabled) return null;
        el.scrollIntoView({ block: "center", inline: "center" });
        el.click();
        return { tag: el.tagName, role: implicitRole(el), name: accessibleName(el) };
      })()`), { timeoutMs, label: `click target ${JSON.stringify(targetOpts)}` });
      console.log(JSON.stringify({ ok: true, action, target: clicked }));
      return;
    }

    if (action === "fill") {
      const value = flags.value === true ? "" : String(flags.value ?? "");
      const filled = await waitForCondition(async () => cdp.evaluate(`(() => {
        ${DOM_FINDER_LIB}
        const doc = resolveDoc(${JSON.stringify(frameSelector)});
        const el = findTarget(doc, ${JSON.stringify(targetOpts)});
        if (!el || el.disabled || el.readOnly) return null;
        const win = doc.defaultView;
        el.focus();
        const proto = el.tagName === "TEXTAREA" ? win.HTMLTextAreaElement.prototype : win.HTMLInputElement.prototype;
        const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
        if (setter) setter.call(el, ${JSON.stringify(value)});
        else el.value = ${JSON.stringify(value)};
        el.dispatchEvent(new win.Event("input", { bubbles: true }));
        el.dispatchEvent(new win.Event("change", { bubbles: true }));
        return { tag: el.tagName, name: accessibleName(el), valueLength: el.value.length };
      })()`), { timeoutMs, label: `fill target ${JSON.stringify(targetOpts)}` });
      console.log(JSON.stringify({ ok: true, action, target: filled }));
      return;
    }

    if (action === "select") {
      const value = requireFlag(flags, "value");
      const selected = await waitForCondition(async () => cdp.evaluate(`(() => {
        ${DOM_FINDER_LIB}
        const doc = resolveDoc(${JSON.stringify(frameSelector)});
        const el = findTarget(doc, ${JSON.stringify(targetOpts)});
        if (!el || el.tagName !== "SELECT" || el.disabled) return null;
        const win = doc.defaultView;
        const option = Array.from(el.options).find((o) => o.value === ${JSON.stringify(value)} || o.textContent.trim() === ${JSON.stringify(value)});
        if (!option) return null;
        const setter = Object.getOwnPropertyDescriptor(win.HTMLSelectElement.prototype, "value")?.set;
        if (setter) setter.call(el, option.value);
        else el.value = option.value;
        el.dispatchEvent(new win.Event("input", { bubbles: true }));
        el.dispatchEvent(new win.Event("change", { bubbles: true }));
        return { name: accessibleName(el), value: el.value, label: option.textContent.trim() };
      })()`), { timeoutMs, label: `select target ${JSON.stringify(targetOpts)}` });
      console.log(JSON.stringify({ ok: true, action, target: selected }));
      return;
    }

    if (action === "press") {
      const key = requireFlag(flags, "key");
      const keyCodes = { Escape: 27, Enter: 13, Tab: 9, ArrowDown: 40, ArrowUp: 38, PageDown: 34, PageUp: 33 };
      const vk = keyCodes[key] ?? 0;
      await cdp.send("Input.dispatchKeyEvent", { type: "rawKeyDown", key, code: key, windowsVirtualKeyCode: vk });
      if (key === "Enter") {
        await cdp.send("Input.dispatchKeyEvent", { type: "char", text: "\r" });
      }
      await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", key, code: key, windowsVirtualKeyCode: vk });
      console.log(JSON.stringify({ ok: true, action, key }));
      return;
    }

    if (action === "wait") {
      const absent = flags.absent === true;
      await waitForCondition(async () => cdp.evaluate(`(() => {
        ${DOM_FINDER_LIB}
        const doc = resolveDoc(${JSON.stringify(frameSelector)});
        const el = findTarget(doc, ${JSON.stringify(targetOpts)});
        return ${absent ? "!el" : "Boolean(el)"};
      })()`), { timeoutMs, label: `${absent ? "absence of" : "presence of"} ${JSON.stringify(targetOpts)}` });
      console.log(JSON.stringify({ ok: true, action, absent, target: targetOpts }));
      return;
    }

    if (action === "reload") {
      await cdp.send("Page.reload", { ignoreCache: false });
      await waitForCondition(async () => cdp.evaluate(`Boolean(document.querySelector(".oq-brand-name, .oq-settings-trigger, [data-composer-seat] textarea"))`), {
        timeoutMs,
        label: "workbench ready after reload",
      });
      console.log(JSON.stringify({ ok: true, action }));
      return;
    }

    if (action === "snapshot") {
      const snap = await cdp.evaluate(`(() => {
        ${DOM_FINDER_LIB}
        const doc = resolveDoc(${JSON.stringify(frameSelector)});
        if (!doc) return { error: "Target document unavailable" };
        const pick = (sel, limit = 80) => Array.from(doc.querySelectorAll(sel))
          .filter(isVisible)
          .slice(0, limit)
          .map((el) => ({
            tag: el.tagName.toLowerCase(),
            role: implicitRole(el),
            name: accessibleName(el),
            ...(el.dataset?.section ? { section: el.dataset.section } : {}),
            ...(el.dataset?.provider ? { provider: el.dataset.provider } : {}),
            ...(el.dataset?.preset ? { preset: el.dataset.preset } : {}),
            ...(el.dataset?.mode ? { mode: el.dataset.mode } : {}),
            ...(el.getAttribute("aria-current") ? { current: el.getAttribute("aria-current") } : {}),
            ...(el.getAttribute("aria-selected") ? { selected: el.getAttribute("aria-selected") } : {}),
            ...(el.getAttribute("aria-pressed") ? { pressed: el.getAttribute("aria-pressed") } : {}),
            ...(el.tagName === "SELECT" ? { value: el.value } : {}),
            ...(el.tagName === "TEXTAREA" ? { value: el.value, readOnly: el.readOnly } : {}),
            ...(el.tagName === "INPUT" && el.type !== "password" ? { value: el.type === "checkbox" ? el.checked : el.value } : {}),
          }));
        return {
          capturedAt: new Date().toISOString(),
          url: doc.defaultView.location.href,
          title: doc.title,
          lang: doc.documentElement.lang,
          oqLocale: doc.documentElement.dataset?.oqLocale ?? null,
          darkTheme: Boolean(doc.body?.hasAttribute("data-ds-dark-theme")),
          dialogs: pick('[role="dialog"]', 10),
          headings: pick('h1,h2,h3,[role="heading"]', 30),
          nav: pick('.oq-settings-nav button, [role="dialog"] nav button, [role="tab"]', 30),
          buttons: pick('button, [role="button"]', 80),
          inputs: pick('input, textarea, select', 40),
          statuses: pick('[role="status"]', 20),
          alerts: pick('[role="alert"]', 20),
        };
      })()`);
      if (typeof flags.out === "string") {
        writeJsonFile(path.resolve(flags.out), snap);
        console.log(JSON.stringify({ ok: true, action, out: path.resolve(flags.out), title: snap.title, lang: snap.lang }));
      } else {
        console.log(JSON.stringify(snap, null, 2));
      }
      return;
    }

    if (action === "screenshot") {
      const outPath = path.resolve(requireFlag(flags, "out"));
      const shot = await cdp.send("Page.captureScreenshot", {
        format: "png",
        captureBeyondViewport: flags["full-page"] === true,
      });
      fs.mkdirSync(path.dirname(outPath), { recursive: true });
      fs.writeFileSync(outPath, Buffer.from(shot.data, "base64"));
      console.log(JSON.stringify({ ok: true, action, out: outPath, bytes: fs.statSync(outPath).size }));
      return;
    }

    if (action === "eval") {
      const expr = requireFlag(flags, "expr");
      const wrapped = frameSelector
        ? `(() => { const frame = globalThis.document.querySelector(${JSON.stringify(frameSelector)}); const document = frame.contentDocument; return (${expr}); })()`
        : `(${expr})`;
      const value = await cdp.evaluate(wrapped);
      console.log(JSON.stringify({ ok: true, action, value }, null, 2));
      return;
    }

    throw new Error(`Unknown browser action: ${action}`);
  } finally {
    cdp.close();
  }
}

async function cmdApi(flags) {
  const runDir = resolveCanonicalPath(requireFlag(flags, "run-dir"));
  const state = readState(runDir);
  const apiPath = requireFlag(flags, "path");
  const method = String(flags.method ?? "POST").toUpperCase();
  const headers = {
    cookie: state.cookie,
    origin: state.origin,
    ...(method !== "GET" ? { "content-type": "application/json" } : {}),
  };
  const body = method === "GET" ? undefined : (typeof flags.body === "string" ? flags.body : "{}");
  const res = await fetch(`${state.origin}${apiPath}`, {
    method,
    headers,
    body,
    signal: AbortSignal.timeout(15000),
  });
  const text = await res.text();
  let parsed = text;
  try {
    parsed = JSON.parse(text);
  } catch {
    // Keep plain text when response is not JSON.
  }
  const record = { status: res.status, ok: res.ok, method, path: apiPath, body: parsed };
  if (typeof flags.out === "string") {
    writeJsonFile(path.resolve(flags.out), record);
  }
  console.log(JSON.stringify(record, null, 2));
  if (!res.ok) process.exitCode = 1;
}

async function cmdCli(flags, passthrough) {
  if (passthrough.length === 0) {
    throw new Error('Provide oq CLI arguments after "--", e.g. cli --run-dir DIR -- doctor');
  }
  const runDir = resolveCanonicalPath(requireFlag(flags, "run-dir"));
  const oqHome = path.join(runDir, "oq-home");
  fs.mkdirSync(oqHome, { recursive: true, mode: 0o700 });
  const cliEnv = {
    ...process.env,
    HOME: oqHome,
    USERPROFILE: oqHome,
    OPENQUANTUM_HOME: oqHome,
    OPENQUANTUM_CONFIG_PATH: path.join(oqHome, "config.json"),
    OPENQUANTUM_CACHE_DIR: path.join(oqHome, "cache"),
  };
  delete cliEnv.OPENQUANTUM_SKILL_SUITE_ROOT;
  const result = spawnSync(
    process.execPath,
    [path.join(REPO_ROOT, "bin/oq.mjs"), ...passthrough],
    {
      cwd: REPO_ROOT,
      env: cliEnv,
      encoding: "utf8",
      maxBuffer: 16 * 1024 * 1024,
    },
  );
  const record = {
    command: ["node", "bin/oq.mjs", ...passthrough],
    openquantumHome: oqHome,
    exitCode: result.status ?? 1,
    stdout: result.stdout ?? "",
    stderr: result.stderr ?? "",
  };
  if (typeof flags.out === "string") {
    writeJsonFile(path.resolve(flags.out), record);
  }
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  process.exitCode = record.exitCode;
}

async function cmdCleanup(flags) {
  const runDir = resolveCanonicalPath(requireFlag(flags, "run-dir"));
  const statePath = path.join(runDir, "state.json");
  const dshDir = path.join(runDir, "dsh");
  const oqDir = path.join(runDir, "oq-home");
  if (!fs.existsSync(runDir)) {
    console.log(JSON.stringify({ ok: true, runDir, message: "Already clean" }));
    return;
  }
  if (!fs.existsSync(statePath) && !fs.existsSync(dshDir) && !fs.existsSync(oqDir)) {
    throw new Error(`Refusing to remove ${runDir}: does not look like an oq-verify run directory`);
  }
  const stopped = [];
  if (fs.existsSync(statePath)) {
    const state = JSON.parse(fs.readFileSync(statePath, "utf8"));
    for (const [label, pid] of [["chrome", state.chromePid], ["harness", state.harnessPid], ["mockLlm", state.mockLlmPid]]) {
      if (Number.isSafeInteger(pid) && pid > 0) {
        await stopProcessGroup(pid);
        stopped.push({ label, pid, alive: isPidAlive(pid) });
      }
    }
  }
  fs.rmSync(runDir, { recursive: true, force: true });
  console.log(JSON.stringify({ ok: true, runDir, removed: !fs.existsSync(runDir), stopped }, null, 2));
}

async function main() {
  const { positionals, flags, passthrough } = parseCli(process.argv.slice(2));
  const [command, subcommand] = positionals;
  if (!command || command === "help" || flags.help) {
    console.log(
      [
        "OpenQuantum verification helper (oq-verify.mjs)",
        "Commands:",
        "  launch   --run-dir DIR [--mode desktop-web|web] [--port 0] [--with-mock-llm] [--mock-reply TEXT]",
        "  doctor   --run-dir DIR",
        "  browser  --run-dir DIR <click|fill|select|press|wait|reload|snapshot|screenshot|eval> [options]",
        "  api      --run-dir DIR --path /openquantum/api/... [--method POST] [--body JSON] [--out FILE]",
        "  cli      --run-dir DIR [--out FILE] -- <oq args...>",
        "  cleanup  --run-dir DIR",
      ].join("\n"),
    );
    return;
  }
  if (command === "__mock-llm") {
    await runMockLlmServer(flags);
    return;
  }
  if (command === "launch") {
    await cmdLaunch(flags);
    return;
  }
  if (command === "doctor") {
    await cmdDoctor(flags);
    return;
  }
  if (command === "browser") {
    if (!subcommand) throw new Error("Missing browser subcommand");
    await cmdBrowser(subcommand, flags);
    return;
  }
  if (command === "api") {
    await cmdApi(flags);
    return;
  }
  if (command === "cli") {
    await cmdCli(flags, passthrough);
    return;
  }
  if (command === "cleanup") {
    await cmdCleanup(flags);
    return;
  }
  throw new Error(`Unknown command: ${command}`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
