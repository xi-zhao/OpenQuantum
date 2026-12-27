import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { Parser as HtmlParser } from "htmlparser2";
import { fromMarkdown } from "mdast-util-from-markdown";
import { parse, postprocess, preprocess } from "micromark";

const root = fileURLToPath(new URL("..", import.meta.url));

function included(file) {
  if (file.startsWith(".agents/skills/pasqal-experiments/upstream/")
      || file.startsWith("docs/integrations/evidence/")) return false;
  return /^[^/]+\.md$/i.test(file)
    || /^docs\/.+\.md$/i.test(file)
    || /^\.agents\/skills\/[^/]+\/SKILL\.md$/.test(file);
}

// CommonMark permits an unclosed fence through EOF. Inspect concrete tokens to
// reject that case without confusing longer fences, list/quote containers or
// indented code with independent fenced blocks. These parsers already ship in
// the locked dependency tree; this test adds no production dependency.
function unclosedFences(source) {
  const events = postprocess(parse().document().write(preprocess()(source, undefined, true)));
  const errors = [];
  let block;
  for (const [event, token] of events) {
    if (event === "enter" && token.type === "codeFenced") {
      block = { line: token.start.line, fences: 0 };
    } else if (event === "enter" && token.type === "codeFencedFence") {
      block.fences += 1;
    } else if (event === "exit" && token.type === "codeFenced") {
      if (block.fences !== 2) errors.push(block.line);
      block = undefined;
    }
  }
  return errors;
}

function linkDestinations(source) {
  const links = [];
  function visit(node) {
    if (["link", "image", "definition"].includes(node.type)) {
      links.push({ url: node.url, line: node.position.start.line });
    }
    if (node.type === "html") {
      const html = node.value.replace(/<!--[\s\S]*?-->/g, "");
      for (const match of html.matchAll(/\b(?:href|src)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi)) {
        links.push({ url: match[1] ?? match[2] ?? match[3], line: node.position.start.line });
      }
    }
    // Code and inlineCode are leaves: their apparent links are never visited.
    for (const child of node.children ?? []) visit(child);
  }
  visit(fromMarkdown(source));
  return links;
}

function relativeDestination(url) {
  const value = url.trim();
  if (!value || value.startsWith("#") || value.startsWith("/")
      || /^[a-z][a-z\d+.-]*:/i.test(value)) return null;
  // Explicit template values, including URL-encoded placeholders, are examples.
  const decoded = decodeURIComponent(value);
  if (/\$\{|\{\{|\}\}|<[^>]*>|(?:^|\/)\*+(?:\/|$)/.test(decoded)) return null;
  const local = value.split(/[?#]/, 1)[0];
  return local ? decodeURIComponent(local) : null;
}

function localFragmentTarget(url) {
  const value = url.trim();
  if (!value || value.startsWith("/") || /^[a-z][a-z\d+.-]*:/i.test(value)) return null;
  const hashIndex = value.indexOf("#");
  if (hashIndex === -1) return null;
  const rawFragment = value.slice(hashIndex + 1).trim();
  if (!rawFragment) return null;
  const decoded = decodeURIComponent(value);
  if (/\$\{|\{\{|\}\}|<[^>]*>|(?:^|\/)\*+(?:\/|$)/.test(decoded)) return null;
  const localPart = value.slice(0, hashIndex).split("?", 1)[0];
  return {
    local: localPart ? decodeURIComponent(localPart) : null,
    fragment: decodeURIComponent(rawFragment),
  };
}

function headingPlainText(node) {
  if (node.type === "text" || node.type === "inlineCode") return node.value;
  if (node.type === "html") return "";
  return (node.children ?? []).map(headingPlainText).join("");
}

function githubSlug(text) {
  return text
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\p{M}\s_-]/gu, "")
    .replace(/ /g, "-");
}

function nextUniqueSlug(base, used) {
  let candidate = base;
  let suffix = 0;
  while (used.has(candidate)) {
    suffix += 1;
    candidate = `${base}-${suffix}`;
  }
  used.add(candidate);
  return candidate;
}

function documentAnchors(source) {
  const anchors = new Set();
  const headingSlugs = new Set();
  function visit(node) {
    if (node.type === "heading") {
      const slug = githubSlug(headingPlainText(node));
      if (slug) anchors.add(nextUniqueSlug(slug, headingSlugs));
    }
    if (node.type === "html") {
      const htmlParser = new HtmlParser({
        onopentag(name, attrs) {
          const id = attrs.id?.trim();
          if (id) anchors.add(id);
          if (name.toLowerCase() === "a") {
            const anchorName = attrs.name?.trim();
            if (anchorName) anchors.add(anchorName);
          }
        },
      });
      htmlParser.write(node.value);
      htmlParser.end();
    }
    for (const child of node.children ?? []) visit(child);
  }
  visit(fromMarkdown(source));
  return anchors;
}

const files = execFileSync("git", ["ls-files", "-z"], { cwd: root, encoding: "utf8" })
  .split("\0").filter(included);
const documents = await Promise.all(files.map(async (file) => ({
  file, source: await readFile(path.join(root, file), "utf8"),
})));

test("documentation guard covers tracked roots, docs and owned Skill instructions", () => {
  for (const file of ["README.md", "CURRENT.md", "docs/README.md", ".agents/skills/qpanda-qubo/SKILL.md"]) {
    assert.ok(files.includes(file), file);
  }
  for (const file of ["docs/integrations/evidence/example.md", ".agents/skills/pasqal-experiments/upstream/SKILL.md", "node_modules/demo/README.md"]) {
    assert.equal(included(file), false, file);
  }
});

test("documentation guard understands fence containers and genuine missing closures", () => {
  assert.deepEqual(unclosedFences("````md\n```js\nx\n```\n````\n> ~~~\n> x\n> ~~~\n- ```\n  x\n  ```"), []);
  assert.deepEqual(unclosedFences("```js\nx"), [1]);
  assert.deepEqual(unclosedFences("```js\nx\n    ```"), [1]);
  assert.deepEqual(unclosedFences("~~~\nx\n~~"), [1]);
  assert.deepEqual(unclosedFences("    ```\n    not a fenced block"), []);
});

test("documentation guard finds inline, image, reference and HTML links outside code", () => {
  const source = "[one](../file.md#part) ![two](<img space.png>) [ref][r]\n\n[r]: data/local.json\n\n<img src='assets/a.svg'>\n\n`[inline](ignored.md)`\n\n```md\n[x](ignored.md)\n```";
  assert.deepEqual(linkDestinations(source).map(({ url }) => url), ["../file.md#part", "img space.png", "data/local.json", "assets/a.svg"]);
  for (const external of ["https://example.org", "mailto:me@example.org", "data:image/png;base64,abc", "#section", "plugin://example", "${ROOT}/example", "{{path}}", "docs/<name>.md"]) {
    assert.equal(relativeDestination(external), null, external);
  }
  assert.equal(relativeDestination("assets/img%20space.png?size=2#part"), "assets/img space.png");
});

test("documentation guard extracts GitHub heading slugs, duplicate headings and HTML anchors", () => {
  const anchors = documentAnchors("# Overview\n\n## `Tool` API & 边界\n\n## Overview\n\n## A\n\n## A-1\n\n## A\n\n<a id=\"custom-id\"></a>\n<a name=\"legacy-name\"></a>\n<div data-id=\"ignored-data\" custom-name=\"ignored-name\" name=\"ignored-div-name\" title=\"See id=ghost here\">id=prose-ghost</div>\n\n```md\n## Ignored Heading\n```\n");
  assert.equal(anchors.has("overview"), true);
  assert.equal(anchors.has("overview-1"), true);
  assert.equal(anchors.has("tool-api--边界"), true);
  assert.equal(anchors.has("a"), true);
  assert.equal(anchors.has("a-1"), true);
  assert.equal(anchors.has("a-2"), true);
  assert.equal(anchors.has("custom-id"), true);
  assert.equal(anchors.has("legacy-name"), true);
  assert.equal(anchors.has("ignored-data"), false);
  assert.equal(anchors.has("ignored-name"), false);
  assert.equal(anchors.has("ignored-div-name"), false);
  assert.equal(anchors.has("ghost"), false);
  assert.equal(anchors.has("prose-ghost"), false);
  assert.equal(anchors.has("ignored-heading"), false);
  assert.deepEqual(localFragmentTarget("#custom-id"), { local: null, fragment: "custom-id" });
  assert.deepEqual(localFragmentTarget("docs/README.md#%E5%9B%9B%E6%9D%A1%E8%B4%A1%E7%8C%AE%E8%B7%AF%E5%BE%84"), { local: "docs/README.md", fragment: "四条贡献路径" });
  assert.equal(localFragmentTarget("https://example.org#top"), null);
});

test("all tracked documentation fenced code blocks close", (t) => {
  const failures = documents.flatMap(({ file, source }) => unclosedFences(source)
    .map((line) => `${file}:${line}: unclosed fenced code block`));
  t.diagnostic(`Scanned ${documents.length} tracked Markdown files`);
  assert.deepEqual(failures, []);
});

test("all tracked documentation local links and images resolve inside the repository", async (t) => {
  const failures = [];
  let checked = 0;
  for (const { file, source } of documents) {
    for (const { url, line } of linkDestinations(source)) {
      try {
        const relative = relativeDestination(url);
        if (relative === null) continue;
        checked += 1;
        const target = path.resolve(root, path.dirname(file), relative);
        const within = path.relative(root, target);
        assert.ok(within !== ".." && !within.startsWith(`..${path.sep}`) && !path.isAbsolute(within), "target escapes repository");
        const info = await stat(target);
        assert.ok(info.isFile() || info.isDirectory(), "target is not a file or directory");
      } catch (error) {
        failures.push(`${file}:${line}: ${url} (${error.code ?? error.message})`);
      }
    }
  }
  t.diagnostic(`Checked ${checked} local links across ${documents.length} tracked Markdown files`);
  assert.deepEqual(failures, []);
});

test("all tracked documentation Markdown fragment anchors resolve", async (t) => {
  const anchorCache = new Map();
  for (const { file, source } of documents) {
    anchorCache.set(path.resolve(root, file), documentAnchors(source));
  }
  async function anchorsFor(targetPath) {
    if (!anchorCache.has(targetPath)) {
      const text = await readFile(targetPath, "utf8");
      anchorCache.set(targetPath, documentAnchors(text));
    }
    return anchorCache.get(targetPath);
  }

  const failures = [];
  let checked = 0;
  for (const { file, source } of documents) {
    for (const { url, line } of linkDestinations(source)) {
      const parsed = localFragmentTarget(url);
      if (!parsed) continue;
      const target = parsed.local === null
        ? path.resolve(root, file)
        : path.resolve(root, path.dirname(file), parsed.local);
      if (!target.toLowerCase().endsWith(".md")) continue;
      const within = path.relative(root, target);
      if (within === ".." || within.startsWith(`..${path.sep}`) || path.isAbsolute(within)) continue;
      checked += 1;
      try {
        const anchors = await anchorsFor(target);
        const lower = parsed.fragment.toLowerCase();
        if (!anchors.has(parsed.fragment) && !anchors.has(lower)) {
          failures.push(`${file}:${line}: ${url} (anchor #${parsed.fragment} not found in ${path.relative(root, target)})`);
        }
      } catch (error) {
        failures.push(`${file}:${line}: ${url} (${error.code ?? error.message})`);
      }
    }
  }
  t.diagnostic(`Checked ${checked} Markdown fragment anchors across ${documents.length} tracked Markdown files`);
  assert.deepEqual(failures, []);
});
