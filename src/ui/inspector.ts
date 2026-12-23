/**
 * The inspector: a side panel that zooms in on one firm or one household,
 * shows how it is doing month by month and lets you change its settings
 * while the economy runs. Every change goes through an `Economy` method, so
 * it is logged in the timeline and the books stay balanced.
 */
import type { Firm, Household, StudyPlace } from "../sim/agents.ts";
import type { Economy, Obituary } from "../sim/economy.ts";
import { isRetired } from "../sim/people.ts";
import { educationNames, studies } from "../sim/schooling.ts";
import { LineChart } from "./chart.ts";
import { isPhone } from "./phone.ts";
import { tipIcon } from "./tips.ts";

export type Selection = { kind: "household"; id: number } | { kind: "firm"; generation: number };

interface Hooks {
  economy: () => Economy;
  /** Something changed in the economy: redraw the dashboard. */
  changed: () => void;
  num: (v: number) => string;
  pct: (v: number, digits?: number) => string;
  shortMonth: (m: number) => string;
  isRunning: () => boolean;
  toggleRunning: () => void;
  stepMonth: () => void;
}

interface TracePoint {
  month: number;
  a: number;
  b: number;
  c: number;
}

const FIRM_HELP = {
  productivity: "Units of goods one worker of average skill makes per month. Higher productivity means lower costs and, at the same markup, a lower price.",
  markup: "How far the price sits above the cost of making one unit. Normally the firm raises it when goods sell out and cuts it when stock piles up. Fix it to see what happens to a firm that refuses to change its prices. Shoppers here compare prices closely, so a firm priced 10-15% above its rivals loses most of its customers within months.",
  wage: "Pay per unit of skill per month; a worker with skill 1.5 earns 1.5 times this. Normally the firm raises it when it can't hire and trims it when overstaffed. Fix it high to poach workers, or low to watch them leave.",
  cash: "Hand the firm money from the government, or take some away. The money comes from (or goes to) the government's account, so nothing is created out of thin air.",
  forgive: "The bank writes off everything this firm owes. The bank takes the loss.",
};

const HH_HELP = {
  skill: "How productive this person is at work. Pay is the firm's wage offer times skill, so doubling skill doubles their wage, and their employer produces more.",
  study: "Send them to college for two years or university for three, whatever their talent or savings. They leave their job, get the student grant and pay fees, and come back with more skill. If the fees can't be paid they leave early.",
  spending: "How much of their income and savings this household spends, compared with a normal household. 0% means they save everything; 200% means they spend twice the usual amount.",
  work: "Untick to have this person stop working (think living off savings). They leave their job, don't look for another, and live on benefits and savings.",
  age: "People stop working at 67 and live on the state pension, their savings and any shares they own. The older they get, the more likely they are to die. Their savings and shares then go to their children, or to a younger relative.",
  children: "Children under 18 at home. They bring in child benefit, but the household spends a little more and pays more rent for a bigger home. At 18 they move out, to work or to study.",
  renter: "Tenants pay rent every month. Those on low incomes with little saved get housing benefit, if there is any.",
  forgive: "Their bank writes off everything this household owes and takes the loss.",
  cash: "Give this household money from the government, or take some away as a one-off tax.",
};

export class Inspector {
  private panel: HTMLElement;
  private selection: Selection | null = null;
  private trace: TracePoint[] = [];
  private charts: LineChart[] = [];
  /** Kind of panel currently built, so a bankruptcy rebuilds it once. */
  private built: string | null = null;

  constructor(private hooks: Hooks) {
    this.panel = document.createElement("aside");
    this.panel.id = "inspector";
    this.panel.className = "inspector";
    this.panel.hidden = true;
    this.panel.setAttribute("aria-label", "Inspector");
    document.body.appendChild(this.panel);
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && !this.panel.hidden && !document.querySelector(".tour-card:not([hidden])")) this.close();
    });
    // On a phone the panel fills the screen, so the Back button should close it, not leave the page.
    if (history.state?.zoom) history.replaceState(null, "");
    window.addEventListener("popstate", () => {
      if (this.selection && !history.state?.zoom) this.close();
    });
  }

  get current(): Selection | null {
    return this.selection;
  }

  open(sel: Selection): void {
    this.selection = sel;
    this.trace = [];
    this.built = null;
    this.panel.hidden = false;
    if (isPhone() && !history.state?.zoom) history.pushState({ zoom: true }, "");
    this.panel.scrollTop = 0;
    document.body.classList.add("inspecting");
    this.record();
    this.update();
    this.panel.querySelector<HTMLElement>(".insp-close")?.focus({ preventScroll: true });
  }

  close(): void {
    this.selection = null;
    this.panel.hidden = true;
    this.panel.innerHTML = "";
    this.built = null;
    document.body.classList.remove("inspecting");
    if (history.state?.zoom) history.back();
  }

  /** A fresh economy (reset, scenario or model switch): the old agent no longer exists. */
  economyReplaced(): void {
    if (this.selection) this.open(this.selection);
  }

  /** Call after every simulated month so the panel's charts have history. */
  record(): void {
    const sel = this.selection;
    if (!sel) return;
    const e = this.hooks.economy();
    const market = e.history[e.history.length - 1].priceLevel;
    if (sel.kind === "firm") {
      const f = e.firmByGeneration(sel.generation);
      if (!f) return;
      this.trace.push({ month: e.month, a: f.price, b: market, c: f.workers.length });
    } else {
      const h = e.householdById(sel.id);
      if (!h) return;
      this.trace.push({ month: e.month, a: h.cash, b: h.income, c: h.consumption });
    }
    if (this.trace.length > 240) this.trace.shift();
  }

  /** Refresh the numbers. Controls the user is touching are left alone. */
  update(): void {
    const sel = this.selection;
    if (!sel) return;
    const e = this.hooks.economy();
    if (sel.kind === "firm") {
      const f = e.firmByGeneration(sel.generation);
      if (!f) {
        if (this.built !== "gone") {
          this.buildGone(sel.generation);
          this.drawCharts();
        }
        return;
      }
      if (this.built !== "firm") this.buildFirm(f);
      this.fillFirm(f);
    } else {
      const h = e.householdById(sel.id);
      if (!h) {
        const o = e.obituaries.get(sel.id);
        if (!o) return this.close();
        if (this.built !== "gone") {
          this.buildDied(sel.id, o);
          this.drawCharts();
        }
        return;
      }
      if (this.built !== "household") this.buildHousehold(h);
      this.fillHousehold(h);
    }
    this.syncTransport();
    this.drawCharts();
  }

  /** Keep the panel's Run/Pause button and clock in step with the main ones. */
  syncTransport(): void {
    const run = this.panel.querySelector<HTMLButtonElement>("[data-run]");
    if (!run) return;
    run.textContent = this.hooks.isRunning() ? "❚❚ Pause" : "▶ Run";
    const e = this.hooks.economy();
    this.panel.querySelector("[data-clock]")!.textContent = `Year ${Math.floor(e.month / 12)}, month ${e.month % 12}`;
  }

  // ------------------------------------------------------------ building

  private header(title: string, subtitle: string): string {
    return `<div class="insp-head">
      <div><span class="insp-kicker">Zoomed in</span><h2>${title}</h2><p class="muted">${subtitle}</p></div>
      <button type="button" class="insp-close" aria-label="Close inspector">✕</button>
    </div>
    <div class="insp-transport">
      <button type="button" class="primary" data-run></button>
      <button type="button" data-step>+1 month</button>
      <span class="muted" data-clock></span>
    </div>`;
  }

  private wire(): void {
    this.panel.querySelector(".insp-close")!.addEventListener("click", () => this.close());
    this.panel.querySelector("[data-run]")!.addEventListener("click", () => this.hooks.toggleRunning());
    this.panel.querySelector("[data-step]")!.addEventListener("click", () => this.hooks.stepMonth());
    this.syncTransport();
    this.panel.querySelectorAll<HTMLButtonElement>("[data-goto-firm]").forEach((b) =>
      b.addEventListener("click", () => this.open({ kind: "firm", generation: Number(b.dataset.gotoFirm) })),
    );
  }

  private chartBlock(id: string, title: string): string {
    return `<figure class="insp-chart"><figcaption><h3>${title}</h3><p class="muted" data-track-note></p><div class="legend" id="${id}-legend"></div></figcaption><div class="plot"><canvas id="${id}"></canvas></div></figure>`;
  }

  private makeCharts(defs: Array<{ id: string; format: (v: number) => string; includeZero?: boolean }>): void {
    this.charts = defs.map(
      (d) =>
        new LineChart(this.panel.querySelector<HTMLCanvasElement>(`#${d.id}`)!, {
          format: d.format,
          includeZero: d.includeZero,
          xLabel: (i) => this.hooks.shortMonth(this.trace[i]?.month ?? i),
          legend: this.panel.querySelector<HTMLElement>(`#${d.id}-legend`),
        }),
    );
  }

  private slider(key: string, label: string, help: string, min: number, max: number, step: number, pin?: string): string {
    const pinBox = pin
      ? `<label class="insp-pin"><input type="checkbox" data-pin="${key}" /> ${pin}</label>`
      : "";
    return `<div class="slider insp-slider" data-key="${key}">
      <span class="slider-head"><span>${label}${tipIcon(help, label)}</span><output></output></span>
      ${pinBox}
      <input type="range" min="${min}" max="${max}" step="${step}" data-input="${key}" />
    </div>`;
  }

  private moneyBlock(help: string): string {
    return `<div class="insp-money">
      <span class="slider-head"><span>Cash${tipIcon(help, "Cash")}</span></span>
      <div class="insp-row"><input type="number" min="0" step="100" data-amount /><button type="button" data-give>Give</button><button type="button" data-take>Take</button></div>
    </div>`;
  }

  private wireMoney(target: Selection, defaultAmount: number): void {
    const amount = this.panel.querySelector<HTMLInputElement>("[data-amount]")!;
    amount.value = String(Math.max(100, Math.round(defaultAmount / 100) * 100));
    const move = (sign: number) => {
      const v = Math.abs(Number(amount.value));
      if (!(v > 0)) return;
      this.hooks.economy().grant(target, sign * v);
      this.hooks.changed();
    };
    this.panel.querySelector("[data-give]")!.addEventListener("click", () => move(1));
    this.panel.querySelector("[data-take]")!.addEventListener("click", () => move(-1));
  }

  private input(key: string): HTMLInputElement {
    return this.panel.querySelector<HTMLInputElement>(`[data-input="${key}"]`)!;
  }

  private pinBox(key: string): HTMLInputElement {
    return this.panel.querySelector<HTMLInputElement>(`[data-pin="${key}"]`)!;
  }

  private setOutput(key: string, text: string): void {
    this.panel.querySelector(`[data-key="${key}"] output`)!.textContent = text;
  }

  /** Set a control's value unless the user is in the middle of changing it. */
  private setValue(el: HTMLInputElement, v: number | boolean): void {
    if (document.activeElement === el && el.type === "range") return;
    if (typeof v === "boolean") el.checked = v;
    else el.value = String(v);
  }

  private buildFirm(f: Firm): void {
    const gen = f.generation;
    const e = this.hooks.economy();
    const avgProd = e.firms.reduce((a, x) => a + x.productivity, 0) / e.firms.length;
    const avgWage = e.firms.reduce((a, x) => a + x.wageOffer, 0) / e.firms.length;
    this.panel.innerHTML = `${this.header(`Firm #${gen}`, "A business: hires workers, makes goods, sets its price and wages.")}
      <div class="insp-summary" data-summary></div>
      <dl class="insp-stats" data-stats></dl>
      ${this.chartBlock("insp-chart-a", "Price vs. market average")}
      ${this.chartBlock("insp-chart-b", "Workers")}
      <section class="insp-controls">
        <h3>Change this firm</h3>
        <p class="muted">Changes apply from the next month. Everything you change is listed in the timeline.</p>
        ${this.slider("productivity", "Productivity", FIRM_HELP.productivity, Math.round(avgProd * 0.25), Math.round(avgProd * 3), 1)}
        ${this.slider("markup", "Markup", FIRM_HELP.markup, 0, 1, 0.01, "Fix the markup (the firm stops adjusting it)")}
        ${this.slider("wage", "Wage offer", FIRM_HELP.wage, Math.round(avgWage * 0.3), Math.round(avgWage * 3), 1, "Fix the wage offer")}
        ${this.moneyBlock(FIRM_HELP.cash)}
        <div class="insp-row"><button type="button" data-forgive>Forgive its bank debt</button>${tipIcon(FIRM_HELP.forgive, "Forgive debt")}</div>
      </section>
      <section class="insp-people">
        <h3>Its workers</h3>
        <p class="muted">Click anyone to zoom in on them.</p>
        <div class="insp-chips" data-workers></div>
      </section>`;
    this.built = "firm";
    this.wire();
    this.makeCharts([
      { id: "insp-chart-a", format: (v) => v.toFixed(2) },
      { id: "insp-chart-b", format: (v) => v.toFixed(0), includeZero: true },
    ]);

    const econ = () => this.hooks.economy();
    const prod = this.input("productivity");
    prod.addEventListener("input", () => this.setOutput("productivity", Number(prod.value).toFixed(0)));
    prod.addEventListener("change", () => {
      econ().editFirm(gen, { productivity: Number(prod.value) });
      this.hooks.changed();
    });

    const markup = this.input("markup");
    const markupPin = this.pinBox("markup");
    const applyMarkup = () => {
      econ().editFirm(gen, { pinnedMarkup: markupPin.checked ? Number(markup.value) : null });
      this.hooks.changed();
    };
    markup.addEventListener("input", () => this.setOutput("markup", this.hooks.pct(Number(markup.value), 0)));
    markup.addEventListener("change", () => {
      markupPin.checked = true;
      applyMarkup();
    });
    markupPin.addEventListener("change", applyMarkup);

    const wage = this.input("wage");
    const wagePin = this.pinBox("wage");
    const applyWage = () => {
      econ().editFirm(gen, { pinnedWage: wagePin.checked ? Number(wage.value) : null });
      this.hooks.changed();
    };
    wage.addEventListener("input", () => this.setOutput("wage", this.hooks.num(Number(wage.value))));
    wage.addEventListener("change", () => {
      wagePin.checked = true;
      applyWage();
    });
    wagePin.addEventListener("change", applyWage);

    this.wireMoney({ kind: "firm", generation: gen }, Math.max(f.wageBill, f.desiredLabour * f.wageOffer));
    this.panel.querySelector("[data-forgive]")!.addEventListener("click", () => {
      econ().forgiveLoan(gen);
      this.hooks.changed();
    });
    this.panel.querySelector("[data-workers]")!.addEventListener("click", (ev) => {
      const b = (ev.target as HTMLElement).closest<HTMLButtonElement>("[data-hh]");
      if (b) this.open({ kind: "household", id: Number(b.dataset.hh) });
    });
  }

  private fillFirm(f: Firm): void {
    const { num, pct } = this.hooks;
    const e = this.hooks.economy();
    const market = e.history[e.history.length - 1].priceLevel;
    const rel = f.price / market - 1;
    const priceWord = Math.abs(rel) < 0.02 ? "about the market price" : `${pct(Math.abs(rel), 0)} ${rel > 0 ? "above" : "below"} the market price`;
    const profitWord = f.profit >= 0 ? `made a profit of ${num(f.profit)}` : `made a loss of ${num(-f.profit)}`;
    const hiring = f.unfilled > 0.5 ? " It is trying to hire more people." : f.labour > f.desiredLabour * 1.05 ? " It has more staff than it needs." : "";
    this.panel.querySelector("[data-summary]")!.innerHTML =
      `Employs <b>${f.workers.length}</b> ${f.workers.length === 1 ? "person" : "people"} and sells at <b>${f.price.toFixed(2)}</b>, ${priceWord}. Last month it sold ${num(f.sales)} units and ${profitWord}.${hiring}` +
      (f.pinnedMarkup !== null || f.pinnedWage !== null ? ` <span class="badge warn">You fixed its ${[f.pinnedMarkup !== null ? "markup" : "", f.pinnedWage !== null ? "wages" : ""].filter(Boolean).join(" and ")}</span>` : "");
    const rows: Array<[string, string]> = [
      ["Age", `${Math.floor(f.age / 12)}y ${f.age % 12}m`],
      ["Workers", String(f.workers.length)],
      ...(e.systems.shadow ? [["Off the books", `${f.workers.filter((id) => e.household(id).undeclared).length} of ${f.workers.length}${e.shadow.monthsCareful(f) > 0 ? " (caught recently)" : ""}`] as [string, string]] : []),
      ["Price", f.price.toFixed(2)],
      ["Markup", pct(f.markup, 0)],
      ["Wage offer", num(f.wageOffer)],
      ["Productivity", f.productivity.toFixed(0)],
      ["Output", `${num(f.output)} units`],
      ["Sales", `${num(f.sales)} units`],
      ["Revenue", num(f.revenue)],
      ["Profit", num(f.profit)],
      ["Unsold stock", `${num(f.inventory)} units`],
      ["Cash", num(f.cash)],
      ["Bank", e.banking.banks[f.bank].name],
      ["Bank debt", num(f.loan)],
      ["Investment", num(f.investment)],
    ];
    this.panel.querySelector("[data-stats]")!.innerHTML = rows.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join("");

    this.setValue(this.input("productivity"), f.productivity);
    this.setOutput("productivity", f.productivity.toFixed(0));
    this.setValue(this.input("markup"), f.markup);
    this.setOutput("markup", pct(f.markup, 0));
    this.setValue(this.pinBox("markup"), f.pinnedMarkup !== null);
    this.setValue(this.input("wage"), f.wageOffer);
    this.setOutput("wage", num(f.wageOffer));
    this.setValue(this.pinBox("wage"), f.pinnedWage !== null);
    this.panel.querySelector<HTMLButtonElement>("[data-forgive]")!.disabled = f.loan <= 0;

    const shown = f.workers.slice(0, 60);
    this.panel.querySelector("[data-workers]")!.innerHTML =
      shown.length === 0
        ? `<span class="muted">Nobody works here right now.</span>`
        : shown.map((id) => `<button type="button" class="chip" data-hh="${id}">#${id}</button>`).join("") +
          (f.workers.length > shown.length ? `<span class="muted">and ${f.workers.length - shown.length} more</span>` : "");
  }

  private buildGone(generation: number): void {
    this.panel.innerHTML = `${this.header(`Firm #${generation}`, "This firm no longer exists.")}
      <div class="insp-summary">It went bankrupt and closed${this.trace.length > 0 ? ` after ${this.hooks.shortMonth(this.trace[this.trace.length - 1].month)}` : ""}. Its workers lost their jobs, the bank wrote off what it still owed, and investors started a new firm in its place. Pick another firm from the table or the scatter chart.</div>
      ${this.trace.length > 1 ? this.chartBlock("insp-chart-a", "Price vs. market average (until it closed)") + this.chartBlock("insp-chart-b", "Workers (until it closed)") : ""}`;
    this.built = "gone";
    this.wire();
    if (this.trace.length > 1) {
      this.makeCharts([
        { id: "insp-chart-a", format: (v) => v.toFixed(2) },
        { id: "insp-chart-b", format: (v) => v.toFixed(0), includeZero: true },
      ]);
    } else this.charts = [];
  }

  private buildDied(id: number, o: Obituary): void {
    const e = this.hooks.economy();
    // Heirs may have died since.
    const heirs = o.heirs.map((x) => (e.householdById(x) || e.obituaries.has(x) ? `<button type="button" class="link" data-goto-heir="${x}">household #${x}</button>` : `household #${x}`));
    const names = heirs.length > 1 ? `${heirs.slice(0, -1).join(", ")} and ${heirs[heirs.length - 1]}` : heirs[0];
    this.panel.innerHTML = `${this.header(`Household #${id}`, "This person has died.")}
      <div class="insp-summary">They died in ${this.hooks.shortMonth(o.month)}, aged ${o.age}. What was left of their savings after paying their debts, and any shares they owned, went to ${names}.</div>
      ${this.trace.length > 1 ? this.chartBlock("insp-chart-a", "Savings (until they died)") + this.chartBlock("insp-chart-b", "Income and spending (until they died)") : ""}`;
    this.built = "gone";
    this.wire();
    this.panel.querySelectorAll<HTMLButtonElement>("[data-goto-heir]").forEach((b) =>
      b.addEventListener("click", () => this.open({ kind: "household", id: Number(b.dataset.gotoHeir) })),
    );
    if (this.trace.length > 1) {
      this.makeCharts([
        { id: "insp-chart-a", format: this.hooks.num, includeZero: true },
        { id: "insp-chart-b", format: this.hooks.num, includeZero: true },
      ]);
    } else this.charts = [];
  }

  private buildHousehold(h: Household): void {
    const id = h.id;
    this.panel.innerHTML = `${this.header(`Household #${id}`, this.hooks.economy().systems.lifeStages ? "One adult and any children: works, looks for work or is retired, and spends and saves." : "One person: works (or looks for work), earns, spends and saves.")}
      <div class="insp-summary" data-summary></div>
      <dl class="insp-stats" data-stats></dl>
      ${this.chartBlock("insp-chart-a", "Savings")}
      ${this.chartBlock("insp-chart-b", "Income and spending")}
      <section class="insp-controls">
        <h3>Change this household</h3>
        <p class="muted">Changes apply from the next month. Everything you change is listed in the timeline.</p>
        ${this.slider("skill", "Skill", HH_HELP.skill, 0.2, 4, 0.05)}
        ${this.slider("spending", "Spending", HH_HELP.spending, 0, 2, 0.05)}
        <div class="insp-group" data-system="lifeStages">
        ${this.slider("age", "Age", HH_HELP.age, 18, 95, 1)}
        ${this.slider("children", "Children", HH_HELP.children, 0, 4, 1)}
        <span class="toggle"><label><input type="checkbox" data-renter /> Rents their home</label>${tipIcon(HH_HELP.renter, "Rents their home")}</span>
        </div>
        <span class="toggle"><label><input type="checkbox" data-work /> Wants to work</label>${tipIcon(HH_HELP.work, "Wants to work")}</span>
        <div class="insp-row" data-system="schooling"><button type="button" data-study="college">Send to college</button><button type="button" data-study="university">Send to university</button>${tipIcon(HH_HELP.study, "Send to study")}</div>
        <div class="insp-row"><button type="button" data-quit>Quit their job</button></div>
        ${this.moneyBlock(HH_HELP.cash)}
        <div class="insp-row"><button type="button" data-forgive>Forgive their bank debt</button>${tipIcon(HH_HELP.forgive, "Forgive debt")}</div>
      </section>`;
    this.built = "household";
    this.wire();
    this.makeCharts([
      { id: "insp-chart-a", format: this.hooks.num, includeZero: true },
      { id: "insp-chart-b", format: this.hooks.num, includeZero: true },
    ]);

    const econ = () => this.hooks.economy();
    const skill = this.input("skill");
    skill.addEventListener("input", () => this.setOutput("skill", Number(skill.value).toFixed(2)));
    skill.addEventListener("change", () => {
      econ().editHousehold(id, { skill: Number(skill.value) });
      this.hooks.changed();
    });
    const spending = this.input("spending");
    spending.addEventListener("input", () => this.setOutput("spending", this.hooks.pct(Number(spending.value), 0)));
    spending.addEventListener("change", () => {
      econ().editHousehold(id, { spendingFactor: Number(spending.value) });
      this.hooks.changed();
    });
    for (const key of ["age", "children"] as const) {
      const input = this.input(key);
      input.addEventListener("input", () => this.setOutput(key, input.value));
      input.addEventListener("change", () => {
        econ().editHousehold(id, { [key]: Number(input.value) });
        this.hooks.changed();
      });
    }
    const renter = this.panel.querySelector<HTMLInputElement>("[data-renter]")!;
    renter.addEventListener("change", () => {
      econ().editHousehold(id, { renter: renter.checked });
      this.hooks.changed();
    });
    const work = this.panel.querySelector<HTMLInputElement>("[data-work]")!;
    work.addEventListener("change", () => {
      econ().editHousehold(id, { seeksWork: work.checked });
      this.hooks.changed();
    });
    this.panel.querySelectorAll<HTMLButtonElement>("[data-study]").forEach((b) =>
      b.addEventListener("click", () => {
        econ().sendToStudy(id, b.dataset.study as StudyPlace);
        this.hooks.changed();
      }),
    );
    this.panel.querySelector("[data-quit]")!.addEventListener("click", () => {
      econ().quitJob(id);
      this.hooks.changed();
    });
    this.panel.querySelector("[data-forgive]")!.addEventListener("click", () => {
      econ().forgiveHouseholdLoan(id);
      this.hooks.changed();
    });
    const e = econ();
    this.wireMoney({ kind: "household", id }, e.history[e.history.length - 1].avgWage || 1000);
  }

  private fillHousehold(h: Household): void {
    const { num, pct } = this.hooks;
    const e = this.hooks.economy();
    const price = e.history[e.history.length - 1].priceLevel;
    const employer = h.employer !== null ? e.firms[h.employer] : null;
    const firmLink = (f: Firm) => `<button type="button" class="link" data-goto-firm="${f.generation}">firm #${f.generation}</button>`;
    const retired = isRetired(h, e.structural);
    const status = retired
      ? `Retired, living on a pension, savings and any income from shares.`
      : h.studying
      ? `Studying at ${studies[h.studying].name}, with <b>${h.studyMonths}</b> month${h.studyMonths === 1 ? "" : "s"} to go.`
      : employer && h.sick
      ? `Off sick from ${firmLink(employer)}, which keeps the job open but doesn't pay them.`
      : employer
      ? `Works at ${firmLink(employer)}, ${h.undeclared ? `paid <b>${num(h.wage)}</b> a month off the books, so no tax is taken` : `earning <b>${num(h.wage)}</b> a month before tax`}.`
      : !h.seeksWork
        ? `Not working and not looking for work (you switched this off).`
        : `Out of work for <b>${h.monthsUnemployed}</b> month${h.monthsUnemployed === 1 ? "" : "s"}, living on benefits and savings.`;
    const life = e.systems.lifeStages;
    const family = !life ? "" : `Aged ${Math.floor(h.age / 12)}${h.children.length > 0 ? `, with ${h.children.length} ${h.children.length === 1 ? "child" : "children"} at home` : ""}. `;
    const poor = life && e.month > 0 && e.livingStandard(h) < e.povertyLine() ? " They are <b>below the poverty line</b>." : "";
    const months = h.consumption > 0 ? h.cash / h.consumption : Infinity;
    const cushion = Number.isFinite(months) ? ` Their savings would cover about ${months < 1 ? "less than a month" : `${Math.round(months)} month${Math.round(months) === 1 ? "" : "s"}`} of spending.` : "";
    const bank = e.banking.banks[h.bank];
    const debt =
      h.creditBan > 0
        ? ` They stopped paying a loan, so banks won't lend to them for another ${h.creditBan} month${h.creditBan === 1 ? "" : "s"}.`
        : h.loan > 0
          ? ` They owe ${bank.name} <b>${num(h.loan)}</b> at ${pct(e.banking.householdRate(bank))} a year${h.missedPayments > 0 ? `, and have missed ${h.missedPayments} payment${h.missedPayments === 1 ? "" : "s"}` : ""}.`
          : "";
    const shop = h.lastSupplier !== null && e.firms[h.lastSupplier] ? ` Usually shops at ${firmLink(e.firms[h.lastSupplier])}.` : "";
    this.panel.querySelector("[data-summary]")!.innerHTML = `${family}${status}${poor}${cushion}${debt}${shop}`;
    const rows: Array<[string, string]> = [
      ["Status", retired ? "Retired" : h.studying ? "Studying" : employer ? (h.sick ? "Off sick" : "Employed") : h.seeksWork ? "Unemployed" : "Not working"],
      ...(life ? ([["Age", String(Math.floor(h.age / 12))], ["Children", String(h.children.length)]] as Array<[string, string]>) : []),
      ["Skill", h.skill.toFixed(2)],
      ...(e.schooling.on ? ([["Education", educationNames[h.education]]] as Array<[string, string]>) : []),
      ["Monthly wage", employer && !h.sick ? num(h.wage) : "–"],
      ["Benefits", num(h.benefits)],
      ...(life ? ([["Rent", h.renter ? num(h.rent) : "owns home"]] as Array<[string, string]>) : []),
      ...(life && e.systems.services && (retired || h.children.length > 0)
        ? ([e.careCost(h) < 0 ? ["Saved on care", num(-e.careCost(h))] : ["Pays for care", num(e.careCost(h))]] as Array<[string, string]>)
        : []),
      [life ? "Income after rent" : "Take-home income", num(h.income)],
      ["Spending", num(h.consumption)],
      ["Savings", num(h.cash)],
      ["Bank", bank.name],
      ["Bank debt", num(h.loan)],
      ...(e.systems.householdLoans ? [["Can still borrow", num(e.banking.householdRoom(h))] as [string, string]] : []),
      ["Savings in goods", `${num(h.cash / price)} units`],
      ["Owns", `${pct(h.ownership, 2)} of firms`],
      ["Spends", `${pct(h.spendingFactor, 0)} of normal`],
    ];
    this.panel.querySelector("[data-stats]")!.innerHTML = rows.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join("");
    this.panel.querySelectorAll<HTMLButtonElement>("[data-summary] [data-goto-firm]").forEach((b) =>
      b.addEventListener("click", () => this.open({ kind: "firm", generation: Number(b.dataset.gotoFirm) })),
    );

    this.setValue(this.input("skill"), h.skill);
    this.setOutput("skill", h.skill.toFixed(2));
    this.setValue(this.input("spending"), h.spendingFactor);
    this.setOutput("spending", pct(h.spendingFactor, 0));
    this.setValue(this.input("age"), Math.floor(h.age / 12));
    this.setOutput("age", String(Math.floor(h.age / 12)));
    this.setValue(this.input("children"), h.children.length);
    this.setOutput("children", String(h.children.length));
    this.setValue(this.panel.querySelector<HTMLInputElement>("[data-renter]")!, h.renter);
    this.setValue(this.panel.querySelector<HTMLInputElement>("[data-work]")!, h.seeksWork);
    this.panel.querySelectorAll<HTMLButtonElement>("[data-study]").forEach((b) => {
      b.disabled = retired || h.studying !== null || h.education === "university" || h.education === b.dataset.study;
    });
    this.panel.querySelector<HTMLButtonElement>("[data-quit]")!.disabled = employer === null;
    this.panel.querySelector<HTMLButtonElement>("[data-forgive]")!.disabled = h.loan <= 0;
  }

  private drawCharts(): void {
    if (this.charts.length < 2) return;
    const t = this.trace;
    const note = t.length < 2 ? "Run the economy or step forward to start tracking." : "Tracked from when you zoomed in.";
    this.panel.querySelectorAll("[data-track-note]").forEach((el) => (el.textContent = note));
    const sel = this.selection!;
    if (sel.kind === "firm") {
      this.charts[0].setData([
        { label: "This firm", color: "--series-2", values: t.map((p) => p.a) },
        { label: "Market average", color: "--text-secondary", values: t.map((p) => p.b), dashed: true },
      ]);
      this.charts[1].setData([{ label: "Workers", color: "--series-1", values: t.map((p) => p.c) }]);
    } else {
      this.charts[0].setData([{ label: "Savings", color: "--series-1", values: t.map((p) => p.a) }]);
      this.charts[1].setData([
        { label: this.hooks.economy().systems.lifeStages ? "Income after rent" : "Take-home income", color: "--series-3", values: t.map((p) => p.b) },
        { label: "Spending", color: "--series-2", values: t.map((p) => p.c) },
      ]);
    }
  }
}
