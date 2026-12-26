# OpenQuantum 文档与架构入口

这是 OpenQuantum 文档的唯一总入口。第一次接触项目时先读本页；根据任务再进入详细契约、实现地图或审计证据，
不需要从头通读所有架构文件。

## 先记住三个结论

1. **一份共享 OpenQuantum 科研核心，支撑两种统一交付形态（并保留既有 Codex MCP 插件）。**
   - **独立插件层（Standalone Skill Suite & CLI）**：构建为 9 个显式顶层 Skill（`oq-mode`、`grill`、`madscientists`、`lean-verify`、`literature-check`、`scooped`、`oldschool`、`reviewer2`、`oq-setup`）与零运行依赖单文件 `oq.mjs`（202 项结构化目录、隔离环境准备与 4 项独立复核器），可直接安装到 Codex、Claude Code、OpenCode、Antigravity、Cursor，零默认上下文开销、零常驻进程。详见 [独立纯 Skill 套件与 CLI](integrations/SKILL_SUITE_AND_CLI.md) 与 [ADR-004](architecture/ADR-004-RUNTIME-AGNOSTIC-SKILL-SUITE.md)。
   - **完整科研智能体（DeepSeek Harness Desktop / Web Host）**：基于 DeepSeek Harness 的独立桌面与 Web 工作台，拥有原生 UI、Session / Turn / Goal / Job 运行时、完整文件沙箱与 L3 可回放结果物化及验收。
   - 维护顺序固定为：**共享插件核心 → 宿主适配（Skill Suite / DSH / Codex）→ 品牌/UI**。各外部宿主拥有会话、模型、权限与执行循环；OpenQuantum 不新增通用 Agent Runtime。
2. **Agent 唯一直接调用的执行原语是 Tool（或在独立套件中为显式 CLI `oq.mjs`）。** Skill 提供工作方法；原生 Tool Plugin 或 Harness MCP Client 把 Tool 注册进 Registry；MCP Server 只是 Tool 的进程外或远程提供方式；独立套件则通过单文件 `oq.mjs` 脱离 MCP 与特定 Runtime 执行确定性任务。
3. **运行完成不等于科学验收通过。** Tool 产生 facts，Materializer 形成可重读证据，Validator 产生
   observations，Acceptance Profile 定义规则，只有 central Acceptance Builder 推导 Acceptance。独立 CLI 复核仅提供独立观测并恒定标记 `scientificAcceptance: "not_evaluated"`。

界面与文档语言：恢复后的桌面暂支持原生中英文，保留 10 种语言的 README 与译文；当前可选语言、学习通同步及回退范围见[多语言说明](../runtime/openquantum/web-locales/README.md)。

## 架构总览

用户确认的[全项目架构图与运行流程](architecture/PROJECT_ARCHITECTURE.md)覆盖共享插件、DSH/Codex 适配、
设置与环境、品牌 UI、打包及科学验收；后续维护约束见根目录 [AGENTS.md](../AGENTS.md#已确认的架构图与维护约束)。
涉及异步操作、取消或恢复时，查阅[状态协议清单](architecture/STATE_LIFECYCLES.md)中的归属、不变量和验证入口。

```mermaid
flowchart TB
  S[共享 OpenQuantum 科研核心<br/>能力策略 · Skills · Tool 实现 · 独立校验器 · 科学合同]
  U[独立纯 Skill 套件 & CLI<br/>9 显式 Skill · oq.mjs · 202 目录 · 4 独立复核器]
  D[DSH Adapter<br/>原生注册 · 权限/凭据 · 生命周期 · L3 验收]
  C[Codex MCP Adapter<br/>Skill 投影 · MCP · 宿主设置]
  U -->|依赖| S
  D -->|依赖| S
  C -->|依赖| S
  H[外部多宿主<br/>Codex / Claude Code / OpenCode / Antigravity / Cursor] --> U
  B[OpenQuantum Desktop / Web<br/>DeepSeek Harness 完整科研智能体] --> D
  P[Codex MCP 插件<br/>共享品牌 · 图形化设置与结果展示] --> C
```

图中箭头表示代码依赖，不表示请求流水线。共享核心不能反向依赖适配器或 UI。

跨宿主独立纯 Skill 套件与 `oq.mjs` CLI 见 [独立纯 Skill 套件与 CLI](integrations/SKILL_SUITE_AND_CLI.md) 与 [ADR-004](architecture/ADR-004-RUNTIME-AGNOSTIC-SKILL-SUITE.md)。
Codex MCP 插件的目录、打包和设置边界见 [Codex 插件](integrations/CODEX_PLUGIN.md)。下方 Harness Runtime、
Agent Preset 和事件日志的详细结构描述 DeepSeek Harness Desktop / Web 完整科研智能体；独立 Skill 套件与 Codex 插件不复制这些运行时对象。
Desktop 的原生插件、共享准备流程和资源所有权见 [Desktop 按需准备](integrations/DESKTOP_PREPARATION.md)。

OpenQuantum 的产品核心对象是 **Capability**：用户能够理解的一项有界量子科研能力。Capability 按实际需要
组合 Skill、Tool Provider、科学验证和证据，不会自动创造新的 Runtime 对象。

### 两个正交视角

“四层架构”在本项目中应理解为四个**职责面**，不是 `UI → Harness → 量子扩展 → Model` 的线性调用流水线：

| 职责面 | 拥有什么 | 不拥有什么 |
| --- | --- | --- |
| UI | 展示、输入、用户意图、只读投影 | Session 状态机、模型直连、量子算法、科学判定 |
| Harness | Session、Agent、Registry、Tool 调度、权限、沙箱、事件与持久化 | OpenQuantum 私有量子规则 |
| 量子扩展 | Skill、Tool implementation、可选 Validator 与科研合同 | 第二套 Agent loop、Session 或 Tool Registry |
| Model | Provider Route、协议适配、模型能力、凭据引用 | 量子科学规则、最终 Acceptance |

DeepSeek Harness 的“一切皆 Plugin”是另一个视角：凡是进入 DSH Runtime 的可组合模块，都通过
**Cordis Plugin** 装配、注入 Interface 并随 scope 回收。Plugin 回答“怎样进入 Runtime”；Skill、Tool、
MCP Server、Validator 等职责对象回答“负责什么”。Scientific Validator 和领域算法可以只是 Plugin 内部的
普通模块，不需要为了形式统一而各自成为 Plugin。

```mermaid
flowchart LR
  U[用户] --> WD[Browser / Desktop Host Adapter]
  WD --> UI[Harness 原生 UI + Client Plugin]
  UI --> H[Harness Session / Agent]
  U --> MSG[消息渠道 Host Adapter]
  MSG --> H
  SP[Skill Provider Plugin] --> SR[Skill Registry]
  SR -. 工作方法 .-> H
  H --> TR[Tool Registry]
  NP[原生 Tool Provider Plugin] --> TR
  MC[Harness MCP Client Plugin] --> TR
  MS[MCP Server] --> MC
  TR --> TI[Tool implementation]
  TI --> EA[可选 External API]
  H --> MA[Model Adapter Plugin]
  MA --> MP[Model Provider API]
```

这些入口可以启动独立 Host 进程或 Session，但复用同一套 Deployment、Agent Preset、Application Interface 和
领域规则；Host Adapter 不因此成为第二套 Agent Runtime。

### 两条运行链必须分开

```text
用户运行链
User intent -> Harness Session / Agent -> Skill instructions -> Tool Registry
            -> Tool implementation -> tool/result -> Session event log

科学验收链
Tool facts -> Materializer -> materialized Artifact + provenance
                          -> Validator -> observations
Profile + observations + provenance -> central Acceptance Builder -> Acceptance Report
```

Eval 和 Benchmark 属于开发、CI 和发布证据，不进入用户运行链，也不能代替运行时 Validator。

### 不要把不同状态都叫“可用”

| 事实 | 回答的问题 | 权威来源 | 不能证明 |
| --- | --- | --- | --- |
| 配置策略 | 某个 Skill 或 MCP Server 连接是否被配置为加载？ | Agent Preset、Project Settings Interface | Plugin 已激活、Tool 已注册 |
| Runtime readiness | 当前 Host / Agent scope 中哪些 Registry 事实已被观测，哪些外部可达性已检查？ | Runtime Readiness Snapshot；必要时再增加显式外部 probe | 某次任务会成功；未检查的连接不能写成 ready |
| 执行状态 | Turn、Goal 或 Job 运行到哪里？ | Harness Session event log | 科学上正确 |
| 科学验收 | 物化证据是否满足版本化规则？ | central Acceptance Builder 生成的 Acceptance Report | Benchmark 表现或独立复现 |
| Capability maturity | 发行版具备 L0–L3 中哪一级开发证据？ | `.agents/capability-packages.yml` + conformance/eval | 当前在线 ready |
| Score / Reproduction | 固定规则评分或独立复现结果是什么？ | 对应版本化报告 | Runtime Completion 或 Scientific Acceptance |

## 新需求应该放在哪里

| 产品需求 | 首选落点 |
| --- | --- |
| 增加知识、步骤、工具选择和解释边界 | Harness 原生 `SKILL.md` |
| 让 Agent 执行一个原子动作 | Tool + Tool Provider |
| 需要独立进程、跨语言或远程部署 | MCP Server + Harness MCP Client |
| 调用厂商 SDK、量子云或数据库 | Tool implementation 内的 External API Adapter |
| 增加模型或切换模型协议 | Deployment 的 Model Provider Route |
| 独立检查科学主张 | Scientific Validator；需要最终验收时再组合 Profile、Materializer 和 central Builder |
| 增加浏览器展示或设置表单 | Harness Client Plugin；已有能力走 Harness RPC，OpenQuantum 特有设置走 Bounded Host Route → Application Interface |
| 接入 Harness hook 或宿主生命周期 | 经过审查的 Host Plugin；只有原生配置不能表达时使用 |
| 检查版本质量或性能 | Eval / Benchmark，不进入生产请求链 |

## 四条贡献路径

| 路径 | 最小组合 | 黄金样板 | 关键验证 |
| --- | --- | --- | --- |
| L0：知识与方法 | Skill | [`quantum-sdk-advisor`](../.agents/skills/quantum-sdk-advisor/SKILL.md) | `npm run capability:conformance` + 真实 `skills/list` 测试 |
| L1：Agent 执行动作 | Tool + Tool Provider；Skill 仅在确有工作流价值时增加 | [`quantum-ground-state`](../.agents/skills/quantum-ground-state/) | capability test + `npm run capability:contracts:test` + Registry 测试 |
| L2：可审计 observations | L1 + schema + Validator + eval evidence | [`platform-diagnostics`](../.agents/skills/platform-diagnostics/) | capability/eval + Validator 失败路径测试 |
| L3：可回放科学验收 | L2 + Profile + Result Package + Materializer/重读 + central Builder 接入 | [`quantum-ground-state`](../.agents/skills/quantum-ground-state/) | contract + materialization + Result Commit/Session replay 测试 |

Skill 与 Tool 在概念和发行版 policy 中都相互独立：Skill-only、Tool-only 与 Skill + Tool 都是合法组合。
只有 Skill 增加领域选择、工作步骤或解释边界时才组合，不能为了目录对称制造空 Skill。新增 Skill 文件在运行
`npm run capability:conformance` 前需要先暂存，因为该检查只审计 Git 跟踪的 Skill 发行版内容。

完整操作步骤见[参与贡献](../CONTRIBUTING.md)。

## 配置与代码权威

| 事实 | 权威位置 | 验证 |
| --- | --- | --- |
| Desktop、Codex 插件和安装器的统一产品版本 | 根 `package.json`；通过 `npm run release:version -- X.Y.Z` 更新各包与锁文件 | `npm run release:check`、CI 和打包入口 |
| 静态模型 Provider catalog | `runtime/openquantum/model-routes.cordis.yml` | Web/Desktop/ACP 组合一致性测试 + model probe |
| 用户模型 Route 覆盖 | Git 忽略的 `$DSH_HOME/settings.yaml` | Web 设置测试 + ACP 本地模型回路测试 |
| Deployment 默认模型、Agent Preset 与 Host 扩展 | `runtime/openquantum/cordis.patch.yml` | `npm run harness:config`、`npm run desktop:check` |
| OpenQuantum Agent 的 Skill/Tool Provider 组合 | `runtime/openquantum/agent-presets/openquantum/agent.cordis.yml` | Harness Registry 集成测试 |
| 发行版 Capability 与 L0–L3 证据引用 | `.agents/capability-packages.yml` | `npm run capability:conformance` |
| 独立纯 Skill 套件与单文件 CLI（9 显式 Skill + `oq.mjs`） | `src/skill-suite/`、`scripts/build-skill-suite.mjs` | `npm run skill-suite:build && npm run skill-suite:check && npm run skill-suite:test`（已纳入 `npm run check`） |
| Skill 指令与领域资源 | `.agents/skills/<id>/` | Skill discovery、capability test |
| 设置命令和状态转换 | `src/settings/server/project-settings.mjs` | project settings tests |
| 正式版本检查、缓存与提醒偏好 | `src/updates/service.mjs` | updates tests、真实 Host 与 Desktop 组合检查 |
| 设置页产品目录 | `src/settings/server/project-settings-catalog.mjs` | settings/Web tests |
| 当前 Model / Skill / Tool Registry 观测 | `src/readiness/server/runtime-readiness.mjs` | readiness/Web/真实 Harness 测试 |
| 科学合同与最终状态构建 | `.agents/skill-contracts/` + capability Profile/Validator | `npm run test:contracts` + materialization tests |
| 模型与云凭据值 | Git 忽略的 `.env` 或 Harness credential store | 显式 probe；不得进入 Git |

## 按任务阅读

### 使用 OpenQuantum

#### 核心入口与日常运维

- [项目首页](../README.md)：产品定位、已集成能力总览与快速开始。
- [能力与接口参考](CAPABILITIES.md)：按科研任务查能力，核对[内置 Skill 目录](CAPABILITIES.md#内置-skills)、[MCP 服务目录](CAPABILITIES.md#mcp-服务目录)与[原生量子 Tools](CAPABILITIES.md#原生量子-tools)。
- [任务示例与验证](EXAMPLES.md)：固定本地案例、Agent 请求、算法程序和按需选择的开发检查。
- [相近能力的选择](integrations/CAPABILITY_SELECTION.md)：算法示例与专业计算入口的选择，以及大型可选服务的工具范围。
- [独立纯 Skill 套件与 CLI](integrations/SKILL_SUITE_AND_CLI.md)：9 个显式 Skill、跨宿主安装（Codex / Claude Code / OpenCode / Antigravity / Cursor）、`oq.mjs` 命令参考与四层纠偏体系。
- [桌面测试安装包](DESKTOP_INSTALLERS.md) · [Codex 插件](integrations/CODEX_PLUGIN.md) · [部署与启动](DEPLOYMENT.md) · [版本更新](UPDATES.md)。
- [本地计算环境准备](integrations/LOCAL_ENVIRONMENTS.md) · [完整 SDK 接入与逐库审计](integrations/FULL_SDK_ACCESS.md) · [大型结果交付](integrations/SCIENCE_RESULT_DELIVERY.md)。
- [常见问题与故障排查](TROUBLESHOOTING.md)：按 UI、模型、MCP Server、凭据和 Docker 分层定位。
- [长期发展规划](roadmap/VISION.md)：平台、应用、教学与 RSI 的愿景和当前边界；与已交付功能分开阅读。
- [科研 Skill 工作流](roadmap/RESEARCH_SKILLS.md)涵盖 `scooped` 科研查新、`oldschool` 对照范文改稿与重绘、`reviewer2` 多轮模拟审稿。

#### 发行说明与变更记录

- **当前版本 `0.8.11`**：[0.8.11 统一发行说明](releases/v0.8.11.md) · [Codex 插件 0.8.11](releases/codex-v0.8.11.md) · [0.8.10 安装验收基线](releases/v0.8.10.md)。
- **全部历史版本与迁移记录**：见[发行说明与版本档案](releases/README.md)与根目录 [`CHANGELOG.md`](../CHANGELOG.md)。

#### 专题能力与生态接入

- **生态与扩展目录**：[原生 SDK 生态扩展](integrations/SDK_ECOSYSTEM_2026-10-14.md)、[国内外厂商 SDK](integrations/VENDOR_SDKS.md)、[公司与机构 SDK 补充](integrations/SDK_EXPANSION.md)、[网络、控制、光学与云 SDK 补充](integrations/SDK_GAPS.md)、[本地计算功能与资源配置](integrations/SCALABLE_BRIDGES.md)。
- **算法与参考资料**：[UnitaryLab 开源适配](integrations/UNITARYLAB_OPEN_ADAPTATION.md)（66 个原生 Skill、49 个可运行开源示例）、[量子算法参考检索](integrations/QUANTUM_PRACTICES.md)、[论文方法计算接入](integrations/PAPER_BACKED_TOOLS.md)、[候选量子库接入与科学边界](integrations/CANDIDATE_LIBRARIES.md) · [实施计划与去重决策](integrations/CANDIDATE_INTEGRATION_PLAN.md)。
- **纠错、模拟、化学与中性原子专题**：[PPVM](integrations/PPVM.md)、[SlowQuant](integrations/SLOWQUANT.md)、[TNQS](integrations/TNQS.md)、[RcmpsCore](integrations/RCMPS.md)、[Pasqal 实验工作流与 Cloud SDK](integrations/PASQAL.md)、[Bloqade Analog](integrations/BLOQADE_ANALOG.md)、[PairInteraction](integrations/PAIRINTERACTION.md)、[FatQat 量子实验](integrations/FATQAT.md)、[Mitiq 误差缓解](integrations/MITIQ.md)、[Unitary 生态计算与数据](integrations/UNITARY_ECOSYSTEM.md)、[Clifft、qBraid 与 QDMI](integrations/QUANTUM_INTEROP.md)、[电路与代数工具](integrations/UNITARY_NEXT_TOOLS.md)。
- **消息渠道与教学应用**：[消息渠道接入（CC Connect）](integrations/CC_CONNECT.md)、[量子学习通 / OpenMAIC](integrations/OPENMAIC.md)。

### 二次开发

- [参与贡献](../CONTRIBUTING.md)：L0/L1/L3 最小路径、文件清单和验证要求。
- [扩展对象模型](architecture/EXTENSION_MODEL.md)：对象职责、选择规则和禁止依赖。
- [模块地图](architecture/MODULES.md)：模块 Interface、依赖方向和代码落点。
- [仓库地图](REPOSITORY_GUIDE.md)：目录职责、配置权威和实际编排关系。
- [量子能力候选清单](ecosystem/QUANTUM_CAPABILITY_CATALOG.md) · [候选接入提案索引](ecosystem/proposals/README.md)：当前集成和历史候选规格。
- [一维热方程独立实验](../experiments/schrodingerization-heat1d/README.md)：使用开源数值库评估薛定谔化精度和成本；尚未接入产品计算 Tool。

### 架构证据与决策

- [领域语言](../CONTEXT.md)：唯一的产品与科研术语表，不放实现细节。
- [架构审计与证据基线](architecture/ARCHITECTURE_AUDIT.md)：日期化结论、证据、风险和待办。
- [扩展治理清单（2026-11-26 快照）](architecture/EXTENSION_GOVERNANCE.md)：记录 2026-11-26 成熟度与边界加固快照及 2026-09-24 历史逐项决定；当前主线为 202 个 Capability、194 个 Skill、91 个 MCP 连接与 122 个 SDK 环境，实时数量运行 `npm run governance:audit`。
- [ADR-002：Harness 原生扩展优先](architecture/ADR-002-HARNESS-NATIVE-EXTENSIONS-FIRST.md)：当前有效。
- [ADR-003：Desktop 作为 Host Adapter](architecture/ADR-003-DESKTOP-AS-HARNESS-HOST-ADAPTER.md)：当前有效。
- [ADR-004：跨宿主纯 Agent Skills 套件（OpenQuantum Skill Suite）](architecture/ADR-004-RUNTIME-AGNOSTIC-SKILL-SUITE.md)：当前有效。
- [ADR-001：知情审批默认拒绝](architecture/ADR-001-INFORMED-APPROVAL-FAIL-CLOSED.md)：历史记录，已由 Harness 原生审批机制取代，不是当前实现契约。
- [MVP 历史开发计划](roadmap/DEVELOPMENT_PLAN.md)：历史路线；当前事实以配置、测试和架构审计为准。

## 文档职责与冲突处理

不同问题使用不同权威，不把所有文档排成一条模糊的优先级：

- **当前运行事实**：实际 Cordis 配置、Harness Registry 和自动测试；
- **领域术语**：`CONTEXT.md`；
- **扩展职责与选择规则**：`EXTENSION_MODEL.md`；
- **模块 Interface 与依赖方向**：`MODULES.md`；
- **日期化健康结论与风险**：`ARCHITECTURE_AUDIT.md`；
- **难以逆转的设计取舍**：状态为“已接受”的 ADR；
- **未来计划**：Roadmap，只表示意图，不证明已经实现。

如果规范与实现不一致，应说明架构偏差及其影响，不静默选择其中一份作为一致事实。仅在完成当前任务确实需要且已有授权时修复；纯诊断只给出证据和建议。

扩展治理的当前条目见[全量治理清单](architecture/EXTENSION_GOVERNANCE.md)，使用规则见[环境准备](integrations/LOCAL_ENVIRONMENTS.md)、[相近能力选择](integrations/CAPABILITY_SELECTION.md)与[大型结果交付](integrations/SCIENCE_RESULT_DELIVERY.md)。
