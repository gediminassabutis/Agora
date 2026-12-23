/**
 * A short guided tour: dims the page, spotlights one part of it at a time and
 * explains it in a small card. Shown once on first visit; replayable from the
 * Tour button.
 */
export interface TourStep {
  /** CSS selector of the element to spotlight. Omit for a centred card. */
  target?: string;
  title: string;
  text: string;
}

const SEEN_KEY = "agora.tourSeen";

export function tourSeen(): boolean {
  try {
    return localStorage.getItem(SEEN_KEY) === "1";
  } catch {
    return false;
  }
}

function markSeen(): void {
  try {
    localStorage.setItem(SEEN_KEY, "1");
  } catch {
    // Private mode or storage disabled: the tour will just show again next time.
  }
}

let active: (() => void) | null = null;

export interface TourHooks {
  /** Called before each stop, to bring its part of the page on screen. */
  reveal?: (selector: string) => void;
  /** Called when the tour is finished or skipped. */
  done?: () => void;
}

export function startTour(steps: TourStep[], hooks: TourHooks = {}): void {
  active?.();
  const backdrop = document.createElement("div");
  backdrop.className = "tour-backdrop";
  const spot = document.createElement("div");
  spot.className = "tour-spot";
  const card = document.createElement("div");
  card.className = "tour-card";
  card.setAttribute("role", "dialog");
  card.setAttribute("aria-modal", "true");
  card.setAttribute("aria-labelledby", "tour-title");
  document.body.append(backdrop, spot, card);
  const opener = document.activeElement as HTMLElement | null;
  let index = 0;

  const place = () => {
    const step = steps[index];
    const el = step.target ? document.querySelector<HTMLElement>(step.target) : null;
    const margin = 12;
    const c = card.getBoundingClientRect();
    if (!el) {
      spot.hidden = true;
      backdrop.hidden = false;
      card.style.left = `${(window.innerWidth - c.width) / 2}px`;
      card.style.top = `${Math.max(margin, (window.innerHeight - c.height) / 2)}px`;
      return;
    }
    backdrop.hidden = true; // the spotlight's shadow does the dimming
    spot.hidden = false;
    const r = el.getBoundingClientRect();
    const pad = 6;
    spot.style.left = `${r.left - pad}px`;
    spot.style.top = `${r.top - pad}px`;
    spot.style.width = `${r.width + pad * 2}px`;
    spot.style.height = `${r.height + pad * 2}px`;
    // Prefer below, then right, then above, then left; clamp inside the window.
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    let left: number;
    let top: number;
    if (r.bottom + pad + margin + c.height < vh) {
      top = r.bottom + pad + margin;
      left = r.left;
    } else if (r.right + pad + margin + c.width < vw) {
      left = r.right + pad + margin;
      top = r.top;
    } else if (r.top - pad - margin - c.height > 0) {
      top = r.top - pad - margin - c.height;
      left = r.left;
    } else if (r.left - pad - margin - c.width > 0) {
      left = r.left - pad - margin - c.width;
      top = r.top;
    } else {
      // No room on any side, as on a phone: along the bottom, over the end of it.
      left = (vw - c.width) / 2;
      top = vh - c.height - margin;
    }
    card.style.left = `${Math.max(margin, Math.min(left, vw - c.width - margin))}px`;
    card.style.top = `${Math.max(margin, Math.min(top, vh - c.height - margin))}px`;
  };

  const show = () => {
    const step = steps[index];
    const last = index === steps.length - 1;
    card.innerHTML = `
      <div class="tour-count">${index + 1} of ${steps.length}</div>
      <h2 id="tour-title">${step.title}</h2>
      <p>${step.text}</p>
      <div class="tour-actions">
        <button type="button" class="link" data-act="skip">${last ? "" : "Skip tour"}</button>
        <span>
          ${index > 0 ? '<button type="button" data-act="back">Back</button>' : ""}
          <button type="button" class="primary" data-act="next">${last ? "Start exploring" : "Next"}</button>
        </span>
      </div>`;
    if (last) card.querySelector<HTMLElement>('[data-act="skip"]')!.hidden = true;
    if (step.target) hooks.reveal?.(step.target);
    const el = step.target ? document.querySelector<HTMLElement>(step.target) : null;
    if (el) {
      const r = el.getBoundingClientRect();
      if (r.top < 80 || r.bottom > window.innerHeight - 40) el.scrollIntoView({ block: r.height > window.innerHeight / 2 ? "start" : "center" });
    }
    requestAnimationFrame(place);
    card.querySelector<HTMLElement>('[data-act="next"]')!.focus();
  };

  const end = () => {
    markSeen();
    backdrop.remove();
    spot.remove();
    card.remove();
    window.removeEventListener("resize", place);
    window.removeEventListener("scroll", place, true);
    document.removeEventListener("keydown", onKey, true);
    active = null;
    opener?.focus?.({ preventScroll: true });
    hooks.done?.();
  };
  const go = (delta: number) => {
    const next = index + delta;
    if (next >= steps.length) return end();
    if (next < 0) return;
    index = next;
    show();
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Escape") end();
    else if (e.key === "ArrowRight") go(1);
    else if (e.key === "ArrowLeft") go(-1);
    else if (e.key === "Tab") {
      // Keep keyboard focus inside the card while the tour is open.
      const buttons = [...card.querySelectorAll<HTMLElement>("button:not([hidden])")];
      const i = buttons.indexOf(document.activeElement as HTMLElement);
      const j = (i + (e.shiftKey ? -1 : 1) + buttons.length) % buttons.length;
      buttons[j]?.focus();
    } else return;
    e.preventDefault();
    e.stopPropagation();
  };

  card.addEventListener("click", (e) => {
    const act = (e.target as HTMLElement).closest<HTMLElement>("[data-act]")?.dataset.act;
    if (act === "next") go(1);
    else if (act === "back") go(-1);
    else if (act === "skip") end();
  });
  window.addEventListener("resize", place);
  window.addEventListener("scroll", place, true);
  document.addEventListener("keydown", onKey, true);
  active = end;
  show();
}
