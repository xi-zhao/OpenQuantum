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
    --dsw-alias-border-l1: rgba(10, 36, 56, 0.06);
    --dsw-alias-border-l2-darkmode-thin: rgba(10, 36, 56, 0.11);
    --dsw-alias-border-l2: rgba(10, 36, 56, 0.11);
    --dsw-alias-border-l3: rgba(10, 36, 56, 0.16);
    --dsw-alias-border-l4: rgba(10, 36, 56, 0.24);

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
    --dsw-alias-label-tertiary: #5d778c;
    --dsw-alias-label-caption: #7c95a8;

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
    --dsw-alias-state-success-primary: #1c7c54;
    --dsw-alias-state-warn-primary: #b87312;
    --dsw-alias-state-error-primary: #b9322c;

    /* Shell-specific surfaces */
    --dsw-specific-bubble: #e8f4f9;
    --dsw-specific-bubble-highlight: #d2ebf5;
    --dsw-specific-input-major: #ffffff;
    --dsw-specific-login-input: #f2f7fa;
    --dsw-specific-selector: #edf4f8;
    --dsw-specific-sidebar-fill: #f0f5f9;
    --dsw-specific-sidebar-nav-item-hover: #e5eff6;
    --dsw-specific-sidebar-nav-item-active: #dcebf4;
    --dsw-specific-sidebar-nav-item-active-accent: #d0eaf4;
    --dsw-specific-tip: #edf5f9;
    --dsw-alias-scrollbar-bg-l1: rgba(10, 36, 56, 0.16);
    --dsw-alias-scrollbar-hover-l1: rgba(10, 36, 56, 0.28);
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

    --dsw-alias-border-l1: rgba(148, 209, 232, 0.07);
    --dsw-alias-border-l2-darkmode-thin: rgba(148, 209, 232, 0.11);
    --dsw-alias-border-l2: rgba(148, 209, 232, 0.13);
    --dsw-alias-border-l3: rgba(148, 209, 232, 0.18);
    --dsw-alias-border-l4: rgba(148, 209, 232, 0.25);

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
    --dsw-alias-label-secondary: #a8c1d4;
    --dsw-alias-label-tertiary: #7c99b0;
    --dsw-alias-label-caption: #5e7c94;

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
    --dsw-specific-selector: #172636;
    --dsw-specific-sidebar-fill: #091018;
    --dsw-specific-sidebar-nav-item-hover: #122030;
    --dsw-specific-sidebar-nav-item-active: #172a3d;
    --dsw-specific-sidebar-nav-item-active-accent: #183649;
    --dsw-specific-tip: #172636;
    --dsw-alias-scrollbar-bg-l1: rgba(148, 209, 232, 0.2);
    --dsw-alias-scrollbar-hover-l1: rgba(148, 209, 232, 0.34);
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
    color: var(--oq-cyan);
    font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
    font-size: 10px;
    font-weight: 650;
    letter-spacing: 0.04em;
    line-height: 1;
  }

  /* OpenQuantum 6-Mode Hero Quick-Launcher (mounted in native conversation.input.dock) */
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
    border-radius: 16px;
    border: 1px solid var(--dsw-alias-border-l2);
    background: var(--dsw-alias-bg-base);
    box-shadow: 0 24px 64px -20px rgba(6, 31, 56, 0.28);
  }

  body[data-ds-dark-theme] .oq-settings {
    box-shadow: 0 28px 72px -16px rgba(0, 0, 0, 0.62);
  }

  .oq-settings-content > :has(> h2) {
    background: var(--dsw-alias-bg-layer-1);
  }

  .oq-settings-content > :has(> h2) h2 {
    font-size: 14.5px;
    font-weight: 600;
    letter-spacing: -0.015em;
    color: var(--dsw-alias-label-primary);
  }

  .oq-settings-nav {
    background: var(--dsw-specific-sidebar-fill);
    border-right: 1px solid var(--dsw-alias-border-l2);
  }

  .oq-settings-nav button {
    display: flex;
    align-items: center;
    background: transparent;
    font-size: 13.5px;
    font-weight: 500;
    line-height: 1.35;
    color: var(--dsw-alias-label-secondary);
    transition: background-color 140ms ease, color 140ms ease, border-color 140ms ease;
  }

  .oq-settings-nav button:hover:not([aria-current]) {
    background: var(--dsw-specific-sidebar-nav-item-hover);
    color: var(--dsw-alias-label-primary);
  }

  .oq-settings-nav button[aria-current] {
    background: var(--oq-surface-selected);
    color: var(--oq-ink);
    border-color: color-mix(in srgb, var(--oq-cyan) 24%, transparent);
    font-weight: 600;
  }

  .oq-settings-license {
    border-top: 1px solid var(--dsw-alias-border-l1);
    color: var(--dsw-alias-label-caption);
    text-decoration: none;
  }

  .oq-settings-license:hover {
    color: var(--dsw-alias-state-business-primary);
    text-decoration: underline;
  }

  .oq-settings-stage {
    background: var(--dsw-alias-bg-base);
    color: var(--dsw-alias-label-primary);
  }

  .oq-settings-stage:not(:has(.oq-plugin-settings)) > * {
    width: 100%;
    max-width: 740px;
  }

  @media (max-width: 680px) {
    .oq-settings-nav {
      border-right: 0;
      border-bottom: 1px solid var(--dsw-alias-border-l2);
    }
    .oq-settings-license {
      border-top: 0;
    }
  }

  @media (max-width: 680px) {
    .oq-mode-grid {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
    .oq-mode-dock-pill {
      display: none;
    }
  }

  @media (max-width: 440px) {
    .oq-mode-grid {
      grid-template-columns: 1fr;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .oq-mode-card,
    .oq-settings-trigger,
    .oq-settings-nav button {
      transition: none;
    }
    .oq-mode-card:hover {
      transform: none;
    }
  }
`;
