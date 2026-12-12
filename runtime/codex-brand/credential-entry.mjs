import { randomBytes } from "node:crypto";
import { createServer } from "node:http";

export const BRAND_CREDENTIAL_SERVICE = "org.openquantum.brand-settings";

// Canonical env var names aligned with OpenQuantum's desktop/Codex service catalog.
// Stored under dedicated namespace org.openquantum.brand-settings so entries never
// collide with legacy service-<id> JSON blobs in org.openquantum.codex-plugin.
export const BRAND_CREDENTIAL_SERVICES = Object.freeze([
  { id: "ibm_quantum", title: "IBM Quantum", fields: [{ ref: "QISKIT_IBM_TOKEN", label: "IBM Quantum API Token" }] },
  {
    id: "pasqal_cloud",
    title: "Pasqal Cloud",
    fields: [
      { ref: "PASQAL_AUTH_TOKEN", label: "Pasqal Access Token" },
      { ref: "PASQAL_USERNAME", label: "Pasqal 用户名" },
      { ref: "PASQAL_PASSWORD", label: "Pasqal 密码" },
    ],
  },
  { id: "oqc_cloud", title: "OQC Cloud", fields: [{ ref: "OQC_API_TOKEN", label: "OQC API Token" }] },
  { id: "superstaq", title: "Infleqtion Superstaq", fields: [{ ref: "SUPERSTAQ_API_KEY", label: "Superstaq API Key" }] },
  { id: "classiq", title: "Classiq", fields: [{ ref: "CLASSIQ_XCH_TOKEN", label: "Classiq Exchange Token" }] },
  { id: "qctrl", title: "Q-CTRL Boulder Opal", fields: [{ ref: "QCTRL_API_KEY", label: "Q-CTRL API Key" }] },
  { id: "aqt", title: "AQT Cloud", fields: [{ ref: "AQT_API_TOKEN", label: "AQT Arnica Token" }] },
  { id: "quantuminspire", title: "Quantum Inspire", fields: [{ ref: "QUANTUMINSPIRE_API_TOKEN", label: "Quantum Inspire OAuth Token" }] },
]);

const ALLOWED_REFS = new Set(
  BRAND_CREDENTIAL_SERVICES.flatMap((service) => service.fields.map((field) => field.ref)),
);

const STRICT_CSP = "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'";

const ENTRY_HTML = `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>OpenQuantum 本机凭据录入</title>
  <link rel="stylesheet" href="/credential.css">
</head>
<body>
  <main>
    <h2 id="title">本机凭据录入</h2>
    <p id="desc">凭据仅写入本机系统凭据库（org.openquantum.brand-settings），不会经过对话或 MCP 协议。</p>
    <form id="form">
      <input id="value" type="password" autocomplete="off" required placeholder="正在校验会话…">
      <button id="submit" type="submit" disabled>保存到系统凭据库</button>
    </form>
    <div id="msg" role="status" aria-live="polite"></div>
  </main>
  <script src="/credential.js"></script>
</body>
</html>
`;

const ENTRY_CSS = `body{font:15px/1.6 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;max-width:460px;margin:48px auto;padding:0 20px;color:#1d1d1f;background:#fff}
h2{margin:0 0 8px;font-size:20px}
p{margin:0 0 16px;color:#4f545c;font-size:13px}
input,button{font:inherit;width:100%;padding:10px 12px;border-radius:8px;box-sizing:border-box}
input{border:1px solid #b8b8c0;margin:8px 0 12px}
button{background:#0a2438;color:#fff;border:0;cursor:pointer}
button:disabled{opacity:.5;cursor:not-allowed}
#msg{margin-top:12px;font-size:13px;color:#103f5b}
#msg.err{color:#a82424}
`;

const ENTRY_JS = `(() => {
  const token = location.hash.startsWith("#") ? location.hash.slice(1) : "";
  if (location.hash) history.replaceState(null, "", location.pathname);
  const titleEl = document.getElementById("title");
  const inputEl = document.getElementById("value");
  const submitEl = document.getElementById("submit");
  const msgEl = document.getElementById("msg");
  const setMsg = (text, isErr) => { msgEl.textContent = text; msgEl.className = isErr ? "err" : ""; };
  if (!token) {
    setMsg("缺少一次性会话令牌，请从 OpenQuantum 侧边栏重新打开。", true);
    return;
  }
  fetch("/credential-info", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ token }),
  }).then(async (r) => {
    const d = await r.json();
    if (!r.ok) { setMsg(d.error || "会话已过期", true); return; }
    titleEl.textContent = d.label;
    inputEl.placeholder = "输入 " + d.ref;
    submitEl.disabled = false;
  }).catch(() => setMsg("无法连接本机录入服务，请重新从侧边栏打开。", true));

  document.getElementById("form").addEventListener("submit", async (e) => {
    e.preventDefault();
    submitEl.disabled = true;
    try {
      const r = await fetch("/credential", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token, value: inputEl.value }),
      });
      const d = await r.json();
      if (r.ok) {
        inputEl.value = "";
        setMsg("已安全保存到本机系统凭据库，可关闭此页面并返回侧边栏刷新状态。", false);
      } else {
        setMsg(d.error || "保存失败", true);
        if (r.status === 400) submitEl.disabled = false;
      }
    } catch {
      setMsg("保存请求失败，请关闭窗口后从侧边栏重新打开。", true);
    }
  });
})();
`;

export function isAllowedCredentialRef(ref) {
  return typeof ref === "string" && ALLOWED_REFS.has(ref);
}

export function validateCredentialValue(value) {
  if (typeof value !== "string" || !value.length || value.length > 8192 || /[\r\n\0]/.test(value)) {
    throw new Error("凭据格式无效（须为非空单行字符串且不超过 8192 字符）");
  }
}

export async function readBodyUtf8(request, maxBytes) {
  const chunks = [];
  let total = 0;
  for await (const chunk of request) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > maxBytes) {
      const error = new Error("Request too large");
      error.statusCode = 413;
      throw error;
    }
    chunks.push(buf);
  }
  return Buffer.concat(chunks, total).toString("utf8");
}

export async function createOptionalKeyring({ service = BRAND_CREDENTIAL_SERVICE, entryFactory } = {}) {
  let makeEntry = entryFactory;
  if (!makeEntry) {
    try {
      const { AsyncEntry } = await import("@napi-rs/keyring");
      makeEntry = (ref) => new AsyncEntry(service, ref);
    } catch {
      return {
        available: false,
        async describe() { return { configured: false, available: false }; },
        async set() { throw new Error("本机未安装系统凭据库可选依赖 (@napi-rs/keyring)"); },
        async remove() { throw new Error("本机未安装系统凭据库可选依赖 (@napi-rs/keyring)"); },
      };
    }
  }
  return {
    available: true,
    async describe(ref) {
      try {
        const value = await makeEntry(ref).getPassword();
        return { configured: Boolean(value), available: true };
      } catch (error) {
        if (/no (?:entry|matching)|not found|NoEntry/i.test(error?.message ?? "")) {
          return { configured: false, available: true };
        }
        return { configured: false, available: false };
      }
    },
    async set(ref, value) {
      if (!isAllowedCredentialRef(ref)) throw new Error("未授权的凭据字段");
      validateCredentialValue(value);
      try {
        await makeEntry(ref).setPassword(value);
      } catch {
        throw new Error("无法写入系统凭据库，请检查系统钥匙串权限");
      }
    },
    async remove(ref) {
      if (!isAllowedCredentialRef(ref)) throw new Error("未授权的凭据字段");
      try {
        await makeEntry(ref).deletePassword();
      } catch (error) {
        if (!/no (?:entry|matching)|not found|NoEntry/i.test(error?.message ?? "")) {
          throw new Error("无法移除系统凭据");
        }
      }
    },
  };
}

// Local loopback entry window keeps plaintext secrets completely off MCP stdio.
export async function createCredentialEntryServer({ credentials }) {
  const nonces = new Map();
  let origin = null;

  const prune = () => {
    const now = Date.now();
    for (const [token, record] of nonces) {
      if (record.expiresAt <= now) nonces.delete(token);
    }
  };

  const server = createServer(async (request, response) => {
    const send = (status, body, contentType = "application/json") => {
      if (response.headersSent || response.writableEnded) return;
      response.writeHead(status, {
        "content-type": contentType,
        "cache-control": "no-store",
        "x-content-type-options": "nosniff",
        "referrer-policy": "no-referrer",
        "content-security-policy": STRICT_CSP,
      });
      response.end(contentType === "application/json" ? JSON.stringify(body) : body);
    };

    try {
      prune();
      if (!origin || request.headers.host !== new URL(origin).host) {
        return send(403, { error: "Forbidden" });
      }
      const parsedUrl = new URL(request.url ?? "/", origin);

      if (request.method === "GET") {
        if (parsedUrl.pathname === "/credential") return send(200, ENTRY_HTML, "text/html; charset=utf-8");
        if (parsedUrl.pathname === "/credential.js") return send(200, ENTRY_JS, "text/javascript; charset=utf-8");
        if (parsedUrl.pathname === "/credential.css") return send(200, ENTRY_CSS, "text/css; charset=utf-8");
        return send(404, { error: "Not found" });
      }

      if (
        request.method !== "POST"
        || request.headers.origin !== origin
        || !request.headers["content-type"]?.startsWith("application/json")
        || !["/credential-info", "/credential"].includes(parsedUrl.pathname)
      ) {
        return send(403, { error: "Forbidden" });
      }

      const raw = await readBodyUtf8(request, 16384);
      const parsed = JSON.parse(raw);
      const token = typeof parsed?.token === "string" ? parsed.token : "";
      const entry = token ? nonces.get(token) : null;
      if (!entry) return send(403, { error: "链接已失效，请重新从 OpenQuantum 侧边栏打开。" });

      if (parsedUrl.pathname === "/credential-info") {
        return send(200, { ref: entry.ref, label: entry.label });
      }

      // Synchronous format check + synchronous single-use consumption before any await
      // prevents concurrent double-submit races on the same capability token.
      validateCredentialValue(parsed?.value);
      nonces.delete(token);
      await credentials.set(entry.ref, parsed.value);
      return send(200, { saved: true, ref: entry.ref });
    } catch (error) {
      if (error?.statusCode === 413) {
        return send(413, { error: "Request too large" });
      }
      if (error instanceof SyntaxError || error instanceof TypeError) {
        return send(400, { error: "请求格式无效" });
      }
      const message = error instanceof Error && error.message.startsWith("凭据格式无效")
        ? error.message
        : "凭据操作失败，请检查输入或系统钥匙串权限后重新打开窗口。";
      return send(400, { error: message });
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
    issueUrl(ref) {
      if (!isAllowedCredentialRef(ref)) throw new Error(`未授权的凭据字段: ${ref}`);
      prune();
      const fieldMeta = BRAND_CREDENTIAL_SERVICES.flatMap((s) => s.fields).find((f) => f.ref === ref);
      if (nonces.size >= 64) {
        const oldest = nonces.keys().next().value;
        if (oldest !== undefined) nonces.delete(oldest);
      }
      const token = randomBytes(24).toString("hex");
      nonces.set(token, {
        ref,
        label: fieldMeta?.label ?? ref,
        expiresAt: Date.now() + 5 * 60 * 1000,
      });
      return `${origin}/credential#${token}`;
    },
    close() {
      nonces.clear();
      server.closeAllConnections();
      return new Promise((resolve) => server.close(resolve));
    },
  };
}
