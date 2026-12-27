# OpenQuantum 当前交接

核验日期：2026-12-27。此页只记录当前交接状态；架构以[文档总入口](docs/README.md)为准，执行事实以 Harness
Session event log 为准，科学状态以 Acceptance Report 为准。2026-09 至 2026-10-30 的日期化记录（含 Harness 0.2.1 迁移、
0.8.5–0.8.8 独立安装包及 scalable 增量迁移）已迁至[交接历史](docs/handoff/HISTORY.md)，内容未删改。
接手时先重新查询 Git、PR 与 CI，不把本页当作实时状态。

## 当前基线

- **0.9.0 发行入口**。基于 [PR #127](https://github.com/xi-zhao/OpenQuantum/pull/127) 合入的 `0f34276e` 准备发行。见[独立 Skill 套件与 Desktop](docs/releases/v0.9.0.md)和 [Codex 插件](docs/releases/codex-v0.9.0.md)。
  下载状态、最终提交和验收记录以对应 GitHub Release 及附件为准。下方 0.8.x 记录仅供历史对照。

### 0.8.x 历史基线

- **主线源码状态（`origin/main` @ `feb11c75`，2026-11-29；源码版本 `0.8.11`）**：
  - 在 `v0.8.11` 之后陆续合入 [PR #75](https://github.com/xi-zhao/OpenQuantum/pull/75)（IBM Runtime RZZ 兼容补丁）、
    [PR #77](https://github.com/xi-zhao/OpenQuantum/pull/77)（README 首屏与宣传资料重构）、
    [PR #79](https://github.com/xi-zhao/OpenQuantum/pull/79)（MWPF 超图译码）、
    [PR #80](https://github.com/xi-zhao/OpenQuantum/pull/80)（tropidist 纠错距离界）、
    [PR #81](https://github.com/xi-zhao/OpenQuantum/pull/81)（ST-GRAPE 多误差源脉冲控制）、
    [PR #82](https://github.com/xi-zhao/OpenQuantum/pull/82)（PyZX 0.10.8 升级与正确性回归）、
    [PR #84](https://github.com/xi-zhao/OpenQuantum/pull/84)（PPVM 丢失/泄漏模拟）、
    [PR #85](https://github.com/xi-zhao/OpenQuantum/pull/85)（CI 数值回归退出码守卫）、
    [PR #87](https://github.com/xi-zhao/OpenQuantum/pull/87)（`ws 8.23.0` 传输升级）、
    [PR #88](https://github.com/xi-zhao/OpenQuantum/pull/88)（Braket 受控门本地噪声验证）、
    [PR #89](https://github.com/xi-zhao/OpenQuantum/pull/89)（设置页按环境报告 SDK 实际版本）、
    [PR #92](https://github.com/xi-zhao/OpenQuantum/pull/92)（`erasure-recovery` 擦除恢复编译）、
    [PR #93](https://github.com/xi-zhao/OpenQuantum/pull/93)（科学验收沙箱收口、扩展治理审计与安全依赖升级）及
    [PR #97](https://github.com/xi-zhao/OpenQuantum/pull/97)（链接路径入口守卫）。
  - 当前静态能力规模：**202 个 Capability**（[`.agents/capability-packages.yml`](.agents/capability-packages.yml)：`L0=103, L1=87, L2=1, L3=11`）、
    **194 个内置 Skill**（181 自动可选、13 手动分类索引）、**91 个 MCP 连接**（66 个默认开启，其中 Qiskit 两项可通过离线开关关闭；25 个按需启用）、
    **5 个原生量子 Tool**、**122 个 SDK/源码环境**。实时统计运行 `npm run governance:audit`；以上为源码静态声明，不代表新版本已发布或已全部科学验收。
- **0.8.11 发行入口**：共享 backend、状态协议修复及 SlowQuant / TNQS / RcmpsCore 接入见 [0.8.11 更新说明](docs/releases/v0.8.11.md)。
  [Desktop v0.8.11](https://github.com/xi-zhao/OpenQuantum/releases/tag/v0.8.11) 与
  [Codex codex-v0.8.11](https://github.com/xi-zhao/OpenQuantum/releases/tag/codex-v0.8.11) 的公开状态、最终源码提交、包摘要和隔离宿主验收，以对应 Release 及验证附件为准；源码版本本身不代表发行完成。
  此次发行不自动替换本机安装；以下 0.8.10 记录保留为上次实际安装验收证据。
- **0.8.10 安装验收记录**：当次完成本机 Desktop / Codex 更新；两端均来自干净源码提交 `091278a6`。
  [Desktop v0.8.10](https://github.com/xi-zhao/OpenQuantum/releases/tag/v0.8.10) 保留用于回退，
  [Codex codex-v0.8.10](https://github.com/xi-zhao/OpenQuantum/releases/tag/codex-v0.8.10) 已公开；0.8.9 历史发行保留。
  验证范围见 [Desktop 验收附件](https://github.com/xi-zhao/OpenQuantum/releases/download/v0.8.10/release-verification.json)、
  [Codex 验收附件](https://github.com/xi-zhao/OpenQuantum/releases/download/codex-v0.8.10/release-validation.json) 和
  [0.8.10 发布记录](docs/releases/v0.8.10.md)。Desktop 继续固定 DSH Desktop `2.0.0` / Harness `0.1.0-rc.6`（V0 会话），
  Mac 包仍为 ad-hoc 签名，未做 Apple 公证。
- **能力与安全基础**：早期合入的 PR #35（MCP SDK 1.32.1 / KaTeX 0.18.7 / sanitize-html 2.18.1）、
  PR #39（拒绝降级与旧设置清理）、PR #40（临时凭据生命周期）与 PR #41（Host 鉴权与预算摘要）均保留在当前基线中。

## 已知缺口与治理跟进

- **科学验收与沙箱收口**：**11 条 L3**（覆盖 12 个物化 Tool：`workspace-write`）包含 QGS、量子信息审计、QCEC 分类复核、QEC memory、Hamiltonian simulation、QPanda QUBO（建模/求解）、LDPC decoding、PyZX、Symmer、PauLie 与 Graphix（`L0=103, L1=87, L2=1, L3=11`，当前唯一 L2 为 `platform-diagnostics`）。所有 Host 侧独立科学参考子进程（含 QCEC、QEC、Hamiltonian、LDPC 与 Symmer）均统一经 `enforcement: full` 临时目录沙箱约束，沙箱不可用或降级时 fail-closed 为 `conditional`；四项新增 unitary L3 均已接入版本化 Profile、物化重读复核、确定性可读报告与实时冻结 SDK 下的完整沙箱 Harness 重启回放。[`tests/plugin-boundaries.test.mjs`](tests/plugin-boundaries.test.mjs) 现同时校验全部 L2/L3 共享 Validator 与报告渲染器模块图不反向导入宿主或 UI。Codex 侧继续保持执行期独立 observations（`provenance.complete=not_checked`），自动物化与会话验收仍未接通。
- **扩展与仓库治理**：[扩展治理清单](docs/architecture/EXTENSION_GOVERNANCE.md)新增 2026-11-26 成熟度与边界加固快照，并保留 2026-11-25、2026-11-24 与 2026-09-24 历史快照；`npm run governance:audit` 输出实时统计并检查声明内部一致性，无需随新增 Skill 改写快照。零引用的 `outputs/` 已清理并加入 `.gitignore`，[证据边界](docs/integrations/evidence/README.md)与[宣传素材边界](docs/communications/README.md)已落盘。`docs/communications/` 待迁出至外部归档后移除，`experiments/` 已逐项核查 100 个原有文件：9 个二进制均受 provenance / 文档 / 脚本引用保护，未发现可删除的零引用一次性大文件；保留边界见[实验说明](experiments/README.md)。
- **已合入主线的治理与安全加固（[PR #93](https://github.com/xi-zhao/OpenQuantum/pull/93)）**：共享凭据脱敏、Desktop 准备复用与科学桥接边界（完整文件写入沙箱）已合入 `origin/main`；Desktop 扩展复用清单包含 execution boundary，ACP 仍单独安装 guard；主线依赖已同步至 `hono 4.13.16` / `@hono/node-server 2.1.6`。源码合入不代表已发布新版本安装包或完成实际 Desktop 升级验收。
- **在线模型**：v0.8.5 本机 Magpie 文本与 Tool Calling 验收通过；这不代表公共网关或其他 Provider 已通过在线验收。

## 动作边界

- 此页不授予模型请求、安装、硬件、发布、push 或删除权限；跨会话接手时携带仓库、分支、证据链接和原授权范围，不携带密钥。
