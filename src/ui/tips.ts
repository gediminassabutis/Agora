/**
 * One floating tooltip for the whole page. Any element with a `data-tip`
 * attribute shows its text on hover or keyboard focus; tapping a `.tip-icon`
 * toggles it, for touch screens.
 */
export function installTips(): void {
  const tip = document.createElement("div");
  tip.className = "tip";
  tip.id = "tip";
  tip.setAttribute("role", "tooltip");
  tip.hidden = true;
  document.body.appendChild(tip);
  let current: HTMLElement | null = null;

  const show = (el: HTMLElement) => {
    const text = el.dataset.tip;
    if (!text) return;
    current = el;
    tip.textContent = text;
    tip.hidden = false;
    el.setAttribute("aria-describedby", "tip");
    const r = el.getBoundingClientRect();
    const t = tip.getBoundingClientRect();
    const margin = 8;
    let left = r.left + r.width / 2 - t.width / 2;
    left = Math.max(margin, Math.min(left, window.innerWidth - t.width - margin));
    let top = r.bottom + 6;
    if (top + t.height > window.innerHeight - margin) top = r.top - t.height - 6;
    tip.style.left = `${left}px`;
    tip.style.top = `${Math.max(margin, top)}px`;
  };
  const hide = () => {
    current?.removeAttribute("aria-describedby");
    current = null;
    tip.hidden = true;
  };
  const target = (e: Event) => (e.target as Element | null)?.closest?.<HTMLElement>("[data-tip]") ?? null;

  document.addEventListener("mouseover", (e) => {
    const el = target(e);
    if (el && el !== current) show(el);
    else if (!el && current && !current.contains(document.activeElement)) hide();
  });
  document.addEventListener("focusin", (e) => {
    const el = target(e);
    if (el) show(el);
  });
  document.addEventListener("focusout", hide);
  document.addEventListener("click", (e) => {
    const el = target(e);
    if (el?.classList.contains("tip-icon")) {
      e.preventDefault();
      if (current === el && !tip.hidden) hide();
      else show(el);
    }
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") hide();
  });
  window.addEventListener("scroll", hide, { passive: true, capture: true });
}

/** A small "?" button that explains the thing next to it. */
export function tipIcon(text: string, about: string): string {
  return `<button type="button" class="tip-icon" data-tip="${escapeAttr(text)}" aria-label="What is ${escapeAttr(about)}?">?</button>`;
}

export function escapeAttr(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
}
