import type { Firm, Household } from "./agents.ts";
import type { Economy } from "./economy.ts";
import { Rng } from "./rng.ts";

/**
 * The shadow economy: work paid off the books and smuggled goods.
 *
 * Undeclared work is a deal between one worker and one firm. If a job goes
 * undeclared nobody pays tax on it, and the two split what they save: the firm
 * pays a bit less and the worker still takes home a bit more. Each pair weighs
 * the tax they would save against how cautious they both are and how likely an
 * inspection is, so high taxes push jobs off the books and strict enforcement
 * brings them back. Big firms are easier to spot, so they are more careful.
 * Undeclared work is paid for with undeclared sales, so the profit on it
 * escapes corporate tax too.
 *
 * Smuggling does the same to tariffs: some buyers of foreign goods pay a
 * smuggler rather than the tariff, more of them the higher the tariff.
 *
 * Inspectors cost money, more and more of it as enforcement gets stricter, and
 * bring in fines. Everything still moves through `Economy.pay`.
 */

/** Share of the tax saved on an undeclared job that the firm keeps by paying less. */
const FIRM_CUT = 0.4;
/** How much corporate tax counts next to income tax when a pair weighs going undeclared. */
const PROFIT_TAX_WEIGHT = 0.3;
/** Monthly chance that a worker and firm rethink whether the job is declared. */
const RETHINK = 0.1;
/** Monthly chance of an inspection at full enforcement. */
const INSPECTION_RATE = 0.02;
/** Fine for undeclared work, in months of the tax dodged. */
const FINE_MONTHS = 12;
/** Most of a firm's cash a fine can take, so an inspection hurts but doesn't kill by itself. */
const FINE_CASH_LIMIT = 0.4;
/** Months a firm keeps everything on the books after being caught. */
const CAUGHT_MEMORY = 24;
/** What smugglers charge, as a share of the tariff they avoid. */
const SMUGGLER_FEE = 0.5;
/** Chance a smuggled delivery is stopped at full enforcement. */
const SEIZURE_RATE = 0.5;
/** Cost of inspectors at full enforcement, as a share of potential output. */
const INSPECTOR_COST = 0.004;

export interface ShadowTotals {
  /** Units made by undeclared workers. */
  output: number;
  workers: number;
  /** Income and corporate tax that would have been paid on undeclared work. */
  taxLost: number;
  /** Tariffs that would have been paid on smuggled goods. */
  tariffsLost: number;
  fines: number;
  /** Units brought in without paying the tariff. */
  smuggledUnits: number;
  /** Paid to smugglers. */
  smugglerFees: number;
}

const nothing = (): ShadowTotals => ({ output: 0, workers: 0, taxLost: 0, tariffsLost: 0, fines: 0, smuggledUnits: 0, smugglerFees: 0 });

/** Share of foreign goods on which buyers try to dodge a tariff. */
export function smugglingAttempts(tariff: number, enforcement: number): number {
  if (tariff <= 0) return 0;
  return 0.8 * (1 - Math.exp(-Math.pow(tariff / 0.25, 1.5))) * (1 - 0.85 * enforcement);
}

/** Share of smuggled deliveries that inspectors stop. */
const seized = (enforcement: number) => SEIZURE_RATE * enforcement;

export class ShadowEconomy {
  /** Running totals for the month being simulated. */
  month = nothing();
  private readonly economy: Economy;
  /** Own random stream, so inspections don't disturb the rest of the model's luck. */
  private readonly rng: Rng;
  /** How reluctant each household is to break the rules (1 = typical). */
  private readonly caution: number[] = [];
  /** Months until each firm (by generation) forgets being caught. */
  private readonly caught = new Map<number, number>();

  constructor(economy: Economy, seed: number, households: number) {
    this.economy = economy;
    this.rng = new Rng((seed ^ 0x51ad_0e55) >>> 0);
    for (let i = 0; i < households; i++) this.addPerson(i);
  }

  /** Someone new to the workforce: how cautious are they about breaking the rules? */
  addPerson(id: number): void {
    this.caution[id] = this.rng.lognormal(1, 0.5);
  }

  /** When off, all pay is declared, nothing is smuggled and there are no inspectors. */
  private get on(): boolean {
    return this.economy.systems.shadow;
  }

  /** Switched off: every job goes on the books. */
  stop(): void {
    for (const h of this.economy.households) h.undeclared = false;
    this.caught.clear();
  }

  beginMonth(): void {
    this.month = nothing();
    for (const [firm, months] of this.caught) {
      if (months <= 1) this.caught.delete(firm);
      else this.caught.set(firm, months - 1);
    }
  }

  /** Months left in which this firm keeps everything on the books after being caught. */
  monthsCareful(f: Firm): number {
    return this.caught.get(f.generation) ?? 0;
  }

  /**
   * Worker and firm decide whether this month's pay is declared. `tax` is the
   * income tax due on `gross` if it is.
   */
  private decide(f: Firm, h: Household, gross: number, tax: number): void {
    if (!this.on) {
      h.undeclared = false;
      return;
    }
    const rethink = this.rng.chance(RETHINK);
    if (this.caught.has(f.generation)) h.undeclared = false;
    else if (rethink) {
      const saving = (gross > 0 ? tax / gross : 0) + PROFIT_TAX_WEIGHT * this.economy.policy.corporateTax;
      const e = this.economy.enforcement;
      const visibility = Math.pow(Math.max(1, f.workers.length) / 15, 0.25);
      const needed = this.economy.structural.evasionThreshold * this.caution[h.id] * visibility * (0.6 + 0.8 * e);
      h.undeclared = saving > needed;
    }
  }

  /**
   * Pay one worker, on or off the books. Returns what the firm paid and what
   * the worker is left with. The tax goes to the government here.
   */
  payWorker(f: Firm, h: Household, gross: number, allowance: number): { paid: number; tax: number } {
    const e = this.economy;
    const rate = e.policy.incomeTax;
    const due = Math.max(0, gross - allowance) * rate;
    this.decide(f, h, gross, due);
    if (!h.undeclared) {
      const paid = e.pay(f, h, gross);
      return { paid, tax: e.pay(h, e.government, Math.max(0, paid - allowance) * rate) };
    }
    const paid = e.pay(f, h, gross - FIRM_CUT * due);
    this.month.workers++;
    this.month.output += h.skill * f.productivity;
    this.month.taxLost += due;
    f.undeclaredLabour += h.skill;
    f.taxDodged += due;
    return { paid, tax: 0 };
  }

  /** Corporate tax due on a month's profit. The part made by undeclared workers stays hidden. */
  profitTax(f: Firm): number {
    const full = f.profit * this.economy.policy.corporateTax;
    const hidden = f.labour > 0 ? Math.min(1, f.undeclaredLabour / f.labour) : 0;
    this.month.taxLost += full * hidden;
    f.taxDodged += full * hidden;
    return full * (1 - hidden);
  }

  /** Inspectors visit some firms, fine those with undeclared workers and put the jobs back on the books. */
  inspect(): void {
    if (!this.on) return;
    const e = this.economy;
    const chance = INSPECTION_RATE * e.enforcement;
    for (const f of e.firms) {
      if (!this.rng.chance(chance) || f.taxDodged <= 0) continue;
      this.fine(f, Math.min(FINE_MONTHS * f.taxDodged, FINE_CASH_LIMIT * Math.max(0, f.cash)));
      for (const id of f.workers) e.household(id).undeclared = false;
      this.caught.set(f.generation, CAUGHT_MEMORY);
    }
  }

  private fine(who: { cash: number }, amount: number): number {
    const paid = this.economy.pay(who, this.economy.government, amount);
    this.economy.collect("fine", paid);
    this.month.fines += paid;
    return paid;
  }

  /** How one foreign delivery comes in: through customs, past it, or caught on the way. */
  route(tariff: number): "declared" | "smuggled" | "seized" {
    if (tariff <= 0 || !this.on) return "declared";
    const e = this.economy.enforcement;
    if (!this.rng.chance(smugglingAttempts(tariff, e))) return "declared";
    return this.rng.chance(seized(e)) ? "seized" : "smuggled";
  }

  /** What buyers pay on top of the price on average, once smuggling is allowed for. */
  averageSurcharge(tariff: number): number {
    if (!this.on) return tariff;
    const e = this.economy.enforcement;
    const through = smugglingAttempts(tariff, e) * (1 - seized(e));
    return tariff * (1 - through * (1 - SMUGGLER_FEE));
  }

  /** What the buyer pays on top of the price, as a share of it. */
  surcharge(tariff: number, route: "declared" | "smuggled" | "seized"): number {
    return route === "smuggled" ? SMUGGLER_FEE * tariff : tariff;
  }

  /** The buyer pays a smuggler, one of the poorer households, instead of the tariff. */
  smuggle(buyer: { cash: number }, tariffDue: number, units: number): void {
    const s = this.smuggler(buyer);
    const fee = this.economy.pay(buyer, s, SMUGGLER_FEE * tariffDue);
    s.income += fee;
    this.month.smugglerFees += fee;
    this.month.smuggledUnits += units;
    this.month.tariffsLost += tariffDue;
  }

  /** A stopped delivery: the buyer pays the tariff after all (see `payForImports`) and the smuggler a fine as big. */
  seize(buyer: { cash: number }, tariffDue: number): void {
    const s = this.smuggler(buyer);
    s.income -= this.fine(s, tariffDue);
  }

  private smuggler(buyer: { cash: number }): Household {
    const hh = this.economy.households;
    let best: Household | null = null;
    for (let k = 0; k < 4; k++) {
      const h = this.rng.pick(hh);
      if (h !== buyer && (best === null || h.cash < best.cash)) best = h;
    }
    return best ?? hh[buyer === hh[0] ? 1 : 0];
  }

  /** What inspectors cost, as a share of potential output. Catching the last few cheats costs the most. */
  inspectorCost(): number {
    if (!this.on) return 0;
    return INSPECTOR_COST * Math.pow(this.economy.policy.enforcement, 2);
  }
}
