# OpenQuantum 独立纯 Skill 套件与 CLI（跨宿主插件层）

OpenQuantum 的统一产品架构以**一份共享科研核心**支撑两种并列交付形态：

1. **独立插件层（Standalone Skill Suite & CLI）**：仅包含 9 个显式调用的纯 Agent Skills 与零运行依赖单文件 CLI（`oq-mode/scripts/oq.mjs`），可直接安装到 **Codex、Claude Code、OpenCode、Antigravity、Cursor** 等支持 Agent Skills 的任意宿主。零默认上下文注入、零常驻进程、不依赖 MCP Server 或特定 Agent Runtime。
2. **完整科研智能体（DeepSeek Harness Desktop / Web Host）**：基于 DeepSeek Harness 改造的桌面与 Web 工作台，提供原生 UI、Session / Turn / Goal / Job 运行时、完整文件沙箱、194 个内置 Skill / 91 个 MCP 连接 / 122 个锁定 SDK 环境，以及 **L3 可回放结果物化与 central Acceptance Builder 科学验收**。

架构决策详见 [ADR-004：跨宿主纯 Agent Skills 套件](../architecture/ADR-004-RUNTIME-AGNOSTIC-SKILL-SUITE.md)。

---

## 两种交付形态对比

| 维度 | 独立纯 Skill 套件与 CLI（插件层） | DeepSeek Harness 桌面 / Web 工作台（完整科研智能体） |
| --- | --- | --- |
| **适用宿主** | Codex、Claude Code、OpenCode、Antigravity、Cursor 或任意支持 Agent Skills 的终端/IDE | 独立 OpenQuantum Desktop（macOS DMG / 源码）与 Web Host（`npm run dev`） |
| **常驻进程与上下文开销** | 零常驻进程、零 MCP 注册；9 个 Skill 均声明 `disable-model-invocation: true`，未显式调用前上下文开销归零 | DeepSeek Harness Cordis Runtime、原生 Web UI 与受管本地服务 |
| **能力覆盖** | 9 个顶层显式 Skill + 202 项结构化双语能力目录（`assets/catalog.json`）+ 6 张精选避坑卡 + 隔离环境管理 + 4 项独立复核器 | 完整 202 项 Capability（194 内置 Skill、91 MCP 连接、5 原生 Tool、122 锁定 SDK 环境）+ 量子学习通 |
| **确定性执行与复核** | `oq.mjs` 支持 `qgs`、`qcec`、`qec-memory` 的 `run` / `verify`，以及零 Python `density-matrix` 独立 `verify`；其余能力按需使用宿主原生代码工具 | 原生 Tool Registry 与受管 MCP Server，宿主侧独立参考子进程运行于完整文件沙箱 |
| **科学验收边界** | 仅产出独立观测（observations）与目录完整性校验，恒定标记 `scientificAcceptance: "not_evaluated"` | 已接通 **11 项可回放 L3 能力**：Session event log 来源链 → 结果物化重读 → Scientific Validator → Acceptance Profile → central Acceptance Builder |
| **共享核心来源** | 均由仓库单一事实源（`.agents/capability-packages.yml`、`.agents/sdk-libraries.json`、共享算法与校验器）构建投影 | 与独立套件共享同一能力声明、依赖锁与独立科学校验核心 |

> [!NOTE]
> 如需在 Codex 中使用带图形化设置页与 MCP 桥接的既有插件形态，请参阅 [Codex 插件说明](CODEX_PLUGIN.md) 与 [面向 Agent 的 Codex 安装指南](CODEX_AGENT_INSTALL.md)。独立纯 Skill 套件面向偏好零常驻进程、跨多宿主统一入口与命令行可审计工作流的研究者。

---

## 9 个显式顶层 Skill

构建产物 `dist/skills-suite/skills/` 严格只暴露以下 9 个短名称 Skill。每个 Skill 都在 `SKILL.md` 中声明 `disable-model-invocation: true`，并自动生成 `agents/openai.yaml`（`allow_implicit_invocation: false`、`short_description <= 64` 字符）：

| Skill | 职责与适用场景 | 附带资产 |
| --- | --- | --- |
| `oq-mode` | 主工作入口（`SKILL.md <= 4000` 字符）：单主路线路由覆盖工程、科研与量子计算 | `worker.md`、14 条 `principles/`、16 套 `playbooks/`、7 份 `templates/`、6 张精选 `domains/` 避坑卡、202 项 `assets/catalog.json`、单文件 `scripts/oq.mjs` 与 `scripts/evidence.py` |
| `grill` | 设计与科研建模逐轮拷问：先自主查证代码与事实，再一轮提出全部前沿问题并沉淀术语与决策 | 复用 `oq-mode/templates/` 与现有 `CONTEXT.md` / ADR 结构 |
| `madscientists` | 提示词改造器：先在 Step 0 锁定不可违背约束，支持 Quick Twist 与 Full 6-Step 双模式，补足一手原始材料与 10 分钟快速证伪测试 | 纯指令 Skill（无外部依赖） |
| `lean-verify` | 基于固定 Lean 4.35.0、`mathlib` 与 `physlib`（含 `QuantumInfo`）的形式化证明与 `#print axioms` 公理审计 | `assets/lean/` 4 份锁定模板（`lean-toolchain`、`lakefile.toml`、`lake-manifest.json`、`OpenQuantumProofs.lean`） |
| `literature-check` | 参照 Google `citation-checker` 的四阶段文献引用存在性与全文主张蕴含审计；在 Antigravity 内委托原生技能，跨宿主便携执行 | 纯协议 Skill（输出 `extraction.json`、`verification.json`、`fact_check.json`） |
| `scooped` | 对照先例和截止日期，判断想法的各项贡献是否已有人实现 | 逐项裁定、原文定位、未决证据 |
| `oldschool` | 从相近的早期论文学习如何组织论证和图表 | 改稿、可编辑图源、复绘命令及核对结果 |
| `reviewer2` | 多轮模拟审稿、答辩演练、独立视角及修订复审 | 稳定的问题编号、证据、说服条件、逐轮裁定 |
| `oq-setup` | 只读探测本机工具链（`node`、`uv`、`julia`、`lean`/`lake`）、管理非密 `~/.openquantum/config.json`、安全引导外部 API/云/文献令牌与可选工作区脚手架 | 纯协议 Skill（禁止将任何密钥写入配置或日志） |

---

在已启用的 `oq-mode` 中可以直接说“这个想法以前有人做过吗”“照这篇论文的图 2 重画”或“你当审稿人，我来回答”。
详见[三个科研工作流和可复跑算例](../roadmap/RESEARCH_SKILLS.md)。查新使用宿主的检索工具，图表需要原始数据和渲染工具。
`literature-check` 负责核对引用表，正式回复稿由 `oq-mode` 的科研写作流程处理。

## 快速开始：构建、校验与安装

运行前提：本机已安装 **Node.js 24+**（`oq.mjs` 运行期零外部 npm 依赖）；如需准备 `qcec` 或 `qec-memory` 的隔离 Python 数值环境，还需安装 [`uv`](https://docs.astral.sh/uv/getting-started/installation/)。

### 方式一：从源码构建并安装

```bash
git clone https://github.com/xi-zhao/OpenQuantum.git
cd OpenQuantum
npm ci
npm run skill-suite:build
npm run skill-suite:check
```

`npm run skill-suite:build` 会生成自包含产物 `dist/skills-suite/skills/` 并自动通过全部 7 项发布门禁；`npm run skill-suite:check` 可随时对已构建目录执行只读复验。

将 9 个 Skill 目录复制到目标宿主的 Skills 目录：

| 目标宿主 | 推荐用户级安装路径 | 备选项目级路径 |
| --- | --- | --- |
| **Codex** | `~/.agents/skills/` | `<repo>/.agents/skills/` |
| **OpenCode** | `~/.agents/skills/` | `<repo>/.agents/skills/` |
| **Antigravity** | `~/.agents/skills/` | `<repo>/.agents/skills/` |
| **Cursor** | `~/.agents/skills/` | `<repo>/.agents/skills/` |
| **Claude Code** | `~/.claude/skills/` | `<repo>/.claude/skills/` |

```bash
# 安装到通用共享 Agent Skills 目录（Codex / OpenCode / Antigravity / Cursor）
mkdir -p ~/.agents/skills
cp -R dist/skills-suite/skills/* ~/.agents/skills/

# 若使用 Claude Code 且未加载 ~/.agents/skills，可安装到 ~/.claude/skills
mkdir -p ~/.claude/skills
cp -R dist/skills-suite/skills/* ~/.claude/skills/
```

### 方式二：从 GitHub Releases 压缩包安装

启用 [`.github/workflows/release-artifacts.yml`](../../.github/workflows/release-artifacts.yml) 后的正式版本会在 GitHub Release 附带以下三个经 7 项门禁校验的独立包：

- `openquantum-skill-suite-<version>.tar.gz`
- `openquantum-skill-suite-<version>.zip`
- `openquantum-skill-suite-<version>.sha256`

下载所需压缩包（`.tar.gz` 或 `.zip`）与 `.sha256` 后，先用 `--ignore-missing` 核对已下载文件的 SHA-256 摘要，再直接解压到目标 Skills 目录（入口数量以对应版本的压缩包为准）：

```bash
# macOS（仅下载 .tar.gz 或仅下载 .zip 时均只校验存在的文件，摘要不匹配或两包均缺失时仍返回非零退出码）
shasum -a 256 -c --ignore-missing openquantum-skill-suite-<version>.sha256
# Linux
# sha256sum --check --ignore-missing openquantum-skill-suite-<version>.sha256

mkdir -p ~/.agents/skills
tar -xzf openquantum-skill-suite-<version>.tar.gz -C ~/.agents/skills
```

### 安装后 10 秒冒烟核对

以下三条命令完全脱离 OpenQuantum 仓库与 `node_modules` 运行：

```bash
OQ="$HOME/.agents/skills/oq-mode/scripts/oq.mjs"

node "$OQ" inspect --list
node "$OQ" inspect --config
node "$OQ" inspect --search "量子纠错"
```

确认退出码均为 `0`，`domainsCount` 为 `202`，且双语搜索返回 `qec-memory-experiment`。

---

## `oq.mjs` CLI 命令参考

`oq.mjs` 是单文件 ESM 程序（构建期由 `esbuild` 打包，运行期仅依赖 `node:*` 内置模块），支持 4 个一级子命令：`inspect`、`prepare`、`run`、`verify`。所有 JSON 输出均限制在 **16 KiB** 以内（超限时裁剪 stdout 并保留磁盘文件路径）。

### 1. `inspect`：发现能力、配置与环境状态（只读）

```bash
# 列出确定性实验入口与目录总数（202）
node "$OQ" inspect --list

# 回读有效配置（~/.openquantum/config.json、cacheRoot、prohibited、executionDefaults）
node "$OQ" inspect --config

# 中英文双语检索 202 项能力（--limit 取值 1..50，默认 8）
node "$OQ" inspect --search "density matrix" --limit 5
node "$OQ" inspect --search "基态能量"

# 查看单项能力元数据、精选避坑卡路径、环境五态与可选输入 Schema
node "$OQ" inspect qgs --schema
node "$OQ" inspect density-matrix --schema
node "$OQ" inspect pulser-dynamics
```

`inspect <id>` 诚实报告 5 种环境状态：

- `not_required`：无需 Python/Julia 数值环境（如 `qgs` 运行与复核、`density-matrix` 独立复核）。
- `not_prepared`：套件内已绑定依赖锁（`quantum-circuit-verification`、`qec-memory-experiment`），尚未在本机缓存准备。
- `prepared`：已在 `~/.openquantum/cache/envs/` 完成锁定安装并通过校验。
- `not_bundled`：外部原生 SDK 未随纯 Skill 套件内置依赖锁，需在用户明确授权后按需使用原生 SDK 安装。
- `unsupported_platform`：当前操作系统或架构不受该环境支持。
- 此外，若已准备环境的锁摘要与当前套件不一致，会报告 `stale`（运行 `prepare <id> --repair` 重建）。

### 2. `prepare`：显式准备绑定隔离环境

```bash
# 准备 QCEC（MQT QCEC）或 QEC 存储实验（Stim + PyMatching）的锁定 Python 环境
node "$OQ" prepare qcec
node "$OQ" prepare qec-memory

# 离线复用本地 uv 缓存，或修复损坏环境
node "$OQ" prepare qcec --offline
node "$OQ" prepare qec-memory --repair
```

- 通过跨平台目录互斥锁原子构建到 `~/.openquantum/cache/envs/`，准备期间剥离敏感环境变量（如 API Key / Cloud Token）。
- `run` 与 `verify` 绝不隐式安装依赖；未准备时明确返回错误提示先运行 `prepare`。

### 3. `run`：运行确定性实验并落盘可校验产物

当前支持 `run` 的 3 项确定性实验为 `qgs`（纯 Node、零 Python）、`qcec` 与 `qec-memory`。`density-matrix` 为纯独立复核入口（调用 `run density-matrix` 会明确报错退出）。

```bash
EXAMPLES="$HOME/.agents/skills/oq-mode/assets/examples"

# 零 Python 示例：运行固定 H2 算符二量子位 VQE 基态计算
node "$OQ" run qgs \
  --input "$EXAMPLES/qgs-normal.json" \
  --out ./experiments/qgs-normal
```

运行目录 `./experiments/qgs-normal` 包含 `request.json`、`environment.json`、`results/facts.json`、`evidence/checksums.sha256` 与 `summary.json`。`run` 拒绝覆盖已存在输出目录，拒绝持久化疑似凭据，并在 v0 中硬禁用真实云 QPU 提交（`run cloud` 固定退出码 `4`）。

### 4. `verify`：独立只读复核（含零 Python `density-matrix`）

支持全部 **4 项独立复核器**：`qgs`、`qcec`、`qec-memory`、`density-matrix`。

```bash
EXAMPLES="$HOME/.agents/skills/oq-mode/assets/examples"

# 1) 复核 qgs 实验目录（核对目录 SHA-256 完整性 + 精确有理数 2x2 对角化参考）
node "$OQ" verify qgs \
  --request "$EXAMPLES/qgs-normal.json" \
  --result ./experiments/qgs-normal

# 2) 零 Python 复核多体密度矩阵（Bell 态合法性、纯度、部分转置谱与 negativity）
node "$OQ" verify density-matrix \
  --request "$EXAMPLES/density-matrix-bell-request.json" \
  --result "$EXAMPLES/density-matrix-bell-facts.json"

# 3) 可选：显式落盘复核报告（默认严格只读；--verification-out 拒绝覆盖已有文件）
node "$OQ" verify qgs \
  --request "$EXAMPLES/qgs-normal.json" \
  --result ./experiments/qgs-normal \
  --verification-out ./experiments/qgs-normal-verify.json

# 4) 离线复核（跳过需要外部参考/重放的检查，返回 status: "incomplete" 与退出码 3）
node "$OQ" verify qcec \
  --request <request.json> \
  --result <dir|facts.json> \
  --offline
```

**统一退出码约定**：

| 退出码 | 含义 | 典型场景 |
| :---: | --- | --- |
| `0` | `all_checked_passed` | 命令成功；或复核全部必检项通过且已使用独立参考 |
| `1` | CLI 参数 / IO / 运行错误 | 未知子命令或标志、非法 JSON、目标目录/文件已存在 |
| `2` | `has_failures` | 数值精度、收敛性、部分转置 negativity、请求摘要或目录校验失败 |
| `3` | `incomplete` / `has_warnings` | `--offline` 跳过独立参考、必检观察项为 `not_checked` 或存在 `warn` |
| `4` | 策略拦截（PolicyError） | `~/.openquantum/config.json` 禁用或格式非法、疑似凭据泄露、不支持平台、v0 云 QPU 提交禁用 |

> [!IMPORTANT]
> 独立 CLI 复核恒定输出 `"scientificAcceptance": "not_evaluated"`。它验证数值重算、独立请求绑定与目录完整性，但**不替代** DeepSeek Harness 的 Session event log 来源链、Result Materialization 与 central Acceptance Builder 验收报告。

---

## 自顶向下的四层纠偏体系（Inverted Pyramid）

OpenQuantum 按**从硬约束到软规范**的 4 层顺序维护质量，避免用冗长文档弥补代码与门禁缺口：

```text
1. Codebase（代码与运行时硬约束）
   └─ fail-closed 配置、只读默认复核、BigInt 精确参考、SHA-256 目录校验、
      目录互斥锁、16 KiB stdout 预算、凭据阻断、v0 云提交硬禁令
        │
        ▼
2. Static Analysis & CI Gates（静态分析与 CI 自动门禁）
   └─ npm run check（ESLint + 版本/多语言/治理/SDK 审计 + Skill Suite 7 项门禁
      + 全量离线测试 + Harness 配置展开）与 GitHub Actions actionlint
        │
        ▼
3. Prose（精简、零漂移的 Skill 与用户文档）
   └─ oq-mode/SKILL.md <= 4000 字符、单主路线 playbook、精选避坑卡、
      与代码/命令一一对应的集成与使用指南
        │
        ▼
4. Human Review（人工审阅与科学判断）
   └─ 架构取舍、物理假设与近似边界、外部真机授权、最终科研结论
```

### CI 强制执行的 7 项 Skill Suite 发布门禁

`package.json` 的 `npm run check`（由 `.github/workflows/ci.yml` 的 `quality` 作业在每次 PR 与主线推送时运行）内置 `npm run skill-suite:build && npm run skill-suite:check`，持续强制以下 7 项门禁：

1. **Gate 1 — 顶层入口锁定**：严格只有 9 个顶层目录（`grill`、`lean-verify`、`literature-check`、`madscientists`、`oldschool`、`oq-mode`、`oq-setup`、`reviewer2`、`scooped`）。
2. **Gate 2 — 显式调用与元数据约束**：全部 9 个 Skill 均设置 `disable-model-invocation: true` 与 `agents/openai.yaml` 的 `allow_implicit_invocation: false` 且 `short_description` 为 1–64 字符。
3. **Gate 3 — 资产完备与许可卫生**：`oq-mode/SKILL.md <= 4000` 字符；≥14 条 principles、≥16 套 playbooks、7 份模板、`worker.md`、`LICENSE`、202 项 `assets/catalog.json`、6–12 张精选 `domains/` 避坑卡（禁止打包 GPL `mitiq-error-mitigation.md`）、`lean-verify/assets/lean/` 4 份 Lean 4.35.0 锁定文件齐全。
4. **Gate 4 — 零越界相对链接**：所有 Markdown 相对链接必须落在当前 Skill 目录内且目标存在。
5. **Gate 5 — 零旧宿主引用泄露**：禁止出现 `mcp__*`、`find_openquantum_skills`、`Harness MCP Client` 等宿主专属或遗留标识符。
6. **Gate 6 — 零外部运行依赖与通知完备**：`oq-mode/scripts/oq.mjs` 仅引用 `node:*` 内置模块；`release.json` 含 `sourceRef`；`THIRD_PARTY_NOTICES.md` 覆盖全部打包依赖与 `quantum-ground-state` 声明。
7. **Gate 7 — 脱离仓库 `/tmp` 隔离冒烟实测**：将 `oq-mode` 复制到临时目录脱离仓库与 `node_modules`，实测 202 项目录、双语搜索、`not_bundled`/`not_prepared` 诚实状态、`qgs` 正常与低预算失败复核、零 Python `density-matrix` 正负例、篡改请求检测、只读复核与云提交退出码 `4`。

本地完整验证命令：

```bash
npm run skill-suite:build
npm run skill-suite:check
npm run skill-suite:test
npm run check
```

---

## 相关文档

- [ADR-004：跨宿主纯 Agent Skills 套件](../architecture/ADR-004-RUNTIME-AGNOSTIC-SKILL-SUITE.md)
- [OpenQuantum 文档与架构总入口](../README.md)
- [Codex 插件说明（MCP 与设置页形态）](CODEX_PLUGIN.md)
- [Desktop 按需准备与宿主架构](DESKTOP_PREPARATION.md)
- [全项目架构图与运行流程](../architecture/PROJECT_ARCHITECTURE.md)
