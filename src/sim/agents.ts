/**
 * Agent state. All money lives in `cash` fields and only ever moves between
 * agents through `Economy.pay`, so the sum of every cash balance in the
 * economy is constant: a stock-flow consistency check the tests enforce.
 */

/** Anyone who banks: one bank holds both their savings and any loan. */
export interface Borrower {
  /** Index of their bank. */
  bank: number;
  /** What they owe it. */
  loan: number;
}

export type StudyPlace = "college" | "university";
export type EducationLevel = "school" | StudyPlace;

export interface Household extends Borrower {
  id: number;
  cash: number;
  /** Labour efficiency: output and wage scale with it. */
  skill: number;
  /** Share of all firm and bank profits paid to this household. */
  ownership: number;
  employer: number | null;
  /** Wage last received (per month, gross). */
  wage: number;
  monthsUnemployed: number;
  /** Smoothed disposable income, drives consumption. */
  expectedIncome: number;
  /** Disposable income received this month, after tax, loan interest and rent. */
  income: number;
  /** Nominal spending this month. */
  consumption: number;
  /** Firm this household bought from most recently (habit). */
  lastSupplier: number | null;
  /** Multiplies how much this household wants to spend (1 = normal). Set from the inspector. */
  spendingFactor: number;
  /** If false the household won't look for or accept a job (e.g. living off savings). */
  seeksWork: boolean;
  /** Loan principal repaid this month. */
  debtPayment: number;
  /** Months in a row it has fallen behind on its loan. */
  missedPayments: number;
  /** Months left before banks will lend to it again after a default. */
  creditBan: number;
  /** Age in months. */
  age: number;
  /** Ages in months of the children at home. */
  children: number[];
  /** Rents its home rather than owning it. */
  renter: boolean;
  /** Too ill to work this month. */
  sick: boolean;
  /** Rent paid this month. */
  rent: number;
  /** Benefits of every kind received this month. */
  benefits: number;
  /** Paid off the books in its current job, with no tax deducted. */
  undeclared: boolean;
  /** The household they grew up in, if they were born during the run. */
  parent: number | null;
  /** Highest education completed. */
  education: EducationLevel;
  /** Where they are studying now, instead of working. */
  studying: StudyPlace | null;
  /** Months left of that course. */
  studyMonths: number;
}

export interface Firm extends Borrower {
  id: number;
  /** Unique counter: replaces the id-slot on entry so the UI can tell firms apart. */
  generation: number;
  cash: number;
  price: number;
  /** Price over unit labour cost, minus one. Adjusted by how well goods sell. */
  markup: number;
  /** Wage paid per efficiency unit of labour per month. */
  wageOffer: number;
  productivity: number;
  inventory: number;
  workers: number[];
  /** Efficiency units of labour employed. */
  labour: number;
  /** Efficiency units the firm wants. */
  desiredLabour: number;
  expectedSales: number;
  /** Units sold this month. */
  sales: number;
  revenue: number;
  output: number;
  wageBill: number;
  /** Spent this month on investment goods (bought from other firms). */
  investment: number;
  profit: number;
  /** Vacancies (efficiency units) left unfilled last month. */
  unfilled: number;
  age: number;
  /** Months in a row with no workers. */
  idleMonths: number;
  /** When set, the firm keeps this markup instead of adjusting it. Set from the inspector. */
  pinnedMarkup: number | null;
  /** When set, the firm offers this wage per efficiency unit instead of adjusting it. */
  pinnedWage: number | null;
  /** Efficiency units of labour at work this month without being declared. */
  undeclaredLabour: number;
  /** Tax dodged this month on undeclared pay and the profit made from it. */
  taxDodged: number;
}

export interface Bank {
  id: number;
  name: string;
  /** Reserves minus customers' deposits, so it is normally negative for a bank that lends. */
  cash: number;
  /** Outstanding loans to firms. */
  firmLoans: number;
  /** Outstanding loans to households. */
  householdLoans: number;
  /** Annual loan rate relative to the economy-wide spread (0 = the normal spread). */
  spread: number;
  /** How far its savings rate sits below the policy rate (annual). */
  depositMargin: number;
  /** Smoothed share of loans lost per year. */
  lossRate: number;
  /** Loan losses this month. */
  writeOffs: number;
  /** Net interest earned this month, before loan losses. */
  profit: number;
  /** Months since it opened. */
  age: number;
}

export type BenefitKind = "unemployment" | "basicIncome" | "pension" | "child" | "housing" | "sickness" | "student";

export function noBenefits(): Record<BenefitKind, number> {
  return { unemployment: 0, basicIncome: 0, pension: 0, child: 0, housing: 0, sickness: 0, student: 0 };
}

export type TaxKind = "income" | "corporate" | "wealth" | "tariff" | "fine" | "studyFee";

export function noTaxes(): Record<TaxKind, number> {
  return { income: 0, corporate: 0, wealth: 0, tariff: 0, fine: 0, studyFee: 0 };
}

export interface Government {
  /** Negative cash = government debt. */
  cash: number;
  /** Taxes, tariffs and fines collected this month, all kinds together. */
  taxes: number;
  taxesByKind: Record<TaxKind, number>;
  /** Benefits paid this month, all kinds together. */
  benefits: number;
  benefitsByKind: Record<BenefitKind, number>;
  purchases: number;
  interest: number;
  /** Cost of protecting savers when banks failed. */
  bailouts: number;
  /** One-off gifts and levies since the last month closed: helicopter money and the zoom-in panel's grants. */
  gifts: number;
  levies: number;
}

export interface CentralBank {
  /** Annual policy rate. */
  rate: number;
}

export function householdWealth(h: Household): number {
  return h.cash;
}

export function firmNetWorth(f: Firm): number {
  return f.cash - f.loan + f.inventory * f.price;
}

export function bankEquity(b: Bank): number {
  return b.cash + b.firmLoans + b.householdLoans;
}
