<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="../../packages/openquantum-web-branding/assets/lockup-inverse.svg" />
    <img src="../../packages/openquantum-web-branding/assets/lockup.svg" width="360" alt="OpenQuantum" />
  </picture>
</h1>

<p align="center">
  <strong>OpenQuantum — コーディング AI を規律あるローカル仮想量子研究室に変える。</strong><br />
  <sub>統一 2 形態：OQ プラグイン版（6 つの明示的スイッチ + ローカル CLI、Codex / Claude Code / OpenCode 対応）· OpenQuantum Desktop</sub>
</p>

<p align="center">
  <a href="https://github.com/xi-zhao/OpenQuantum/stargazers"><img src="https://img.shields.io/github/stars/xi-zhao/OpenQuantum?style=flat-square&logo=github&color=187a91" alt="GitHub Stars" /></a>
  <a href="https://github.com/xi-zhao/OpenQuantum/releases/tag/v0.8.11"><img src="https://img.shields.io/badge/release-v0.8.11-187a91?style=flat-square" alt="Release v0.8.11" /></a>
  <a href="https://github.com/xi-zhao/OpenQuantum/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/xi-zhao/OpenQuantum/ci.yml?style=flat-square&label=CI" alt="CI ステータス" /></a>
  <a href="../../THIRD_PARTY_NOTICES.md"><img src="https://img.shields.io/badge/license-MIT%20%2B%20component%20licenses-18232e?style=flat-square" alt="MIT およびコンポーネントライセンス" /></a>
  <img src="https://img.shields.io/badge/Node.js-24%2B-3c873a?style=flat-square&logo=node.js&logoColor=white" alt="Node.js 24 以降" />
  <a href="https://xi-zhao.github.io/OpenQuantum/en/"><img src="https://img.shields.io/badge/website-OpenQuantum-0b416d?style=flat-square" alt="OpenQuantum 公式サイト" /></a>
  <a href="../../CONTRIBUTING.md"><img src="https://img.shields.io/badge/PRs-welcome-11bdd4?style=flat-square" alt="PRs Welcome" /></a>
</p>

<p align="center">
  <a href="../../README.md">简体中文</a> ·
  <a href="./README.en.md">English</a> ·
  <a href="./README.ja.md"><strong>日本語</strong></a> ·
  <a href="./README.ko.md">한국어</a> ·
  <a href="./README.es.md">Español</a> ·
  <a href="./README.fr.md">Français</a> ·
  <a href="./README.de.md">Deutsch</a> ·
  <a href="./README.pt.md">Português</a> ·
  <a href="./README.ru.md">Русский</a> ·
  <a href="./README.ar.md">العربية</a>
</p>

<p align="center">
  <a href="#quick-start"><strong>クイックスタート ↗</strong></a> ·
  <a href="#research-showcase">研究成果</a> ·
  <a href="#why-openquantum">選ばれる理由</a> ·
  <a href="#what-you-can-do">研究機能</a> ·
  <a href="#optimization-cases">実測最適化</a> ·
  <a href="#use-and-inspect-results">アーキテクチャと信頼性</a> ·
  <a href="#roadmap-and-rsi">ロードマップ</a> ·
  <a href="#extend-the-platform">参加・貢献</a>
</p>

<p align="center">
  <a href="https://xi-zhao.github.io/OpenQuantum/en/">
    <img src="../images/readme/banner-en.svg" width="100%" alt="OpenQuantum — 信頼できる量子研究 AI を、ともに育てる。Qiskit・PennyLane・QuTiP・Stim・PyMatching・Lean 4 など 122 の固定環境に対応。" />
  </a>
</p>

<table>
  <tr>
    <td align="center" width="25%"><strong>194</strong><br /><sub>組み込み Skill（自動 181 / 索引 13）</sub></td>
    <td align="center" width="25%"><strong>91</strong><br /><sub>MCP 接続（既定 66 / 任意 25）</sub></td>
    <td align="center" width="25%"><strong>122</strong><br /><sub>固定 SDK・ソース環境</sub></td>
    <td align="center" width="25%"><strong>11 件の L3</strong><br /><sub>再実行可能な科学的受入れ（DSH）</sub></td>
  </tr>
</table>

<p align="center">
  <sub><code>main</code> ソースツリーの静的宣言に基づく規模です。環境はタスクごとに明示的に準備し、ツール実行完了と科学的受入れは別個に記録します。</sub>
</p>


---

<a id="quick-start"></a>

## クイックスタート

ひとつの OpenQuantum 核を **2 つのシンプルな導入形態** に集約しました。科学計算の依存関係はすべて必要時にオンデマンドで準備します。

<a id="standalone-skill-suite-and-cli"></a>

### 方法 1：OQ プラグイン版（Skill スイート + ローカル CLI）

6 つの明示的スイッチ（`oq-mode`・`grill`・`madscientists`・`lean-verify`・`literature-check`・`oq-setup`）とゼロ依存 CLI `oq.mjs` のみを公開し、Codex / Claude Code / OpenCode に常時コンテキスト 0 KB で組み込めます（[詳細ガイド](../integrations/SKILL_SUITE_AND_CLI.md)）：

**最短導入（そのまま Claude Code / Codex / OpenCode に貼り付けて自動セットアップ）**：

```text
OpenQuantum OQ プラグイン版（6 つの研究スイッチ + ローカル CLI、常駐プロセスなし）を導入してください：
git clone --depth 1 https://github.com/xi-zhao/OpenQuantum.git ~/.openquantum/repo && cd ~/.openquantum/repo && npm ci && npm run skill-suite:install -- --host auto
完了後、読み取り専用の oq doctor を実行し、接続されたホストディレクトリを報告してください。
```

**またはターミナルから 2 行で導入**（浅いクローン + `--host auto` で導入済みホストを自動検出）：

```bash
git clone --depth 1 https://github.com/xi-zhao/OpenQuantum.git && cd OpenQuantum && npm ci
npm run skill-suite:install -- --host auto   # Codex / Claude Code / OpenCode / Cursor を自動検出（全対象は --host all、事前確認は --dry-run）
```

> 仮想量子研究室の 6 役割パイプライン：`/grill`（境界設計）→ `/madscientists`（反証アイデア）→ `/oq-mode`（202 機能ルーティング＆独立検証）→ `/literature-check`（公開全文逐語監査）→ `/lean-verify`（Lean 4.35 形式証明）· `/oq-setup`（環境点検＆完全アンインストール）

<a id="desktop-installer"></a>

### 方法 2：OpenQuantum Desktop（デスクトップクライアント）

**[OpenQuantum 0.8.11 DMG](https://github.com/xi-zhao/OpenQuantum/releases/download/v0.8.11/OpenQuantum-0.8.11-macOS-arm64.dmg)**（macOS Apple Silicon・Node / uv 同梱）をダウンロードし、[SHA256SUMS](https://github.com/xi-zhao/OpenQuantum/releases/tag/v0.8.11) で検証後、`OpenQuantum.app` をアプリケーションへドラッグして **Settings → Models** で Tool Calling 対応モデルまたはローカル Ollama を設定します（[Desktop 導入ガイド](../DESKTOP_INSTALLERS.md)）。

<a id="install-from-source"></a>

<details>
<summary><strong>開発者・他 OS 向け：ソースから最新デスクトップ / Web ワークベンチを起動</strong></summary>

- **ローカル Web ワークベンチ（最新 `main`・11 種の L3 検証対応）**：`npm run dev`
- **ネイティブ Desktop（ソースビルド）**：`npm run desktop:setup` → `npm run desktop:verify-install` → `npm run desktop -- --source`（[デプロイ手順](../DEPLOYMENT.md)）

</details>

### 30 秒で最初の検証済み計算を試す

```bash
npm run demo:quantum-ground-state
```

<table>
  <tr>
    <td align="center" width="25%"><strong>-1.85727503 Ha</strong><br /><sub>VQE エネルギー</sub></td>
    <td align="center" width="25%"><strong>-1.85727503 Ha</strong><br /><sub>独立厳密参照値</sub></td>
    <td align="center" width="25%"><strong>4.44 × 10⁻¹⁶ Ha</strong><br /><sub>絶対差</sub></td>
    <td align="center" width="25%"><strong>15 件合格</strong><br /><sub>ローカル計算チェック</sub></td>
  </tr>
</table>

<sub>モデルキー不要。[2026-09-12 ローカル再実行記録](../examples/quantum-ground-state-local-demo-2026-09-12.json)の数値です。セッション来歴検査は未実施のため、完全な科学的受入れには Harness 経由の実行と結果ファイルの保存・再読込が必要です。</sub>

---

<a id="research-showcase"></a>

## 研究実績：OpenQuantum で生まれた 6 編の公開論文と QwenQPU

同じローカル研究ワークフローを用いて執筆・数値検証した **6 編の研究稿と補足資料** を **[xi-zhao/OpenQuantum-papers](https://github.com/xi-zhao/OpenQuantum-papers)** で公開しています（**[QwenQPU](https://github.com/xi-zhao/QwenQPU)** はコードと評価データも公開）。

<a href="https://github.com/xi-zhao/QwenQPU"><img src="../images/readme/papers/qwenqpu-banner.gif" width="100%" alt="QwenQPU: 4 つの固定重み Qwen 層で 6 量子ビット回路をシミュレート、48 問中 4/48 から 48/48 へ向上、Qiskit 比最大誤差 1.42 × 10⁻⁵" /></a>

- **[QwenQPU](https://github.com/xi-zhao/QwenQPU)**：4 つの固定重み標準 Qwen 層で 6 量子ビット状態ベクトル計算を実行。固定 48 テストで **4/48 → 48/48**、Qiskit 参照との最大確率誤差 **1.42 × 10⁻⁵**（[論文](https://github.com/xi-zhao/OpenQuantum-papers/blob/main/outputs/qwenqpu/paper/main.pdf)）。
- **その他 5 編の量子物理研究稿**（[全 6 編を見る](https://github.com/xi-zhao/OpenQuantum-papers)）：ランダム量子符号の共通臨界曲線（境界幅 31.8% → 3.4%）、Rydberg 鎖の E₇ スペクトル（4 候補質量比誤差 < 3%）、散逸 Majorana 4 時相関（非エネルギー混入 ≤ 0.0983%）、フェルミオン Liouvillian 例外点、開放 Rydberg 系の減衰モード交換。

<sub>各結論の前提条件と数値適用範囲はそれぞれの論文および補足資料に準拠し、査読の代替ではありません。</sub>

---

<a id="why-openquantum"></a>

## OpenQuantum が選ばれる理由

汎用 LLM に量子研究を任せると、**壊れやすいコードを毎回ゼロから書き直す負担、言語をまたぐ 100 以上の分断された SDK 環境、そして独立検証のない「それらしい回答」**という 3 つの壁にぶつかります。

OpenQuantum は、オープンソースの専門ソフトウェア・論文手法・独立した確認経路を一つの**共有量子研究プラグイン**として接続し、研究の問いから実際の計算・検証可能な記録までを一直線につなぎます。

<table>
  <tr>
    <td width="50%" valign="top">
      <strong>網羅性 · 量子ソフトウェア群を一つの起点に</strong><br />
      Qiskit・PennyLane・QuTiP・Stim・PyMatching・TeNPy・Mitiq・PyZX・OpenFermion・Lean 4 など <strong>122 の固定環境</strong>（Python 110 / Julia 9 / Native 2 / Lean 1）と <strong>49 件の実行可能アルゴリズム例</strong>を接続します。
    </td>
    <td width="50%" valign="top">
      <strong>高速化 · 実測と検証を伴う最適化</strong><br />
      API の橋渡しにとどまらず、頻出計算ボトルネックを最適化。固定入力の呼び出し全体で <strong>QuTiP 5.69×</strong>、<strong>PennyLane 5.09×</strong> の高速化を実測し、各点の数値誤差と独立照合を保存しています。
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <strong>信頼性 · 実行完了と科学的受入れを分離</strong><br />
      独立チェックと完全な来歴に基づき結果の科学的信頼性を判断する<em>科学的受入れ</em>を、ツールの実行完了と厳密に区別。バージョン管理された Acceptance Profile・独立 Validator・<strong>Lean 4 / mathlib / physlib</strong> による証明検査を備えます。
    </td>
    <td width="50%" valign="top">
      <strong>開放性 · 共有プラグイン＆マルチホスト</strong><br />
      同一の専門機能を <strong>OQ プラグイン版（Skill スイート + <code>oq.mjs</code> CLI）</strong>と <strong>OpenQuantum Desktop / Web</strong> の両方で利用可能。独自の Agent Runtime は作らず、Tool Calling 対応の任意のモデル（BYOM）が使えます。独自コードは MIT ライセンスです。
    </td>
  </tr>
</table>


<p align="center"><strong>▶ 78 秒でわかる OpenQuantum</strong></p>

https://github.com/user-attachments/assets/5c00a30d-eef0-493a-975f-3faeb200cc9e

<p align="center"><sub>2026-11-02 公開デモ（中国語字幕・撮影時点の規模）。最新の機能一覧と検証境界は下記をご覧ください · <a href="../communications/video/README.md">出典と再現手順</a></sub></p>
---

<a id="what-you-can-do"></a>

## 研究機能とエコシステム

| 量子アルゴリズムと回路 | 量子系と多体物理 | 誤り訂正と誤差抑制 |
| --- | --- | --- |
| [Qiskit](https://github.com/Qiskit/qiskit) · [PennyLane](https://github.com/PennyLaneAI/pennylane) | [QuTiP](https://github.com/qutip/qutip) · [TeNPy](https://github.com/tenpy/tenpy) | [Stim](https://github.com/quantumlib/Stim) · [PyMatching](https://github.com/oscarhiggott/PyMatching) |
| [PyZX](https://github.com/zxcalc/pyzx) · [Graphix](https://github.com/TeamGraphix/graphix) | [OpenFermion](https://github.com/quantumlib/OpenFermion) · [Dynamiqs](https://github.com/dynamiqs/dynamiqs) | [Mitiq](https://github.com/unitaryfoundation/mitiq) · [MQT QECC](https://github.com/munich-quantum-toolkit/qecc) |
| [pytket](https://github.com/CQCL/tket) · [MQT QCEC](https://github.com/munich-quantum-toolkit/qcec) | [Bloqade](https://github.com/QuEraComputing/bloqade-python) · [Pulser](https://github.com/pasqal-io/Pulser) | [Chromobius](https://github.com/quantumlib/chromobius) · [Deltakit](https://github.com/Deltakit/deltakit) |

### 研究領域ごとの機能一覧

| 研究領域 | 主なツールと SDK | 確認すべき適用境界 |
| --- | --- | --- |
| <a id="algorithm-learning-and-method-comparison"></a>**アルゴリズム学習と手法比較** | [49 件の実行可能な公開例](../../examples/quantum-algorithms/README.md)：QFT・QPE・HHL・VQE・VQD・QAOA・QSP/QSVT・状態準備・qLDPC・シュレディンガー化 | 既定値は教育用設定。実課題の誤差・収束・前提条件を都度確認 |
| <a id="circuits-and-quantum-information"></a>**回路コンパイル・計算・相互運用** | Qiskit・PennyLane・PyZX・Graphix・MQT QCEC / QMAP / DDSIM・pytket・Compact・QCut・qBraid・Clifft・[PPVM](../../.agents/skills/ppvm-simulation/SKILL.md)・密度行列監査 | ゲート集合・ビット順・ノイズモデル・等価性範囲（PPVM の非対称消失における生存反作用は未実装） |
| <a id="ground-states-chemistry-and-optimization"></a>**基底状態・量子化学・最適化** | VQE（再実行可能 L3）・SQD・TeNPy DMRG・OpenFermion・pyChemiQ・Flow-VQE・OpenQARP・Symmer・PauLie・QPanda / Ocean / Kaiwu | 活性空間・粒子数／対称性セクター・収束条件と独立参照 |
| **分子スペクトル・グラフ TN・場の理論** | [SlowQuant](../../.agents/skills/slowquant-response/SKILL.md)（分子線形応答）、[TNQS](../../.agents/skills/tnqs-dynamics/SKILL.md)（不規則グラフ TN と CTMRG）、[RcmpsCore](../../.agents/skills/rcmps-field-theory/SKILL.md)（1+1 次元スカラー場 RCMPS） | 活性空間・応答近似、平面埋め込みと打ち切り、伝達ギャップとハミルトニアン静止ギャップの区別 |
| <a id="error-mitigation-and-error-correction"></a>**誤差抑制と量子誤り訂正** | Mitiq（ZNE/REM/PEC/CDR）・Stim / PyMatching・Deltakit・BP+LSD・Chromobius・[MWPF](../../.agents/skills/mwpf-decoding/SKILL.md)・[tropidist](../../.agents/skills/tropidist-distance/SKILL.md)・[erasure-recovery](../../.agents/skills/erasure-recovery/SKILL.md)・[emlint](../../.agents/skills/emlint-dem-audit/SKILL.md) | サンプリング予算・統計誤差・故障モデル前提；静的 DEM 検査や小規模回帰は符号距離やしきい値を証明しない |
| <a id="hamiltonian-simulation-and-open-systems"></a>**ダイナミクス・中性原子・パルス制御** | Trotter / qDrift・Dynamiqs・OQuPy・TJM・Bloqade Analog・Pulser・PairInteraction・[ST-GRAPE](../../.agents/skills/stgrape-control/SKILL.md)・QUA / LabOne Q / Qblox / Qililab / OQC QAT | 単位・打ち切り・固定時間格子・ノイズ仮定；オフラインのパルス生成は実機制御と区別 |
| <a id="photonics-and-quantum-networks"></a>**光量子計算と量子ネットワーク** | Perceval・Piquasso・Lightworks・MerLin・MrMustard・SimQN・NetQASM / SquidASM | モード順・Fock 打ち切り・損失モデル・外部ライセンス（NetSquid は別途許諾が必要） |
| <a id="experiment-simulation-and-hardware"></a>**ハードウェア探索とクラウド API** | FieldQKit・IBM Quantum・IonQ・OriginQ・Quafu・Tianyan・Guodun・Tencent・LogicalQubit・QDMI C ドライバ | 認証情報・利用枠・任意有効化方針；探索は既定で読み取り専用、実機ジョブは明示的有効化が必要 |
| <a id="reference-material-and-selection"></a>**形式証明と公開ベンチマーク** | [Lean 4 / mathlib / physlib](../../.agents/skills/lean-physics/SKILL.md)（定理再利用と公理確認）、[Quantum-Practices（66 ガイド）と Metriq（410 履歴記録）](../CAPABILITIES.md#参考资料与选型) | 形式証明は記述した定義と公理のみを保証；履歴ベンチマークは現行実機の性能証明ではない |

<details>
<summary><strong>展開：最新ネイティブ SDK 環境の明示的準備コマンドと境界</strong></summary>

| SDK | 準備コマンド | ガイド・例 |
| --- | --- | --- |
| **SlowQuant** | `node scripts/setup-sdk.mjs slowquant-response` | [Skill](../../.agents/skills/slowquant-response/SKILL.md) · [検証境界](../integrations/SLOWQUANT.md) |
| **TNQS** | `node scripts/setup-sdk.mjs tnqs-dynamics` | [Skill](../../.agents/skills/tnqs-dynamics/SKILL.md) · [検証境界](../integrations/TNQS.md) |
| **RcmpsCore** | `node scripts/setup-sdk.mjs rcmps-field-theory` | [Skill](../../.agents/skills/rcmps-field-theory/SKILL.md) · [検証境界](../integrations/RCMPS.md) |
| **PPVM** | `node scripts/setup-sdk.mjs ppvm-simulation` | [Skill](../../.agents/skills/ppvm-simulation/SKILL.md) · [検証境界](../integrations/PPVM.md) |
| **MWPF** | `node scripts/setup-sdk.mjs mwpf-decoding` | [編集可能な例](../../.agents/skills/mwpf-decoding/references/native-example.py) · [検証記録](../integrations/evidence/mwpf-2026-11-06.json) |
| **tropidist** | `node scripts/setup-sdk.mjs tropidist-distance` | [編集可能な例](../../.agents/skills/tropidist-distance/references/native-example.py) · [比較](../ecosystem/proposals/tropidist.md) |
| **ST-GRAPE** | `node scripts/setup-sdk.mjs stgrape-control` | [2 量子ビット例](../../.agents/skills/stgrape-control/references/native-example.py) · [比較](../ecosystem/proposals/st-grape.md) |

</details>

現在のソース配布には **[194 個の組み込み Skill](../../.agents/skills/README.md)**、**91 個の MCP サービス接続**（既定有効 66 / 任意有効 25）、**5 個のネイティブ量子 Tool**、および **[122 の SDK・ソース環境](../integrations/SDK_INVENTORY.md)**（うち DSH 側で **11 機能**が再実行可能な L3 科学的受入れに対応）が含まれます。

[完全なカタログ（中国語）](../CAPABILITIES.md#接口总览) · [SDK API 監査](../integrations/FULL_SDK_ACCESS.md) · [類似手法の選び方](../integrations/CAPABILITY_SELECTION.md)

---

<a id="optimization-cases"></a>

## 実測最適化：速く、独立に検証可能

| 対象タスク | 環境と固定ベースライン | 元ライブラリ | OpenQuantum 最適化後 | 呼び出し全体の高速化 | 独立検証 | 再現資料 |
| --- | --- | ---: | ---: | ---: | --- | --- |
| **QuTiP Wigner 関数** | Apple M4 · QuTiP 5.3.1（64 次元 Fock、201×201 格子） | 171.77 ms | **30.18 ms** | **5.69×** | 最大絶対差 `6.52 × 10⁻¹⁶`、独立・解析・拒否チェック 272 件合格 | [レポート](../../experiments/qutip-rust-wigner/README.md) · [JSON](../../experiments/qutip-rust-wigner/results/summary.json) |
| **PennyLane Pauli 交換子** | Apple M4 · PennyLane 0.45.1（32 量子ビット、125×512 項） | 30.62 ms | **6.02 ms** | **5.09×** | 9 基準すべて項ごとに完全一致；4,368 対の Pauli 文字列と 40 ランダム行列で最大誤差 `1.42 × 10⁻¹⁴` | [レポート](../../experiments/pennylane-rust-commutator/README.md) · [JSON](../../experiments/pennylane-rust-commutator/results/benchmark.json) |

<a id="qutip-rust-case"></a>

<p align="center"><img src="../../site/assets/wigner-comparison.svg" width="100%" alt="QuTiP Wigner 関数の比較（64 次元 Fock 空間・201×201 格子、最大絶対差 6.52×10⁻¹⁶）" /></p>

<a id="pennylane-rust-case"></a>

<p align="center"><img src="../../site/assets/pennylane-timings.svg" width="100%" alt="PennyLane Pauli 交換子の 9 基準における呼び出し全体計測時間" /></p>

> [!NOTE]
> いずれも Apple M4・単一スレッド・ウォームアップ 2 回後の 9 ラウンド中央値（入出力変換を含み、環境準備とコンパイルは除外）。効果は定義された固定入力に限られ、すべての量子計算への一般化や正式な科学的受入れを意味しません。

---

<a id="use-and-inspect-results"></a>
<a id="execution-records-and-scientific-acceptance"></a>

## アーキテクチャと信頼できる研究プロセス

```mermaid
flowchart TB
  subgraph Shared["共有 OpenQuantum 研究プラグイン"]
    SK["194 Built-in Skills"]
    TI["Tool 実装 & 91 MCP Servers · 122 固定 SDK"]
    SC["科学契約 · Validator · Acceptance Profile · Central Builder"]
  end
  Shared --> DSH["DSH Desktop / Web<br/>ネイティブ Registry · 完全サンドボックス · L3 再実行"]
  Shared --> SUITE["OQ プラグイン版（Skill スイート + CLI）<br/>6 スイッチ · oq.mjs · Codex / Claude Code / OpenCode"]
```

<table>
  <tr>
    <td width="50%" valign="top"><a href="../images/openquantum-workbench-20261222.jpg"><img src="../images/openquantum-workbench-20261222.jpg" alt="OpenQuantum Desktop ワークベンチ画面" /></a><br /><sub>Desktop ワークベンチ（2026-12-22 画面；0.8.11 でさらに簡素化）</sub></td>
    <td width="50%" valign="top"><a href="../images/openquantum-settings-20261222.jpg"><img src="../images/openquantum-settings-20261222.jpg" alt="用途別に分類された OpenQuantum 設定画面" /></a><br /><sub>用途別カテゴリ設定と検索・状態フィルター（2026-12-22）</sub></td>
  </tr>
</table>


---

## 最新アップデート

- **2026-12** · 独立した **6 スイッチ Skill スイート＆ゼロ依存ローカル CLI（`oq.mjs`）** を `main` で公開（202 機能バイリンガル目録・110 固定環境ロック・4 種の読取専用検証器・常時コンテキスト 0 KB、Codex / Claude Code / OpenCode / DSH に対応、10 件の有界 TLA+ モデルで検証）。詳細は[Skill スイート＆CLI ガイド](../integrations/SKILL_SUITE_AND_CLI.md)。
- **2026-11-26** · 再実行可能な **L3 科学的受入れ** を **11 機能**（基底状態 VQE・量子情報監査・QCEC 等価性・QEC メモリ・ハミルトニアン発展・QPanda QUBO・LDPC 復号・PyZX・Symmer・PauLie・Graphix）へ拡大し、ホスト側の独立参照サブプロセスをすべて完全サンドボックス下に統合しました。
- **2026-11** · **MWPF**（ハイパーグラフ復号と主双対限界）、**PPVM**（近 Clifford 消失・リーク）、**tropidist**（故障距離の証人）、**ST-GRAPE**（多誤差源ロバストパルス制御）の固定ネイティブ SDK 環境と **PyZX 0.10.8** 回帰検証を追加しました。
- **2026-11-09** · **[OpenQuantum v0.8.11](../releases/v0.8.11.md)**（[Desktop DMG](https://github.com/xi-zhao/OpenQuantum/releases/tag/v0.8.11)）を統一リリース。両ホストで有界 Tool 実行バックエンドを共有し、**SlowQuant**・**TNQS**・**RcmpsCore** を追加しました。
- **2026-10** · 呼び出し全体の実測最適化事例を 2 件公開：**QuTiP Wigner 関数 5.69× 高速化**（最大絶対差 `6.52 × 10⁻¹⁶`）、**PennyLane Pauli 交換子 5.09× 高速化**。生の計測値と再現スクリプトを公開しています。
---

<a id="roadmap-and-rsi"></a>
<a id="rsi"></a>

## ロードマップ

- **提供済みベースライン**：194 Skill・91 MCP 接続・122 固定 SDK、Desktop＆Codex `v0.8.11`、DSH 側 11 機能の再実行可能 L3 科学的受入れ。
- **継続開発**：L2/L3 検証の拡充、CPU / GPU / HPC / QPU 協調ワークフロー、実験機器インターフェース探索。
- **長期ビジョン（RSI）**：独立評価と権限境界に基づく研究能力の再帰的自己改善を探索中。**完全な RSI ループは未実装です**（[長期計画](../roadmap/VISION.md)）。

<a id="extend-the-platform"></a>
<a id="documentation-and-support"></a>

## 参加・貢献と引用

**[コントリビューションガイド ↗](../../CONTRIBUTING.md)** · **[Issues](https://github.com/xi-zhao/OpenQuantum/issues)** · **[行動規範](../../CODE_OF_CONDUCT.md)** · **[セキュリティ](../../SECURITY.md)**（オフライン全体検査：`npm run check`）

```bibtex
@software{zhao2026openquantum,
  author  = {Zhao, Xi and {OpenQuantum contributors}},
  title   = {OpenQuantum: Building Trustworthy AI for Quantum Research},
  year    = {2026},
  version = {0.8.11},
  url     = {https://github.com/xi-zhao/OpenQuantum}
}
```

<a id="license-and-acknowledgments"></a>

## ライセンスと謝辞

独自コードは特記あるディレクトリを除き [MIT License](../../LICENSE)（© 2026 Xi Zhao）です。`mitiq-error-mitigation` は [GPL-3.0-only](../../.agents/skills/mitiq-error-mitigation/LICENSE)、Metriq データは [CC-BY-4.0](../../src/metriq-data/upstream/LICENSE) を維持します。詳細は [`THIRD_PARTY_NOTICES.md`](../../THIRD_PARTY_NOTICES.md) と[上流プロジェクト一覧](../CAPABILITIES.md#开源生态与致谢)をご覧ください。

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="../../packages/openquantum-web-branding/assets/lockup-inverse.svg" />
    <img src="../../packages/openquantum-web-branding/assets/lockup.svg" width="220" alt="OpenQuantum" />
  </picture><br />
  <sub>OpenQuantum · 量子計算を、指先に。</sub>
</p>
