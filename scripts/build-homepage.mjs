import { isMainModule } from "../src/lib/cli-entrypoint.mjs";
import { copyFile, mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = fileURLToPath(new URL("../", import.meta.url));
const outputRoot = path.join(projectRoot, "dist/homepage");

export async function buildHomepage() {
  const files = new Map([
    ["site/index.html", "index.html"],
    ["site/en/index.html", "en/index.html"],
    ["site/style.css", "style.css"],
    ["site/main.mjs", "main.mjs"],
    ["packages/openquantum-web-branding/assets/mark.svg", "assets/mark.svg"],
    ["site/assets/quantum-field-v3.webp", "assets/quantum-field-v3.webp"],
    ["site/assets/quantum-field-v3-og.jpg", "assets/quantum-field-v3-og.jpg"],
    ["public/openquantum/fonts/inter-latin.woff2", "assets/inter-latin.woff2"],
    ["docs/images/openquantum-workbench-20261222.jpg", "assets/desktop.jpg"],
    ["docs/images/openquantum-settings-20261222.jpg", "assets/settings.jpg"],
    ["docs/images/readme/launch-collapse-6modes.gif", "assets/launch-collapse-6modes.gif"],
    ["docs/images/readme/launch-run-vs-verify.gif", "assets/launch-run-vs-verify.gif"],
    ["docs/images/readme/launch-literature-audit.gif", "assets/launch-literature-audit.gif"],
    ["docs/images/readme/papers/qwenqpu-banner.gif", "assets/qwenqpu-banner.gif"],
    ["docs/images/readme/papers/random-code-banner.gif", "assets/random-code-banner.gif"],
    ["docs/images/readme/papers/rydberg-e7-banner.gif", "assets/rydberg-e7-banner.gif"],
    ["site/assets/wigner-comparison.svg", "assets/wigner-comparison.svg"],
    ["site/assets/qutip-timings.svg", "assets/qutip-timings.svg"],
    ["site/assets/pennylane-timings.svg", "assets/pennylane-timings.svg"],
    ["site/assets/benchmark-charts.json", "assets/benchmark-charts.json"],
  ]);
  await Promise.all([
    mkdir(path.join(outputRoot, "assets"), { recursive: true }),
    mkdir(path.join(outputRoot, "en"), { recursive: true }),
  ]);
  // Retire superseded presentation files when rebuilding an existing export.
  await Promise.all([
    "wigner-comparison.png",
    "qutip-timings.png",
    "pennylane-timings.png",
    "quantum-field-v3.png",
  ].map((name) => rm(path.join(outputRoot, "assets", name), { force: true })));
  await Promise.all([...files].map(([source, destination]) =>
    copyFile(path.join(projectRoot, source), path.join(outputRoot, destination))));
  await writeFile(path.join(outputRoot, "provenance.json"), `${JSON.stringify({
    subject: "OpenQuantum product homepage (zh-CN + en)",
    benchmarkSourceCommit: "9fa53e6523dee2c81380483b1aedb19819f218ac",
    conceptualHero: {
      asset: "assets/quantum-field-v3.webp",
      ogAsset: "assets/quantum-field-v3-og.jpg",
      kind: "generated pale quantum wave-field concept illustration (WebP + OG JPEG)",
      tool: "built-in image_gen",
      promptSource: "site/assets/quantum-field-v3.prompt.txt",
    },
    assets: [...files].filter(([, destination]) => destination.startsWith("assets/"))
      .map(([source, destination]) => ({ source, destination })),
  }, null, 2)}\n`);
  return outputRoot;
}

if (isMainModule(import.meta.url)) {
  console.log(`Homepage built: ${await buildHomepage()}`);
}
