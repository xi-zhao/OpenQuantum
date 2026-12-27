import { App, applyHostStyleVariables, applyDocumentTheme } from "@modelcontextprotocol/ext-apps";
import { openHostLink, validateSafeUrl } from "./open-link.mjs";
import { credentialEntries, renderCredentialCards } from "./credential-cards.mjs";
import { environmentLabel, environmentPanel } from "./environment-cards.mjs";
import { SETTINGS_TABS, skillPresentation, shortDescription, toolState, skillPreparation, skillEnvironment, skillIssue, environmentState, providerState, connectionState } from "./settings-model.mjs";
import { accountState } from "./credential-groups.mjs";
import { SettingsSession, sameConnectionDestination } from "./settings-recovery.mjs";
import { PreparationPoller } from "./preparation-poller.mjs";
import "./style.css";

const desktop = document.querySelector('meta[name="openquantum-host"]')?.content === "Desktop";
if (desktop) document.documentElement.dataset.host = "desktop";
const uiSession = document.querySelector('meta[name="openquantum-ui-session"]')?.content || null;
const hostName = desktop ? "Desktop" : "Codex";
const $ = selector => document.querySelector(selector);
const filterToolbar = $("#toolbar");
let snapshot, tab = "runtime", busy = false, app;
let desktopLocale = "zh";
const isDesktopZh = () => !desktop || desktopLocale.toLowerCase().startsWith("zh");
const dText = (zhText, enText) => (isDesktopZh() ? zhText : enText);
let doctorSnapshot = null, doctorCheckedAt = null, doctorBusy = false, doctorError = null;
let doctorCopyState = "idle", doctorCopiedTimer = null;
let selectedEntry, detailPane, showDetail = false;
let catalogScroll = 0;
let preparationFocus = desktop && location.hash.startsWith("#skill=") ? { skillId: decodeURIComponent(location.hash.slice(7)) } : undefined;
let defaultState;
const settingsSession = new SettingsSession(request);
const connectionDrafts = new Map();
const environmentDrafts = new Map();
const preparationPoller = new PreparationPoller({
  canPoll: () => !busy && !settingsSession.pending && !document.activeElement?.matches("input, textarea"),
  refresh: async () => { await updateSnapshot({ action: "snapshot" }); reportEnvironmentCompletion(); render(); },
  onError: () => notice("暂时无法读取安装进度，请刷新重试。安装操作会在本机继续。", true),
});
preparationPoller.setSuspended(document.hidden);
window.addEventListener("pagehide", () => preparationPoller.setSuspended(true));
window.addEventListener("pageshow", () => preparationPoller.setSuspended(document.hidden));
document.addEventListener("visibilitychange", () => preparationPoller.setSuspended(document.hidden));
let pendingEnvironmentNotice;
let pendingFocusKey;
function environmentFor(item) { return snapshot.environments?.find(value => value.id === item.environmentId); }
function reportEnvironmentCompletion() {
  if (!pendingEnvironmentNotice) return;
  const environment = snapshot.environments?.find(item => item.id === pendingEnvironmentNotice.id);
  if (!environment || environment.job?.id !== pendingEnvironmentNotice.jobId) { pendingEnvironmentNotice = null; return; }
  if (["preparing", "cancelling"].includes(environment.state)) return;
  notice(environment.ready ? "环境已准备，Agent 可直接使用。" : `${environmentLabel(environment)}${environmentState(environment).actionLabel ? `，请${environmentState(environment).actionLabel}。` : "。"}`, ["failed", "interrupted"].includes(environment.state));
  pendingEnvironmentNotice = null;
}
const expandedGroups = new Map();
const selectedEnvironments = new Map();
function t(key, params) {
  let value = snapshot?.components?.copy?.[key] ?? key;
  for (const [name, replacement] of Object.entries(params ?? {})) value = value.replaceAll(`{${name}}`, replacement);
  return value;
}
function skillEntries() {
  return (snapshot.components?.skills ?? snapshot.skills).map(skill => skillPresentation({ ...skill,
    description: /\p{Script=Han}/u.test(skill.description ?? "") ? skill.description : snapshot.tools.find(tool => skill.relations?.toolIds.includes(tool.id))?.summary ?? skill.description }));
}
function allServices() {
  const entries = snapshot.components?.mcpServers ?? snapshot.providers;
  return [...entries, ...snapshot.providers.filter(item => !entries.some(entry => entry.id === item.id))];
}
function mcpEntries() { return allServices().filter(item => !item.id.startsWith("native:")); }
function unlinkedServices() {
  return allServices().filter(item => item.id.startsWith("native:") && !skillEntries().some(skill => skill.relations?.providerIds.includes(item.id)));
}
const preview = window.parent === window && ["127.0.0.1", "localhost", "[::1]"].includes(location.hostname) && location.hash.startsWith("#preview=");
const previewToken = preview ? location.hash.slice(9) : null;
if (preview || desktop) history.replaceState(null, "", location.pathname);
function element(tag, text, className) { const node = document.createElement(tag); if (text !== undefined) node.textContent = text; if (className) node.className = className; return node; }
function notice(message, error = false, tone = "info") {
  const node = $("#notice");
  node.textContent = message; node.className = error ? "error" : "";
  node.dataset.tone = error ? "error" : tone;
}
async function request(input) {
  if (preview || desktop) {
    const response = await fetch(desktop ? "/openquantum/api/preparation" : "/settings", { method: "POST", headers: { "Content-Type": "application/json", ...(preview ? { Authorization: `Bearer ${previewToken}` } : {}) }, body: JSON.stringify(input) });
    const value = await response.json(); if (!response.ok) throw new Error(value.error); return value;
  }
  const result = await app.callServerTool({ name: "openquantum_settings", arguments: uiSession ? { ...input, uiSession } : input });
  if (result.isError) throw new Error(result.content?.find(item => item.type === "text")?.text || "操作失败");
  const value = result._meta?.openquantumSettings;
  if (!value) throw new Error("宿主未返回设置数据，请检查插件版本");
  return value;
}
async function updateSnapshot(input) {
  const result = await settingsSession.update(input);
  snapshot = result.snapshot;
  preparationPoller.update(snapshot);
  if (result.save) {
    if (!result.confirmed) throw new Error(result.error || "已读取最新设置，但无法确认上次保存。请核对当前内容；编辑草稿已保留。");
    if (["connection.add", "connection.update"].includes(result.save.action)) {
      const key = result.save.id ? `edit:${result.save.id}:${result.save.connectionInstance}` : "add";
      connectionDrafts.delete(key);
      const saved = snapshot.connections.find(item => item.id === (result.save.id ?? result.save.connection.id));
      if (saved) { selectedEntry = entryKey(saved, "connection"); showDetail = true; }
      expandedGroups.set(result.save.id ? `connection-edit:${result.save.id}` : "connection-add", false);
    }
    if (result.recovered) notice("已重新读取并核对当前设置，没有重复提交。");
  }
  return result;
}
async function run(input) {
  if (busy) return;
  busy = true;
  pendingFocusKey = document.activeElement?.dataset?.focusKey;
  pendingEnvironmentNotice = null;
  notice(input.action === "snapshot" ? "正在读取设置…" : input.action === "connection.test" ? "正在连接 MCP 并读取工具清单…" : "正在更新设置…", false, "working");
  $("#content").setAttribute("aria-busy", "true");
  document.querySelectorAll("button,input,select,textarea").forEach(node => node.disabled = true);
  try {
    const result = await updateSnapshot(input);
    if (input.action === "environment.configure") environmentDrafts.delete(input.id);
    const messages = { "connection.update": "连接已保存并关闭，请测试连接后重新启用 MCP 和 Tool。", "environment.install": "安装已开始。完成后 Agent 可直接调用。", "environment.check": "正在检查现有依赖与配置。", "environment.cancel": "已请求取消，正在等待安装进程退出。", "environment.configure": "配置已保存。" };
    notice(result.recovered ? "已重新读取并核对当前设置，没有重复提交。" : messages[input.action] ?? (input.action === "snapshot" ? "" : input.action === "skill.set" ? "选择已保存，新的准备和调用立即遵循此选择。" : "设置已保存。"));
    if (["environment.install", "environment.check", "environment.cancel"].includes(input.action)) {
      pendingEnvironmentNotice = { id: input.id, jobId: snapshot.environments?.find(item => item.id === input.id)?.job?.id };
      reportEnvironmentCompletion();
    }
  }
  catch (error) {
    if (input.action === "connection.test") {
      // Failed probes record connection status but return an error, not a snapshot.
      try { await updateSnapshot({ action: "snapshot" }); } catch { /* Keep the original failure visible. */ }
    }
    notice(error.message, true);
  }
  finally {
    busy = false;
    $("#content").setAttribute("aria-busy", "false");
    document.querySelectorAll("button,input,select,textarea").forEach(node => node.disabled = false);
    render();
  }
}
function switchFor(checked, label, action, { disabled = false, text } = {}) {
  const node = element("label", undefined, "switch");
  const input = element("input"); input.type = "checkbox"; input.checked = checked; input.setAttribute("aria-label", label);
  input.disabled = busy || disabled; input.dataset.focusKey = `${action.action}:${action.id}:${action.tool ?? ""}`;
  input.onchange = () => run({ ...action, enabled: input.checked }); node.append(input, element("span", text ?? (checked ? dText("已启用", "Enabled") : dText("未启用", "Disabled")))); return node;
}
function button(text, action, className) { const node = element("button", text, className); node.type = "button"; node.onclick = action; return node; }
const DESKTOP_CATEGORY_EN = Object.freeze({
  "电路与编译": "Circuits & Compilation",
  "算法与优化": "Algorithms & Optimization",
  "模拟与化学": "Simulation & Chemistry",
  "纠错与噪声": "QEC & Noise",
  "量子机器学习": "Quantum ML",
  "硬件与实验": "Hardware & Experiments",
  "量子信息与网络": "Quantum Info & Networking",
  "资料与辅助": "Guides & Utilities",
  "其他与自定义": "Other & Custom",
});
function categoryTitle(category) {
  const zhTitle = t(category.title);
  return isDesktopZh() ? zhTitle : (DESKTOP_CATEGORY_EN[zhTitle] ?? zhTitle);
}
function desktopAccountLabel(account) {
  if (!account || isDesktopZh()) return account?.label ?? "";
  const exact = {
    "无需账户": "No account required",
    "凭据未读取": "Credentials unreadable",
    "Token 已保存": "Token saved",
    "待配置 Token": "Token needed",
    "查看云端账户要求": "View cloud requirements",
    "凭据已保存": "Credentials saved",
    "云端按需配置": "Optional cloud account",
    "云端待配置 Key": "Cloud key needed",
    "云端待配置 Token": "Cloud token needed",
    "云端待配置 账户": "Cloud account needed",
  };
  return exact[account.label] ?? account.label;
}
function categories() { return snapshot.categories ?? [{ id: "other", title: "其他与自定义" }]; }
function categoryOf(item) { return categories().some(category => category.id === item.category) ? item.category : "other"; }
function searchText(item) {
  return [item.title, t(item.title ?? ""), item.id, item.summary, item.description, t(item.description ?? ""), item.note, item.provider, item.url, item.command,
    ...(item.serverNames ?? []),
    ...(item.fields ?? []).flatMap(field => [field.name, field.title, field.displayName, field.description]),
    ...(item.tools ?? []).flatMap(tool => typeof tool === "string" ? [tool] : [tool.name, tool.title, tool.description]),
    categories().find(value => value.id === categoryOf(item))?.title].filter(Boolean).join(" ").normalize("NFKC").toLowerCase();
}
function matches(item) {
  const query = $("#search").value.trim().normalize("NFKC").toLowerCase();
  const state = $("#state").value;
  const supported = item.supported !== false && item.configuration !== "unsupported";
  const prepared = () => (snapshot.connections.includes(item) ? connectionState(item) : providerState(item, snapshot)).key === "prepared";
  const recent = (snapshot.recentSkills ?? []).some(value => value.id === item.id);
  const account = accountState(item, snapshot.services ?? []);
  const stateMatches = state === "all" || (state === "recent" ? recent : state === "attention" ? Boolean(skillIssue(item, snapshot))
    : state === "accounts" ? account.key !== "none" : state === "configured" ? account.key === "configured"
    : state === "unsupported" ? !supported : ["prepared", "needs_setup"].includes(state)
      ? supported && prepared() === (state === "prepared") : supported && item.enabled === (state === "enabled"));
  return query.split(/\s+/).every(word => searchText(item).includes(word)) && stateMatches
    && ($("#category").value === "all" || categoryOf(item) === $("#category").value);
}
function categoryGroups(container, items, renderItem) {
  const filtered = items.filter(item => matches(item));
  for (const category of categories()) {
    const entries = filtered.filter(item => categoryOf(item) === category.id);
    if (!entries.length) continue;
    const group = element("section", undefined, "catalog-group");
    const heading = element("h2", categoryTitle(category));
    heading.append(element("span", `${entries.length}`, "hint"));
    const grid = element("div", undefined, "catalog-grid");
    for (const item of entries) grid.append(renderItem(item));
    group.append(heading, grid);
    container.append(group);
  }
  return filtered.length;
}
function entryKey(item, scope) {
  return scope === "connection" ? `${scope}:${item.id}:${item.instance}` : `${scope}:${item.id}`;
}
function desktopStatusLabel(label) {
  if (!desktop || !label) return label;
  const zhText = String(label)
    .replace("当前插件不支持", "当前暂不支持")
    .replace("内置 Tool 已禁止", "内置工具已停用")
    .replace("内置 Tool 允许按需使用", "已启用 · 按需调用")
    .replace("MCP 已禁止", "服务已停用")
    .replace("MCP 允许按需使用", "已启用 · 按需调用")
    .replace("通过宿主 Tool 执行", "无需额外安装 · 可直接使用")
    .replace("关联 Tool 已准备", "运行环境已就绪")
    .replace("关联 Tool 待准备", "首次使用时按需准备")
    .replace(/^(\d+\s*\/\s*\d+)\s*个\s*Tool\s*已准备$/, "$1 项工具已就绪");
  if (isDesktopZh()) return zhText;
  const exact = {
    "当前暂不支持": "Unsupported",
    "内置工具已停用": "Built-in tool disabled",
    "已启用 · 按需调用": "Enabled · on demand",
    "服务已停用": "Service disabled",
    "无需额外安装 · 可直接使用": "Ready · no setup needed",
    "运行环境已就绪": "Environment ready",
    "首次使用时按需准备": "Prepared on demand",
    "按任务选择运行环境": "Select environment per task",
    "无需安装": "No setup required",
    "环境状态未读取": "Environment status unreadable",
    "环境已准备": "Environment ready",
    "需补充依赖": "Extra dependencies needed",
    "未安装": "Not installed",
    "环境需修复": "Needs repair",
    "正在检查": "Checking",
    "正在安装": "Installing",
    "正在取消": "Cancelling",
    "安装未完成": "Installation incomplete",
    "检查未通过": "Check failed",
    "操作已取消": "Cancelled",
    "操作已中断": "Interrupted",
    "配置文件已失效": "Configuration invalid",
    "环境无法读取": "Environment unreadable",
    "当前平台不支持": "Unsupported platform",
    "待检查": "Check pending",
    "已准备": "Ready",
    "本地已准备": "Ready locally",
    "待配置仿真环境": "Simulation setup needed",
    "凭据未读取": "Credentials unreadable",
    "待配置凭据": "Credentials needed",
    "关联 Skill 已禁止": "Related capability disabled",
    "Tool 已禁止": "Tool disabled",
    "Tool 已关闭": "Tool disabled",
    "本地已准备 · 云端凭据未读取": "Ready locally · cloud credentials unreadable",
    "本地已准备 · 云端凭据需单独配置": "Ready locally · separate cloud setup needed",
    "本地已准备 · 云端凭据已保存": "Ready locally · cloud credentials saved",
    "本地已准备 · 云端待配置凭据": "Ready locally · cloud credentials needed",
  };
  if (exact[zhText]) return exact[zhText];
  const envPrefix = zhText.match(/^运行环境 · (.+)$/);
  if (envPrefix) return `Environment · ${exact[envPrefix[1]] ?? envPrefix[1]}`;
  const toolRatio = zhText.match(/^(\d+\s*\/\s*\d+)\s*项工具已就绪$/);
  if (toolRatio) return `${toolRatio[1]} tools ready`;
  const credUnreadable = zhText.match(/^(.+)\s*凭据未读取$/);
  if (credUnreadable) return `${credUnreadable[1]} credentials unreadable`;
  const credMissing = zhText.match(/^待填写\s*(.+)\s*凭据$/);
  if (credMissing) return `${credMissing[1]} credentials needed`;
  return zhText;
}
function desktopStatusTone(item, state) {
  if (item.supported === false || item.enabled === false || state.key === "disabled") return "muted";
  const label = state.label ?? "";
  if (state.key === "credentials" || /待配置|待填写|未读取|失败|中断|失效|修复|需补充/.test(label)) return "attention";
  if (state.key === "prepared" || /已准备|无需安装|通过宿主/.test(label)) return "ready";
  return "neutral";
}
function catalogItem(item, state, scope, renderBody) {
  const key = entryKey(item, scope), selected = selectedEntry === key;
  const account = accountState(item, snapshot.services ?? []);
  const row = button("", () => {
    if (busy) return;
    selectedEntry = key; showDetail = true; render();
    if (matchMedia("(max-width: 720px)").matches) $("#detail-title")?.focus();
  }, "catalog-item");
  row.dataset.entryId = item.id; row.dataset.entryKey = key; row.dataset.focusKey = key;
  if (selected) row.setAttribute("aria-current", "true");
  row.setAttribute("aria-controls", "catalog-detail");
  const accountNode = element("span", desktopAccountLabel(account), `catalog-account${["missing", "unavailable"].includes(account.key) ? " attention" : ""}`);
  accountNode.dataset.account = account.key;
  const permissionNode = element("span", item.supported === false
    ? (desktop ? dText("暂不支持", "Unsupported") : "当前不支持")
    : item.enabled === false ? dText("已关闭", "Disabled") : dText("允许使用", "Enabled"), "catalog-permission");
  permissionNode.dataset.enabled = String(item.supported !== false && item.enabled !== false);
  row.append(element("strong", item.title ?? item.id, "catalog-title"),
    element("span", shortDescription(item.description ?? item.url ?? item.command), "catalog-summary"),
    accountNode, permissionNode);
  if (selected) {
    const back = button(desktop ? dText("← 返回列表", "← Back to list") : "返回列表", () => {
      showDetail = false; render();
      [...document.querySelectorAll(".catalog-item")].find(node => node.dataset.entryKey === key)?.focus({ preventScroll: true });
    }, "back-to-list quiet");
    const header = element("div", undefined, "detail-heading");
    const title = element("h2", item.title ?? item.id); title.id = "detail-title"; title.tabIndex = -1;
    const action = { action: scope === "skill" ? "skill.set" : scope === "connection" ? "connection.set" : "provider.set", id: item.id,
      ...(scope === "connection" ? { connectionInstance: item.instance } : {}) };
    header.append(title);
    if (item.supported !== false) header.append(switchFor(item.enabled !== false, dText(`允许使用 ${item.title ?? item.id}`, `Enable ${item.title ?? item.id}`), action,
      { text: item.enabled === false ? dText("已关闭", "Disabled") : dText("允许使用", "Enabled") }));
    const statusLine = element("p", desktop ? desktopStatusLabel(state.label) : state.label, desktop ? "hint oq-desk-status-pill" : "hint");
    if (desktop) statusLine.dataset.tone = desktopStatusTone(item, state);
    detailPane.append(back, header, element("p", item.description ?? item.url ?? item.command, "description"), statusLine);
    const body = element("div", undefined, "catalog-settings"); renderBody(body); detailPane.append(body);
  }
  return row;
}
function disclosure(key, title, className = "setup-details") {
  const details = element("details", undefined, className);
  details.open = expandedGroups.get(key) ?? false;
  details.ontoggle = () => { if (details.isConnected) expandedGroups.set(key, details.open); };
  details.append(element("summary", title));
  return details;
}
function credentialOptions(scope) {
  return { scope, request, notice, text: dText,
    refresh: async () => { try { await updateSnapshot({ action: "snapshot" }); } finally { render(); } },
    openLink: async url => { try { const safe = validateSafeUrl(url); if (preview || desktop) window.open(safe, "_blank", "noopener,noreferrer"); else await openHostLink(app, safe); } catch { notice(dText(`未能打开文档：${url}`, `Could not open documentation: ${url}`), true); } },
    fallback: (id, card) => openCredential(id, card, true) };
}
function showSkill(id) { setTab("skills"); $("#state").value = "all"; $("#search").value = id; selectedEntry = `skill:${id}`; showDetail = true;
  const selection = snapshot.recentSkills?.find(item => item.id === id)?.selection;
  if (selection?.sdkId) selectedEnvironments.set(id, selection.sdkId);
  render(); }
function toolRow(tool, compact = false) {
  const row = element("div", undefined, "tool-row"), info = element("div");
  const state = toolState(tool, snapshot);
  const action = tool.connectionId ? { action: "connection.tool.set", id: tool.connectionId, tool: tool.name } : { action: "tool.set", id: tool.id };
  info.append(element("strong", tool.title), element("p", desktop ? desktopStatusLabel(state.label) : state.label, `hint ${state.key === "prepared" ? "prepared" : ""}`));
  if (!compact) row.append(info);
  row.append(switchFor(tool.enabled, `${tool.title} ${desktop ? dText("工具", "tool") : "Tool"}`, action, { text: tool.enabled ? dText("允许按需使用", "On demand") : dText("已禁止", "Disabled") }));
  if (!tool.operationOverrides?.length) return row;
  const group = element("div"); group.append(row);
  const details = disclosure(`tool-overrides:${tool.id}`, desktop ? dText(`细分操作限制（${tool.operationOverrides.length}）`, `Operation overrides (${tool.operationOverrides.length})`) : `关联 Tool 使用限制（${tool.operationOverrides.length}）`);
  details.append(element("p", desktop ? dText("保留原有的单独选择。上级能力或服务禁用时仍会生效。", "Individual overrides are retained while parent capability/service disables still apply.") : "保留原有的单独选择。关联 Skill、Tool 和 MCP 的禁用仍然有效。", "hint"));
  for (const operation of tool.operationOverrides) {
    const control = element("div", undefined, "tool-row"), description = element("div");
    description.append(element("code", operation.id), element("p", shortDescription(operation.description), "hint"));
    if (operation.affectedProviders.length > 1) description.append(element("p", desktop ? dText(`同名操作共用此选择：${operation.affectedProviders.join("、")}`, `Shared across services: ${operation.affectedProviders.join(", ")}`) : `同名 Tool 共用此选择：${operation.affectedProviders.join("、")}`, "hint"));
    control.append(description, switchFor(operation.enabled, `${operation.id} ${desktop ? dText("关联操作", "operation") : "关联 Tool"}`,
      { action: "tool.operation.set", id: tool.id, tool: operation.id }, { text: operation.enabled ? dText("允许按需使用", "On demand") : dText("已禁止", "Disabled") }));
    details.append(control);
  }
  group.append(details);
  return group;
}
function providerControl(id) {
  const provider = snapshot.providers.find(item => item.id === id);
  if (!provider) return element("p", desktop ? dText("当前环境暂不支持此服务。", "This service is unavailable in the current environment.") : "此 MCP 当前插件不支持。", "hint");
  const native = id.startsWith("native:");
  const row = element("div", undefined, "provider-control");
  const label = desktop ? (native ? dText("内置工具", "Built-in tools") : dText(`${provider.title} 服务`, `${provider.title} service`)) : (native ? "内置 Tool" : `${provider.title} MCP`);
  row.append(element("span", label), switchFor(provider.enabled, label, { action: "provider.set", id },
    { text: provider.enabled ? dText("允许按需使用", "On demand") : dText("已禁止", "Disabled") }));
  return row;
}
function relatedCredentials(container, ids, scope, preferredFields = []) {
  const entries = credentialEntries(snapshot.services ?? []).filter(entry => entry.serverNames.some(id => ids.includes(id)));
  if (entries.length) renderCredentialCards(container, entries, { ...credentialOptions(scope), expandMatches: true, preferredFields });
}
function skillSetup(skill) {
  const relations = skill.relations ?? { toolIds: [], providerIds: [], environmentIds: [], credentialServiceIds: [] };
  const details = element("div", undefined, "preparation-focus");
  details.append(element("p", dText("Agent 会在执行需要时准备。这里可提前配置或处理安装问题。", "Prepared on demand when needed. Configure ahead of time or resolve installation issues here."), "hint"));
  let environmentId = relations.environmentIds[0];
  if (relations.environmentIds.length > 1) {
    const label = element("label", dText("选择本次需要的运行环境", "Select runtime environment"), "environment-choice");
    const select = element("select"); select.setAttribute("aria-label", dText(`${skill.title} 运行环境`, `${skill.title} runtime environment`));
    select.dataset.focusKey = `environment-choice:${skill.id}`;
    const empty = element("option", dText("选择环境…", "Choose environment…")); empty.value = ""; select.append(empty);
    for (const id of relations.environmentIds) {
      const environment = snapshot.environments?.find(item => item.id === id);
      const option = element("option", `${environment?.title ?? id}${environment?.ready ? dText(" · 已准备", " · Ready") : ""}`); option.value = id; select.append(option);
    }
    environmentId = selectedEnvironments.get(skill.id);
    select.value = environmentId ?? "";
    select.onchange = () => { selectedEnvironments.set(skill.id, select.value); render(); };
    label.append(select); details.append(label);
  }
  const environment = skillEnvironment(skill, snapshot, environmentId);
  const needed = preparationFocus?.skillId === skill.id && preparationFocus.serviceId
    ? preparationFocus.serviceId : snapshot.recentSkills?.find(item => item.id === skill.id)?.serviceId;
  const preferredFields = preparationFocus?.skillId === skill.id && preparationFocus.fields?.length
    ? preparationFocus.fields : [snapshot.recentSkills?.find(item => item.id === skill.id)?.selection?.credentialField].filter(Boolean);
  relatedCredentials(details, [...new Set([needed, ...relations.credentialServiceIds].filter(Boolean))], `skill-${skill.id}`, preferredFields);
  if (environment) details.append(environmentPanel(environment, { element, button, run, drafts: environmentDrafts, expanded: expandedGroups, text: dText, translateState: desktopStatusLabel }));
  else if (environmentId) details.append(element("p", dText("环境状态未读取，请刷新后重试。", "Environment status unreadable. Refresh to retry."), "hint"));
  const controls = disclosure(`advanced-skill:${skill.id}`, desktop ? dText("工具与服务权限", "Tools & service permissions") : "Tool 与 MCP 使用限制");
  for (const id of relations.providerIds) controls.append(providerControl(id));
  const tools = relations.toolIds.map(id => snapshot.tools.find(tool => tool.id === id)).filter(Boolean);
  if (tools.length) {
    const pending = environmentId && !environment?.ready;
    const list = pending ? disclosure(`skill-tools:${skill.id}`, desktop ? dText(`关联工具（${tools.length}）`, `Related tools (${tools.length})`) : `关联 Tool（${tools.length}）`) : element("div");
    if (!pending) list.append(element("h4", desktop ? dText("关联工具", "Related tools") : "关联 Tool"));
    for (const tool of tools) list.append(toolRow(tool));
    controls.append(list);
  } else if (relations.usesHostTools) details.append(element("p", desktop ? dText("在本地工作区直接运行，调用权限遵循 Desktop 权限设置。", "Runs directly in the local workspace under Desktop permission settings.") : `通过 ${hostName} Tool 运行；调用权限由宿主管理。`, "hint"));
  if (relations.providerIds.length || tools.length) details.append(controls);
  return details;
}
function renderSkills(container) {
  categoryGroups(container, skillEntries(), skill => catalogItem(skill, {
    key: skill.enabled === false ? "disabled" : "allowed",
    label: skill.supported === false ? (desktop ? dText("当前暂不支持", "Unsupported") : "当前插件不支持") : skillPreparation(skill, snapshot),
  }, "skill", body => {
    if (skill.supported !== false) body.append(skillSetup(skill));
    else body.append(element("p", skill.availabilityNote, "hint"));
    const info = disclosure(`skill-info:${skill.id}`, dText("方法与适用范围", "Method & scope"), "technical-details");
    info.append(element("code", skill.id), element("p", skill.description, "hint"));
    body.append(info);
  }));
  if (unlinkedServices().some(matches)) {
    container.append(element("h2", desktop ? dText("内置工具", "Built-in tools") : "内置 Tools", "section-title"));
    categoryGroups(container, unlinkedServices(), serviceCard);
  }
}
async function openCredential(id, container, service = false) {
  if (busy) return;
  busy = true;
  try {
    const { url } = await request({ action: service ? "service.credentials.open" : "credentials.open", id });
    const safeUrl = validateSafeUrl(url);
    container.querySelector(".credential-window")?.remove();
    const panel = element("div", undefined, "credential-window");
    const link = element("a", "打开本机凭据窗口", "credential-link"); link.href = safeUrl; link.target = "_blank"; link.rel = "noopener noreferrer";
    const label = element("label", "窗口未打开时，复制本机地址到浏览器：");
    const address = element("input"); address.type = "text"; address.readOnly = true; address.value = safeUrl;
    address.setAttribute("aria-label", "本机凭据窗口地址"); address.onclick = () => address.select(); label.append(address);
    panel.append(link, label, element("p", "地址 10 分钟内有效。保存后返回这里刷新状态。", "hint"), button("我已保存，刷新状态", () => run({ action: "snapshot" })));
    container.append(panel);
    const open = async () => {
      try {
        await openHostLink(app, safeUrl);
        notice("已请求打开本机凭据窗口。若没有弹出，请复制卡片中的地址到浏览器。");
      } catch { notice("未能打开本机凭据窗口，请复制卡片中的地址到浏览器继续。", true); }
    };
    link.onclick = async event => { if (!preview && !desktop) { event.preventDefault(); await open(); } };
    if (!preview && !desktop) await open();
    else {
      window.open(safeUrl, "_blank", "noopener,noreferrer");
      notice("请在本机凭据窗口保存；若没有弹出，请复制卡片中的地址到浏览器。");
    }
  } catch (error) { notice(error.message, true); }
  finally { busy = false; }
}
function setTab(value) {
  if (!snapshot || busy) return;
  if (!SETTINGS_TABS.some(([id]) => id === value)) return;
  tab = value;
  document.querySelectorAll("button[data-tab]").forEach(node => { node.classList.toggle("active", node.dataset.tab === tab); node.setAttribute("aria-selected", String(node.dataset.tab === tab)); node.tabIndex = node.dataset.tab === tab ? 0 : -1; });
  $("#state").value = "all"; $("#category").value = "all"; $("#search").value = "";
  defaultState = "all";
  selectedEntry = undefined; showDetail = false; catalogScroll = 0;
  $("#content").setAttribute("aria-labelledby", `tab-${tab}`);
  notice("");
  render();
}
function shortenHomePath(value) {
  if (typeof value !== "string" || !value) return "";
  return value
    .replace(/^\/(?:Users|home)\/[^/]+(?=\/|$)/, "~")
    .replace(/^[A-Za-z]:\\Users\\[^\\]+(?=\\|$)/, "~");
}
function desktopDiagnosticSummary() {
  const tc = doctorSnapshot?.toolchains;
  const pack = entry => (entry ? { available: Boolean(entry.available), version: entry.version ?? null } : null);
  const catalog = doctorSnapshot?.catalog ? {
    capabilitiesCount: doctorSnapshot.catalog.capabilitiesCount,
    bundledEnvsCount: doctorSnapshot.catalog.bundledEnvsCount,
    preparedEnvsCount: doctorSnapshot.catalog.preparedEnvsCount,
  } : {
    skillsCount: skillEntries().length,
    servicesCount: mcpEntries().length,
  };
  return {
    doctorStatus: doctorError ? "unavailable" : doctorSnapshot ? "ok" : "pending",
    checkedAt: doctorCheckedAt,
    platform: doctorSnapshot?.platform ?? null,
    toolchains: {
      node: pack(tc?.node),
      uv: pack(tc?.uv),
      julia: pack(tc?.julia),
      lean: pack(tc?.lean),
    },
    catalog,
    cacheRoot: shortenHomePath(doctorSnapshot?.config?.cacheRoot ?? "") || null,
  };
}
async function copyDoctorDiagnostics() {
  if (!desktop) return;
  const payload = JSON.stringify(desktopDiagnosticSummary(), null, 2);
  let copied = false;
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(payload);
      copied = true;
    }
  } catch {
    // Fall through to execCommand fallback for restricted iframe contexts.
  }
  if (!copied) {
    try {
      const area = document.createElement("textarea");
      area.value = payload;
      area.setAttribute("readonly", "");
      area.style.cssText = "position:fixed;inset:0;width:1px;height:1px;opacity:0;pointer-events:none;";
      document.body.append(area);
      area.focus({ preventScroll: true });
      area.select();
      copied = Boolean(document.execCommand?.("copy"));
      area.remove();
    } catch {
      copied = false;
    }
  }
  doctorCopyState = copied ? "copied" : "failed";
  pendingFocusKey = "doctor-copy";
  if (doctorCopiedTimer) clearTimeout(doctorCopiedTimer);
  doctorCopiedTimer = setTimeout(() => {
    doctorCopyState = "idle";
    doctorCopiedTimer = null;
    if (snapshot && tab === "runtime") render();
  }, 2200);
  if (snapshot && tab === "runtime") render();
}
function shortToolchainVersion(entry) {
  if (!entry) return doctorBusy ? dText("检测中…", "Checking…") : dText("未检测", "Not checked");
  if (!entry.available) return dText("按需安装", "On demand");
  const match = String(entry.version ?? "").match(/\bv?\d+\.\d+(?:\.\d+)?\b/);
  return match ? match[0] : (entry.version || dText("已安装", "Installed"));
}
async function refreshDoctor() {
  if (!desktop || doctorBusy) return;
  doctorBusy = true;
  doctorError = null;
  if (snapshot && tab === "runtime") render();
  try {
    const response = await fetch("/openquantum/api/oq-doctor", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "snapshot" }),
    });
    const value = await response.json();
    if (!response.ok) throw new Error(value.error || dText("环境检测暂时不可用", "Environment check is currently unavailable"));
    doctorSnapshot = value;
    doctorCheckedAt = new Date().toISOString();
  } catch {
    doctorSnapshot = null;
    doctorCheckedAt = null;
    doctorError = dText("暂无法读取本机工具链状态，可点击重新检测。", "Unable to read local toolchain status. Click Recheck to retry.");
  } finally {
    doctorBusy = false;
    if (snapshot && tab === "runtime") render();
  }
}
function renderDesktopRuntime(container) {
  const wrap = element("section", undefined, "oq-desk-overview");

  const head = element("div", undefined, "oq-desk-head");
  const titleGroup = element("div", undefined, "oq-desk-head-copy");
  titleGroup.append(
    element("h2", dText("OpenQuantum CLI 设置", "OpenQuantum CLI Settings")),
    element("p", dText("本地优先的开源量子科研环境，支持按需准备算法与仿真依赖。", "Local-first open quantum research environment with on-demand SDK preparation."), "oq-desk-sub"),
  );
  const actions = element("div", undefined, "oq-desk-head-actions");
  const copyLabel = doctorCopyState === "copied"
    ? dText("已复制", "Copied")
    : doctorCopyState === "failed"
      ? dText("复制受限", "Copy failed")
      : dText("复制诊断", "Copy Diagnostics");
  const copyBtn = button(copyLabel, () => { void copyDoctorDiagnostics(); }, "oq-desk-btn oq-desk-btn-ghost");
  copyBtn.dataset.focusKey = "doctor-copy";
  copyBtn.dataset.state = doctorCopyState;
  copyBtn.disabled = busy || (!doctorSnapshot && doctorBusy);
  const recheck = button(doctorBusy ? dText("检测中…", "Checking…") : dText("重新检测", "Recheck"), () => { void refreshDoctor(); }, "oq-desk-btn oq-desk-recheck");
  recheck.dataset.focusKey = "doctor-recheck";
  recheck.disabled = doctorBusy || busy;
  actions.append(copyBtn, recheck);
  head.append(titleGroup, actions);
  wrap.append(head);

  const toolchainSection = element("section", undefined, "oq-desk-section");
  toolchainSection.append(element("h3", dText("本机工具链", "Local Toolchains"), "oq-desk-section-label"));
  const strip = element("div", undefined, "oq-toolchain-strip");
  const tc = doctorSnapshot?.toolchains;
  const tools = [
    ["Node", tc?.node],
    ["uv", tc?.uv],
    ["Julia", tc?.julia],
    ["Lean 4", tc?.lean],
  ];
  for (const [label, entry] of tools) {
    const cell = element("div", undefined, "oq-toolchain-cell");
    const state = !entry ? "checking" : entry.available ? "ready" : "optional";
    const rowTop = element("div", undefined, "oq-toolchain-top");
    const dot = element("span", "", "oq-toolchain-dot");
    dot.dataset.state = state;
    dot.setAttribute("aria-hidden", "true");
    rowTop.append(dot, element("span", label, "oq-toolchain-name"));
    const ver = element("span", shortToolchainVersion(entry), "oq-toolchain-ver");
    ver.dataset.state = state;
    if (entry?.version) ver.title = entry.version;
    cell.append(rowTop, ver);
    strip.append(cell);
  }
  toolchainSection.append(strip);
  if (doctorError) {
    toolchainSection.append(element("p", doctorError, "oq-desk-caption oq-desk-caption-error"));
  } else if (doctorSnapshot) {
    const displayParts = [];
    const fullParts = [];
    if (doctorSnapshot.catalog) {
      const envSummary = dText(
        `已准备 ${doctorSnapshot.catalog.preparedEnvsCount} / ${doctorSnapshot.catalog.bundledEnvsCount} 个开源 SDK 环境`,
        `Prepared ${doctorSnapshot.catalog.preparedEnvsCount} / ${doctorSnapshot.catalog.bundledEnvsCount} open-source SDK envs`,
      );
      displayParts.push(envSummary);
      fullParts.push(envSummary);
    }
    if (doctorSnapshot.config?.cacheRoot) {
      const rawCacheRoot = doctorSnapshot.config.cacheRoot;
      displayParts.push(dText(`缓存目录 ${shortenHomePath(rawCacheRoot)}`, `Cache ${shortenHomePath(rawCacheRoot)}`));
      fullParts.push(dText(`缓存目录 ${rawCacheRoot}`, `Cache ${rawCacheRoot}`));
    }
    if (displayParts.length) {
      const cap = element("p", displayParts.join(" · "), "oq-desk-caption");
      cap.title = fullParts.join(" · ");
      toolchainSection.append(cap);
    }
  }
  wrap.append(toolchainSection);

  const policySection = element("section", undefined, "oq-desk-section");
  policySection.append(element("h3", dText("默认运行边界", "Default Execution Boundaries"), "oq-desk-section-label"));
  const policyList = element("div", undefined, "oq-desk-group");
  const policies = [
    [
      dText("本地模拟与验证", "Local simulation & verification"),
      dText("在当前工作区内运行本地计算、验证与脚本检查", "Run local simulations, checks, and scripts inside the active workspace"),
      dText("允许", "Allowed"),
      "allow",
    ],
    [
      dText("按需安装开源环境", "On-demand open-source environments"),
      dText("首次使用缺失的 Python 或 Julia 依赖时先向你确认", "Confirm with you before installing missing Python or Julia dependencies"),
      dText("执行前询问", "Ask first"),
      "ask",
    ],
    [
      dText("量子云真机作业", "Quantum cloud hardware jobs"),
      dText("提交、取消或删除外部云端量子任务前必须单独确认", "Require explicit confirmation before submitting, cancelling, or deleting cloud jobs"),
      dText("默认拦截", "Blocked by default"),
      "block",
    ],
  ];
  for (const [title, desc, badgeText, tone] of policies) {
    const row = element("div", undefined, "oq-desk-row");
    const copy = element("div", undefined, "oq-desk-row-copy");
    copy.append(element("strong", title), element("span", desc));
    const pill = element("span", badgeText, "oq-policy-pill");
    pill.dataset.tone = tone;
    row.append(copy, pill);
    policyList.append(row);
  }
  policySection.append(policyList);
  policySection.append(element(
    "p",
    dText("以上为 OpenQuantum 默认能力边界说明，实际审批策略以当前宿主会话设置为准。", "Default OpenQuantum capability rules; active session approvals follow your current Host settings."),
    "oq-desk-caption",
  ));
  wrap.append(policySection);

  const navSection = element("section", undefined, "oq-desk-section");
  navSection.append(element("h3", dText("能力与服务", "Capabilities & Services"), "oq-desk-section-label"));
  const navGroup = element("div", undefined, "oq-desk-group");
  const cloudCredentialGroups = credentialEntries(snapshot.services ?? []).filter(entry => entry.supported).length;
  const links = [
    [
      "skills",
      dText("浏览能力与开源 SDK", "Browse Capabilities & SDKs"),
      dText(`${skillEntries().length} 项科研方法、算法与本地依赖`, `${skillEntries().length} research methods, algorithms, and local SDKs`),
      () => setTab("skills"),
    ],
    [
      "mcp",
      dText("管理服务与密钥", "Manage Services & Credentials"),
      dText(
        `${mcpEntries().length} 项本地与云端服务连接 · ${cloudCredentialGroups} 组云端凭据`,
        `${mcpEntries().length} local & cloud service connectors · ${cloudCredentialGroups} cloud credential groups`,
      ),
      () => setTab("mcp"),
    ],
  ];
  for (const [id, title, desc, onClick] of links) {
    const row = button("", onClick, "oq-desk-row oq-desk-row-action");
    row.dataset.focusKey = `desk-nav:${id}`;
    const copy = element("div", undefined, "oq-desk-row-copy");
    copy.append(element("strong", title), element("span", desc));
    const chevron = element("span", "›", "oq-desk-chevron");
    chevron.setAttribute("aria-hidden", "true");
    row.append(copy, chevron);
    navGroup.append(row);
  }
  navSection.append(navGroup);
  wrap.append(navSection);

  container.append(wrap);
}
function renderRuntime(container) {
  if (desktop) { renderDesktopRuntime(container); return; }
  const introduction = element("section", undefined, "overview-introduction");
  introduction.append(element("p", "OpenQuantum 是开源开放的量子科研 AI 平台，连接开源社区的优秀软件、算法与公开研究成果，让 AI 围绕你的研究问题开展分析、选择方法、执行计算并核对结果，把专业积累转化为实际的科研能力。", "overview-description"));
  const links = element("div", undefined, "home-paths");
  const skills = button("浏览 Skills", () => setTab("skills"));
  skills.append(element("span", `${skillEntries().length} 个研究方法与工作流程`, "hint"));
  const mcp = button("管理 MCP", () => setTab("mcp"));
  mcp.append(element("span", `${mcpEntries().length} 个服务，账户与环境集中配置`, "hint"));
  links.append(skills, mcp); introduction.append(links); container.append(introduction);
}
function connectionForm(connection) {
  const id = connection?.id ?? "new";
  const key = connection ? `edit:${id}:${connection.instance}` : "add";
  const draft = connectionDrafts.get(key) ?? (connection ? { id, transport: connection.transport, target: connection.url ?? connection.command,
    authentication: connection.authentication, tokenEnv: connection.tokenEnv ?? "", args: (connection.args ?? []).join("\n") } : {});
  const form = element("form", undefined, "card");
  form.setAttribute("aria-label", connection ? `${id} 编辑连接` : "添加 MCP 连接");
  const fields = element("div", undefined, "form-grid"), inputs = {};
  const field = (name, title, kind, options) => {
    const label = element("label", title), input = element(kind || "input"); input.name = name;
    input.dataset.focusKey = `connection:${key}:${name}`;
    if (options) for (const [value, title] of options) { const option = element("option", title); option.value = value; input.append(option); }
    if (name === "args") label.className = "wide";
    if (draft[name] !== undefined) input.value = draft[name];
    input.addEventListener("input", () => { draft[name] = input.value; connectionDrafts.set(key, draft); });
    label.append(input); fields.append(label); inputs[name] = input; return input;
  };
  field("id", "连接名称（英文字母、数字或下划线）").readOnly = Boolean(connection);
  field("transport", "连接方式", "select", [["http", "HTTP"], ["stdio", "本机 stdio"]]);
  field("target", "服务地址 / 本机启动命令");
  field("authentication", "认证方式", "select", [["none", "无需 Token"], ["token", "Token"]]);
  field("tokenEnv", "stdio 接收 Token 的环境变量名");
  field("args", "stdio 启动参数（每行一个，不填写密钥）", "textarea");
  const updateFields = () => {
    const stdio = inputs.transport.value === "stdio";
    inputs.args.parentElement.hidden = !stdio;
    inputs.tokenEnv.parentElement.hidden = !stdio || inputs.authentication.value !== "token";
  };
  inputs.transport.onchange = updateFields;
  inputs.authentication.onchange = updateFields;
  updateFields();
  const reset = Boolean(connection?.credential?.configured);
  const submit = element("button", connection ? reset ? "保存修改并清除 Token" : "保存修改" : "添加连接", "primary"); submit.type = "submit";
  form.append(fields, element("p", connection
    ? `修改后会关闭 MCP 并清空 Tool 列表，请重新测试连接。${reset ? "原 Token 将移除，请为修改后的连接重新配置。" : ""}`
    : "添加后默认关闭。Token 在添加后通过系统凭据库保存。", "hint"), submit);
  if (connection) form.append(button("取消编辑", () => { connectionDrafts.delete(key); expandedGroups.set(`connection-edit:${id}`, false); render(); }));
  form.onsubmit = event => {
    event.preventDefault();
    const value = Object.fromEntries(Object.entries(inputs).map(([key, input]) => [key, input.value]));
    const next = { id: value.id.trim(), transport: value.transport, authentication: value.authentication,
      ...(value.transport === "http" ? { url: value.target.trim() } : {
        command: connection?.transport === "stdio" && value.target === connection.command ? connection.command : value.target.trim(),
        args: connection?.transport === "stdio" && value.args === (connection.args ?? []).join("\n") ? connection.args : value.args ? value.args.split("\n") : [],
        ...(value.authentication === "token" ? { tokenEnv: value.tokenEnv.trim() } : {}) }) };
    if (connection && sameConnectionDestination(connection, next)) { notice("连接内容没有变化，无需保存。"); return; }
    run({ action: connection ? "connection.update" : "connection.add", ...(connection ? { id, connectionInstance: connection.instance, resetCredential: reset } : {}), connection: next });
  };
  return form;
}
function serviceCard(server) {
  const state = providerState(server, snapshot);
  return catalogItem(server, state, "provider", body => {
    if (server.supported !== false) {
      relatedCredentials(body, [server.service ?? server.id], `mcp-${server.id}`);
      if (accountState(server, snapshot.services ?? []).key === "none") body.append(element("p", dText("此服务无需填写账户。", "This service does not require account credentials."), "hint"));
      const environment = environmentFor(server);
      if (environment) body.append(environmentPanel(environment, { element, button, run, drafts: environmentDrafts, expanded: expandedGroups, text: dText, translateState: desktopStatusLabel }));
      const tools = snapshot.tools.filter(tool => tool.provider === server.id);
      if (tools.length) {
        const controls = disclosure(`provider-tools:${server.id}`, desktop ? dText(`可用操作与权限（${tools.length}）`, `Available operations & permissions (${tools.length})`) : `Tools（${tools.length}）`);
        for (const tool of tools) controls.append(toolRow(tool));
        body.append(controls);
      }
      for (const skill of skillEntries().filter(item => item.relations?.providerIds.includes(server.id))) body.append(button(desktop ? dText(`查看关联能力 · ${skill.title}`, `View related capability · ${skill.title}`) : `关联 Skill · ${skill.title}`, () => showSkill(skill.id)));
    } else body.append(element("p", server.availabilityNote, "hint"));
    const info = disclosure(`provider-info:${server.id}`, dText("详情", "Details"), "technical-details");
    info.append(element("code", server.id), element("p", server.transport ? `${server.transport} · ${server.target ?? server.id}` : desktop ? dText("由 OpenQuantum 本地托管", "Managed locally by OpenQuantum") : "连接由当前宿主管理", "hint"));
    if (server.sourceUrl) {
      try {
        const safeSource = validateSafeUrl(server.sourceUrl);
        const link = element("a", dText("源码", "Source")); link.href = safeSource; link.target = "_blank"; link.rel = "noopener noreferrer";
        link.onclick = event => { if (!preview && !desktop) { event.preventDefault(); void openHostLink(app, safeSource).catch(() => notice(dText(`未能打开源码：${safeSource}`, `Could not open source: ${safeSource}`), true)); } };
        info.append(link);
      } catch { /* Ignore unsafe external source URLs. */ }
    }
    body.append(info);
  });
}
function renderMcp(container) {
  categoryGroups(container, mcpEntries(), serviceCard);
  if (desktop) return;
  for (const [key, draft] of connectionDrafts) {
    if (!key.startsWith("edit:") || snapshot.connections.some(item => key === `edit:${item.id}:${item.instance}`)) continue;
    const retained = element("details", undefined, "card");
    retained.append(element("summary", `${draft.id} · 原连接的编辑草稿`),
      element("p", "连接已被替换或移除。这份草稿仅供核对，不会应用到新连接。", "hint"));
    for (const name of ["target", "args", "authentication", "tokenEnv"]) {
      const value = element("textarea"); value.value = draft[name] ?? ""; value.readOnly = true;
      value.setAttribute("aria-label", `${draft.id} 原草稿 ${name}`); retained.append(value);
    }
    retained.append(button("丢弃此草稿", () => { connectionDrafts.delete(key); render(); })); container.append(retained);
  }
  if (snapshot.connections.some(connection => matches(connection))) container.append(element("h2", "我的 MCP 连接", "section-title"));
  if (!snapshot.connections.length && !$("#search").value.trim() && $("#category").value === "all" && $("#state").value === "all") container.append(element("p", "还没有自定义连接。内置能力由 Agent 按任务准备。", "hint"));
  categoryGroups(container, snapshot.connections, connection => {
    return catalogItem(connection, connectionState(connection), "connection", card => {
      card.append(element("p", connection.status.message, "hint"));
      if (connection.authentication === "token") card.append(element("span", connection.credential.unavailable ? "凭据库不可用" : connection.credential.configured ? "Token 已配置" : "需要 Token", "badge"));
      const actions = element("div", undefined, "actions");
      actions.append(button("测试连接", () => run({ action: "connection.test", id: connection.id, connectionInstance: connection.instance })));
      if (connection.authentication === "token") actions.append(button("配置 Token", () => openCredential(connection.id, actions)));
      const removal = element("div", undefined, "actions"); removal.hidden = true;
      removal.append(element("span", `确认移除 ${connection.id}？请先关闭连接并移除 Token。`),
        button("确认移除", () => run({ action: "connection.remove", id: connection.id, connectionInstance: connection.instance }), "danger"),
        button("取消", () => { removal.hidden = true; }));
      actions.append(button("移除连接", () => { removal.hidden = false; }, "danger")); card.append(actions, removal);
      const toolList = element("details"); toolList.append(element("summary", `Tool（${connection.tools.length}）`));
      toolList.open = Boolean($("#search").value.trim());
      for (const tool of connection.tools) {
        const row = element("div", undefined, "tool-row"); const info = element("div"); info.append(element("strong", tool.title || tool.name), element("p", tool.description, "hint"));
        row.append(info, switchFor(tool.enabled, `${connection.id} ${tool.name} 启用`, { action: "connection.tool.set", id: connection.id, connectionInstance: connection.instance, tool: tool.name })); toolList.append(row);
      }
      if (connection.tools.length) card.append(toolList);
      const edit = disclosure(`connection-edit:${connection.id}`, "编辑连接"); edit.append(connectionForm(connection));
      card.append(edit);
    });
  });
}
function render() {
  $("#refresh").hidden = false;
  if (!snapshot) {
    const empty = element("div", undefined, "empty");
    empty.append(
      element("h2", dText("暂时无法读取设置", "Unable to load settings")),
      element("p", desktop ? dText("请点击重新读取重试，已有配置不会受影响。", "Click Reload to retry; your saved settings are unaffected.") : "请检查插件连接后刷新。已有配置不会因此改变。", "hint"),
      button(dText("重新读取", "Reload"), () => run({ action: "snapshot" }), "primary"),
    );
    $("#content").replaceChildren(empty); return;
  }
  const oldCatalog = $(".catalog-pane"), oldDetail = $(".detail-pane");
  if (oldCatalog && oldCatalog.dataset.tab === tab && oldCatalog.getClientRects().length) catalogScroll = oldCatalog.scrollTop;
  const detailScroll = oldDetail && oldDetail.dataset.entryKey === selectedEntry ? oldDetail.scrollTop : 0;
  const active = document.activeElement;
  const focusedFilter = filterToolbar.contains(active) ? active : null;
  const focusedDraft = pendingFocusKey ?? active?.dataset?.focusKey;
  pendingFocusKey = null;
  const focusTarget = focusedFilter || (focusedDraft ? active : null);
  const selection = focusTarget && typeof focusTarget.selectionStart === "number"
    ? [focusTarget.selectionStart, focusTarget.selectionEnd, focusTarget.selectionDirection] : null;
  // Preserve the filter controls and their event handlers across views.
  $("#notice").before(filterToolbar);
  const intro = {
    runtime: ["共建可信的量子科研智能。", ""],
    skills: ["Skills", "研究方法与工作流程。选择条目查看用法、账户与运行环境。"],
    mcp: ["MCP", "选择服务配置账户与环境。允许使用、凭据保存和连接状态分别管理。"],
  }[tab];
  $("#page-title").textContent = intro[0]; $("#page-description").textContent = intro[1];
  $("#page-description").hidden = !intro[1];
  $("#settings-scope").hidden = desktop || tab === "runtime" || !snapshot.scope;
  $("#settings-scope").textContent = snapshot.scope ? `生效范围：${snapshot.scope}。已保存的设置在关闭面板后仍会保留。` : "";
  filterToolbar.hidden = tab === "runtime";
  $("#search").placeholder = desktop
    ? (tab === "mcp" ? dText("搜索云服务或凭据…", "Search services or credentials…") : dText("搜索科研方法或 SDK…", "Search methods or SDKs…"))
    : "搜索名称或用途";
  $("#search").setAttribute("aria-label", tab === "mcp"
    ? (desktop ? dText("搜索服务与凭据", "Search services and credentials") : "搜索 MCP")
    : (desktop ? dText("搜索能力与 SDK", "Search capabilities and SDKs") : "搜索 Skills"));
  const items = tab === "skills" ? skillEntries() : tab === "runtime" ? [] : [...(desktop ? [] : snapshot.connections), ...mcpEntries()];
  const extraTools = tab === "skills" ? unlinkedServices() : [];
  const states = [
    ["all", dText("全部", "All")],
    ["enabled", dText("允许使用", "Enabled")],
    ["disabled", dText("已关闭", "Disabled")],
    ["unsupported", desktop ? dText("当前暂不支持", "Unsupported") : "当前插件不支持"],
  ];
  if (tab === "skills") states.push(["recent", dText("最近选择", "Recent")], ["attention", dText("需要处理", "Needs attention")]);
  states.push(["accounts", dText("有账户配置", "Account required")], ["configured", dText("凭据已保存", "Credentials saved")]);
  if (tab === "mcp") states.push(["prepared", dText("已准备", "Prepared")], ["needs_setup", dText("待准备", "Needs setup")]);
  const selectedState = defaultState ?? $("#state").value;
  defaultState = null;
  $("#state").replaceChildren(...states.map(([value, label]) => { const option = element("option", label); option.value = value; return option; }));
  $("#state").value = states.some(([value]) => value === selectedState) ? selectedState : "all";
  const selected = $("#category").value || "all";
  const all = element("option", dText("全部用途", "All categories")); all.value = "all";
  $("#category").replaceChildren(all);
  for (const category of categories()) {
    const total = [...items, ...extraTools].filter(item => categoryOf(item) === category.id).length;
    if (!total && selected !== category.id) continue;
    const option = element("option", `${categoryTitle(category)} (${total})`); option.value = category.id; $("#category").append(option);
  }
  $("#category").value = selected;
  const applied = [$("#category"), $("#state")].filter(select => select.value !== "all");
  $("#clear-filters").hidden = !applied.length && !$("#search").value;
  $("#clear-filters").textContent = dText("清除筛选", "Clear filters");
  $("#count").textContent = desktop
    ? (isDesktopZh()
      ? `${items.filter(matches).length} / ${items.length} ${tab === "skills" ? "项能力" : "项服务"}${extraTools.length ? ` · ${extraTools.filter(matches).length} 项内置工具` : ""}`
      : `${items.filter(matches).length} / ${items.length} ${tab === "skills" ? "capabilities" : "services"}${extraTools.length ? ` · ${extraTools.filter(matches).length} built-in` : ""}`)
    : `显示 ${items.filter(matches).length} / ${items.length} ${tab === "skills" ? "个 Skills" : "项"}${extraTools.length ? `，另有 ${extraTools.filter(matches).length} 个内置 Tool` : ""}`;
  const content = $("#content"); content.replaceChildren();
  $("#app").dataset.tab = tab;
  if (tab === "runtime") renderRuntime(content);
  else {
    const entries = [...items, ...extraTools].filter(matches);
    const orderedEntries = categories().flatMap(category => entries.filter(item => categoryOf(item) === category.id));
    const scopeFor = item => snapshot.connections.includes(item) ? "connection" : tab === "skills" && !item.id.startsWith("native:") ? "skill" : "provider";
    if (selectedEntry !== "connection:new" && !orderedEntries.some(item => entryKey(item, scopeFor(item)) === selectedEntry)) {
      selectedEntry = orderedEntries.length ? entryKey(orderedEntries[0], scopeFor(orderedEntries[0])) : undefined;
      showDetail = false;
    }
    const layout = element("div", undefined, "catalog-layout"); layout.dataset.detail = String(showDetail);
    const pane = element("aside", undefined, "catalog-pane"); pane.setAttribute("aria-label", dText("能力目录", "Capability catalog"));
    pane.dataset.tab = tab; pane.tabIndex = 0;
    pane.append(filterToolbar);
    if (tab === "mcp" && !desktop) pane.append(button("添加 MCP 连接", () => {
      selectedEntry = "connection:new"; showDetail = true; render();
      detailPane.querySelector("input")?.focus();
    }, "add-connection"));
    const list = element("div", undefined, "catalog-list"); list.dataset.tab = tab; pane.append(list);
    detailPane = element("section", undefined, "detail-pane"); detailPane.id = "catalog-detail";
    detailPane.dataset.entryKey = selectedEntry ?? ""; detailPane.setAttribute("aria-label", dText("配置详情", "Configuration details")); detailPane.tabIndex = 0;
    layout.append(pane, detailPane); content.append(layout);
    if (tab === "skills") renderSkills(list); else renderMcp(list);
    if (selectedEntry === "connection:new") {
      const back = button("返回列表", () => { selectedEntry = undefined; showDetail = false; render(); }, "quiet");
      const heading = element("h2", "添加 MCP 连接"); heading.id = "detail-title"; heading.tabIndex = -1;
      detailPane.append(back, heading, connectionForm());
    }
    if (!orderedEntries.length) {
      const empty = element("div", undefined, "empty");
      empty.append(element("p", dText("没有匹配的项目", "No matching items")), button(dText("清除筛选", "Clear filters"), () => {
        $("#search").value = ""; $("#category").value = "all"; $("#state").value = "all"; render();
      })); list.append(empty);
      if (!selectedEntry) detailPane.append(element("p", dText("调整搜索或筛选，选择需要配置的项目。", "Adjust search or filters and pick an item to configure."), "hint"));
    }
    pane.scrollTop = catalogScroll; detailPane.scrollTop = detailScroll;
  }
  const restored = focusedFilter?.isConnected ? focusedFilter : focusedDraft ? [...document.querySelectorAll("[data-focus-key]")].find(input => input.dataset.focusKey === focusedDraft) : null;
  if (restored) { restored.focus({ preventScroll: true }); if (selection && restored.setSelectionRange) restored.setSelectionRange(...selection); }
}
function applyDesktopTabLabels() {
  const labels = isDesktopZh()
    ? { runtime: "总览", skills: "能力与 SDK", mcp: "服务与凭据" }
    : { runtime: "Overview", skills: "Capabilities & SDKs", mcp: "Services & Credentials" };
  document.querySelectorAll("button[data-tab]").forEach(node => {
    node.textContent = (desktop && labels[node.dataset.tab]) || SETTINGS_TABS.find(([id]) => id === node.dataset.tab)?.[1];
  });
  if (desktop) {
    const catLabel = document.querySelector('[data-label="category"]');
    const stateLabel = document.querySelector('[data-label="state"]');
    if (catLabel) catLabel.textContent = dText("用途", "Category");
    if (stateLabel) stateLabel.textContent = dText("状态", "Status");
    $("#category")?.setAttribute("aria-label", dText("按用途筛选", "Filter by category"));
    $("#state")?.setAttribute("aria-label", dText("按状态筛选", "Filter by status"));
    const tagline = $("#footer-tagline");
    if (tagline) tagline.textContent = dText("共建可信的量子科研智能。", "Building trustworthy quantum research intelligence.");
    const refreshBtn = $("#refresh");
    if (refreshBtn) refreshBtn.textContent = dText("刷新状态", "Refresh status");
  }
}
applyDesktopTabLabels();
document.querySelectorAll("button[data-tab]").forEach(node => {
  node.tabIndex = node.dataset.tab === tab ? 0 : -1;
  node.onclick = () => setTab(node.dataset.tab);
  node.onkeydown = event => {
    const tabs = [...document.querySelectorAll("button[data-tab]")].filter(item => !item.hidden), index = tabs.indexOf(node);
    const next = event.key === "ArrowRight" ? (index + 1) % tabs.length : event.key === "ArrowLeft" ? (index + tabs.length - 1) % tabs.length : event.key === "Home" ? 0 : event.key === "End" ? tabs.length - 1 : null;
    if (next !== null) { event.preventDefault(); tabs[next].click(); tabs[next].focus(); }
  };
});
const filterChanged = () => { catalogScroll = 0; const pane = $(".catalog-pane"); if (pane) pane.scrollTop = 0; notice(""); render(); };
const searchChanged = event => {
  if (event.isComposing) return;
  if (["recent", "relevant"].includes($("#state").value)) $("#state").value = "all";
  filterChanged();
};
$("#search").oninput = searchChanged;
$("#search").addEventListener("compositionend", searchChanged);
$("#search").onkeydown = event => {
  if (event.key === "Escape" && !event.isComposing && $("#search").value) {
    event.preventDefault();
    $("#search").value = "";
    filterChanged();
    $("#search").blur();
  }
};
$("#category").onchange = filterChanged;
$("#state").onchange = filterChanged;
$("#refresh").onclick = () => run({ action: "snapshot" });
$("#clear-filters").onclick = () => { $("#search").value = ""; $("#category").value = "all"; $("#state").value = "all"; filterChanged(); };
const githubLink = $("#github-link");
githubLink.onclick = async event => {
  if (preview || desktop) return;
  event.preventDefault();
  try {
    await openHostLink(app, githubLink.href);
  } catch {
    notice(`未能打开 GitHub，请在浏览器访问：${githubLink.href}`, true);
  }
};
try {
  if (desktop && window.parent && window.parent !== window) {
    const setDesktopLocale = (raw) => {
      const next = String(raw || "").trim();
      if (!next || next === desktopLocale) return;
      desktopLocale = next;
      document.documentElement.lang = isDesktopZh() ? "zh-CN" : "en";
      applyDesktopTabLabels();
      const loadingBanner = document.querySelector("#content .loading");
      if (!snapshot && loadingBanner) loadingBanner.textContent = dText("正在读取设置…", "Loading settings…");
      if (snapshot) render();
    };
    try {
      const parentDoc = window.parent.document;
      const parentBody = parentDoc?.body;
      const parentHtml = parentDoc?.documentElement;
      if (parentBody) {
        const syncDesktopTheme = () => {
          applyDocumentTheme(parentBody.hasAttribute("data-ds-dark-theme") ? "dark" : "light");
        };
        syncDesktopTheme();
        const themeObserver = new MutationObserver(syncDesktopTheme);
        themeObserver.observe(parentBody, { attributes: true, attributeFilter: ["data-ds-dark-theme"] });
        window.addEventListener("pagehide", () => themeObserver.disconnect(), { once: true });
      }
      if (parentHtml) {
        const syncParentLocale = () => {
          setDesktopLocale(parentHtml.dataset?.oqLocale || parentHtml.lang || navigator.language || "zh");
        };
        syncParentLocale();
        const localeObserver = new MutationObserver(syncParentLocale);
        localeObserver.observe(parentHtml, { attributes: true, attributeFilter: ["data-oq-locale", "lang"] });
        window.addEventListener("pagehide", () => localeObserver.disconnect(), { once: true });
      }
    } catch {
      setDesktopLocale(navigator.language || "zh");
    }
    const onParentMessage = event => {
      if (event.origin !== window.location.origin) return;
      if (event.data?.type === "openquantum:settings-locale" && typeof event.data.locale === "string") {
        setDesktopLocale(event.data.locale);
      }
    };
    window.addEventListener("message", onParentMessage);
    const forwardEscape = event => {
      if (event.key !== "Escape" || event.defaultPrevented || event.isComposing || event.metaKey || event.ctrlKey || event.altKey) return;
      const active = document.activeElement;
      if (active && active.matches?.("input, textarea, select, [contenteditable='true']")) {
        active.blur?.();
        return;
      }
      if (!window.location.origin || window.location.origin === "null") return;
      try {
        window.parent.postMessage({ type: "openquantum:settings-escape" }, window.location.origin);
      } catch {
        // Ignore cross-origin or detached host frames.
      }
    };
    document.addEventListener("keydown", forwardEscape);
    window.addEventListener("pagehide", () => {
      window.removeEventListener("message", onParentMessage);
      document.removeEventListener("keydown", forwardEscape);
      if (doctorCopiedTimer) { clearTimeout(doctorCopiedTimer); doctorCopiedTimer = null; }
    }, { once: true });
  }
  if (!preview && !desktop) {
    app = new App({ name: "OpenQuantum Settings", version: "__RELEASE_VERSION__" });
    const theme = context => { if (context?.theme) applyDocumentTheme(context.theme); if (context?.styles?.variables) applyHostStyleVariables(context.styles.variables); };
    app.onhostcontextchanged = theme;
    app.ontoolresult = result => {
      if (result._meta?.openquantumFocus) preparationFocus = result._meta.openquantumFocus;
      // Host notifications can arrive late; use a queued fresh read instead of
      // replacing the UI with an older embedded snapshot.
      if (result._meta?.openquantumSettings) void updateSnapshot({ action: "snapshot" }).then(() => {
        if (preparationFocus?.skillId) showSkill(preparationFocus.skillId); else render();
      }).catch(error => notice(error.message, true));
    };
    await app.connect(); theme(app.getHostContext());
  }
  if (desktop) void refreshDoctor();
  await run({ action: "snapshot" });
  if (preparationFocus?.skillId) showSkill(preparationFocus.skillId);
} catch (error) { notice(error.message, true); }
