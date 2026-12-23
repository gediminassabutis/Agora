/**
 * The phone layout. On a small screen the dashboard is far too long to scroll
 * (controls, charts and tables came to some twenty screens), so `body.phone`
 * splits it into tabs along the bottom, with Run always in reach. The markup is
 * the same as on a computer: `data-tab="x"` says which tab a part belongs to,
 * and styles.css hides the rest.
 */
export type Tab = "now" | "charts" | "budget" | "people" | "change";

// Narrow windows, and phones held sideways.
const small = window.matchMedia("(max-width: 900px), (max-height: 500px) and (pointer: coarse)");

export const isPhone = (): boolean => small.matches;

let tab: Tab = "now";
/** How far down each tab was scrolled, to return to the same place. */
const scrolled = new Map<Tab, number>();
let redraw: () => void = () => {};

const tabButtons = () => document.querySelectorAll<HTMLButtonElement>("#tabs button");

/** Show one tab. Charts are only drawn while visible, so this redraws the page. */
export function showTab(next: Tab, toTop = false): void {
  if (next !== tab) scrolled.set(tab, window.scrollY);
  const moved = next !== tab;
  tab = next;
  document.body.dataset.showing = tab;
  tabButtons().forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.show === tab)));
  if (!isPhone()) return;
  if (moved) redraw();
  if (toTop) window.scrollTo({ top: 0 });
  else if (moved) window.scrollTo({ top: scrolled.get(tab) ?? 0 });
}

/** The World page has fewer tabs: leave one that isn't there. */
export function syncTabs(worldView: boolean): void {
  if (worldView && (tab === "budget" || tab === "people")) showTab("now", true);
}

/** Bring something on screen: switch to its tab and unfold the section it is in, folding the others. */
export function reveal(selector: string): void {
  const el = document.querySelector<HTMLElement>(selector);
  if (!isPhone() || !el) return;
  const owner = el.closest<HTMLElement>("[data-tab]")?.dataset.tab as Tab | undefined;
  if (owner) showTab(owner);
  const section = el.closest<HTMLElement>(".controls section");
  if (section) document.querySelectorAll<HTMLElement>(".controls section").forEach((s) => setOpen(s, s === section));
}

function setOpen(section: HTMLElement, open: boolean): void {
  section.classList.toggle("open", open);
  section.querySelector("h2 > button")?.setAttribute("aria-expanded", String(open));
}

/** Headings of the control sections fold and unfold them on a phone, and are plain headings elsewhere. */
function syncHeadings(): void {
  document.querySelectorAll<HTMLElement>(".controls section > h2").forEach((h) => {
    const section = h.parentElement!;
    const button = h.querySelector("button");
    if (isPhone() && !button) {
      const b = document.createElement("button");
      b.type = "button";
      b.append(...h.childNodes);
      b.addEventListener("click", () => setOpen(section, !section.classList.contains("open")));
      h.append(b);
      setOpen(section, section.classList.contains("open"));
    } else if (!isPhone() && button) {
      button.replaceWith(...button.childNodes);
    }
  });
}

function installSettings(): void {
  const button = document.getElementById("settings-btn")!;
  const panel = document.getElementById("settings")!;
  const set = (open: boolean) => {
    panel.classList.toggle("open", open);
    button.setAttribute("aria-expanded", String(open));
  };
  button.addEventListener("click", () => set(!panel.classList.contains("open")));
  document.addEventListener("click", (e) => {
    const t = e.target as HTMLElement;
    // Its buttons start something worth seeing; its menus are for adjusting, so stay open.
    if (!button.contains(t) && (!panel.contains(t) || t.closest("button"))) set(false);
  });
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || !panel.classList.contains("open")) return;
    set(false);
    button.focus();
  });
}

export function installPhone(render: () => void): void {
  redraw = render;
  installSettings();
  tabButtons().forEach((b) =>
    b.addEventListener("click", () => {
      const next = b.dataset.show as Tab;
      // Pressing the open tab again goes back to its top.
      showTab(next, next === tab);
    }),
  );
  const sync = () => {
    document.documentElement.classList.toggle("phone", isPhone());
    document.body.classList.toggle("phone", isPhone());
    syncHeadings();
  };
  small.addEventListener("change", () => {
    sync();
    render();
  });
  sync();
  // The easiest way in, so it starts unfolded.
  setOpen(document.getElementById("scenario-section")!, true);
  showTab("now");
}
