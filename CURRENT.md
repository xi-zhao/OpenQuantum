# OpenQuantum 当前交接

核验日期为 2026-12-11。接手时用 Git 核对分支，用 `npm run governance:audit` 读取当前工作树的静态声明。
Harness 执行事实取自 Session event log，单次科学验收取自 Acceptance Report。早期迁移与安装记录见[交接历史](docs/handoff/HISTORY.md)，架构导航见[文档总入口](docs/README.md)。

## 当前基线

- **远端主线**。核验时 `origin/main` 指向 `feb11c75`，源码版本为 `0.8.11`。
  - 在 `v0.8.11` 之后陆续合入 [PR #75](https://github.com/xi-zhao/OpenQuantum/pull/75)（IBM Runtime RZZ 兼容补丁）、
    [PR #77](https://github.com/xi-zhao/OpenQuantum/pull/77)（README 首屏与宣传资料重构）、
    [PR #79](https://github.com/xi-zhao/OpenQuantum/pull/79)（MWPF 超图译码）、
    [PR #80](https://github.com/xi-zhao/OpenQuantum/pull/80)（tropidist 纠错距离界）、
    [PR #81](https://github.com/xi-zhao/OpenQuantum/pull/81)（ST-GRAPE 多误差源脉冲控制）、
    [PR #82](https://github.com/xi-zhao/OpenQuantum/pull/82)（PyZX 0.10.8 升级与正确性回归）、
    [PR #84](https://github.com/xi-zhao/OpenQuantum/pull/84)（PPVM 丢失/泄漏模拟）、
    [PR #85](https://github.com/xi-zhao/OpenQuantum/pull/85)（CI 数值回归退出码守卫）、
    [PR #87](https://github.com/xi-zhao/OpenQuantum/pull/87)（`ws 8.23.0` 传输升级）、
    [PR #88](https://github.com/xi-zhao/OpenQuantum/pull/88)（Braket 受控门本地噪声验证）和
    [PR #89](https://github.com/xi-zhao/OpenQuantum/pull/89)（设置页按环境报告 SDK 实际版本）。
  - 此后合入仓库治理与科学验收、已知擦除恢复、Codex 构建隔离与 Desktop 关闭排空、十种语言 README 更新，以及经符号链接启动 benchmark 的 CLI 修复。[PR #93](https://github.com/xi-zhao/OpenQuantum/pull/93)、[PR #92](https://github.com/xi-zhao/OpenQuantum/pull/92)、[PR #86](https://github.com/xi-zhao/OpenQuantum/pull/86)、[PR #94](https://github.com/xi-zhao/OpenQuantum/pull/94)、[PR #97](https://github.com/xi-zhao/OpenQuantum/pull/97)。
- **本地联合治理基线**。Wave B 在 `8dbc8528` 合入 Quantum Metal 版图工作流，在 `13dfbc2d` 合入 Visual Polish 的 README 图版、官网与共享设置页。后续 `4c3360e7` 归档旧媒体，`e266fced` 隔离 macOS 浏览器测试的钥匙串。D1、D2 合流后为 `a1cde693`。[Quantum Metal PR #95](https://github.com/xi-zhao/OpenQuantum/pull/95)、[素材归档记录](docs/communications/README.md)。
- **本地源码目录**。`npm run governance:audit` 在 `a1cde693` 报告 **203 个 Capability**（L0=104、L1=85、L2=3、L3=11）、**195 个内置 Skill**（182 个可自动选择、13 个手动索引）、**91 个 MCP 连接**（64 个常开、2 个按条件开启、25 个按需启用）、**123 个 SDK/源码环境**。原生量子 Tool 有 5 个。[能力策略](.agents/capability-packages.yml)、[能力目录](docs/CAPABILITIES.md)、[SDK 清单](docs/integrations/SDK_INVENTORY.md)。
- **三项 L2**。除平台诊断外，qBraid 独立检查双向 OpenQASM 2 导出，并在最多 6 个量子位上复核全局相位无关的酉等价性。Dynamiqs 用独立的 4×4 Liouvillian 复核受驱耗散单量子位的人口轨迹和末态人口对驱动的梯度。[qBraid 案例](.agents/skills/qbraid-conversion/evals/README.md)、[Dynamiqs 数值记录](.agents/skills/dynamiqs-dynamics/evals/README.md)。

## 发行与安装验收

- **2026-11-09 · 0.8.11 发行**。两个发行标签指向 `5f6f0114`，当时的安装包包含 189 个 Skill、117 个环境与 3 项 DSH L3。共享 backend、状态协议修复及 SlowQuant / TNQS / RcmpsCore 接入见 [0.8.11 更新说明](docs/releases/v0.8.11.md)。
  [Desktop v0.8.11](https://github.com/xi-zhao/OpenQuantum/releases/tag/v0.8.11) 与
  [Codex codex-v0.8.11](https://github.com/xi-zhao/OpenQuantum/releases/tag/codex-v0.8.11) 的公开状态、最终源码提交、包摘要和隔离宿主验收，以对应 Release 及验证附件为准；源码版本本身不代表发行完成。
  此次发行不自动替换本机安装；以下 0.8.10 记录保留为上次实际安装验收证据。
- **2026-10-30 · 0.8.10 安装验收**。当次完成本机 Desktop 与 Codex 更新，两端均来自干净源码提交 `091278a6`。
  [Desktop v0.8.10](https://github.com/xi-zhao/OpenQuantum/releases/tag/v0.8.10) 保留用于回退，
  [Codex codex-v0.8.10](https://github.com/xi-zhao/OpenQuantum/releases/tag/codex-v0.8.10) 已公开；0.8.9 历史发行保留。
  验证范围见 [Desktop 验收附件](https://github.com/xi-zhao/OpenQuantum/releases/download/v0.8.10/release-verification.json)、
  [Codex 验收附件](https://github.com/xi-zhao/OpenQuantum/releases/download/codex-v0.8.10/release-validation.json) 和
  [0.8.10 发布记录](docs/releases/v0.8.10.md)。Desktop 继续固定 DSH Desktop `2.0.0` / Harness `0.1.0-rc.6`（V0 会话），
  Mac 包仍为 ad-hoc 签名，未做 Apple 公证。
- **能力与安全基础**：早期合入的 PR #35（MCP SDK 1.32.1 / KaTeX 0.18.7 / sanitize-html 2.18.1）、
  PR #39（拒绝降级与旧设置清理）、PR #40（临时凭据生命周期）与 PR #41（Host 鉴权与预算摘要）均保留在当前基线中。

## 已知缺口与治理跟进

- **科学验收**。11 项 L3 覆盖 12 个会物化证据的 Tool。DSH 的独立参考子进程要求 `enforcement: full`，沙箱缺失或降级时保留 `conditional`。各能力的 `resultRoot` 与 `replayChecks` 可逐项复核。Codex 返回执行期 observations，`provenance.complete=not_checked`。[能力策略](.agents/capability-packages.yml)、[两端验收证据矩阵](docs/integrations/CODEX_PLUGIN.md#dsh-与-codex-科学验收证据矩阵)。
- **仓库治理**。2026-12-11 的分工、共享代码依赖边界及证据保留规则见[扩展治理快照](docs/architecture/EXTENSION_GOVERNANCE.md)。归档覆盖已核验的旧媒体，仓库继续保留有引用的宣传片、图源和实验材料。[宣传素材边界](docs/communications/README.md)、[SDK 证据边界](docs/integrations/evidence/README.md)、[实验说明](experiments/README.md)。
- **在线模型**：v0.8.5 本机 Magpie 文本与 Tool Calling 验收通过；这不代表公共网关或其他 Provider 已通过在线验收。

## 动作边界

- 此页不授予模型请求、安装、硬件、发布、push 或删除权限；跨会话接手时携带仓库、分支、证据链接和原授权范围，不携带密钥。
