import type { Country, World } from "../sim/world.ts";
import { growth, recent, tellWorldStory } from "../sim/worldStory.ts";
import { parties } from "../sim/politics.ts";
import { LineChart } from "./chart.ts";
import { escapeAttr, tipIcon } from "./tips.ts";

/** The dashboard's top level: every country side by side, the trade between them and their currencies. */

/** Each country keeps its colour everywhere. */
export const countryColor = (c: Country) => `--country-${c.slot + 1}`;

export interface WorldViewHooks {
  world: () => World;
  /** Open one country's own dashboard. */
  open: (country: number) => void;
  pct: (v: number, digits?: number) => string;
  shortMonth: (m: number) => string;
  partyChip: (id: "fairness" | "enterprise" | "you") => string;
}

type Snap = World["countries"][number]["economy"]["history"][number];

interface CompareDef {
  title: string;
  subtitle: string;
  help: string;
  get: (s: Snap, households: number) => number;
  /** Months of moving average. */
  smooth: number;
  format: (v: number) => string;
  tipFormat?: (v: number) => string;
  includeZero?: boolean;
}

const pct0 = (v: number) => `${(v * 100).toFixed(0)}%`;
const pct1 = (v: number) => `${(v * 100).toFixed(1)}%`;

const compareDefs: CompareDef[] = [
  {
    title: "Output per person",
    subtitle: "Goods made per household each month (12-month average).",
    help: "How much each country makes for every household. It is the simplest way to compare how rich countries are when they differ in size.",
    get: (s, n) => s.realGdp / n,
    smooth: 12,
    format: (v) => v.toFixed(0),
    includeZero: true,
  },
  {
    title: "Unemployment by country",
    subtitle: "Share of households without a job (3-month average).",
    help: "When one country slumps it buys less from the others, so job losses can spread across borders.",
    get: (s) => s.unemployment,
    smooth: 3,
    format: pct0,
    tipFormat: pct1,
    includeZero: true,
  },
  {
    title: "Inflation by country",
    subtitle: "Year-on-year change in the prices people pay.",
    help: "Each country has its own money and its own central bank, so prices can rise at different speeds. Includes the price of imports.",
    get: (s) => s.inflation,
    smooth: 1,
    format: pct0,
    tipFormat: pct1,
  },
  {
    title: "Currency strength",
    subtitle: "Value against the other countries' money (100 = month 0).",
    help: "Above 100, a country's money buys more of the others' money than it did at the start: imports get cheaper and exports dearer. Currencies weaken when prices rise faster than elsewhere, and strengthen when interest rates are high or exports are strong.",
    get: (s) => s.currency * 100,
    smooth: 1,
    format: (v) => v.toFixed(0),
    tipFormat: (v) => v.toFixed(1),
  },
  {
    title: "Trade balance",
    subtitle: "Exports minus imports, as a share of GDP (12-month average).",
    help: "Above zero, a country sells more abroad than it buys (a surplus). Below zero, it buys more than it sells (a deficit) and runs up debts to the others.",
    get: (s) => s.tradeBalance,
    smooth: 12,
    format: pct1,
    includeZero: true,
  },
  {
    title: "Real wage by country",
    subtitle: "What a month's average pay buys, in goods (6-month average).",
    help: "Pay after allowing for prices, so it can be compared between countries with different money.",
    get: (s) => s.realWage,
    smooth: 6,
    format: (v) => v.toFixed(0),
    includeZero: true,
  },
];

function movingAverage(v: number[], n: number): number[] {
  let sum = 0;
  return v.map((x, i) => {
    sum += x;
    if (i >= n) sum -= v[i - n];
    return sum / Math.min(i + 1, n);
  });
}

/** Where each of `n` countries sits on the trade map, and how big the drawing is. */
export function mapLayout(n: number, narrow = false): { width: number; height: number; spots: Array<{ x: number; y: number }> } {
  if (narrow) {
    // Upright, for a phone: two columns, with the names above and below.
    const rows = Math.ceil(n / 2);
    const spots = Array.from({ length: n }, (_, k) => {
      // Clockwise from the top left, like the wide map.
      const right = k >= 1 && k <= rows;
      return { x: right ? 300 : 100, y: 120 + 150 * (k === 0 ? 0 : right ? k - 1 : n - k) };
    });
    return { width: 400, height: 150 * rows + 90, spots };
  }
  if (n <= 4) {
    const spots = [
      { x: 150, y: 88 },
      { x: 490, y: 88 },
      { x: 490, y: 246 },
      { x: 150, y: 246 },
    ];
    return { width: 640, height: 330, spots };
  }
  // More countries stand in a ring, starting at the top left.
  const width = 760;
  const height = 520;
  const spots = Array.from({ length: n }, (_, k) => {
    const angle = (2 * Math.PI * (k - 0.5)) / n - Math.PI / 2;
    return { x: width / 2 + 230 * Math.cos(angle), y: height / 2 + 175 * Math.sin(angle) };
  });
  return { width, height, spots };
}

export class WorldView {
  private readonly charts: Array<{ def: CompareDef; chart: LineChart }> = [];

  constructor(
    private readonly root: HTMLElement,
    private readonly hooks: WorldViewHooks,
  ) {
    root.innerHTML = `
      <section class="card story" id="world-story" data-tab="now" aria-live="polite"></section>
      <figure class="card wide" id="world-map-card" data-tab="now">
        <figcaption><h3>Who sells to whom${tipIcon("Each line is goods flowing from one country to another, in the seller's colour. Thicker means more. Hover over a line, or tap it, for the amount.", "the trade map")}</h3><p>Average monthly trade over the last year. Bigger circles make more goods. Click a country to open it.</p></figcaption>
        <div class="world-map" id="world-map"></div>
      </figure>
      <figure class="card wide" data-tab="now">
        <figcaption><h3>Countries side by side</h3><p>Averages over the last 12 months. Click a country to open it and see or change everything inside.</p></figcaption>
        <div class="table-wrap"><table id="world-table" class="left-1 left-2"></table></div>
      </figure>
      <figure class="card wide" data-tab="now">
        <figcaption><h3>Trade table</h3><p>Goods sold each month, from the country on the left to the country on top, and the tariff the buyer's country charges.</p></figcaption>
        <div class="table-wrap"><table id="trade-table" class="left-1"></table></div>
      </figure>
      <h2 class="section-title" data-tab="charts">Compare over time</h2>
      <section class="grid" id="world-charts" data-tab="charts"></section>`;
    const grid = root.querySelector("#world-charts")!;
    for (const def of compareDefs) {
      const fig = document.createElement("figure");
      fig.className = "card";
      fig.innerHTML = `<figcaption><h3>${def.title}${tipIcon(def.help, def.title)}</h3><p>${def.subtitle}</p><div class="legend"></div></figcaption><div class="plot"><canvas></canvas></div>`;
      grid.appendChild(fig);
      this.charts.push({
        def,
        chart: new LineChart(fig.querySelector("canvas")!, {
          format: def.format,
          tipFormat: def.tipFormat,
          includeZero: def.includeZero,
          xLabel: (i) => hooks.shortMonth(i),
          legend: fig.querySelector<HTMLElement>(".legend"),
          endLabels: true,
        }),
      });
    }
    const open = (ev: Event) => {
      const el = (ev.target as Element).closest<HTMLElement>("[data-country]");
      if (!el) return;
      ev.preventDefault();
      hooks.open(Number(el.dataset.country));
    };
    root.addEventListener("click", open);
    root.addEventListener("keydown", (ev) => {
      if (ev.key === "Enter" || ev.key === " ") open(ev);
    });
  }

  render(banner: string): void {
    const w = this.hooks.world();
    const story = tellWorldStory(w);
    this.set(
      "world-story",
      `${banner}<div class="story-head"><h2>What's happening in the world <span class="story-badge ${story.tone}">${story.headline}</span></h2><span class="muted">${story.period}</span></div>
      <ul class="story-list">${story.sentences.map((s) => `<li>${s}</li>`).join("")}</ul>`,
    );
    this.set("world-map", this.map(w));
    this.set("world-table", this.table(w));
    this.set("trade-table", this.tradeTable(w));
    for (const { def, chart } of this.charts) {
      chart.setData(
        w.countries.map((country) => {
          const { def: c, economy } = country;
          // Average over the kept pre-start months too, so the first year isn't jumpy.
          const all = movingAverage(economy.history.map((s) => def.get(s, c.households)), def.smooth);
          return { label: c.name, color: countryColor(country), values: all.filter((_, k) => economy.history[k].month >= 0) };
        }),
      );
    }
  }

  /** Replace HTML only when it changed, so tooltips and keyboard focus survive a tick that changes nothing. */
  private readonly shown = new Map<string, string>();
  private set(id: string, html: string): void {
    if (this.shown.get(id) === html) return;
    this.shown.set(id, html);
    const el = this.root.querySelector<HTMLElement>(`#${id}`)!;
    const focused = el.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.country : undefined;
    el.innerHTML = html;
    if (focused !== undefined) el.querySelector<HTMLElement>(`[data-country="${focused}"]`)?.focus({ preventScroll: true });
  }

  private map(w: World): string {
    const cs = w.countries;
    const narrow = window.innerWidth < 600;
    const { width: mapWidth, height: mapHeight, spots } = mapLayout(cs.length, narrow);
    const size = cs.map((c) => recent(c, "realGdp"));
    const largest = Math.max(...size);
    const radius = size.map((s) => 26 + 20 * Math.sqrt(s / largest));
    const amount = (v: number) => Math.round(v).toLocaleString("en-GB");
    let lines = "";
    for (let i = 0; i < cs.length; i++) {
      for (let j = 0; j < cs.length; j++) {
        const units = i === j ? 0 : w.flow(i, j);
        if (units <= 0) continue;
        const a = spots[i];
        const b = spots[j];
        const len = Math.hypot(b.x - a.x, b.y - a.y);
        const ux = (b.x - a.x) / len;
        const uy = (b.y - a.y) / len;
        // Each direction bows to its own side, so the pair doesn't overlap.
        const side = 9;
        const p = { x: a.x + ux * (radius[i] + 4) - uy * side, y: a.y + uy * (radius[i] + 4) + ux * side };
        const q = { x: b.x - ux * (radius[j] + 12) - uy * side, y: b.y - uy * (radius[j] + 12) + ux * side };
        const m = { x: (p.x + q.x) / 2 - uy * 16, y: (p.y + q.y) / 2 + ux * 16 };
        const width = Math.max(1, Math.min(14, units / 1100));
        const d = `M${p.x.toFixed(1)} ${p.y.toFixed(1)} Q${m.x.toFixed(1)} ${m.y.toFixed(1)} ${q.x.toFixed(1)} ${q.y.toFixed(1)}`;
        // Arrow head along the curve's final direction.
        const dl = Math.hypot(q.x - m.x, q.y - m.y);
        const vx = (q.x - m.x) / dl;
        const vy = (q.y - m.y) / dl;
        const hw = width / 2 + 3.5;
        const head = `${(q.x + vx * 9).toFixed(1)},${(q.y + vy * 9).toFixed(1)} ${(q.x - vy * hw).toFixed(1)},${(q.y + vx * hw).toFixed(1)} ${(q.x + vy * hw).toFixed(1)},${(q.y - vx * hw).toFixed(1)}`;
        const tariff = w.tariff(j, i);
        const tip = `${cs[i].def.name} sells ${amount(units)} goods a month to ${cs[j].def.name}${tariff > 0.004 ? `, which charges a ${pct0(tariff)} tariff` : ""}.`;
        lines += `<g class="flow" data-tip="${escapeAttr(tip)}" style="--c: var(${countryColor(cs[i])})"><path class="hit" d="${d}"/><path class="line" d="${d}" stroke-width="${width.toFixed(1)}"/><polygon points="${head}"/></g>`;
      }
    }
    // Members of a union wear a dashed ring, labelled with its name.
    const nodes = cs
      .map((c, i) => {
        const { x, y } = spots[i];
        // Names go on the outside, clear of the lines: above or below for countries near the middle.
        const middle = narrow || Math.abs(x - mapWidth / 2) < 40;
        const right = x > mapWidth / 2;
        const tx = (middle ? x : right ? x + radius[i] + 10 : x - radius[i] - 10).toFixed(1);
        const ty = !middle ? y : y < mapHeight / 2 ? y - radius[i] - 38 : y + radius[i] + 24;
        const anchor = middle ? "middle" : right ? "start" : "end";
        const b = recent(c, "tradeBalance");
        const note = w.openness === 0 ? "no trade" : `${b >= 0 ? "surplus" : "deficit"} ${pct1(Math.abs(b))}`;
        const union = w.unionOf(i);
        const ring = union ? `<circle class="union-link" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${(radius[i] + 4).toFixed(1)}"/>` : "";
        const unionLabel = union
          ? `<text x="${tx}" y="${(ty + 29).toFixed(1)}" text-anchor="${anchor}" class="note">${union.name.length > 16 ? `${union.name.slice(0, 15)}…` : union.name}</text>`
          : "";
        return `<g class="node" data-country="${i}" tabindex="0" role="button" aria-label="Open ${c.def.name}" data-tip="${escapeAttr(`${c.def.about} Click to open.`)}">
          <circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${radius[i].toFixed(1)}" style="--c: var(${countryColor(c)})"/>
          <text x="${tx}" y="${(ty - 4).toFixed(1)}" text-anchor="${anchor}" class="name">${c.def.name}</text>
          <text x="${tx}" y="${(ty + 13).toFixed(1)}" text-anchor="${anchor}" class="note">${note}</text>${ring}${unionLabel}</g>`;
      })
      .join("");
    return `<svg viewBox="0 0 ${mapWidth} ${mapHeight}" role="group" aria-label="Trade between the countries">${lines}${nodes}</svg>`;
  }

  private table(w: World): string {
    const { pct, partyChip } = this.hooks;
    const rows = w.countries.map((c, i) => {
      const e = c.economy;
      const inc = e.politics.incumbent;
      const g = growth(c);
      return `<tr class="clickable" data-country="${i}" tabindex="0" title="Open ${c.def.name}">
        <td><span class="country-dot" style="--c: var(${countryColor(c)})"></span><b>${c.def.name}</b></td>
        <td data-system="politics">${partyChip(inc)}</td><td>${w.unionOf(i)?.name ?? "–"}</td><td>${c.def.households.toLocaleString("en-GB")}</td><td>${(recent(c, "realGdp") / c.def.households).toFixed(0)}</td>
        <td>${Number.isFinite(g) ? pct(g) : "–"}</td><td>${pct(recent(c, "inflation"))}</td><td>${pct(recent(c, "unemployment"))}</td>
        <td>${pct(recent(c, "policyRate"))}</td><td>${pct(recent(c, "debtToGdp"), 0)}</td><td>${pct(recent(c, "tradeBalance"))}</td>
        <td>${(e.currency * 100).toFixed(0)}</td><td>${pct(e.policy.importTariff, 0)}</td>
        <td data-system="politics" title="${inc === "you" ? "People who like how things are run" : `Would vote for the ${parties[inc].name} today`}">${pct(e.politics.approval, 0)}</td></tr>`;
    });
    return `<thead><tr><th>Country</th><th data-system="politics">Government</th><th>Union</th><th>Households</th><th>Output each</th><th>Growth</th><th>Inflation</th><th>Jobless</th><th>Interest</th><th>Debt / GDP</th><th>Trade balance</th><th>Currency</th><th>Tariff</th><th data-system="politics">Approval</th></tr></thead><tbody>${rows.join("")}</tbody>`;
  }

  private tradeTable(w: World): string {
    const cs = w.countries;
    const head = cs.map((c) => `<th>to ${c.def.name}</th>`).join("");
    const body = cs
      .map((a, i) => {
        const cells = cs.map((_, j) =>
          i === j
            ? `<td class="muted">–</td>`
            : `<td>${Math.round(w.flow(i, j)).toLocaleString("en-GB")} <span class="muted">(${pct0(w.tariff(j, i))} tariff)</span></td>`,
        );
        return `<tr><td><span class="country-dot" style="--c: var(${countryColor(a)})"></span>${a.def.name} sells</td>${cells.join("")}</tr>`;
      })
      .join("");
    return `<thead><tr><th></th>${head}</tr></thead><tbody>${body}</tbody>`;
  }
}
