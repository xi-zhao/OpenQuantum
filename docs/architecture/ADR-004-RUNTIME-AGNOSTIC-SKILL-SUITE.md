# ADR-004：跨宿主纯 Agent Skills 套件（OpenQuantum mode）

状态：已接受
日期：2026-12-12（更新于 2026-12-13）
关联工作：OpenQuantum Skill 套件（`src/skill-suite/`、`scripts/build-skill-suite.mjs`）

## 背景

既有 OpenQuantum 产品形态将 194 个 Skill（其中 181 个自动注入）与 124 个工具（`dist/chatgpt/capabilities.json` 中 124 项工具全量合同约 563 KB，其中模型输入 `name` + `description` + `inputSchema` 约 195 KB）绑定到 DSH 或 Codex 宿主适配器中。这种形态带来两个结构性问题：

1. **默认上下文腐败**。用户在通用编程宿主中尚未开展量子任务前，就要长期承担大量无关的 Skill 描述、MCP 指令或工具 schema。
2. **宿主耦合过重**。194 个 Skill 平铺进入斜杠补全菜单，且其中 191 份包含跨目录相对链接，难以通过标准 `~/.agents/skills/` 或 `npx skills add` 方式安装到 Claude Code、Codex、Cursor、Antigravity、Pi、OpenCode 或 DSH 等任意宿主。

在验证过 Codex 侧边应用（App-Only MCP）原型后，确认常驻侧边栏应用对日常量子科研工作流的增量价值有限，反而引入宿主专属插件清单与额外维护面，因此决定保持纯 Skill 套件单一形态。

## 决策

把 OpenQuantum 的跨宿主核心建模为**不依赖任何特定 Agent Runtime 的纯 Agent Skills 套件**：

```text
OpenQuantum Skill 套件（dist/skills-suite/skills/ → ~/.agents/skills/）
  ├── 6 个顶层显式 Skill（disable-model-invocation: true + agents/openai.yaml）
  │     openquantum-mode / madscientists / openquantum-help / setup-openquantum / q-advisor / q-verify
  ├── openquantum-mode 内部按需资产（worker.md、14 条 principles、16 套三层正交 playbooks、7 份 templates/、domains/）
  └── 零外部依赖单文件 CLI（scripts/oq.mjs：inspect / prepare / run / verify）
            │
            ▼
共享本机状态（~/.openquantum/config.json 与 ~/.openquantum/cache/envs/）
```

具体规则如下：

1. **零默认上下文注入与零常驻进程**。6 个顶层 Skill 全部声明 `disable-model-invocation: true`，构建期自动生成 `agents/openai.yaml`（`allow_implicit_invocation: false`）。不注册 MCP Server，不启动常驻 Node 进程，不附带 Codex 侧边应用。
2. **单一主模式覆全量工作**。用户唤起 `/openquantum-mode`（或 Codex 中的 `$openquantum-mode`）后，按任务打开 1 份 Playbook、命中的原则叶子文件与 1–2 张 `domains/` 参考卡，覆盖调研、电路、变分、化学、动力学、纠错、优化、硬件准备、独立审计与自由原生 SDK 研究。
3. **路线 3 混合执行与独立验证**。`scripts/oq.mjs` 为有严格独立验证合同的能力（首版 `qgs`、`qcec`、`qec-memory`）提供确定性 `run` 与独立 `verify --request <orig> --result <dir>`；开放式研究与通用 SDK 默认通过隔离环境运行原生 Python/Julia 脚本，并用 `scripts/evidence.py` 记录来源。
4. **防退化为第二套 Runtime**。`oq.mjs` 仅负责单次输入校验、内容寻址原子环境准备（`<cacheRoot>/envs/<id>/<platform>-<arch>-py<abi>-<lockSha16>`）、确定性计算、独立数值验证与 16 KiB stdout 裁剪，绝不拥有 Session、Turn、Goal、模型路由、任务队列或后台常驻进程。
5. **科学诚实与安全门禁**。独立 CLI 验证仅产出 `observations` 且恒定标记 `scientificAcceptance: "not_evaluated"`，绝不伪造 Harness `sessionId` 或 `eventRange`。v0 默认关闭真实云 QPU 提交（退出码 `4`），并由 `oq.mjs` 结构化强制执行 `~/.openquantum/config.json` 中的用户禁用项。
6. **独立发行树与 7 项构建门禁**。`npm run skill-suite:build` 从源仓库生成自包含的 `dist/skills-suite/skills/`，避免扫到旧 `.agents/skills/` 194 个入口，并通过 7 项构建后门禁（含脱离仓库与 `node_modules` 的 `/tmp` 冒烟实测）及静态禁止依赖边扫描。
7. **现有宿主向后兼容**。对既有 `src/lib/` 与能力核心仅做参数注入型改造，不修改已冻结 Phase-5 证据摘要的 L3 文件；Desktop 与既有 Codex 插件测试保持零回归。

## 结果

收益：

- 未调用前在支持显式调用策略的宿主中 Skill 与 MCP 开销归零，斜杠菜单仅暴露 6 个清晰入口，且跨所有宿主使用一致名称（无插件命名空间前缀差异）；
- 独立 `dist/skills-suite/skills/` 仅约 2.1 MB（`scripts/oq.mjs` 约 732 KB，零外部 npm 依赖），可直接复制到 `~/.agents/skills/` 或脱离仓库安装运行；
- `describeSdk` 单能力查询从读取 247 个文件（约 8.49 MB）降为读取 4 个文件（约 281 KB）；
- 取消侧边应用后，无常驻本地服务、无端口占用、无宿主专属 UI 维护负担。

代价与风险：

- 纯 Skill + CLI 形态失去受信任 Host Plugin 的会话事件拦截与防篡改能力，只能保证数值重算、独立请求绑定与本地文件一致性，强防篡改仍需外部只读 CI 或用户保留的原始请求摘要；
- 不同宿主对 `disable-model-invocation: true` 与 `allow_implicit_invocation: false` 的实现细节仍需在对应目标宿主确认；
- 原生 SDK 自由脚本的科学正确性仍依赖 Agent 遵循 Playbook 编写独立交叉检验。
