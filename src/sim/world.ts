import type { Firm } from "./agents.ts";
import { defaultConfig, type PolicyConfig, type StructuralConfig } from "./config.ts";
import { type CountryDef, countryDefs, type CountrySpec, makeCountry, MAX_COUNTRIES } from "./countries.ts";
import { Economy, type ShockKind } from "./economy.ts";
import { parties, platformWith } from "./politics.ts";
import { Rng } from "./rng.ts";
import { allSystems, type Systems } from "./systems.ts";

/**
 * Several countries, each a complete `Economy` with its own people, firms,
 * money, central bank and politics, joined by trade and exchange rates.
 *
 * Trade is agent-based: households and firms spend part of their budget
 * abroad, more when foreign goods are cheap at today's exchange rate and
 * tariffs, and buy from individual foreign firms. Currencies float.
 *
 * Money never leaves a country. An importer pays currency traders in its own
 * money and the exporter is paid by them in its own, so every country's books
 * still balance on their own (see `Economy.external`).
 *
 * Countries can also form unions (see `Union`): free trade between members and,
 * optionally, a shared currency and a shared budget.
 *
 * Users can add countries of their own while the world runs, and remove them
 * again (see `addCountry`).
 *
 * With `openness` at 0 each country runs exactly as it would alone.
 */

export interface Country {
  def: CountryDef;
  economy: Economy;
  /** Fixed place among `MAX_COUNTRIES`, kept when other countries come and go. Decides the country's colour and luck. */
  slot: number;
}

/**
 * Countries that have joined together. Members never charge each other
 * tariffs and buy from each other more readily. A country is in at most one.
 */
export interface Union {
  id: number;
  name: string;
  /** Indexes into `World.countries`, at least two. */
  members: number[];
  /**
   * One money: exchange rates between members are locked, and one central bank
   * sets a single interest rate, the average of what each member would choose,
   * weighted by the size of its economy.
   */
  currency: boolean;
  /** Members pool part of their output and share it out per person, with more for places with high unemployment. */
  budget: boolean;
}

export interface WorldConfig {
  seed: number;
  /** Changes to the default structural numbers, for every country (e.g. the Realistic tuning). */
  structural?: Partial<StructuralConfig>;
  /** Weight of foreign goods in private shopping when prices are equal (0 = closed borders). */
  openness?: number;
  /** Whether party-run governments answer high tariffs with their own. */
  retaliation?: boolean;
  /** Countries on top of the usual ones, there from the start. */
  added?: CountrySpec[];
  /** Starting policy per country, instead of the defaults. */
  policies?: PolicyConfig[];
  /** Minimum wage per country as a share of its average wage, applied at month 0. */
  minimumWagePcts?: number[];
  /** Unions in place from the start. */
  unions?: Array<Omit<Union, "id">>;
  /** Parts of the model to switch off, in every country. */
  systems?: Partial<Systems>;
}

export const DEFAULT_OPENNESS = 0.35;

/** How strongly shoppers switch between countries when relative prices change. */
const PRICE_SENSITIVITY = 3;
/** Share of the gap to their preferred mix that shoppers close each month. */
const HABIT = 0.25;
/** Tariffs this far above a country's own count as an attack. */
const PROVOCATION = 0.05;
const SHOPPING_ROUNDS = 10;
/** Months a government waits before hitting back. */
const RETALIATION_DELAY = 3;
/** How much more readily people buy from a fellow union member (no customs checks, same rules). */
const UNION_PREFERENCE = 1.5;
/** Share of GDP each member pays into a union's shared budget. */
export const UNION_BUDGET = 0.02;

export class World {
  readonly countries: Country[];
  openness: number;
  retaliation: boolean;
  private unionList: Union[] = [];
  private nextUnionId = 1;
  /** ln of each currency's value; only differences between countries mean anything. */
  private readonly lnValue: number[] = [];
  /** extraTariff[i][j]: what i charges on goods from j on top of its normal tariff. */
  readonly extraTariff: number[][];
  private readonly grievanceMonths: number[][];
  private readonly config: WorldConfig;
  /** Share of private spending country i sends to country j. */
  private readonly shares: number[][];
  /** Share of the world economy, from people and output per worker. */
  private size: number[];
  private readonly rng: Rng;
  /** The part of lnValue that isn't explained by price levels: how dear the country is for foreigners. */
  private readonly realValue: number[];
  /** Each currency's strength at month 0, so the dashboard can show changes since then. */
  private readonly baseStrength: number[];
  /** Last 12 months of trade: flows[k][i][j] = goods sold by i to j, in units. */
  private flows: number[][][] = [];

  constructor(config: WorldConfig) {
    this.config = config;
    this.openness = config.openness ?? DEFAULT_OPENNESS;
    this.retaliation = config.retaliation ?? true;
    this.rng = new Rng((config.seed ^ 0x7ade_0001) >>> 0);
    const { burnInMonths } = defaultConfig({ structural: config.structural }).structural;
    const systems = { ...allSystems(true), ...config.systems };

    this.countries = countryDefs.map((def, i) => this.build(def, i, systems, 0, config.policies?.[i]));
    for (const spec of (config.added ?? []).slice(0, MAX_COUNTRIES - countryDefs.length)) {
      const slot = this.countries.length;
      this.countries.push(this.build(this.define(spec, slot), slot, systems, 0, config.policies?.[slot]));
    }

    const n = this.countries.length;
    const grid = () => Array.from({ length: n }, () => new Array<number>(n).fill(0));
    this.lnValue.push(...new Array<number>(n).fill(0));
    this.realValue = new Array<number>(n).fill(0);
    this.baseStrength = new Array<number>(n).fill(1);
    this.extraTariff = grid();
    this.grievanceMonths = grid();
    this.shares = grid();
    this.size = this.sizes();
    for (const c of this.countries) this.openBorders(c);

    for (const u of config.unions ?? []) this.createUnion(u);
    for (let m = 0; m < burnInMonths; m++) this.step();
    this.countries.forEach(({ def, economy }, i) => {
      this.baseStrength[i] = economy.currency;
      economy.rebase();
      if (!config.policies) economy.politics.monthsToElection = def.firstElection;
      const pct = config.minimumWagePcts?.[i] ?? 0;
      if (pct > 0) economy.setPolicy({ minimumWage: pct * economy.averageWageOffer() });
    });
  }

  /** A country's economy, settled on its own for `burnInMonths` first. Without `policy` it gets its party's, or the defaults. */
  private build(def: CountryDef, slot: number, systems: Systems, burnInMonths: number, policy?: PolicyConfig): Country {
    const { seed, structural } = this.config;
    const base = defaultConfig({ structural }).structural;
    const platform = def.party ? platformWith(def.party, systems) : null;
    const { minimumWagePct: _, ...levers } = platform ?? { minimumWagePct: 0 };
    const start: Partial<PolicyConfig> = policy
      ? { ...policy, minimumWage: 0 }
      : { ...levers, ...(def.party ? parties[def.party].priorities : {}), ...(def.party ? { government: "parties" as const } : {}), ...def.policy };
    const economy = new Economy(
      defaultConfig({
        structural: {
          ...base,
          seed: seed + 1000 * slot,
          burnInMonths,
          households: def.households,
          firms: def.firms,
          initialProductivity: base.initialProductivity * def.productivity,
          initialWage: base.initialWage * def.productivity,
          initialHouseholdCash: base.initialHouseholdCash * def.productivity,
          initialFirmCash: base.initialFirmCash * def.productivity,
          productivityGrowth: base.productivityGrowth * def.progress,
        },
        policy: start,
        systems,
      }),
    );
    return { def, economy, slot };
  }

  private define(spec: CountrySpec, slot: number): CountryDef {
    // Spread out first elections between those of the other countries.
    return makeCountry(spec, this.countries.map((c) => c.def.name), ((slot * 10) % 48) + 6);
  }

  private openBorders(c: Country): void {
    c.economy.foreign = { buy: (buyer, budget) => this.buyAbroad(this.countries.indexOf(c), buyer, budget) };
  }

  private sizes(): number[] {
    const weight = this.countries.map(({ def, economy }) => economy.households.length * def.productivity);
    const total = weight.reduce((a, w) => a + w, 0);
    return weight.map((w) => w / total);
  }

  // ---------------------------------------------------------------- countries joining and leaving

  /** The countries on top of the usual ones, as they were asked for. */
  get added(): CountrySpec[] {
    return this.countries
      .slice(countryDefs.length)
      .map(({ def: { name, households, productivity, progress, party } }) => ({ name, households, productivity, progress, party }));
  }

  /**
   * A new country opens its borders to the rest. Until now it lived on its own:
   * its past is simulated without trade, so it arrives settled and with as long
   * a history as the others. Returns null when the world is full.
   */
  addCountry(spec: CountrySpec): Country | null {
    if (this.countries.length >= MAX_COUNTRIES) return null;
    let slot = countryDefs.length;
    while (this.countries.some((c) => c.slot === slot)) slot++;
    const { burnInMonths } = defaultConfig({ structural: this.config.structural }).structural;
    const c = this.build(this.define(spec, slot), slot, { ...this.systems }, burnInMonths);
    c.economy.politics.monthsToElection = c.def.firstElection;
    for (let m = this.month; m > 0; m--) c.economy.step();

    const lastPrice = (e: Economy) => Math.log(e.history[e.history.length - 1].producerPrice);
    const worldPrice = this.countries.reduce((a, x, i) => a + this.size[i] * (lastPrice(x.economy) + this.lnValue[i]), 0);
    for (const table of [this.extraTariff, this.grievanceMonths, this.shares, ...this.flows]) {
      for (const row of table) row.push(0);
      table.push(new Array<number>(this.countries.length + 1).fill(0));
    }
    this.countries.push(c);
    // Its money starts at the rate that makes its goods cost the same as everyone else's.
    this.lnValue.push(worldPrice - lastPrice(c.economy));
    this.realValue.push(this.realValue.reduce((a, v, i) => a + this.size[i] * v, 0));
    this.baseStrength.push(1);
    this.resize();
    this.openBorders(c);
    this.tell(this.countries.map((_, i) => i), `Trade: ${c.def.name} opens its borders and starts trading with the other countries.`);
    return c;
  }

  /** Take an added country out again. The usual ones always stay, because scenarios count on them. */
  removeCountry(i: number): boolean {
    if (i < countryDefs.length || !this.countries[i]) return false;
    this.leaveUnion(i);
    const [gone] = this.countries.splice(i, 1);
    for (const u of this.unionList) u.members = u.members.map((m) => (m > i ? m - 1 : m));
    for (const table of [this.extraTariff, this.grievanceMonths, this.shares, ...this.flows]) {
      table.splice(i, 1);
      for (const row of table) row.splice(i, 1);
    }
    for (const list of [this.lnValue, this.realValue, this.baseStrength]) list.splice(i, 1);
    this.resize();
    this.tell(this.countries.map((_, k) => k), `Trade: ${gone.def.name} closes its borders and leaves the world.`);
    return true;
  }

  /** Who counts as "the others" has changed: keep every currency's index where it was, so it doesn't jump. */
  private resize(): void {
    this.size = this.sizes();
    this.countries.forEach(({ economy }, i) => {
      this.baseStrength[i] = this.strength(i) / economy.currency;
    });
  }

  get home(): Economy {
    return this.countries[0].economy;
  }

  get month(): number {
    return this.home.month;
  }

  /** Which parts of the model are switched on: the same in every country. */
  get systems(): Readonly<Systems> {
    return this.home.systems;
  }

  setSystems(update: Partial<Systems>): void {
    for (const { economy } of this.countries) economy.setSystems(update);
    // Paused unions have no say over interest rates.
    if (!this.systems.countries) this.ownRates(this.countries.map((_, i) => i));
  }

  /** What one unit of country j's money costs in country i's money. */
  rate(i: number, j: number): number {
    return Math.exp(this.lnValue[j] - this.lnValue[i]);
  }

  /** Total tariff country i charges on goods from country j. */
  tariff(i: number, j: number): number {
    return i === j || this.inSameUnion(i, j) ? 0 : this.countries[i].economy.policy.importTariff + this.extraTariff[i][j];
  }

  /** Goods sold by i to j, monthly average over the last year. */
  flow(i: number, j: number): number {
    if (this.flows.length === 0) return 0;
    return this.flows.reduce((a, f) => a + f[i][j], 0) / this.flows.length;
  }

  step(): void {
    const n = this.countries.length;
    this.updateShares();
    this.flows.push(Array.from({ length: n }, () => new Array<number>(n).fill(0)));
    if (this.flows.length > 12) this.flows.shift();

    const month = this.month + 1;
    // Populations grow and shrink, and trade with them.
    this.size = this.sizes();
    if (this.systems.countries) this.setSharedRates();
    for (const { economy } of this.countries) economy.beginMonth();
    if (this.systems.countries) this.shareBudgets();
    // Countries shop in turns, a few households at a time, so none gets the pick of scarce goods.
    const turn = this.countries.map((_, k) => this.countries[(k + month) % n].economy);
    for (let k = 0; k < SHOPPING_ROUNDS; k++) for (const e of turn) e.shopping(k, SHOPPING_ROUNDS);
    for (const e of turn) e.governmentShopping();
    for (const e of turn) e.investing();
    for (const { economy } of this.countries) economy.closeMonth();

    this.updateCurrencies();
    if (this.systems.countries) this.updateRetaliation();
  }

  /** The same shock in every country at once. */
  applyShock(kind: ShockKind): void {
    for (const { economy } of this.countries) economy.applyShock(kind);
  }

  // ---------------------------------------------------------------- unions

  get unions(): readonly Union[] {
    return this.unionList;
  }

  /** The union country i belongs to, if any. */
  unionOf(i: number): Union | null {
    return this.unionList.find((u) => u.members.includes(i)) ?? null;
  }

  private inSameUnion(i: number, j: number): boolean {
    return this.unionOf(i)?.members.includes(j) ?? false;
  }

  /** Form a union. Members leave any union they were in. Returns null if fewer than two valid countries are named. */
  createUnion(def: Omit<Union, "id">): Union | null {
    const members = this.validMembers(def.members);
    if (members.length < 2) return null;
    for (const i of members) this.leaveUnion(i);
    const u: Union = { id: this.nextUnionId++, name: this.unionName(def.name), members, currency: def.currency, budget: def.budget };
    this.unionList.push(u);
    const shares = ["free trade", ...(u.currency ? ["one currency"] : []), ...(u.budget ? ["a shared budget"] : [])];
    this.tell(members, `Union: ${this.names(members)} form the ${u.name}, with ${list(shares)}.`);
    return u;
  }

  /** Change an existing union. Dropping below two members dissolves it. */
  updateUnion(id: number, change: Partial<Omit<Union, "id">>): void {
    const u = this.unionList.find((x) => x.id === id);
    if (!u) return;
    if (change.name !== undefined) u.name = this.unionName(change.name, u);
    if (change.members) {
      const members = this.validMembers(change.members);
      for (const i of u.members.filter((x) => !members.includes(x))) this.leaveUnion(i);
      if (!this.unionList.includes(u)) return;
      for (const i of members) {
        if (u.members.includes(i)) continue;
        this.leaveUnion(i);
        u.members = this.validMembers([...u.members, i]);
        this.tell(u.members, `Union: ${this.countries[i].def.name} joins the ${u.name}.`);
      }
    }
    if (change.currency !== undefined && change.currency !== u.currency) {
      u.currency = change.currency;
      if (!u.currency) this.ownRates(u.members);
      this.tell(
        u.members,
        u.currency
          ? `Union: the ${u.name} adopts one currency and one central bank.`
          : `Union: the ${u.name} gives up its shared currency. Each member has its own money and central bank again.`,
      );
    }
    if (change.budget !== undefined && change.budget !== u.budget) {
      u.budget = change.budget;
      this.tell(u.members, `Union: the ${u.name} ${u.budget ? "starts" : "ends"} its shared budget.`);
    }
  }

  dissolveUnion(id: number): void {
    const u = this.unionList.find((x) => x.id === id);
    if (!u) return;
    this.unionList = this.unionList.filter((x) => x !== u);
    this.ownRates(u.members);
    this.tell(u.members, `Union: the ${u.name} is dissolved.`);
  }

  leaveUnion(i: number): void {
    const u = this.unionOf(i);
    if (!u) return;
    if (u.members.length <= 2) {
      this.dissolveUnion(u.id);
      return;
    }
    this.tell(u.members, `Union: ${this.countries[i].def.name} leaves the ${u.name}.`);
    u.members = u.members.filter((x) => x !== i);
    this.ownRates([i]);
  }

  private validMembers(members: number[]): number[] {
    return [...new Set(members)].filter((i) => this.countries[i] !== undefined).sort((a, b) => a - b);
  }

  /** A tidy, safe-to-display, unused name. */
  private unionName(name: string, self?: Union): string {
    const base = name.replace(/[<>&"]/g, "").replace(/\s+/g, " ").trim().replace(/^the /i, "").slice(0, 30) || "Union";
    let out = base;
    for (let k = 2; this.unionList.some((u) => u !== self && u.name === out); k++) out = `${base} ${k}`;
    return out;
  }

  private names(members: number[]): string {
    return list(members.map((i) => this.countries[i].def.name));
  }

  private tell(members: number[], text: string): void {
    for (const i of members) this.countries[i].economy.log(text);
  }

  private ownRates(members: number[]): void {
    for (const i of members) this.countries[i].economy.sharedRate = null;
  }

  /** A currency union's central bank sets one rate for everyone, whatever each member would have liked. */
  private setSharedRates(): void {
    for (const u of this.unionList) {
      if (!u.currency) continue;
      const weight = u.members.reduce((a, i) => a + this.size[i], 0);
      const rate = u.members.reduce((a, i) => a + this.countries[i].economy.preferredRate() * this.size[i], 0) / weight;
      for (const i of u.members) this.countries[i].economy.sharedRate = rate;
    }
  }

  /** Pay into and out of shared budgets. Only each member's net amount crosses a border. */
  private shareBudgets(): void {
    for (const u of this.unionList) {
      if (!u.budget) continue;
      const last = u.members.map((i) => {
        const { economy: e } = this.countries[i];
        const s = e.history[e.history.length - 1];
        // Amounts are compared in the first member's money.
        return { i, people: e.households.length, unemployment: s.unemployment, paysIn: UNION_BUDGET * s.nominalGdp * this.rate(u.members[0], i) };
      });
      const people = last.reduce((a, m) => a + m.people, 0);
      const typical = last.reduce((a, m) => a + m.unemployment * m.people, 0) / people;
      const need = last.map((m) => m.people * (1 + 10 * Math.max(0, m.unemployment - typical)));
      const totalNeed = need.reduce((a, x) => a + x, 0);
      const pot = last.reduce((a, m) => a + m.paysIn, 0);
      last.forEach((m, k) => {
        const net = ((pot * need[k]) / totalNeed - m.paysIn) * this.rate(m.i, u.members[0]);
        const e = this.countries[m.i].economy;
        if (net > 0) e.receiveUnion(net);
        else e.payUnion(-net);
      });
    }
  }

  // ---------------------------------------------------------------- trade

  /** How each country's shoppers want to split their money, given last month's prices, currencies and tariffs. */
  private updateShares(): void {
    const n = this.countries.length;
    const price = this.countries.map(({ economy: e }) => e.history[e.history.length - 1].producerPrice);
    for (let i = 0; i < n; i++) {
      const pull = new Array<number>(n).fill(0);
      let home = 1;
      let sum = 0;
      for (let j = 0; j < n; j++) {
        if (j === i) continue;
        const weight = this.openness * this.size[j] * (this.inSameUnion(i, j) ? UNION_PREFERENCE : 1);
        const landed = price[j] * this.rate(i, j) * (1 + this.countries[i].economy.shadow.averageSurcharge(this.tariff(i, j)));
        pull[j] = weight * Math.pow(landed / price[i], -PRICE_SENSITIVITY);
        home -= weight;
        sum += pull[j];
      }
      for (let j = 0; j < n; j++) {
        const target = pull[j] / (Math.max(0.05, home) + sum);
        this.shares[i][j] = this.openness === 0 || !this.systems.countries ? 0 : this.shares[i][j] + HABIT * (target - this.shares[i][j]);
      }
    }
  }

  /**
   * One buyer in country i shops abroad: it picks one partner country this
   * month, visits a few firms there and buys from the cheapest first.
   */
  private buyAbroad(i: number, buyer: { cash: number }, budget: number): { units: number; spent: number } {
    const shares = this.shares[i];
    const total = shares.reduce((a, s) => a + s, 0);
    if (total <= 0 || budget <= 0) return { units: 0, spent: 0 };
    let pick = this.rng.next() * total;
    let j = 0;
    while (j < shares.length - 1 && (pick -= shares[j]) > 0) j++;
    if (j === i) return { units: 0, spent: 0 };

    const importer = this.countries[i].economy;
    const exporter = this.countries[j].economy;
    const fx = this.rate(i, j);
    const tariff = this.tariff(i, j);
    const visited: Firm[] = [];
    for (let k = 0; k < 3; k++) visited.push(this.rng.pick(exporter.firms));
    visited.sort((a, b) => a.price - b.price);

    let remaining = Math.min(budget * total, Math.max(0, buyer.cash));
    let units = 0;
    let spent = 0;
    for (const f of visited) {
      if (remaining <= 1e-9) break;
      if (f.inventory <= 1e-9) continue;
      const goods = f.price * fx;
      const route = importer.shadow.route(tariff);
      const extra = importer.shadow.surcharge(tariff, route);
      const q = Math.min(f.inventory, remaining / (goods * (1 + extra)));
      const due = q * goods * tariff;
      importer.payForImports(buyer, q * goods, route === "smuggled" ? 0 : due, q);
      if (route === "smuggled") importer.shadow.smuggle(buyer, due, q);
      else if (route === "seized") importer.shadow.seize(buyer, due);
      exporter.sellAbroad(f, q);
      units += q;
      spent += q * goods * (1 + extra);
      remaining -= q * goods * (1 + extra);
    }
    this.flows[this.flows.length - 1][j][i] += units;
    return { units, spent };
  }

  // ---------------------------------------------------------------- exchange rates

  /**
   * Floating currencies. Traders have a view of what each currency is worth
   * and move the market part of the way there every month. A currency is worth
   * more when prices at home are low compared with abroad, when it pays higher
   * real interest, when the country exports more than it imports, and when it
   * owes the rest of the world little. Members of a currency union move as one,
   * so prices that drift apart inside it can't be put right by the exchange rate.
   */
  private updateCurrencies(): void {
    const now = this.countries.map(({ economy: e }) => e.history[e.history.length - 1]);
    const average = (v: number[]) => v.reduce((a, x, k) => a + x * this.size[k], 0);
    const lnPrice = now.map((s) => Math.log(s.producerPrice));
    const realRate = now.map((s) => s.policyRate - s.inflation);
    const balance = this.countries.map(({ economy: e }) => {
      const year = e.history.slice(-12);
      return year.reduce((a, s) => a + s.tradeBalance, 0) / year.length;
    });
    const meanPrice = average(lnPrice);
    const meanReal = average(realRate);
    // Where traders would take each currency this month if it floated alone.
    // The real part moves gradually; differences in inflation pass straight through.
    const alone = now.map((s, i) => {
      const pull =
        0.5 * Math.max(-0.1, Math.min(0.1, realRate[i] - meanReal)) +
        0.5 * balance[i] -
        0.3 * Math.max(-1, Math.min(1, s.foreignDebtToGdp));
      return meanPrice - lnPrice[i] + this.realValue[i] + 0.12 * (pull - this.realValue[i]);
    });
    const move = alone.map((v, i) => {
      const u = this.unionOf(i);
      if (!u?.currency) return v - this.lnValue[i];
      const weight = u.members.reduce((a, k) => a + this.size[k], 0);
      return u.members.reduce((a, k) => a + (alone[k] - this.lnValue[k]) * this.size[k], 0) / weight;
    });
    for (let i = 0; i < now.length; i++) {
      this.lnValue[i] += move[i];
      this.realValue[i] = this.lnValue[i] - meanPrice + lnPrice[i];
    }
    this.countries.forEach(({ economy }, i) => {
      economy.currency = this.strength(i) / this.baseStrength[i];
      now[i].currency = economy.currency;
    });
  }

  /** What country i's money is worth against the average of the others'. */
  private strength(i: number): number {
    let others = 0;
    for (let j = 0; j < this.countries.length; j++) if (j !== i) others += this.lnValue[j] * this.size[j];
    return Math.exp(this.lnValue[i] - others / (1 - this.size[i]));
  }

  // ---------------------------------------------------------------- tariffs

  /** Party-run governments match tariffs well above their own, and drop theirs once the other side does. */
  private updateRetaliation(): void {
    const n = this.countries.length;
    for (let i = 0; i < n; i++) {
      const me = this.countries[i];
      for (let j = 0; j < n; j++) {
        if (i === j) continue;
        const them = this.countries[j];
        // Judged on the other side's normal tariff, so two governments answering each other can't spiral.
        const gap = them.economy.policy.importTariff - me.economy.policy.importTariff;
        const provoked =
          this.retaliation &&
          this.openness > 0 &&
          !this.inSameUnion(i, j) &&
          me.economy.partyGoverns && gap >= PROVOCATION;
        const was = this.extraTariff[i][j];
        if (!provoked) {
          this.grievanceMonths[i][j] = 0;
          if (was > 0) {
            this.extraTariff[i][j] = 0;
            me.economy.log(`Trade: ${me.def.name} drops its special tariff on goods from ${them.def.name}.`);
            them.economy.log(`Trade: ${me.def.name} drops its special tariff on ${them.def.name}'s goods.`);
          }
          continue;
        }
        if (++this.grievanceMonths[i][j] < RETALIATION_DELAY) continue;
        this.extraTariff[i][j] = gap;
        if (Math.abs(gap - was) >= 0.02) {
          const level = `${Math.round(this.tariff(i, j) * 100)}%`;
          me.economy.log(`Trade: ${me.def.name} answers ${them.def.name}'s tariffs with a ${level} tariff on its goods.`);
          them.economy.log(`Trade: ${me.def.name} hits back with a ${level} tariff on ${them.def.name}'s goods.`);
        }
      }
    }
  }
}

function list(items: string[]): string {
  return items.length <= 1 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}
