# README 图片说明

## 当前 README 主视觉（2026-11-27）

四组图片各提供中文、英文与亮暗主题，共 16 张 2× WebP。中文 README 使用中文图，其他语言复用英文图。[离线渲染脚本](../../scripts/render-readme-keynote.py)

| 用途 | 中文 | 英文 | 尺寸（像素）与来源 |
| --- | --- | --- | --- |
| 主视觉 | [亮色](readme/hero-zh-light.webp) · [暗色](readme/hero-zh-dark.webp) | [亮色](readme/hero-en-light.webp) · [暗色](readme/hero-en-dark.webp) | 1800 × 840。亮色图叠加官网波场与[量子态球体](quantum-state.webp)，暗色图为 Bloch 球示意。 |
| Desktop v0.8.11 下载卡 | [亮色](readme/launch-card-light.webp) · [暗色](readme/launch-card-dark.webp) | [亮色](readme/launch-card-en-light.webp) · [暗色](readme/launch-card-en-dark.webp) | 1800 × 368。使用官方品牌标志。 |
| 本机 VQE 工作流 | [亮色](readme/workflow-zh-light.webp) · [暗色](readme/workflow-zh-dark.webp) | [亮色](readme/workflow-en-light.webp) · [暗色](readme/workflow-en-dark.webp) | 中文 1800 × 1038，英文 1800 × 1018。能量、参考误差和独立检查来自[本机 VQE 冻结记录](../examples/quantum-ground-state-local-demo-2026-09-12.json)。 |
| QuTiP 与 PennyLane 实测 | [亮色](readme/benchmarks-zh-light.webp) · [暗色](readme/benchmarks-zh-dark.webp) | [亮色](readme/benchmarks-en-light.webp) · [暗色](readme/benchmarks-en-dark.webp) | 中文 1800 × 1298，英文 1800 × 1282。面板使用 [QuTiP 网格误差与耗时](../../experiments/qutip-rust-wigner/results/summary.json)、[PennyLane 完整调用计时](../../experiments/pennylane-rust-commutator/results/benchmark.json)和[独立矩阵核对](../../experiments/pennylane-rust-commutator/results/validation.json)。 |

量子态球体保留原始透明通道，并按 Chromium 的预乘透明度换算颜色后以无损 WebP 保存。原图与生成提示词见[素材归档记录](../communications/README.md)。切换图源后，中英文亮色首屏的输出字节与原图渲染一致。

四张基准图的发布像素已在 arm64 macOS 27.2.1（26B131）复现。CI 使用 Chrome 149.0.7827.55、Playwright 1.57.0、Pillow 11.3.0 与 libwebp 1.5.0，固定 sRGB 和两倍设备像素。测试校验冻结数据、HTML、随仓字体文件、图源与发布 WebP 的摘要，并要求导出结果逐像素匹配同机独立截图。原参考系统还会逐像素核对四张首屏图与四张基准图。

其他 macOS 构建仍须匹配画布尺寸、透明度轮廓与两条优化耗时柱的颜色。macOS 15.8.2 的中文图中，每个汉字和全角中文标点比发布环境多占约 0.25 CSS 像素。测试在发布机上用相同正文独立测量两种字距，记录文字行内的水平坐标。比对中文图时仅沿这些坐标移动发布图的文字笔画，保留原有行高、换行、图表和卡片的位置。两种字距采用相同的全图色差、低通误差与局部笔画门限。在发布环境将 `CHROME` 指向浏览器可执行文件后，可用 `python3 -B tests/helpers/keynote_pingfang.py` 重新生成参考坐标。[字距测量脚本](../../tests/helpers/keynote_pingfang.py)

每张基准图逐个核对正文的 81 个数值字形和 Wigner 图中的 101 个数值字形，包括末位、符号与指数。中文图还逐个核对 159 个汉字和全角标点的轮廓，包括低对比度的脚注。在一个设备像素的邻域内，字形须保留至少一半的局部明暗对比，亮度相关系数须达到 0.88。浏览器负向对照覆盖保留字宽的脚注缺字、数字或指数变动、一个设备像素的位移、错色与一倍分辨率放大。

CI 日志记录系统构建号和实际参与绘制的字体。WebP 仅接受画布、透明度与像素数据块。重绘图通过容器与元数据校验后才进入七天诊断工件，像素比对失败时仍可取回这些样本。[像素比较与负向对照](../../tests/helpers/keynote_plates.py)

## 历史素材 · 2026-11-02 动态横幅与实测卡片

| 图片 | 当时的用途与来源 |
| --- | --- |
| [动态横幅](readme/banner-motion.webp) | 12 秒无缝循环的 animated WebP（1200 × 600，15 fps，约 3 MB），由 `docs/communications/video/render.py hero` 从 `stage.html` 逐帧渲染。粒子和干涉条纹为程序示意，提速与误差取自实测。 |
| [静态横幅](readme/banner.webp) | 旧版 README 在系统开启「减少动态效果」时使用的 1.5 s 静帧。 |
| [英文矢量横幅](readme/banner-en.svg) | 旧版英文与国际语言 README 的 1200 × 600 SVG。最后一次更新记录了 Quantum Metal 合入后的 123 个锁定环境。 |
| [QuTiP 实测卡片](readme/case-qutip.webp) · [PennyLane 实测卡片](readme/case-pennylane.webp) | 旧版 README 分别展示 Wigner 函数与 Pauli 对易子案例，由 `scripts/render-readme-images.py` 渲染。 |

旧版横幅的品牌标志放在 README 顶部，中文渲染使用 Noto Sans CJK。同期宣传片的记录见[视频说明](../communications/video/README.md)。

## 历史截图 · 2026-10-13 原版 Desktop 与分类设置

旧版 README 将这两张截图并排展示。当前中文 README 在可展开的视频与截图区域提供原图链接。

| 图片 | 实际显示 |
| --- | --- |
| [Desktop 工作台](openquantum-desktop-20261013.jpg) | 原版 DSH Desktop 2.0.7 中的 OpenQuantum 品牌、新会话、量子学习通入口，以及添加模型的提示。 |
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
