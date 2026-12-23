import type { MacroSnapshot } from "./economy.ts";
import { serviceDefs } from "./services.ts";

/**
 * The government's books, read from the monthly history: what came in, what
 * went out and what that did to its balance. Every payment to or from the
 * government is in exactly one item, so the change in the balance is always
 * income minus spending.
 */

export interface AccountItem {
  id: string;
  name: string;
  /** What it is, in one or two plain sentences. */
  help: string;
  get: (s: MacroSnapshot) => number;
}

export const incomeItems: AccountItem[] = [
  { id: "incomeTax", name: "Income tax", help: "Taken from pay, dividends and rent.", get: (s) => s.incomeTaxes },
  { id: "corporateTax", name: "Corporate tax", help: "Taken from firms' profits. It falls fast in a slump, when profits dry up.", get: (s) => s.corporateTaxes },
  { id: "wealthTax", name: "Wealth tax", help: "Taken from the savings of the best-off.", get: (s) => s.wealthTaxes },
  { id: "studyFees", name: "College and university fees", help: "Paid by students, with help from their parents.", get: (s) => s.studyFees },
  { id: "tariffs", name: "Tariffs", help: "Added to the price of goods bought from other countries.", get: (s) => s.tariffs },
  { id: "fines", name: "Fines", help: "Paid by firms caught with undeclared workers and by smugglers.", get: (s) => s.fines },
  { id: "levies", name: "One-off levies", help: "Money you took from a firm or household in the zoom-in panel.", get: (s) => s.levies },
  { id: "interestReceived", name: "Interest received", help: "Interest the government earned because it holds savings instead of debt.", get: (s) => Math.max(0, -s.debtInterest) },
];

export const spendingItems: AccountItem[] = [
  ...serviceDefs.map((d) => ({ id: d.id, name: d.name, help: `${d.pays} ${d.help}`, get: (s: MacroSnapshot) => s[`${d.id}Spending`] })),
  { id: "services", name: "Public services", help: "Goods and services the government buys from firms, in one lump sum.", get: (s) => s.generalSpending },
  { id: "inspectors", name: "Tax and customs inspectors", help: "What it costs to check for undeclared work and smuggling.", get: (s) => s.inspectorSpending },
  { id: "pensions", name: "Pensions", help: "The state pension, paid to everyone aged 67 and over.", get: (s) => s.pensions },
  { id: "unemployment", name: "Unemployment benefit", help: "Paid to people without a job. It jumps in a slump.", get: (s) => s.unemploymentBenefits },
  { id: "children", name: "Child benefit", help: "Paid for each child under 18.", get: (s) => s.childBenefits },
  { id: "housing", name: "Housing benefit", help: "Help with rent for tenants on low incomes.", get: (s) => s.housingBenefits },
  { id: "sickness", name: "Sickness benefit", help: "Paid to workers too ill to work.", get: (s) => s.sicknessBenefits },
  { id: "studentGrants", name: "Student grants", help: "Paid to everyone at college or university.", get: (s) => s.studentGrants },
  { id: "basicIncome", name: "Basic income", help: "The same payment to every adult.", get: (s) => s.basicIncomes },
  { id: "interest", name: "Interest on debt", help: "What borrowing costs. It grows with the debt and with the central bank's interest rate.", get: (s) => Math.max(0, s.debtInterest) },
  { id: "bankRescues", name: "Bank rescues", help: "Paid to protect savers when a bank failed.", get: (s) => s.bankRescues },
  { id: "union", name: "Paid to the union", help: "What the country put into its union's shared budget beyond its own share of it.", get: (s) => s.unionPayments },
  { id: "gifts", name: "One-off gifts", help: "Helicopter money, and grants you gave a firm or household in the zoom-in panel.", get: (s) => s.gifts },
];

const total = (items: AccountItem[], s: MacroSnapshot) => items.reduce((a, item) => a + item.get(s), 0);

/** Everything the government took in during one month. */
export const governmentIncome = (s: MacroSnapshot) => total(incomeItems, s);
/** Everything it paid out. */
export const governmentSpending = (s: MacroSnapshot) => total(spendingItems, s);

export interface AccountLine {
  item: AccountItem;
  amount: number;
}

export interface GovernmentAccounts {
  /** Months covered: fewer than asked for only when the history is shorter. */
  months: number;
  /** Items with any money in them, in a fixed order. */
  income: AccountLine[];
  spending: AccountLine[];
  totalIncome: number;
  totalSpending: number;
  /** Balance at the end. Negative = debt. */
  balance: number;
  /** Everything the country made in these months, in money. */
  gdp: number;
}

/** The government's books over the last `months` months. */
export function governmentAccounts(history: MacroSnapshot[], months = 12): GovernmentAccounts {
  const period = history.slice(-months);
  const lines = (items: AccountItem[]) =>
    items.map((item) => ({ item, amount: period.reduce((a, s) => a + item.get(s), 0) })).filter((l) => l.amount > 0);
  const income = lines(incomeItems);
  const spending = lines(spendingItems);
  const sum = (list: AccountLine[]) => list.reduce((a, l) => a + l.amount, 0);
  return {
    months: period.length,
    income,
    spending,
    totalIncome: sum(income),
    totalSpending: sum(spending),
    balance: history[history.length - 1].governmentBalance,
    gdp: period.reduce((a, s) => a + s.nominalGdp, 0),
  };
}
