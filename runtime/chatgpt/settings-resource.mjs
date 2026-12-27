import { createHash } from "node:crypto";

export const OPENER = "open_openquantum_settings";
export const SETTINGS_TOOL = "openquantum_settings";
const UI_SESSION_PATTERN = /^[a-f0-9]{64}$/;
const UI_SESSION_META = /<meta name="openquantum-ui-session" content="([a-f0-9]{64})">/;

export function extractUiSession(html) {
  return typeof html === "string" ? html.match(UI_SESSION_META)?.[1] ?? null : null;
}

// Discovery and app resources can use different MCP processes. Identify the
// bundle, never its process-local credential port or UI session token; each
// read binds its own CSP and session token.
export function settingsResourceUri(html) {
  const bundle = html
    .replace(/<meta name="openquantum-credential-origin" content="http:\/\/127\.0\.0\.1:\d+">/, "<!-- CREDENTIAL_ORIGIN -->")
    .replace(UI_SESSION_META, "")
    .replace("<!-- UI_SESSION -->", "");
  return `ui://openquantum/settings/${createHash("sha256").update(bundle).digest("hex")}.html`;
}

export function prepareSettingsDocument(html, origin, uiSession) {
  let document = html;
  if (origin) {
    const url = new URL(origin);
    if (url.origin !== origin || url.protocol !== "http:" || url.hostname !== "127.0.0.1") throw new Error("Invalid credential origin");
    document = document.replace("<!-- CREDENTIAL_ORIGIN -->", `<meta name="openquantum-credential-origin" content="${url.origin}">`);
  }
  if (uiSession !== undefined) {
    if (typeof uiSession !== "string" || !UI_SESSION_PATTERN.test(uiSession)) throw new Error("Invalid UI session token");
    const tag = `<meta name="openquantum-ui-session" content="${uiSession}">`;
    if (document.includes("<!-- UI_SESSION -->")) document = document.replace("<!-- UI_SESSION -->", tag);
    else if (document.includes("</head>")) document = document.replace("</head>", `${tag}</head>`);
    else if (document.includes("<html>")) document = document.replace("<html>", `<html>${tag}`);
    else document = `${tag}${document}`;
  }
  return document;
}
