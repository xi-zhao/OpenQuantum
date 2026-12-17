// Enforce strict URL scheme/origin boundaries before handing links to the host.
const CREDENTIAL_HASH = /^#[a-f0-9]{64}$/;

export function validateSafeUrl(url) {
  if (typeof url !== "string") throw new Error("不安全的链接协议或地址");
  const trimmed = url.trim();
  if (!trimmed || trimmed.length > 4096 || trimmed.includes("\0") || /[\r\n]/.test(trimmed)) {
    throw new Error("不安全的链接协议或地址");
  }
  let parsed;
  try { parsed = new URL(trimmed); } catch { throw new Error("不安全的链接协议或地址"); }
  if (parsed.username || parsed.password) throw new Error("不安全的链接协议或地址");
  if (parsed.protocol === "https:") return trimmed;
  if (
    parsed.protocol === "http:"
    && parsed.hostname === "127.0.0.1"
    && /^\d+$/.test(parsed.port)
    && parsed.pathname === "/credentials"
    && !parsed.search
    && CREDENTIAL_HASH.test(parsed.hash)
  ) {
    return trimmed;
  }
  throw new Error("不安全的链接协议或地址");
}

// A host may reject opening a link without throwing an exception.
export async function openHostLink(app, url) {
  const safe = validateSafeUrl(url);
  const result = await app.openLink({ url: safe });
  if (result?.isError) throw new Error("宿主未打开链接");
}
