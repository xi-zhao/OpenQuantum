import test from "node:test";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import { readFile, access } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildHomepage } from "../scripts/build-homepage.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const html = await readFile(path.join(root, "site/index.html"), "utf8");
const htmlEn = await readFile(path.join(root, "site/en/index.html"), "utf8");
const json = async (file) => JSON.parse(await readFile(path.join(root, file), "utf8"));
const caseHtml = (source, id) => source.match(new RegExp(`<article[^>]+id="case-${id}"[\\s\\S]+?</article>`))[0];

test("QuTiP displayed timing, speedup and check scope agree with the frozen measured data", async () => {
  const measured = await json("experiments/qutip-rust-wigner/results/summary.json");
  for (const [label, source] of [["zh", html], ["en", htmlEn]]) {
    const section = caseHtml(source, "qutip");
    assert.ok(section.includes(`${measured.baseline_ms.toFixed(2)}<span>ms</span>`), label);
    assert.ok(section.includes(`${measured.rust_ms.toFixed(2)}<span>ms</span>`), label);
    assert.ok(section.includes(`${(measured.baseline_ms / measured.rust_ms).toFixed(2)}×`), label);
    assert.ok(section.includes(`${measured.task.nx} × ${measured.task.ny}`), label);
    assert.ok(section.includes(`${measured.checks}`), label);
    assert.ok(section.includes("<strong>6.52 × 10<sup>−16</sup>"), label);
  }
  assert.ok(caseHtml(html, "qutip").includes(`${measured.task.dimension} 维单模 Fock 空间`));
  assert.ok(caseHtml(html, "qutip").includes(`${measured.checks} 项独立、解析及拒绝路径检查`));
  assert.equal(measured.max_default_error.toExponential(2), "6.52e-16");
  assert.ok(caseHtml(html, "qutip").includes("提速仅对应此项固定输入计算"));
});

test("PennyLane copy uses full calls and the declared input rather than the faster isolated kernel", async () => {
  const measured = await json("experiments/pennylane-rust-commutator/results/benchmark.json");
  const chosen = measured.cases.find((item) => item.id === "local-32q-pool512");
  const baseline = chosen.timings.pennylane.median_seconds * 1000;
  const rust = chosen.timings.rust_end_to_end.median_seconds * 1000;
  for (const [label, source] of [["zh", html], ["en", htmlEn]]) {
    const section = caseHtml(source, "pennylane");
    assert.ok(section.includes(`${baseline.toFixed(2)}<span>ms</span>`), label);
    assert.ok(section.includes(`${rust.toFixed(2)}<span>ms</span>`), label);
    assert.ok(section.includes(`${(baseline / rust).toFixed(2)}×`), label);
  }
  const section = caseHtml(html, "pennylane");
  assert.ok(section.includes(`${chosen.qubits} 量子位`));
  assert.ok(section.includes(`${chosen.actual_left_terms} 项 Hamiltonian × ${chosen.actual_right_terms} 项算符池`));
  assert.ok(measured.cases.every((item) => item.correctness.rust_end_to_end.passed));
  assert.ok(section.includes(`${measured.cases.length} 个基准输入`));
  assert.ok(section.includes("5.09 倍仅对应此项输入"));
  assert.ok(section.includes("包含双向转换与结果构造"));
});

test("portable output contains every referenced asset, intact original evidence and valid local anchors for zh and en", async () => {
  const output = await buildHomepage();
  const css = await readFile(path.join(output, "style.css"), "utf8");
  for (const [relPath, expected] of [["index.html", html], ["en/index.html", htmlEn]]) {
    const built = await readFile(path.join(output, relPath), "utf8");
    assert.equal(built, expected);
    const pageDir = path.dirname(path.join(output, relPath));
    const ids = [...built.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]);
    assert.equal(ids.length, new Set(ids).size, `${relPath}: duplicate id`);
    for (const [, href] of built.matchAll(/(?:href|src)="([^"]+)"/g)) {
      if (href.startsWith("./") || href.startsWith("../")) {
        const cleanHref = href.endsWith("/") ? `${href}index.html` : href;
        await access(path.resolve(pageDir, cleanHref));
      }
      if (href.startsWith("#") && href.length > 1) assert.ok(ids.includes(href.slice(1)), `${relPath}: ${href}`);
      assert.ok(!href.startsWith("file:") && !href.includes("localhost"), `${relPath}: ${href}`);
    }
    assert.doesNotMatch(built, /量子学习通|OpenMAIC|CODEX_AGENT_INSTALL|codex-v0\.8|codex-install\.zip/i, `${relPath}: retired entry must not appear`);
  }
  for (const [, url] of css.matchAll(/url\("([^"]+)"\)/g)) await access(path.join(output, url));
  const manifest = JSON.parse(await readFile(path.join(output, "provenance.json"), "utf8"));
  for (const item of manifest.assets) {
    assert.deepEqual(await readFile(path.join(root, item.source)), await readFile(path.join(output, item.destination)), item.source);
  }
});

test("presentation charts retain the complete-call medians, quartiles and all measured inputs", async () => {
  const charts = await json("site/assets/benchmark-charts.json");
  for (const [asset, source, methods] of [
    ["qutip-timings.svg", "experiments/qutip-rust-wigner/results/benchmark.json", ["qutip_clenshaw", "rust_clenshaw"]],
    ["pennylane-timings.svg", "experiments/pennylane-rust-commutator/results/benchmark.json", ["pennylane", "rust_end_to_end"]],
  ]) {
    const plot = charts.plots.find((item) => item.asset === asset);
    const measured = await json(source);
    assert.deepEqual(plot.cases, measured.cases.map((item) => item.id));
    for (const [index, method] of methods.entries()) {
      for (const field of ["median", "q25", "q75"]) {
        assert.deepEqual(plot.series[index][`${field}_ms`], measured.cases.map((item) => item.timings[method][`${field}_seconds`] * 1000));
      }
    }
  }
  for (const plot of charts.plots) {
    for (const input of plot.inputs) {
      const bytes = await readFile(path.join(root, input.path));
      assert.equal(createHash("sha256").update(bytes).digest("hex"), input.sha256);
    }
    const svg = await readFile(path.join(root, "site/assets", plot.asset), "utf8");
    assert.doesNotMatch(svg, /\bRust\b/i);
    assert.ok(svg.includes("OpenQuantum"));
  }
  const wigner = charts.plots.find((item) => item.asset === "wigner-comparison.svg");
  const wignerSvg = await readFile(path.join(root, "site/assets/wigner-comparison.svg"), "utf8");
  const height = Number(wignerSvg.match(/viewBox="0 0 [\d.]+ ([\d.]+)"/)[1]);
  const axisLabels = [...wignerSvg.matchAll(/<text[^>]+y="([\d.]+)"[^>]*>x<\/text>/g)];
  assert.equal(axisLabels.length, 3);
  assert.ok(axisLabels.every((match) => Number(match[1]) < height - 2));
  assert.deepEqual(wigner.shape, [201, 201]);
  assert.ok(wigner.max_absolute_difference <= 1e-12);
});

test("homepage install commands, Desktop release link, research showcase and capability counts stay aligned with zh and en READMEs", async () => {
  const readme = await readFile(path.join(root, "README.md"), "utf8");
  const readmeEn = await readFile(path.join(root, "docs/readme/README.en.md"), "utf8");
  const { version } = await json("package.json");
  const expectedCli = "git clone --depth 1 https://github.com/xi-zhao/OpenQuantum.git && cd OpenQuantum && npm ci\nnpm run skill-suite:install -- --host auto";
  for (const [label, source] of [["zh", html], ["en", htmlEn]]) {
    const shownCli = source.match(/<pre id="cli-install-cmd"[^>]*><code>([\s\S]+?)<\/code><\/pre>/)[1]
      .replaceAll("&amp;", "&");
    assert.equal(shownCli, expectedCli, `${label}: CLI install command mismatch`);
    const shownPrompt = source.match(/<pre id="ai-install-prompt"[^>]*><code>([\s\S]+?)<\/code><\/pre>/)[1]
      .replaceAll("&amp;", "&");
    assert.ok(shownPrompt.includes("npm run skill-suite:install -- --host auto"), `${label}: missing --host auto in AI self-install prompt`);
    assert.ok(source.includes(`https://github.com/xi-zhao/OpenQuantum/releases/tag/v${version}`), `${label}: missing Desktop release link`);
    assert.ok(source.includes("https://github.com/xi-zhao/OpenQuantum-papers"), `${label}: missing OpenQuantum-papers showcase link`);
    assert.ok(source.includes("https://github.com/xi-zhao/QwenQPU"), `${label}: missing QwenQPU showcase link`);
  }
  assert.ok(readme.includes("npm run skill-suite:install -- --host auto"));
  assert.ok(readmeEn.includes("npm run skill-suite:install -- --host auto"));
  assert.ok(readme.includes("https://github.com/xi-zhao/OpenQuantum-papers"));
  assert.ok(readmeEn.includes("https://github.com/xi-zhao/OpenQuantum-papers"));
  // README counts are themselves checked against the source inventory by the catalog test.
  const [, skills, servers] = readme.match(/当前源码分发 \*\*(\d+) 个内置 Skill、(\d+) 个 MCP 服务连接/);
  assert.ok(html.includes(`<strong>${skills}</strong> 个内置 Skill`));
  assert.ok(html.includes(`<strong>${servers}</strong> 个 MCP 服务连接`));
  assert.ok(htmlEn.includes(`<strong>${skills}</strong> Built-in Skills`));
  assert.ok(htmlEn.includes(`<strong>${servers}</strong> MCP Connections`));
});
