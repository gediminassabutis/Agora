import { describe, expect, it } from "vitest";
import { defaultConfig, modelModes } from "../src/sim/config.ts";
import { Economy } from "../src/sim/economy.ts";
import { governmentAccounts, governmentIncome, governmentSpending } from "../src/sim/finances.ts";
import { serviceIds } from "../src/sim/services.ts";
import { allSystems } from "../src/sim/systems.ts";
import { World } from "../src/sim/world.ts";

const structural = modelModes.realistic;

/** Every change in the balance is explained by the items, month by month. */
function expectExplained(e: Economy): void {
  const h = e.history;
  for (let i = 1; i < h.length; i++) {
    const change = h[i].governmentBalance - h[i - 1].governmentBalance;
    const gap = Math.abs(change - (governmentIncome(h[i]) - governmentSpending(h[i])));
    expect(gap / Math.abs(h[i].governmentBalance), `month ${h[i].month}`).toBeLessThan(1e-9);
  }
}

const sum = (e: Economy, get: (s: Economy["history"][number]) => number) => e.history.reduce((a, s) => a + get(s), 0);

describe("the government's books", () => {
  it("explain every change in the balance, through shocks, gifts, levies, tariffs, a union and switches", () => {
    const w = new World({ seed: 5, structural });
    const run = (months: number) => {
      for (let i = 0; i < months; i++) w.step();
    };
    run(6);
    w.home.applyShock("helicopterMoney");
    w.home.grant({ kind: "household", id: 3 }, 500);
    w.home.grant({ kind: "household", id: 4 }, -50);
    w.home.setPolicy({ wealthTax: 0.02, basicIncome: 0.1, importTariff: 0.3 });
    w.createUnion({ name: "Test Union", members: [0, 1, 2], currency: false, budget: true });
    run(12);
    const all = governmentAccounts(w.home.history, 18);
    expect(all.income.map((l) => l.item.id)).toEqual(["incomeTax", "corporateTax", "wealthTax", "studyFees", "tariffs", "fines", "levies"]);
    expect(all.spending.map((l) => l.item.id)).toEqual(expect.arrayContaining([...serviceIds, "inspectors", "pensions", "unemployment", "children", "housing", "sickness", "studentGrants", "basicIncome", "interest", "gifts"]));
    expect(w.countries.some(({ economy }) => sum(economy, (s) => s.unionPayments) > 0)).toBe(true);
    w.setSystems(allSystems(false));
    run(12);
    expect(governmentAccounts(w.home.history, 6).spending.map((l) => l.item.id)).toContain("services");
    for (const { economy } of w.countries) expectExplained(economy);
  });

  it("include bank rescues", () => {
    for (const banks of [true, false]) {
      const e = new Economy(defaultConfig({ structural: { ...structural, seed: 2 }, systems: { banks } }));
      // Wipe out a bank by forgiving most of what it is owed.
      for (const f of e.firms) if (f.bank === 0) e.forgiveLoan(f.generation);
      const b = e.banking.banks[0];
      // Too big a hole for a month's profit to fill.
      e.pay(b, e.households[0], b.cash + b.firmLoans + b.householdLoans + 50000, true);
      e.step();
      expect(sum(e, (s) => s.bankRescues)).toBeGreaterThan(0);
      expectExplained(e);
    }
  });

  it("count a gift once, in the month after it was made", () => {
    const e = new Economy(defaultConfig({ structural: { ...structural, seed: 1 } }));
    e.grant({ kind: "household", id: 0 }, 1000);
    e.step();
    e.step();
    expect(e.history.slice(-2).map((s) => s.gifts)).toEqual([1000, 0]);
  });

  it("show interest as income when the government has savings", () => {
    const e = new Economy(defaultConfig({ structural: { ...structural, seed: 1 } }));
    const s = { ...e.history[e.history.length - 1], debtInterest: -5 };
    const { income, spending } = governmentAccounts([s]);
    expect(income.find((l) => l.item.id === "interestReceived")?.amount).toBe(5);
    expect(spending.some((l) => l.item.id === "interest")).toBe(false);
  });
});
