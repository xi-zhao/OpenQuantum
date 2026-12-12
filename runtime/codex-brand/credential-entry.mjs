import { randomBytes } from "node:crypto";
import { createServer } from "node:http";

export const BRAND_CREDENTIAL_SERVICES = Object.freeze([
  { id: "ibm_quantum", title: "IBM Quantum", fields: [{ ref: "IBM_QUANTUM_TOKEN", label: "IBM Quantum API Token" }] },
  { id: "pasqal_cloud", title: "Pasqal Cloud", fields: [{ ref: "PASQAL_CLOUD_USERNAME", label: "Pasqal 用户名" }, { ref: "PASQAL_CLOUD_PASSWORD", label: "Pasqal 密码" }] },
  { id: "oqc_cloud", title: "OQC Cloud", fields: [{ ref: "OQC_AUTH_TOKEN", label: "OQC Auth Token" }] },
  { id: "superstaq", title: "Infleqtion Superstaq", fields: [{ ref: "SUPERSTAQ_API_KEY", label: "Superstaq API Key" }] },
  { id: "classiq", title: "Classiq", fields: [{ ref: "CLASSIQ_API_KEY", label: "Classiq API Key" }] },
  { id: "qctrl", title: "Q-CTRL Boulder Opal", fields: [{ ref: "QCTRL_API_KEY", label: "Q-CTRL API Key" }] },
  { id: "aqt", title: "AQT Cloud", fields: [{ ref: "AQT_TOKEN", label: "AQT Token" }] },
  { id: "quantuminspire", title: "Quantum Inspire", fields: [{ ref: "QI_API_TOKEN", label: "Quantum Inspire Token" }] },
]);

const ALLOWED_REFS = new Set(
  BRAND_CREDENTIAL_SERVICES.flatMap((service) => service.fields.map((field) => field.ref)),
);

export function isAllowedCredentialRef(ref) {
  return typeof ref === "string" && ALLOWED_REFS.has(ref);
}

export async function createOptionalKeyring({ service = "org.openquantum.codex-plugin", entryFactory } = {}) {
  let makeEntry = entryFactory;
  if (!makeEntry) {
    try {
      const { AsyncEntry } = await import("@napi-rs/keyring");
      makeEntry = (ref) => new AsyncEntry(service, ref);
    } catch {
      return {
        available: false,
        async describe() { return { configured: false, available: false }; },
        async set() { throw new Error("本机未安装系统凭据库模块 (@napi-rs/keyring)"); },
        async remove() { throw new Error("本机未安装系统凭据库模块 (@napi-rs/keyring)"); },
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
      if (typeof value !== "string" || !value.length || value.length > 8192 || /[\r\n\0]/.test(value)) {
        throw new Error("凭据格式无效");
      }
      await makeEntry(ref).setPassword(value);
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

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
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
      response.writeHead(status, {
        "content-type": contentType,
        "cache-control": "no-store",
        "x-content-type-options": "nosniff",
        "referrer-policy": "no-referrer",
        "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'",
      });
      response.end(contentType === "application/json" ? JSON.stringify(body) : body);
    };
    prune();
    if (!origin || request.headers.host !== new URL(origin).host) return send(403, { error: "Forbidden" });
    const parsedUrl = new URL(request.url, origin);
    const token = parsedUrl.searchParams.get("token");
    const entry = token ? nonces.get(token) : null;
    if (!entry) return send(403, { error: "链接已失效，请重新从 OpenQuantum 侧边栏打开。" });

    if (request.method === "GET" && parsedUrl.pathname === "/credential") {
      const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>OpenQuantum 本机凭据录入</title><style>body{font:15px/1.6 -apple-system,sans-serif;max-width:460px;margin:48px auto;padding:0 20px;color:#1d1d1f}input,button{font:inherit;width:100%;padding:10px 12px;border-radius:8px;box-sizing:border-box}input{border:1px solid #b8b8c0;margin:12px 0}button{background:#0a2438;color:#fff;border:0;cursor:pointer}#msg{margin-top:12px;font-size:13px;color:#103f5b}</style></head><body><h2>${escapeHtml(entry.label)}</h2><p>凭据仅写入本机系统凭据库，不会经过对话或 MCP 协议。</p><form id="f"><input id="v" type="password" autocomplete="off" required placeholder="输入 ${escapeHtml(entry.ref)}"><button type="submit">保存到系统凭据库</button></form><div id="msg"></div><script>document.getElementById("f").addEventListener("submit",async e=>{e.preventDefault();const r=await fetch(location.pathname+location.search,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({value:document.getElementById("v").value})});const d=await r.json();document.getElementById("msg").textContent=r.ok?"已安全保存，可关闭此页面并返回侧边栏刷新状态。":(d.error||"保存失败");if(r.ok)document.getElementById("v").value="";});</script></body></html>`;
      return send(200, html, "text/html; charset=utf-8");
    }

    if (request.method === "POST" && parsedUrl.pathname === "/credential") {
      if (request.headers.origin !== origin || !request.headers["content-type"]?.startsWith("application/json")) {
        return send(403, { error: "Forbidden" });
      }
      let raw = "";
      for await (const chunk of request) {
        raw += chunk;
        if (Buffer.byteLength(raw) > 16384) return send(413, { error: "Request too large" });
      }
      try {
        const parsed = JSON.parse(raw);
        await credentials.set(entry.ref, parsed.value);
        nonces.delete(token);
        return send(200, { saved: true, ref: entry.ref });
      } catch (error) {
        return send(400, { error: error instanceof Error ? error.message : String(error) });
      }
    }

    return send(404, { error: "Not found" });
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
      return `${origin}/credential?token=${token}`;
    },
    close() {
      nonces.clear();
      server.closeAllConnections();
      return new Promise((resolve) => server.close(resolve));
    },
  };
}
