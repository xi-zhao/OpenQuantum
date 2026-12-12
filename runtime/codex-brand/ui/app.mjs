import { App, applyDocumentTheme, applyHostStyleVariables } from "@modelcontextprotocol/ext-apps";
import "./style.css";

const $ = (selector) => document.querySelector(selector);
const preview = window.parent === window
  && ["127.0.0.1", "localhost", "[::1]"].includes(location.hostname)
  && location.hash.startsWith("#preview=");
const previewToken = preview ? location.hash.slice(9) : null;
if (preview) history.replaceState(null, "", location.pathname);

let app = null;
let snapshot = null;
let activeTab = "overview";
let searchQuery = "";
let domainFilter = "all";
let busy = false;

const DOMAIN_LABELS = {
  all: "全部领域",
  circuit: "电路与编译",
  variational: "变分与算法",
  chemistry: "化学与多体",
  dynamics: "动力学与测控",
  qec: "量子纠错",
  optimization: "优化与 QML",
  hardware: "硬件与云端",
  audit: "科学审计",
  general: "通用研究",
};

const PROMPT_TEMPLATES = [
  {
    title: "电路相位陷阱验证（QCEC）",
    prompt: "$openquantum-mode 请验证 X;Z 与 Z;X 在单独执行和作为受控子程序时是否等价，并给出独立 Qiskit 复核结果。",
  },
  {
    title: "VQE 精度与收敛审计（QGS）",
    prompt: "$openquantum-mode 帮我跑一组二量子位实 Pauli 哈密顿量 VQE 基准，对比正常预算与低预算下能量误差和收敛状态。",
  },
  {
    title: "表面码记忆实验统计（QEC）",
    prompt: "$openquantum-mode 运行 d=3 零噪声旋转表面码 1000 shots 存储实验，给出 Wilson 95% 置信区间并解释为何不能推导出阈值。",
  },
];

function el(tag, props = {}, children = []) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key === "className") node.className = value;
    else if (key === "text") node.textContent = value;
    else if (key === "dataset") Object.assign(node.dataset, value);
    else if (key.startsWith("on") && typeof value === "function") node.addEventListener(key.slice(2).toLowerCase(), value);
    else if (value !== undefined && value !== null) node.setAttribute(key, String(value));
  }
  for (const child of Array.isArray(children) ? children : [children]) {
    if (typeof child === "string") node.append(document.createTextNode(child));
    else if (child) node.append(child);
  }
  return node;
}

function setNotice(message, isError = false) {
  const node = $("#notice");
  node.textContent = message;
  node.className = isError ? "error" : "";
}

async function callControl(input) {
  if (preview) {
    const response = await fetch("/brand", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${previewToken}`,
      },
      body: JSON.stringify(input),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "操作失败");
    return data;
  }
  const result = await app.callServerTool({ name: "openquantum_settings", arguments: input });
  if (result.isError) {
    throw new Error(result.content?.find((item) => item.type === "text")?.text || "操作失败");
  }
  const data = result._meta?.openquantumBrand;
  if (!data) throw new Error("宿主未返回 OpenQuantum 控制台状态");
  return data;
}

async function openExternalUrl(url) {
  try {
    if (app && typeof app.openLink === "function") {
      await app.openLink({ url });
      return;
    }
  } catch { /* Fallback below. */ }
  window.open(url, "_blank", "noopener,noreferrer");
}

async function runAction(input, workingMsg, successMsg) {
  if (busy) return;
  busy = true;
  $("#content").setAttribute("aria-busy", "true");
  if (workingMsg) setNotice(workingMsg);
  try {
    const data = await callControl(input);
    if (data?.url) {
      await openExternalUrl(data.url);
      setNotice(`已在浏览器打开 ${data.field} 本机安全录入页，保存后点击「刷新状态」核对。`);
      return;
    }
    snapshot = data?.snapshot ?? data;
    if (successMsg) setNotice(successMsg);
    else if (input.action === "snapshot") setNotice("");
    render();
  } catch (error) {
    setNotice(error instanceof Error ? error.message : String(error), true);
  } finally {
    busy = false;
    $("#content").setAttribute("aria-busy", "false");
  }
}

async function copyText(text, label) {
  try {
    await navigator.clipboard.writeText(text);
    setNotice(`已复制 ${label}，粘贴到对话即可激活。`);
  } catch {
    setNotice(`请手动复制：${text}`);
  }
}

function renderOverview(root) {
  const readyEnvs = snapshot.environments.filter((item) => item.state === "prepared").length;
  const hero = el("section", { className: "hero" }, [
    el("h1", { text: "OpenQuantum 量子科研工作模式" }),
    el("p", { text: "面向所有编码宿主的量子科研技能套件。未在对话显式唤起前零模型工具注入，侧边控制台与命令行共享同一份 ~/.openquantum/ 配置与内容寻址缓存。" }),
    el("div", { className: "kpi-grid" }, [
      el("div", { className: "kpi" }, [el("div", { className: "label", text: "顶层显式 Skill" }), el("div", { className: "value", text: String(snapshot.topLevelSkills.length) })]),
      el("div", { className: "kpi" }, [el("div", { className: "label", text: "默认模型工具注入" }), el("div", { className: "value", text: String(snapshot.release.modelVisibleTools) })]),
      el("div", { className: "kpi" }, [el("div", { className: "label", text: "按需领域卡片" }), el("div", { className: "value", text: String(snapshot.domains.length) })]),
      el("div", { className: "kpi" }, [el("div", { className: "label", text: "已就绪锁定环境" }), el("div", { className: "value", text: `${readyEnvs} / ${snapshot.environments.length}` })]),
    ]),
  ]);

  const skillSection = el("section", {}, [
    el("div", { className: "section-head" }, [
      el("h2", { text: "5 个显式入口命令" }),
      el("span", { text: "仅在用户主动输入时载入上下文" }),
    ]),
    el("div", { className: "cards" }, snapshot.topLevelSkills.map((skill) => el("article", { className: "card" }, [
      el("div", { className: "card-row" }, [
        el("h3", { text: skill.title }),
        el("span", { className: "code-pill", text: skill.command }),
      ]),
      el("p", { text: skill.summary }),
      el("div", { className: "actions" }, [
        el("button", { type: "button", text: "复制命令", onClick: () => void copyText(skill.command, skill.command) }),
      ]),
    ]))),
  ]);

  const promptSection = el("section", {}, [
    el("div", { className: "section-head" }, [
      el("h2", { text: "高区分度科研示例" }),
      el("span", { text: "一键复制发往 Codex 对话" }),
    ]),
    el("div", { className: "cards" }, PROMPT_TEMPLATES.map((item) => el("article", { className: "card" }, [
      el("h3", { text: item.title }),
      el("p", { text: item.prompt }),
      el("div", { className: "actions" }, [
        el("button", { type: "button", className: "primary", text: "复制示例提示词", onClick: () => void copyText(item.prompt, item.title) }),
      ]),
    ]))),
  ]);

  root.append(hero, skillSection, promptSection);
}

function envBadge(state) {
  if (state === "prepared") return { text: "已就绪", tone: "ready" };
  if (state === "stale") return { text: "锁已变更需重装", tone: "warn" };
  if (state === "unsupported_platform") return { text: "当前平台不支持", tone: "blocked" };
  return { text: "未准备", tone: "warn" };
}

function renderCapabilities(root) {
  const envSection = el("section", {}, [
    el("div", { className: "section-head" }, [
      el("h2", { text: "内置锁定科学环境" }),
      el("span", { text: `共享缓存：${snapshot.paths.cacheRoot}` }),
    ]),
    el("div", { className: "cards" }, snapshot.environments.map((item) => {
      const badge = envBadge(item.state);
      return el("article", { className: "card" }, [
        el("div", { className: "card-row" }, [
          el("h3", { text: item.id }),
          el("span", { className: "badge", dataset: { tone: badge.tone }, text: badge.text }),
        ]),
        el("p", { text: `语言 ${item.language} ${item.pythonVersion ?? ""} · 模块 ${item.modules.join(", ") || "builtin"}` }),
        el("p", { text: `锁摘要 ${item.lockSha256.slice(0, 16)}…` }),
        el("div", { className: "actions" }, [
          el("button", {
            type: "button",
            className: item.state === "prepared" ? "" : "primary",
            disabled: item.prohibited || item.state === "unsupported_platform",
            text: item.state === "prepared" ? "复核环境" : "准备环境",
            onClick: () => void runAction(
              { action: item.state === "prepared" ? "env.inspect" : "env.prepare", id: item.id },
              item.state === "prepared" ? `正在检查 ${item.id}…` : `正在按锁定依赖准备 ${item.id}…`,
              item.state === "prepared" ? `${item.id} 状态已刷新。` : `${item.id} 已准备就绪，对话中的 $openquantum-mode 可直接复用。`,
            ),
          }),
        ]),
      ]);
    })),
  ]);

  const domainList = el("div", { className: "domain-list" });
  const countLabel = el("span");

  const renderDomainRows = () => {
    const filtered = snapshot.domains.filter((item) => {
      if (domainFilter !== "all" && item.domain !== domainFilter) return false;
      if (!searchQuery.trim()) return true;
      const hay = `${item.id} ${item.title} ${item.summary} ${item.sdkId ?? ""}`.toLowerCase();
      return hay.includes(searchQuery.trim().toLowerCase());
    });
    countLabel.textContent = `显示 ${filtered.length} / ${snapshot.domains.length} 项（写入 ~/.openquantum/config.json）`;
    domainList.replaceChildren(...filtered.slice(0, 60).map((item) => el("div", { className: "domain-row" }, [
      el("div", { className: "domain-meta" }, [
        el("strong", { text: item.id }),
        el("span", { className: "tags", text: `${DOMAIN_LABELS[item.domain] ?? item.domain}${item.hasValidator ? " · 含独立验证器" : ""}` }),
        el("p", { text: item.summary }),
      ]),
      el("button", {
        type: "button",
        text: item.prohibited ? "已禁用（点此恢复）" : "允许使用（点此禁用）",
        onClick: () => void runAction(
          { action: "prohibition.set", id: item.id, prohibited: !item.prohibited },
          `正在更新 ${item.id} 策略…`,
          `${item.id} 已${item.prohibited ? "恢复允许" : "写入禁用列表"}，$openquantum-mode 与 oq.mjs 立即生效。`,
        ),
      }),
    ])));
  };

  const searchInput = el("input", {
    type: "search",
    placeholder: "搜索 194 张量子领域与 SDK 卡片…",
    value: searchQuery,
    onInput: (event) => {
      searchQuery = event.target.value;
      renderDomainRows();
    },
  });
  const select = el("select", {
    onChange: (event) => {
      domainFilter = event.target.value;
      renderDomainRows();
    },
  }, Object.entries(DOMAIN_LABELS).map(([key, label]) => {
    const opt = el("option", { value: key, text: label });
    if (key === domainFilter) opt.selected = true;
    return opt;
  }));

  renderDomainRows();
  const domainSection = el("section", {}, [
    el("div", { className: "section-head" }, [
      el("h2", { text: "领域能力与禁用开关" }),
      countLabel,
    ]),
    el("div", { className: "toolbar" }, [searchInput, select]),
    domainList,
  ]);

  root.append(envSection, domainSection);
}

function renderPolicy(root) {
  const cacheInput = el("input", { type: "text", value: snapshot.config.cacheDir ?? "~/.openquantum/cache" });
  const threadsInput = el("input", { type: "number", min: "1", max: "64", placeholder: "留空使用默认", value: snapshot.config.computeThreads ?? "" });
  const timeoutInput = el("input", { type: "number", min: "0", max: "3600000", placeholder: "毫秒（0 表示不限）", value: snapshot.config.computeTimeoutMs ?? "" });

  const configSection = el("section", { className: "card" }, [
    el("div", { className: "section-head" }, [
      el("h2", { text: "共享运行配置" }),
      el("span", { text: snapshot.paths.configPath }),
    ]),
    el("div", { className: "form-grid" }, [
      el("label", { className: "field" }, [el("span", { text: "内容寻址缓存目录" }), cacheInput]),
      el("label", { className: "field" }, [el("span", { text: "默认计算线程数 (1-64)" }), threadsInput]),
      el("label", { className: "field" }, [el("span", { text: "单次超时毫秒数" }), timeoutInput]),
    ]),
    el("p", { text: "真实云 QPU 提交在 v0 策略中强制关闭（cloudSubmission: disabled），仅允许本地建模、资源估算与仿真。" }),
    el("div", { className: "actions" }, [
      el("button", {
        type: "button",
        className: "primary",
        text: "保存并回读核对",
        onClick: () => void runAction(
          {
            action: "config.update",
            cacheDir: cacheInput.value.trim() || null,
            computeThreads: threadsInput.value === "" ? null : Number(threadsInput.value),
            computeTimeoutMs: timeoutInput.value === "" ? null : Number(timeoutInput.value),
          },
          "正在保存配置并回读核对…",
          "配置已保存到 ~/.openquantum/config.json 并与 oq.mjs 同步。",
        ),
      }),
    ]),
  ]);

  const credSection = el("section", {}, [
    el("div", { className: "section-head" }, [
      el("h2", { text: "本机系统凭据库（Keyring）" }),
      el("span", { text: snapshot.keyringAvailable ? "仅展示配置状态，明文永不经由对话或 MCP 传输" : "当前环境未加载系统凭据库" }),
    ]),
    el("div", { className: "cards" }, snapshot.services.map((service) => el("article", { className: "card" }, [
      el("div", { className: "card-row" }, [
        el("h3", { text: service.title }),
        el("span", { className: "badge", dataset: { tone: service.configuredCount > 0 ? "ready" : "warn" }, text: `${service.configuredCount}/${service.fields.length} 已保存` }),
      ]),
      ...service.fields.map((field) => el("div", { className: "card-row" }, [
        el("span", { text: `${field.label} (${field.ref})` }),
        el("div", { className: "actions" }, [
          el("button", {
            type: "button",
            disabled: !field.available,
            text: field.configured ? "更新" : "安全录入",
            onClick: () => void runAction({ action: "credential.open", field: field.ref }, `正在生成 ${field.ref} 本机安全录入链接…`),
          }),
          ...(field.configured ? [el("button", {
            type: "button",
            className: "quiet",
            text: "清除",
            onClick: () => void runAction({ action: "credential.remove", field: field.ref }, `正在清除 ${field.ref}…`, `已从系统凭据库移除 ${field.ref}。`),
          })] : []),
        ]),
      ])),
    ]))),
  ]);

  root.append(configSection, credSection);
}

function render() {
  const root = $("#content");
  root.replaceChildren();
  $("#app").dataset.tab = activeTab;
  document.querySelectorAll("nav button").forEach((btn) => {
    const selected = btn.dataset.tab === activeTab;
    btn.classList.toggle("active", selected);
    btn.setAttribute("aria-selected", String(selected));
  });
  if (!snapshot) return;
  if (activeTab === "overview") renderOverview(root);
  else if (activeTab === "capabilities") renderCapabilities(root);
  else renderPolicy(root);
}

document.querySelectorAll("nav button").forEach((btn) => {
  btn.addEventListener("click", () => {
    activeTab = btn.dataset.tab;
    render();
  });
});

$("#refresh").addEventListener("click", () => void runAction({ action: "snapshot" }, "正在刷新状态…", "状态已刷新。"));
$("#github-link").addEventListener("click", (event) => {
  if (!preview && app) {
    event.preventDefault();
    void openExternalUrl("https://github.com/xi-zhao/OpenQuantum");
  }
});

async function boot() {
  if (!preview) {
    app = new App({ name: "OpenQuantum", version: "__RELEASE_VERSION__" });
    app.onhostcontextchanged = (context) => {
      if (context?.theme) applyDocumentTheme(context.theme);
      if (context?.styles?.variables) applyHostStyleVariables(context.styles.variables);
    };
    await app.connect();
    const context = app.getHostContext();
    if (context?.theme) applyDocumentTheme(context.theme);
    if (context?.styles?.variables) applyHostStyleVariables(context.styles.variables);
  }
  await runAction({ action: "snapshot" }, "正在读取 OpenQuantum 状态…");
}

void boot();
