import {
  type BenefitKind,
  type CentralBank,
  type EducationLevel,
  type Firm,
  type Government,
  type Household,
  noBenefits,
  noTaxes,
  type StudyPlace,
  type TaxKind,
} from "./agents.ts";
import { Banking } from "./banking.ts";
import { type GovernmentMode, type PolicyConfig, type SimConfig, type StructuralConfig, updatePolicy } from "./config.ts";
import { ADULT_AGE, birthRateFor, CHILD_LEAVES, FIRST_CHILD_AGE, inWorkforce, isRetired, LAST_CHILD_AGE, liveOneMonth, MAX_CHILDREN, needs, randomAge, randomChildren, randomRenter, usualSickShare, WITHOUT_LIFE_STAGES } from "./people.ts";
import { type PartyId, Politics } from "./politics.ts";
import { Rng } from "./rng.ts";
import { Schooling, studies } from "./schooling.ts";
import { PublicServices, serviceDefs, type ServiceId } from "./services.ts";
import { ShadowEconomy } from "./shadow.ts";
import { gini, mean, median, topShare } from "./stats.ts";
import { incomeTaxSaved, systemDefs, type Systems } from "./systems.ts";

/** What the government spent on each public service this month, and how good each is (1 = usual). */
type ServiceSnapshot = Record<`${ServiceId}Spending` | `${ServiceId}Level`, number>;

/** One month of aggregate (macro) indicators, all derived from agent states. */
export interface MacroSnapshot extends ServiceSnapshot {
  month: number;
  /** Units produced this month. */
  realGdp: number;
  /** Nominal value of final sales this month. */
  nominalGdp: number;
  /** Sales-weighted average price. */
  priceLevel: number;
  /** Year-on-year change in the price level. */
  inflation: number;
  /** Share of the workforce without a job. Pensioners don't count. */
  unemployment: number;
  /** Annual policy rate. */
  policyRate: number;
  /** Average monthly wage of employed workers. */
  avgWage: number;
  realWage: number;
  /** Nominal household consumption. */
  consumption: number;
  /** Everything the government bought: the services, `generalSpending` and `inspectorSpending`. */
  govPurchases: number;
  /** Public services bought as one lump sum, while they aren't told apart. */
  generalSpending: number;
  inspectorSpending: number;
  investment: number;
  /** Government debt / annualised nominal GDP. */
  debtToGdp: number;
  /** Monthly deficit / monthly nominal GDP. Counts one-off gifts and levies. */
  deficitToGdp: number;
  wealthGini: number;
  incomeGini: number;
  /** Share of household wealth held by the richest 10%. */
  top10WealthShare: number;
  bankruptcies: number;
  firmLoans: number;
  householdLoans: number;
  /** Households that stopped paying and had their loan written off. */
  householdDefaults: number;
  bankFailures: number;
  /** Average annual rate banks charge firms. */
  loanRate: number;
  bankEquity: number;
  /** Wages / nominal GDP. */
  laborShare: number;
  vacancies: number;
  inventories: number;
  /** Productivity-adjusted output vs. trend potential (1 = at potential). */
  outputGap: number;
  avgMarkup: number;
  /** Share of households who would back the government at an election today. */
  approval: number;
  /** Share who prefer the Fairness Party to the Enterprise Party. */
  fairnessShare: number;
  /** Average price of goods made here (the price level also counts imports). */
  producerPrice: number;
  /** Sales to other countries, in this country's money. */
  exports: number;
  /** Purchases from other countries, before tariffs, in this country's money. */
  imports: number;
  exportUnits: number;
  importUnits: number;
  /** (Exports − imports) / nominal GDP. */
  tradeBalance: number;
  /** Tariff income this month. */
  tariffs: number;
  /** Net money from a union's shared budget / nominal GDP (negative = pays in). */
  unionTransfers: number;
  /** What the country owes the rest of the world / annualised nominal GDP (negative = is owed). */
  foreignDebtToGdp: number;
  /** Strength of the currency against the other countries' (1 = at month 0, higher = stronger). */
  currency: number;
  /** Government spending on each benefit this month. */
  unemploymentBenefits: number;
  basicIncomes: number;
  pensions: number;
  childBenefits: number;
  housingBenefits: number;
  sicknessBenefits: number;
  /** Share of people (children included) living on less than 60% of the typical income, after rent and allowing for family size. */
  poverty: number;
  /** The same for children and for pensioners. */
  childPoverty: number;
  pensionerPoverty: number;
  /** Adults (one per household) and the children living with them. */
  adults: number;
  children: number;
  /** Births and deaths this month. */
  births: number;
  deaths: number;
  studentGrants: number;
  /** Fees students paid this month. */
  studyFees: number;
  /** Adults at college or university. */
  students: number;
  /** Share of working-age adults whose highest qualification is from college, and from university. */
  collegeShare: number;
  universityShare: number;
  /** Average pay of those at work by education, compared with people who went to work straight from school (1 = the same). */
  collegePay: number;
  universityPay: number;
  /** Average skill of people of working age who aren't studying. */
  averageSkill: number;
  /** Share of adults past the pension age. */
  retiredShare: number;
  /** Share of people in work who are off sick. */
  sickShare: number;
  /** Share of everything produced that is made by undeclared workers. Counted in GDP here; real statistics miss much of it. */
  shadowShare: number;
  /** Share of people at work who are paid off the books. */
  undeclaredShare: number;
  /** Units smuggled in past the tariff (included in `importUnits`). */
  smuggledUnits: number;
  /** Tax and tariffs dodged this month / nominal GDP. */
  taxGap: number;
  /** Fines collected this month. */
  fines: number;
  /** The government's account at the end of the month. Negative = debt. */
  governmentBalance: number;
  /** The rest of the government's income this month (see also `tariffs` and `fines`). */
  incomeTaxes: number;
  corporateTaxes: number;
  wealthTaxes: number;
  levies: number;
  /** The rest of its spending this month (see also `govPurchases` and the benefits). */
  debtInterest: number;
  bankRescues: number;
  unionPayments: number;
  gifts: number;
}

/**
 * How an economy reaches foreign sellers. `World` provides one per country;
 * an economy without one is closed and behaves exactly as if no other
 * countries existed.
 */
export interface ForeignMarket {
  /** Spend up to `budget` (tariff included) on imports. Returns units bought and money spent. */
  buy(buyer: { cash: number }, budget: number): { units: number; spent: number };
}

export type ShockKind =
  | "productivityBoom"
  | "supplyShock"
  | "helicopterMoney"
  | "creditCrunch"
  | "confidenceCrash"
  | "confidenceRestore";

/** Settings the inspector can change on one household. Omitted fields stay as they are. */
export interface HouseholdEdit {
  skill?: number;
  spendingFactor?: number;
  seeksWork?: boolean;
  /** In years. */
  age?: number;
  /** Number of children at home. */
  children?: number;
  renter?: boolean;
}

/** Settings the inspector can change on one firm. Omitted fields stay as they are. */
export interface FirmEdit {
  productivity?: number;
  /** null = let the firm set its markup itself. */
  pinnedMarkup?: number | null;
  /** null = let the firm set its wage offer itself. */
  pinnedWage?: number | null;
}

export interface EventLogEntry {
  month: number;
  text: string;
}

/** What is remembered of someone who died, for the zoom-in panel. */
export interface Obituary {
  month: number;
  /** In years. */
  age: number;
  /** Households that inherited. */
  heirs: number[];
}

/** However few children people have, a country keeps at least this share of its first households, so there is always an economy left. */
const SMALLEST_POPULATION = 0.2;

const NOTHING_BOUGHT = { units: 0, spent: 0 };

export class Economy {
  /** The numbers in force now. Some change while life stages are switched off. */
  readonly structural: StructuralConfig;
  private readonly configured: StructuralConfig;
  policy: PolicyConfig;
  /** Which parts of the model are switched on. Change them with `setSystems`. */
  readonly systems: Systems;
  readonly rng: Rng;

  month = 0;
  /** Everyone alive. Numbers are never reused, so look people up with `householdById`. */
  households: Household[] = [];
  private readonly byId: Array<Household | undefined> = [];
  readonly obituaries = new Map<number, Obituary>();
  firms: Firm[] = [];
  /** Competing banks: savings, loans to firms and households. */
  banking: Banking;
  government: Government;
  centralBank: CentralBank;
  /**
   * Currency traders' account in this country's money. Imports are paid into
   * it and exports are paid out of it, so a positive balance is what the
   * country owes the rest of the world, and money at home still adds up.
   */
  external = { cash: 0 };
  /** Set by `World`; null means no trade. */
  foreign: ForeignMarket | null = null;
  /** Strength of the currency against the other countries' (set by `World`). */
  currency = 1;
  /** Interest rate set by a currency union's common central bank; null = this country's own bank decides. */
  sharedRate: number | null = null;
  /** Voters, elections and (optionally) parties that run policy. */
  politics: Politics;
  /** Undeclared work, smuggling and the inspectors who look for them. */
  readonly shadow: ShadowEconomy;
  /** What government spending goes on, and what the country gets for it. */
  readonly services: PublicServices;
  /** Schools, colleges and universities: who studies and what they learn. */
  readonly schooling: Schooling;

  history: MacroSnapshot[] = [];
  events: EventLogEntry[] = [];

  /** Own random stream: who wants a big purchase doesn't disturb the rest of the model's luck. */
  private readonly bigPurchaseRng: Rng;
  /** Own random stream for births, deaths and illness. */
  private readonly lifeRng: Rng;
  /** Own random stream for who inherits and what new adults are like. */
  private readonly populationRng: Rng;
  private vitals = { births: 0, deaths: 0 };
  private firmGeneration = 0;
  private bankruptciesThisMonth = 0;
  /** Monthly expected inflation, partially anchored to the target. */
  private expectedInflation: number;
  /** Credibility of the inflation target (0..1). */
  private readonly credibility = 0.6;
  private trendProductivity: number;
  private initialCashTotal = 0;
  private trade = { exports: 0, imports: 0, exportUnits: 0, importUnits: 0, tariffs: 0, transfers: 0 };
  /** Households in the order they shop this month. */
  private queue: number[] = [];
  /** Running totals for the month being simulated. */
  private flows = { avgWagePrev: 0, wages: 0, households: 0, government: 0, investment: 0 };

  constructor(config: SimConfig) {
    this.configured = config.structural;
    this.structural = { ...config.structural, ...(config.systems.lifeStages ? {} : WITHOUT_LIFE_STAGES) };
    this.policy = { ...config.policy };
    this.systems = { ...config.systems };
    this.rng = new Rng(this.structural.seed);
    this.bigPurchaseRng = new Rng((this.structural.seed ^ 0x2f0b4c47) >>> 0);
    this.lifeRng = new Rng((this.structural.seed ^ 0x11fe_c1c1) >>> 0);
    this.populationRng = new Rng((this.structural.seed ^ 0x3b1d_7a95) >>> 0);
    this.expectedInflation = this.policy.inflationTarget / 12;
    this.trendProductivity = this.structural.initialProductivity;
    this.government = { cash: 0, taxes: 0, taxesByKind: noTaxes(), benefits: 0, benefitsByKind: noBenefits(), purchases: 0, interest: 0, bailouts: 0, gifts: 0, levies: 0 };
    this.centralBank = { rate: this.policy.neutralRate + this.policy.inflationTarget };

    this.banking = new Banking(this, 0.1 * this.structural.firms * this.structural.initialFirmCash * 2);
    this.schooling = new Schooling(this, this.structural.seed);
    this.createAgents();
    this.services = new PublicServices(this);
    this.shadow = new ShadowEconomy(this, this.structural.seed, this.structural.households);
    this.politics = new Politics(this.structural.seed, this.structural.households, this.policy.government, this.policy.electionEvery);
    this.initialCashTotal = this.totalCash();
    this.history.push(this.snapshot(0, 0, 0, 0, 0, 0));

    if (this.structural.burnInMonths > 0) {
      for (let i = 0; i < this.structural.burnInMonths; i++) this.step();
      this.rebase();
    }
  }

  /** Forget everything but the last year (needed for year-on-year inflation) and call this moment month 0. */
  rebase(): void {
    const offset = this.month;
    const currency = this.currency;
    this.history = this.history.slice(-13).map((s) => ({ ...s, month: s.month - offset, currency: s.currency / currency }));
    this.currency = 1;
    this.month = 0;
    this.events = [];
    this.obituaries.clear();
    this.politics.elections = this.politics.elections.map((r) => ({ ...r, month: r.month - offset }));
  }

  // ---------------------------------------------------------------- setup

  private createAgents(): void {
    const s = this.structural;
    const r = this.rng;
    let ownershipTotal = 0;
    for (let i = 0; i < s.households; i++) {
      const own = r.lognormal(1, s.ownershipSigma);
      ownershipTotal += own;
      const age = randomAge(this.lifeRng);
      const h = this.addHousehold({
        cash: s.initialHouseholdCash * r.lognormal(1, 0.5),
        skill: r.lognormal(1, s.skillSigma),
        ownership: own,
        wage: s.initialWage,
        expectedIncome: s.initialWage * 0.75,
        bank: i % this.banking.banks.length,
        age,
        children: randomChildren(age, this.birthRate, this.lifeRng),
        renter: false,
        parent: null,
      });
      h.renter = randomRenter(h.skill, s, this.lifeRng);
      this.schooling.settle(h);
    }
    for (const h of this.households) h.ownership /= ownershipTotal;

    for (let i = 0; i < s.firms; i++) this.firms.push(this.newFirm(i, s.initialFirmCash));

    // Start near full employment: deal workers out round-robin, leaving ~5% unemployed.
    const order = r.shuffle(this.households.filter((h) => inWorkforce(h, s)).map((h) => h.id));
    const employedCount = Math.round(order.length * 0.95);
    for (let k = 0; k < employedCount; k++) {
      const h = this.household(order[k]);
      this.hire(this.firms[k % this.firms.length], h);
    }
    for (const f of this.firms) {
      f.expectedSales = f.labour * f.productivity;
      f.desiredLabour = f.labour;
      f.inventory = f.expectedSales * s.inventoryTarget;
    }

    // The government's starting debt is the counterpart of everyone's initial cash.
    this.government.cash = -(
      this.households.reduce((a, h) => a + h.cash, 0) +
      this.firms.reduce((a, f) => a + f.cash, 0) +
      this.banking.cash
    );
  }

  /** A new household with the next free number. */
  private addHousehold(start: Pick<Household, "cash" | "skill" | "ownership" | "wage" | "expectedIncome" | "bank" | "age" | "children" | "renter" | "parent">): Household {
    const h: Household = {
      id: this.byId.length,
      employer: null,
      monthsUnemployed: 0,
      income: 0,
      consumption: 0,
      lastSupplier: null,
      spendingFactor: 1,
      seeksWork: true,
      loan: 0,
      debtPayment: 0,
      missedPayments: 0,
      creditBan: 0,
      sick: false,
      rent: 0,
      benefits: 0,
      undeclared: false,
      education: "school",
      studying: null,
      studyMonths: 0,
      ...start,
    };
    this.households.push(h);
    this.byId.push(h);
    return h;
  }

  /** The household with this number, if that person is still alive. */
  householdById(id: number): Household | undefined {
    return this.byId[id];
  }

  /** The same, for numbers known to be alive, such as a firm's workers. */
  household(id: number): Household {
    const h = this.byId[id];
    if (!h) throw new Error(`Household #${id} no longer exists.`);
    return h;
  }

  private newFirm(id: number, cash: number): Firm {
    const s = this.structural;
    const avg = this.firms.length > 0 ? this.averages() : null;
    return {
      id,
      generation: this.firmGeneration++,
      cash,
      bank: this.firms.length < s.firms ? id % this.banking.banks.length : this.banking.randomBank(),
      loan: 0,
      price: avg ? avg.price : s.initialPrice,
      markup: avg ? avg.markup : s.initialPrice / (s.initialWage / s.initialProductivity) - 1,
      wageOffer: avg ? avg.wage : s.initialWage,
      productivity: (avg ? avg.productivity : s.initialProductivity) * this.rng.uniform(0.95, 1.05),
      inventory: 0,
      workers: [],
      labour: 0,
      desiredLabour: 0,
      expectedSales: avg ? avg.sales * 0.5 : 0,
      sales: 0,
      revenue: 0,
      output: 0,
      wageBill: 0,
      investment: 0,
      profit: 0,
      unfilled: 0,
      age: 0,
      idleMonths: 0,
      pinnedMarkup: null,
      pinnedWage: null,
      undeclaredLabour: 0,
      taxDodged: 0,
    };
  }

  private averages(): { price: number; markup: number; wage: number; productivity: number; sales: number } {
    const live = this.firms;
    return {
      price: mean(live.map((f) => f.price)),
      markup: mean(live.map((f) => f.markup)),
      wage: mean(live.map((f) => f.wageOffer)),
      productivity: mean(live.map((f) => f.productivity)),
      sales: mean(live.map((f) => f.expectedSales)),
    };
  }

  // ---------------------------------------------------------------- money

  /** The only way money moves. Returns the amount actually paid (never overdraws households/firms). */
  readonly pay = (from: { cash: number }, to: { cash: number }, amount: number, allowOverdraft = false): number => {
    if (!(amount > 0)) return 0;
    const paid = allowOverdraft ? amount : Math.min(amount, Math.max(0, from.cash));
    from.cash -= paid;
    to.cash += paid;
    return paid;
  };

  /** Note down tax the government has just been paid. */
  collect(kind: TaxKind, paid: number): void {
    this.government.taxes += paid;
    this.government.taxesByKind[kind] += paid;
  }

  totalCash(): number {
    let t = this.banking.cash + this.government.cash + this.external.cash;
    for (const h of this.households) t += h.cash;
    for (const f of this.firms) t += f.cash;
    return t;
  }

  /** Should always be ~0: money is neither created nor destroyed outside `pay`. */
  cashDrift(): number {
    return this.totalCash() - this.initialCashTotal;
  }

  // ---------------------------------------------------------------- labour

  private hire(f: Firm, h: Household): void {
    h.employer = f.id;
    h.undeclared = false;
    h.monthsUnemployed = 0;
    f.workers.push(h.id);
    f.labour += h.skill;
  }

  private fire(f: Firm, h: Household): void {
    const idx = f.workers.indexOf(h.id);
    if (idx >= 0) f.workers.splice(idx, 1);
    f.labour -= h.skill;
    if (f.workers.length === 0) f.labour = 0;
    h.employer = null;
    h.undeclared = false;
  }

  // ---------------------------------------------------------------- step

  step(): MacroSnapshot {
    this.beginMonth();
    this.shopping();
    this.governmentShopping();
    this.investing();
    return this.closeMonth();
  }

  // One month in phases, so that `World` can run several economies in
  // lockstep: everyone produces first, then goods are sold at home and abroad.

  /** Policy rate, plans, jobs, production, pay, benefits and interest. */
  beginMonth(): void {
    this.month++;
    const s = this.structural;
    const p = this.policy;
    const prev = this.history[this.history.length - 1];
    this.bankruptciesThisMonth = 0;
    this.banking.beginMonth();
    this.shadow.beginMonth();
    const gov = this.government;
    this.trade = { exports: 0, imports: 0, exportUnits: 0, importUnits: 0, tariffs: 0, transfers: 0 };
    gov.taxes = gov.benefits = gov.purchases = gov.interest = gov.bailouts = 0;
    gov.taxesByKind = noTaxes();
    gov.benefitsByKind = noBenefits();
    this.vitals = { births: 0, deaths: 0 };
    for (const h of this.households) {
      h.income = 0;
      h.consumption = 0;
      h.benefits = 0;
    }

    this.setPolicyRate(prev);
    this.updateExpectations();
    const avgWagePrev = prev.avgWage > 0 ? prev.avgWage : s.initialWage;

    this.serviceEffects();

    // 0. A month of life: birthdays, births, illness, retirement and death.
    if (this.systems.lifeStages) this.life(avgWagePrev);

    // 1. Firms plan production and wages, and secure financing.
    for (const f of this.firms) this.planFirm(f);

    // 2. Labour market.
    this.labourMarket(avgWagePrev);

    // 3. Production and wages.
    let wagesPaid = 0;
    const allowance = p.taxFreeAllowance * avgWagePrev;
    for (const f of this.firms) {
      let absent = 0;
      for (const id of f.workers) if (this.household(id).sick) absent += this.household(id).skill;
      f.output = Math.max(0, f.labour - absent) * f.productivity;
      f.inventory = f.inventory * 0.98 + f.output;
      f.wageBill = 0;
      f.undeclaredLabour = 0;
      f.taxDodged = 0;
      const unpaid: Household[] = [];
      for (const id of f.workers) {
        const h = this.household(id);
        if (h.sick) continue; // off sick: the government steps in, below
        const gross = f.wageOffer * h.skill;
        const { paid, tax } = this.shadow.payWorker(f, h, gross, allowance);
        if (paid < gross * 0.5) unpaid.push(h);
        f.wageBill += paid;
        wagesPaid += paid;
        h.wage = paid;
        h.income += paid;
        this.collect("income", tax);
        h.income -= tax;
      }
      // Workers the firm couldn't pay walk out.
      for (const h of unpaid) this.fire(f, h);
    }

    // 4. Benefits, a month of study, then rent.
    this.payBenefits(avgWagePrev);
    this.schooling.study(avgWagePrev);
    this.payRents(avgWagePrev);

    // 5. Interest on savings, loans and government debt; households repay their loans.
    this.banking.settle(avgWagePrev, [this.external]);

    // Every firm's shelves are stocked; sales start from zero.
    for (const f of this.firms) {
      f.sales = 0;
      f.revenue = 0;
    }
    this.flows = { avgWagePrev, wages: wagesPaid, households: 0, government: 0, investment: 0 };
  }

  /** Public services get better or worse with their budgets, and with them people's health and what workers can make. */
  private serviceEffects(): void {
    const change = this.services.beginMonth();
    if (change !== 1) {
      for (const f of this.firms) f.productivity *= change;
      this.trendProductivity *= change;
    }
    if (this.systems.lifeStages) this.structural.illnessRate = this.configured.illnessRate * this.services.illness;
  }

  /** How far tax and customs checks really get: the policy, helped or held back by police and courts. */
  get enforcement(): number {
    return Math.min(1, this.policy.enforcement * this.services.policing);
  }

  /** Ageing, children and illness, and what follows for jobs, homes and savings. */
  private life(avgWage: number): void {
    const s = this.structural;
    const smallest = SMALLEST_POPULATION * s.households;
    // A copy, because people join and leave along the way.
    for (const h of [...this.households]) {
      const { event, born, grownUp } = liveOneMonth(h, s, this.birthRate, this.lifeRng);
      if (born) this.vitals.births++;
      if (this.systems.population) for (let k = 0; k < grownUp; k++) this.comeOfAge(h, avgWage);
      if (event === null) continue;
      if (h.employer !== null) this.fire(this.firms[h.employer], h);
      if (event === "retired") continue;
      this.vitals.deaths++;
      this.settleDebts(h);
      if (this.systems.population && this.households.length > smallest) this.bury(h);
      else this.succeed(h, avgWage);
    }
  }

  /** Monthly chance that someone aged 22 to 42 has a child. */
  private get birthRate(): number {
    return this.systems.population ? birthRateFor(this.policy.childrenPerCouple) : this.structural.birthRate;
  }

  /** A child turns 18 and sets up a household, with no savings yet. */
  private comeOfAge(parent: Household, avgWage: number): void {
    const h = this.addHousehold({
      cash: 0,
      skill: 1,
      ownership: 0,
      wage: 0,
      expectedIncome: 0,
      bank: parent.bank,
      age: CHILD_LEAVES * 12,
      children: [],
      renter: false,
      parent: parent.id,
    });
    this.politics.addVoter(h.id);
    this.shadow.addPerson(h.id);
    this.startAdultLife(h, avgWage, this.populationRng);
  }

  /** Every new adult starts here, whether they grew up or took over from someone who died: their skill, home, and first job search or place to study. */
  private startAdultLife(h: Household, avgWage: number, r: Rng): void {
    const s = this.structural;
    h.skill = r.lognormal(1, s.skillSigma);
    h.renter = randomRenter(h.skill, s, r);
    h.expectedIncome = 0.6 * avgWage;
    this.schooling.leaveSchool(h, avgWage);
    h.wage = 0.8 * avgWage * h.skill;
  }

  /** The savings of someone who died pay off what they owe. The bank loses the rest. */
  private settleDebts(h: Household): void {
    if (h.loan <= 0) return;
    this.banking.repayHousehold(h, h.loan);
    this.banking.writeOffHousehold(h);
  }

  /**
   * Someone dies and leaves the population. Children still at home move in
   * with another family. Savings and shares are split between grown-up
   * children; without any, they go to that family or to a younger relative.
   */
  private bury(h: Household): void {
    this.households.splice(this.households.indexOf(h), 1);
    this.byId[h.id] = undefined;

    const age = h.age / 12;
    const heirs = this.households.filter((x) => x.parent === h.id);
    if (h.children.length > 0) {
      const room = MAX_CHILDREN - h.children.length;
      const family = this.findRelative((x) => x.age >= FIRST_CHILD_AGE * 12 && x.age < (LAST_CHILD_AGE + CHILD_LEAVES) * 12 && x.children.length <= room);
      family.children.push(...h.children);
      if (heirs.length === 0) heirs.push(family);
    }
    if (heirs.length === 0) heirs.push(this.findRelative((x) => age - x.age / 12 >= 20 && age - x.age / 12 <= 45));

    const cash = h.cash / heirs.length;
    for (const heir of heirs) {
      this.pay(h, heir, cash);
      heir.ownership += h.ownership / heirs.length;
    }
    // Rounding dust, either way.
    this.pay(h, heirs[0], h.cash);
    this.pay(heirs[0], h, -h.cash, true);
    this.obituaries.set(h.id, { month: this.month, age: Math.floor(age), heirs: heirs.map((x) => x.id) });
  }

  /** Someone who fits, or anyone at all if nobody turns up who does. */
  private findRelative(fits: (h: Household) => boolean): Household {
    const r = this.populationRng;
    for (let k = 0; k < 50; k++) {
      const h = r.pick(this.households);
      if (fits(h)) return h;
    }
    return r.pick(this.households);
  }

  /** Someone dies and a 20-year-old heir takes over what is left, shares included. */
  private succeed(h: Household, avgWage: number): void {
    h.age = ADULT_AGE * 12;
    h.children = [];
    h.sick = false;
    h.parent = null;
    h.monthsUnemployed = 0;
    h.missedPayments = 0;
    h.creditBan = 0;
    h.spendingFactor = 1;
    h.seeksWork = true;
    this.startAdultLife(h, avgWage, this.lifeRng);
  }

  private payBenefit(h: Household, kind: BenefitKind, amount: number): void {
    const paid = this.pay(this.government, h, amount, true);
    this.government.benefits += paid;
    this.government.benefitsByKind[kind] += paid;
    h.benefits += paid;
    h.income += paid;
  }

  private payBenefits(avgWage: number): void {
    const p = this.policy;
    const s = this.structural;
    for (const h of this.households) {
      if (isRetired(h, s)) this.payBenefit(h, "pension", p.pension * avgWage);
      else if (h.studying !== null) this.payBenefit(h, "student", p.studentGrant * avgWage);
      else if (h.employer === null) {
        this.payBenefit(h, "unemployment", p.benefitReplacement * avgWage);
        h.monthsUnemployed++;
      } else if (h.sick) this.payBenefit(h, "sickness", p.sicknessBenefit * h.wage);
      // Basic income: the same payment to everyone, in or out of work.
      this.payBenefit(h, "basicIncome", p.basicIncome * avgWage);
      // Help with rent goes to tenants with less than six months' average pay
      // saved: in full up to half the average wage, shrinking to nothing at the average.
      if (h.renter && h.cash < 6 * avgWage) {
        const entitled = Math.min(1, Math.max(0, 2 * (1 - h.income / avgWage)));
        this.payBenefit(h, "housing", p.housingBenefit * entitled * this.rentFor(h, avgWage));
      }
      if (this.systems.lifeStages) this.payBenefit(h, "child", p.childBenefit * avgWage * h.children.length);
    }
  }

  private rentFor(h: Household, avgWage: number): number {
    return this.structural.rentLevel * avgWage * (1 + 0.15 * h.children.length);
  }

  /** Tenants pay what they can. The homes belong to the people who own the firms, who are taxed on the rent. */
  private payRents(avgWage: number): void {
    const landlords = { cash: 0 };
    for (const h of this.households) {
      h.rent = h.renter ? this.pay(h, landlords, this.rentFor(h, avgWage)) : 0;
      h.income -= h.rent;
    }
    this.distributeDividends(landlords);
  }

  /**
   * 6. Goods market: households. With `rounds` above 1, each call serves one
   * slice of the households (`round` = 0, 1, …), so countries can take turns.
   */
  shopping(round = 0, rounds = 1): void {
    if (round === 0) this.queue = this.rng.shuffle(this.households.map((h) => h.id));
    const n = this.queue.length;
    const slice = this.queue.slice(Math.floor((round * n) / rounds), Math.floor(((round + 1) * n) / rounds));
    this.householdShopping(slice);
  }

  /** 6a. Goods market: the government. */
  governmentShopping(): void {
    this.flows.government = this.governmentPurchases(this.history[this.history.length - 1]).spent;
  }

  /** 6b. Goods market: firms buy investment goods. */
  investing(): void {
    this.flows.investment = this.firmInvestment();
  }

  /** Firm accounts, dividends, prices, exits, technology, and measuring the month. */
  closeMonth(): MacroSnapshot {
    const s = this.structural;
    const p = this.policy;
    const prev = this.history[this.history.length - 1];

    // 7. Firm accounts, dividends, prices, exits.
    const dividendPool = { cash: 0 };
    for (const f of this.firms) this.closeFirmBooks(f, dividendPool);
    this.shadow.inspect();
    this.exitsAndEntries();
    this.banking.endMonth(dividendPool, prev.nominalGdp);
    this.distributeDividends(dividendPool);
    if (p.wealthTax > 0) this.collectWealthTax(this.flows.avgWagePrev);

    // 8. Technology.
    const g = s.productivityGrowth;
    this.trendProductivity *= 1 + this.trendGrowth();
    for (const f of this.firms) {
      const intensity = f.investment / Math.max(1, f.revenue);
      f.productivity *= 1 + g + s.investmentEfficiency * Math.min(0.5, intensity) + this.rng.normal(0, 0.003);
    }

    // 9. Household expectations.
    for (const h of this.households) h.expectedIncome = (1 - s.incomeUpdate) * h.expectedIncome + s.incomeUpdate * h.income;

    const { wages, households, government, investment } = this.flows;
    const snap = this.snapshot(this.month, wages, households, government, investment, prev.priceLevel);
    this.history.push(snap);
    // Gifts and levies made between now and next month count towards next month.
    this.government.gifts = this.government.levies = 0;
    // Voters react to the month, elections are held, and a governing party adjusts policy for next month.
    this.politics.update(this, snap);
    snap.approval = this.politics.approval;
    snap.fairnessShare = this.politics.fairnessShare;
    return snap;
  }

  /** Expected monthly productivity growth: exogenous plus normal investment-driven. */
  trendGrowth(): number {
    const s = this.structural;
    return s.productivityGrowth + s.investmentEfficiency * s.investmentShare;
  }

  private setPolicyRate(prev: MacroSnapshot): void {
    this.centralBank.rate = this.sharedRate ?? this.preferredRate(prev);
  }

  /** The rate this country's own central bank would set this month. */
  preferredRate(prev = this.history[this.history.length - 1]): number {
    const p = this.policy;
    if (!p.taylorRule) return p.fixedRate;
    const pi = this.history.length > 12 ? prev.inflation : p.inflationTarget;
    const target =
      p.neutralRate +
      pi +
      (p.taylorInflationWeight - 1) * (pi - p.inflationTarget) -
      p.taylorUnemploymentWeight * (prev.unemployment - p.naturalUnemployment) -
      // A central bank that isn't independent gets leaned on to keep rates low.
      this.politics.ratePressure(this);
    // Smooth toward target; zero lower bound.
    const next = 0.85 * this.centralBank.rate + 0.15 * target;
    return Math.max(0, Math.min(0.2, next));
  }

  private updateExpectations(): void {
    const target = this.policy.inflationTarget / 12;
    const h = this.history;
    let recent = target;
    if (h.length > 4) {
      const a = h[h.length - 1].priceLevel;
      const b = h[h.length - 4].priceLevel;
      if (a > 0 && b > 0) recent = Math.pow(a / b, 1 / 3) - 1;
    }
    const anchored = this.credibility * target + (1 - this.credibility) * recent;
    this.expectedInflation = 0.7 * this.expectedInflation + 0.3 * anchored;
  }

  private planFirm(f: Firm): void {
    const s = this.structural;
    const p = this.policy;
    f.age++;
    // Production target: expected sales plus an inventory buffer.
    const targetOutput = Math.max(0, f.expectedSales * (1 + s.inventoryTarget) - f.inventory * 0.98);
    // Adjust the workforce gradually toward the target rather than all at once.
    const target = targetOutput / Math.max(1e-9, f.productivity);
    f.desiredLabour = f.labour > 0 ? (1 - s.labourAdjustment) * f.labour + s.labourAdjustment * target : target;

    // Wage offer: drift with expected inflation and trend productivity, a
    // Phillips-curve term for labour-market slack, and a firm-specific push
    // when its own vacancies went unfilled.
    const u = this.history[this.history.length - 1].unemployment;
    const slack = (p.naturalUnemployment - u) * s.phillipsSlope;
    let w = f.wageOffer * (1 + this.expectedInflation + this.trendGrowth() + slack);
    const r = this.rng.next() * s.wageStep;
    if (f.unfilled > Math.max(0.5, 0.1 * f.desiredLabour)) w *= 1 + r;
    else if (f.labour > f.desiredLabour * 1.1) w *= 1 - r * 0.3;
    if (f.pinnedWage !== null) w = f.pinnedWage;
    f.wageOffer = Math.max(w, p.minimumWage);

    // Financing: make sure next month's wage bill is covered.
    const neededBill = f.desiredLabour * f.wageOffer;
    const buffer = neededBill * 0.2;
    if (f.cash < neededBill + buffer) {
      const ask = neededBill + buffer - f.cash;
      const granted = this.banking.lendToFirm(f, ask);
      if (granted < ask) {
        // Can't afford the whole plan: scale labour demand to what cash allows.
        const affordable = Math.max(0, f.cash) / Math.max(1e-9, f.wageOffer * 1.05);
        f.desiredLabour = Math.min(f.desiredLabour, affordable);
      }
    }
  }

  private labourMarket(avgWage: number): void {
    const s = this.structural;
    const p = this.policy;
    const r = this.rng;

    // Natural churn and layoffs.
    for (const f of this.firms) {
      for (const id of [...f.workers]) {
        if (r.chance(s.separationRate)) this.fire(f, this.household(id));
      }
      if (f.labour > f.desiredLabour * 1.05 && f.workers.length > 0) {
        const shuffled = r.shuffle([...f.workers]);
        let quota = Math.max(1, Math.ceil(f.workers.length * s.maxLayoffShare));
        for (const id of shuffled) {
          if (f.labour <= f.desiredLabour * 1.05 || quota-- <= 0) break;
          this.fire(f, this.household(id));
        }
      }
    }

    const vacancy = (f: Firm) => f.desiredLabour - f.labour;
    const hiring = this.firms.filter((f) => vacancy(f) > 0);
    const benefit = p.benefitReplacement * avgWage;

    // Job seekers: the unemployed plus a few employed workers looking around.
    const seekers: Household[] = [];
    for (const h of this.households) {
      if (h.sick || !inWorkforce(h, s)) continue;
      if (h.employer === null || r.chance(s.quitRate)) seekers.push(h);
    }
    r.shuffle(seekers);

    for (const h of seekers) {
      if (hiring.length === 0) break;
      const current = h.employer !== null ? this.firms[h.employer] : null;
      const reservation =
        current !== null
          ? current.wageOffer * h.skill * 1.05
          : Math.max(benefit * 0.9, h.wage * Math.pow(0.97, h.monthsUnemployed));
      let best: Firm | null = null;
      for (let k = 0; k < s.jobApplications; k++) {
        const f = r.pick(hiring);
        if (vacancy(f) <= 0 || f === current) continue;
        if (f.wageOffer * h.skill < reservation) continue;
        if (best === null || f.wageOffer > best.wageOffer) best = f;
      }
      if (best) {
        if (current) this.fire(current, h);
        this.hire(best, h);
      }
    }

    for (const f of this.firms) f.unfilled = Math.max(0, vacancy(f));
  }

  /** Pay for imports: the goods in this country's money to currency traders, the tariff to the government. */
  payForImports(buyer: { cash: number }, cost: number, tariff: number, units: number): void {
    this.pay(buyer, this.external, cost);
    const t = this.pay(buyer, this.government, tariff);
    this.collect("tariff", t);
    this.trade.tariffs += t;
    this.trade.imports += cost;
    this.trade.importUnits += units;
  }

  /** The government pays into a union's shared budget (in this country's money). */
  payUnion(amount: number): void {
    this.trade.transfers -= this.pay(this.government, this.external, amount, true);
  }

  /** Money from a union's shared budget, split equally between households. */
  receiveUnion(amount: number): void {
    const each = amount / this.households.length;
    for (const h of this.households) {
      this.pay(this.external, h, each, true);
      h.income += each;
    }
    this.trade.transfers += amount;
  }

  /** Sell `units` from one firm's stock to a foreign buyer, who pays through the currency traders. */
  sellAbroad(f: Firm, units: number): void {
    const cost = this.pay(this.external, f, units * f.price, true);
    f.inventory -= units;
    f.sales += units;
    f.revenue += cost;
    this.trade.exports += cost;
    this.trade.exportUnits += units;
  }

  /** Buy `budget` worth of goods by visiting a few firms and buying from the cheapest first. */
  private shop(buyer: { cash: number }, budget: number, visits: number, habit: number | null, maxPrice = Infinity): { units: number; spent: number; supplier: number | null } {
    const r = this.rng;
    const candidates: Firm[] = [];
    if (habit !== null && this.firms[habit]) candidates.push(this.firms[habit]);
    for (let k = 0; k < visits; k++) {
      const f = r.pick(this.firms);
      if (f !== buyer) candidates.push(f);
    }
    candidates.sort((a, b) => a.price - b.price);
    let remaining = budget;
    let units = 0;
    let supplier: number | null = null;
    for (const f of candidates) {
      if (remaining <= 1e-9) break;
      if (f.price > maxPrice) break;
      if (f.inventory <= 1e-9) continue;
      const q = Math.min(f.inventory, remaining / f.price);
      const cost = this.pay(buyer, f, q * f.price, buyer === this.government);
      const bought = cost / f.price;
      f.inventory -= bought;
      f.sales += bought;
      f.revenue += cost;
      units += bought;
      remaining -= cost;
      if (supplier === null) supplier = f.id;
    }
    return { units, spent: budget - remaining, supplier };
  }

  /** These households do their shopping. */
  private householdShopping(ids: number[]): void {
    const s = this.structural;
    const p = this.policy;
    const realRate = this.centralBank.rate - this.expectedInflation * 12;
    const rateEffect = Math.max(0.5, 1 - s.rateSensitivity * (realRate - p.neutralRate));
    for (const id of ids) {
      const h = this.household(id);
      const wanted =
        h.spendingFactor *
        p.confidence *
        (1 + s.childSpending * h.children.length) *
        (s.mpcIncome * rateEffect * Math.max(0, h.expectedIncome - h.debtPayment) + s.mpcWealth * Math.max(0, h.cash));
      // Care the state doesn't provide has to be bought.
      const desired = Math.max(0, wanted + this.careCost(h));
      // Short of cash this month: borrow the difference if the bank agrees.
      if (desired > h.cash) this.banking.lendToHousehold(h, desired - Math.max(0, h.cash));
      const budget = Math.min(desired, Math.max(0, h.cash));
      const abroad = this.foreign ? this.foreign.buy(h, budget) : NOTHING_BOUGHT;
      const res = this.shop(h, budget - abroad.spent, s.shopVisits, h.lastSupplier);
      if (res.supplier !== null) h.lastSupplier = res.supplier;
      h.consumption = res.spent + abroad.spent + this.bigPurchase(h).spent;
      this.flows.households += h.consumption;
    }
  }

  /**
   * Now and then a household in work wants something big, like a car. It pays
   * what it can from savings above two months' income and borrows the rest.
   * People do this less when borrowing is dear or confidence is low.
   */
  private bigPurchase(h: Household): { units: number; spent: number } {
    const none = { units: 0, spent: 0 };
    const s = this.structural;
    const p = this.policy;
    const wants = this.bigPurchaseRng.next();
    const size = this.bigPurchaseRng.uniform(0.6, 1.4);
    if (h.employer === null || h.spendingFactor <= 0) return none;
    const realRate = this.banking.averageFirmRate() - this.expectedInflation * 12;
    const rateFactor = Math.max(0, 1 - s.investmentRateSensitivity * (realRate - p.neutralRate - s.normalLoanSpread));
    // Nerves hit big purchases harder than the weekly shop.
    if (wants >= s.bigPurchaseChance * h.spendingFactor * Math.pow(p.confidence, 2) * Math.min(1.5, rateFactor)) return none;

    const price = size * s.bigPurchaseMonths * h.expectedIncome;
    const own = Math.min(price, Math.max(0, h.cash - 2 * h.expectedIncome));
    // Settles for something cheaper if the bank won't lend enough, but not less than half.
    if (own + this.banking.householdRoom(h) < price / 2) return none;
    const borrowed = this.banking.lendToHousehold(h, price - own);
    // People compare prices more carefully for something this big.
    const market = this.history[this.history.length - 1].producerPrice;
    const res = this.shop(h, own + borrowed, 2 * s.shopVisits, null, 1.1 * market);
    // Couldn't find enough at a fair price: hand back what wasn't needed.
    if (borrowed > 0) this.banking.repayHousehold(h, own + borrowed - res.spent);
    return res;
  }

  private potentialOutput(): number {
    const s = this.structural;
    let skill = 0;
    for (const h of this.households) if (!isRetired(h, s) && h.studying === null) skill += h.skill;
    return this.trendProductivity * skill * (1 - this.policy.naturalUnemployment) * (1 - usualSickShare(s));
  }

  private governmentPurchases(prev: MacroSnapshot): { units: number; spent: number } {
    const price = prev.producerPrice > 0 ? prev.producerPrice : this.structural.initialPrice;
    const inspectors = this.shadow.inspectorCost();
    const budget = (this.policy.govSpendingShare + inspectors) * this.potentialOutput() * price;
    // Split into many small orders so purchases spread across firms.
    const orders = 40;
    let units = 0;
    let spent = 0;
    for (let i = 0; i < orders; i++) {
      const res = this.shop(this.government, budget / orders, 8, null);
      units += res.units;
      spent += res.spent;
    }
    this.government.purchases = spent;
    this.services.book(spent, inspectors);
    return { units, spent };
  }

  /**
   * Firms buy investment goods from each other. Spending rises with how hard
   * the firm is running (sold out = wants capacity) and falls with the real
   * loan rate. It is the main channel through which interest rates move demand.
   */
  private firmInvestment(): number {
    const s = this.structural;
    const p = this.policy;
    const realLoanRate = this.banking.averageFirmRate() - this.expectedInflation * 12;
    const rateFactor = Math.max(0, 1 - s.investmentRateSensitivity * (realLoanRate - p.neutralRate - s.normalLoanSpread));
    let total = 0;
    for (const f of this.firms) {
      f.investment = 0;
      const utilisation = Math.min(1.5, f.sales / Math.max(1e-9, f.expectedSales));
      let budget = s.investmentShare * f.expectedSales * f.price * utilisation * rateFactor;
      const spare = f.cash - 1.2 * f.desiredLabour * f.wageOffer;
      if (budget > spare) {
        const own = Math.max(0, spare);
        budget = own + this.banking.lendToFirm(f, budget - own);
      }
      if (budget <= 0) continue;
      const abroad = this.foreign ? this.foreign.buy(f, budget) : NOTHING_BOUGHT;
      const res = this.shop(f, budget - abroad.spent, 3, null);
      f.investment = res.spent + abroad.spent;
      total += f.investment;
    }
    return total;
  }

  private closeFirmBooks(f: Firm, dividendPool: { cash: number }): void {
    const s = this.structural;
    const p = this.policy;
    const gov = this.government;
    const loanRate = this.banking.firmRate(this.banking.banks[f.bank]) / 12;

    f.profit = f.revenue - f.wageBill - f.investment - f.loan * loanRate;
    if (f.profit > 0) this.collect("corporate", this.pay(f, gov, this.shadow.profitTax(f)));

    // Repay a slice of the loan if cash allows.
    if (f.loan > 0) {
      this.banking.repayFirm(f, f.loan * s.loanRepayment + Math.max(0, f.cash - 4 * f.wageBill));
    }

    // Dividends out of profit, only once a cash buffer is in place.
    const bufferNeed = s.cashBufferMonths * Math.max(f.wageBill, f.desiredLabour * f.wageOffer);
    if (f.profit > 0 && f.cash > bufferNeed) {
      const div = Math.min(f.profit * (1 - p.corporateTax) * s.dividendPayout, f.cash - bufferNeed);
      this.pay(f, dividendPool, div);
    }
    // Idle cash well beyond needs is returned to owners too, so firms don't hoard money forever.
    if (f.cash > 2 * bufferNeed && f.loan === 0) this.pay(f, dividendPool, 0.1 * (f.cash - 2 * bufferNeed));

    // Pricing: markup over unit labour cost. Sold out → widen the markup;
    // unsold stock piling up → narrow it.
    // Competition: only firms priced at or below the market raise, only those
    // above it cut, and every markup drifts back toward the competitive norm.
    const r = this.rng.next() * s.priceStep;
    const stockRatio = f.inventory / Math.max(1e-9, f.sales);
    const marketPrice = this.history[this.history.length - 1].producerPrice;
    if (stockRatio < s.inventoryTarget * 0.5 && f.price <= marketPrice * 1.02) f.markup += r;
    else if (stockRatio > s.inventoryTarget * 3) f.markup -= 2 * r; // glut: cut regardless
    else if (stockRatio > s.inventoryTarget * 1.25 && f.price >= marketPrice * 0.98) f.markup -= r;
    f.markup -= s.competition * (f.markup - s.normalMarkup);
    f.markup = Math.min(1, Math.max(0, f.markup));
    if (f.pinnedMarkup !== null) f.markup = f.pinnedMarkup;
    const unitCost = f.wageOffer / Math.max(1e-9, f.productivity);
    f.price = unitCost * (1 + f.markup);
    if (f.inventory > 0 && f.sales === 0 && f.pinnedMarkup === null) f.price *= 0.97; // fire sale on unsold stock

    // Adaptive sales expectations. If stocked out, demand was at least what was sold.
    const observed = f.inventory < 1e-6 ? f.sales * 1.2 : f.sales;
    f.expectedSales = 0.6 * f.expectedSales + 0.4 * observed;

    f.idleMonths = f.workers.length === 0 ? f.idleMonths + 1 : 0;
  }

  /** Annual tax on savings above three months of average pay, collected monthly. */
  private collectWealthTax(avgWage: number): void {
    const threshold = 3 * avgWage;
    const rate = this.policy.wealthTax / 12;
    const gov = this.government;
    for (const h of this.households) {
      if (h.cash > threshold) this.collect("wealth", this.pay(h, gov, (h.cash - threshold) * rate));
    }
  }

  private distributeDividends(pool: { cash: number }): void {
    const total = pool.cash;
    if (total <= 0) return;
    const gov = this.government;
    const taxRate = this.policy.incomeTax;
    for (const h of this.households) {
      const d = this.pay(pool, h, total * h.ownership);
      const tax = this.pay(h, gov, d * taxRate);
      this.collect("income", tax);
      h.income += d - tax;
    }
    // Rounding dust goes to the government.
    if (pool.cash !== 0) this.pay(pool, gov, pool.cash, true);
  }

  private exitsAndEntries(): void {
    for (let i = 0; i < this.firms.length; i++) {
      const f = this.firms[i];
      const insolvent = f.cash - f.loan + f.inventory * f.price * 0.5 < 0 && f.cash < f.wageOffer;
      const zombie = f.idleMonths >= 6;
      if (!insolvent && !zombie) continue;

      // Liquidate: cash repays the bank, the rest of the loan is written off,
      // any residual cash goes to owners, workers are laid off.
      this.banking.repayFirm(f, f.loan);
      this.banking.writeOffFirm(f);
      const pool = { cash: 0 };
      this.pay(f, pool, f.cash);
      this.distributeDividends(pool);
      for (const id of [...f.workers]) this.fire(f, this.household(id));
      for (const h of this.households) if (h.lastSupplier === f.id) h.lastSupplier = null;
      this.bankruptciesThisMonth++;

      // Entry: investors (pro rata to wealth) fund a replacement firm.
      const avgPrice = mean(this.firms.map((x) => x.price));
      const seed = this.structural.initialFirmCash * (avgPrice / this.structural.initialPrice);
      const replacement = this.newFirm(f.id, 0);
      const wealth = this.households.reduce((a, h) => a + Math.max(0, h.cash), 0);
      if (wealth > 0) {
        const share = Math.min(1, seed / wealth);
        for (const h of this.households) if (h.cash > 0) this.pay(h, replacement, h.cash * share);
      }
      this.firms[i] = replacement;
    }
  }

  // ---------------------------------------------------------------- inspector: edit one agent

  /** The firm currently trading under this generation number, if it hasn't gone bankrupt. */
  firmByGeneration(generation: number): Firm | undefined {
    return this.firms.find((f) => f.generation === generation);
  }

  /**
   * Change one household's settings. Skill changes update the employer's
   * labour; switching off job search makes an employed household quit.
   */
  editHousehold(id: number, edit: HouseholdEdit): void {
    const h = this.householdById(id);
    if (!h) return;
    const changes: string[] = [];
    if (edit.skill !== undefined && edit.skill > 0 && edit.skill !== h.skill) {
      if (h.employer !== null) this.firms[h.employer].labour += edit.skill - h.skill;
      changes.push(`skill ${h.skill.toFixed(2)} → ${edit.skill.toFixed(2)}`);
      h.skill = edit.skill;
    }
    if (edit.spendingFactor !== undefined && edit.spendingFactor >= 0 && edit.spendingFactor !== h.spendingFactor) {
      changes.push(`spends ${Math.round(edit.spendingFactor * 100)}% of normal`);
      h.spendingFactor = edit.spendingFactor;
    }
    if (edit.seeksWork !== undefined && edit.seeksWork !== h.seeksWork) {
      h.seeksWork = edit.seeksWork;
      if (!h.seeksWork && h.employer !== null) this.fire(this.firms[h.employer], h);
      changes.push(h.seeksWork ? "looks for work again" : "stops working");
    }
    if (edit.age !== undefined && edit.age >= CHILD_LEAVES && edit.age !== Math.floor(h.age / 12)) {
      h.age = Math.round(edit.age * 12);
      if (isRetired(h, this.structural)) {
        h.sick = false;
        if (h.employer !== null) this.fire(this.firms[h.employer], h);
      }
      changes.push(`is now ${Math.floor(h.age / 12)} years old`);
    }
    if (edit.children !== undefined && edit.children !== h.children.length) {
      const n = Math.min(MAX_CHILDREN, Math.max(0, Math.round(edit.children)));
      // New arrivals are babies; the oldest leave first.
      h.children = [...h.children.sort((a, b) => a - b).slice(0, n), ...new Array<number>(Math.max(0, n - h.children.length)).fill(0)];
      changes.push(n === 0 ? "has no children at home" : `has ${n} ${n === 1 ? "child" : "children"} at home`);
    }
    if (edit.renter !== undefined && edit.renter !== h.renter) {
      h.renter = edit.renter;
      changes.push(h.renter ? "rents their home" : "owns their home");
    }
    if (changes.length > 0) this.log(`Household #${h.id}: ${changes.join(", ")}.`);
  }

  /** Send someone of working age to college or university, whatever their talent or savings. They leave their job for it. */
  sendToStudy(id: number, place: StudyPlace): void {
    const h = this.householdById(id);
    if (!h || !this.schooling.on || isRetired(h, this.structural) || h.studying !== null) return;
    if (h.employer !== null) this.fire(this.firms[h.employer], h);
    this.schooling.enrol(h, place, this.history[this.history.length - 1].avgWage);
    this.log(`Household #${h.id} goes to ${studies[place].name} for ${studies[place].months / 12} years.`);
  }

  /** The household leaves its job (it keeps looking for a new one unless job search is off). */
  quitJob(id: number): void {
    const h = this.householdById(id);
    if (!h || h.employer === null) return;
    const f = this.firms[h.employer];
    this.fire(f, h);
    this.log(`Household #${h.id} quits firm #${f.generation}.`);
  }

  /**
   * Change one firm's settings. `pinnedMarkup` / `pinnedWage` of null hand
   * the decision back to the firm's own rules.
   */
  editFirm(generation: number, edit: FirmEdit): void {
    const f = this.firmByGeneration(generation);
    if (!f) return;
    const changes: string[] = [];
    if (edit.productivity !== undefined && edit.productivity > 0 && edit.productivity !== f.productivity) {
      changes.push(`productivity ${f.productivity.toFixed(0)} → ${edit.productivity.toFixed(0)}`);
      f.productivity = edit.productivity;
    }
    if (edit.pinnedMarkup !== undefined && edit.pinnedMarkup !== f.pinnedMarkup) {
      f.pinnedMarkup = edit.pinnedMarkup === null ? null : Math.max(0, edit.pinnedMarkup);
      if (f.pinnedMarkup !== null) {
        f.markup = f.pinnedMarkup;
        f.price = (f.wageOffer / Math.max(1e-9, f.productivity)) * (1 + f.markup);
        changes.push(`markup fixed at ${Math.round(f.pinnedMarkup * 100)}%`);
      } else changes.push("sets its own markup again");
    }
    if (edit.pinnedWage !== undefined && edit.pinnedWage !== f.pinnedWage) {
      f.pinnedWage = edit.pinnedWage === null ? null : Math.max(0, edit.pinnedWage);
      if (f.pinnedWage !== null) {
        f.wageOffer = Math.max(f.pinnedWage, this.policy.minimumWage);
        changes.push(`wage offer fixed at ${f.pinnedWage.toFixed(0)}`);
      } else changes.push("sets its own wages again");
    }
    if (changes.length > 0) this.log(`Firm #${f.generation}: ${changes.join(", ")}.`);
  }

  /**
   * Move money between the government and one agent: a positive amount is a
   * grant, a negative one a levy (capped at the agent's cash). Goes through
   * `pay`, so the books stay balanced. Returns the amount actually moved.
   */
  grant(target: { kind: "household"; id: number } | { kind: "firm"; generation: number }, amount: number): number {
    const agent = target.kind === "household" ? this.householdById(target.id) : this.firmByGeneration(target.generation);
    if (!agent || amount === 0) return 0;
    const name = target.kind === "household" ? `Household #${target.id}` : `Firm #${target.generation}`;
    if (amount > 0) {
      const paid = this.pay(this.government, agent, amount, true);
      this.government.gifts += paid;
      this.log(`${name} receives a grant of ${paid.toFixed(0)}.`);
      return paid;
    }
    const taken = this.pay(agent, this.government, -amount);
    this.government.levies += taken;
    this.log(`${name} pays a one-off levy of ${taken.toFixed(0)}.`);
    return -taken;
  }

  /** The bank writes off a firm's whole loan. */
  forgiveLoan(generation: number): void {
    const f = this.firmByGeneration(generation);
    if (!f || f.loan <= 0) return;
    const bank = this.banking.banks[f.bank].name;
    const amount = this.banking.writeOffFirm(f);
    this.log(`${bank} forgives firm #${f.generation}'s debt of ${amount.toFixed(0)}.`);
  }

  /** The bank writes off a household's whole loan. Unlike a default, it can borrow again straight away. */
  forgiveHouseholdLoan(id: number): void {
    const h = this.householdById(id);
    if (!h || h.loan <= 0) return;
    const bank = this.banking.banks[h.bank].name;
    const amount = this.banking.writeOffHousehold(h);
    this.log(`${bank} forgives household #${id}'s debt of ${amount.toFixed(0)}.`);
  }

  // ---------------------------------------------------------------- shocks & policy

  applyShock(kind: ShockKind): void {
    const p = this.policy;
    const k = this.structural.shockScale;
    switch (kind) {
      case "productivityBoom":
      {
        const m = 1 + 0.1 * k;
        for (const f of this.firms) f.productivity *= m;
        this.trendProductivity *= m;
        this.log(`Technology boom: productivity +${Math.round(10 * k)}% at every firm.`);
      }
        break;
      case "supplyShock":
      {
        const m = 1 - 0.12 * k;
        for (const f of this.firms) f.productivity *= m;
        this.trendProductivity *= m;
        this.log(`Supply shock: productivity −${Math.round(12 * k)}% (think energy crisis).`);
      }
        break;
      case "helicopterMoney": {
        const amount = 0.5 * (this.history[this.history.length - 1].avgWage || this.structural.initialWage);
        for (const h of this.households) this.government.gifts += this.pay(this.government, h, amount, true);
        this.log(`Helicopter money: every household receives ${amount.toFixed(0)}.`);
        break;
      }
      case "creditCrunch":
      {
        // Make the requirement bind: banks can't lend more until their loans shrink.
        const { equity, loanBook } = this.banking;
        const binding = loanBook > 0 ? (equity / loanBook) * (1 + 0.1 * k) : 0;
        p.capitalRequirement = Math.min(0.5, Math.max(p.capitalRequirement * (1 + 1.5 * k), binding));
        p.loanSpread += 0.03 * k;
        this.log(
          `Credit crunch: capital requirement raised to ${(p.capitalRequirement * 100).toFixed(0)}% and loan spreads up ${(3 * k).toFixed(1).replace(/\.0$/, "")} points.`,
        );
      }
        break;
      case "confidenceCrash":
        p.confidence = 1 - 0.15 * k;
        this.log(`Confidence crash: households cut spending by ${Math.round(15 * k)}%.`);
        break;
      case "confidenceRestore":
        p.confidence = 1;
        this.log("Confidence restored.");
        break;
    }
  }

  setPolicy(update: Partial<PolicyConfig>): void {
    for (const [key, value] of Object.entries(updatePolicy(this.policy, update)) as Array<[keyof PolicyConfig, never]>) {
      if (this.policy[key] !== value) {
        (this.policy as unknown as Record<string, unknown>)[key] = value;
      }
    }
  }

  /** Switch whole parts of the model on or off, from this month on. */
  setSystems(update: Partial<Systems>): void {
    const studied = this.schooling.on;
    const saved = incomeTaxSaved(this.systems);
    for (const { id, name, off } of systemDefs) {
      const on = update[id];
      if (on === undefined || on === this.systems[id]) continue;
      this.systems[id] = on;
      if (id === "banks") this.banking.setCompeting(on);
      if (id === "shadow" && !on) this.shadow.stop();
      if (id === "lifeStages") this.setLifeStages(on);
      if (id === "services" && on) this.services.start();
      this.log(on ? `${name} switched on.` : `${name} switched off. ${off}`);
    }
    const change = saved - incomeTaxSaved(this.systems);
    if (change !== 0) this.policy.incomeTax = Math.min(0.6, Math.max(0, this.policy.incomeTax + change));
    if (this.schooling.on !== studied) {
      if (studied) this.schooling.stop(this.history[this.history.length - 1].avgWage || this.structural.initialWage);
      this.services.schoolingChanged();
    }
  }

  /** Everyone keeps their age, children and home while life stages are off, and picks up where they were. */
  private setLifeStages(on: boolean): void {
    const { pensionAge, illnessRate, childSpending, rentLevel } = this.configured;
    Object.assign(this.structural, on ? { pensionAge, illnessRate, childSpending, rentLevel } : WITHOUT_LIFE_STAGES);
    for (const h of this.households) {
      h.sick = false;
      h.rent = 0;
      if (h.employer !== null && isRetired(h, this.structural)) this.fire(this.firms[h.employer], h);
    }
  }

  /** Whether a party, rather than the dashboard user, sets policy right now. */
  get partyGoverns(): boolean {
    return this.systems.politics && this.policy.government === "parties";
  }

  /** Change who runs the government (the dashboard's Politics switch). `party` forces which party takes office. */
  setGovernment(mode: GovernmentMode, party?: PartyId): void {
    this.setPolicy({ government: mode });
    this.politics.setMode(this, mode, party);
  }

  averageWageOffer(): number {
    return mean(this.firms.map((f) => f.wageOffer));
  }

  log(text: string): void {
    this.events.push({ month: this.month, text });
  }

  // ---------------------------------------------------------------- measurement

  private snapshot(
    month: number,
    wagesPaid: number,
    hhSpent: number,
    govSpent: number,
    invSpent: number,
    prevPrice: number,
  ): MacroSnapshot {
    const firms = this.firms;
    const hh = this.households;
    let output = 0;
    let soldUnits = 0;
    let revenue = 0;
    let vacancies = 0;
    let inventories = 0;
    let markupSum = 0;
    for (const f of firms) {
      output += month === 0 ? f.labour * f.productivity : f.output;
      soldUnits += f.sales;
      revenue += f.revenue;
      vacancies += Math.max(0, f.desiredLabour - f.labour);
      inventories += f.inventory;
      markupSum += f.price / Math.max(1e-9, f.wageOffer / f.productivity);
    }
    let priceLevel = soldUnits > 0 ? revenue / soldUnits : mean(firms.map((f) => f.price));
    if (month === 0) priceLevel = mean(firms.map((f) => f.price));
    if (!(priceLevel > 0)) priceLevel = prevPrice;
    const producerPrice = priceLevel;
    const t = this.trade;
    const hidden = this.shadow.month;
    // What people here pay: home goods sold at home plus imports, tariffs included.
    const boughtUnits = soldUnits - t.exportUnits + t.importUnits;
    if (t.importUnits > 0 && boughtUnits > 0) priceLevel = (revenue - t.exports + t.imports + t.tariffs + hidden.smugglerFees) / boughtUnits;

    const s = this.structural;
    const workingAge = hh.filter((x) => !isRetired(x, s));
    const employed = workingAge.filter((x) => x.employer !== null);
    const atWork = employed.filter((x) => !x.sick);
    const workforce = workingAge.filter((x) => x.studying === null);
    const unemployment = 1 - employed.length / Math.max(1, workforce.length);
    const avgWage = month === 0 ? s.initialWage * mean(hh.map((x) => x.skill)) : atWork.length > 0 ? wagesPaid / atWork.length : 0;

    const h = this.history;
    const yearAgo = h.length >= 12 ? h[h.length - 12].priceLevel : h.length > 0 ? h[0].priceLevel : priceLevel;
    const inflation = month === 0 ? this.policy.inflationTarget : priceLevel / yearAgo - 1;

    const nominalGdp = hhSpent + govSpent + invSpent + t.exports - t.imports;
    const gov = this.government;
    const deficit = gov.benefits + gov.purchases + gov.interest + gov.bailouts + Math.max(0, -t.transfers) + gov.gifts - gov.taxes - gov.levies;
    const potential = this.potentialOutput();

    return {
      month,
      realGdp: output,
      nominalGdp: month === 0 ? output * priceLevel : nominalGdp,
      priceLevel,
      inflation,
      unemployment,
      policyRate: this.centralBank.rate,
      avgWage,
      realWage: avgWage / priceLevel,
      consumption: hhSpent,
      govPurchases: govSpent,
      generalSpending: this.services.general,
      inspectorSpending: this.services.inspectors,
      ...this.serviceNumbers(),
      investment: invSpent,
      debtToGdp: Math.max(0, -gov.cash) / Math.max(1e-9, 12 * (month === 0 ? output * priceLevel : nominalGdp)),
      deficitToGdp: month === 0 ? 0 : deficit / Math.max(1e-9, nominalGdp),
      wealthGini: gini(hh.map((x) => x.cash)),
      incomeGini: month === 0 ? 0 : gini(hh.map((x) => x.income)),
      top10WealthShare: topShare(hh.map((x) => x.cash), 0.1),
      bankruptcies: this.bankruptciesThisMonth,
      firmLoans: this.banking.firmLoans,
      householdLoans: this.banking.householdLoans,
      householdDefaults: this.banking.householdDefaults,
      bankFailures: this.banking.failures,
      loanRate: this.banking.averageFirmRate(),
      bankEquity: this.banking.equity,
      laborShare: month === 0 ? 0 : wagesPaid / Math.max(1e-9, nominalGdp),
      vacancies,
      inventories,
      outputGap: potential > 0 ? output / potential - 1 : 0,
      avgMarkup: markupSum / firms.length,
      approval: this.politics?.approval ?? 0.5,
      fairnessShare: this.politics?.fairnessShare ?? 0.5,
      producerPrice,
      exports: t.exports,
      imports: t.imports,
      exportUnits: t.exportUnits,
      importUnits: t.importUnits,
      tradeBalance: nominalGdp > 0 ? (t.exports - t.imports) / nominalGdp : 0,
      tariffs: t.tariffs,
      unionTransfers: nominalGdp > 0 ? t.transfers / nominalGdp : 0,
      foreignDebtToGdp: month === 0 ? 0 : this.external.cash / Math.max(1e-9, 12 * nominalGdp),
      currency: this.currency,
      unemploymentBenefits: gov.benefitsByKind.unemployment,
      basicIncomes: gov.benefitsByKind.basicIncome,
      pensions: gov.benefitsByKind.pension,
      childBenefits: gov.benefitsByKind.child,
      housingBenefits: gov.benefitsByKind.housing,
      sicknessBenefits: gov.benefitsByKind.sickness,
      studentGrants: gov.benefitsByKind.student,
      studyFees: gov.taxesByKind.studyFee,
      students: workingAge.length - workforce.length,
      ...educationNumbers(workingAge, atWork, workforce),
      ...this.povertyRates(month === 0),
      adults: hh.length,
      children: hh.reduce((a, x) => a + x.children.length, 0),
      births: this.vitals.births,
      deaths: this.vitals.deaths,
      retiredShare: 1 - workingAge.length / hh.length,
      sickShare: employed.length > 0 ? 1 - atWork.length / employed.length : 0,
      shadowShare: output > 0 ? hidden.output / output : 0,
      undeclaredShare: atWork.length > 0 ? hidden.workers / atWork.length : 0,
      smuggledUnits: hidden.smuggledUnits,
      taxGap: nominalGdp > 0 ? (hidden.taxLost + hidden.tariffsLost) / nominalGdp : 0,
      fines: hidden.fines,
      governmentBalance: gov.cash,
      incomeTaxes: gov.taxesByKind.income,
      corporateTaxes: gov.taxesByKind.corporate,
      wealthTaxes: gov.taxesByKind.wealth,
      levies: gov.levies,
      debtInterest: gov.interest,
      bankRescues: gov.bailouts,
      unionPayments: Math.max(0, -t.transfers),
      gifts: gov.gifts,
    };
  }

  private serviceNumbers(): ServiceSnapshot {
    const { spent, level } = this.services;
    return Object.fromEntries(serviceDefs.flatMap(({ id }) => [[`${id}Spending`, spent[id]], [`${id}Level`, level[id]]])) as ServiceSnapshot;
  }

  /** Income after tax, rent and any care the state doesn't provide, adjusted for the number of mouths to feed. */
  livingStandard(h: Household): number {
    return (h.income - this.careCost(h)) / needs(h);
  }

  /** What this household pays for care this month (negative = saves, because the state does more than usual). */
  careCost(h: Household): number {
    return this.services.careCost(h, this.flows.avgWagePrev);
  }

  /** Below this living standard a household counts as poor: 60% of the typical one. */
  povertyLine(): number {
    return 0.6 * median(this.households.map((h) => this.livingStandard(h)));
  }

  private povertyRates(noIncomesYet: boolean): { poverty: number; childPoverty: number; pensionerPoverty: number } {
    if (noIncomesYet) return { poverty: 0, childPoverty: 0, pensionerPoverty: 0 };
    const line = this.povertyLine();
    const all = { adults: 0, children: 0, pensioners: 0 };
    const poor = { adults: 0, children: 0, pensioners: 0 };
    for (const h of this.households) {
      const groups = this.livingStandard(h) < line ? [all, poor] : [all];
      for (const g of groups) {
        g.adults++;
        g.children += h.children.length;
        if (isRetired(h, this.structural)) g.pensioners++;
      }
    }
    return {
      poverty: (poor.adults + poor.children) / (all.adults + all.children),
      childPoverty: poor.children / Math.max(1, all.children),
      pensionerPoverty: poor.pensioners / Math.max(1, all.pensioners),
    };
  }
}

/** How educated people of working age are, and what it does for the pay of those at work. */
function educationNumbers(workingAge: Household[], atWork: Household[], workforce: Household[]) {
  const share = (level: EducationLevel) => workingAge.filter((h) => h.education === level).length / Math.max(1, workingAge.length);
  const pay = (level: EducationLevel) => mean(atWork.filter((h) => h.education === level).map((h) => h.wage));
  const base = pay("school");
  const compared = (level: EducationLevel) => (base > 0 ? pay(level) / base : 1);
  return {
    collegeShare: share("college"),
    universityShare: share("university"),
    collegePay: compared("college"),
    universityPay: compared("university"),
    averageSkill: mean(workforce.map((h) => h.skill)),
  };
}
