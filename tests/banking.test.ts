import { describe, expect, it } from "vitest";
import { bankEquity } from "../src/sim/agents.ts";
import { defaultConfig, type ModelMode, modelModes, type PolicyConfig, type StructuralConfig } from "../src/sim/config.ts";
import { Economy } from "../src/sim/economy.ts";

function economy(seed: number, structural?: Partial<StructuralConfig>, policy?: Partial<PolicyConfig>, mode: ModelMode = "realistic"): Economy {
  return new Economy(defaultConfig({ structural: { ...modelModes[mode], seed, ...structural }, policy }));
}

function run(e: Economy, months: number): Economy {
  for (let i = 0; i < months; i++) e.step();
  return e;
}

/** Every bank's books must match what its own customers owe. */
function expectBooksMatch(e: Economy): void {
  for (const b of e.banking.banks) {
    const firms = e.firms.filter((f) => f.bank === b.id).reduce((a, f) => a + f.loan, 0);
    const households = e.households.filter((h) => h.bank === b.id).reduce((a, h) => a + h.loan, 0);
    expect(b.firmLoans).toBeCloseTo(firms, 2);
    expect(b.householdLoans).toBeCloseTo(households, 2);
  }
  expect(Math.abs(e.cashDrift()) / Math.abs(e.government.cash)).toBeLessThan(1e-9);
}

describe("bank accounting", () => {
  it("keeps each bank's loan book equal to what its customers owe, through moves, defaults and a crunch", () => {
    const e = run(economy(1), 60);
    expectBooksMatch(e);
    e.applyShock("creditCrunch");
    run(e, 60);
    expectBooksMatch(e);
  });

  it("keeps the books straight when a bank fails, and protects savers", () => {
    const e = run(economy(2), 12);
    const failing = e.banking.banks[0];
    const customers = e.households.filter((h) => h.bank === 0).map((h) => h.id);
    expect(customers.length).toBeGreaterThan(0);
    // Burn its capital by moving money to the government, as a big loss would.
    e.pay(failing, e.government, bankEquity(failing) + 50000, true);
    const debtBefore = e.households.reduce((a, h) => a + h.loan, 0);
    e.step();
    expect(e.history.at(-1)!.bankFailures).toBe(1);
    expect(e.government.bailouts).toBeGreaterThan(0);
    expect(e.banking.banks[0].name).not.toBe(failing.name);
    expect(e.events.at(-1)!.text).toMatch(/^Bank failure: /);
    // Customers keep their loans, now owed to someone else.
    expect(e.households.reduce((a, h) => a + h.loan, 0)).toBeGreaterThan(debtBefore * 0.8);
    expectBooksMatch(run(e, 24));
  });

  it("works with a single bank, which the government rescues", () => {
    const e = run(economy(4, { banks: 1 }), 24);
    const b = e.banking.banks[0];
    e.pay(b, e.government, bankEquity(b) + 50000, true);
    e.step();
    expect(e.banking.banks[0].name).toBe(b.name);
    expect(bankEquity(e.banking.banks[0])).toBeGreaterThan(0);
    expectBooksMatch(run(e, 12));
  });
});

describe("other account holders", () => {
  it("earn the savings rate on what they hold and pay it on what they owe", () => {
    const e = run(economy(42), 1);
    for (const sign of [1, -1]) {
      const other = { cash: sign * 100000 };
      const before = e.totalCash() + other.cash;
      e.banking.settle(1000, [other]);
      expect(Math.abs(other.cash)).toBeGreaterThan(100000);
      expect(Math.sign(other.cash)).toBe(sign);
      expect(e.totalCash() + other.cash).toBeCloseTo(before, 3);
    }
  });
});

describe("competition", () => {
  it("banks set different rates and customers leave the expensive ones", () => {
    const e = run(economy(3), 12);
    expect(new Set(e.banking.banks.map((b) => e.banking.firmRate(b).toFixed(6))).size).toBeGreaterThan(1);
    const pricey = e.banking.banks[1];
    const count = () => e.households.filter((h) => h.bank === pricey.id).length;
    const before = count();
    for (let i = 0; i < 24; i++) {
      pricey.spread = 0.05;
      pricey.depositMargin = 0.03;
      e.step();
    }
    expect(count()).toBeLessThan(before * 0.75);
  });

  it("no bank dominates and failures stay rare in normal times", () => {
    let failures = 0;
    for (const seed of [1, 2, 3, 5]) {
      const e = run(economy(seed), 120);
      failures += e.history.filter((s) => s.month > 0).reduce((a, s) => a + s.bankFailures, 0);
      const largest = Math.max(...e.banking.banks.map((b) => e.households.filter((h) => h.bank === b.id).length));
      expect(largest).toBeLessThan(700);
      expect(e.banking.equity).toBeGreaterThan(0);
    }
    // 40 simulated years in all.
    expect(failures).toBeLessThanOrEqual(8);
  });
});

describe("household loans", () => {
  it("many households borrow, none beyond the limit when the loan is made", () => {
    const e = run(economy(1), 60);
    expect(e.households.filter((h) => h.loan > 0).length).toBeGreaterThan(200);
    const h = e.households.find((x) => x.loan === 0 && x.creditBan === 0)!;
    e.banking.lendToHousehold(h, 1e9);
    expect(h.loan).toBeLessThanOrEqual(e.policy.householdLoanLimit * 12 * h.expectedIncome + 1e-6);
  });

  it("a limit of zero means no household borrowing", () => {
    const e = run(economy(1, undefined, { householdLoanLimit: 0 }), 24);
    expect(e.households.every((h) => h.loan === 0)).toBe(true);
  });

  it("a household that can't pay defaults, is refused credit, and can be forgiven", () => {
    const e = run(economy(1), 24);
    const [a, b] = e.households.filter((h) => h.loan > 5000);
    e.editHousehold(a.id, { seeksWork: false });
    for (let i = 0; i < 4; i++) {
      e.grant({ kind: "household", id: a.id }, -a.cash);
      e.step();
    }
    expect(a.loan).toBe(0);
    expect(a.creditBan).toBeGreaterThan(0);
    expect(e.banking.lendToHousehold(a, 1000)).toBe(0);
    e.forgiveHouseholdLoan(b.id);
    expect(b.loan).toBe(0);
    expect(b.creditBan).toBe(0);
    expectBooksMatch(e);
  });
});

describe("credit crunch", () => {
  it("cuts investment and household borrowing", () => {
    let investment = 0;
    let loans = 0;
    const seeds = [1, 2, 3, 4, 5, 6];
    for (const seed of seeds) {
      for (const sign of [-1, 1]) {
        const e = run(economy(seed, undefined, undefined, "dramatic"), 24);
        if (sign === 1) e.applyShock("creditCrunch");
        run(e, 24);
        for (const s of e.history.slice(-24)) {
          investment += sign * s.investment;
          loans += sign * s.householdLoans;
        }
      }
    }
    expect(investment).toBeLessThan(0);
    expect(loans).toBeLessThan(0);
  });
});
