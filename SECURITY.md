# Security Policy

## 支持范围

OpenQuantum 目前处于预发布开发阶段。安全修复应用于 `main` 的最新版本；尚未承诺旧提交、第三方 Fork、
自定义 Skill、MCP 或 `dsh-plugin` 获得回补。

## 私密报告

请不要在公开 Issue、PR、Discussion、日志或 Artifact 中披露漏洞细节、API Key、科研数据或可用攻击载荷。

优先使用仓库 **Security → Report a vulnerability** 的 GitHub Private Vulnerability Reporting。若仓库尚未启用该功能，
可创建一个不含漏洞细节的公开 Issue，请维护者提供私密联系渠道；在获得私密渠道前不要发送复现材料。

报告建议包含：

- 影响与攻击前提；
- 受影响版本、DeepSeek Harness 版本、Skill/MCP/Plugin 版本或 commit；
- 最小复现步骤；
- 是否涉及凭证、数据外发、沙箱逃逸或供应链；
- 已知缓解措施。

## 安全范围

我们关注但不限于：

- Harness Web Host、Session/interaction、权限和沙箱绕过；
- Skill、MCP 或 `dsh-plugin` 的依赖与供应链污染；
- Tool/MCP 未经声明的网络、文件、子进程或云资源访问；
- API Key、科研输入、Artifact 或来源链泄露；
- Result/Acceptance/Score/Reproduction 状态伪造；
- 模型路由、审批、取消和恢复中的越权；
- 默认配置导致的明文外发或不安全公开监听。

纯模型回答质量问题通常不是安全漏洞；如果它能绕过强制 Validator、权限、审批或伪造可信状态，则属于安全范围。

## 扩展代码

OpenQuantum 第一版不提供远程插件市场或自动安装。仓库内 stdio MCP 和 `dsh-plugin` 都是可信宿主代码，
必须在 Fork 中显式引入、锁定依赖并接受代码审查；`SKILL.md` 也不能代替 Harness 权限、Tool 输入校验或
科学 Validator。不要把任意用户提供的 MCP command、Cordis patch 或插件包直接装入正在运行的 Harness。

维护者会尽快确认报告、评估影响并协调修复与披露时间。我们不会要求研究者公开未修复漏洞来证明有效性。

## 官方 Qiskit MCP

默认 Qiskit Circuits 与 Docs 服务通过 `uvx` 从 PyPI 获取经过版本固定的上游包。它们仍属于第三方供应链，
升级时必须审查 Qiskit 官方源码、Tool schema、依赖和网络行为，并运行显式 MCP 探针。默认离线 CI 可设置
`OPENQUANTUM_DISABLE_QISKIT_MCP=1`，但产品 preset 的正常默认值保持开启。

IBM Runtime 与 Transpiler 默认关闭。只有用户在设置中心保存 `QISKIT_IBM_TOKEN` 并显式启用后，可信的
credential Adapter 才会在 Harness 启动时把 Token 注入对应 stdio 子进程。Token 不得进入项目配置、Session、
Artifact、日志或截图；云任务可能消耗配额或产生费用，启用服务不等于授权 Agent 任意提交高成本任务。

## 社区 Quantum Hardware MCP

`Lokesh-2025/quantum-hardware-mcp` 是可选社区连接器，不属于 OpenQuantum 或 Qiskit 官方组件。它默认关闭，
且必须先通过显式命令把固定 commit 安装到被 Git 忽略的 `.openquantum/external/` 后，设置中心才允许启用。
安装器验证源码 URL、完整 commit SHA、入口文件和本地来源标记；它不会静默覆盖已有目录，也不会跟随远程
分支更新。

该 MCP 作为本地 stdio 进程运行，拥有当前 Harness 进程可见的主机权限，并可访问外部云服务、提交或取消
真实任务、消耗配额或产生费用。Harness 会安全注入必需的 IBM 凭据及可选 IonQ 凭据，并通过共享护栏
`src/lib/mcp-hardware-guard.mjs` 实施工具级与参数级限制：

- **禁止账户管理工具**：屏蔽 `setup_ibm_quantum_account_tool`、`setup_origin_quantum_account_tool`、
  `delete_saved_account_tool`、`list_saved_accounts_tool` 与 `active_account_info_tool`；凭据只能通过设置页配置。
- **参数与费用护栏**：限制单次 `shots`（≤ 20000）、`max_circuits`（≤ 60）、批量电路数（≤ 32）及嵌套秘密字段夹带；
  限制 `qiskit_gym` 模型/实验标识与端口范围，限制 `qiskit_docs` 仅访问受信任官方 HTTPS 文档域名。
- **只读保护与二次确认（Issue #57）**：DSH `credentialed-mcp-client.mjs` 对所有 `external-write` 硬件/云端操作
  在 `tools/pre-execute` 强制升级为显式确认（`ask`），并支持服务级 `readOnly: true`、全局只读开关
  `OPENQUANTUM_HARDWARE_WRITE_MODE=read-only` 以及 `quantum_hardware` 的 `readonly` 工具子集；Codex 插件默认阻止
  远程 `external-write` 硬件调用，仅在按服务显式授权（`provider.externalWrite.set`）后放行。
- **Codex/ChatGPT 插件沙箱与会话边界**：`openquantum_settings` 的所有写操作与凭据动作均须校验随设置页
  UI 资源下发的单进程 256-bit `uiSession` 令牌（并支持 `OPENQUANTUM_SETTINGS_READONLY=1` 只读开关）；
  `pasqal-cloud.mjs` 访问默认系统凭据库时锁定真实用户主目录并剥离代理/CA 覆盖；所有外部 MCP 在 Desktop
  上经进程沙箱隔离，且启动器（`process.mjs`、`launch.py`）与 `tokenEnv`/`credentialRef` 实施严格白名单和危险环境变量拦截。

启用前仍须审查固定源码、Python 依赖、Tool schema、账户配额和云端权限；生产环境应使用最小权限、预算受限且可撤销的凭据。

设置中心允许项目所有者新增自定义 MCP，但不会自动下载或信任远程配置：新服务默认关闭，HTTP URL 禁止
内嵌用户名/密码，凭据只接受 Harness reference。启用自定义 `stdio` MCP 等同于授权其程序以 Harness
进程的本地权限运行；OpenQuantum 当前不提供独立容器隔离，因此不要运行来源不明的 command、包或脚本。
