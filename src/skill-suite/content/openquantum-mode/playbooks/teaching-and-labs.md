# Playbook: Teaching Quantum Concepts and Guided Micro-Labs

Use when the user wants to learn a quantum concept, design a multi-session study plan, build hands-on physics labs, or re-explain a confusing derivation or result in plain language.

## Principles to Load

- `principles/teach-for-transfer.md`
- `principles/shared-conventions-and-decisions.md`
- `principles/sanity-first-physics.md`
- `principles/explain-the-number.md`

## Three Teaching Modes

Pick the mode that matches the user's immediate request:

### Mode 1: Stateful Multi-Session Learning Workspace

Treat the current working directory as a persistent learning workspace (create files lazily only as needed, using `templates/`):

- `MISSION.md` (`templates/MISSION.md`): why the learner is studying this topic, baseline background, and concrete milestone. Ask the user to settle the mission first if missing.
- `RESOURCES.md`: primary high-trust textbooks, seminal papers, and official SDK documentation. Gather and cite primary sources; never rely solely on parametric memory.
- `CONVENTIONS.md` (`templates/CONVENTIONS.md`): canonical notation, units, and bit ordering adhered to across every lesson and lab.
- `learning-records/0001-<slug>.md` (`templates/LEARNING-RECORD.md`): concepts mastered, misconceptions broken, and the next Zone of Proximal Development (ZPD).
- `lessons/`: modular lessons (Markdown or self-contained HTML per the user's workspace convention), keeping each unit short enough to fit working memory and linking back to `CONVENTIONS.md` and primary sources.
- `labs/XX.YY-<slug>/` (`templates/LAB-SCAFFOLD.md`): runnable hands-on exercises split into `explainer/`, `problem/` (with `check.py` red-capable physics assertions), and `solution/`.
- `NOTES.md`: learner preferences, pacing notes, and recurring questions.

Each session:
1. Read `MISSION.md`, `CONVENTIONS.md`, and the latest `learning-records/*.md` to calibrate ZPD.
2. Teach one tightly-scoped idea tied directly to the mission (low cognitive load while acquiring the concept).
3. Convert fluency into storage strength via desirable difficulty: ask the learner to predict a physical outcome before running, or run a tight-feedback micro-lab (`problem/` + `check.py` or `oq.mjs`) that exposes a real physical trap.
4. Record what clicked and what misconception broke in a new `learning-records/` entry.

### Mode 2: On-Demand Concept Breakdown

When the user asks to understand a mechanism, paper section, circuit, or code path right now:

1. Start with a plain definition in one or two sentences that names what it is and what physical problem it solves.
2. Tie it immediately to the concrete case in front of the user.
3. For three or more moving parts, build the picture **diagram by diagram**, adding one physical component per redraw so the learner watches the mechanism assemble.
4. Stop at the smallest complete unit and let the user steer where to go deeper. No lecture theater, no filler framing labels, no unsolicited quizzes.

### Mode 3: Plain-Language Re-Pitch (When Something Does Not Land)

When the user says they are lost or asks for plain speech:

1. Drop all unnecessary jargon immediately while preserving exact physical accuracy and confidence hedges.
2. Anchor strictly to terms defined in `CONVENTIONS.md` (if present).
3. Walk through one concrete physical example step by step instead of repeating abstract definitions.
