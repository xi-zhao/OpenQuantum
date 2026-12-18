import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { legacyBrandStyles } from "./dsh-0.1.0.mjs";
import { OPENQUANTUM_BRAND } from "./identity.mjs";
import { openQuantumBrandThemeStyles } from "./theme.mjs";

const BRAND_MARKER = "data-openquantum-branding";
const BRAND_ASSET_ROOT = fileURLToPath(new URL("assets/", import.meta.url));
const OPENQUANTUM_MARK = readFileSync(
  path.join(BRAND_ASSET_ROOT, "mark.svg"),
  "utf8",
);
const OPENQUANTUM_MARK_INVERSE = readFileSync(
  path.join(BRAND_ASSET_ROOT, "mark-inverse.svg"),
  "utf8",
);
const OPENQUANTUM_LOCKUP = readFileSync(
  path.join(BRAND_ASSET_ROOT, "lockup.svg"),
  "utf8",
);
const OPENQUANTUM_LOCKUP_INVERSE = readFileSync(
  path.join(BRAND_ASSET_ROOT, "lockup-inverse.svg"),
  "utf8",
);
const OPENQUANTUM_ICON_192 = readFileSync(
  path.join(BRAND_ASSET_ROOT, "icon-192.png"),
);
const OPENQUANTUM_ICON_512 = readFileSync(
  path.join(BRAND_ASSET_ROOT, "icon-512.png"),
);
const OPENQUANTUM_MANIFEST = JSON.stringify(
  {
    id: "/",
    name: OPENQUANTUM_BRAND.name,
    short_name: OPENQUANTUM_BRAND.name,
    description: OPENQUANTUM_BRAND.tagline.zh,
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: OPENQUANTUM_BRAND.colors.background,
    theme_color: OPENQUANTUM_BRAND.colors.ink,
    icons: [
      {
        src: OPENQUANTUM_BRAND.mark.icon192Path,
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: OPENQUANTUM_BRAND.mark.icon512Path,
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
      {
        src: OPENQUANTUM_BRAND.mark.svgPath,
        sizes: "any",
        type: "image/svg+xml",
        purpose: "any",
      },
    ],
  },
  null,
  2,
);

const OPENQUANTUM_COPY = Object.freeze({
  "探索未至之境": OPENQUANTUM_BRAND.tagline.zh,
  "Into the Unknown": OPENQUANTUM_BRAND.tagline.en,
  "填入各提供方的 API 密钥即可使用其模型。":
    "配置提供方的 API 地址和凭据，即可使用对应模型。",
  "Enter your API keys to use models from the following providers.":
    "Configure each provider endpoint and credential to use its models.",
  "自定义设置": "连接与模型设置",
  "Customized settings": "Connection and model settings",
});

function brandCopyScript(minimalUi) {
  const copy = minimalUi ? {
    "探索未至之境": OPENQUANTUM_BRAND.tagline.zh,
    "Into the Unknown": OPENQUANTUM_BRAND.tagline.en,
    "打开 DSH 终端": "打开终端",
    "Open DSH Terminal": "Open Terminal",
    "暂时无法打开 DSH 终端。你仍可以从应用菜单中打开。": "暂时无法打开终端。你仍可以从应用菜单中打开。",
    "DSH Terminal could not be opened just now. You can still open it from the application menu.": "Terminal could not be opened just now. You can still open it from the application menu.",
  } : OPENQUANTUM_COPY;
  return `(() => {
  const replacements = ${JSON.stringify(copy)};
  const heroPreviewLabels = new Set(["预览版", "Preview"]);
  const heroHeadlines = new Set(${JSON.stringify(Object.values(OPENQUANTUM_BRAND.tagline))});
  const connectionSettingLabels = new Set([
    "自定义设置",
    "Customized settings",
    "连接与模型设置",
    "Connection and model settings",
  ]);

  function replaceText(node) {
    if (node.nodeType === Node.TEXT_NODE) {
      const parent = node.parentElement;
      // The pinned layout restores its build-time product title after mounting.
      // Keep a session title intact while adapting only the product suffix.
      if (parent?.tagName === "TITLE") {
        const title = node.nodeValue.replace(/(^| — )DeepSeek Harness$/, "$1${OPENQUANTUM_BRAND.name}");
        if (title !== node.nodeValue) node.nodeValue = title;
        return;
      }
      const headline = parent?.previousElementSibling?.textContent?.trim();
      if (
        !${minimalUi} &&
        parent !== null &&
        heroPreviewLabels.has(node.nodeValue) &&
        heroHeadlines.has(headline)
      ) {
        parent.remove();
        return;
      }

      const replacement = replacements[node.nodeValue];
      if (replacement !== undefined) node.nodeValue = replacement;
      return;
    }

    for (const child of node.childNodes) replaceText(child);
  }

  function revealProviderConnectionSettings(node) {
    const element = node.nodeType === Node.ELEMENT_NODE
      ? node
      : node.parentElement;
    if (element === null) return;

    const candidates = [];
    if (element.matches?.("details")) candidates.push(element);
    for (const details of element.querySelectorAll?.("details") ?? []) {
      candidates.push(details);
    }
    for (const details of candidates) {
      const summary = details.querySelector(":scope > summary");
      if (connectionSettingLabels.has(summary?.textContent?.trim())) {
        details.open = true;
      }
    }
  }

  function enhance(node) {
    replaceText(node);
    if (!${minimalUi}) revealProviderConnectionSettings(node);
  }

  enhance(document.documentElement);
  new MutationObserver((records) => {
    for (const record of records) {
      if (record.type === "characterData") {
        enhance(record.target);
        continue;
      }
      for (const node of record.addedNodes) enhance(node);
    }
  }).observe(document.documentElement, {
    characterData: true,
    childList: true,
    subtree: true,
  });
})();`;
}

const BRAND_METADATA = `
<meta name="application-name" content="${OPENQUANTUM_BRAND.name}" ${BRAND_MARKER} />
<meta name="apple-mobile-web-app-title" content="${OPENQUANTUM_BRAND.name}" ${BRAND_MARKER} />
<meta name="theme-color" content="${OPENQUANTUM_BRAND.colors.ink}" ${BRAND_MARKER} />
<link rel="icon" type="image/svg+xml" href="${OPENQUANTUM_BRAND.mark.faviconPath}" ${BRAND_MARKER} />
<link rel="apple-touch-icon" sizes="192x192" href="${OPENQUANTUM_BRAND.mark.icon192Path}" ${BRAND_MARKER} />
<link rel="manifest" href="/manifest.webmanifest" ${BRAND_MARKER} />`;

const BRAND_STYLES = `
<style ${BRAND_MARKER}>
  ${legacyBrandStyles}

  /* Use brand slots when a compatible host supplies them. */
  .oq-brand-mark {
    display: block;
    object-fit: contain;
  }

  .oq-brand-name {
    color: inherit;
    font-size: 20px;
    font-weight: 650;
    letter-spacing: -0.04em;
    line-height: 24px;
    white-space: nowrap;
  }

  .oq-settings-trigger { background: none; color: inherit; border: 0; cursor: pointer; display: flex; align-items: center; gap: 10px; padding: 10px; width: 100%; }
  .oq-settings { width: min(1040px, calc(100vw - 32px)); max-width: calc(100vw - 32px); height: min(760px, calc(100vh - 56px)); max-height: calc(100vh - 56px); padding: 0; overflow: hidden; display: flex; flex-direction: column; }
  .oq-settings-content { display: flex; flex-direction: column; flex: 1; min-height: 0; overflow: hidden; padding: 0; }
  .oq-settings-content > :has(> h2) { flex-shrink: 0; min-height: 48px; margin: 0; padding: 10px 14px 10px 20px; border-bottom: 1px solid var(--dsw-alias-border-l2); }
  .oq-settings-content > :has(> .oq-settings-nav) { display: grid; grid-template-columns: 248px minmax(0, 1fr); flex: 1; min-height: 0; overflow: hidden; padding: 0; margin: 0; }
  .oq-settings-nav { display: flex; flex-direction: column; align-items: stretch; gap: 3px; padding: 14px 10px 12px; min-height: 0; overflow-y: auto; }
  .oq-settings-license { margin-top: auto; padding: 12px 12px 4px; font-size: 11.5px; white-space: nowrap; }
  .oq-settings-nav button { font-family: inherit; border: 1px solid transparent; border-radius: 9px; padding: 8px 11px; text-align: start; cursor: pointer; flex-shrink: 0; white-space: nowrap; }
  .oq-settings-nav button:focus-visible, .oq-settings-trigger:focus-visible { outline: 2px solid var(--oq-cyan, #0b7d99); outline-offset: 2px; }
  .oq-settings-stage { min-width: 0; min-height: 0; display: flex; flex-direction: column; overflow-y: auto; padding: 24px 28px 28px; }
  .oq-settings-stage:has(.oq-plugin-settings) { padding: 0; overflow: hidden; }
  .oq-settings-stage:has(.oq-plugin-settings) > * { flex: 1; min-height: 0; display: flex; flex-direction: column; }
  .oq-settings a:not(.oq-settings-license) { color: inherit; }
  @media (max-width: 680px) {
    .oq-settings { width: calc(100vw - 24px); max-width: calc(100vw - 24px); height: min(760px, calc(100vh - 32px)); max-height: calc(100vh - 32px); }
    .oq-settings-content > :has(> h2) { padding: 10px 12px 10px 16px; }
    .oq-settings-content > :has(> .oq-settings-nav) { grid-template-columns: minmax(0, 1fr); grid-template-rows: auto minmax(0, 1fr); }
    .oq-settings-nav { flex-direction: row; align-items: center; gap: 6px; padding: 8px 12px; overflow-x: auto; overflow-y: hidden; }
    .oq-settings-nav button { padding: 7px 10px; white-space: nowrap; }
    .oq-settings-nav button:focus-visible { outline-offset: -2px; }
    .oq-settings-license { display: none; }
    .oq-settings-stage:not(:has(.oq-plugin-settings)) { padding: 16px; }
  }
  @media (max-width: 600px) {
    .oq-settings [data-slot="settings.general.item"] > div:has(> span > button[aria-haspopup="menu"]) { flex-direction: column; align-items: stretch; gap: 10px; }
  }

  /* Keep the native settings shell usable with long translations on phones. */
  @media (max-width: 600px) {
    /* The old sidebar grid item otherwise paints its modal below the chat. */
    [data-sidebar-collapsed] > div:has(> [data-slot="sidebar"]):has([role="dialog"][aria-modal="true"]) {
      z-index: 1000;
    }

    [role="dialog"][aria-modal="true"]:has(> nav [aria-current]) {
      flex-direction: column;
      width: calc(100vw - 24px);
      max-width: calc(100vw - 24px);
    }

    [role="dialog"][aria-modal="true"]:has(> nav [aria-current]) > nav {
      width: 100%;
      gap: 8px;
      padding-block: 12px 0;
    }

    [role="dialog"][aria-modal="true"]:has(> nav [aria-current]) > nav > div:last-child {
      flex-direction: row;
      overflow-x: auto;
    }

    [role="dialog"][aria-modal="true"]:has(> nav [aria-current]) > nav button {
      flex-shrink: 0;
    }

    [role="dialog"][aria-modal="true"]:has(> nav [aria-current]) > nav + div {
      min-height: 0;
    }

    [role="dialog"][aria-modal="true"]:has(> nav [aria-current]) [data-slot="settings.general.item"] > div:has(> span > button[aria-haspopup="menu"]) {
      flex-direction: column;
      align-items: stretch;
      gap: 10px;
    }
  }

  ${openQuantumBrandThemeStyles}
</style>`;

/**
 * Apply the OpenQuantum identity to the official Harness Web shell.
 *
 * The shell, routes and client plugins remain owned by DeepSeek Harness. This
 * host-supported index transform supplies browser metadata, product copy and
 * styles. The pinned 2.0.0 decorative marks use scoped styles; compatible
 * hosts may supply brand slots. No upstream UI implementation is rewritten.
 */
export function brandHarnessIndex(html) {
  if (html.includes(BRAND_MARKER)) {
    return html;
  }

  if (!html.includes("</head>")) {
    throw new Error("OpenQuantum branding requires a Harness HTML head");
  }

  const titled = /<title>[^<]*<\/title>/.test(html)
    ? html.replace(
        /<title>[^<]*<\/title>/,
        `<title>${OPENQUANTUM_BRAND.name}</title>`,
      )
    : html.replace(
        "</head>",
        `<title>${OPENQUANTUM_BRAND.name}</title></head>`,
      );
  return titled.replace(
    "</head>",
    `${BRAND_METADATA}\n${BRAND_STYLES}\n<script defer src="/openquantum-branding.js" ${BRAND_MARKER}></script>\n</head>`,
  );
}

export const name = "openquantum-web-branding";
export const inject = ["webServer"];

function staticAssetHandler(contentType, body) {
  return (request, response) => {
    if (request.method !== "GET" && request.method !== "HEAD") {
      response.writeHead(405, { allow: "GET, HEAD" });
      response.end();
      return;
    }

    response.writeHead(200, {
      "cache-control": "no-cache",
      "content-length": Buffer.byteLength(body),
      "content-type": contentType,
    });
    response.end(request.method === "HEAD" ? undefined : body);
  };
}

export function apply(ctx, { minimalUi = false, minimalSettings = false } = {}) {
  ctx.effect(
    () => ctx.webServer.tapIndex((html) => {
      let branded = brandHarnessIndex(html);
      for (const [enabled, marker] of [[minimalUi, "openquantum-minimal-ui"], [minimalSettings, "openquantum-minimal-settings"]]) {
        if (enabled && !branded.includes(`name="${marker}"`)) {
          branded = branded.replace("</head>", `<meta name="${marker}" content="true" />\n</head>`);
        }
      }
      return branded;
    }),
    "openquantum: native Harness Web branding",
  );
  ctx.effect(
    () =>
      ctx.webServer.register({
        kind: "exact",
        path: "/favicon.svg",
        handler: staticAssetHandler(
          "image/svg+xml; charset=utf-8",
          OPENQUANTUM_MARK,
        ),
      }),
    "openquantum: favicon",
  );
  ctx.effect(
    () =>
      ctx.webServer.register({
        kind: "exact",
        path: OPENQUANTUM_BRAND.mark.svgPath,
        handler: staticAssetHandler(
          "image/svg+xml; charset=utf-8",
          OPENQUANTUM_MARK,
        ),
      }),
    "openquantum: brand mark",
  );
  ctx.effect(
    () =>
      ctx.webServer.register({
        kind: "exact",
        path: OPENQUANTUM_BRAND.mark.inverseSvgPath,
        handler: staticAssetHandler(
          "image/svg+xml; charset=utf-8",
          OPENQUANTUM_MARK_INVERSE,
        ),
      }),
    "openquantum: inverse brand mark",
  );
  ctx.effect(
    () =>
      ctx.webServer.register({
        kind: "exact",
        path: OPENQUANTUM_BRAND.mark.lockupPath,
        handler: staticAssetHandler(
          "image/svg+xml; charset=utf-8",
          OPENQUANTUM_LOCKUP,
        ),
      }),
    "openquantum: brand lockup",
  );
  ctx.effect(
    () =>
      ctx.webServer.register({
        kind: "exact",
        path: OPENQUANTUM_BRAND.mark.inverseLockupPath,
        handler: staticAssetHandler(
          "image/svg+xml; charset=utf-8",
          OPENQUANTUM_LOCKUP_INVERSE,
        ),
      }),
    "openquantum: inverse brand lockup",
  );
  ctx.effect(
    () =>
      ctx.webServer.register({
        kind: "exact",
        path: OPENQUANTUM_BRAND.mark.icon192Path,
        handler: staticAssetHandler("image/png", OPENQUANTUM_ICON_192),
      }),
    "openquantum: app icon",
  );
  ctx.effect(
    () =>
      ctx.webServer.register({
        kind: "exact",
        path: OPENQUANTUM_BRAND.mark.icon512Path,
        handler: staticAssetHandler("image/png", OPENQUANTUM_ICON_512),
      }),
    "openquantum: large app icon",
  );
  ctx.effect(
    () =>
      ctx.webServer.register({
        kind: "exact",
        path: "/manifest.webmanifest",
        handler: staticAssetHandler(
          "application/manifest+json; charset=utf-8",
          OPENQUANTUM_MANIFEST,
        ),
      }),
    "openquantum: web manifest",
  );
  ctx.effect(
    () =>
      ctx.webServer.register({
        kind: "exact",
        path: "/openquantum-branding.js",
        handler: staticAssetHandler(
          "text/javascript; charset=utf-8",
          brandCopyScript(minimalUi),
        ),
      }),
    "openquantum: product copy",
  );
}
