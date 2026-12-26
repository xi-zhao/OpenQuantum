<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="../../packages/openquantum-web-branding/assets/lockup-inverse.svg" />
    <img src="../../packages/openquantum-web-branding/assets/lockup.svg" width="360" alt="OpenQuantum" />
  </picture>
</h1>

<p align="center">
  <strong>OpenQuantum — Transformez votre agent de code en groupe local de recherche quantique discipliné.</strong><br />
  <sub>Double format unifié : Édition Plugin OQ (6 commandes + CLI locale pour Codex / Claude Code / OpenCode) · OpenQuantum Desktop</sub>
</p>

<p align="center">
  <a href="https://github.com/xi-zhao/OpenQuantum/stargazers"><img src="https://img.shields.io/github/stars/xi-zhao/OpenQuantum?style=flat-square&logo=github&color=187a91" alt="GitHub Stars" /></a>
  <a href="https://github.com/xi-zhao/OpenQuantum/releases/tag/v0.8.11"><img src="https://img.shields.io/badge/release-v0.8.11-187a91?style=flat-square" alt="Release v0.8.11" /></a>
  <a href="https://github.com/xi-zhao/OpenQuantum/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/xi-zhao/OpenQuantum/ci.yml?style=flat-square&label=CI" alt="État de la CI" /></a>
  <a href="../../THIRD_PARTY_NOTICES.md"><img src="https://img.shields.io/badge/license-MIT%20%2B%20component%20licenses-18232e?style=flat-square" alt="MIT et licences des composants" /></a>
  <img src="https://img.shields.io/badge/Node.js-24%2B-3c873a?style=flat-square&logo=node.js&logoColor=white" alt="Node.js 24+" />
  <a href="https://xi-zhao.github.io/OpenQuantum/en/"><img src="https://img.shields.io/badge/website-OpenQuantum-0b416d?style=flat-square" alt="Site web OpenQuantum" /></a>
  <a href="../../CONTRIBUTING.md"><img src="https://img.shields.io/badge/PRs-welcome-11bdd4?style=flat-square" alt="PRs Welcome" /></a>
</p>

<p align="center">
  <a href="../../README.md">简体中文</a> ·
  <a href="./README.en.md">English</a> ·
  <a href="./README.ja.md">日本語</a> ·
  <a href="./README.ko.md">한국어</a> ·
  <a href="./README.es.md">Español</a> ·
  <a href="./README.fr.md"><strong>Français</strong></a> ·
  <a href="./README.de.md">Deutsch</a> ·
  <a href="./README.pt.md">Português</a> ·
  <a href="./README.ru.md">Русский</a> ·
  <a href="./README.ar.md">العربية</a>
</p>

<p align="center">
  <a href="#quick-start"><strong>Démarrage rapide ↗</strong></a> ·
  <a href="#research-showcase">Publications</a> ·
  <a href="#why-openquantum">Pourquoi OpenQuantum</a> ·
  <a href="#what-you-can-do">Fonctionnalités</a> ·
  <a href="#optimization-cases">Optimisations</a> ·
  <a href="#use-and-inspect-results">Architecture</a> ·
  <a href="#roadmap-and-rsi">Feuille de route</a> ·
  <a href="#extend-the-platform">Contribuer</a>
</p>

<p align="center">
  <a href="https://xi-zhao.github.io/OpenQuantum/en/">
    <img src="../images/readme/banner-en.svg" width="100%" alt="OpenQuantum — Construire ensemble une IA de confiance pour la recherche quantique. Compatible avec Qiskit, PennyLane, QuTiP, Stim, PyMatching, Lean 4 et 122 environnements figés." />
  </a>
</p>

<table>
  <tr>
    <td align="center" width="25%"><strong>194</strong><br /><sub>Skills intégrés (181 auto / 13 index)</sub></td>
    <td align="center" width="25%"><strong>91</strong><br /><sub>Connexions MCP (66 par défaut / 25 opt-in)</sub></td>
    <td align="center" width="25%"><strong>122</strong><br /><sub>Environnements SDK et sources figés</sub></td>
    <td align="center" width="25%"><strong>11 L3</strong><br /><sub>Acceptation scientifique rejouable (DSH)</sub></td>
  </tr>
</table>


---

<a id="quick-start"></a>

## Démarrage rapide

Un seul cœur scientifique OpenQuantum, **deux modes d'installation simples**. Toutes les dépendances scientifiques sont préparées à la demande.

<a id="standalone-skill-suite-and-cli"></a>

### Option 1 : Édition Plugin OQ (Skill Suite + CLI locale)

Expose uniquement **6 commandes explicites** (`oq-mode`, `grill`, `madscientists`, `lean-verify`, `literature-check`, `oq-setup`) et la CLI sans dépendance `oq.mjs` avec 0 Ko de contexte au repos dans Codex / Claude Code / OpenCode ([guide complet](../integrations/SKILL_SUITE_AND_CLI.md)) :

**Installation la plus rapide (collez ceci directement dans Claude Code, Codex ou OpenCode)** :

```text
Installe OpenQuantum OQ Plugin Edition (6 commandes de recherche + CLI locale, sans démon) :
exécute git clone --depth 1 https://github.com/xi-zhao/OpenQuantum.git ~/.openquantum/repo && cd ~/.openquantum/repo && npm ci && npm run skill-suite:install -- --host auto
Puis lance un contrôle `oq doctor` en lecture seule et indique quels répertoires hôtes ont été configurés.
```

**Ou deux commandes dans votre terminal** (clonage superficiel + `--host auto` détecte vos hôtes présents) :

```bash
git clone --depth 1 https://github.com/xi-zhao/OpenQuantum.git && cd OpenQuantum && npm ci
npm run skill-suite:install -- --host auto   # Détecte Codex / Claude Code / OpenCode / Cursor (--host all pour tous, --dry-run pour prévisualiser)
```

> Pipeline de laboratoire en 6 rôles : `/grill` (cadrage) → `/madscientists` (falsification) → `/oq-mode` (202 capacités et vérification indépendante) → `/literature-check` (audit textuel ouvert) → `/lean-verify` (preuves Lean 4.35) · `/oq-setup` (diagnostic et désinstallation)

<a id="desktop-installer"></a>

### Option 2 : OpenQuantum Desktop (Client de bureau)

Téléchargez **[OpenQuantum 0.8.11 DMG](https://github.com/xi-zhao/OpenQuantum/releases/download/v0.8.11/OpenQuantum-0.8.11-macOS-arm64.dmg)** (macOS Apple Silicon, Node et uv inclus), vérifiez [SHA256SUMS](https://github.com/xi-zhao/OpenQuantum/releases/tag/v0.8.11), glissez `OpenQuantum.app` dans Applications et configurez un modèle Tool Calling ou Ollama local dans **Settings → Models** ([guide Desktop](../DESKTOP_INSTALLERS.md)).

<a id="install-from-source"></a>

<details>
<summary><strong>Options développeur et autres OS : lancer Desktop / Web depuis les sources</strong></summary>

- **Atelier Web local (dernier `main` avec 11 contrôles L3)** : `npm run dev`
- **Desktop natif depuis les sources** : `npm run desktop:setup`, `npm run desktop:verify-install`, `npm run desktop -- --source` ([déploiement](../DEPLOYMENT.md))

</details>

### Premier calcul vérifiable en 30 secondes (sans clé de modèle)

```bash
npm run demo:quantum-ground-state
```

<table>
  <tr>
    <td align="center" width="25%"><strong>-1,85727503 Ha</strong><br /><sub>Énergie VQE</sub></td>
    <td align="center" width="25%"><strong>-1,85727503 Ha</strong><br /><sub>Référence exacte</sub></td>
    <td align="center" width="25%"><strong>4,44 · 10⁻¹⁶ Ha</strong><br /><sub>Écart absolu</sub></td>
    <td align="center" width="25%"><strong>15 réussis</strong><br /><sub>Contrôles locaux</sub></td>
  </tr>
</table>

---

<a id="research-showcase"></a>

## Recherche menée avec OpenQuantum : 6 manuscrits publics et QwenQPU

Ce même flux local a servi à produire et vérifier **6 manuscrits complets avec suppléments** publiés sur **[xi-zhao/OpenQuantum-papers](https://github.com/xi-zhao/OpenQuantum-papers)** (avec le code et les benchmarks de **[QwenQPU](https://github.com/xi-zhao/QwenQPU)**).

<a href="https://github.com/xi-zhao/QwenQPU"><img src="../images/readme/papers/qwenqpu-banner.gif" width="100%" alt="QwenQPU : 4 couches Qwen à poids fixes simulent des circuits à 6 qubits, 48 tests passant de 4/48 à 48/48 avec une erreur max. de 1.42e-5 par rapport à Qiskit" /></a>

- **[QwenQPU](https://github.com/xi-zhao/QwenQPU)** : 4 couches Qwen standard à poids fixes exécutent la simulation d'état à 6 qubits ; 48 tests passent de **4/48 à 48/48**, erreur maximale face à Qiskit de **1.42 × 10⁻⁵** ([PDF](https://github.com/xi-zhao/OpenQuantum-papers/blob/main/outputs/qwenqpu/paper/main.pdf)).
- **5 autres manuscrits de physique quantique** ([voir les 6](https://github.com/xi-zhao/OpenQuantum-papers)) : courbe critique commune des codes quantiques aléatoires (bande 31.8 % → 3.4 %), spectre E₇ de chaînes de Rydberg (rapports de masse < 3 %), corrélateurs Majorana dissipatifs (≤ 0.0983 %), points exceptionnels fermioniques et échange de modes dans des ensembles de Rydberg ouverts.

<sub>Les hypothèses et domaines numériques relèvent de chaque manuscrit et ne remplacent pas l'évaluation par les pairs.</sub>

---

<a id="why-openquantum"></a>

## Pourquoi OpenQuantum

Confier la recherche quantique à un LLM générique se heurte généralement à trois obstacles : **réécrire du code fragile à partir de zéro, gérer plus d'une centaine de SDK hétérogènes et obtenir des réponses plausibles sans vérification indépendante.** OpenQuantum relie les bibliothèques open source, les méthodes publiées et les vérifications indépendantes au sein d'un **plugin partagé**.

- **Couverture complète** : 122 environnements figés (110 Python, 9 Julia, 2 natifs, 1 Lean 4) et 49 exemples exécutables d'algorithmes (Qiskit, PennyLane, QuTiP, Stim, PyMatching, TeNPy, Mitiq, PyZX, OpenFermion, Lean 4…).
- **Performance mesurée** : accélérations en appel complet (**5,69×** sur QuTiP, **5,09×** sur PennyLane) avec vérification point par point.
- **Science vérifiable** : l'*acceptation scientifique* — conclure qu'un résultat est scientifiquement fiable sur la base de contrôles indépendants et d'une provenance complète — reste distincte de la simple fin d'exécution d'un outil.
- **Ouvert et multi-hôtes** : un même cœur alimente l'**Édition Plugin OQ (Skill Suite + CLI `oq.mjs`)** et **OpenQuantum Desktop / Web**, avec votre propre modèle Tool Calling (BYOM) et une licence MIT pour le code propre.


<p align="center"><strong>▶ Découvrir OpenQuantum en 78 secondes</strong></p>

https://github.com/user-attachments/assets/5c00a30d-eef0-493a-975f-3faeb200cc9e

<p align="center"><sub>Démonstration du 2026-11-02 (sous-titres chinois, effectifs à cette date). <a href="../communications/video/README.md">Sources et reproduction</a></sub></p>
---

<a id="what-you-can-do"></a>

## Fonctionnalités et écosystème

| Domaine | Outils et SDK représentatifs | Limites à vérifier |
| --- | --- | --- |
| <a id="algorithm-learning-and-method-comparison"></a>**Algorithmes et comparaison** | [49 exemples exécutables](../../examples/quantum-algorithms/README.md) : QFT, QPE, HHL, VQE, VQD, QAOA, QSP/QSVT, préparation d'états, qLDPC, schrödingerisation | Paramètres par défaut pédagogiques ; vérifier erreur et convergence selon la tâche |
| <a id="circuits-and-quantum-information"></a>**Circuits, compilation et interopérabilité** | Qiskit, PennyLane, PyZX, Graphix, MQT QCEC / QMAP / DDSIM, pytket, Compact, QCut, qBraid, Clifft, [PPVM](../../.agents/skills/ppvm-simulation/SKILL.md), audit de matrices densité | Jeux de portes, ordre des bits, modèles de bruit et périmètre d'équivalence |
| <a id="ground-states-chemistry-and-optimization"></a>**États fondamentaux, chimie et optimisation** | VQE (L3 rejouable), SQD, TeNPy DMRG, OpenFermion, pyChemiQ, Flow-VQE, OpenQARP, Symmer, PauLie, QPanda / Ocean / Kaiwu | Espace actif, secteur de particules/symétrie et référence indépendante |
| **Spectroscopie, TN sur graphes et théorie des champs** | [SlowQuant](../../.agents/skills/slowquant-response/SKILL.md), [TNQS](../../.agents/skills/tnqs-dynamics/SKILL.md), [RcmpsCore](../../.agents/skills/rcmps-field-theory/SKILL.md) | Approximations de réponse, plongement planaire, distinction entre gap de transfert et gap hamiltonien |
| <a id="error-mitigation-and-error-correction"></a>**Atténuation et correction d'erreurs** | Mitiq, Stim / PyMatching, Deltakit, BP+LSD, Chromobius, [MWPF](../../.agents/skills/mwpf-decoding/SKILL.md), [tropidist](../../.agents/skills/tropidist-distance/SKILL.md), [erasure-recovery](../../.agents/skills/erasure-recovery/SKILL.md), [emlint](../../.agents/skills/emlint-dem-audit/SKILL.md) | Budget d'échantillonnage et modèle de fautes ; le diagnostic DEM statique ne prouve ni distance ni seuil |
| <a id="hamiltonian-simulation-and-open-systems"></a>**Dynamique, atomes neutres et impulsions** | Trotter / qDrift, Dynamiqs, OQuPy, TJM, Bloqade Analog, Pulser, PairInteraction, [ST-GRAPE](../../.agents/skills/stgrape-control/SKILL.md), QUA / LabOne Q / Qblox / Qililab / OQC QAT | Unités, troncatures, grille temporelle fixe ; la compilation hors ligne ne pilote pas de matériel physique |
| <a id="photonics-and-quantum-networks"></a>**Photonique et réseaux quantiques** | Perceval, Piquasso, Lightworks, MerLin, MrMustard, SimQN, NetQASM / SquidASM | Ordre des modes, troncature de Fock et licence distincte de NetSquid |
| <a id="experiment-simulation-and-hardware"></a>**Matériel et clouds quantiques** | FieldQKit, IBM Quantum, IonQ, OriginQ, Quafu, Tianyan, Guodun, Tencent, LogicalQubit et QDMI | Découverte en lecture seule par défaut ; soumission QPU sur activation explicite |
| <a id="reference-material-and-selection"></a>**Preuves formelles et benchmarks** | [Lean 4 / mathlib / physlib](../../.agents/skills/lean-physics/SKILL.md), [Quantum-Practices (66) et Metriq (410)](../CAPABILITIES.md#参考资料与选型) | Preuves limitées aux définitions et axiomes déclarés ; les données historiques ne certifient pas le matériel actuel |

La distribution source actuelle fournit **[194 Skills intégrés](../../.agents/skills/README.md)**, **91 connexions de services MCP** (66 activées par défaut, 25 optionnelles), **5 Tools quantiques natifs** et **[122 environnements SDK/sources](../integrations/SDK_INVENTORY.md)** (dont **11 fonctionnalités L3** rejouables sur DSH). [Catalogue complet (chinois)](../CAPABILITIES.md#接口总览) · [Audit SDK](../integrations/FULL_SDK_ACCESS.md)

---

<a id="optimization-cases"></a>

## Optimisations mesurées

| Tâche | Référence figée (Apple M4) | Bibliothèque d'origine | OpenQuantum | Accélération | Vérification indépendante | Reproduction |
| --- | --- | ---: | ---: | ---: | --- | --- |
| **QuTiP Wigner** | QuTiP 5.3.1 (Fock 64, grille 201×201) | 171,77 ms | **30,18 ms** | **5,69×** | Écart max `6,52 · 10⁻¹⁶` ; 272 contrôles réussis | [Rapport](../../experiments/qutip-rust-wigner/README.md) · [JSON](../../experiments/qutip-rust-wigner/results/summary.json) |
| **PennyLane Pauli** | PennyLane 0.45.1 (32 qubits, 125×512 termes) | 30,62 ms | **6,02 ms** | **5,09×** | 9 benchmarks identiques ; 4 368 paires de chaînes de Pauli et 40 matrices aléatoires (`1,42 · 10⁻¹⁴`) | [Rapport](../../experiments/pennylane-rust-commutator/README.md) · [JSON](../../experiments/pennylane-rust-commutator/results/benchmark.json) |

<a id="qutip-rust-case"></a>

<p align="center"><img src="../../site/assets/wigner-comparison.svg" width="100%" alt="Comparaison de la fonction de Wigner QuTiP (espace de Fock 64, grille 201×201)" /></p>

<a id="pennylane-rust-case"></a>

<p align="center"><img src="../../site/assets/pennylane-timings.svg" width="100%" alt="Temps d'appel complet du commutateur de Pauli PennyLane sur neuf cas" /></p>

---

<a id="use-and-inspect-results"></a>
<a id="execution-records-and-scientific-acceptance"></a>

## Architecture et science vérifiable

```mermaid
flowchart TB
  Shared["Plugin partagé OpenQuantum<br/>194 Skills · 91 MCP · 122 SDK · Contrats scientifiques"]
  Shared --> DSH["DSH Desktop / Web<br/>Registry natif · Bac à sable complet · Rejeu L3"]
  Shared --> SUITE["Édition Plugin OQ (Skill Suite + CLI)<br/>6 commandes · oq.mjs · Codex / Claude Code / OpenCode"]
```

<table>
  <tr>
    <td width="50%" valign="top"><a href="../images/openquantum-workbench-20261222.jpg"><img src="../images/openquantum-workbench-20261222.jpg" alt="Environnement de recherche OpenQuantum Desktop" /></a><br /><sub>Environnement de recherche Desktop (2026-12-22)</sub></td>
    <td width="50%" valign="top"><a href="../images/openquantum-settings-20261222.jpg"><img src="../images/openquantum-settings-20261222.jpg" alt="Paramètres par catégories OpenQuantum" /></a><br /><sub>Paramètres classés par usage avec recherche et filtres (2026-12-22)</sub></td>
  </tr>
</table>


---

## Actualités

- **2026-12** · Publication sur `main` de la **suite autonome à 6 Skills et CLI locale sans dépendance (`oq.mjs`)** (catalogue bilingue de 202 capacités, 110 environnements figés, 4 vérificateurs en lecture seule, 0 Ko de contexte au repos sur Codex / Claude Code / OpenCode / DSH et 10 modèles TLA+ bornés) ; voir [Guide Skill Suite & CLI](../integrations/SKILL_SUITE_AND_CLI.md).
- **2026-11-26** · Extension de l'**acceptation scientifique L3** rejouable à **11 fonctionnalités** (VQE état fondamental, audit d'information quantique, équivalence QCEC, mémoire QEC, simulation hamiltonienne, QPanda QUBO, décodage LDPC, PyZX, Symmer, PauLie et Graphix), avec confinement complet en bac à sable des sous-processus de référence.
- **2026-11** · Ajout des SDK natifs figés **MWPF**, **PPVM**, **tropidist** et **ST-GRAPE**, ainsi que la mise à niveau vérifiée de **PyZX 0.10.8**.
- **2026-11-09** · Publication unifiée **[OpenQuantum v0.8.11](../releases/v0.8.11.md)** ([Desktop DMG](https://github.com/xi-zhao/OpenQuantum/releases/tag/v0.8.11)) avec exécution bornée partagée et prise en charge de **SlowQuant**, **TNQS** et **RcmpsCore**.
- **2026-10** · Deux optimisations mesurées et reproductibles de bout en bout : **5,69× sur la fonction de Wigner QuTiP** (écart maximal `6,52 · 10⁻¹⁶`) et **5,09× sur le commutateur de Pauli PennyLane**.
---

<a id="roadmap-and-rsi"></a>
<a id="rsi"></a>

## Feuille de route · <a id="extend-the-platform"></a><a id="documentation-and-support"></a>Contribuer et citer

- **Feuille de route** : étendre la couverture L2/L3, l'orchestration CPU/GPU/HPC/QPU et les interfaces d'instrumentation. L'auto-amélioration récursive (RSI) reste une piste de long terme ; **la boucle RSI complète n'est pas implémentée** ([vision](../roadmap/VISION.md)).
- **Contribuer** : [Guide de contribution](../../CONTRIBUTING.md) · [Issues](https://github.com/xi-zhao/OpenQuantum/issues) · [Code de conduite](../../CODE_OF_CONDUCT.md) · [Sécurité](../../SECURITY.md) (`npm run check`).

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

## Licence et remerciements

Le code propre est sous [MIT License](../../LICENSE) (© 2026 Xi Zhao), sauf `mitiq-error-mitigation` ([GPL-3.0-only](../../.agents/skills/mitiq-error-mitigation/LICENSE)) et les données Metriq ([CC-BY-4.0](../../src/metriq-data/upstream/LICENSE)). Voir [`THIRD_PARTY_NOTICES.md`](../../THIRD_PARTY_NOTICES.md).

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="../../packages/openquantum-web-branding/assets/lockup-inverse.svg" />
    <img src="../../packages/openquantum-web-branding/assets/lockup.svg" width="220" alt="OpenQuantum" />
  </picture><br />
  <sub>OpenQuantum · Le calcul quantique, à portée de main.</sub>
</p>
