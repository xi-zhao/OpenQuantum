# ADR-004：跨宿主纯 Agent Skills 套件（OpenQuantum Skill Suite）

状态：已接受
日期：2026-12-12（更新于 2026-12-26）
关联工作：OpenQuantum Skill 套件（`src/skill-suite/`、`scripts/build-skill-suite.mjs`）

## 背景

既有 OpenQuantum 产品形态将 194 个 Skill（其中 181 个自动注入）与 124 个工具（`dist/chatgpt/capabilities.json` 中 124 项工具全量合同约 563 KB，其中模型输入 `name` + `description` + `inputSchema` 约 195 KB）绑定到 DSH 或 Codex 宿主适配器中。这种形态带来两个结构性问题：

1. **默认上下文腐败**。用户在通用编程宿主中尚未开展量子任务前，就要长期承担大量无关的 Skill 描述、MCP 指令或工具 schema。
2. **宿主耦合过重**。194 个 Skill 平铺进入斜杠补全菜单，且其中 191 份包含跨目录相对链接，难以通过标准 `~/.agents/skills/` 或 `npx skills add` 方式安装到 Claude Code、Codex、Cursor、Antigravity、Pi、OpenCode 或 DSH 等任意宿主。

在验证过 Codex 侧边应用（App-Only MCP）原型并完成架构审计后，确认保持纯 Skill 套件单一形态，并将四个职责轴彻底解耦：顶层用户入口、202 项结构化能力目录、诚实的环境五态与按能力独立声明的操作矩阵。

## 决策

把 OpenQuantum 的跨宿主核心建模为**不依赖任何特定 Agent Runtime 的纯 Agent Skills 套件**：

```text
OpenQuantum Skill 套件（dist/skills-suite/skills/ → ~/.agents/skills/）
  ├── 9 个顶层显式 Skill（disable-model-invocation: true + agents/openai.yaml）
  │     grill / lean-verify / literature-check / madscientists / oldschool / oq-mode / oq-setup / reviewer2 / scooped
  ├── oq-mode 内部按需资产（worker.md、14 条 principles、16 套单主路线 playbooks、
  │     7 份 templates/、6 张精选 domains/ 避坑卡、202 项结构化 assets/catalog.json）
  ├── lean-verify 内部固定模板（assets/lean/：Lean 4.35.0 + mathlib + physlib 锁）
  └── 零外部依赖单文件 CLI（oq-mode/scripts/oq.mjs：inspect / prepare / run / verify）
            │
            ▼
共享本机状态（~/.openquantum/config.json 与 ~/.openquantum/cache/envs/）
```

具体规则如下：

1. **零默认上下文注入与零常驻进程**。9 个顶层 Skill 全部声明 `disable-model-invocation: true`，构建期自动生成 `agents/openai.yaml`（`allow_implicit_invocation: false` 且 `short_description <= 64` 字符）。不注册 MCP Server，不启动常驻 Node 进程，不附带 Codex 侧边应用。
2. **9 个清晰短名称入口各司其职**：
   - `oq-mode`：主工作入口（`SKILL.md <= 4000` 字符），单主路线路由覆盖工程、科研与量子计算，承载 `assets/catalog.json` 与 `oq.mjs`。
   - `grill`：设计建模逐轮拷问（先查证事实、一轮提问前沿问题并沉淀术语与决策）。
   - `madscientists`：提示词改造（先锁定不可违背约束，支持 Quick Twist 与 Full 6-Step 双模式）。
   - `lean-verify`：纯 Lean 4 形式化证明与 `#print axioms` 公理审计（附固定 Lean 4.35.0 模板）。
   - `literature-check`：参照 Google `citation-checker` 的四阶段文献引用存在性与全文主张蕴含审计（在 Antigravity 复用原生技能，跨宿主便携执行）。
   - `scooped`、`oldschool`、`reviewer2`：分别处理想法查新、对照范文改稿与重绘、作者参与的多轮审稿。可独立选择，也可由已启用的 `oq-mode` 按需读取[对应工作流](../roadmap/RESEARCH_SKILLS.md)。
   - `oq-setup`：本机工具链探测、非密 `~/.openquantum/config.json` 配置回读与外部 API/云/文献令牌安全引导。
3. **202 项结构化目录与精选避坑卡分离**。构建期不再机械拷贝或正则改写 189 份旧 `SKILL.md` 正文（彻底消除旧宿主引用残留与 GPL 衍生文案风险），而是从 `.agents/capability-packages.yml`、`.agents/sdk-libraries.json` 与 `examples/quantum-algorithms/coverage.json` 投影出 202 项干净结构化 `assets/catalog.json`，支持中英文双语检索与 4 轴 `actions` 声明；`domains/` 仅保留人工维护的高价值避坑卡。
4. **独立计算与独立复核解耦**。`scripts/oq.mjs` 为 `qgs`、`qcec`、`qec-memory` 提供确定性 `run` 与只读 `verify --request <orig> --result <dir|facts.json>`，同时支持无需安装 Python 计算后端即可独立运行的零 Python `density-matrix`（`quantum-information-audit`）复核器。
5. **诚实环境状态与防退化边界**。`oq.mjs` 诚实区分 `not_required`、`not_bundled`、`not_prepared`、`unsupported_platform` 与 `prepared` 五态；仅负责单次输入校验、跨平台目录互斥锁原子环境准备、确定性计算、独立数值复核与 16 KiB stdout 裁剪，绝不拥有 Session、Turn、Goal、模型路由或后台常驻进程。
6. **科学诚实、许可卫生与安全门禁**。独立 CLI 复核默认严格只读且恒定标记 `scientificAcceptance: "not_evaluated"`，绝不伪造 Harness `sessionId` 或 `eventRange`；强制校验必检观察项完整度（缺失返回 `incomplete` / 退出码 `3`）、BigInt 精确二进有理 2x2 对角化与目录完整性校验；v0 默认关闭真实云 QPU 提交（退出码 `4`），并 fail-closed 强制执行 `~/.openquantum/config.json` 禁用项与凭据防泄漏。
7. **独立发行树与 7 项构建门禁**。`npm run skill-suite:build` 从源仓库生成自包含的 `dist/skills-suite/skills/`，附带根 `LICENSE` 与 `THIRD_PARTY_NOTICES.md`（含 QGS 能力声明），并通过 7 项构建后门禁（含脱离仓库与 `node_modules` 的 `/tmp` 双语检索与全验证冒烟实测）。
8. **现有宿主向后兼容**。对既有 `src/lib/` 与能力核心仅做向后兼容加固，Desktop 与既有 Codex 插件测试保持零回归。

## 结果

收益：

- 未调用前在支持显式调用策略的宿主中 Skill 与 MCP 开销归零，斜杠菜单仅暴露 9 个短名称入口，跨所有宿主一致；
- 202 项量子研究能力全部可双语检索并附准确 `sdkId`、`dependencyGroups` 与 4 轴 `actions`，零旧宿主残留与 GPL 文案污染；
- `density-matrix` 验证证明独立复核器可脱离重型 Python 后端零依赖运行；
- 独立 `dist/skills-suite/skills/` 体积精简且可直接复制到 `~/.agents/skills/` 脱离仓库运行。

代价与风险：

- 纯 Skill + CLI 形态失去受信任 Host Plugin 的会话事件拦截与强防篡改能力，只能保证数值重算、独立请求绑定与本地文件一致性；
- 不同宿主对 `disable-model-invocation: true` 与 `allow_implicit_invocation: false` 的实现细节仍需在对应目标宿主验证；
- `not_bundled` 的外部 SDK 与 Lean 4 工具链仍需用户按需显式授权准备。
