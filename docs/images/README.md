# README 图片说明

## 2026-12 代表研究产出横幅（来自 OpenQuantum-papers）

| 图片 | 内容与来源 |
| --- | --- |
| [QwenQPU 横幅](readme/papers/qwenqpu-banner.gif) | 1440 × 440 动图（约 90 KB），原字节复制自公开仓库 `xi-zhao/OpenQuantum-papers`（`assets/qwenqpu-banner.gif`），展示四个固定权重标准 Qwen 层执行六比特态矢量模拟的线路指令、振幅地址与概率读出。 |
| [随机量子码横幅](readme/papers/random-code-banner.gif) | 1440 × 440 动图（约 125 KB），原字节复制自 `xi-zhao/OpenQuantum-papers`（`assets/random-code-banner.gif`），展示经典消息恢复与量子纠缠恢复同时收敛至同一高斯极限的解析界带。 |
| [Rydberg 链 E₇ 谱横幅](readme/papers/rydberg-e7-banner.gif) | 1440 × 440 动图（约 115 KB），原字节复制自 `xi-zhao/OpenQuantum-papers`（`assets/rydberg-e7-banner.gif`），展示 36 原子双通道探针谱与四条 E₇ 候选谱线及浅束缚态结合能分析。 |

三张动图仅作研究内容可视化索引，完整推导、数值边界与补充材料以 [xi-zhao/OpenQuantum-papers](https://github.com/xi-zhao/OpenQuantum-papers) 与 [xi-zhao/QwenQPU](https://github.com/xi-zhao/QwenQPU) 对应稿件为准，不替代同行评审。

## 2026-12-22 DSH 本地工作台与量子组件分类设置

| 图片 | 实际显示 |
| --- | --- |
| [DSH 本地科研工作台](openquantum-workbench-20261222.jpg) | 当前源码主线（`main`）中通过 `scripts/run-harness.mjs` 启动的 OpenQuantum Web 工作台实际界面：包含 OpenQuantum 品牌标志、新会话、工作区选择与默认 OpenQuantum Agent 预设，已收拢侧栏并隐藏退役入口。 |
| [量子组件分类设置](openquantum-settings-20261222.jpg) | 设置弹窗中的「量子组件 → MCP」分页：按 8 个用途分组展示 91 项 MCP 连接，支持搜索、用途筛选与状态筛选。 |

两图取自 2026-12-22 在独立隔离 `DSH_HOME` 中启动的实际本地工作台（macOS Chrome，1280 × 840 @ 2x = 2560 × 1680，简体中文浅色主题），按原始截图保存，未改字或合成，未发起模型调用或科研计算任务。

## 2026-12 6 颗开关与工作流示意动图

| 图片 | 内容与来源 |
| --- | --- |
| [6 颗开关按需展开](readme/launch-collapse-6modes.gif) | 800 × 450 示意动图（18 fps），用于 README 首屏直观展示 202 项能力目录与 122 套隔离环境折叠在 6 颗显式开关之后、默认上下文开销归零的渐进披露设计。 |
| [算验分离复核流](readme/launch-run-vs-verify.gif) | 800 × 450 示意动图，用于展示 `/oq-mode` 中 5 秒小体系锁定约定、本地台账归档与只读复核分离的工作流概念。 |
| [文献审计诚实分桶](readme/launch-literature-audit.gif) | 800 × 450 示意动图，用于展示 `/literature-check` 对合法公开全文逐句对照及对付费墙文献如实分桶的流程示意。 |

以上三张 GIF 为程序生成的概念与工作流示意动画，仅用于帮助首次接触 OpenQuantum 的读者快速理解产品结构，不构成真实运行截图、性能基准或科学验收证据。

## 2026-11-02 / 2026-12 README 动态横幅与实测卡片

| 图片 | 内容与来源 |
| --- | --- |
| [动态横幅](readme/banner-motion.webp) | 12 秒无缝循环的 animated WebP（1200 × 600，12 fps，约 2.5 MB），由 `docs/communications/video/stage.html` 逐帧渲染并在 2026-12 更新底栏为「Open-source · Local-First / 6 开关 CLI · Codex · Claude · DSH」。粒子、干涉条纹是程序生成的示意画面；文字中的两项提速与误差取自首页实测案例。 |
| [静态横幅](readme/banner.webp) | 同一画面在 1.5 s 处的静帧（1800 × 900），README 通过 `<picture>` 在系统开启「减少动态效果」时显示它。 |
| [英文矢量横幅](readme/banner-en.svg) | 1200 × 600 矢量 SVG，沿用主横幅夜空量子波场配色与圆角规格，用于英文与国际语言 README，2026-12 同步更新底栏为「OPEN-SOURCE · LOCAL-FIRST / SKILL SUITE & CLI · CODEX · CLAUDE · DSH」；波纹与节点为示意画面，文字中的两项提速与 L3 验收数量与当前源码主线和实测报告一致。 |
| [QuTiP 实测卡片](readme/case-qutip.webp) | 首页 QuTiP Wigner 案例面板，去掉可展开条件和链接（README 以文字给出）。数值与 Wigner 对照图来自首页，`tests/homepage.test.mjs` 核对其与固定实验数据一致。由 `scripts/render-readme-images.py` 渲染。 |
| [PennyLane 实测卡片](readme/case-pennylane.webp) | 首页 PennyLane Pauli 对易子案例面板，处理方式同上。 |

品牌标志由 README 顶部的 `<h1>` 给出，横幅里不重复。中文字体取决于渲染机器（2026-11-02 版本使用 Noto Sans CJK）。
这些图只是已有内容的静态或动态呈现，不是新的测量或界面验收证据。宣传片的来源与边界见 [视频说明](../communications/video/README.md)。

## 2026-10-13 原版 Desktop 与分类设置

| 图片 | 实际显示 |
| --- | --- |
| [Desktop 工作台](openquantum-desktop-20261013.jpg) | 原版 DSH Desktop 2.0.7 中的 OpenQuantum 品牌、新会话、量子学习通入口，以及添加模型的提示。README 在「从研究问题，走到计算与结果」一节与分类设置图并排展示。 |
| [MCP 分类设置](openquantum-settings-categories-20261013.jpg) | 按用途折叠的 8 个分组、91 个连接，以及搜索、用途和启用状态筛选。 |

两图直接取自 2026-10-13 的实际 macOS 原生客户端验证，尺寸均为 **2560 × 1680**，按原始字节保存，未裁剪、改字或合成。
截图来自本机 0.8.2 候选能力包，运行代码为 `2018caf1a8070f4b66ca709e98392695df1bf198`；
审查完成提交为 `c4f2172fc5329794d7f321817d462ea313e24a17`，后续变动仅涉及注释、文档和测试。
对应功能已进入 0.8.3，发布提交为 `e90ceede726bfff035bbbda57da7fdc80b211dee`。
这两图展示已发布功能的实际界面，不代表重新安装 0.8.3 后另做了一次原生客户端验收。

原版客户端保留 DSH Desktop 名称和 `2.0.7` 版本；OpenQuantum 能力包与 Codex 插件的产品版本为 `0.8.3`。
模型列表由用户配置，截图中的空列表与设置提示不包含预置 Gateway。
配置启用不代表 MCP 服务已经在线。截图未包含 Dock、Windows 任务栏或科学计算结果，不能用作这些场景的验收证据。

## 2026-10-11 Codex 插件设置页

[Codex 内的 OpenQuantum 设置页](openquantum-codex-settings-20261011.png) 来自用户在本次任务中提供、
并以“现在正常了”确认的真实 Codex 界面截图。图中显示左侧全局应用入口、Skills 列表，以及 MCP 连接
和 Tools 标签；插件界面版本为 **0.7.5**。原图尺寸为 **3908 × 1936**，按原始字节保存，未裁剪、改字或合成。

README 将此图折叠为历史入口参考。后续新增的品牌介绍、GitHub Star 链接和 0.8.3 分类设置
未出现在这张截图中；此图不作为 0.8.3 最新界面、当前宿主入口位置或所有配置操作已通过验收的证据。

## 2026-09-19 Desktop 品牌修复

[Desktop 科研工作台](openquantum-desktop-20260919.jpg) 是本次修复后从实际 macOS Electron 窗口
直接取得的历史截图，曾用作 README 首图，现由上方 2026-10-13 的原版客户端截图替换。该截图基于 `a8c161ead1984183675ac12984d9fe4cde332e43`，
并包含本次原生窗口标题与图标修复；Desktop 为 `2.0.7`，Harness 为 `0.1.5-rc.1`。
截图使用独立 Harness Home、简体中文和深色主题，图像尺寸为 1171 × 768。

侧栏名称、展开及收起状态的图标，以及首页标语旁的图标均由 OpenQuantum Client Plugin
通过 Harness 原生品牌插槽提供。已在真实 Desktop 中检查侧栏展开、收起和页面刷新。
原生窗口标题已显示 OpenQuantum Desktop；顶部 `v2.0.7` 是桌面适配器的上游版本。
Dock 与菜单栏图标由仓库启动流程从同一 OQ SVG 准备，未修改上游源码或依赖目录。
此图只包含应用窗口，不包含 macOS Dock 或系统菜单栏。
截图未进行图像改字或合成；未发起模型生成或科研计算任务。

## 2026-09-12 更新

本轮以 OpenQuantum `ca1495edac826f2bdcb595bb94ded4eeb54b20ac` 为基线，在独立工作目录、独立
Harness Home 和空白学习数据库中启动实际应用。截图使用 macOS 上的 Chrome，视口为 1440 × 960，
语言为简体中文，主题为浅色；未提交建课、模型生成或科研计算任务。

| 图片 | 内容与来源 |
| --- | --- |
| [历史科研工作台](openquantum-workbench-20260912.jpg) | 当时的 Harness 原生 UI、OpenQuantum 默认 Preset、量子学习通入口；侧栏显示上游 Harness 标志，现已由上方修复后的 Desktop 截图替换首页引用。 |
| [量子学习通](openquantum-learning-20260912.jpg) | 在工作台内打开完整原版教学应用；上游固定提交 `29735f10d0081859ac3db1a50a0cc92f46436004`，使用仓库已有名称、主题和持久化适配。空课程库用于展示入口，不代表完整课程体系已发布。 |
| [MCP Server 连接](openquantum-connections-20260912.jpg) | 当前连接目录和配置开关；未更改开关，配置启用不等于服务当前在线。 |
| [Skill 指令](openquantum-skills-20260912.jpg) | 当前工作流目录、说明和加载策略；未修改 Skill 或运行领域任务。 |
| [微信对话](openquantum-wechat-chat.jpg) | 复用仓库此前已发布的渠道演示截图；不是本轮新发起的微信对话或计算验收。 |

本轮新增的四张截图直接取自真实应用，没有替换标志、修改界面文字、填造对话或合成计算结果。
原有 `openquantum-quantum-settings.jpg` 和 `openquantum-trajectory.jpg` 展示较早的组件组织方式，
其中量子基态仍标作 MCP Tool，因此本轮从首页撤下，文件保留供历史材料引用。

## 架构与证据图

| 图片 | 可编辑图源 | 表达范围 |
| --- | --- | --- |
| [科研工作台架构](openquantum-platform-overview.png) | [HTML + SVG](../architecture/openquantum-platform-overview.html) | 科研入口、唯一通用 Runtime、Skill、原生 Tool Provider、Harness MCP Client、MCP Server、模型连接和 Session 日志。 |
| [科学证据流程](openquantum-evidence-flow.png) | [HTML + SVG](../architecture/openquantum-evidence-flow.html) | 计算结果、证据物化与重读、Validator observations，以及由 central Acceptance Builder 结合 Profile 与来源链推导验收。仅适用于已接入完整验收的能力。 |

两图根据[架构总览](../README.md)、[扩展对象模型](../architecture/EXTENSION_MODEL.md)和
[科学验收契约](../architecture/ARCHITECTURE_AUDIT.md#6-qgs-参考纵切)整理，不是运行监控或性能图。
为便于首页阅读，省略非主线返回消息、具体配置行和内部函数；量子学习通独立的课程任务与数据
仍以[应用集成说明](../integrations/OPENMAIC.md)为准。

图示沿用 OpenQuantum 的品牌颜色；英文字体为 Inter 和 Instrument Serif，中文使用 macOS 的
PingFang SC / Songti SC 字体。PNG 按两倍尺寸导出，已检查文字边界、连线几何和实际渲染。
HTML 保留可编辑文字，其他系统会按字体栈使用可用的中文字体。
