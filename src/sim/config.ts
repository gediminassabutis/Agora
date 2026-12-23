import { serviceIds, type ServiceNumbers, splitBudget, totalBudget, usualBudgets } from "./services.ts";
import { adjustIncomeTax, allSystems, type Systems } from "./systems.ts";

/**
 * Every tunable number in the model. Structural parameters are fixed for a
 * run; policy parameters can be changed live from the dashboard.
 * Time step: one month.
 */
export interface StructuralConfig {
  seed: number;
  /**
   * Months simulated silently before month 0 so the run starts from a settled
   * economy rather than from the hand-made initial conditions.
   */
  burnInMonths: number;
  households: number;
  firms: number;
  /** Median initial cash per household. */
  initialHouseholdCash: number;
  initialFirmCash: number;
  initialPrice: number;
  initialWage: number;
  /** Output per efficiency unit of labour per month, at start. */
  initialProductivity: number;
  /** Exogenous monthly productivity growth (on top of investment-driven growth). */
  productivityGrowth: number;
  /** Investment spending as a share of revenue at normal utilisation and neutral real rates. */
  investmentShare: number;
  /** How much a 1pp rise in the real loan rate cuts investment (relative). */
  investmentRateSensitivity: number;
  /** Productivity gain per unit of investment/revenue ratio, per month. */
  investmentEfficiency: number;
  /** Log-sd of household skill. */
  skillSigma: number;
  /** Log-sd of equity ownership (who receives dividends). */
  ownershipSigma: number;
  /** Firms each household visits when shopping. */
  shopVisits: number;
  /** Firms an unemployed household applies to each month. */
  jobApplications: number;
  /** Max monthly relative price change. */
  priceStep: number;
  /** Max monthly relative wage-offer change. */
  wageStep: number;
  /** Markup that competition pulls prices back toward over time. */
  normalMarkup: number;
  /** Monthly strength of that pull (0 = monopolistic drift allowed). */
  competition: number;
  /** Max share of its workforce a firm will lay off in one month. */
  maxLayoffShare: number;
  /** Inventory buffer firms target, as a share of expected sales. */
  inventoryTarget: number;
  /** Share of positive profit paid out as dividends. */
  dividendPayout: number;
  /** Monthly share of outstanding loan principal repaid. */
  loanRepayment: number;
  /** Months of wage bill a firm likes to hold as cash buffer. */
  cashBufferMonths: number;
  /** Marginal propensity to consume out of disposable income. */
  mpcIncome: number;
  /** Monthly propensity to consume out of cash wealth. */
  mpcWealth: number;
  /** How strongly the real interest rate dampens consumption. */
  rateSensitivity: number;
  /** Monthly wage growth per point of unemployment below the natural rate. */
  phillipsSlope: number;
  /** Monthly chance an employed worker quits to look for a better job. */
  quitRate: number;
  /** Monthly probability a firm loses each worker to natural churn. */
  separationRate: number;
  /** Share of the gap to its target workforce a firm closes each month (lower = holds on to staff longer). */
  labourAdjustment: number;
  /** Monthly weight households give this month's income when updating the income they plan spending on (1 = instantly). */
  incomeUpdate: number;
  /** Multiplies the size of the shock buttons (1 = full size). */
  shockScale: number;
  /** Number of competing banks. */
  banks: number;
  /** Capital a new or idle bank holds: the whole sector's, as a share of monthly GDP. */
  bankCapitalShare: number;
  /** Most a bank may lend to one customer, as a share of its own capital. */
  largeExposureLimit: number;
  /** Banks won't lend more to a firm whose cash and half its stock cover less than this share of its debt. */
  minFirmCover: number;
  /** How far savings rates normally sit below the policy rate (annual). */
  depositMargin: number;
  /** Loan spread that counts as normal when firms weigh up investing (annual). */
  normalLoanSpread: number;
  /** Extra annual interest households pay compared with firms. */
  householdLoanPremium: number;
  /** Monthly share of a household loan repaid. */
  householdLoanRepayment: number;
  /** Monthly chance a household wants something big, like a car or a new kitchen. */
  bigPurchaseChance: number;
  /** Average price of a big purchase, in months of the household's income. */
  bigPurchaseMonths: number;
  /** Savings a household out of work holds on to rather than pay the bank, in months of its usual pay. */
  repaymentCushion: number;
  /** Months banks refuse to lend to a household after it defaults. */
  creditBanMonths: number;
  /** Monthly chance a customer compares their bank with a rival. */
  bankSwitchRate: number;
  /** Age (years) at which people stop working and draw a pension. */
  pensionAge: number;
  /** Monthly chance that someone aged 22 to 42 has a child, while births and deaths are switched off. See also `childrenPerCouple`. */
  birthRate: number;
  /** Extra a household spends per child, relative to the same household without. */
  childSpending: number;
  /** Share of households that rent their home. */
  renterShare: number;
  /** Monthly rent as a share of the average wage, plus 15% for each child. */
  rentLevel: number;
  /** Average monthly chance that someone of working age falls ill. */
  illnessRate: number;
  /** Monthly chance that someone ill recovers. */
  recoveryRate: number;
  /** Tax saving (share of pay) at which a typical worker and firm go undeclared under normal enforcement. Higher = more honest. */
  evasionThreshold: number;
}

/** Besides the levers below, `ServiceNumbers` holds each public service's budget as a share of potential output. */
export interface PolicyConfig extends ServiceNumbers {
  /** Flat tax on wages and dividends. */
  incomeTax: number;
  corporateTax: number;
  /** Unemployment benefit as a share of the average wage. */
  benefitReplacement: number;
  /** Real government purchases as a share of potential output: always the sum of the service budgets (see `updatePolicy`). */
  govSpendingShare: number;
  /** Minimum wage per efficiency unit (nominal). 0 = none. */
  minimumWage: number;
  /** Annual inflation target. */
  inflationTarget: number;
  /** Annual neutral real rate. */
  neutralRate: number;
  /** If false, the policy rate stays at `fixedRate`. */
  taylorRule: boolean;
  fixedRate: number;
  taylorInflationWeight: number;
  taylorUnemploymentWeight: number;
  /** Unemployment rate the central bank treats as "natural". */
  naturalUnemployment: number;
  /** Annual spread banks charge over the policy rate. */
  loanSpread: number;
  /** Minimum bank equity / loans ratio. Raising it squeezes credit. */
  capitalRequirement: number;
  /** Max firm debt as multiple of its monthly revenue. */
  maxLeverage: number;
  /** Max household debt as a share of its yearly take-home income (0 = households can't borrow). */
  householdLoanLimit: number;
  /** Household confidence multiplier on consumption (1 = normal). */
  confidence: number;
  /** Children a couple has over a lifetime, while births and deaths are switched on. About 2 keeps the population steady. */
  childrenPerCouple: number;
  /** Monthly pay below this share of the average wage is not taxed (0 = none). */
  taxFreeAllowance: number;
  /** Annual tax on household savings above three months of average pay. */
  wealthTax: number;
  /** Monthly payment to every household, as a share of the average wage (0 = none). */
  basicIncome: number;
  /** Monthly state pension, as a share of the average wage. */
  pension: number;
  /** Monthly payment for each child, as a share of the average wage. */
  childBenefit: number;
  /** Share of the rent covered for tenants on low incomes with little saved. */
  housingBenefit: number;
  /** Paid to workers too ill to work, as a share of their usual pay. */
  sicknessBenefit: number;
  /** Monthly payment to college and university students, as a share of the average wage. */
  studentGrant: number;
  /** What they pay each month to study, as a share of the average wage. */
  studyFee: number;
  /** Tax on goods bought from other countries, on top of their price (0 = none). */
  importTariff: number;
  /** How strictly tax and customs inspectors enforce the rules (0 = not at all, 1 = as strictly as possible). */
  enforcement: number;
  /**
   * Who sets taxes and spending:
   * - "you": the dashboard user, no elections;
   * - "youElected": the user, but voters can throw them out at an election;
   * - "parties": two parties take turns, chosen by voters, and run policy themselves.
   */
  government: GovernmentMode;
  /** If false, the government leans on the central bank to keep rates low before elections. */
  independentCentralBank: boolean;
  /** Months between elections. */
  electionEvery: number;
}

export type GovernmentMode = "you" | "youElected" | "parties";

export interface SimConfig {
  structural: StructuralConfig;
  policy: PolicyConfig;
  /** Which parts of the model are switched on. */
  systems: Systems;
}

export const defaultStructural: StructuralConfig = {
  seed: 42,
  burnInMonths: 60,
  households: 1000,
  firms: 60,
  initialHouseholdCash: 3000,
  initialFirmCash: 30000,
  initialPrice: 10,
  initialWage: 1000,
  initialProductivity: 120,
  productivityGrowth: 0.0006,
  investmentShare: 0.1,
  investmentRateSensitivity: 8,
  investmentEfficiency: 0.009,
  skillSigma: 0.3,
  ownershipSigma: 1.4,
  shopVisits: 5,
  jobApplications: 6,
  priceStep: 0.015,
  wageStep: 0.008,
  normalMarkup: 0.2,
  competition: 0.05,
  maxLayoffShare: 0.1,
  inventoryTarget: 0.2,
  dividendPayout: 0.7,
  loanRepayment: 0.02,
  cashBufferMonths: 1.5,
  mpcIncome: 0.85,
  mpcWealth: 0.04,
  rateSensitivity: 2.5,
  phillipsSlope: 0.02,
  quitRate: 0.01,
  separationRate: 0.01,
  labourAdjustment: 0.3,
  incomeUpdate: 0.2,
  shockScale: 1,
  banks: 5,
  bankCapitalShare: 0.15,
  largeExposureLimit: 0.25,
  minFirmCover: 0.5,
  depositMargin: 0.01,
  normalLoanSpread: 0.025,
  householdLoanPremium: 0.03,
  householdLoanRepayment: 0.025,
  bigPurchaseChance: 0.015,
  bigPurchaseMonths: 5,
  repaymentCushion: 2.5,
  creditBanMonths: 60,
  bankSwitchRate: 0.03,
  pensionAge: 67,
  birthRate: 0.0035,
  childSpending: 0.05,
  renterShare: 0.35,
  rentLevel: 0.25,
  illnessRate: 0.006,
  recoveryRate: 0.25,
  evasionThreshold: 0.85,
};

export const defaultPolicy: PolicyConfig = {
  incomeTax: 0.36,
  corporateTax: 0.2,
  benefitReplacement: 0.5,
  govSpendingShare: 0.22,
  ...usualBudgets,
  minimumWage: 0,
  inflationTarget: 0.02,
  neutralRate: 0.01,
  taylorRule: true,
  fixedRate: 0.02,
  taylorInflationWeight: 1.5,
  taylorUnemploymentWeight: 1.0,
  naturalUnemployment: 0.05,
  loanSpread: 0.025,
  capitalRequirement: 0.08,
  maxLeverage: 6,
  householdLoanLimit: 0.5,
  confidence: 1,
  childrenPerCouple: 2,
  taxFreeAllowance: 0,
  wealthTax: 0,
  basicIncome: 0,
  pension: 0.35,
  childBenefit: 0.05,
  housingBenefit: 0.5,
  sicknessBenefit: 0.5,
  studentGrant: 0.25,
  studyFee: 0.1,
  importTariff: 0,
  enforcement: 0.5,
  government: "you",
  independentCentralBank: true,
  electionEvery: 48,
};

/**
 * A policy with some levers changed. Government spending and the budgets it is
 * made of stay in step: a new total moves every budget in proportion, and new
 * budgets change the total. Given both, the total wins and the budgets say how
 * it is divided.
 */
export function updatePolicy(policy: PolicyConfig, update: Partial<PolicyConfig>): PolicyConfig {
  const next = { ...policy, ...update };
  if (update.govSpendingShare !== undefined) return { ...next, ...splitBudget(next.govSpendingShare, next) };
  if (serviceIds.some((id) => update[id] !== undefined)) next.govSpendingShare = totalBudget(next);
  return next;
}

export function defaultConfig(overrides?: {
  structural?: Partial<StructuralConfig>;
  policy?: Partial<PolicyConfig>;
  systems?: Partial<Systems>;
}): SimConfig {
  const systems = { ...allSystems(true), ...overrides?.systems };
  return {
    structural: { ...defaultStructural, ...overrides?.structural },
    policy: updatePolicy({ ...defaultPolicy, incomeTax: adjustIncomeTax(defaultPolicy.incomeTax, systems) }, overrides?.policy ?? {}),
    systems,
  };
}

/**
 * Two ways to run the same model.
 * - "dramatic" is the original tuning: fast-reacting households and firms and
 *   full-size shocks, so cause and effect are big and easy to see, but booms
 *   and busts are far larger than in real economies.
 * - "realistic" makes households and firms adjust more gradually, damps the
 *   reaction to interest rates and halves the shock buttons. A recession then
 *   costs a few points of unemployment and an energy crisis peaks near 10%
 *   inflation, closer to what real economies have seen.
 */
export type ModelMode = "dramatic" | "realistic";

export const modelModes: Record<ModelMode, Partial<StructuralConfig>> = {
  dramatic: {},
  realistic: {
    rateSensitivity: 1,
    investmentRateSensitivity: 4,
    incomeUpdate: 0.07,
    labourAdjustment: 0.15,
    priceStep: 0.008,
    shockScale: 0.5,
  },
};
