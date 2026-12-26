<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="../../packages/openquantum-web-branding/assets/lockup-inverse.svg" />
    <img src="../../packages/openquantum-web-branding/assets/lockup.svg" width="360" alt="OpenQuantum" />
  </picture>
</h1>

<p align="center">
  <strong>OpenQuantum — Macht Ihren Coding-Agenten zu einer disziplinierten lokalen Quanten-Forschungsgruppe.</strong><br />
  <sub>Zwei klare Formen: OQ Plugin Edition (6 Schalter + lokale CLI für Codex / Claude Code / OpenCode) · OpenQuantum Desktop</sub>
</p>

<p align="center">
  <a href="https://github.com/xi-zhao/OpenQuantum/stargazers"><img src="https://img.shields.io/github/stars/xi-zhao/OpenQuantum?style=flat-square&logo=github&color=187a91" alt="GitHub Stars" /></a>
  <a href="https://github.com/xi-zhao/OpenQuantum/releases/tag/v0.8.11"><img src="https://img.shields.io/badge/release-v0.8.11-187a91?style=flat-square" alt="Release v0.8.11" /></a>
  <a href="https://github.com/xi-zhao/OpenQuantum/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/xi-zhao/OpenQuantum/ci.yml?style=flat-square&label=CI" alt="CI-Status" /></a>
  <a href="../../THIRD_PARTY_NOTICES.md"><img src="https://img.shields.io/badge/license-MIT%20%2B%20component%20licenses-18232e?style=flat-square" alt="MIT und Komponentenlizenzen" /></a>
  <img src="https://img.shields.io/badge/Node.js-24%2B-3c873a?style=flat-square&logo=node.js&logoColor=white" alt="Node.js 24+" />
  <a href="https://xi-zhao.github.io/OpenQuantum/en/"><img src="https://img.shields.io/badge/website-OpenQuantum-0b416d?style=flat-square" alt="OpenQuantum Website" /></a>
  <a href="../../CONTRIBUTING.md"><img src="https://img.shields.io/badge/PRs-welcome-11bdd4?style=flat-square" alt="PRs Welcome" /></a>
</p>

<p align="center">
  <a href="../../README.md">简体中文</a> ·
  <a href="./README.en.md">English</a> ·
  <a href="./README.ja.md">日本語</a> ·
  <a href="./README.ko.md">한국어</a> ·
  <a href="./README.es.md">Español</a> ·
  <a href="./README.fr.md">Français</a> ·
  <a href="./README.de.md"><strong>Deutsch</strong></a> ·
  <a href="./README.pt.md">Português</a> ·
  <a href="./README.ru.md">Русский</a> ·
  <a href="./README.ar.md">العربية</a>
</p>

<p align="center">
  <a href="#quick-start"><strong>Schnellstart ↗</strong></a> ·
  <a href="#research-showcase">Forschung</a> ·
  <a href="#why-openquantum">Warum OpenQuantum</a> ·
  <a href="#what-you-can-do">Funktionen</a> ·
  <a href="#optimization-cases">Optimierungen</a> ·
  <a href="#use-and-inspect-results">Architektur</a> ·
  <a href="#roadmap-and-rsi">Roadmap</a> ·
  <a href="#extend-the-platform">Mitwirken</a>
</p>

<p align="center">
  <a href="https://xi-zhao.github.io/OpenQuantum/en/">
    <img src="../images/readme/banner-en.svg" width="100%" alt="OpenQuantum — Gemeinsam vertrauenswürdige KI für die Quantenforschung aufbauen. Kompatibel mit Qiskit, PennyLane, QuTiP, Stim, PyMatching, Lean 4 und 122 fixierten Umgebungen." />
  </a>
</p>

<table>
  <tr>
    <td align="center" width="25%"><strong>194</strong><br /><sub>Integrierte Skills (181 auto / 13 Index)</sub></td>
    <td align="center" width="25%"><strong>91</strong><br /><sub>MCP-Verbindungen (66 aktiv / 25 optional)</sub></td>
    <td align="center" width="25%"><strong>122</strong><br /><sub>Fixierte SDK- &amp; Quellumgebungen</sub></td>
    <td align="center" width="25%"><strong>11 L3</strong><br /><sub>Wiederholbare wissenschaftliche Abnahme (DSH)</sub></td>
  </tr>
</table>


---

<a id="quick-start"></a>

## Schnellstart

Ein gemeinsamer OpenQuantum-Forschungskern, **zwei klare Installationswege**. Alle wissenschaftlichen Abhängigkeiten werden bei Bedarf vorbereitet.

<a id="standalone-skill-suite-and-cli"></a>

### Option 1: OQ-Plugin-Edition (Skill-Suite + lokale CLI)

Stellt genau **6 explizite Schalter** (`oq-mode`, `grill`, `madscientists`, `lean-verify`, `literature-check`, `oq-setup`) sowie die abhängigkeitsfreie CLI `oq.mjs` mit 0 KB Leerlauf-Kontext für Codex / Claude Code / OpenCode bereit ([vollständiger Leitfaden](../integrations/SKILL_SUITE_AND_CLI.md)):

**Schnellster Start (direkt in Claude Code, Codex oder OpenCode einfügen)**:

```text
Installiere OpenQuantum OQ Plugin Edition (6 Forschungsschalter + lokale CLI, kein Daemon):
führe git clone --depth 1 https://github.com/xi-zhao/OpenQuantum.git ~/.openquantum/repo && cd ~/.openquantum/repo && npm ci && npm run skill-suite:install -- --host auto aus
Führe anschließend einen schreibgeschützten `oq doctor`-Check aus und zeige, welche Host-Verzeichnisse eingerichtet wurden.
```

**Oder zwei Zeilen im Terminal** (Shallow-Clone + `--host auto` erkennt vorhandene Hosts automatisch):

```bash
git clone --depth 1 https://github.com/xi-zhao/OpenQuantum.git && cd OpenQuantum && npm ci
npm run skill-suite:install -- --host auto   # Erkennt Codex / Claude Code / OpenCode / Cursor (--host all für alle, --dry-run zur Vorschau)
```

> 6-Rollen-Forschungspipeline: `/grill` (Abgrenzung) → `/madscientists` (Falsifikation) → `/oq-mode` (202 Fähigkeiten & unabhängige Prüfung) → `/literature-check` (Volltext-Abgleich) → `/lean-verify` (Lean-4.35-Beweise) · `/oq-setup` (Umgebungs-Check & Deinstallation)

<a id="desktop-installer"></a>

### Option 2: OpenQuantum Desktop (Desktop-Client)

Lade **[OpenQuantum 0.8.11 DMG](https://github.com/xi-zhao/OpenQuantum/releases/download/v0.8.11/OpenQuantum-0.8.11-macOS-arm64.dmg)** (macOS Apple Silicon mit gebündeltem Node & uv) herunter, prüfe [SHA256SUMS](https://github.com/xi-zhao/OpenQuantum/releases/tag/v0.8.11), ziehe `OpenQuantum.app` in Programme und konfiguriere ein Tool-Calling-Modell oder lokales Ollama unter **Settings → Models** ([Desktop-Leitfaden](../DESKTOP_INSTALLERS.md)).

<a id="install-from-source"></a>

<details>
<summary><strong>Entwickler- &amp; Plattform-Optionen: Aktuelle Desktop- / Web-Workbench aus dem Quellcode starten</strong></summary>

- **Lokale Web-Workbench (aktueller `main` mit 11 L3-Prüfungen)**: `npm run dev`
- **Natives Desktop aus dem Quellcode**: `npm run desktop:setup`, `npm run desktop:verify-install`, `npm run desktop -- --source` ([Deployment](../DEPLOYMENT.md))

</details>

### Erste überprüfte Berechnung in 30 Sekunden (ohne Modell-Schlüssel)

```bash
npm run demo:quantum-ground-state
```

<table>
  <tr>
    <td align="center" width="25%"><strong>-1,85727503 Ha</strong><br /><sub>VQE-Energie</sub></td>
    <td align="center" width="25%"><strong>-1,85727503 Ha</strong><br /><sub>Exakte Referenz</sub></td>
    <td align="center" width="25%"><strong>4,44 · 10⁻¹⁶ Ha</strong><br /><sub>Absolute Abweichung</sub></td>
    <td align="center" width="25%"><strong>15 bestanden</strong><br /><sub>Lokale Prüfungen</sub></td>
  </tr>
</table>

---

<a id="research-showcase"></a>

## Mit OpenQuantum entstanden: 6 öffentliche Manuskripte & QwenQPU

Mit genau diesem lokalen Workflow wurden **6 vollständige Forschungsmanuskripte samt Anhängen** in **[xi-zhao/OpenQuantum-papers](https://github.com/xi-zhao/OpenQuantum-papers)** erstellt und numerisch geprüft (zuzüglich Code & Benchmarks von **[QwenQPU](https://github.com/xi-zhao/QwenQPU)**).

<a href="https://github.com/xi-zhao/QwenQPU"><img src="../images/readme/papers/qwenqpu-banner.gif" width="100%" alt="QwenQPU: 4 Qwen-Schichten mit festen Gewichten simulieren 6-Qubit-Schaltkreise, 48 Tests von 4/48 auf 48/48, max. Fehler 1.42e-5 gegen Qiskit" /></a>

- **[QwenQPU](https://github.com/xi-zhao/QwenQPU)**: 4 Standard-Qwen-Schichten mit festen Gewichten simulieren 6-Qubit-Zustandsvektoren; 48 feste Tests steigen von **4/48 auf 48/48**, max. Wahrscheinlichkeitsfehler gegenüber Qiskit **1.42 × 10⁻⁵** ([PDF](https://github.com/xi-zhao/OpenQuantum-papers/blob/main/outputs/qwenqpu/paper/main.pdf)).
- **5 weitere Quantenphysik-Manuskripte** ([alle 6 ansehen](https://github.com/xi-zhao/OpenQuantum-papers)): gemeinsame kritische Kurve zufälliger Quantencodes (Bandbreite 31.8 % → 3.4 %), E₇-Spektrum in Rydberg-Ketten (Massenverhältnisse < 3 %), dissipative Majorana-Vierzeitkorrelatoren (≤ 0.0983 %), fermionische Liouvillian-Ausnahmepunkte und Modentausch in offenen Rydberg-Ensembles.

<sub>Annahmen und numerische Gültigkeitsbereiche sind in den jeweiligen Manuskripten dokumentiert und ersetzen kein Peer-Review.</sub>

---

<a id="why-openquantum"></a>

## Warum OpenQuantum

Wenn allgemeine LLMs Quantenforschung betreiben, scheitern sie häufig an drei Hürden: **fragilen Code immer neu zu schreiben, über hundert sprachübergreifende SDKs zu verwalten und plausibel klingende Antworten ohne unabhängige Prüfung zu liefern.** OpenQuantum verbindet Open-Source-Software, publizierte Methoden und unabhängige Prüfpfade in einem **gemeinsamen Forschungs-Plugin**.

- **Breite Abdeckung**: 122 fixierte Umgebungen (110 Python, 9 Julia, 2 nativ, 1 Lean 4) und 49 ausführbare Algorithmusbeispiele (Qiskit, PennyLane, QuTiP, Stim, PyMatching, TeNPy, Mitiq, PyZX, OpenFermion, Lean 4 u. a.).
- **Gemessene Beschleunigung**: gezielte Vollaufruf-Optimierungen (**5,69×** QuTiP, **5,09×** PennyLane) mit punktweiser Prüfung.
- **Nachprüfbare Wissenschaft**: *wissenschaftliche Abnahme* – die Feststellung, dass ein Ergebnis auf Basis unabhängiger Prüfungen und vollständiger Herkunft wissenschaftlich belastbar ist – wird strikt von der bloßen Ausführung einer Funktion getrennt.
- **Offen und plattformübergreifend**: Ein gemeinsamer Kern betreibt die **OQ Plugin Edition (Skill Suite + `oq.mjs` CLI)** und **OpenQuantum Desktop / Web** mit eigenem Tool-Calling-Modell (BYOM); eigener Code steht unter MIT-Lizenz.


<p align="center"><strong>▶ OpenQuantum in 78 Sekunden</strong></p>

https://github.com/user-attachments/assets/5c00a30d-eef0-493a-975f-3faeb200cc9e

<p align="center"><sub>Demo vom 2026-11-02 (chinesische Untertitel, damaliger Stand). <a href="../communications/video/README.md">Quellen und Reproduktion</a></sub></p>
---

<a id="what-you-can-do"></a>

## Funktionen und Ökosystem

| Forschungsbereich | Repräsentative Werkzeuge & SDKs | Zu prüfende Grenzen |
| --- | --- | --- |
| <a id="algorithm-learning-and-method-comparison"></a>**Algorithmen & Methodenvergleich** | [49 ausführbare Beispiele](../../examples/quantum-algorithms/README.md): QFT, QPE, HHL, VQE, VQD, QAOA, QSP/QSVT, Zustandspräparation, qLDPC, Schrödingerisierung | Standardwerte sind Lehrbeispiele; Fehler und Konvergenz aufgabenspezifisch prüfen |
| <a id="circuits-and-quantum-information"></a>**Schaltkreise, Kompilierung & Interop** | Qiskit, PennyLane, PyZX, Graphix, MQT QCEC / QMAP / DDSIM, pytket, Compact, QCut (Circuit Cutting), qBraid, Clifft, [PPVM](../../.agents/skills/ppvm-simulation/SKILL.md), Dichtematrix-Audit | Gattersätze, Bitreihenfolge, Rauschmodelle und Äquivalenzbereich |
| <a id="ground-states-chemistry-and-optimization"></a>**Grundzustände, Chemie & Optimierung** | VQE (wiederholbar L3), SQD, TeNPy DMRG, OpenFermion, pyChemiQ, Flow-VQE, OpenQARP, Symmer, PauLie, QPanda / Ocean / Kaiwu | Aktiver Raum, Teilchen-/Symmetriesektor und unabhängige Referenz |
| **Spektroskopie, Graph-TN & Feldtheorie** | [SlowQuant](../../.agents/skills/slowquant-response/SKILL.md), [TNQS](../../.agents/skills/tnqs-dynamics/SKILL.md), [RcmpsCore](../../.agents/skills/rcmps-field-theory/SKILL.md) | Antwortnäherungen, planare Einbettung, Transfer-Gap ≠ Hamilton-Gap |
| <a id="error-mitigation-and-error-correction"></a>**Fehlerabschwächung & QEC** | Mitiq, Stim / PyMatching (Surface Codes), Deltakit, BP+LSD, Chromobius, [MWPF](../../.agents/skills/mwpf-decoding/SKILL.md), [tropidist](../../.agents/skills/tropidist-distance/SKILL.md), [erasure-recovery](../../.agents/skills/erasure-recovery/SKILL.md), [emlint](../../.agents/skills/emlint-dem-audit/SKILL.md) | Sampling-Budget und Fehlermodell; statische DEM-Prüfung beweist keine Codedistanz |
| <a id="hamiltonian-simulation-and-open-systems"></a>**Dynamik, Neutralatome & Pulssteuerung** | Trotter / qDrift, Dynamiqs, OQuPy, TJM, Bloqade Analog, Pulser, PairInteraction, [ST-GRAPE](../../.agents/skills/stgrape-control/SKILL.md), QUA / LabOne Q / Qblox / Qililab / OQC QAT | Einheiten, Abschneidegrenzen, festes Zeitraster; Offline-Kompilierung steuert keine Laborgeräte |
| <a id="photonics-and-quantum-networks"></a>**Photonik & Quantennetzwerke** | Perceval, Piquasso, Lightworks, MerLin, MrMustard, SimQN, NetQASM / SquidASM | Modenreihenfolge, Fock-Cutoff und separate NetSquid-Lizenz |
| <a id="experiment-simulation-and-hardware"></a>**Hardware-Erkennung & Cloud-APIs** | FieldQKit, IBM Quantum, IonQ, OriginQ, Quafu, Tianyan, Guodun, Tencent, LogicalQubit und QDMI | Standardmäßig nur lesende Erkennung; echte QPU-Aufträge nur nach expliziter Freischaltung |
| <a id="reference-material-and-selection"></a>**Formale Beweise & Benchmarks** | [Lean 4 / mathlib / physlib](../../.agents/skills/lean-physics/SKILL.md), [Quantum-Practices (66) & Metriq (410)](../CAPABILITIES.md#参考资料与选型) | Beweise gelten nur für angegebene Definitionen/Axiome; historische Daten ersetzen keine aktuelle Messung |

Die aktuelle Quelldistribution umfasst **[194 integrierte Skills](../../.agents/skills/README.md)**, **91 MCP-Dienstverbindungen** (66 standardmäßig aktiv, 25 optional), **5 native Quanten-Tools** und **[122 SDK-/Quellumgebungen](../integrations/SDK_INVENTORY.md)** (davon **11 L3-Funktionen** unter DSH). [Vollständiger Katalog (Chinesisch)](../CAPABILITIES.md#接口总览) · [SDK-Audit](../integrations/FULL_SDK_ACCESS.md)

---

<a id="optimization-cases"></a>

## Gemessene Optimierungen

| Benchmark | Fixierte Basis (Apple M4) | Originalbibliothek | OpenQuantum | Faktor | Unabhängige Prüfung | Reproduktion |
| --- | --- | ---: | ---: | ---: | --- | --- |
| **QuTiP Wigner** | QuTiP 5.3.1 (Fock 64, 201×201 Gitter) | 171,77 ms | **30,18 ms** | **5,69×** | Max. Abweichung `6,52 · 10⁻¹⁶`; 272 Prüfungen bestanden | [Bericht](../../experiments/qutip-rust-wigner/README.md) · [JSON](../../experiments/qutip-rust-wigner/results/summary.json) |
| **PennyLane Pauli** | PennyLane 0.45.1 (32 Qubits, 125×512 Terme) | 30,62 ms | **6,02 ms** | **5,09×** | 9 Benchmarks termweise identisch; 4368 Pauli-Paare & 40 Zufallsmatrizen (`1,42 · 10⁻¹⁴`) | [Bericht](../../experiments/pennylane-rust-commutator/README.md) · [JSON](../../experiments/pennylane-rust-commutator/results/benchmark.json) |

<a id="qutip-rust-case"></a>

<p align="center"><img src="../../site/assets/wigner-comparison.svg" width="100%" alt="QuTiP Wigner-Funktionsvergleich (64-dimensionaler Fock-Raum, 201×201 Gitter)" /></p>

<a id="pennylane-rust-case"></a>

<p align="center"><img src="../../site/assets/pennylane-timings.svg" width="100%" alt="Vollaufruf-Laufzeiten des PennyLane Pauli-Kommutators über neun Benchmarks" /></p>

---

<a id="use-and-inspect-results"></a>
<a id="execution-records-and-scientific-acceptance"></a>

## Architektur und nachprüfbare Wissenschaft

```mermaid
flowchart TB
  Shared["Gemeinsames OpenQuantum-Plugin<br/>194 Skills · 91 MCP · 122 SDKs · Wissenschaftliche Verträge"]
  Shared --> DSH["DSH Desktop / Web<br/>Natives Registry · Vollständige Sandbox · L3-Wiederholung"]
  Shared --> SUITE["OQ-Plugin-Edition (Skill-Suite + CLI)<br/>6 Schalter · oq.mjs · Codex / Claude Code / OpenCode"]
```

<table>
  <tr>
    <td width="50%" valign="top"><a href="../images/openquantum-workbench-20261222.jpg"><img src="../images/openquantum-workbench-20261222.jpg" alt="OpenQuantum Desktop Workbench" /></a><br /><sub>Desktop Workbench (2026-12-22)</sub></td>
    <td width="50%" valign="top"><a href="../images/openquantum-settings-20261222.jpg"><img src="../images/openquantum-settings-20261222.jpg" alt="Kategorisierte OpenQuantum-Einstellungen" /></a><br /><sub>Kategorisierte Einstellungen mit Suche und Filtern (2026-12-22)</sub></td>
  </tr>
</table>


---

## Aktuelles

- **2026-12** · Veröffentlichung der eigenständigen **6-Schalter-Skill-Suite & abhängigkeitsfreien lokalen CLI (`oq.mjs`)** auf `main` (zweisprachiger Katalog mit 202 Fähigkeiten, 110 fixierte Umgebungen, 4 schreibgeschützte Verifizierer, 0 KB Leerlauf-Kontext für Codex / Claude Code / OpenCode / DSH sowie 10 beschränkte TLA+-Modelle); siehe [Skill-Suite- & CLI-Leitfaden](../integrations/SKILL_SUITE_AND_CLI.md).
- **2026-11-26** · Wiederholbare **L3 wissenschaftliche Abnahme** auf **11 Funktionen** erweitert (Grundzustands-VQE, Quanteninformations-Audit, QCEC-Äquivalenz, QEC-Speicher, Hamilton-Simulation, QPanda QUBO, LDPC-Dekodierung, PyZX, Symmer, PauLie und Graphix) – mit vollständiger Sandbox-Isolierung aller Referenz-Subprozesse.
- **2026-11** · Neue fixierte native SDK-Umgebungen für **MWPF**, **PPVM**, **tropidist** und **ST-GRAPE** sowie ein verifiziertes Upgrade auf **PyZX 0.10.8**.
- **2026-11-09** · Einheitliches Release **[OpenQuantum v0.8.11](../releases/v0.8.11.md)** ([Desktop DMG](https://github.com/xi-zhao/OpenQuantum/releases/tag/v0.8.11)) mit gemeinsamem Ausführungskern sowie **SlowQuant**, **TNQS** und **RcmpsCore**.
- **2026-10** · Zwei reproduzierbare End-to-End-Optimierungen: **5,69× auf QuTiP Wigner-Funktionen** (max. Abweichung `6,52 · 10⁻¹⁶`) und **5,09× auf PennyLane Pauli-Kommutatoren**.
---

<a id="roadmap-and-rsi"></a>
<a id="rsi"></a>

## Roadmap · <a id="extend-the-platform"></a><a id="documentation-and-support"></a>Mitwirken & Zitieren

- **Roadmap**: Ausbau von L2/L3-Prüfungen, CPU/GPU/HPC/QPU-Orchestrierung und Laborgeräte-Schnittstellen. Rekursive Selbstverbesserung (RSI) ist eine langfristige Forschungsrichtung; **die vollständige RSI-Schleife ist nicht implementiert** ([Vision](../roadmap/VISION.md)).
- **Mitwirken**: [Beitragsleitfaden](../../CONTRIBUTING.md) · [Issues](https://github.com/xi-zhao/OpenQuantum/issues) · [Verhaltenskodex](../../CODE_OF_CONDUCT.md) · [Sicherheit](../../SECURITY.md) (`npm run check`).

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

## Lizenz und Danksagung

Eigener Code steht unter der [MIT License](../../LICENSE) (© 2026 Xi Zhao), außer `mitiq-error-mitigation` ([GPL-3.0-only](../../.agents/skills/mitiq-error-mitigation/LICENSE)) und den Metriq-Daten ([CC-BY-4.0](../../src/metriq-data/upstream/LICENSE)). Details in [`THIRD_PARTY_NOTICES.md`](../../THIRD_PARTY_NOTICES.md).

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="../../packages/openquantum-web-branding/assets/lockup-inverse.svg" />
    <img src="../../packages/openquantum-web-branding/assets/lockup.svg" width="220" alt="OpenQuantum" />
  </picture><br />
  <sub>OpenQuantum · Quantencomputing direkt zur Hand.</sub>
</p>
