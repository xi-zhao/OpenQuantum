// OpenQuantum Brand System 1.2 for DeepSeek Harness Desktop & Web shells.
// Overrides only semantic DSH CSS variables (--dsw-*) and stable semantic
// attributes ([data-phase], [data-slot], .oq-*). Never couples to generated
// upstream CSS module hashes or modifies node_modules/@deepseek-ai.

export const openQuantumBrandThemeStyles = `
  /* Light Quantum Lab (Primary) — aligned with OpenQuantum Brand System 1.1 & mark.svg */
  html body {
    --oq-ink: #061f38;
    --oq-navy: #0b416d;
    --oq-action: #0a2438;
    --oq-action-hover: #103f5b;
    --oq-cyan: #0b7d99;
    --oq-cyan-bright: #00c4d6;
    --oq-violet: #6747f4;
    --oq-surface: #ffffff;
    --oq-surface-subtle: #f1f6fa;
    --oq-surface-selected: #e7f4f9;
    --oq-border-subtle: rgba(10, 36, 56, 0.08);
    --oq-border-strong: rgba(11, 125, 153, 0.36);
    --oq-card-shadow: 0 1px 2px rgba(6, 31, 56, 0.04), 0 6px 20px -12px rgba(6, 31, 56, 0.12);
    --oq-card-shadow-hover: 0 2px 6px rgba(6, 31, 56, 0.06), 0 12px 26px -12px rgba(11, 125, 153, 0.24);
    --oq-focus-ring: color-mix(in srgb, var(--oq-cyan) 16%, transparent);
    --oq-danger-fill: #b9322c;
    --oq-danger-fill-hover: #9f2722;
    --oq-danger-text: #ffffff;
    --oq-titlebar-bg: rgba(248, 251, 253, 0.84);

    /* Remap upstream DeepSeek static blue ramp to OpenQuantum optical cyan-navy */
    --dsw-static-deepseek-50: #edf7fb;
    --dsw-static-deepseek-100: #dcf0f7;
    --dsw-static-deepseek-200: #bce3f0;
    --dsw-static-deepseek-300: #86cfe4;
    --dsw-static-deepseek-400: #1b9bb8;
    --dsw-static-deepseek-450: #0f88a5;
    --dsw-static-deepseek-500: #0b6d8a;
    --dsw-static-deepseek-600: #0b4f6c;
    --dsw-static-deepseek-800: #123347;
    --dsw-static-deepseek-900: #0a2438;

    /* Canvas, sidebar and elevated layers */
    --dsw-alias-bg-base: #f8fbfd;
    --dsw-alias-bg-layer-1: #ffffff;
    --dsw-alias-bg-layer-2: #f4f8fb;
    --dsw-alias-bg-layer-3: #ffffff;
    --dsw-alias-bg-module-platform: #edf4f8;
    --dsw-alias-bg-multi-select: #edf4f8;
    --dsw-alias-bg-overlay: #e4eef5;
    --dsw-alias-bg-skeleton: rgba(10, 36, 56, 0.05);

    /* Hairlines and controls */
    --dsw-alias-border-l1: rgba(10, 36, 56, 0.065);
    --dsw-alias-border-l2-darkmode-thin: rgba(10, 36, 56, 0.11);
    --dsw-alias-border-l2: rgba(10, 36, 56, 0.11);
    --dsw-alias-border-l3: rgba(10, 36, 56, 0.17);
    --dsw-alias-border-l4: rgba(10, 36, 56, 0.25);
    --dsw-alias-border-inverted: rgba(10, 36, 56, 0.12);

    /* OpenQuantum deep-ink primary actions & optical accents */
    --dsw-alias-brand-primary: #0a2438;
    --dsw-alias-brand-primary-invert: #0a2438;
    --dsw-alias-brand-primary-new-colorprimary-new-color: #0b6d8a;
    --dsw-alias-brand-text: #0a2438;
    --dsw-alias-button-primary-fill: #0a2438;
    --dsw-alias-button-primary-hover: #103f5b;
    --dsw-alias-button-primary-dimmed: #dbe7f0;
    --dsw-alias-button-info-fill: #0b6d8a;
    --dsw-alias-button-info-hover: #0d84a6;
    --dsw-alias-button-elevated-fill: #ffffff;
    --dsw-alias-button-floating-fill: #ffffff;
    --dsw-alias-button-floating-hover: #edf5fa;
    --dsw-alias-button-ghost-active-border: #8eb2c7;
    --dsw-alias-button-ghost-active-fill: #e7f3f9;
    --dsw-alias-button-ghost-active-hover: #dcecf5;

    /* Interactive surfaces */
    --dsw-alias-interactive-bg-hover: rgba(10, 36, 56, 0.055);
    --dsw-alias-interactive-bg-hover-solid: #ebf3f8;
    --dsw-alias-interactive-bg-active: rgba(11, 109, 138, 0.12);
    --dsw-alias-interactive-bg-hover-accent: rgba(11, 109, 138, 0.16);

    /* Typography hierarchy */
    --dsw-alias-label-primary: #0a2438;
    --dsw-alias-label-primary-dimmed: #12314a;
    --dsw-alias-label-primary-bluish: #0b416d;
    --dsw-alias-label-primary-foreground: #ffffff;
    --dsw-alias-label-primary-inverted: #ffffff;
    --dsw-alias-label-secondary: #3b556a;
    --dsw-alias-label-tertiary: #526d82;
    --dsw-alias-label-caption: #577185;

    /* Code and markdown precision surfaces */
    --dsw-alias-markdown-citation: #e4f0f6;
    --dsw-alias-markdown-code-block-banner: #eaf2f7;
    --dsw-alias-markdown-code-block: #f2f7fa;
    --dsw-alias-markdown-code-segment-selected: #ffffff;
    --dsw-alias-markdown-code-segment-unselected: #e8f1f7;
    --dsw-alias-markdown-inline-code: #e8f2f7;
    --dsw-alias-markdown-placeholder: #edf4f8;
    --dsw-alias-markdown-tag: #e7f2f8;

    /* Semantic status */
    --dsw-alias-state-business-primary: #0b6d8a;
    --dsw-alias-state-business-tertiary: #dff2f8;
    --dsw-alias-state-success-primary: #156d48;
    --dsw-alias-state-warn-primary: #b87312;
    --dsw-alias-state-error-primary: #b9322c;

    /* Shell-specific surfaces */
    --dsw-specific-bubble: #e8f4f9;
    --dsw-specific-bubble-highlight: #d2ebf5;
    --dsw-specific-input-major: #ffffff;
    --dsw-specific-login-input: #f2f7fa;
    --dsw-specific-menu: #ffffff;
    --dsw-specific-selector: #edf4f8;
    --dsw-specific-sidebar-fill: #f0f5f9;
    --dsw-specific-sidebar-nav-item-hover: #e5eff6;
    --dsw-specific-sidebar-nav-item-active: #dcebf4;
    --dsw-specific-sidebar-nav-item-active-accent: #d0eaf4;
    --dsw-specific-tip: #edf5f9;
    --dsw-alias-scrollbar-bg-l1: rgba(10, 36, 56, 0.16);
    --dsw-alias-scrollbar-hover-l1: rgba(10, 36, 56, 0.28);
    --dsw-alias-scrollbar-bg-l2: rgba(10, 36, 56, 0.18);
    --dsw-alias-scrollbar-hover-l2: rgba(10, 36, 56, 0.30);
  }

  /* Dark Deep Quantum Ink Mode */
  html body[data-ds-dark-theme] {
    --oq-ink: #edf5fa;
    --oq-navy: #84cee9;
    --oq-action: #dcecf5;
    --oq-action-hover: #ffffff;
    --oq-cyan: #38d2e2;
    --oq-cyan-bright: #5be3f0;
    --oq-violet: #9b8aff;
    --oq-surface: #121d2a;
    --oq-surface-subtle: #162433;
    --oq-surface-selected: #173345;
    --oq-border-subtle: rgba(148, 209, 232, 0.11);
    --oq-border-strong: rgba(74, 214, 227, 0.44);
    --oq-card-shadow: 0 1px 2px rgba(0, 0, 0, 0.28), 0 8px 24px -12px rgba(0, 0, 0, 0.45);
    --oq-card-shadow-hover: 0 4px 14px rgba(0, 0, 0, 0.36), 0 0 0 1px rgba(74, 214, 227, 0.22);
    --oq-focus-ring: color-mix(in srgb, var(--oq-cyan) 22%, transparent);
    --oq-danger-fill: #c93b34;
    --oq-danger-fill-hover: #dc4942;
    --oq-danger-text: #ffffff;
    --oq-titlebar-bg: rgba(12, 20, 29, 0.84);

    --dsw-static-deepseek-50: #0f2533;
    --dsw-static-deepseek-100: #143244;
    --dsw-static-deepseek-200: #1b435a;
    --dsw-static-deepseek-300: #296b85;
    --dsw-static-deepseek-400: #38d2e2;
    --dsw-static-deepseek-450: #4ad6e3;
    --dsw-static-deepseek-500: #26b8c9;
    --dsw-static-deepseek-600: #1b8da1;
    --dsw-static-deepseek-800: #143244;
    --dsw-static-deepseek-900: #0d2230;

    --dsw-alias-bg-base: #0c141d;
    --dsw-alias-bg-layer-1: #121d2a;
    --dsw-alias-bg-layer-2: #162433;
    --dsw-alias-bg-layer-3: #1a2a3d;
    --dsw-alias-bg-module-platform: #172636;
    --dsw-alias-bg-multi-select: #182839;
    --dsw-alias-bg-overlay: #1f3348;
    --dsw-alias-bg-skeleton: rgba(148, 209, 232, 0.08);

    --dsw-alias-border-l1: rgba(148, 209, 232, 0.08);
    --dsw-alias-border-l2-darkmode-thin: rgba(148, 209, 232, 0.12);
    --dsw-alias-border-l2: rgba(148, 209, 232, 0.14);
    --dsw-alias-border-l3: rgba(148, 209, 232, 0.22);
    --dsw-alias-border-l4: rgba(148, 209, 232, 0.30);
    --dsw-alias-border-inverted: rgba(148, 209, 232, 0.18);

    --dsw-alias-brand-primary: #dcecf5;
    --dsw-alias-brand-primary-invert: #dcecf5;
    --dsw-alias-brand-primary-new-colorprimary-new-color: #4ad6e3;
    --dsw-alias-brand-text: #edf5fa;
    --dsw-alias-button-primary-fill: #dcecf5;
    --dsw-alias-button-primary-hover: #ffffff;
    --dsw-alias-button-primary-dimmed: #223548;
    --dsw-alias-button-info-fill: #38d2e2;
    --dsw-alias-button-info-hover: #5be3f0;
    --dsw-alias-button-elevated-fill: #1b2c3e;
    --dsw-alias-button-floating-fill: #152332;
    --dsw-alias-button-floating-hover: #1d3044;
    --dsw-alias-button-ghost-active-border: #3a647c;
    --dsw-alias-button-ghost-active-fill: #173042;
    --dsw-alias-button-ghost-active-hover: #1d3c52;

    --dsw-alias-interactive-bg-hover: rgba(148, 209, 232, 0.08);
    --dsw-alias-interactive-bg-hover-solid: #19293a;
    --dsw-alias-interactive-bg-active: rgba(74, 214, 227, 0.16);
    --dsw-alias-interactive-bg-hover-accent: rgba(74, 214, 227, 0.22);

    --dsw-alias-label-primary: #edf5fa;
    --dsw-alias-label-primary-dimmed: #d7e7f2;
    --dsw-alias-label-primary-bluish: #a7dce6;
    --dsw-alias-label-primary-foreground: #061f38;
    --dsw-alias-label-primary-inverted: #061f38;
    --dsw-alias-label-secondary: #b0c9dc;
    --dsw-alias-label-tertiary: #8aa7be;
    --dsw-alias-label-caption: #7694ab;

    --dsw-alias-markdown-citation: #182b3d;
    --dsw-alias-markdown-code-block-banner: #142231;
    --dsw-alias-markdown-code-block: #0f1a26;
    --dsw-alias-markdown-code-segment-selected: #1b2e42;
    --dsw-alias-markdown-code-segment-unselected: #101d2a;
    --dsw-alias-markdown-inline-code: #172738;
    --dsw-alias-markdown-placeholder: #152434;
    --dsw-alias-markdown-tag: #17283a;

    --dsw-alias-state-business-primary: #4ad6e3;
    --dsw-alias-state-business-tertiary: #163747;
    --dsw-alias-state-success-primary: #4dd49b;
    --dsw-alias-state-warn-primary: #efb354;
    --dsw-alias-state-error-primary: #f2847d;

    --dsw-specific-bubble: #152b3c;
    --dsw-specific-bubble-highlight: #1d3c53;
    --dsw-specific-input-major: #121f2d;
    --dsw-specific-login-input: #0e1925;
    --dsw-specific-menu: #172636;
    --dsw-specific-selector: #172636;
    --dsw-specific-sidebar-fill: #091018;
    --dsw-specific-sidebar-nav-item-hover: #122030;
    --dsw-specific-sidebar-nav-item-active: #172a3d;
    --dsw-specific-sidebar-nav-item-active-accent: #183649;
    --dsw-specific-tip: #172636;
    --dsw-alias-scrollbar-bg-l1: rgba(148, 209, 232, 0.22);
    --dsw-alias-scrollbar-hover-l1: rgba(148, 209, 232, 0.36);
    --dsw-alias-scrollbar-bg-l2: rgba(148, 209, 232, 0.24);
    --dsw-alias-scrollbar-hover-l2: rgba(148, 209, 232, 0.38);
  }

  /* Precision sidebar rail & subtle brand atmosphere on empty hero canvas */
  [data-slot="sidebar"] {
    border-right: 1px solid var(--dsw-alias-border-l2);
  }

  [data-phase="hero"] {
    background-image:
      radial-gradient(640px 280px at 50% 28%, rgba(0, 196, 214, 0.085), transparent 72%),
      radial-gradient(480px 240px at 64% 34%, rgba(103, 71, 244, 0.05), transparent 70%),
      radial-gradient(rgba(10, 36, 56, 0.055) 1px, transparent 1px);
    background-size: 100% 100%, 100% 100%, 24px 24px;
    background-position: center, center, center;
  }

  body[data-ds-dark-theme] [data-phase="hero"] {
    background-image:
      radial-gradient(680px 300px at 50% 28%, rgba(0, 205, 221, 0.12), transparent 72%),
      radial-gradient(480px 240px at 64% 34%, rgba(120, 98, 255, 0.085), transparent 70%),
      radial-gradient(rgba(148, 209, 232, 0.065) 1px, transparent 1px);
    background-size: 100% 100%, 100% 100%, 24px 24px;
    background-position: center, center, center;
  }

  /* Retint upstream HeroGlow ellipse from DeepSeek blue to OpenQuantum optical cyan */
  [data-phase="hero"] svg[viewBox="0 0 1051 468"] ellipse {
    fill: #00b8cc;
    fill-opacity: 0.12;
  }

  body[data-ds-dark-theme] [data-phase="hero"] svg[viewBox="0 0 1051 468"] ellipse {
    fill: #00d5e7;
    fill-opacity: 0.16;
  }

  /* Keep upstream hero preview pill hidden cleanly without mutating React DOM */
  [data-phase="hero"] span:has(> svg[viewBox="0 0 23.16 17.04"]) + span + span {
    display: none;
  }

  /* OpenQuantum branded Desktop titlebar — stays strictly in center lane so sidebar logo is never obscured */
  .oq-desktop-titlebar {
    position: fixed;
    inset: 0 0 auto;
    height: 40px;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 0 96px;
    background: transparent;
    color: var(--dsw-alias-label-primary);
    font: 600 13px/1 system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    letter-spacing: -0.015em;
    -webkit-app-region: drag;
    pointer-events: none;
    z-index: 20;
  }

  .oq-titlebar-pill {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    padding: 4px 11px 4px 9px;
    border-radius: 999px;
    background: var(--oq-titlebar-bg);
    border: 1px solid var(--oq-border-subtle);
    backdrop-filter: blur(12px);
    -webkit-backdrop-filter: blur(12px);
    box-shadow: 0 1px 2px rgba(6, 31, 56, 0.04);
    pointer-events: auto;
  }

  .oq-titlebar-mark {
    display: block;
    width: 17px;
    height: 17px;
    object-fit: contain;
    flex-shrink: 0;
  }

  .oq-titlebar-mark-dark {
    display: none;
  }

  body[data-ds-dark-theme] .oq-titlebar-mark-light {
    display: none;
  }

  body[data-ds-dark-theme] .oq-titlebar-mark-dark {
    display: block;
  }

  .oq-titlebar-wordmark {
    font-weight: 650;
    letter-spacing: -0.025em;
  }

  .oq-titlebar-badge {
    display: inline-flex;
    align-items: center;
    height: 18px;
    padding: 0 6px;
    border-radius: 999px;
    border: 1px solid var(--oq-border-strong);
    background: color-mix(in srgb, var(--oq-cyan) 10%, transparent);
    color: var(--dsw-alias-state-business-primary);
    font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
    font-size: 10px;
    font-weight: 650;
    letter-spacing: 0.04em;
    line-height: 1;
  }

  /* OpenQuantum Research Mode Launcher (mounted in native conversation.input.dock) */
  .oq-mode-dock {
    width: 100%;
    max-width: 780px;
    margin: 4px auto 6px;
    padding: 0 4px;
    box-sizing: border-box;
  }

  .oq-mode-dock-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    margin: 0 2px 8px;
  }

  .oq-mode-dock-title {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    color: var(--dsw-alias-label-secondary);
    font-size: 11.5px;
    font-weight: 600;
    letter-spacing: 0.01em;
  }

  .oq-mode-dock-pill {
    display: inline-flex;
    align-items: center;
    padding: 2px 8px;
    border-radius: 999px;
    background: var(--dsw-alias-bg-module-platform);
    border: 1px solid var(--dsw-alias-border-l2);
    color: var(--dsw-alias-label-tertiary);
    font-size: 10.5px;
    font-weight: 500;
    white-space: nowrap;
  }

  .oq-mode-grid {
    display: grid;
    max-height: 40dvh;
    overflow-y: auto;
    padding: 4px;
    margin: -4px;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 8px;
  }

  .oq-mode-card {
    appearance: none;
    position: relative;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 4px;
    width: 100%;
    padding: 10px 12px;
    border-radius: 12px;
    border: 1px solid var(--oq-border-subtle);
    background: color-mix(in srgb, var(--oq-surface) 92%, transparent);
    box-shadow: var(--oq-card-shadow);
    color: var(--dsw-alias-label-primary);
    text-align: start;
    cursor: pointer;
    font: inherit;
    transition: transform 140ms ease, border-color 140ms ease, box-shadow 140ms ease, background-color 140ms ease;
  }

  .oq-mode-card:hover {
    transform: translateY(-1px);
    border-color: var(--oq-border-strong);
    background: var(--oq-surface);
    box-shadow: var(--oq-card-shadow-hover);
  }

  .oq-mode-card:focus-visible {
    outline: 2px solid var(--oq-cyan);
    outline-offset: 2px;
  }

  .oq-mode-card[aria-pressed="true"] {
    border-color: var(--oq-cyan);
    background: var(--oq-surface-selected);
    box-shadow: 0 0 0 1px color-mix(in srgb, var(--oq-cyan) 36%, transparent), var(--oq-card-shadow);
  }

  .oq-mode-card-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    width: 100%;
    min-width: 0;
  }

  .oq-mode-cmd {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
    font-size: 11.5px;
    font-weight: 650;
    color: var(--oq-ink);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .oq-mode-dot {
    width: 7px;
    height: 7px;
    border-radius: 999px;
    flex-shrink: 0;
    background: var(--oq-cyan);
  }

  .oq-mode-card[data-accent="navy"] .oq-mode-dot {
    background: var(--oq-navy);
  }

  .oq-mode-card[data-accent="violet"] .oq-mode-dot {
    background: var(--oq-violet);
  }

  .oq-mode-label {
    color: var(--dsw-alias-label-secondary);
    font-size: 11.5px;
    font-weight: 600;
    white-space: nowrap;
  }

  .oq-mode-desc {
    color: var(--dsw-alias-label-tertiary);
    font-size: 11px;
    line-height: 1.45;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }

  /* OpenQuantum calm 3-rail settings shell */
  .oq-settings-trigger {
    border-radius: 10px;
    transition: background-color 140ms ease;
  }

  .oq-settings-trigger:hover {
    background: var(--dsw-specific-sidebar-nav-item-hover);
  }

  .oq-settings {
    color-scheme: light;
    border-radius: 16px;
    border: 1px solid var(--dsw-alias-border-l2);
    background: var(--dsw-alias-bg-base);
    box-shadow: 0 24px 64px -20px rgba(6, 31, 56, 0.28), 0 0 0 1px rgba(6, 31, 56, 0.04);
  }

  body[data-ds-dark-theme] .oq-settings {
    color-scheme: dark;
    box-shadow: 0 28px 72px -16px rgba(0, 0, 0, 0.68), 0 0 0 1px rgba(148, 209, 232, 0.09);
  }

  .oq-settings-content > :has(> h2) {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    background: var(--dsw-alias-bg-layer-1);
  }

  .oq-settings-content > :has(> h2) h2 {
    margin: 0;
    font-size: 14.5px;
    font-weight: 620;
    letter-spacing: -0.015em;
    line-height: 1.3;
    color: var(--dsw-alias-label-primary);
  }

  .oq-settings-content > :has(> h2) > button[aria-label] {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 28px;
    height: 28px;
    border-radius: 8px;
    border: 1px solid transparent;
    background: transparent;
    color: var(--dsw-alias-label-tertiary);
    cursor: pointer;
    flex-shrink: 0;
    transition: background-color 140ms ease, color 140ms ease, border-color 140ms ease;
  }

  .oq-settings-content > :has(> h2) > button[aria-label]:hover {
    background: var(--dsw-alias-interactive-bg-hover);
    border-color: var(--dsw-alias-border-l1);
    color: var(--dsw-alias-label-primary);
  }

  .oq-settings-content > :has(> h2) > button[aria-label]:active {
    background: var(--dsw-alias-interactive-bg-active);
  }

  .oq-settings-content > :has(> h2) > button[aria-label]:focus-visible {
    outline: 2px solid var(--oq-cyan);
    outline-offset: 2px;
    color: var(--dsw-alias-label-primary);
  }

  .oq-settings-nav {
    background: var(--dsw-specific-sidebar-fill);
    border-right: 1px solid var(--dsw-alias-border-l2);
  }

  .oq-settings-nav button {
    display: flex;
    align-items: center;
    gap: 7px;
    background: transparent;
    font-size: 13px;
    font-weight: 500;
    line-height: 1.35;
    color: var(--dsw-alias-label-secondary);
    transition: background-color 140ms ease, color 140ms ease, border-color 140ms ease, box-shadow 140ms ease;
  }

  .oq-settings-nav button[data-section]::before {
    content: "";
    width: 15px;
    height: 15px;
    flex-shrink: 0;
    background-color: currentColor;
    opacity: 0.72;
    -webkit-mask-repeat: no-repeat;
    mask-repeat: no-repeat;
    -webkit-mask-position: center;
    mask-position: center;
    -webkit-mask-size: 15px 15px;
    mask-size: 15px 15px;
    transition: opacity 140ms ease, background-color 140ms ease;
  }

  .oq-settings-nav button[data-section="general"]::before {
    -webkit-mask-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16' fill='none' stroke='black' stroke-width='1.5' stroke-linecap='round' stroke-linejoin='round'%3E%3Cline x1='2.25' y1='5' x2='4.75' y2='5'/%3E%3Ccircle cx='6.75' cy='5' r='1.75'/%3E%3Cline x1='8.75' y1='5' x2='13.75' y2='5'/%3E%3Cline x1='2.25' y1='11' x2='7.25' y2='11'/%3E%3Ccircle cx='9.25' cy='11' r='1.75'/%3E%3Cline x1='11.25' y1='11' x2='13.75' y2='11'/%3E%3C/svg%3E");
    mask-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16' fill='none' stroke='black' stroke-width='1.5' stroke-linecap='round' stroke-linejoin='round'%3E%3Cline x1='2.25' y1='5' x2='4.75' y2='5'/%3E%3Ccircle cx='6.75' cy='5' r='1.75'/%3E%3Cline x1='8.75' y1='5' x2='13.75' y2='5'/%3E%3Cline x1='2.25' y1='11' x2='7.25' y2='11'/%3E%3Ccircle cx='9.25' cy='11' r='1.75'/%3E%3Cline x1='11.25' y1='11' x2='13.75' y2='11'/%3E%3C/svg%3E");
  }

  .oq-settings-nav button[data-section="models"]::before {
    -webkit-mask-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16' fill='none' stroke='black' stroke-width='1.45' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M7.2 2.5L8.45 6.85L12.8 8.1L8.45 9.35L7.2 13.7L5.95 9.35L1.6 8.1L5.95 6.85Z'/%3E%3Cpath d='M12.4 1.9V5.3M10.7 3.6H14.1'/%3E%3C/svg%3E");
    mask-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16' fill='none' stroke='black' stroke-width='1.45' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M7.2 2.5L8.45 6.85L12.8 8.1L8.45 9.35L7.2 13.7L5.95 9.35L1.6 8.1L5.95 6.85Z'/%3E%3Cpath d='M12.4 1.9V5.3M10.7 3.6H14.1'/%3E%3C/svg%3E");
  }

  .oq-settings-nav button[data-section="openquantum-capabilities"]::before {
    -webkit-mask-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16' fill='none' stroke='black' stroke-width='1.35' stroke-linecap='round' stroke-linejoin='round'%3E%3Cellipse cx='8' cy='8' rx='6.6' ry='2.7' transform='rotate(45 8 8)'/%3E%3Cellipse cx='8' cy='8' rx='6.6' ry='2.7' transform='rotate(-45 8 8)'/%3E%3Ccircle cx='8' cy='8' r='1.35' fill='black' stroke='none'/%3E%3C/svg%3E");
    mask-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16' fill='none' stroke='black' stroke-width='1.35' stroke-linecap='round' stroke-linejoin='round'%3E%3Cellipse cx='8' cy='8' rx='6.6' ry='2.7' transform='rotate(45 8 8)'/%3E%3Cellipse cx='8' cy='8' rx='6.6' ry='2.7' transform='rotate(-45 8 8)'/%3E%3Ccircle cx='8' cy='8' r='1.35' fill='black' stroke='none'/%3E%3C/svg%3E");
  }

  .oq-settings-nav button:hover:not([aria-current]) {
    background: var(--dsw-specific-sidebar-nav-item-hover);
    color: var(--dsw-alias-label-primary);
  }

  .oq-settings-nav button[data-section]:hover::before {
    opacity: 0.96;
  }

  .oq-settings-nav button[aria-current] {
    background: var(--oq-surface-selected);
    color: var(--oq-ink);
    border-color: color-mix(in srgb, var(--oq-cyan) 26%, transparent);
    font-weight: 600;
    box-shadow: 0 1px 2px rgba(6, 31, 56, 0.04);
  }

  body[data-ds-dark-theme] .oq-settings-nav button[aria-current] {
    border-color: color-mix(in srgb, var(--oq-cyan) 34%, transparent);
    box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.04);
  }

  .oq-settings-nav button[data-section][aria-current]::before {
    background-color: var(--oq-cyan);
    opacity: 1;
  }

  .oq-settings-nav .oq-settings-license {
    border-top: 1px solid var(--dsw-alias-border-l1);
    color: var(--dsw-alias-label-caption);
    text-decoration: none;
    letter-spacing: 0.01em;
    transition: color 140ms ease;
  }

  .oq-settings-nav .oq-settings-license:hover {
    color: var(--dsw-alias-state-business-primary);
    text-decoration: underline;
    text-underline-offset: 3px;
  }

  .oq-settings-nav .oq-settings-license:focus-visible {
    outline: 2px solid var(--oq-cyan);
    outline-offset: 2px;
    border-radius: 6px;
  }

  .oq-settings-stage {
    background: var(--dsw-alias-bg-base);
    color: var(--dsw-alias-label-primary);
  }

  .oq-plugin-settings {
    background: var(--dsw-alias-bg-base);
  }

  .oq-settings-stage:not(:has(.oq-plugin-settings)) > * {
    width: 100%;
    max-width: 720px;
  }

  /* Subtle custom thin scrollbars for settings panes and model checklist */
  .oq-settings-stage,
  .oq-settings-nav,
  .oq-models-checklist {
    --dsh-scrollbar-thumb: var(--dsw-alias-scrollbar-bg-l1);
    --dsh-scrollbar-thumb-hover: var(--dsw-alias-scrollbar-hover-l1);
  }

  .oq-settings-stage::-webkit-scrollbar,
  .oq-settings-nav::-webkit-scrollbar,
  .oq-models-checklist::-webkit-scrollbar {
    width: 6px;
    height: 6px;
  }

  .oq-settings-stage::-webkit-scrollbar-track,
  .oq-settings-nav::-webkit-scrollbar-track,
  .oq-models-checklist::-webkit-scrollbar-track {
    background: transparent;
  }

  .oq-settings-stage::-webkit-scrollbar-thumb,
  .oq-settings-nav::-webkit-scrollbar-thumb,
  .oq-models-checklist::-webkit-scrollbar-thumb {
    border-radius: 999px;
    background: var(--dsh-scrollbar-thumb);
  }

  .oq-settings-stage::-webkit-scrollbar-thumb:hover,
  .oq-settings-nav::-webkit-scrollbar-thumb:hover,
  .oq-models-checklist::-webkit-scrollbar-thumb:hover {
    background: var(--dsh-scrollbar-thumb-hover);
  }

  @supports not selector(::-webkit-scrollbar) {
    .oq-settings-stage,
    .oq-settings-nav,
    .oq-models-checklist {
      scrollbar-width: thin;
      scrollbar-color: var(--dsh-scrollbar-thumb) transparent;
    }
  }

  /* Tab 1 (General) unified OpenQuantum grouped settings surface */
  .oq-general-root {
    display: flex;
    flex-direction: column;
    gap: 18px;
    width: 100%;
    max-width: 720px;
    color: var(--dsw-alias-label-primary);
  }

  .oq-settings-stage[data-section="general"] [data-slot="settings.general.item"] {
    display: flex !important;
    flex-direction: column;
    width: 100%;
    max-width: 720px;
    background: var(--oq-surface);
    border: 1px solid var(--dsw-alias-border-l2);
    border-radius: 12px;
    box-shadow: var(--oq-card-shadow);
  }

  .oq-settings-stage[data-section="general"] [data-slot="settings.general.item"] > div {
    padding: 14px 18px;
    border-bottom: 1px solid var(--dsw-alias-border-l1);
    gap: 16px;
  }

  .oq-settings-stage[data-section="general"] [data-slot="settings.general.item"] > div:last-child {
    border-bottom: 0;
  }

  .oq-settings-stage[data-section="general"] [data-slot="settings.general.item"] > div:has(> span > button[aria-haspopup="menu"]) > div:first-child {
    padding-right: 16px;
    gap: 3px;
  }

  .oq-settings-stage[data-section="general"] [data-slot="settings.general.item"] > div:has(> span > button[aria-haspopup="menu"]) > div:first-child > div:first-child {
    font-size: 13.5px;
    font-weight: 600;
    line-height: 1.38;
    color: var(--dsw-alias-label-primary);
  }

  .oq-settings-stage[data-section="general"] [data-slot="settings.general.item"] > div:has(> span > button[aria-haspopup="menu"]) > div:first-child > div:nth-child(2) {
    font-size: 12px;
    font-weight: 400;
    line-height: 1.48;
    color: var(--dsw-alias-label-tertiary);
  }

  .oq-settings-stage[data-section="general"] [data-slot="settings.general.item"] > div:has(> span > button[aria-haspopup="menu"]) > div:first-child > div[role="alert"] {
    color: var(--dsw-alias-state-error-primary);
  }

  .oq-settings-stage[data-section="general"] [data-slot="settings.general.item"] button[aria-haspopup="menu"] {
    height: 34px;
    min-width: 168px;
    justify-content: space-between;
    padding: 0 11px 0 12px;
    gap: 10px;
    border-radius: 8px;
    border: 1px solid var(--dsw-alias-border-l3);
    background-color: var(--dsw-alias-bg-base);
    color: var(--dsw-alias-label-primary);
    font-size: 13px;
    font-weight: 500;
    line-height: 1.3;
    white-space: nowrap;
    transition: background-color 140ms ease, border-color 140ms ease, box-shadow 140ms ease;
  }

  .oq-settings-stage[data-section="general"] [data-slot="settings.general.item"] button[aria-haspopup="menu"]:hover:not(:disabled) {
    border-color: var(--oq-border-strong);
    background: var(--oq-surface-subtle);
  }

  .oq-settings-stage[data-section="general"] [data-slot="settings.general.item"] button[aria-haspopup="menu"][aria-expanded="true"] {
    border-color: var(--oq-cyan);
    background: var(--oq-surface-selected);
    box-shadow: 0 0 0 3px var(--oq-focus-ring);
  }

  .oq-settings-stage[data-section="general"] [data-slot="settings.general.item"] button[aria-haspopup="menu"]:focus-visible {
    outline: 2px solid var(--oq-cyan);
    outline-offset: 2px;
  }

  .oq-settings-stage[data-section="general"] [data-slot="settings.general.item"] button[aria-haspopup="menu"]:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  .oq-settings-stage[data-section="general"] [data-slot="settings.general.item"] button[aria-haspopup="menu"] svg {
    color: var(--dsw-alias-label-tertiary);
    transition: transform 140ms ease, color 140ms ease;
  }

  .oq-settings-stage[data-section="general"] [data-slot="settings.general.item"] button[aria-haspopup="menu"][aria-expanded="true"] svg {
    transform: rotate(180deg);
    color: var(--oq-cyan);
  }

  /* Appearance selector cards (Light / Dark / System) */
  .oq-settings-stage[data-section="general"] [data-slot="settings.general.item"] > div:has(button[aria-pressed]) {
    padding: 16px 18px;
    gap: 11px;
  }

  .oq-settings-stage[data-section="general"] [data-slot="settings.general.item"] > div:has(button[aria-pressed]) > div:first-child {
    font-size: 13.5px;
    font-weight: 600;
    line-height: 1.38;
    color: var(--dsw-alias-label-primary);
  }

  .oq-settings-stage[data-section="general"] [data-slot="settings.general.item"] > div:has(button[aria-pressed]) > div:has(> button[aria-pressed]) {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 10px;
  }

  .oq-settings-stage[data-section="general"] [data-slot="settings.general.item"] button[aria-pressed] {
    flex: initial;
    min-width: 0;
    padding: 14px 12px;
    gap: 7px;
    border-radius: 10px;
    border: 1px solid var(--dsw-alias-border-l2);
    background: var(--dsw-alias-bg-base);
    color: var(--dsw-alias-label-secondary);
    font-size: 13px;
    font-weight: 550;
    line-height: 1.35;
    transition: border-color 140ms ease, background-color 140ms ease, color 140ms ease, box-shadow 140ms ease, transform 140ms ease;
  }

  .oq-settings-stage[data-section="general"] [data-slot="settings.general.item"] button[aria-pressed] svg {
    width: 18px;
    height: 18px;
    opacity: 0.78;
    transition: opacity 140ms ease, color 140ms ease;
  }

  .oq-settings-stage[data-section="general"] [data-slot="settings.general.item"] button[aria-pressed="false"]:hover {
    border-color: var(--oq-border-strong);
    background: var(--oq-surface-subtle);
    color: var(--dsw-alias-label-primary);
    transform: translateY(-1px);
    box-shadow: var(--oq-card-shadow);
  }

  .oq-settings-stage[data-section="general"] [data-slot="settings.general.item"] button[aria-pressed="false"]:hover svg {
    opacity: 1;
  }

  .oq-settings-stage[data-section="general"] [data-slot="settings.general.item"] button[aria-pressed="true"] {
    border-color: var(--oq-cyan);
    background: var(--oq-surface-selected);
    color: var(--oq-ink);
    font-weight: 620;
    box-shadow: 0 0 0 1px color-mix(in srgb, var(--oq-cyan) 34%, transparent), var(--oq-card-shadow);
  }

  .oq-settings-stage[data-section="general"] [data-slot="settings.general.item"] button[aria-pressed="true"] svg {
    color: var(--oq-cyan);
    opacity: 1;
  }

  .oq-settings-stage[data-section="general"] [data-slot="settings.general.item"] button[aria-pressed]:focus-visible {
    outline: 2px solid var(--oq-cyan);
    outline-offset: 2px;
  }

  /* Composer empty-model hint (minimal Desktop) */
  .oq-model-setup-hint {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 12.5px;
    font-weight: 500;
    line-height: 1.4;
    color: var(--dsw-alias-label-tertiary);
    white-space: nowrap;
  }

  /* OpenQuantum Models Settings Panel */
  .oq-models-root {
    display: flex;
    flex-direction: column;
    gap: 18px;
    width: 100%;
    max-width: 720px;
    padding-bottom: 24px;
    color: var(--dsw-alias-label-primary);
  }

  .oq-models-head h2 {
    margin: 0;
    font-size: 18px;
    font-weight: 650;
    letter-spacing: -0.02em;
    line-height: 1.3;
    color: var(--dsw-alias-label-primary);
  }

  .oq-models-sub {
    margin: 4px 0 0;
    font-size: 13px;
    line-height: 1.5;
    color: var(--dsw-alias-label-secondary);
  }

  .oq-models-section {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .oq-models-section-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
  }

  .oq-models-label {
    margin: 0 0 0 2px;
    font-size: 11.5px;
    font-weight: 600;
    letter-spacing: 0.03em;
    color: var(--dsw-alias-label-tertiary);
  }

  .oq-models-group {
    display: flex;
    flex-direction: column;
    background: var(--oq-surface);
    border: 1px solid var(--dsw-alias-border-l2);
    border-radius: 12px;
    box-shadow: var(--oq-card-shadow);
  }

  .oq-models-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 14px;
    padding: 13px 16px;
    border-bottom: 1px solid var(--dsw-alias-border-l1);
  }

  .oq-models-row:last-child {
    border-bottom: 0;
  }

  .oq-models-row-copy {
    display: flex;
    flex-direction: column;
    gap: 3px;
    min-width: 0;
    flex: 1;
  }

  .oq-models-row-copy strong {
    font-size: 13.5px;
    font-weight: 600;
    line-height: 1.35;
    color: var(--dsw-alias-label-primary);
  }

  .oq-models-row-copy span {
    font-size: 12px;
    line-height: 1.45;
    color: var(--dsw-alias-label-tertiary);
  }

  .oq-models-name-line {
    display: flex;
    align-items: center;
    gap: 7px;
    min-width: 0;
  }

  .oq-models-meta {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .oq-m-dot {
    width: 7px;
    height: 7px;
    border-radius: 999px;
    flex-shrink: 0;
    background: var(--dsw-alias-label-caption);
  }

  .oq-m-dot[data-state="ready"] {
    background: var(--dsw-alias-state-success-primary);
    box-shadow: 0 0 0 2.5px color-mix(in srgb, var(--dsw-alias-state-success-primary) 18%, transparent);
  }

  .oq-m-dot[data-state="missing"] {
    background: var(--dsw-alias-state-error-primary);
    box-shadow: 0 0 0 2.5px color-mix(in srgb, var(--dsw-alias-state-error-primary) 18%, transparent);
  }

  .oq-m-pill {
    display: inline-flex;
    align-items: center;
    padding: 2px 8px;
    border-radius: 999px;
    font-size: 11px;
    font-weight: 600;
    line-height: 1.4;
    white-space: nowrap;
    flex-shrink: 0;
    background: var(--oq-surface-subtle);
    color: var(--dsw-alias-label-secondary);
    border: 1px solid var(--dsw-alias-border-l2);
  }

  .oq-m-pill[data-tone="ok"] {
    background: color-mix(in srgb, var(--dsw-alias-state-success-primary) 13%, transparent);
    color: var(--dsw-alias-state-success-primary);
    border-color: color-mix(in srgb, var(--dsw-alias-state-success-primary) 28%, transparent);
  }

  .oq-m-pill[data-tone="info"] {
    background: color-mix(in srgb, var(--oq-cyan) 12%, transparent);
    color: var(--dsw-alias-state-business-primary);
    border-color: color-mix(in srgb, var(--oq-cyan) 28%, transparent);
  }

  .oq-m-pill[data-tone="warn"] {
    background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 13%, transparent);
    color: #945706;
    border-color: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 30%, transparent);
  }

  body[data-ds-dark-theme] .oq-m-pill[data-tone="warn"] {
    color: var(--dsw-alias-state-warn-primary);
  }

  .oq-m-pill[data-tone="muted"] {
    background: var(--oq-surface-subtle);
    color: var(--dsw-alias-label-tertiary);
    border-color: var(--dsw-alias-border-l2);
  }

  .oq-models-actions {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    flex-shrink: 0;
  }

  .oq-models-picker-card {
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding: 14px;
    background: var(--oq-surface);
    border: 1px solid var(--dsw-alias-border-l2);
    border-radius: 12px;
    box-shadow: var(--oq-card-shadow);
  }

  .oq-provider-grid {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 9px;
  }

  .oq-provider-tile {
    appearance: none;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 4px;
    width: 100%;
    padding: 11px 13px;
    border-radius: 10px;
    border: 1px solid var(--dsw-alias-border-l2);
    background: var(--dsw-alias-bg-base);
    color: var(--dsw-alias-label-primary);
    text-align: start;
    font: inherit;
    cursor: pointer;
    transition: transform 140ms ease, border-color 140ms ease, background-color 140ms ease, box-shadow 140ms ease;
  }

  .oq-provider-tile:hover:not(:disabled) {
    transform: translateY(-1px);
    border-color: var(--oq-border-strong);
    background: var(--oq-surface-selected);
    box-shadow: var(--oq-card-shadow);
  }

  .oq-provider-tile:active:not(:disabled) {
    transform: translateY(0);
  }

  .oq-provider-tile:disabled {
    opacity: 0.48;
    cursor: not-allowed;
  }

  .oq-provider-tile:focus-visible {
    outline: 2px solid var(--oq-cyan);
    outline-offset: 2px;
  }

  .oq-provider-tile-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    width: 100%;
  }

  .oq-provider-tile strong {
    font-size: 13px;
    font-weight: 600;
    line-height: 1.35;
    color: var(--dsw-alias-label-primary);
  }

  .oq-provider-tile-hint {
    font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
    font-size: 11px;
    line-height: 1.35;
    color: var(--dsw-alias-label-tertiary);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    max-width: 100%;
  }

  .oq-provider-more-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    flex-wrap: wrap;
    padding-top: 11px;
    border-top: 1px solid var(--dsw-alias-border-l1);
  }

  .oq-models-editor {
    display: flex;
    flex-direction: column;
    gap: 14px;
    padding: 16px 18px;
    background: var(--oq-surface);
    border: 1px solid var(--oq-border-strong);
    border-radius: 12px;
    box-shadow: var(--oq-card-shadow-hover);
  }

  .oq-models-editor-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
  }

  .oq-models-editor-head strong {
    font-size: 14.5px;
    font-weight: 650;
    letter-spacing: -0.01em;
    color: var(--dsw-alias-label-primary);
  }

  .oq-models-form-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 12px;
  }

  .oq-m-field {
    display: flex;
    flex-direction: column;
    gap: 5px;
    min-width: 0;
  }

  .oq-m-field-wide {
    grid-column: 1 / -1;
  }

  .oq-m-field > span,
  .oq-m-field-label-row > span {
    font-size: 12px;
    font-weight: 560;
    color: var(--dsw-alias-label-secondary);
  }

  .oq-m-field-label-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    flex-wrap: wrap;
  }

  .oq-m-field-label-actions {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }

  .oq-m-field-opt {
    font-size: 11px;
    font-weight: 500;
    color: var(--dsw-alias-label-caption);
  }

  .oq-m-field-hint {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 6px;
    font-size: 11.5px;
    line-height: 1.45;
    color: var(--dsw-alias-label-tertiary);
  }

  .oq-m-field-hint[data-tone="warn"] {
    color: #945706;
  }

  body[data-ds-dark-theme] .oq-m-field-hint[data-tone="warn"] {
    color: var(--dsw-alias-state-warn-primary);
  }

  .oq-m-field-hint .oq-m-link-btn {
    padding: 0 3px;
    font-size: 11.5px;
  }

  .oq-m-saved-key-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    flex-wrap: wrap;
    min-height: 36px;
    padding: 5px 8px 5px 12px;
    border-radius: 8px;
    border: 1px solid color-mix(in srgb, var(--dsw-alias-state-success-primary) 26%, var(--dsw-alias-border-l2));
    background: color-mix(in srgb, var(--dsw-alias-state-success-primary) 7%, var(--dsw-alias-bg-base));
  }

  .oq-m-saved-key-copy {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
    font-size: 12.5px;
    font-weight: 520;
    color: var(--dsw-alias-label-primary);
  }

  .oq-m-saved-key-bar .oq-m-btn {
    height: 26px;
    padding: 0 10px;
    font-size: 12px;
  }

  .oq-m-input,
  .oq-m-select {
    box-sizing: border-box;
    width: 100%;
    height: 36px;
    padding: 0 11px;
    border-radius: 8px;
    border: 1px solid var(--dsw-alias-border-l3);
    background-color: var(--dsw-alias-bg-base);
    color: var(--dsw-alias-label-primary);
    color-scheme: light;
    font: inherit;
    font-size: 13px;
    outline: none;
    transition: border-color 140ms ease, box-shadow 140ms ease, background-color 140ms ease;
  }

  body[data-ds-dark-theme] .oq-m-input,
  body[data-ds-dark-theme] .oq-m-select {
    color-scheme: dark;
    background-color: #0d1621;
  }

  .oq-m-input::placeholder {
    color: var(--dsw-alias-label-caption);
    opacity: 1;
  }

  .oq-m-input[readonly] {
    background: var(--oq-surface-subtle);
    color: var(--dsw-alias-label-secondary);
    cursor: default;
  }

  .oq-m-input:hover:not(:disabled):not([readonly]),
  .oq-m-select:hover:not(:disabled) {
    border-color: var(--oq-border-strong);
  }

  .oq-m-input:focus,
  .oq-m-select:focus {
    border-color: var(--oq-cyan);
    box-shadow: 0 0 0 3px var(--oq-focus-ring);
  }

  .oq-m-input:disabled,
  .oq-m-select:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  .oq-m-select {
    appearance: none;
    -webkit-appearance: none;
    padding-right: 30px;
    cursor: pointer;
    background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='14' height='14' viewBox='0 0 14 14' fill='none' stroke='%23526d82' stroke-width='1.5' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M3.5 5.25L7 8.75L10.5 5.25'/%3E%3C/svg%3E");
    background-repeat: no-repeat;
    background-position: right 10px center;
    background-size: 14px 14px;
  }

  body[data-ds-dark-theme] .oq-m-select {
    background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='14' height='14' viewBox='0 0 14 14' fill='none' stroke='%238aa7be' stroke-width='1.5' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M3.5 5.25L7 8.75L10.5 5.25'/%3E%3C/svg%3E");
    background-repeat: no-repeat;
    background-position: right 10px center;
    background-size: 14px 14px;
  }

  .oq-m-select option,
  .oq-m-select optgroup {
    background-color: var(--oq-surface);
    color: var(--dsw-alias-label-primary);
  }

  .oq-m-key-input-wrap {
    position: relative;
    display: flex;
    align-items: center;
    width: 100%;
    min-width: 0;
  }

  .oq-m-key-input {
    padding-right: 78px;
  }

  .oq-m-key-toggle {
    appearance: none;
    position: absolute;
    right: 5px;
    top: 50%;
    transform: translateY(-50%);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 4px;
    height: 26px;
    padding: 0 8px;
    border-radius: 6px;
    border: 1px solid transparent;
    background: transparent;
    color: var(--dsw-alias-label-tertiary);
    font: inherit;
    font-size: 11.5px;
    font-weight: 550;
    line-height: 1;
    white-space: nowrap;
    cursor: pointer;
    transition: background-color 140ms ease, color 140ms ease, border-color 140ms ease;
  }

  .oq-m-key-toggle svg {
    width: 14px;
    height: 14px;
    flex-shrink: 0;
  }

  .oq-m-key-toggle:hover:not(:disabled) {
    background: var(--dsw-alias-interactive-bg-hover);
    border-color: var(--dsw-alias-border-l1);
    color: var(--dsw-alias-label-primary);
  }

  .oq-m-key-toggle[aria-pressed="true"] {
    color: var(--dsw-alias-state-business-primary);
    background: color-mix(in srgb, var(--oq-cyan) 10%, transparent);
  }

  .oq-m-key-toggle:focus-visible {
    outline: 2px solid var(--oq-cyan);
    outline-offset: 1px;
    color: var(--dsw-alias-label-primary);
  }

  .oq-m-mono {
    font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
    font-size: 12px;
  }

  .oq-m-default-select {
    width: auto;
    min-width: 220px;
    max-width: 320px;
    height: 34px;
    flex-shrink: 0;
  }

  .oq-m-more-select {
    width: auto;
    min-width: 176px;
    height: 34px;
    font-size: 12.5px;
  }

  .oq-m-btn {
    appearance: none;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    height: 34px;
    padding: 0 13px;
    border-radius: 8px;
    border: 1px solid var(--dsw-alias-border-l3);
    background: var(--oq-surface);
    color: var(--dsw-alias-label-primary);
    font: inherit;
    font-size: 12.5px;
    font-weight: 560;
    cursor: pointer;
    white-space: nowrap;
    flex-shrink: 0;
    box-shadow: 0 1px 1px rgba(6, 31, 56, 0.03);
    transition: background-color 140ms ease, border-color 140ms ease, color 140ms ease, box-shadow 140ms ease;
  }

  body[data-ds-dark-theme] .oq-m-btn {
    background: var(--oq-surface-subtle);
    box-shadow: none;
  }

  .oq-m-btn:hover:not(:disabled) {
    background: var(--oq-surface-subtle);
    border-color: var(--oq-border-strong);
  }

  body[data-ds-dark-theme] .oq-m-btn:hover:not(:disabled) {
    background: var(--dsw-alias-bg-overlay);
    border-color: var(--oq-border-strong);
  }

  .oq-m-btn:focus-visible {
    outline: 2px solid var(--oq-cyan);
    outline-offset: 2px;
  }

  .oq-m-btn:disabled {
    opacity: 0.48;
    cursor: not-allowed;
  }

  .oq-m-btn-primary {
    background: var(--oq-action);
    border-color: var(--oq-action);
    color: var(--dsw-alias-label-primary-foreground);
  }

  body[data-ds-dark-theme] .oq-m-btn-primary {
    background: var(--oq-action);
    border-color: var(--oq-action);
    color: var(--dsw-alias-label-primary-foreground);
  }

  .oq-m-btn-primary:hover:not(:disabled),
  body[data-ds-dark-theme] .oq-m-btn-primary:hover:not(:disabled) {
    background: var(--oq-action-hover);
    border-color: var(--oq-action-hover);
  }

  .oq-m-btn-danger,
  body[data-ds-dark-theme] .oq-m-btn-danger {
    background: var(--oq-danger-fill);
    border-color: var(--oq-danger-fill);
    color: var(--oq-danger-text);
  }

  .oq-m-btn-danger:hover:not(:disabled),
  body[data-ds-dark-theme] .oq-m-btn-danger:hover:not(:disabled) {
    background: var(--oq-danger-fill-hover);
    border-color: var(--oq-danger-fill-hover);
  }

  .oq-m-btn-danger-ghost {
    color: var(--dsw-alias-state-error-primary);
  }

  .oq-m-btn-danger-ghost:hover:not(:disabled),
  body[data-ds-dark-theme] .oq-m-btn-danger-ghost:hover:not(:disabled) {
    background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 11%, transparent);
    border-color: color-mix(in srgb, var(--dsw-alias-state-error-primary) 34%, transparent);
  }

  .oq-m-link-btn {
    appearance: none;
    border: 0;
    border-radius: 6px;
    background: transparent;
    color: var(--dsw-alias-state-business-primary);
    font: inherit;
    font-size: 12px;
    font-weight: 560;
    padding: 2px 5px;
    cursor: pointer;
    white-space: nowrap;
    transition: color 140ms ease, background-color 140ms ease;
  }

  .oq-m-link-btn:hover:not(:disabled) {
    text-decoration: underline;
    text-underline-offset: 3px;
  }

  .oq-m-link-btn:focus-visible {
    outline: 2px solid var(--oq-cyan);
    outline-offset: 1px;
  }

  .oq-m-link-btn:disabled {
    opacity: 0.48;
    cursor: not-allowed;
  }

  .oq-models-probe-bar {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 10px;
  }

  .oq-m-probe-status {
    font-size: 12px;
    line-height: 1.45;
    color: var(--dsw-alias-label-secondary);
  }

  .oq-m-probe-status[data-tone="ok"] {
    color: var(--dsw-alias-state-success-primary);
    font-weight: 560;
  }

  .oq-m-probe-status[data-tone="error"] {
    color: var(--dsw-alias-state-error-primary);
    font-weight: 520;
  }

  .oq-m-probe-hint {
    font-size: 12px;
    line-height: 1.45;
    color: var(--dsw-alias-label-tertiary);
  }

  .oq-models-catalog-box {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 13px;
    border-radius: 10px;
    border: 1px solid var(--dsw-alias-border-l2);
    background: var(--dsw-alias-bg-base);
  }

  .oq-models-catalog-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  .oq-models-catalog-title {
    font-size: 12px;
    font-weight: 600;
    color: var(--dsw-alias-label-secondary);
  }

  .oq-models-catalog-tools {
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }

  .oq-m-search {
    height: 32px;
    font-size: 12.5px;
  }

  .oq-models-checklist {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 6px;
    max-height: 196px;
    overflow-y: auto;
    padding: 2px 4px 2px 2px;
  }

  .oq-model-check-item {
    display: flex;
    align-items: center;
    gap: 4px;
    min-height: 40px;
    border-radius: 8px;
    border: 1px solid var(--dsw-alias-border-l2);
    background: var(--oq-surface);
    min-width: 0;
    transition: border-color 140ms ease, background-color 140ms ease;
  }

  .oq-model-check-item:hover {
    border-color: var(--oq-border-strong);
  }

  .oq-model-check-item[data-selected="true"],
  .oq-model-check-item:has(input:checked) {
    border-color: color-mix(in srgb, var(--oq-cyan) 38%, transparent);
    background: color-mix(in srgb, var(--oq-surface-selected) 68%, var(--oq-surface));
  }

  .oq-model-check-item:has(input:focus-visible) {
    outline: 2px solid var(--oq-cyan);
    outline-offset: 1px;
  }

  .oq-model-check-label {
    display: flex;
    align-items: center;
    gap: 7px;
    flex: 1;
    min-width: 0;
    padding: 7px 9px;
    cursor: pointer;
  }

  .oq-model-check-item:has(.oq-model-check-remove) .oq-model-check-label {
    padding-right: 4px;
  }

  .oq-model-check-item input {
    accent-color: var(--oq-cyan);
    margin: 0;
    width: 14px;
    height: 14px;
    flex-shrink: 0;
    cursor: pointer;
  }

  .oq-model-check-main {
    display: flex;
    flex-direction: column;
    gap: 1px;
    min-width: 0;
    flex: 1;
  }

  .oq-model-check-id {
    font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
    font-size: 11.5px;
    font-weight: 540;
    line-height: 1.35;
    color: var(--dsw-alias-label-primary);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .oq-model-check-name {
    font-size: 10.5px;
    line-height: 1.3;
    color: var(--dsw-alias-label-tertiary);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .oq-model-check-meta {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    margin-left: auto;
    flex-shrink: 0;
  }

  .oq-model-check-ctx {
    font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
    font-size: 10.5px;
    font-weight: 560;
    line-height: 1.3;
    padding: 1px 6px;
    border-radius: 999px;
    background: var(--oq-surface-subtle);
    border: 1px solid var(--dsw-alias-border-l2);
    color: var(--dsw-alias-label-secondary);
    white-space: nowrap;
    flex-shrink: 0;
  }

  .oq-model-check-tag {
    font-size: 10.5px;
    font-weight: 560;
    line-height: 1.3;
    padding: 1px 6px;
    border-radius: 999px;
    background: color-mix(in srgb, var(--oq-cyan) 12%, transparent);
    border: 1px solid color-mix(in srgb, var(--oq-cyan) 28%, transparent);
    color: var(--dsw-alias-state-business-primary);
    white-space: nowrap;
    flex-shrink: 0;
  }

  .oq-model-check-remove {
    appearance: none;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 20px;
    height: 20px;
    margin-right: 5px;
    padding: 0;
    border: 0;
    border-radius: 5px;
    background: transparent;
    color: var(--dsw-alias-label-tertiary);
    font: inherit;
    font-size: 14px;
    line-height: 1;
    cursor: pointer;
    flex-shrink: 0;
    transition: background-color 140ms ease, color 140ms ease;
  }

  .oq-model-check-remove:hover {
    background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 12%, transparent);
    color: var(--dsw-alias-state-error-primary);
  }

  .oq-model-check-remove:focus-visible {
    outline: 2px solid var(--oq-cyan);
    outline-offset: 1px;
  }

  .oq-models-empty-hint {
    margin: 0;
    font-size: 12px;
    line-height: 1.5;
    color: var(--dsw-alias-label-tertiary);
  }

  .oq-models-manual-row {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
  }

  .oq-models-manual-row .oq-m-input {
    height: 34px;
    flex: 1;
    min-width: 0;
  }

  .oq-models-editor-foot {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
    padding-top: 11px;
    border-top: 1px solid var(--dsw-alias-border-l1);
  }

  .oq-m-default-check {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    font-size: 12.5px;
    color: var(--dsw-alias-label-secondary);
    cursor: pointer;
  }

  .oq-m-default-check input {
    accent-color: var(--oq-cyan);
    margin: 0;
    width: 14px;
    height: 14px;
    cursor: pointer;
  }

  .oq-m-default-check input:focus-visible {
    outline: 2px solid var(--oq-cyan);
    outline-offset: 2px;
  }

  .oq-models-banner {
    padding: 10px 13px;
    border-radius: 9px;
    font-size: 12.5px;
    line-height: 1.45;
    background: var(--oq-surface-subtle);
    color: var(--dsw-alias-label-secondary);
    border: 1px solid var(--dsw-alias-border-l2);
  }

  .oq-models-banner[data-tone="ok"] {
    background: color-mix(in srgb, var(--dsw-alias-state-success-primary) 11%, transparent);
    color: var(--dsw-alias-state-success-primary);
    border-color: color-mix(in srgb, var(--dsw-alias-state-success-primary) 26%, transparent);
  }

  .oq-models-banner[data-tone="error"] {
    background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 11%, transparent);
    color: var(--dsw-alias-state-error-primary);
    border-color: color-mix(in srgb, var(--dsw-alias-state-error-primary) 26%, transparent);
  }

  @media (max-width: 680px) {
    .oq-provider-grid {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
    .oq-models-form-grid,
    .oq-models-checklist {
      grid-template-columns: 1fr;
    }
    .oq-models-row {
      flex-direction: column;
      align-items: stretch;
      gap: 10px;
    }
    .oq-models-actions {
      justify-content: flex-end;
      flex-wrap: wrap;
    }
    .oq-m-default-select,
    .oq-m-more-select {
      max-width: none;
      width: 100%;
    }
    .oq-provider-more-bar {
      flex-direction: column;
      align-items: stretch;
    }
    .oq-settings-nav {
      border-right: 0;
      border-bottom: 1px solid var(--dsw-alias-border-l2);
    }
    .oq-settings-nav .oq-settings-license {
      display: none;
      border-top: 0;
    }
    .oq-settings-stage[data-section="general"] [data-slot="settings.general.item"] > div,
    .oq-settings-stage[data-section="general"] [data-slot="settings.general.item"] > div:has(button[aria-pressed]) {
      padding: 13px 14px;
    }
    .oq-settings-stage[data-section="general"] [data-slot="settings.general.item"] > div:has(> span > button[aria-haspopup="menu"]) > div:first-child {
      padding-right: 8px;
    }
    .oq-settings-stage[data-section="general"] [data-slot="settings.general.item"] button[aria-pressed] {
      padding: 12px 8px;
      font-size: 12.5px;
    }
    .oq-mode-grid {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
    .oq-mode-dock-pill {
      display: none;
    }
  }

  @media (max-width: 600px) {
    .oq-settings-stage[data-section="general"] [data-slot="settings.general.item"] > div:has(> span > button[aria-haspopup="menu"]) > div:first-child {
      padding-right: 0;
    }
    .oq-settings-stage[data-section="general"] [data-slot="settings.general.item"] button[aria-haspopup="menu"] {
      width: 100%;
    }
  }

  @media (max-width: 440px) {
    .oq-mode-grid,
    .oq-provider-grid {
      grid-template-columns: 1fr;
    }
    .oq-settings-stage[data-section="general"] [data-slot="settings.general.item"] > div:has(button[aria-pressed]) > div:has(> button[aria-pressed]) {
      grid-template-columns: 1fr;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .oq-mode-card,
    .oq-settings-trigger,
    .oq-settings-nav button,
    .oq-settings-nav button[data-section]::before,
    .oq-settings-content > :has(> h2) > button[aria-label],
    .oq-provider-tile,
    .oq-m-btn,
    .oq-m-input,
    .oq-m-select,
    .oq-m-key-toggle,
    .oq-model-check-item,
    .oq-model-check-remove,
    .oq-settings-stage[data-section="general"] [data-slot="settings.general.item"] button[aria-haspopup="menu"],
    .oq-settings-stage[data-section="general"] [data-slot="settings.general.item"] button[aria-haspopup="menu"] svg,
    .oq-settings-stage[data-section="general"] [data-slot="settings.general.item"] button[aria-pressed] {
      transition: none;
    }
    .oq-mode-card:hover,
    .oq-provider-tile:hover,
    .oq-settings-stage[data-section="general"] [data-slot="settings.general.item"] button[aria-pressed="false"]:hover {
      transform: none;
    }
  }
`;
