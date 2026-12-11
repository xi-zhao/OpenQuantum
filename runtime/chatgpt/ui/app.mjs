import { App, applyHostStyleVariables, applyDocumentTheme } from "@modelcontextprotocol/ext-apps";
import { openHostLink } from "./open-link.mjs";
import { renderCredentialCards } from "./credential-cards.mjs";
import { environmentLabel, environmentPanel } from "./environment-cards.mjs";
import { SETTINGS_TABS, skillPresentation, shortDescription, toolState, skillPreparationState, skillEnvironment, skillIssue, environmentState, providerState, connectionState } from "./settings-model.mjs";
import { accountState, accountsForOwner, credentialEntries, skillOnlyAccountOwners } from "./credential-groups.mjs";
import { SettingsSession, sameConnectionDestination } from "./settings-recovery.mjs";
import { PreparationPoller } from "./preparation-poller.mjs";
import { starterPromptFor } from "./prompt-starter.mjs";
import "./style.css";

const desktop = document.querySelector('meta[name="openquantum-host"]')?.content === "Desktop";
const hostName = desktop ? "Desktop" : "Codex";
const $ = selector => document.querySelector(selector);
const filterToolbar = $("#toolbar");
let snapshot, tab = "runtime", busy = false, app;
let accounts = [];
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
  const result = await app.callServerTool({ name: "openquantum_settings", arguments: input });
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
  input.onchange = () => run({ ...action, enabled: input.checked }); node.append(input, element("span", text ?? (checked ? "已启用" : "未启用"))); return node;
}
function button(text, action, className) { const node = element("button", text, className); node.type = "button"; node.onclick = action; return node; }
function categories() { return snapshot.categories ?? [{ id: "other", title: "其他与自定义" }]; }
function categoryOf(item) { return categories().some(category => category.id === item.category) ? item.category : "other"; }
function categoryTitle(item) {
  const match = categories().find(value => value.id === categoryOf(item));
  return match ? t(match.title) : "其他与自定义";
}
function ownerAccounts(item) {
  if (!item.relations) return accountsForOwner(item, accounts);
  const selectedService = preparationFocus?.skillId === item.id && preparationFocus.serviceId
    ? preparationFocus.serviceId : snapshot.recentSkills?.find(recent => recent.id === item.id)?.serviceId;
  return accountsForOwner(item, accounts, selectedService);
}
function normalizeSearch(value) {
  return value.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();
}
function searchText(item, groups) {
  return normalizeSearch([item.title, t(item.title ?? ""), item.id, item.summary, item.description, t(item.description ?? ""), item.note, item.provider, item.url, item.command,
    ...(item.serverNames ?? []), ...groups.map(group => group.title),
    ...(item.fields ?? []).flatMap(field => [field.name, field.title, field.displayName, field.description]),
    ...(item.tools ?? []).flatMap(tool => typeof tool === "string" ? [tool] : [tool.name, tool.title, tool.description]),
    categories().find(value => value.id === categoryOf(item))?.title].filter(Boolean).join(" "));
}
function matches(item) {
  const query = normalizeSearch($("#search").value);
  const state = $("#state").value;
  const supported = item.supported !== false && item.configuration !== "unsupported";
  const prepared = () => (snapshot.connections.includes(item) ? connectionState(item) : providerState(item, snapshot)).key === "prepared";
  const recent = (snapshot.recentSkills ?? []).some(value => value.id === item.id);
  const account = accountState(item, snapshot.services ?? []);
  const groups = ownerAccounts(item);
  const searchable = state === "configured" ? groups.filter(group => group.configuration === "configured") : groups;
  // Searching a full account title from either management entry takes the user to its forms.
  if (!item.authentication && (["accounts", "configured"].includes(state) || (tab === "mcp" && state === "all"))) {
    const named = accounts.find(group => normalizeSearch(group.title) === query);
    if (named && !searchable.includes(named)) return false;
  }
  const stateMatches = state === "all" || (state === "recent" ? recent : state === "attention" ? Boolean(skillIssue(item, snapshot))
    : state === "accounts" ? groups.length > 0 || account.key !== "none"
    : state === "configured" ? (item.authentication ? account.key === "configured" : searchable.length > 0)
    : state === "unsupported" ? !supported : ["prepared", "needs_setup"].includes(state)
      ? supported && prepared() === (state === "prepared") : supported && item.enabled === (state === "enabled"));
  const text = searchText(item, searchable);
  return query.split(" ").every(word => text.includes(word)) && stateMatches
    && ($("#category").value === "all" || categoryOf(item) === $("#category").value);
}
function orderedByCategory(items) {
  const ordered = [];
  for (const category of categories()) {
    for (const item of items) {
      if (categoryOf(item) === category.id) ordered.push(item);
    }
  }
  return ordered;
}
function categoryGroups(container, items, renderItem) {
  const filtered = items.filter(item => matches(item));
  for (const category of categories()) {
    const entries = filtered.filter(item => categoryOf(item) === category.id);
    if (!entries.length) continue;
    const group = element("section", undefined, "catalog-group");
    const heading = element("h2", t(category.title));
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
function toneFor(item, state) {
  if (item.supported === false || item.enabled === false) return "off";
  if (state.key === "prepared") return "ready";
  if (state.key === "preparing") return "working";
  if (["partial", "pending", "attention"].includes(state.key)) return state.key;
  if (["credentials", "connection", "environment"].includes(state.key)) return "attention";
  return "off";
}
function starterPromptCard(skill) {
  const promptText = starterPromptFor(skill, categoryOf(skill), { desktop });
  if (!promptText) return null;
  const box = element("section", undefined, "starter-prompt");
  box.setAttribute("aria-label", "示例提问");
  const head = element("div", undefined, "starter-prompt-head");
  head.append(element("strong", "试试在对话里这样问 Agent"));
  const quote = element("blockquote", promptText);
  const copy = button("复制示例提问", async () => {
    let copied = false;
    try {
      await navigator.clipboard.writeText(promptText);
      copied = true;
    } catch {
      const liveQuote = quote.isConnected ? quote : $(".starter-prompt blockquote");
      if (liveQuote && liveQuote.textContent?.trim() === promptText.trim()) {
        const range = document.createRange();
        range.selectNodeContents(liveQuote);
        const sel = window.getSelection();
        sel?.removeAllRanges();
        sel?.addRange(range);
      }
    }
    const selectedText = window.getSelection()?.toString().trim() ?? "";
    const selected = !copied && selectedText === promptText.trim();
    if (copy.isConnected) {
      copy.dataset.copied = String(copied);
      copy.textContent = copied ? "已复制" : selected ? "已选中" : "请手动复制";
      setTimeout(() => {
        if (!copy.isConnected) return;
        copy.textContent = "复制示例提问";
        delete copy.dataset.copied;
      }, 2200);
    }
    notice(copied
      ? "已复制示例提问，可直接粘贴到对话中。"
      : selected
        ? "已选中示例提问，请使用系统快捷键复制。"
        : "未能访问剪贴板，请在卡片中手动选中并复制示例提问。");
  }, "starter-prompt-copy");
  head.append(copy);
  box.append(head, quote);
  return box;
}
function catalogItem(item, state, scope, renderBody) {
  const key = entryKey(item, scope), selected = selectedEntry === key;
  const account = accountState(item, snapshot.services ?? []);
  const tone = toneFor(item, state);
  const row = button("", () => {
    if (busy) return;
    selectedEntry = key; showDetail = true; render();
    if (matchMedia("(max-width: 720px)").matches) $("#detail-title")?.focus();
  }, "catalog-item");
  row.dataset.entryId = item.id; row.dataset.entryKey = key; row.dataset.focusKey = key;
  if (selected) row.setAttribute("aria-current", "true");
  row.setAttribute("aria-controls", "catalog-detail");
  const top = element("div", undefined, "catalog-item-top");
  const dot = element("span", undefined, "catalog-dot");
  dot.dataset.tone = tone;
  dot.setAttribute("aria-hidden", "true");
  top.append(element("strong", item.title ?? item.id, "catalog-title"), dot, element("span", state.label, "oq-visually-hidden"));
  const chips = element("div", undefined, "catalog-chips");
  const accountClass = `catalog-account${["missing", "unavailable"].includes(account.key) ? " attention" : account.key === "configured" ? " ready" : ""}`;
  const permLabel = item.supported === false ? "当前不支持" : item.enabled === false ? "已关闭" : "允许使用";
  chips.append(
    element("span", account.label, accountClass),
    element("span", permLabel, `catalog-permission${item.enabled === false ? " disabled" : ""}`),
  );
  row.append(top, element("span", shortDescription(item.description ?? item.url ?? item.command), "catalog-summary"), chips);
  if (selected) {
    const back = button("← 返回列表", () => {
      showDetail = false; render();
      [...document.querySelectorAll(".catalog-item")].find(node => node.dataset.entryKey === key)?.focus({ preventScroll: true });
    }, "back-to-list quiet");
    const hero = element("div", undefined, "detail-hero");
    const metaRow = element("div", undefined, "detail-meta-row");
    const pill = element("span", state.label, "status-pill");
    pill.dataset.tone = tone;
    metaRow.append(element("span", categoryTitle(item), "detail-category-chip"), pill);
    const header = element("div", undefined, "detail-heading");
    const title = element("h2", item.title ?? item.id); title.id = "detail-title"; title.tabIndex = -1;
    const action = { action: scope === "skill" ? "skill.set" : scope === "connection" ? "connection.set" : "provider.set", id: item.id,
      ...(scope === "connection" ? { connectionInstance: item.instance } : {}) };
    header.append(title);
    if (item.supported !== false) header.append(switchFor(item.enabled !== false, `允许使用 ${item.title ?? item.id}`, action,
      { text: item.enabled === false ? "已关闭" : item.invocationMode === "manual" ? "仅手动选择" : "允许使用" }));
    hero.append(metaRow, header, element("p", item.description ?? item.url ?? item.command, "description"));
    detailPane.append(back, hero);
    if (scope === "skill" && item.supported !== false) {
      const promptCard = starterPromptCard(item);
      if (promptCard) detailPane.append(promptCard);
    }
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
  return { scope, request, notice,
    refresh: async () => { try { await updateSnapshot({ action: "snapshot" }); } finally { render(); } },
    openLink: async url => { try { if (preview || desktop) window.open(url, "_blank", "noopener,noreferrer"); else await openHostLink(app, url); } catch { notice(`未能打开文档：${url}`, true); } },
    fallback: (id, card) => openCredential(id, card, true) };
}
function showSkill(id) { setTab("skills"); $("#state").value = "all"; $("#search").value = id; selectedEntry = `skill:${id}`; showDetail = true;
  const selection = snapshot.recentSkills?.find(item => item.id === id)?.selection;
  if (selection?.sdkId) selectedEnvironments.set(id, selection.sdkId);
  render(); }
function openFiltered(targetTab, { category = "all", state = "all", focusSearch = false } = {}) {
  setTab(targetTab);
  $("#category").value = category;
  $("#state").value = state;
  defaultState = state;
  render();
  if (focusSearch) $("#search")?.focus();
}
function toolRow(tool, compact = false) {
  const row = element("div", undefined, "tool-row"), info = element("div");
  const state = toolState(tool, snapshot);
  const action = tool.connectionId ? { action: "connection.tool.set", id: tool.connectionId, tool: tool.name } : { action: "tool.set", id: tool.id };
  info.append(element("strong", tool.title), element("p", state.label, `hint ${state.key === "prepared" ? "prepared" : ""}`));
  if (!compact) row.append(info);
  row.append(switchFor(tool.enabled, `${tool.title} Tool`, action, { text: tool.enabled ? "允许按需使用" : "已禁止" }));
  if (!tool.operationOverrides?.length) return row;
  const group = element("div"); group.append(row);
  const details = disclosure(`tool-overrides:${tool.id}`, `关联 Tool 使用限制（${tool.operationOverrides.length}）`);
  details.append(element("p", "保留原有的单独选择。关联 Skill、Tool 和 MCP 的禁用仍然有效。", "hint"));
  for (const operation of tool.operationOverrides) {
    const control = element("div", undefined, "tool-row"), description = element("div");
    description.append(element("code", operation.id), element("p", shortDescription(operation.description), "hint"));
    if (operation.affectedProviders.length > 1) description.append(element("p", `同名 Tool 共用此选择：${operation.affectedProviders.join("、")}`, "hint"));
    control.append(description, switchFor(operation.enabled, `${operation.id} 关联 Tool`,
      { action: "tool.operation.set", id: tool.id, tool: operation.id }, { text: operation.enabled ? "允许按需使用" : "已禁止" }));
    details.append(control);
  }
  group.append(details);
  return group;
}
function providerControl(id) {
  const provider = snapshot.providers.find(item => item.id === id);
  if (!provider) return element("p", "此 MCP 当前插件不支持。", "hint");
  const native = id.startsWith("native:");
  const row = element("div", undefined, "provider-control");
  row.append(element("span", native ? "内置 Tool" : `${provider.title} MCP`), switchFor(provider.enabled, `${provider.title} ${native ? "Tool" : "MCP"}`, { action: "provider.set", id },
    { text: provider.enabled ? "允许按需使用" : "已禁止" }));
  return row;
}
function relatedCredentials(container, item, scope, preferredFields = []) {
  const entries = ownerAccounts(item);
  if (entries.length) renderCredentialCards(container, entries, { ...credentialOptions(scope), expandMatches: true, preferredFields });
}
function skillSetup(skill) {
  const relations = skill.relations ?? { toolIds: [], providerIds: [], environmentIds: [], credentialServiceIds: [] };
  const details = element("div", undefined, "preparation-focus");
  details.append(element("p", "Agent 会在执行需要时按需准备。这里可提前配置账户、安装锁定环境或调整使用限制。", "hint"));
  let environmentId = relations.environmentIds[0];
  if (relations.environmentIds.length > 1) {
    const label = element("label", "选择本次需要的运行环境", "environment-choice");
    const select = element("select"); select.setAttribute("aria-label", `${skill.title} 运行环境`);
    select.dataset.focusKey = `environment-choice:${skill.id}`;
    const empty = element("option", "选择环境…"); empty.value = ""; select.append(empty);
    for (const id of relations.environmentIds) {
      const environment = snapshot.environments?.find(item => item.id === id);
      const option = element("option", `${environment?.title ?? id}${environment?.ready ? " · 已准备" : ""}`); option.value = id; select.append(option);
    }
    environmentId = selectedEnvironments.get(skill.id);
    select.value = environmentId ?? "";
    select.onchange = () => { selectedEnvironments.set(skill.id, select.value); render(); };
    label.append(select); details.append(label);
  }
  const environment = skillEnvironment(skill, snapshot, environmentId);
  const preferredFields = preparationFocus?.skillId === skill.id && preparationFocus.fields?.length
    ? preparationFocus.fields : [snapshot.recentSkills?.find(item => item.id === skill.id)?.selection?.credentialField].filter(Boolean);
  relatedCredentials(details, skill, `skill-${skill.id}`, preferredFields);
  if (environment) details.append(environmentPanel(environment, { element, button, run, drafts: environmentDrafts, expanded: expandedGroups }));
  else if (environmentId) details.append(element("p", "环境状态未读取，请刷新后重试。", "hint"));
  const controls = disclosure(`advanced-skill:${skill.id}`, "Tool 与 MCP 使用限制");
  for (const id of relations.providerIds) controls.append(providerControl(id));
  const tools = relations.toolIds.map(id => snapshot.tools.find(tool => tool.id === id)).filter(Boolean);
  if (tools.length) {
    const pending = environmentId && !environment?.ready;
    const list = pending ? disclosure(`skill-tools:${skill.id}`, `关联 Tool（${tools.length}）`) : element("div");
    if (!pending) list.append(element("h4", "关联 Tool"));
    for (const tool of tools) list.append(toolRow(tool));
    controls.append(list);
  } else if (relations.usesHostTools) details.append(element("p", `通过 ${hostName} Tool 运行；调用权限由宿主管理。`, "hint"));
  if (relations.providerIds.length || tools.length) details.append(controls);
  return details;
}
function skillCard(skill) {
  return catalogItem(skill, skillPreparationState(skill, snapshot), "skill", body => {
    if (skill.supported !== false) body.append(skillSetup(skill));
    else body.append(element("p", skill.availabilityNote, "hint"));
    const info = disclosure(`skill-info:${skill.id}`, "方法与适用范围", "technical-details");
    info.append(element("code", skill.id), element("p", skill.description, "hint"));
    body.append(info);
  });
}
function renderSkills(container) {
  categoryGroups(container, skillEntries(), skillCard);
  if (unlinkedServices().some(matches)) {
    container.append(element("h2", "内置 Tools", "section-title"));
    categoryGroups(container, unlinkedServices(), serviceCard);
  }
}
async function openCredential(id, container, service = false) {
  if (busy) return;
  busy = true;
  try {
    const { url } = await request({ action: service ? "service.credentials.open" : "credentials.open", id });
    container.querySelector(".credential-window")?.remove();
    const panel = element("div", undefined, "credential-window");
    const link = element("a", "打开本机凭据窗口", "credential-link"); link.href = url; link.target = "_blank"; link.rel = "noopener noreferrer";
    const label = element("label", "窗口未打开时，复制本机地址到浏览器：");
    const address = element("input"); address.type = "text"; address.readOnly = true; address.value = url;
    address.setAttribute("aria-label", "本机凭据窗口地址"); address.onclick = () => address.select(); label.append(address);
    panel.append(link, label, element("p", "地址 10 分钟内有效。保存后返回这里刷新状态。", "hint"), button("我已保存，刷新状态", () => run({ action: "snapshot" })));
    container.append(panel);
    const open = async () => {
      try {
        await openHostLink(app, url);
        notice("已请求打开本机凭据窗口。若没有弹出，请复制卡片中的地址到浏览器。");
      } catch { notice("未能打开本机凭据窗口，请复制卡片中的地址到浏览器继续。", true); }
    };
    link.onclick = async event => { if (!preview && !desktop) { event.preventDefault(); await open(); } };
    if (!preview && !desktop) await open();
    else {
      window.open(url, "_blank", "noopener,noreferrer");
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
function renderRuntime(container) {
  const skills = skillEntries();
  const mcps = mcpEntries();
  const hasEnvironments = Array.isArray(snapshot.environments);
  const environments = hasEnvironments ? snapshot.environments : [];
  const hasServices = Array.isArray(snapshot.services);
  const skillStatesKnown = skills.every(item => item.supported === false || typeof item.enabled === "boolean");
  const mcpStatesKnown = mcps.every(item => item.supported === false || typeof item.enabled === "boolean");
  const enabledSkills = skills.filter(item => item.supported !== false && item.enabled === true).length;
  const enabledMcps = mcps.filter(item => item.supported !== false && item.enabled === true).length;
  const readyEnvs = environments.filter(item => item.ready).length;
  const preparingEnvs = environments.filter(item => ["preparing", "cancelling"].includes(item.state));
  const configuredAccounts = accounts.filter(item => item.configuration === "configured").length;
  const unreadAccounts = accounts.filter(item => item.configuration === "unavailable").length;
  const hasHostProvided = accounts.some(entry => entry.fields?.some(field => field.configured && field.writable === false));
  const attentionSkills = skills.filter(item => Boolean(skillIssue(item, snapshot)));

  const introduction = element("section", undefined, "overview-introduction");
  const shell = element("div", undefined, "overview-shell");

  // Executive Hero Card
  const hero = element("div", undefined, "home-hero");
  const heroCopy = element("div", undefined, "home-hero-copy");
  const kicker = element("span", undefined, "home-kicker");
  kicker.append(element("span", undefined, "home-kicker-dot"), `${hostName} 量子科研插件`);
  heroCopy.append(
    kicker,
    element("h2", "共建可信的量子科研智能。"),
    element("p", "OpenQuantum 连接开源社区的量子软件、论文算法与独立核对路径。围绕你的研究问题，Agent 按需选择工具、在本机锁定环境中完成真实计算，并保留可复核记录。", "overview-description"),
  );
  const heroActions = element("div", undefined, "home-hero-actions");
  heroActions.append(
    button("探索 Skills", () => openFiltered("skills"), "primary"),
    button("管理 MCP 与账户", () => openFiltered("mcp")),
  );
  hero.append(heroCopy, heroActions);
  shell.append(hero);

  // Live Telemetry Cards (strictly derived from current snapshot)
  const metrics = element("div", undefined, "home-metrics");
  const addMetric = (label, primary, totalText, subText, subClass, onClick) => {
    const card = button("", onClick, "metric-card");
    const val = element("div", String(primary), "metric-value");
    if (totalText) val.append(element("span", totalText));
    const sub = element("span", subText, `metric-sub${subClass ? ` ${subClass}` : ""}`);
    if (subClass === "working") sub.prepend(element("span", undefined, "progress-dot"));
    card.append(element("span", label, "metric-label"), val, sub);
    metrics.append(card);
  };
  addMetric(
    "研究 Skills",
    skillStatesKnown ? enabledSkills : skills.length,
    skillStatesKnown ? `/ ${skills.length}` : "",
    skillStatesKnown ? "允许按需加载的方法与流程" : "部分启用状态未读取",
    skillStatesKnown ? "ready" : "",
    () => openFiltered("skills"),
  );
  addMetric(
    "MCP 服务连接",
    mcpStatesKnown ? enabledMcps : mcps.length,
    mcpStatesKnown ? `/ ${mcps.length}` : "",
    snapshot.connections?.length ? `另有 ${snapshot.connections.length} 个自建连接` : "工具与账户集中管理",
    "",
    () => openFiltered("mcp"),
  );
  addMetric(
    "本机运行环境",
    hasEnvironments ? readyEnvs : "未读取",
    hasEnvironments ? `/ ${environments.length}` : "",
    !hasEnvironments ? "刷新后可读取本机环境状态"
      : preparingEnvs.length ? `${preparingEnvs.length} 个环境正在准备中…`
      : readyEnvs ? "基础环境已就绪，其余按任务安装" : "按任务自动或手动准备",
    preparingEnvs.length ? "working" : readyEnvs ? "ready" : "",
    () => openFiltered("skills"),
  );
  const accountSub = !hasServices ? "刷新后可读取账户状态"
    : unreadAccounts ? `${configuredAccounts} 已确认保存，${unreadAccounts} 未读取 · 可刷新重试`
    : configuredAccounts
      ? (desktop || hasHostProvided ? "由当前宿主凭据来源读取（不代表在线）" : "已存本机系统凭据库（不代表在线）")
      : "本地计算免凭据，云端按需填写";
  addMetric(
    "云端服务账户",
    hasServices ? configuredAccounts : "未读取",
    hasServices ? `/ ${accounts.length}` : "",
    accountSub,
    configuredAccounts && !unreadAccounts ? "ready" : "",
    () => openFiltered("mcp", { state: "accounts" }),
  );
  shell.append(metrics);

  // Conditional Attention Strip (only when real issues or active preparations exist)
  if (attentionSkills.length || preparingEnvs.length) {
    const banner = element("section", undefined, "home-attention");
    banner.setAttribute("aria-label", "待处理项目");
    const copy = element("div", undefined, "home-attention-copy");
    copy.append(
      element("strong", attentionSkills.length ? `${attentionSkills.length} 个最近使用的 Skill 需要处理` : `${preparingEnvs.length} 个环境正在后台准备`),
      element("p", attentionSkills.length ? "点击下方条目可直接补全账户凭据或修复运行环境。" : "关闭此页面不会中断本机安装，进度会自动同步。"),
    );
    const list = element("div", undefined, "home-attention-list");
    for (const item of attentionSkills.slice(0, 4)) {
      list.append(button(`${item.title} · ${skillIssue(item, snapshot)}`, () => showSkill(item.id)));
    }
    if (attentionSkills.length > 4) {
      list.append(button(`查看全部（${attentionSkills.length}）`, () => openFiltered("skills", { state: "attention" })));
    }
    banner.append(copy, list);
    shell.append(banner);
  }

  // Dynamic Research Domains Launchpad
  const domainGroups = categories()
    .map(category => {
      const items = skills.filter(item => categoryOf(item) === category.id);
      const envIds = [...new Set(items.flatMap(item => item.relations?.environmentIds ?? []))];
      const readyCount = hasEnvironments
        ? envIds.filter(id => environments.find(env => env.id === id)?.ready).length
        : null;
      const usesSharedGroups = envIds.includes("quantum-algorithms");
      return { category, count: items.length, envTotal: envIds.length, readyCount, usesSharedGroups };
    })
    .filter(group => group.count > 0);

  if (domainGroups.length) {
    const domainSection = element("section");
    domainSection.setAttribute("aria-label", "按研究方向探索");
    const head = element("div", undefined, "home-section-head");
    head.append(element("h3", "按研究方向直达"), element("span", "点击任意领域筛选对应 Skills，按 / 随时搜索"));
    const grid = element("div", undefined, "domain-grid");
    for (const group of domainGroups) {
      const card = button("", () => openFiltered("skills", { category: group.category.id }), "domain-card");
      const top = element("div", undefined, "domain-card-top");
      top.append(element("span", t(group.category.title), "domain-card-title"), element("span", `${group.count}`, "domain-card-count"));
      const meta = !group.envTotal
        ? "纯方法导航或宿主 Tool 执行"
        : group.readyCount === null
          ? `关联 ${group.envTotal} 个环境 · 状态未读取`
          : group.usesSharedGroups
            ? `关联 ${group.envTotal} 个环境 · 基础环境就绪 ${group.readyCount}`
            : `关联 ${group.envTotal} 个环境 · 已就绪 ${group.readyCount}`;
      card.append(top, element("span", meta, "domain-card-meta"));
      grid.append(card);
    }
    domainSection.append(head, grid);
    shell.append(domainSection);
  }

  // Beginner-Friendly 3-Step Strip
  const flow = element("section", undefined, "home-flow");
  flow.setAttribute("aria-label", "工作原理");
  for (const [title, desc] of [
    ["1. 直接描述研究问题", "无需手写样板脚本或记住上百个库名，在对话中提出物理问题、线路或论文方法。"],
    ["2. 按需准备锁定环境", "首次用到某个库时才准备独立锁定环境；常规本地计算无需配置任何量子云账户。"],
    ["3. 真实计算并独立核对", "区分“工具运行完成”与“科学验收”，保留完整参数、数值误差和复跑证据。"],
  ]) {
    const step = element("div", undefined, "home-flow-step");
    step.append(element("strong", title), element("p", desc));
    flow.append(step);
  }
  shell.append(flow);

  if (snapshot.scope) {
    shell.append(element("p", `生效范围：${snapshot.scope}。已保存的设置在关闭面板后仍会保留。`, "home-scope-note"));
  }

  introduction.append(shell);
  container.append(introduction);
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
      relatedCredentials(body, server, `mcp-${server.id}`);
      if (accountState(server, snapshot.services ?? []).key === "none") body.append(element("p", "此服务无需填写账户，可直接在本地按需运行。", "hint"));
      const environment = environmentFor(server);
      if (environment) body.append(environmentPanel(environment, { element, button, run, drafts: environmentDrafts, expanded: expandedGroups }));
      const tools = snapshot.tools.filter(tool => tool.provider === server.id);
      if (tools.length) {
        const controls = disclosure(`provider-tools:${server.id}`, `Tools（${tools.length}）`);
        for (const tool of tools) controls.append(toolRow(tool));
        body.append(controls);
      }
      for (const skill of skillEntries().filter(item => item.relations?.providerIds.includes(server.id))) body.append(button(`查看关联 Skill · ${skill.title}`, () => showSkill(skill.id)));
    } else body.append(element("p", server.availabilityNote, "hint"));
    const info = disclosure(`provider-info:${server.id}`, "技术详情", "technical-details");
    info.append(element("code", server.id), element("p", server.transport ? `${server.transport} · ${server.target ?? server.id}` : "连接由当前宿主管理", "hint"));
    if (server.sourceUrl) {
      const link = element("a", "查看源码 ↗"); link.href = server.sourceUrl; link.target = "_blank"; link.rel = "noopener noreferrer";
      link.onclick = event => { if (!preview && !desktop) { event.preventDefault(); void openHostLink(app, link.href).catch(() => notice(`未能打开源码：${link.href}`, true)); } };
      info.append(link);
    }
    body.append(info);
  });
}
function renderMcp(container, accountSkills) {
  categoryGroups(container, mcpEntries(), serviceCard);
  if (accountSkills.some(matches)) {
    container.append(element("h2", "通过 Skill 配置的账户", "section-title"));
    categoryGroups(container, accountSkills, skillCard);
  }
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
function renderQuickChips(currentState) {
  const chipsContainer = $("#quick-chips");
  if (!chipsContainer) return;
  const presets = tab === "skills"
    ? [["all", "全部"], ["attention", "需处理"], ["accounts", "需账户"], ["configured", "已存凭据"]]
    : [["all", "全部"], ["prepared", "已准备"], ["needs_setup", "待准备"], ["accounts", "需账户"]];
  chipsContainer.replaceChildren(...presets.map(([value, label]) => {
    const chip = button(label, () => {
      pendingFocusKey = `quick-chip:${tab}:${value}`;
      $("#state").value = value;
      filterChanged();
    }, "quick-chip");
    chip.dataset.focusKey = `quick-chip:${tab}:${value}`;
    chip.setAttribute("aria-pressed", String(currentState === value));
    return chip;
  }));
}
function render() {
  $("#refresh").hidden = false;
  if (!snapshot) {
    const empty = element("div", undefined, "empty");
    empty.append(element("h2", "暂时无法读取设置"), element("p", "请检查插件连接后刷新。已有配置不会因此改变。", "hint"), button("重新读取", () => run({ action: "snapshot" }), "primary"));
    $("#content").replaceChildren(empty); return;
  }
  accounts = credentialEntries(snapshot.services ?? []);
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
  $("#settings-scope").hidden = tab === "runtime" || !snapshot.scope;
  $("#settings-scope").textContent = snapshot.scope ? `生效范围：${snapshot.scope}。已保存的设置在关闭面板后仍会保留。` : "";
  filterToolbar.hidden = tab === "runtime";
  $("#search").placeholder = "搜索名称、领域或用途";
  $("#search").setAttribute("aria-label", tab === "mcp" ? "搜索 MCP" : "搜索 Skills");
  const extraTools = tab === "skills" ? unlinkedServices() : [];
  const states = [["all", "全部"], ["enabled", "允许使用"], ["disabled", "已关闭"], ["unsupported", "当前插件不支持"]];
  if (tab === "skills") states.push(["recent", "最近选择"], ["attention", "需要处理"]);
  states.push(["accounts", "有账户配置"], ["configured", "凭据已保存"]);
  if (tab === "mcp") states.push(["prepared", "已准备"], ["needs_setup", "待准备"]);
  const selectedState = defaultState ?? $("#state").value;
  defaultState = null;
  $("#state").replaceChildren(...states.map(([value, label]) => { const option = element("option", label); option.value = value; return option; }));
  $("#state").value = states.some(([value]) => value === selectedState) ? selectedState : "all";
  const accountSkills = tab === "mcp" && ["all", "accounts", "configured"].includes($("#state").value)
    ? skillOnlyAccountOwners(accounts, mcpEntries(), skillEntries()) : [];
  const items = tab === "skills" ? skillEntries() : tab === "runtime" ? [] : [...mcpEntries(), ...accountSkills, ...(desktop ? [] : snapshot.connections)];
  renderQuickChips($("#state").value);
  const selected = $("#category").value || "all";
  const all = element("option", "全部用途"); all.value = "all";
  $("#category").replaceChildren(all);
  for (const category of categories()) {
    const total = [...items, ...extraTools].filter(item => categoryOf(item) === category.id).length;
    if (!total && selected !== category.id) continue;
    const option = element("option", `${t(category.title)} (${total})`); option.value = category.id; $("#category").append(option);
  }
  $("#category").value = selected;
  const applied = [$("#category"), $("#state")].filter(select => select.value !== "all");
  $("#clear-filters").hidden = !applied.length && !$("#search").value;
  $("#count").textContent = `显示 ${items.filter(matches).length} / ${items.length} ${tab === "skills" ? "个 Skills" : "项"}${extraTools.length ? `，另有 ${extraTools.filter(matches).length} 个内置 Tool` : ""}`;
  const content = $("#content"); content.replaceChildren();
  $("#app").dataset.tab = tab;
  if (tab === "runtime") renderRuntime(content);
  else {
    // Match the exact visual display order of renderSkills / renderMcp so the first visible entry is selected by default.
    const entries = tab === "skills"
      ? [...orderedByCategory(skillEntries().filter(matches)), ...orderedByCategory(unlinkedServices().filter(matches))]
      : [...orderedByCategory(mcpEntries().filter(matches)), ...orderedByCategory(accountSkills.filter(matches)), ...orderedByCategory((desktop ? [] : snapshot.connections).filter(matches))];
    const scopeFor = item => {
      if (snapshot.connections.includes(item)) return "connection";
      if (accountSkills.includes(item) || (tab === "skills" && !item.id.startsWith("native:"))) return "skill";
      return "provider";
    };
    if (selectedEntry !== "connection:new" && !entries.some(item => entryKey(item, scopeFor(item)) === selectedEntry)) {
      selectedEntry = entries.length ? entryKey(entries[0], scopeFor(entries[0])) : undefined;
      showDetail = false;
    }
    const layout = element("div", undefined, "catalog-layout"); layout.dataset.detail = String(showDetail);
    const pane = element("aside", undefined, "catalog-pane"); pane.setAttribute("aria-label", "能力目录");
    pane.dataset.tab = tab; pane.tabIndex = 0;
    pane.append(filterToolbar);
    if (tab === "mcp" && !desktop) pane.append(button("+ 添加自定义 MCP 连接", () => {
      selectedEntry = "connection:new"; showDetail = true; render();
      detailPane.querySelector("input")?.focus();
    }, "add-connection"));
    const list = element("div", undefined, "catalog-list"); list.dataset.tab = tab; pane.append(list);
    detailPane = element("section", undefined, "detail-pane"); detailPane.id = "catalog-detail";
    detailPane.dataset.entryKey = selectedEntry ?? ""; detailPane.setAttribute("aria-label", "配置详情"); detailPane.tabIndex = 0;
    layout.append(pane, detailPane); content.append(layout);
    if (tab === "skills") renderSkills(list); else renderMcp(list, accountSkills);
    if (selectedEntry === "connection:new") {
      const back = button("← 返回列表", () => { selectedEntry = undefined; showDetail = false; render(); }, "back-to-list quiet");
      const heading = element("h2", "添加 MCP 连接"); heading.id = "detail-title"; heading.tabIndex = -1;
      detailPane.append(back, heading, connectionForm());
    }
    if (!entries.length) {
      const empty = element("div", undefined, "empty");
      empty.append(element("p", "没有匹配的项目"), button("清除筛选", () => {
        $("#search").value = ""; $("#category").value = "all"; $("#state").value = "all"; render();
      })); list.append(empty);
      if (!selectedEntry) detailPane.append(element("p", "调整搜索或筛选，选择需要配置的项目。", "hint"));
    }
    pane.scrollTop = catalogScroll; detailPane.scrollTop = detailScroll;
  }
  const restored = focusedFilter?.isConnected ? focusedFilter : focusedDraft ? [...document.querySelectorAll("[data-focus-key]")].find(input => input.dataset.focusKey === focusedDraft) : null;
  if (restored) { restored.focus({ preventScroll: true }); if (selection && restored.setSelectionRange) restored.setSelectionRange(...selection); }
}
document.querySelectorAll("button[data-tab]").forEach(node => { node.textContent = SETTINGS_TABS.find(([id]) => id === node.dataset.tab)?.[1]; });
document.querySelectorAll("button[data-tab]").forEach(node => {
  node.tabIndex = node.dataset.tab === tab ? 0 : -1;
  node.onclick = () => setTab(node.dataset.tab);
  node.onkeydown = event => {
    const tabs = [...document.querySelectorAll("button[data-tab]")].filter(item => !item.hidden), index = tabs.indexOf(node);
    const next = event.key === "ArrowRight" ? (index + 1) % tabs.length : event.key === "ArrowLeft" ? (index + tabs.length - 1) % tabs.length : event.key === "Home" ? 0 : event.key === "End" ? tabs.length - 1 : null;
    if (next !== null) { event.preventDefault(); tabs[next].click(); tabs[next].focus(); }
  };
});
// Keyboard productivity: press '/' to search immediately, ArrowUp/ArrowDown in catalog list.
document.addEventListener("keydown", event => {
  if (event.metaKey || event.ctrlKey || event.altKey || event.isComposing || !snapshot || busy) return;
  const target = event.target;
  const typing = target?.matches?.("input, textarea, select") || target?.isContentEditable;
  if (event.key === "/" && !typing) {
    event.preventDefault();
    if (tab === "runtime") {
      openFiltered("skills", { focusSearch: true });
    } else {
      if (showDetail && matchMedia("(max-width: 720px)").matches) {
        showDetail = false;
        render();
      }
      $("#search")?.focus();
    }
  } else if ((event.key === "ArrowDown" || event.key === "ArrowUp") && target?.classList?.contains("catalog-item")) {
    const rows = [...document.querySelectorAll(".catalog-item")];
    const idx = rows.indexOf(target);
    const next = event.key === "ArrowDown" ? idx + 1 : idx - 1;
    if (next >= 0 && next < rows.length) {
      event.preventDefault();
      if (matchMedia("(max-width: 720px)").matches) {
        rows[next].focus();
      } else {
        const nextKey = rows[next].dataset.entryKey;
        rows[next].click();
        [...document.querySelectorAll(".catalog-item")].find(n => n.dataset.entryKey === nextKey)?.focus();
      }
    }
  }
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
  if (event.key === "Escape" && !event.isComposing && $("#search").value) { event.preventDefault(); $("#search").value = ""; filterChanged(); }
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
  await run({ action: "snapshot" });
  if (preparationFocus?.skillId) showSkill(preparationFocus.skillId);
} catch (error) { notice(error.message, true); }
