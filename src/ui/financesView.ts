import type { Economy, MacroSnapshot } from "../sim/economy.ts";
import { type AccountLine, governmentAccounts, governmentIncome, governmentSpending } from "../sim/finances.ts";
import { serviceDefs, serviceEffect } from "../sim/services.ts";
import { LineChart } from "./chart.ts";
import { chartHelp } from "./help.ts";
import { tipIcon } from "./tips.ts";

/** The government's own books: what it holds or owes, where its money comes from and where it goes. */

export interface FinancesHooks {
  economy: () => Economy;
  /** Months to draw in the charts. */
  history: () => MacroSnapshot[];
  num: (v: number) => string;
  pct: (v: number, digits?: number) => string;
  shortMonth: (m: number) => string;
  smooth: (values: number[], window: number) => number[];
  setHtml: (el: HTMLElement, html: string) => void;
}

const signed = (v: number, text: string) => (v < 0 ? `−${text}` : text);

export class FinancesView {
  private readonly summary: HTMLElement;
  private readonly tables: HTMLElement;
  private readonly services: HTMLElement;
  private readonly flows: LineChart;
  private readonly balance: LineChart;

  constructor(
    root: HTMLElement,
    private readonly hooks: FinancesHooks,
  ) {
    const figure = (title: string, subtitle: string, legend = "") =>
      `<figure><figcaption><h3>${title}${tipIcon(chartHelp[title], title)}</h3><p>${subtitle}</p>${legend}</figcaption><div class="plot"><canvas></canvas></div></figure>`;
    root.innerHTML = `
      <div class="fin-summary"></div>
      <div class="fin-tables"></div>
      <div class="fin-services" data-system="services"></div>
      <div class="fin-charts">
        ${figure("Income and spending", "Money in and out each month (3-month average).", '<div class="legend"></div>')}
        ${figure("Government balance", "Money held at the end of each month. Below zero is debt.")}
      </div>`;
    this.summary = root.querySelector(".fin-summary")!;
    this.tables = root.querySelector(".fin-tables")!;
    this.services = root.querySelector(".fin-services")!;
    const [flows, balance] = root.querySelectorAll("canvas");
    const xLabel = (i: number) => hooks.shortMonth(hooks.history()[i]?.month ?? i);
    this.flows = new LineChart(flows, { format: hooks.num, xLabel, includeZero: true, legend: root.querySelector<HTMLElement>(".legend") });
    this.balance = new LineChart(balance, { format: (v) => signed(v, hooks.num(Math.abs(v))), xLabel, includeZero: true });
  }

  /** Each public service: what it costs, how good it is and what that does. */
  private renderServices(gdp: number): void {
    const { economy, num, pct, setHtml } = this.hooks;
    const e = economy();
    const year = e.history.slice(-12);
    const atWork = e.households.filter((h) => h.employer !== null && !h.sick).length;
    const people = e.households.reduce((n, h) => n + 1 + (e.systems.lifeStages ? h.children.length : 0), 0);
    const rows = serviceDefs.map((d) => {
      const cost = year.reduce((a, s) => a + s[`${d.id}Spending`], 0);
      return { d, cost, jobs: (atWork * cost) / gdp, level: e.services.level[d.id] };
    });
    const cells = (cost: number, jobs: number) => `<td>${num(cost)}</td><td>${pct(cost / gdp)}</td><td>${num(cost / people)}</td><td>${Math.round(jobs)}</td>`;
    const total = (get: (r: (typeof rows)[number]) => number) => rows.reduce((a, r) => a + get(r), 0);
    setHtml(
      this.services,
      `<h3>Public services, one by one${tipIcon("Quality is how good a service is, where 100% is what the usual budget pays for. It follows the budget with a delay, so a cut saves money long before anyone notices the damage. Jobs is the share of everyone at work whose output the service buys.", "this table")}</h3>
      <div class="table-wrap"><table><thead><tr><th>Service</th><th>Cost, last 12 months</th><th>Share of GDP</th><th>Per person</th><th>Jobs</th><th>Quality</th><th>Effect now</th></tr></thead><tbody>${rows
        .map(
          ({ d, cost, jobs, level }) =>
            `<tr><td>${d.name}${tipIcon(`${d.pays} ${d.help}`, d.name)}</td>${cells(cost, jobs)}<td>${pct(level, 0)}</td><td class="fin-effect">${serviceEffect(d.id, e.services.level, e.systems)}</td></tr>`,
        )
        .join("")}</tbody><tfoot><tr><td>Total</td>${cells(total((r) => r.cost), total((r) => r.jobs))}<td></td><td></td></tr></tfoot></table></div>`,
    );
  }

  render(): void {
    const { economy, history, num, pct, smooth, setHtml } = this.hooks;
    const e = economy();
    const a = governmentAccounts(e.history);
    const net = a.totalIncome - a.totalSpending;
    const owes = a.balance < 0;
    const size = Math.abs(a.balance);
    const tile = (label: string, value: string, note: string) =>
      `<div><span class="kpi-label">${label}</span><span class="kpi-value">${value}</span><span class="kpi-note">${note}</span></div>`;
    setHtml(
      this.summary,
      `<div class="fin-tiles">
        ${tile("Government balance", signed(a.balance, num(size)), `${owes ? "debt" : "savings"} of ${num(size / e.households.length)} per household`)}
        ${tile("Income, last 12 months", num(a.totalIncome), `${pct(a.totalIncome / a.gdp)} of GDP`)}
        ${tile("Spending, last 12 months", num(a.totalSpending), `${pct(a.totalSpending / a.gdp)} of GDP`)}
        ${tile(net < 0 ? "Shortfall (deficit)" : "Left over (surplus)", num(Math.abs(net)), `${pct(Math.abs(net) / a.gdp)} of GDP`)}
      </div>
      <p>${owes ? "The government has no savings: a balance below zero is money it owes." : "The government has more money than it owes."} ${
        net < 0
          ? `Over the last 12 months it spent ${num(-net)} more than it took in, so its ${owes ? "debt grew" : "balance fell"} by that much.`
          : `Over the last 12 months it took in ${num(net)} more than it spent, so its ${owes ? "debt shrank" : "savings grew"} by that much.`
      }</p>`,
    );

    // Bars in both tables share one scale, so a tax can be compared with what it pays for.
    const largest = Math.max(1e-9, ...[...a.income, ...a.spending].map((l) => l.amount));
    const table = (title: string, lines: AccountLine[], total: number, color: string) =>
      `<div class="table-wrap"><table style="--c: var(${color})"><thead><tr><th>${title}</th><th>Last 12 months</th><th>Share</th><th></th></tr></thead><tbody>${lines
        .map(
          ({ item, amount }) =>
            `<tr><td>${item.name}${tipIcon(item.help, item.name)}</td><td>${num(amount)}</td><td>${amount / total < 0.005 ? "&lt;1%" : pct(amount / total, 0)}</td><td class="fin-bar"><span style="width:${((100 * amount) / largest).toFixed(1)}%"></span></td></tr>`,
        )
        .join("")}</tbody><tfoot><tr><td>Total</td><td>${num(total)}</td><td></td><td></td></tr></tfoot></table></div>`;
    setHtml(
      this.tables,
      table("Where the money comes from", a.income, a.totalIncome, "--series-1") + table("Where it goes", a.spending, a.totalSpending, "--series-2"),
    );

    if (e.systems.services) this.renderServices(a.gdp);

    const h = history();
    this.flows.setData([
      { label: "Income", color: "--series-1", values: smooth(h.map(governmentIncome), 3) },
      { label: "Spending", color: "--series-2", values: smooth(h.map(governmentSpending), 3) },
    ]);
    this.balance.setData([{ label: "Balance", color: "--series-1", values: h.map((s) => s.governmentBalance) }]);
  }
}
