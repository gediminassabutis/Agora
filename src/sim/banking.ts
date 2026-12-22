import { isRetired } from "./people.ts";
import type { Bank, Borrower, Firm, Government, Household } from "./agents.ts";
import { bankEquity } from "./agents.ts";
import type { PolicyConfig, StructuralConfig } from "./config.ts";
import { Rng } from "./rng.ts";
import type { Systems } from "./systems.ts";

type Account = { cash: number };
type Pay = (from: Account, to: Account, amount: number, allowOverdraft?: boolean) => number;

/** What the banking system needs from the economy it belongs to. */
export interface BankingHost {
  readonly structural: StructuralConfig;
  readonly policy: PolicyConfig;
  readonly systems: Systems;
  readonly households: Household[];
  readonly firms: Firm[];
  readonly government: Government;
  readonly centralBank: { rate: number };
  /** Moves money; the only way balances change. */
  pay: Pay;
  log(text: string): void;
}

const NAMES = ["Northgate", "Harbour", "Meridian", "Crown", "Oakfield", "Lantern", "Kestrel", "Union", "Bridgewater", "Summit", "Beacon", "Foundry"];

/** Months of missed payments before a household loan is written off. */
const MISSED_BEFORE_DEFAULT = 3;
/** A rival has to be this much better (annual rate) before a customer bothers to move. */
const WORTH_MOVING = 0.001;

/**
 * Several banks competing for the same households and firms.
 *
 * Every customer has one bank, which holds their savings and any loan. Banks
 * set their own loan and savings rates around the central bank's; customers
 * shop around and leave for better ones. Each bank must back its loans with
 * its own capital, so losses make it charge more, then lend less, then fail.
 *
 * A customer's deposit is simply their `cash`. A bank's `cash` is its reserves
 * minus those deposits, so `cash + loans` is its equity.
 */
export class Banking {
  banks: Bank[] = [];
  /** Household loans written off this month. */
  householdDefaults = 0;
  /** Banks that failed this month. */
  failures = 0;

  private readonly rng: Rng;
  private readonly host: BankingHost;
  private opened = 0;

  constructor(host: BankingHost, startingCapital: number) {
    this.host = host;
    // Own random stream, so banking decisions don't disturb the rest of the model's luck.
    this.rng = new Rng((host.structural.seed ^ 0x5bd1e995) >>> 0);
    const n = this.count(host.systems.banks);
    for (let i = 0; i < n; i++) this.banks.push(this.newBank(i, startingCapital / n));
  }

  private count(competing: boolean): number {
    return competing ? Math.max(1, Math.floor(this.host.structural.banks)) : 1;
  }

  private newBank(id: number, cash: number): Bank {
    const k = this.opened++;
    const round = Math.floor(k / NAMES.length);
    return {
      id,
      name: `${NAMES[k % NAMES.length]} Bank${round > 0 ? ` ${round + 1}` : ""}`,
      cash,
      firmLoans: 0,
      householdLoans: 0,
      spread: 0,
      depositMargin: this.host.structural.depositMargin,
      lossRate: 0,
      writeOffs: 0,
      profit: 0,
      age: 0,
    };
  }

  // ---------------------------------------------------------------- totals and rates

  get firmLoans(): number {
    return this.banks.reduce((a, b) => a + b.firmLoans, 0);
  }

  get householdLoans(): number {
    return this.banks.reduce((a, b) => a + b.householdLoans, 0);
  }

  get loanBook(): number {
    return this.firmLoans + this.householdLoans;
  }

  get equity(): number {
    return this.banks.reduce((a, b) => a + bankEquity(b), 0);
  }

  get cash(): number {
    return this.banks.reduce((a, b) => a + b.cash, 0);
  }

  get writeOffs(): number {
    return this.banks.reduce((a, b) => a + b.writeOffs, 0);
  }

  /** Annual rate this bank charges firms. Households pay a premium on top. */
  firmRate(b: Bank): number {
    return this.host.centralBank.rate + Math.max(0, this.host.policy.loanSpread + b.spread);
  }

  householdRate(b: Bank): number {
    return this.firmRate(b) + this.host.structural.householdLoanPremium;
  }

  /** Annual rate this bank pays on savings. */
  depositRate(b: Bank): number {
    return Math.max(0, this.host.centralBank.rate - b.depositMargin);
  }

  /** Average rate charged to firms, weighted by what each bank has lent (plain average if nobody has). */
  averageFirmRate(): number {
    const total = this.loanBook;
    if (total <= 0) return this.banks.reduce((a, b) => a + this.firmRate(b), 0) / this.banks.length;
    return this.banks.reduce((a, b) => a + this.firmRate(b) * (b.firmLoans + b.householdLoans), 0) / total;
  }

  /** How much more this bank may lend before hitting the capital requirement. */
  room(b: Bank): number {
    return Math.max(0, bankEquity(b) / this.host.policy.capitalRequirement - b.firmLoans - b.householdLoans);
  }

  /** Room for one borrower: no single customer may owe a bank more than a set share of its capital. */
  private roomFor(b: Bank, owedHere: number): number {
    return Math.min(this.room(b), Math.max(0, this.host.structural.largeExposureLimit * bankEquity(b) - owedHere));
  }

  randomBank(): number {
    return this.rng.int(this.banks.length);
  }

  // ---------------------------------------------------------------- one bank or several

  /** Merge every bank into one, or break the one bank up into rivals. Customers keep their savings and loans. */
  setCompeting(on: boolean): void {
    const n = this.count(on);
    if (n < this.banks.length) this.merge();
    else if (n > this.banks.length) this.breakUp(n);
  }

  private merge(): void {
    const { households, firms, pay } = this.host;
    const [keep, ...others] = this.banks;
    const average = (key: "spread" | "depositMargin" | "lossRate") => this.banks.reduce((a, b) => a + b[key], 0) / this.banks.length;
    const [spread, depositMargin, lossRate] = [average("spread"), average("depositMargin"), average("lossRate")];
    for (const h of households) this.transferLoan(h, "householdLoans", keep);
    for (const f of firms) this.transferLoan(f, "firmLoans", keep);
    for (const b of others) {
      if (b.cash >= 0) pay(b, keep, b.cash, true);
      else pay(keep, b, -b.cash, true);
    }
    Object.assign(keep, { spread, depositMargin, lossRate });
    this.banks = [keep];
  }

  /** Each new bank gets an equal share of the customers and of the old bank's capital, and starts from its rates. */
  private breakUp(n: number): void {
    const { households, firms, pay } = this.host;
    const [old] = this.banks;
    const share = bankEquity(old) / n;
    const { spread, depositMargin, lossRate } = old;
    while (this.banks.length < n) this.banks.push({ ...this.newBank(this.banks.length, 0), spread, depositMargin, lossRate });
    households.forEach((h, i) => this.transferLoan(h, "householdLoans", this.banks[i % n]));
    firms.forEach((f, i) => this.transferLoan(f, "firmLoans", this.banks[i % n]));
    for (const b of this.banks.slice(1)) pay(old, b, share, true);
  }

  // ---------------------------------------------------------------- lending

  beginMonth(): void {
    this.householdDefaults = 0;
    this.failures = 0;
    for (const b of this.banks) {
      b.writeOffs = 0;
      b.profit = 0;
      b.age++;
    }
  }

  /** Lend to a firm, up to its leverage limit and what the banks it asks can fund. Returns the amount granted. */
  lendToFirm(f: Firm, amount: number): number {
    // Banks don't throw good money after bad: no new loans to a firm that owes more than it has.
    if (f.loan > 0 && f.cash + 0.5 * f.inventory * f.price < f.loan * this.host.structural.minFirmCover) return 0;
    const monthlyRevenue = Math.max(f.revenue, f.expectedSales * f.price * 0.5);
    const room = this.host.policy.maxLeverage * monthlyRevenue - f.loan;
    return this.lend(f, "firmLoans", Math.min(amount, room));
  }

  /** The most this household could still borrow under the lending limit. */
  householdRoom(h: Household): number {
    if (h.creditBan > 0 || !this.host.systems.householdLoans) return 0;
    return Math.max(0, this.host.policy.householdLoanLimit * 12 * h.expectedIncome - h.loan);
  }

  lendToHousehold(h: Household, amount: number): number {
    return this.lend(h, "householdLoans", Math.min(amount, this.householdRoom(h)));
  }

  private lend(who: Borrower & Account, book: "firmLoans" | "householdLoans", amount: number): number {
    if (!(amount > 0)) return 0;
    // Ask their own bank and two others, cheapest first, for the full amount.
    const asked = new Set([who.bank, this.randomBank(), this.randomBank()]);
    const own = who.bank;
    const cost = (id: number) => this.banks[id].spread - (id === own ? WORTH_MOVING : 0);
    const quotes = [...asked].sort((a, b) => cost(a) - cost(b));
    for (const id of quotes) {
      if (id === own ? this.roomFor(this.banks[id], who.loan) >= amount : this.moveTo(who, book, id, amount)) break;
    }
    const b = this.banks[who.bank];
    const granted = Math.min(amount, this.roomFor(b, who.loan));
    if (granted <= 0) return 0;
    this.host.pay(b, who, granted, true);
    who.loan += granted;
    b[book] += granted;
    return granted;
  }

  /** Move a customer, refinancing any loan, if the new bank can carry the loan plus `extra`. */
  private moveTo(who: Borrower, book: "firmLoans" | "householdLoans", id: number, extra = 0): boolean {
    if (id === who.bank) return true;
    const to = this.banks[id];
    if (this.roomFor(to, 0) < who.loan + extra) return false;
    this.transferLoan(who, book, to);
    return true;
  }

  private transferLoan(who: Borrower, book: "firmLoans" | "householdLoans", to: Bank): void {
    const from = this.banks[who.bank];
    this.host.pay(to, from, who.loan, true);
    from[book] -= who.loan;
    to[book] += who.loan;
    who.bank = to.id;
  }

  repayFirm(f: Firm, amount: number): number {
    return this.repay(f, "firmLoans", amount);
  }

  repayHousehold(h: Household, amount: number): number {
    return this.repay(h, "householdLoans", amount);
  }

  private repay(who: Borrower & Account, book: "firmLoans" | "householdLoans", amount: number): number {
    const b = this.banks[who.bank];
    const paid = this.host.pay(who, b, Math.min(amount, who.loan));
    who.loan -= paid;
    b[book] -= paid;
    return paid;
  }

  /** The bank gives up on whatever is still owed and takes the loss. */
  writeOffFirm(f: Firm): number {
    return this.writeOff(f, "firmLoans");
  }

  writeOffHousehold(h: Household): number {
    h.missedPayments = 0;
    return this.writeOff(h, "householdLoans");
  }

  private writeOff(who: Borrower, book: "firmLoans" | "householdLoans"): number {
    const b = this.banks[who.bank];
    const loss = who.loan;
    b[book] -= loss;
    b.writeOffs += loss;
    who.loan = 0;
    return loss;
  }

  // ---------------------------------------------------------------- monthly flows

  /**
   * A month of interest and household loan payments. `others` are extra
   * account holders (money held by anyone who is neither a household nor a
   * firm here); their deposits are spread evenly across the banks.
   * A negative balance is money they owe, and pays the savings rate instead.
   */
  settle(avgWage: number, others: Account[] = []): void {
    const { households, firms, government: gov, pay } = this.host;
    const policyRate = this.host.centralBank.rate / 12;
    const n = this.banks.length;

    // Reserves behind each bank's deposits, before any interest is paid.
    const reserves = this.banks.map((b) => b.cash);
    for (const h of households) reserves[h.bank] += h.cash;
    for (const f of firms) reserves[f.bank] += f.cash;
    for (const o of others) for (let i = 0; i < n; i++) reserves[i] += o.cash / n;

    for (const f of firms) {
      if (f.loan <= 0) continue;
      const b = this.banks[f.bank];
      const due = (f.loan * this.firmRate(b)) / 12;
      const paid = pay(f, b, due);
      // Unpaid interest is added to the loan, so the bank still earns it unless the loan goes bad.
      f.loan += due - paid;
      b.firmLoans += due - paid;
      b.profit += due;
    }
    for (const h of households) this.serviceHouseholdLoan(h, avgWage);

    const payDeposit = (b: Bank, who: Account, balance: number): number => {
      const i = (Math.max(0, balance) * this.depositRate(b)) / 12;
      pay(b, who, i, true);
      b.profit -= i;
      return i;
    };
    for (const h of households) h.income += payDeposit(this.banks[h.bank], h, h.cash);
    for (const f of firms) payDeposit(this.banks[f.bank], f, f.cash);
    for (const o of others) {
      const share = o.cash / n;
      for (const b of this.banks) {
        if (share >= 0) payDeposit(b, o, share);
        else b.profit += pay(o, b, (-share * this.depositRate(b)) / 12, true);
      }
    }

    // Reserves are the banks' claim on the government and earn the policy rate;
    // a bank short of reserves borrows them at the same rate.
    this.banks.forEach((b, i) => {
      const interest = reserves[i] * policyRate;
      if (interest >= 0) pay(gov, b, interest, true);
      else pay(b, gov, -interest, true);
      gov.interest += interest;
      b.profit += interest;
    });
  }

  private serviceHouseholdLoan(h: Household, avgWage: number): void {
    h.debtPayment = 0;
    if (h.creditBan > 0) h.creditBan--;
    if (h.loan <= 0) return;
    const s = this.host.structural;
    const b = this.banks[h.bank];
    const interest = (h.loan * this.householdRate(b)) / 12;
    const principal = Math.min(h.loan, Math.max(h.loan * s.householdLoanRepayment, 0.01 * avgWage));
    // Food and rent come first. In work that takes little; out of work people hang on to their savings.
    const cushion = h.employer === null && !isRetired(h, s) ? s.repaymentCushion : 0.3;
    const affordable = Math.max(0, h.cash - cushion * h.wage);
    const interestPaid = this.host.pay(h, b, Math.min(interest, affordable));
    b.profit += interest;
    h.income -= interestPaid;
    h.loan += interest - interestPaid;
    b.householdLoans += interest - interestPaid;
    h.debtPayment = this.repayHousehold(h, Math.min(principal, affordable - interestPaid));

    if (interestPaid + h.debtPayment >= 0.5 * (interest + principal)) {
      h.missedPayments = 0;
      return;
    }
    h.missedPayments++;
    if (h.missedPayments >= MISSED_BEFORE_DEFAULT) {
      this.writeOffHousehold(h);
      h.creditBan = s.creditBanMonths;
      this.householdDefaults++;
    }
  }

  /** End of month: dividends to owners, failures, new rates, and customers who move. */
  endMonth(dividendPool: Account, monthlyGdp: number): void {
    this.payDividends(dividendPool, monthlyGdp);
    this.resolveFailures(monthlyGdp);
    this.setRates();
    this.customersMove();
  }

  /** Capital a bank likes to hold: a margin above the requirement, and never less than a slice of GDP. */
  private comfortable(b: Bank, monthlyGdp: number): number {
    const required = this.host.policy.capitalRequirement * (b.firmLoans + b.householdLoans);
    return Math.max(1.5 * required, (this.host.structural.bankCapitalShare * monthlyGdp) / this.banks.length);
  }

  private payDividends(pool: Account, monthlyGdp: number): void {
    for (const b of this.banks) {
      const earned = b.profit - b.writeOffs;
      const spare = bankEquity(b) - this.comfortable(b, monthlyGdp);
      if (earned > 0 && spare > 0) this.host.pay(b, pool, Math.min(0.8 * earned, spare), true);
      // Capital far beyond what it can use goes back to the owners too.
      const excess = bankEquity(b) - 2 * this.comfortable(b, monthlyGdp);
      if (excess > 0) this.host.pay(b, pool, 0.1 * excess, true);
    }
  }

  /**
   * A bank whose losses have eaten all its capital closes. Savers lose
   * nothing: the government covers the hole, rivals take over the customers
   * and their loans, and investors open a new bank in its place.
   */
  private resolveFailures(monthlyGdp: number): void {
    const { households, firms, government: gov, pay } = this.host;
    if (this.banks.length === 1) return this.rescueOnlyBank(monthlyGdp);
    for (let i = 0; i < this.banks.length; i++) {
      const failed = this.banks[i];
      if (bankEquity(failed) >= 0) continue;
      const rivals = this.banks.filter((b) => b !== failed && bankEquity(b) >= 0);
      if (rivals.length === 0) continue;
      const healthiest = () => (this.rng.chance(0.5) ? this.rng.pick(rivals) : rivals.reduce((a, b) => (this.room(b) > this.room(a) ? b : a)));
      for (const h of households) if (h.bank === i) this.transferLoan(h, "householdLoans", healthiest());
      for (const f of firms) if (f.bank === i) this.transferLoan(f, "firmLoans", healthiest());
      const hole = pay(gov, failed, -failed.cash, true);
      gov.bailouts += hole;
      this.failures++;
      const fresh = this.newBank(i, 0);
      this.raiseCapital(fresh, (this.host.structural.bankCapitalShare * monthlyGdp) / this.banks.length);
      // Whatever rounding dust is left moves with the slot, so no money disappears.
      fresh.cash += failed.cash;
      failed.cash = 0;
      this.banks[i] = fresh;
      this.host.log(`Bank failure: ${failed.name} runs out of capital and closes. The government pays ${hole.toFixed(0)} to protect savers, rivals take over its customers, and ${fresh.name} opens.`);
    }
  }

  /** With a single bank there is nobody to take over, so the government tops it up instead. */
  private rescueOnlyBank(monthlyGdp: number): void {
    const b = this.banks[0];
    if (bankEquity(b) >= 0) return;
    const { government: gov, pay } = this.host;
    const paid = pay(gov, b, this.comfortable(b, monthlyGdp) - bankEquity(b), true);
    gov.bailouts += paid;
    this.failures++;
    this.host.log(`Bank failure: ${b.name} runs out of capital. As the only bank it is rescued by the government for ${paid.toFixed(0)}.`);
  }

  /** Investors put in money in proportion to their savings. */
  private raiseCapital(b: Bank, amount: number): void {
    const { households, pay } = this.host;
    const savings = households.reduce((a, h) => a + Math.max(0, h.cash), 0);
    if (savings <= 0) return;
    const share = Math.min(1, amount / savings);
    for (const h of households) pay(h, b, h.cash * share);
  }

  /** Each bank nudges its own rates: undercut to win customers, charge more after losses or when capital is short. */
  private setRates(): void {
    const { households, firms, policy, structural } = this.host;
    const n = this.banks.length;
    const deposits = this.banks.map(() => 0);
    for (const h of households) deposits[h.bank] += h.cash;
    for (const f of firms) deposits[f.bank] += f.cash;
    const totalDeposits = deposits.reduce((a, d) => a + d, 0);
    const totalLoans = this.loanBook;
    this.banks.forEach((b, i) => {
      const loans = b.firmLoans + b.householdLoans;
      const monthlyLoss = loans > 0 ? Math.min(0.05, b.writeOffs / (loans + b.writeOffs)) : 0;
      b.lossRate = 0.95 * b.lossRate + 0.05 * monthlyLoss * 12;
      const tight = bankEquity(b) < 1.2 * policy.capitalRequirement * loans;
      const r = this.rng.next();
      if (tight) b.spread += 0.004 * r;
      else if (n > 1) b.spread += loans * n < totalLoans ? -0.0015 * r : 0.0015 * r;
      // Drift back to the normal spread plus a charge for recent losses.
      b.spread -= 0.08 * (b.spread - 0.5 * Math.min(0.04, b.lossRate));
      b.spread = Math.min(0.05, Math.max(-0.015, b.spread));
      if (n > 1) b.depositMargin += (deposits[i] * n < totalDeposits ? -0.0008 : 0.0008) * this.rng.next();
      b.depositMargin -= 0.08 * (b.depositMargin - structural.depositMargin);
      b.depositMargin = Math.min(0.03, Math.max(0.002, b.depositMargin));
    });
  }

  /** Each month a few customers compare their bank with a rival: borrowers on the loan rate, savers on the savings rate. */
  private customersMove(): void {
    if (this.banks.length < 2) return;
    const consider = (who: Borrower, book: "firmLoans" | "householdLoans") => {
      if (!this.rng.chance(this.host.structural.bankSwitchRate)) return;
      const own = this.banks[who.bank];
      const rival = this.rng.pick(this.banks);
      const gain = who.loan > 0 ? own.spread - rival.spread : this.depositRate(rival) - this.depositRate(own);
      if (gain > WORTH_MOVING) this.moveTo(who, book, rival.id);
    };
    for (const h of this.host.households) consider(h, "householdLoans");
    for (const f of this.host.firms) consider(f, "firmLoans");
  }
}
