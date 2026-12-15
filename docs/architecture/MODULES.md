# OpenQuantum 模块地图与演进契约

- 状态：当前模块边界
- 日期：2026-11-26
- 适用范围：新增能力、接入 SDK 或 MCP Server、修改设置、升级 Harness、增加科研验收

先读[文档与架构入口](../README.md)获得五分钟总览；本文件只负责长期模块 Interface、允许的依赖方向和
新增能力落点。

## 1. 这张地图解决什么问题

OpenQuantum 会持续增加量子算法、SDK、云后端和科研 Validator。真正需要控制的不是目录数量，而是每项变化
进入哪个业务对象、由谁拥有状态、通过什么 Interface 接入，以及不能反向依赖什么。

平台的核心模型保持不变：

> Harness 推进一次执行；Capability Package 提供领域能力；Scientific Contract 定义规则，
> central Acceptance Builder 从 Profile、observations 和 provenance 推导结论。

OpenQuantum 不创建第二套 Session、Agent loop、Tool registry 或事件日志。新增能力默认沿
“Skill 说明工作流、Tool 执行动作、可选 Validator 产生 observations”的纵向扩展。Agent Preset 组合
Skill、Tool Provider，以及确有 Harness hook 需求的 agent-scoped Host Plugin；Tool 可直接调用 Validator，或由可信 Host Plugin 通过内部 Scientific Result Adapter
把证据交给 Materializer 后调用 Validator。Harness MCP Client
是一种 Tool Provider，MCP Server 负责通过协议暴露 Tool。eval/benchmark 只属于开发证据。只有宿主层行为
无法用原生配置表达时，才增加小型 Host Plugin。

以上对象按职责划分；它们进入 DSH Runtime 时统一由 Cordis Plugin row 装配。Cordis Plugin 是依赖注入、
Interface 注册和生命周期机制，Skill、Tool、Validator 等是职责模型。技术容器统一不等于业务职责可以混合。

## 维护优先级与宿主边界

1. **共享插件优先。** `.agents/skills/`、`src/capabilities/` 和科学合同拥有领域方法、输入输出、副作用及验证规则。
   同一 Tool 在不同宿主复用同一实现；不能导入 `runtime/`、DSH/Cordis 或 Electron。
2. **适配真实宿主。** `runtime/openquantum/` 将共享内容接入 DSH；`runtime/chatgpt/` 将其接入 Codex。
   Adapter 拥有注册、协议、凭据映射、宿主生命周期和版本兼容；不复制量子算法，不伪造当前宿主未提供的能力。
3. **固定品牌与展示。** `packages/openquantum-web-branding/` 和宿主 UI Adapter 复用同一品牌资产。
   DSH 2.0.0 的装饰图标选择器集中在 `dsh-0.1.0.mjs`，由 `tapIndex` 注入；保留原 React 节点和交互。
   Codex 使用其允许的扩展面；统一品牌和信息表达不意味着重写所有宿主界面。

共享展示目录由 `src/settings/component-directory.mjs` 从能力声明与 Skill 元数据读取；中文和英文产品文案
统一存放于 `src/settings/locales/openquantum-source.json`。目录不读取 Desktop preset、用户 Home、连接地址或密钥，
也不拥有启停状态。DSH 的设置写入继续归属 Project Settings Interface，Codex 的配置归属自己的 Application Interface。

本轮不增加新的包管理层或统一 Runtime，也不改变现有产品版本同步规则。新增宿主必须先复用共享工具合同，
再提供该宿主的注册和失败路径检查；桌面升级另做 UI、配置/会话兼容和实际安装验证。
`tests/plugin-boundaries.test.mjs` 检查共享 Tool、MCP 与全部 L2/L3 科学 Validator/报告渲染器的静态模块图；`tests/component-parity.test.mjs`
验证目录内容一致，并在没有任何 DSH runtime/preset 的目录中构建。两者不替代真实宿主验收。

### 两端共用的有界 Tool 调用模块

`src/lib/tool-backend.mjs` 的 `createToolBackend` 接收已验证的目录、显式执行预算、普通连接 Adapter
与外部会话 Adapter 工厂，拥有参数和实时合同检查、调用并发、权限复查、取消与调用排空。
它不读取目录文件、不构造子进程、不访问凭据库，也不导入宿主模块；宿主仍拥有 Agent、审批、注册和科学验收。
普通 Adapter 的 `close()` 必须等待其资源释放；外部会话 Adapter 继续拥有凭据代次、持久会话与环境租约。
共享 backend 的首次 `close()` 同步拒绝新调用并取消在途调用；所有调用者复用同一关闭 Promise。
即使一处回收失败，也先等待其余在途清理，再报告失败。调用容量与清理回执由同一 Map 拥有；
完整状态归属、恢复规则和维护决定见[状态协议清单](STATE_LIFECYCLES.md)。

```mermaid
flowchart TD
  C[Codex backend 装配] --> E[共享 Tool backend]
  D[Desktop backend 装配] --> E
  P[已验证目录与显式预算] --> E
  C --> S[stdio 连接 Adapter]
  D --> N[进程内原生 Tool Adapter]
  D --> S
  E --> A[注入的连接与外部会话 Interface]
```

两端当前继续复用 `runtime/chatgpt/catalog.mjs` 的产品目录投影和 `dist/chatgpt` 的摘要目录，
保留相同的 Tool schema、能力范围及预算；这部分历史路径不是共享执行模块的反向依赖。
`runtime/chatgpt/backend.mjs` 与 `src/settings/desktop/backend.mjs` 分别装配相同共享模块，
Desktop 不再委托 Codex backend 工厂。原 `createBackend`、预算与目录读取导出仍兼容已有入口。
静态模块图检查覆盖共享 backend；行为测试同时验证取消排空和两端的 stdio/进程内差异。

## 2. 核心对象

| 核心对象 | 状态或内容 | 权威模块 | 关键不变量 |
| --- | --- | --- | --- |
| Harness Session | Turn、Step、Tool 事件、审批、取消、恢复 | DeepSeek Harness | Session event log 是执行事实唯一来源 |
| Deployment Composition | 共享模型 Route fragment、默认模型/Preset、deployment-scoped Host Plugin 与 Client Plugin | `runtime/openquantum/cordis.patch.yml` | 只组合 Host，不实现领域算法 |
| Agent Preset | persona、Skill Provider、原生 Tool Plugin、Harness MCP Client、策略与必要的 agent-scoped Host Plugin | `runtime/openquantum/agent-presets/` | 不拥有 Provider Route，不实现领域算法 |
| Model-facing Tool | 名称、schema、错误语义、副作用与执行结果 | Harness Tool Registry | Agent 唯一调用的动作；不管理 Session 或最终 Acceptance |
| Capability Package | 作用域、工作流、执行器、schema、Validator、eval | `.agents/skills/<capability-id>/` | 共置是源码 locality，不是自动运行时绑定 |
| Capability Package Policy | 发行版能力清单、L0–L3、执行与测试证据引用 | `.agents/capability-packages.yml` | 只做开发期 conformance，不参与 Harness 运行时绑定 |
| Scientific Result Package | 输入、Artifact、合同版本和摘要 | `.agents/skill-contracts/` | 必须引用真实物化字节，不能只信模型或 Tool 自报 |
| Acceptance Report | Profile、逐项 observation、来源链和最终科学状态 | `.agents/skill-contracts/` + capability Profile + central Acceptance Builder | 执行成功不等于科学验收通过 |
| Settings Projection | 当前 Skill、MCP Server 连接、启停、凭据引用、revision | `src/settings/server/project-settings.mjs` | UI 只提交意图；服务端校验并原子写入 |
| Integration Catalog Entry | 名称、来源、固定版本、安装要求、凭据说明 | `src/settings/server/project-settings-catalog.mjs` | 只描述产品目录，不保存运行状态或密钥 |
| Runtime Readiness Snapshot | 当前 Host 的 Model Route 与已挂载 Agent scope 的 Skill / Tool Registry 证据 | `src/readiness/server/runtime-readiness.mjs` | 被动观察不启动 Preset、MCP Server、Tool 或模型；未探测的外部可达性保持 `not_checked` |
| Static Model Route Catalog | Provider、模型能力、默认 Endpoint 与凭据名 | `runtime/openquantum/model-routes.cordis.yml` | Web/Desktop/ACP 共享一份静态基线；只引用环境变量名，不承载科学规则 |
| User Model Route Override | 用户在模型设置中保存的非秘密 Route 覆盖 | Git 忽略的 `$DSH_HOME/settings.yaml` | 由 Web/Desktop/ACP 共读；不进入源码或提交 |
| Eval / Benchmark Evidence | 固定案例、评分、复现和诊断报告 | capability `evals/`、`evidence/`、共享合同 | 测试证据与在线可用性证据必须区分 |

## 3. 一级模块边界

| 模块 | 对外 Interface | 负责 | 明确不负责 | 主要验证 |
| --- | --- | --- | --- | --- |
| Host Adapter | Browser / DSH Desktop / 消息渠道进入 Harness 的标准入口 | 承载原生 Web UI、窗口或渠道协议 | 装载 Harness 生命周期扩展（由 Host Plugin 负责）、Session 状态机、科学判定 | Desktop、CC Connect、Web 集成测试 |
| Harness Composition | `cordis.patch.yml`、`preset.yml`、`agent.cordis.yml` | 分别组合 Deployment 与 Agent scope 的 Provider、Skill、Tool Provider、可信 Host Plugin 和策略 | 领域算法、设置数据库、私有 Runtime | `npm run harness:config`、真实 Host 测试 |
| Native Web Extensions | Harness Client Plugin、Slot、Settings route | 品牌、设置表单、科研结果只读展示 | 直接调用 Model Provider、MCP Server、External API 或 Validator；保存第二份 Session | Web branding/capabilities 测试 |
| Project Settings Interface | `readProjectSettings`、`executeProjectSettingsCommand` | 校验命令、MCP setup/凭据门控、revision CAS、路径约束、原子文件写入 | HTTP 边界、MCP 产品目录、真实凭据值、调用 MCP-exposed Tool | project-settings 与 web-capabilities 测试 |
| Runtime Readiness Interface | `readRuntimeReadiness()` | 汇聚已有 Preset mount 和 Model / Skill / Tool Registry 的只读 observations，统一超时、状态与最小投影 | 配置写入、主动挂载、MCP 连接或 External API 探测、执行 Tool、调用模型 | readiness unit、Web route、真实 Harness Registry 测试 |
| Integration Catalog | `mcpCatalogEntry`、`mcpCredentialCatalogEntry` | MCP Server 连接与凭据的产品元数据、固定来源 | 配置事务、启停状态、密钥值 | 通过 Settings 投影和 setup 测试 |
| Capability Package | 原生 `SKILL.md`；独立 Tool Provider；可选 Validator 与 Acceptance Profile | 一个有界领域问题的工作流、确定性执行和科学规则 | 自动绑定内部模块、Harness 生命周期、Provider 鉴权 | package 内 unit、MCP contract 与 eval 测试 |
| Capability Conformance | `auditCapabilityPackages({ projectRoot })` | 以 `scope=static-declaration` 验证 Git 跟踪的 Skill、Tool contract、Agent Preset Provider/activation 声明、合同检查入口、科学合同、依赖锁和 L3 物化证据文件 | 执行 check、证明 Provider 当前已启用或 ready、动态查询 MCP Tool 清单、替代 Validator | `npm run capability:conformance` 与失败关闭测试 |
| Scientific Contracts | `.agents/skill-contracts/index.mjs` | Result、Acceptance、Score、Reproduction 的共享 schema 与构建规则 | 具体量子算法、Session 持久化、UI | contract/profile/report 测试 |
| Scientific Result Materialization | `defineScientificResultMaterializer(definition)` | 按有效 Session 沙箱统一完成 workspace 路径约束、原子写入、真实字节重读与 digest 校验；将结构化证据交给 Validator 和 central Acceptance Builder，并可输出确定性可读报告 | 领域数值计算、产生 observation、Harness 生命周期 | 各 L3 materialization 与篡改/沙箱测试 |
| Scientific Result Adapter Registry（Host Plugin 内部） | `scientificResultAdapter(toolName)` | 将受支持 Tool 映射到领域投影、Materializer、受限 Host 参考执行器、Validator 与 Artifact 类型 | 拥有 `tools/post-execute` hook、自动发现任意 Skill、注册 Tool 或创造 Runtime | projection 与全部 L3 Harness 重放测试 |
| Scientific Validation | capability Validator + Acceptance Profile + central Acceptance Builder | Validator 从结构化证据产生 observations；Profile 定义规则；Builder 唯一地推导 Acceptance | 读写文件、调用模型、拥有 Session 或用 eval 代替运行时证据 | validator/profile/contract 测试 |
| Model Routes | Harness `llm.models` / Provider adapter | 模型目录、协议适配、超时和凭据引用 | 量子数值计算、科学结论 | model probe、真实 Tool Calling E2E |
| Evidence & Diagnostics | 版本化 eval、benchmark、诊断 JSON 和发布证据 | 检测开发回归和当前连接状态 | 运行时科学判定、用历史 PASS 代替当前在线检查 | package eval、benchmark、platform diagnostics tests |

`Project Settings Interface` 与 `Integration Catalog` 已刻意拆开。新增一个 MCP Server 连接的名称、版本和文档不应触碰
文件锁、路径安全和 CAS 规则；调整设置事务也不应修改所有集成条目。

截至 2026-11-26，已有 11 项 L3 能力（12 个物化 Tool：QGS、量子信息审计、QCEC、QEC 存储、Hamiltonian 模拟、QPanda QUBO 建模/求解、LDPC 解码、PyZX、Symmer、PauLie、Graphix）通过内部 Scientific Result Adapter 接入。可信 Host Plugin
连接原生 Tool 与 Session 生命周期，按真实结果事件绑定来源并回填展示；Registry 只登记明确支持的 Tool，并通过统一的 `full` 沙箱执行器约束宿主侧独立参考子进程。
通用 Materializer 隐藏 workspace 写入和
字节重读，领域 Adapter 只拥有输入规范化、Artifact 形态与 Validator 映射。这不是可独立安装的
Tool Provider，也不是根据 Skill 自动执行任意代码的 Capability Runtime。

## 4. 依赖方向

```text
Browser / Desktop / Message Channel
  -> Harness native UI and transport
     -> Harness Session / Agent / Tool / Skill / Model registries
        -> Agent Preset
           -> Capability SKILL.md (instructions only)
           -> Harness-native Tool Provider
           -> Harness MCP Client -> MCP Server -> MCP-exposed Tool
                                      -> domain code / optional External API
           -> Tool result -> trusted Host Plugin hook
                          -> internal Scientific Result Adapter
                          -> Materializer -> Harness workspace + reread evidence
                                          -> Scientific Validator -> observations

capability Acceptance Profile ----------------\
observations -----------------------------------+-> central Acceptance Builder
reread provenance -----------------------------/        -> Result Commit + native tool/result

Deployment/Home Patch
  -> Provider Route / default model / default Agent Preset
  -> deployment-scoped Host Plugin / Client Plugin

Harness Settings UI
  -> Native Web Extension route
     -> Project Settings Interface -> Integration Catalog + authoritative config
     -> Runtime Readiness Interface -> existing preset mount + Harness registries
```

禁止的反向边包括：

- UI -> Model Provider、MCP Server、External API、Validator 或 Skill 文件系统；
- Skill -> UI 或 Provider 凭据；
- Capability Package -> Project Settings；
- Integration Catalog -> 设置文件写入；
- Validator -> Session 生命周期或最终 UI 状态；
- Model 输出 -> 科学通过状态；
- OpenQuantum 任意模块 -> `node_modules` 内 Harness 私有实现修改。

## 5. Capability Package 的标准形态

一个能力包按真实需要逐层增加文件，不要求为了目录整齐创建空模块：

```text
.agents/skills/<capability-id>/
├── SKILL.md                    # 必需：作用域、工作流、工具选择和禁用范围
├── agents/openai.yaml          # 可选：其他 Agent/Codex 的 UI 元数据
├── references/                # 可选：领域约定、公式和来源
├── inputs/                     # 有结构化输入时增加
├── modeling/ 或 scripts/       # 确定性领域模型；不含 Harness 状态
├── mcp/                        # Tool 需要独立进程、跨语言或远程边界时增加；Client 在 Agent Preset 声明
├── validators/                # 有可强制主张时增加
├── acceptance-profiles/       # 需要中央验收时增加
├── reproduction-profiles/     # 需要独立复现时增加
├── artifacts/                 # 结构化科研产物 schema
├── evals/                     # 固定正例、边界、失败和篡改案例
├── test/                      # 单元与 MCP Server Tool 合同测试
├── capability.yaml            # 进入审计/验收层时增加的仓库科学元数据
└── pyproject.toml / uv.lock    # 使用 Python 时固定依赖
```

### 开发成熟度，不是运行时状态

| 等级 | 最小证据 | 可以对外声称 |
| --- | --- | --- |
| L0 工作流 | `SKILL.md` + 作用域边界 | 能指导模型选择方法，不能声称已执行 |
| L1 执行接入 | Preset 声明的 Tool Provider + Tool 合同与检查入口；Skill 可选 | 有明确执行入口；实际可用性另由运行时证据确认，不等于科学验收 |
| L2 可审计 | L1 + schema + 独立 Validator + eval evidence | 能输出可复核 observation；仍需明确证据作用域 |
| L3 可物化验收 | L2 + Profile + Result Package + Harness 物化/重读 + Result Commit | 能基于物化证据给出版本化 Acceptance |

这个等级只用于规划开发和 README 用词，不进入 Harness Session 状态机，也不能由模型自行提升。
L1 表示实现与合同证据达到可执行成熟度，不表示 Provider 在当前操作系统、环境变量或
用户设置下已启用，也不表示依赖和外部后端当前 ready。

发行版能力的等级和证据引用只在 `.agents/capability-packages.yml` 声明。`mcpServers` 为每个
Server 显式列出 package entrypoint、MCP-exposed Tool、启用方式、合同检查入口、最大副作用及其证据来源；`nativeTools` 列出 Tool、它的
原生 Tool Plugin、启用方式、合同检查入口、最大副作用和证据来源。Runner 不是 Agent 执行入口，eval runner 只能作为
`checks` 证据。Conformance report 的作用域固定为 `static-declaration`：只读检查通过 Git 跟踪的
`SKILL.md` 确认知识内容覆盖，并反向核对所有 Preset MCP 连接（含关闭项和 group），防止遗漏或多个合同归属；
通过真实 Cordis Agent Preset 确认 Provider 与 activation 声明；L2/L3 继续调用共享合同的
`loadCapability`，不复制科学 schema。用户本地创建或 Git 忽略的外部 Skill 不会被误当成发行版能力。
默认离线 CI 通过 `npm run capability:contracts:test` 从 policy 自动收集 package MCP 与 native Tool 的
`contractCheck`，新增能力不再需要同步维护第二份测试命令清单；外部上游 probe 仍保持显式运行。

当前参考（实时统计以 `npm run governance:audit` 为准；当前 202 项为 `L0=103, L1=87, L2=1, L3=11`）：

| 能力 | 当前等级 | 说明 |
| --- | --- | --- |
| `quantum-sdk-advisor` | L0 | 选型工作流，不执行付费或真实硬件操作 |
| `qiskit-circuit-workbench` | L1 | 使用独立声明的 Qiskit Harness MCP Client 和显式 Tool contract |
| `qiskit-ibm-runtime`、`qiskit-ibm-transpiler`、`qiskit-gym`、`qpanda-runtime`、`quantum-hardware` | L1 执行接入 | Tool-only 合同覆盖；全部默认关闭，只有固定源码及副作用审查，在线握手与正式启用证据另验 |
| `fieldqkit-hardware`、`tyxonq-workbench`、`qmclaw-workbench` | L1 | 有界本地/只读执行与合同测试；`tyxonq-workbench` 为 opt-in，`qmclaw-workbench` 只产生合成实验数据；不宣称最终科学验收 |
| `platform-diagnostics` | L2 | 报告 schema、固定检查和独立 Validator |
| `quantum-ground-state`、`quantum-information-audit`、`quantum-circuit-verification` | L3 | 独立重算/受限参考、Profile/eval，并经 DSH Harness 物化、真实字节重读、中央验收与重启回放 |
| `qec-memory-experiment`、`hamiltonian-simulation`、`qpanda-qubo`、`ldpc-decoding`、`pyzx-optimization`、`symmer-tapering`、`paulie-algebra`、`graphix-mbqc` | L3 | 版本化 Acceptance Profile、物化字节复核、确定性可读报告、受限 Host 参考（适用项）与 DSH Harness 重启回放；Codex 继续保留执行期独立 observations（`provenance.complete=not_checked`） |

## 6. 常见需求的落点

| 需求 | 首选落点 | 需要同时修改 |
| --- | --- | --- |
| 新增算法知识/步骤 | 新 Capability `SKILL.md` | 触发边界、负例、Skill discovery 测试 |
| 新增本地 SDK 能力 | 先定义 Tool surface，再选择原生 Tool Plugin，或由 MCP Server 暴露并经 Harness MCP Client 注册 | Agent Preset 注册、依赖锁、Tool contract test |
| 新增云后端 | 先定义 Tool + External API Adapter；仅在需要进程/远程边界时增加 MCP Server | Integration Catalog、credential reference、默认关闭、审批/成本说明、setup probe |
| 新增模型 | Deployment/Home Patch 或 Harness Models settings 中的 Provider Route | catalog、协议、凭据引用与 model probe |
| 增加科学判定 | capability Validator + Acceptance Profile + central Acceptance Builder | schema、篡改测试、共享合同；不能只改 Prompt |
| 需要刷新后展示科研验收 | 可信 Host Plugin 内的 Scientific Result Adapter + Materializer | Plugin 拥有 hook；Materializer 物化/重读；Adapter 只做 capability 映射；增加 Result Commit 与 Session 回放测试 |
| 新增设置字段 | Project Settings Interface | revision/校验测试和 Web Plugin 调用；不在 UI 复制规则 |
| 升级 Harness | lockfile + composition adapter | config、Host、Skill、Harness MCP Client、MCP Server、UI、Desktop、真实模型分层验证 |
| 增加品牌或只读卡片 | Native Web Extension | 不引入业务状态或直接执行路径 |

新增或提升发行版 Capability 时还必须更新 `.agents/capability-packages.yml`；声明的等级高于实际证据、
仓库新增已跟踪 Skill 却未登记、Provider 未在 Agent Preset 声明、activation 不一致、合同检查入口缺失、
Python 未锁依赖或 v1.1 digest 漂移都会让检查失败。

## 7. 何时才新增抽象

满足以下条件之一才增加共享 Interface：

1. 两个已实现能力需要同一种变化点；
2. 一个不可破坏的业务规则需要集中强制；
3. 上游 Harness 变更需要用小 Adapter 隔离；
4. 同类测试已重复且重复来自同一领域模型。

多条 L3 能力纵切（当前 11 项 L3 / 12 个物化 Tool）已经证明以下共同需求，并已据此提取：

- Tool 识别与 capability adapter registry；
- Artifact 类型与 bounded projection Interface；
- workspace 物化、真实字节重读、Profile 和 Validator 调用合同；
- 失败时保持原生 Tool 结果但禁止伪造 Acceptance 的规则。

继续延后的是自动发现任意 Skill、任意 Artifact 编排和通用 Capability Runtime；只有在出现新的真实变化点时，
才继续扩大 Adapter Interface。

## 8. 持续开发检查表

每项能力合并前至少回答：

1. 业务问题与支持边界是什么？
2. Agent 实际调用哪个 Tool，它由原生 Tool Plugin 注册，还是由 MCP Server 暴露并经 Harness MCP Client 注册？
3. 连接 MCP Server 的 Harness MCP Client 是否在 Agent Preset 独立声明，而不是被误认为由 Skill 自动启动？
4. External API 是否只位于 Tool implementation 后，并有凭据、数据外发和副作用约束？
5. 哪些事实由 Tool 产生，哪些 observations 由 Validator 独立重算？
6. 最终状态属于 Harness 执行，还是由 capability Acceptance Profile 定义规则、central Acceptance Builder 推导的科学验收？
7. 配置、凭据、阈值和来源各自的唯一权威在哪里？
8. 是否有正常、边界、失败、篡改和无凭据路径？
9. 是否需要真实 Provider/硬件证据；若未运行，是否明确写成 `not_checked`？
10. 这次变化是否引入反向依赖或让 UI/Prompt 承担了业务规则？

Skill、Tool、MCP Server、Harness MCP Client、External API 等对象的严格定义见 [扩展对象模型](EXTENSION_MODEL.md)，架构基线和当前审计结论见
[架构审计](ARCHITECTURE_AUDIT.md)，实际目录与配置权威见[仓库地图](../REPOSITORY_GUIDE.md)。
