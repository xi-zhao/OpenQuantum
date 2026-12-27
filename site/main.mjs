const isEnglish = document.documentElement.lang?.toLowerCase().startsWith("en");
const copyDoneLabel = isEnglish ? "Copied" : "已复制";
const copySelectLabel = isEnglish ? "Selected, copy manually" : "已选中，请手动复制";

const switches = [...document.querySelectorAll("[data-case]")];
const panels = [...document.querySelectorAll(".case-panel")];
const caseGroup = document.querySelector(".case-switch");
const status = document.querySelector("#case-status");
const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

function selectCase(id, announce = true) {
  const panel = document.querySelector(`#case-${id}`);
  if (!panel) return;
  for (const item of panels) item.hidden = item !== panel;
  for (const button of switches) {
    button.setAttribute("aria-pressed", String(button.dataset.case === id));
  }
  if (announce) {
    const title = panel.querySelector("h3").textContent;
    status.textContent = isEnglish ? `Showing ${title} benchmark.` : `已显示 ${title} 实测。`;
    if (!reduceMotion.matches && panel.animate) {
      move(panel, [
        { opacity: .3, transform: "translateY(12px)" },
        { opacity: 1, transform: "translateY(0)" },
      ], { duration: 420, easing: "cubic-bezier(.22, 1, .36, 1)" });
    }
  }
}

if (caseGroup && switches.length === panels.length && panels.length > 1) {
  selectCase("qutip", false);
  caseGroup.hidden = false;
  for (const button of switches) {
    button.addEventListener("click", () => selectCase(button.dataset.case));
  }
}

// Copy buttons are progressive: without script or clipboard access the text stays selectable.
const copyTimers = new WeakMap();
for (const button of document.querySelectorAll("[data-copy]")) {
  const source = document.getElementById(button.dataset.copy);
  if (!source) continue;
  const label = button.textContent;
  button.hidden = false;
  button.addEventListener("click", async () => {
    let copied = false;
    try {
      await navigator.clipboard.writeText(source.textContent.trim());
      copied = true;
    } catch {
      const range = document.createRange();
      range.selectNodeContents(source);
      getSelection().removeAllRanges();
      getSelection().addRange(range);
    }
    button.dataset.state = copied ? "done" : "selected";
    button.textContent = copied ? copyDoneLabel : copySelectLabel;
    if (status) status.textContent = button.textContent;
    const previous = copyTimers.get(button);
    if (previous !== undefined) clearTimeout(previous);
    const timer = setTimeout(() => {
      if (copyTimers.get(button) === timer) copyTimers.delete(button);
      button.textContent = label;
      delete button.dataset.state;
    }, 2400);
    copyTimers.set(button, timer);
  });
}

const menu = document.querySelector(".mobile-menu");
menu?.querySelectorAll("a").forEach((link) => {
  link.addEventListener("click", () => { menu.open = false; });
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && menu?.open) {
    menu.open = false;
    menu.querySelector("summary").focus();
  }
});

// Animate from visible CSS so failed or unavailable browser APIs never hide content.
const moving = new Set();
function move(element, frames, options) {
  if (!element?.animate || reduceMotion.matches) return;
  const animation = element.animate(frames, options);
  moving.add(animation);
  animation.finished.then(() => moving.delete(animation)).catch(() => moving.delete(animation));
}

let observer = null;
if (!reduceMotion.matches && "IntersectionObserver" in window) {
  const entranceTargets = document.querySelectorAll(
    ".hero h1, .hero-description, .hero-actions, .hero-note, .hero-next, " +
    ".suite-gif-card, .switch-card, " +
    ".intro-statement > *, .index-intro, .project-column, .index-note, " +
    ".section-opening > *, .case-switch, .benchmark-numbers, .case-result, .result-figure, " +
    ".workspace-heading > *, .workspace-story > div, .workspace-panel figure, " +
    ".community > h2, .community-copy > *, .start-field > h2, .install-card, .footer-top, .footer-wordmark"
  );
  observer = new IntersectionObserver((entries) => {
    let order = 0;
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      move(entry.target, [
        { opacity: .15, transform: "translateY(24px)" },
        { opacity: 1, transform: "translateY(0)" },
      ], { duration: 760, delay: Math.min(order++, 2) * 70, easing: "cubic-bezier(.22, 1, .36, 1)" });
      observer?.unobserve(entry.target);
    }
  }, { threshold: .08 });
  entranceTargets.forEach((element) => observer.observe(element));

  const field = document.querySelector(".hero-field");
  const hero = document.querySelector(".hero");
  move(field?.querySelector("img"), [
    { transform: "scale(1.03) translateX(-.4%)" },
    { transform: "scale(1.06) translateX(.4%)" },
  ], { duration: 14000, iterations: Infinity, direction: "alternate", easing: "ease-in-out" });

  if (field && hero && window.matchMedia("(hover: hover)").matches) {
    hero.addEventListener("pointermove", (event) => {
      if (reduceMotion.matches) return;
      const bounds = hero.getBoundingClientRect();
      const x = Math.max(-1, Math.min(1, (event.clientX - bounds.left) / bounds.width * 2 - 1));
      const y = Math.max(-1, Math.min(1, (event.clientY - bounds.top) / bounds.height * 2 - 1));
      field.style.transform = `translate3d(${(-x * 16).toFixed(1)}px, ${(-y * 10).toFixed(1)}px, 0)`;
    });
    hero.addEventListener("pointerleave", () => { field.style.transform = ""; });
  }
}

reduceMotion.addEventListener("change", (event) => {
  if (!event.matches) return;
  observer?.disconnect();
  observer = null;
  for (const animation of moving) animation.cancel();
  const field = document.querySelector(".hero-field");
  if (field) field.style.transform = "";
});
