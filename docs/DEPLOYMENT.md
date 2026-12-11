# 部署与启动

OpenQuantum 第一阶段以本地工作台和单机 Docker 部署为主。它不是多租户 SaaS，也没有单独的
OpenQuantum Runtime；启动命令运行的是固定版本的 DeepSeek Harness Host，并从同一个 DSH Home 加载
OpenQuantum patch。浏览器和 Desktop 是两个启动表面，不是两套 Agent Runtime。

## 选择一种启动方式

| 场景 | 建议方式 | 需要什么 |
| --- | --- | --- |
| 第一次体验量子能力 | 零密钥本地示例 | Git、Node.js 24、uv / uvx |
| 使用完整 Web 工作台 | 本地开发启动 | Git、Node.js 24、uv / uvx、至少一个模型 Provider |
| 使用原生桌面窗口 | OpenQuantum Desktop 源码启动 | macOS / Windows、Git、Node.js 24、uv / uvx、至少一个模型 Provider |
| Linux 本机隔离试用 | Docker Compose + host network | Linux、Docker、至少一个模型 Provider |

## 方式一：零密钥验证

这一步不调用云模型或真实量子硬件，用来确认 Node、MCP SDK、Solver 和 Validator 可以正常工作。

```bash
git clone https://github.com/xi-zhao/openQuantum.git
cd openQuantum
npm ci
npm run demo:quantum-ground-state
npm run mcp:qiskit:probe
```

成功标准：基态示例输出计算结果和逐项科学检查；Qiskit 探针能够列出预期 MCP Tool。

## 方式二：本地 Web 工作台

```bash
npm run dev
```

打开 <http://127.0.0.1:3000>。首次进入后：

1. 在“设置 → 模型”中配置一个兼容的 Provider URL、模型和 API Key；
2. 保持 OpenQuantum 为默认 Agent preset；
3. 在“设置 → 量子组件”查看 Skill、MCP 和凭据状态；
4. 创建新会话并发送一个不涉及真实硬件的测试请求。

`.env` 也可以提供部署环境中的模型配置，但不是启动前提：macOS 终端使用 `cp .env.example .env`，
Windows PowerShell 使用 `Copy-Item .env.example .env`，再填写需要的值。启动器会读取这个文件，且 shell
中显式设置的环境变量优先。真实值不会写入 Git；设置中心已经保存的密钥不会回显。

### Web MCP 启动范围

`OPENQUANTUM_WEB_MCP_PROFILE` 控制 Web 启动时注册哪些 MCP 连接，适用于 `npm run dev`、`npm run harness:dev` 和 `npm run harness:config`。
默认值 `full` 沿用完整 Agent preset，默认注册 66 个连接、78 个 MCP Tool。设置为 `compact` 时注册 58 个连接、70 个 MCP Tool。两组数字均包含 `qiskit` 与 `qiskit_docs`。

`compact` 按需加载以下 8 个连接：`deepquantum_local`、`tensorcircuit_local`、`mindquantum_local`、`pyquil_local`、`spinqit_local`、`qutrunk_local`、`qcompute_local` 和 `qibo_local`。需要其中某个 SDK 的 MCP Tool 时，把对应连接名加入 `OPENQUANTUM_WEB_MCP_INCLUDE`，多个名称用逗号分隔，然后重启 Web。例如只加回 Qibo：

```bash
OPENQUANTUM_WEB_MCP_PROFILE=compact OPENQUANTUM_WEB_MCP_INCLUDE=qibo_local npm run dev
```

省略 `OPENQUANTUM_WEB_MCP_INCLUDE` 即使用精简范围。已有用户编辑的 Home preset 优先保留，启动器会提示所选范围的候选文件位置。科学计算依赖仍通过各 Skill 的准备步骤安装。

## 方式三：原生桌面工作台

以下是 Desktop 的源码构建路径。Mac Apple Silicon 的独立安装包见[安装说明](DESKTOP_INSTALLERS.md)；从源码启动时执行：

```bash
git clone https://github.com/xi-zhao/openQuantum.git
cd openQuantum
npm ci --include=dev
npm run desktop:setup
npm run desktop:verify-install
npm run desktop -- --source
```

`--source` 使用刚构建的固定版本。省略该参数时，启动器会检查并打开已经安装的原版 DSH Desktop；
本机旧客户端即使仍可打开，也不能代替本次源码构建。

`desktop:verify-install` 是无图形界面的安装检查：它验证 Desktop 与 Harness 版本、OpenQuantum 最终组合和
桌面启动器。`desktop:setup` 从固定上游源码构建桌面端并安装 Electron 原生模块，需要 Git、Node.js 24、Corepack 和系统 C++ 构建工具；首次打开可能显示上游的可选设置向导。
模型优先在“设置 → 模型”中配置；只有选择环境文件时，才需要按方式二中的系统对应命令创建 `.env`。

桌面启动器使用社区项目 [DSH Desktop](https://github.com/anywhere-labs/dsh-desktop) 的 Electron
壳承载同一个 Harness Web UI。OpenQuantum 的 Home patch 仍然组合 Provider route、默认 Agent preset、品牌、
设置、Skill、MCP 与 Validator；Desktop 只增加窗口、托盘、终端和原生通知。

Web 和 Desktop 共用 `.openquantum/dsh`。两种启动方式用于访问同一份本地配置和 Session 状态，不应同时
运行；从 Web 切换到 Desktop 前先停止 `npm run dev`。当前固定第三方 Desktop `2.0.0` 源码提交 `ee1235e1dd16`，
与 Harness `0.1.0-rc.6` 配套。不要只替换其中一个版本，也不要使用上游 `latest` 自动升级。
恢复范围和数据保护见 [2.0.7 兼容基线恢复](releases/v0.8.5.md)。

旧版继续使用原有 `settings.yaml` 和 V3 会话。已经由新版写入 V4 会话或 profile 设置的 Home 会在任何准备写入前
被拒绝；不会降写、删除会话或反向覆盖设置。请保留整个新版 Home，另设空目录供旧版使用，或选择原有未升级的 Home。
例如 `DSH_HOME=/path/to/separate-v3-home npm run desktop -- --source`；已安装客户端还须在自身的数据目录设置中选择
同一 Home。不要把 V4 日志复制进旧版目录。

不要全局安装或直接 `npx dsh-plugin-desktop`：那条上游命令使用默认 DSH Home，不会自动组合 OpenQuantum
preset、Skill、MCP 与 Validator。OpenQuantum 品牌 `.dmg` / `.exe` 安装包尚未发布。

“设置 → 版本更新”可手动检查 OpenQuantum 正式版本；默认每天自动检查，支持稍后提醒和跳过版本。
桌面端原有“检查更新”入口也使用同一通道。当前阶段提供更新说明与升级指南，
发布步骤、镜像配置和源码升级方式见[版本更新](UPDATES.md)。

无图形界面的 CI 可以运行：

```bash
npm run desktop:verify-install
```

这个检查会在 macOS 和 Windows CI 中从 `npm ci`、`desktop:setup` 开始执行，验证版本锁、最终 Cordis 组合和启动器版本，
不会打开 Electron 窗口。

## 方式四：Docker Compose

这个方式仅支持 Linux 主机上的本机隔离运行。DeepSeek Harness 有意拒绝监听 `0.0.0.0`，避免把具备代码
执行能力的 Host 暴露到网络；Compose 因此使用 host network，同时 Harness 仍只监听 `127.0.0.1`。

```bash
cp .env.example .env
docker compose up --build
```

首次访问时，打开容器启动日志中带登录令牌的地址，Harness 会设置浏览器 Cookie 并跳转到
<http://127.0.0.1:3000>。当前不支持通过 Docker 端口映射对外提供服务，也不支持用 `PORT` 修改这个
入口。macOS 和 Windows 用户请使用前面的桌面客户端或本地 Web 启动方式。

Docker 健康检查确认首页返回 Harness 预期的 `401` 登录提示；匿名请求因此不会被误判为启动失败。
CI 等待容器变为 `healthy` 后，再通过启动令牌换取 Cookie，检查 OpenQuantum 页面和 Harness RPC。
这些检查不调用外部模型，也不代表科研能力或真实硬件已经通过验收。

Compose 使用两个命名卷：

- `openquantum-state`：Harness 本地状态与凭据；
- `openquantum-results`：科研结果，挂载到 `/research`，与 `/workspace` 中的程序及环境分开。

Compose 将未指定工作区的会话写入根设为 `/research`。创建会话时选择 `/research` 或它的子目录；
已有会话若记录了 `/workspace`，请新建研究会话并选择独立目录，保留原会话记录。

重建容器不会自动删除卷。备份、迁移或删除卷前，应先停止服务并确认其中是否包含仍需保留的会话、凭据和结果。

## 科学计算执行边界

DSH 的 Web、Desktop 和 ACP 共用部署级执行保护。受限会话的可写目录（包括宿主授予的临时目录）
不得覆盖 OpenQuantum 程序、投影的 DSH Home、解释器或准备好的环境；也不能把这些目录的子目录
作为研究工作区。检查解析符号链接，并在每次 Tool 执行前重新检查，包括 shell、文件工具和其他 preset。
从源码运行时，选择仓库外的研究目录；`OPENQUANTUM_WORKSPACE_ROOT` 可设置未指定 cwd 时的回退目录。

内置科学 MCP 复用 Harness 的进程沙箱，只允许写入 `workspace-write` 已允许的临时区。
Python、Julia 等后代进程继承同一限制；QCEC 输入文件、Guppy 编译产物等临时文件仍可使用。
每条连接拥有临时缓存，关闭连接后清理；最终结果继续由宿主按当前会话权限保存。
只读会话不调用需要临时写入的科学 MCP。服务凭据在确认隔离可用后才注入；未找到可用隔离器，或
隔离器只报告部分文件写入约束时，拒绝启动，不退回普通进程。当前 Windows 后端报告部分约束，
因此这些科学 MCP 不启动；其他原生能力和只读发现仍保留。

这些约束属于 DSH 适配器，不表示 MCP 协议本身提供沙箱。Codex 使用自身的宿主权限边界；
从终端直接启动科学 Server 仍属于受信任程序执行。这里约束的是文件写入，未新增文件读取或网络隔离，
也不把本地单用户部署扩展为多租户安全环境。完整权限会话仍按用户已有授权执行。

## 可选：接入消息平台

本地安装可以通过 CC Connect 把 OpenQuantum 接入飞书、钉钉、企业微信、Slack、Telegram、Discord、QQ 和微信等平台。CC Connect 只负责消息收发；Agent、Session、权限、Skill、MCP 和科学 Validator 仍由 DeepSeek Harness / OpenQuantum 负责。

```bash
npm run cc-connect:setup
npm run cc-connect:feishu
npm run cc-connect:start
```

保持消息服务运行，然后在另一个终端打开本地管理后台：

```bash
npm run cc-connect:web
```

第一项消息平台必须在启动前配置；上面的飞书命令使用 CC Connect 官方二维码/凭据流程，微信可改用 `npm run cc-connect:weixin`。服务启动后，可以在管理后台继续管理平台和 Bot 凭据。OpenQuantum 设置中心的“消息渠道”页面可以查看初始化、运行和已配置平台状态。当前集成面向本地部署；Docker Compose 尚未把 CC Connect 作为常驻服务编排。完整边界和故障判断见[消息渠道接入](integrations/CC_CONNECT.md)。

## 可选量子云能力

无凭据、无硬件副作用的 Qiskit Circuits、Qiskit Docs 和本地量子能力可以默认启用。IBM Runtime、IBM
Transpiler、Quantum Hardware MCP 等云端能力保持关闭，直到用户：

1. 在设置中心保存所需凭据；
2. 阅读对应网络、费用和数据外发说明；
3. 主动启用 MCP；
4. 重启 OpenQuantum 使 Agent preset 使用新配置。

不要把 API Key 写进 `agent.cordis.yml`、Skill、MCP 参数、日志或科研 Artifact。

## 启动前检查

```bash
node --version
uvx --version
npm run harness:config
npm run check
```

`npm run check` 是离线质量门槛，不证明云模型或真实量子硬件可用。配置模型后，再运行：

```bash
npm run models:probe -- --provider openquantum-public
npm run e2e:quantum-harness -- --provider openquantum-public
```

在线探针可能访问外部服务。运行前确认 Provider、费用和数据策略。

## 当前部署边界

- 适合本地研发、团队内试用和单机容器部署；
- Desktop 是本地单用户宿主，不是远程访问或多租户隔离层；
- 未提供多租户、组织权限、计费、托管数据库或高可用编排；
- 本地 MCP 和受信任插件以宿主权限运行，启用社区代码前必须审阅来源；
- DeepSeek Harness 仍处于 Developer Preview，升级版本前必须重新运行完整检查和真实 E2E。

遇到问题时按 [故障排查](TROUBLESHOOTING.md) 从运行层向外部 Provider 逐层定位。
