<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="../../packages/openquantum-web-branding/assets/lockup-inverse.svg" />
    <img src="../../packages/openquantum-web-branding/assets/lockup.svg" width="360" alt="OpenQuantum" />
  </picture>
</h1>

<p align="center">
  <strong>OpenQuantum — Convierte tu agente de código en un grupo local de investigación cuántica con disciplina.</strong><br />
  <sub>Entrega dual unificada: Edición Plugin OQ (6 interruptores + CLI local para Codex / Claude Code / OpenCode) · OpenQuantum Desktop</sub>
</p>

<p align="center">
  <a href="https://github.com/xi-zhao/OpenQuantum/stargazers"><img src="https://img.shields.io/github/stars/xi-zhao/OpenQuantum?style=flat-square&logo=github&color=187a91" alt="GitHub Stars" /></a>
  <a href="https://github.com/xi-zhao/OpenQuantum/releases/tag/v0.8.11"><img src="https://img.shields.io/badge/release-v0.8.11-187a91?style=flat-square" alt="Release v0.8.11" /></a>
  <a href="https://github.com/xi-zhao/OpenQuantum/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/xi-zhao/OpenQuantum/ci.yml?style=flat-square&label=CI" alt="Estado de CI" /></a>
  <a href="../../THIRD_PARTY_NOTICES.md"><img src="https://img.shields.io/badge/license-MIT%20%2B%20component%20licenses-18232e?style=flat-square" alt="MIT y licencias de componentes" /></a>
  <img src="https://img.shields.io/badge/Node.js-24%2B-3c873a?style=flat-square&logo=node.js&logoColor=white" alt="Node.js 24+" />
  <a href="https://xi-zhao.github.io/OpenQuantum/en/"><img src="https://img.shields.io/badge/website-OpenQuantum-0b416d?style=flat-square" alt="Sitio web de OpenQuantum" /></a>
  <a href="../../CONTRIBUTING.md"><img src="https://img.shields.io/badge/PRs-welcome-11bdd4?style=flat-square" alt="PRs Welcome" /></a>
</p>

<p align="center">
  <a href="../../README.md">简体中文</a> ·
  <a href="./README.en.md">English</a> ·
  <a href="./README.ja.md">日本語</a> ·
  <a href="./README.ko.md">한국어</a> ·
  <a href="./README.es.md"><strong>Español</strong></a> ·
  <a href="./README.fr.md">Français</a> ·
  <a href="./README.de.md">Deutsch</a> ·
  <a href="./README.pt.md">Português</a> ·
  <a href="./README.ru.md">Русский</a> ·
  <a href="./README.ar.md">العربية</a>
</p>

<p align="center">
  <a href="#quick-start"><strong>Inicio rápido ↗</strong></a> ·
  <a href="#research-showcase">Investigación</a> ·
  <a href="#why-openquantum">Por qué OpenQuantum</a> ·
  <a href="#what-you-can-do">Funciones</a> ·
  <a href="#optimization-cases">Optimizaciones</a> ·
  <a href="#use-and-inspect-results">Arquitectura</a> ·
  <a href="#roadmap-and-rsi">Hoja de ruta</a> ·
  <a href="#extend-the-platform">Contribuir</a>
</p>

<p align="center">
  <a href="https://xi-zhao.github.io/OpenQuantum/en/">
    <img src="../images/readme/banner-en.svg" width="100%" alt="OpenQuantum — Construyendo juntos una IA fiable para la investigación cuántica. Compatible con Qiskit, PennyLane, QuTiP, Stim, PyMatching, Lean 4 y 122 entornos fijados." />
  </a>
</p>

<table>
  <tr>
    <td align="center" width="25%"><strong>194</strong><br /><sub>Skills integradas (181 auto / 13 índice)</sub></td>
    <td align="center" width="25%"><strong>91</strong><br /><sub>Conexiones MCP (66 activas / 25 opcionales)</sub></td>
    <td align="center" width="25%"><strong>122</strong><br /><sub>Entornos SDK y fuente fijados</sub></td>
    <td align="center" width="25%"><strong>11 L3</strong><br /><sub>Aceptación científica reproducible (DSH)</sub></td>
  </tr>
</table>


---

<a id="quick-start"></a>

## Inicio rápido

Un único núcleo científico de OpenQuantum con **dos formas claras de instalación**. Todas las dependencias científicas se preparan bajo demanda.

<a id="standalone-skill-suite-and-cli"></a>

### Opción 1: Edición Plugin OQ (Skill Suite + CLI local)

Expone solo **6 interruptores explícitos** (`oq-mode`, `grill`, `madscientists`, `lean-verify`, `literature-check`, `oq-setup`) y la CLI sin dependencias `oq.mjs` con 0 KB de contexto inactivo en Codex / Claude Code / OpenCode ([guía completa](../integrations/SKILL_SUITE_AND_CLI.md)):

**Instalación más rápida (pégalo directamente en Claude Code, Codex u OpenCode)**:

```text
Instala OpenQuantum OQ Plugin Edition (6 interruptores de investigación + CLI local, sin demonio):
ejecuta git clone --depth 1 https://github.com/xi-zhao/OpenQuantum.git ~/.openquantum/repo && cd ~/.openquantum/repo && npm ci && npm run skill-suite:install -- --host auto
Luego ejecuta `oq doctor` de solo lectura e indícame qué directorios de host quedaron configurados.
```

**O ejecuta dos comandos en tu terminal** (clonado ligero + `--host auto` detecta tus agentes instalados):

```bash
git clone --depth 1 https://github.com/xi-zhao/OpenQuantum.git && cd OpenQuantum && npm ci
npm run skill-suite:install -- --host auto   # Detecta Codex / Claude Code / OpenCode / Cursor (--host all para todos, --dry-run para vista previa)
```

> Flujo de 6 roles de laboratorio: `/grill` (alcance) → `/madscientists` (falsación) → `/oq-mode` (202 capacidades y verificación independiente) → `/literature-check` (auditoría literal de texto abierto) → `/lean-verify` (pruebas Lean 4.35) · `/oq-setup` (diagnóstico y desinstalación)

<a id="desktop-installer"></a>

### Opción 2: OpenQuantum Desktop (Cliente de escritorio)

Descarga **[OpenQuantum 0.8.11 DMG](https://github.com/xi-zhao/OpenQuantum/releases/download/v0.8.11/OpenQuantum-0.8.11-macOS-arm64.dmg)** (macOS Apple Silicon, incluye Node y uv), verifica [SHA256SUMS](https://github.com/xi-zhao/OpenQuantum/releases/tag/v0.8.11), arrastra `OpenQuantum.app` a Aplicaciones y configura un modelo con Tool Calling u Ollama local en **Settings → Models** ([guía Desktop](../DESKTOP_INSTALLERS.md)).

<a id="install-from-source"></a>

<details>
<summary><strong>Opciones de desarrollador y otros sistemas: ejecutar Desktop / Web desde código fuente</strong></summary>

- **Entorno Web local (`main` más reciente con 11 controles L3)**: `npm run dev`
- **Desktop nativo desde código fuente**: `npm run desktop:setup`, `npm run desktop:verify-install`, `npm run desktop -- --source` ([despliegue](../DEPLOYMENT.md))

</details>

### Primer cálculo verificable en 30 segundos (sin clave de modelo)

```bash
npm run demo:quantum-ground-state
```

<table>
  <tr>
    <td align="center" width="25%"><strong>-1.85727503 Ha</strong><br /><sub>Energía VQE</sub></td>
    <td align="center" width="25%"><strong>-1.85727503 Ha</strong><br /><sub>Referencia exacta</sub></td>
    <td align="center" width="25%"><strong>4.44 × 10⁻¹⁶ Ha</strong><br /><sub>Diferencia absoluta</sub></td>
    <td align="center" width="25%"><strong>15 superadas</strong><br /><sub>Comprobaciones locales</sub></td>
  </tr>
</table>

---

<a id="research-showcase"></a>

## Investigación real con OpenQuantum: 6 manuscritos públicos y QwenQPU

Usamos este mismo flujo local para producir y verificar **6 manuscritos completos con suplementos** en **[xi-zhao/OpenQuantum-papers](https://github.com/xi-zhao/OpenQuantum-papers)** (más el código y benchmarks de **[QwenQPU](https://github.com/xi-zhao/QwenQPU)**).

<a href="https://github.com/xi-zhao/QwenQPU"><img src="../images/readme/papers/qwenqpu-banner.gif" width="100%" alt="QwenQPU: 4 capas Qwen de pesos fijos simulan circuitos de 6 qubits, subiendo 48 pruebas de 4/48 a 48/48 con error máx. 1.42e-5 frente a Qiskit" /></a>

- **[QwenQPU](https://github.com/xi-zhao/QwenQPU)**: 4 capas estándar de Qwen con pesos fijos ejecutan simulación de vector de estado de 6 qubits; pruebas fijas de **4/48 a 48/48**, error máximo frente a Qiskit de **1.42 × 10⁻⁵** ([PDF](https://github.com/xi-zhao/OpenQuantum-papers/blob/main/outputs/qwenqpu/paper/main.pdf)).
- **Otros 5 manuscritos de física cuántica** ([ver los 6](https://github.com/xi-zhao/OpenQuantum-papers)): curva crítica compartida en códigos cuánticos aleatorios (banda 31.8% → 3.4%), espectro E₇ en cadenas Rydberg (razones de masa < 3%), correladores de Majorana disipativos (contaminación ≤ 0.0983%), puntos excepcionales fermiónicos y cruce de modos en conjuntos Rydberg abiertos.

<sub>Los supuestos y rangos numéricos se rigen por cada manuscrito y suplemento; estos registros no sustituyen la revisión por pares.</sub>

---

<a id="why-openquantum"></a>

## Por qué OpenQuantum

Usar un LLM genérico para investigar en computación cuántica suele chocar con tres límites: **reescribir código frágil desde cero, gestionar más de cien SDKs fragmentados y obtener respuestas verosímiles sin comprobación independiente.** OpenQuantum conecta software científico abierto, métodos publicados y comprobaciones independientes en un único **plugin compartido**.

- **Cobertura completa**: 122 entornos fijados (110 Python, 9 Julia, 2 nativos, 1 Lean 4) y 49 ejemplos ejecutables de algoritmos (Qiskit, PennyLane, QuTiP, Stim, PyMatching, TeNPy, Mitiq, PyZX, OpenFermion, Lean 4 y más).
- **Más rápido y comprobable**: aceleraciones medidas en llamada completa (**5.69×** en QuTiP, **5.09×** en PennyLane) con verificación punto a punto.
- **Ciencia verificable**: la *aceptación científica* —determinar que un resultado es científicamente fiable a partir de comprobaciones independientes y procedencia completa— se mantiene separada de la simple ejecución completada de una herramienta.
- **Abierto y multihost**: un solo núcleo alimenta la **Edición Plugin OQ (Skill Suite + CLI `oq.mjs`)** y **OpenQuantum Desktop / Web** con tu propio modelo Tool Calling (BYOM) y licencia MIT para el código propio.


<p align="center"><strong>▶ OpenQuantum en 78 segundos</strong></p>

https://github.com/user-attachments/assets/5c00a30d-eef0-493a-975f-3faeb200cc9e

<p align="center"><sub>Demostración del 2026-11-02 (subtítulos en chino y cifras de esa fecha). <a href="../communications/video/README.md">Fuentes y reproducción</a></sub></p>
---

<a id="what-you-can-do"></a>

## Funciones y ecosistema

| Área de investigación | Herramientas y SDKs destacados | Límites a comprobar |
| --- | --- | --- |
| <a id="algorithm-learning-and-method-comparison"></a>**Algoritmos y comparación** | [49 ejemplos ejecutables](../../examples/quantum-algorithms/README.md): QFT, QPE, HHL, VQE, VQD, QAOA, QSP/QSVT, preparación de estados, qLDPC y schrödingerización | Parámetros por defecto docentes; comprueba error y convergencia en tu problema |
| <a id="circuits-and-quantum-information"></a>**Circuitos, compilación e interoperabilidad** | Qiskit, PennyLane, PyZX, Graphix, MQT QCEC / QMAP / DDSIM, pytket, Compact, QCut, qBraid, Clifft, [PPVM](../../.agents/skills/ppvm-simulation/SKILL.md), auditoría de matrices de densidad | Conjunto de puertas, orden de bits, ruido y alcance de equivalencia |
| <a id="ground-states-chemistry-and-optimization"></a>**Estados fundamentales, química y optimización** | VQE (L3 reproducible), SQD, TeNPy DMRG, OpenFermion, pyChemiQ, Flow-VQE, OpenQARP, Symmer, PauLie, QPanda / Ocean / Kaiwu | Espacio activo, sector de partículas/simetría y referencia independiente |
| **Espectroscopia, redes tensoriales y teoría de campos** | [SlowQuant](../../.agents/skills/slowquant-response/SKILL.md), [TNQS](../../.agents/skills/tnqs-dynamics/SKILL.md), [RcmpsCore](../../.agents/skills/rcmps-field-theory/SKILL.md) | Aproximaciones de respuesta, incrustación planar y diferencia entre brecha de transferencia y brecha hamiltoniana |
| <a id="error-mitigation-and-error-correction"></a>**Mitigación y corrección de errores** | Mitiq, Stim / PyMatching, Deltakit, BP+LSD, Chromobius, [MWPF](../../.agents/skills/mwpf-decoding/SKILL.md), [tropidist](../../.agents/skills/tropidist-distance/SKILL.md), [erasure-recovery](../../.agents/skills/erasure-recovery/SKILL.md), [emlint](../../.agents/skills/emlint-dem-audit/SKILL.md) | Presupuesto de muestreo, modelo de fallos; el diagnóstico DEM estático no prueba distancia ni umbral |
| <a id="hamiltonian-simulation-and-open-systems"></a>**Dinámica, átomos neutros y pulsos** | Trotter / qDrift, Dynamiqs, OQuPy, TJM, Bloqade Analog, Pulser, PairInteraction, [ST-GRAPE](../../.agents/skills/stgrape-control/SKILL.md), QUA / LabOne Q / Qblox / Qililab / OQC QAT | Unidades, cortes y malla temporal fija; la compilación offline no opera equipos físicos |
| <a id="photonics-and-quantum-networks"></a>**Fotónica y redes cuánticas** | Perceval, Piquasso, Lightworks, MerLin, MrMustard, SimQN, NetQASM / SquidASM | Orden de modos, corte de Fock y licencia externa de NetSquid |
| <a id="experiment-simulation-and-hardware"></a>**Hardware y nubes cuánticas** | FieldQKit, IBM Quantum, IonQ, OriginQ, Quafu, Tianyan, Guodun, Tencent, LogicalQubit y QDMI | Descubrimiento en solo lectura por defecto; envío real a QPU bajo activación explícita |
| <a id="reference-material-and-selection"></a>**Pruebas formales y benchmarks** | [Lean 4 / mathlib / physlib](../../.agents/skills/lean-physics/SKILL.md), [Quantum-Practices (66) y Metriq (410)](../CAPABILITIES.md#参考资料与选型) | Pruebas acotadas a definiciones y axiomas declarados; datos históricos no certifican hardware actual |

La distribución fuente actual incluye **[194 Skills integradas](../../.agents/skills/README.md)**, **91 conexiones de servicios MCP** (66 activadas por defecto y 25 opcionales), **5 Tools cuánticas nativas** y **[122 entornos SDK/fuente](../integrations/SDK_INVENTORY.md)** (con **11 funciones L3** reproducibles en DSH). [Catálogo completo (chino)](../CAPABILITIES.md#接口总览) · [Auditoría SDK](../integrations/FULL_SDK_ACCESS.md)

---

<a id="optimization-cases"></a>

## Optimizaciones medidas

| Caso | Baseline fijado (Apple M4) | Biblioteca original | OpenQuantum | Aceleración | Comprobación independiente | Reproducción |
| --- | --- | ---: | ---: | ---: | --- | --- |
| **QuTiP Wigner** | QuTiP 5.3.1 (Fock 64, malla 201×201) | 171.77 ms | **30.18 ms** | **5.69×** | Dif. máx. `6.52 × 10⁻¹⁶`; 272 comprobaciones superadas | [Informe](../../experiments/qutip-rust-wigner/README.md) · [JSON](../../experiments/qutip-rust-wigner/results/summary.json) |
| **PennyLane Pauli** | PennyLane 0.45.1 (32 qubits, 125×512 términos) | 30.62 ms | **6.02 ms** | **5.09×** | 9 benchmarks idénticos; 4368 pares de cadenas de Pauli y 40 matrices aleatorias (`1.42 × 10⁻¹⁴`) | [Informe](../../experiments/pennylane-rust-commutator/README.md) · [JSON](../../experiments/pennylane-rust-commutator/results/benchmark.json) |

<a id="qutip-rust-case"></a>

<p align="center"><img src="../../site/assets/wigner-comparison.svg" width="100%" alt="Comparación de la función de Wigner en QuTiP (espacio de Fock de dimensión 64, malla 201×201)" /></p>

<a id="pennylane-rust-case"></a>

<p align="center"><img src="../../site/assets/pennylane-timings.svg" width="100%" alt="Tiempos completos del conmutador de Pauli en PennyLane en nueve escenarios" /></p>

---

<a id="use-and-inspect-results"></a>
<a id="execution-records-and-scientific-acceptance"></a>

## Arquitectura y ciencia verificable

```mermaid
flowchart TB
  Shared["Plugin compartido OpenQuantum<br/>194 Skills · 91 MCP · 122 SDK · Contratos científicos"]
  Shared --> DSH["DSH Desktop / Web<br/>Registry nativo · Sandbox completo · Reproducción L3"]
  Shared --> SUITE["Edición Plugin OQ (Skill Suite + CLI)<br/>6 interruptores · oq.mjs · Codex / Claude Code / OpenCode"]
```

<table>
  <tr>
    <td width="50%" valign="top"><a href="../images/openquantum-workbench-20261222.jpg"><img src="../images/openquantum-workbench-20261222.jpg" alt="Entorno de investigación OpenQuantum Desktop" /></a><br /><sub>Entorno de investigación Desktop (2026-12-22)</sub></td>
    <td width="50%" valign="top"><a href="../images/openquantum-settings-20261222.jpg"><img src="../images/openquantum-settings-20261222.jpg" alt="Configuración por categorías de OpenQuantum" /></a><br /><sub>Configuración clasificada por uso con búsqueda y filtros (2026-12-22)</sub></td>
  </tr>
</table>


---

## Novedades

- **2026-12** · Se publicó en `main` el **conjunto independiente de 6 Skills y CLI local sin dependencias (`oq.mjs`)** (catálogo bilingüe de 202 capacidades, 110 entornos fijados, 4 verificadores de solo lectura, 0 KB de contexto inactivo en Codex / Claude Code / OpenCode / DSH y 10 modelos TLA+ acotados); véase [Guía de Skill Suite y CLI](../integrations/SKILL_SUITE_AND_CLI.md).
- **2026-11-26** · Se amplió la **aceptación científica L3** reproducible a **11 funciones** (VQE de estado fundamental, auditoría de información cuántica, equivalencia QCEC, memoria QEC, simulación hamiltoniana, QPanda QUBO, decodificación LDPC, PyZX, Symmer, PauLie y Graphix) con aislamiento completo en sandbox para todos los subprocesos de referencia del host.
- **2026-11** · Nuevos entornos SDK nativos fijados para **MWPF**, **PPVM**, **tropidist** y **ST-GRAPE**, junto con la actualización verificada de **PyZX 0.10.8**.
- **2026-11-09** · Lanzamiento unificado **[OpenQuantum v0.8.11](../releases/v0.8.11.md)** ([Desktop DMG](https://github.com/xi-zhao/OpenQuantum/releases/tag/v0.8.11)) con backend compartido de ejecución acotada y soporte para **SlowQuant**, **TNQS** y **RcmpsCore**.
- **2026-10** · Dos optimizaciones reproducibles medidas de extremo a extremo: **5.69× en la función de Wigner de QuTiP** (diferencia máxima `6.52 × 10⁻¹⁶`) y **5.09× en conmutadores de Pauli en PennyLane**.
---

<a id="roadmap-and-rsi"></a>
<a id="rsi"></a>

## Hoja de ruta · <a id="extend-the-platform"></a><a id="documentation-and-support"></a>Contribuir y citar

- **Hoja de ruta**: ampliar cobertura L2/L3, orquestación CPU/GPU/HPC/QPU, interfaces de instrumentación. La mejora recursiva (RSI) sigue siendo una dirección a largo plazo; **el ciclo RSI completo aún no está implementado** ([visión](../roadmap/VISION.md)).
- **Contribuir**: [Guía de contribución](../../CONTRIBUTING.md) · [Issues](https://github.com/xi-zhao/OpenQuantum/issues) · [Código de conducta](../../CODE_OF_CONDUCT.md) · [Seguridad](../../SECURITY.md) (`npm run check`).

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

## Licencia y agradecimientos

El código propio usa [MIT License](../../LICENSE) (© 2026 Xi Zhao), salvo `mitiq-error-mitigation` ([GPL-3.0-only](../../.agents/skills/mitiq-error-mitigation/LICENSE)) y los datos de Metriq ([CC-BY-4.0](../../src/metriq-data/upstream/LICENSE)). Consulta [`THIRD_PARTY_NOTICES.md`](../../THIRD_PARTY_NOTICES.md).

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="../../packages/openquantum-web-branding/assets/lockup-inverse.svg" />
    <img src="../../packages/openquantum-web-branding/assets/lockup.svg" width="220" alt="OpenQuantum" />
  </picture><br />
  <sub>OpenQuantum · La computación cuántica, al alcance de tu mano.</sub>
</p>
