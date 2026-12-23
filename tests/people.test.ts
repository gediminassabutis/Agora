import { describe, expect, it } from "vitest";
import { defaultConfig, modelModes, type PolicyConfig } from "../src/sim/config.ts";
import { Economy, type MacroSnapshot } from "../src/sim/economy.ts";
import { isRetired } from "../src/sim/people.ts";

function economy(seed: number, policy?: Partial<PolicyConfig>): Economy {
  return new Economy(defaultConfig({ structural: { ...modelModes.realistic, seed }, policy }));
}

/** Average of `key` over three years after switching to `policy`, across seeds. */
function after(policy: Partial<PolicyConfig>, key: keyof MacroSnapshot): number {
  const seeds = [1, 2, 3];
  let total = 0;
  for (const seed of seeds) {
    const e = economy(seed);
    e.setPolicy(policy);
    for (let i = 0; i < 36; i++) total += e.step()[key] / (36 * seeds.length);
  }
  return total;
}

describe("life", () => {
  it("with births and deaths off, keeps the number and mix of people steady, the books balanced and jobs consistent over 40 years", () => {
    const e = new Economy(defaultConfig({ structural: { ...modelModes.realistic, seed: 6 }, systems: { population: false } }));
    const people = e.households.length;
    for (let i = 0; i < 480; i++) {
      const s = e.step();
      expect(s.retiredShare).toBeGreaterThan(0.15);
      expect(s.retiredShare).toBeLessThan(0.32);
    }
    expect(e.households.length).toBe(people);
    expect(e.households.reduce((a, h) => a + h.ownership, 0)).toBeCloseTo(1, 9);
    expect(Math.abs(e.cashDrift()) / Math.abs(e.government.cash)).toBeLessThan(1e-9);
    for (const h of e.households) {
      if (isRetired(h, e.structural)) expect(h.employer).toBeNull();
      for (const c of h.children) expect(c).toBeLessThan(18 * 12);
    }
    for (const f of e.firms) {
      for (const id of f.workers) expect(e.household(id).employer).toBe(f.id);
      expect(f.labour).toBeCloseTo(f.workers.reduce((a, id) => a + e.household(id).skill, 0), 6);
    }
  });

  it("people retire at the pension age and draw a pension instead of unemployment benefit", () => {
    const e = economy(1);
    const h = e.households.find((x) => x.employer !== null)!;
    e.editHousehold(h.id, { age: 67, renter: false, children: 0 });
    expect(h.employer).toBeNull();
    const avgWage = e.history.at(-1)!.avgWage;
    e.step();
    expect(h.benefits).toBeCloseTo(e.policy.pension * avgWage);
  });
});

describe("benefits", () => {
  it("add up, kind by kind and person by person", () => {
    const e = economy(2, { basicIncome: 0.05 });
    for (let i = 0; i < 12; i++) {
      const s = e.step();
      const kinds = Object.values(e.government.benefitsByKind);
      for (const k of kinds) expect(k).toBeGreaterThan(0);
      expect(kinds.reduce((a, x) => a + x, 0)).toBeCloseTo(e.government.benefits, 4);
      expect(e.households.reduce((a, h) => a + h.benefits, 0)).toBeCloseTo(e.government.benefits, 4);
      expect(s.pensions).toBe(e.government.benefitsByKind.pension);
    }
  });

  it("cost nothing when switched off", () => {
    const e = economy(2);
    e.setPolicy({ pension: 0, childBenefit: 0, housingBenefit: 0, sicknessBenefit: 0, studentGrant: 0, benefitReplacement: 0 });
    e.step();
    expect(e.government.benefits).toBe(0);
  });

  it("workers off sick keep their job, make nothing and get sickness benefit instead of pay", () => {
    const e = economy(3);
    let seen = 0;
    for (let i = 0; i < 12; i++) {
      e.beginMonth();
      for (const f of e.firms) {
        // Skip firms short of cash: staff they couldn't pay have already walked out.
        if (f.wageBill < 0.999 * f.wageOffer * (f.output / f.productivity)) continue;
        const atWork = f.workers.map((id) => e.household(id)).filter((h) => !h.sick);
        expect(f.output).toBeCloseTo(atWork.reduce((a, h) => a + h.skill, 0) * f.productivity, 3);
      }
      for (const h of e.households) {
        if (!h.sick || h.employer === null) continue;
        seen++;
        expect(h.benefits).toBeGreaterThanOrEqual(e.policy.sicknessBenefit * h.wage - 1e-6);
      }
      e.shopping();
      e.governmentShopping();
      e.investing();
      e.closeMonth();
    }
    expect(seen).toBeGreaterThan(50);
  });

  it("housing benefit only goes to tenants with little saved", () => {
    const e = economy(4);
    e.setPolicy({ pension: 0, childBenefit: 0, sicknessBenefit: 0, studentGrant: 0, benefitReplacement: 0 });
    const cap = 6 * e.history.at(-1)!.avgWage;
    const rich = new Set(e.households.filter((h) => h.cash > 1.5 * cap).map((h) => h.id));
    e.step();
    expect(e.government.benefits).toBeGreaterThan(0);
    for (const h of e.households) if (!h.renter || rich.has(h.id)) expect(h.benefits).toBe(0);
  });

  it("a higher pension cuts pensioner poverty", () => {
    expect(after({ pension: 0.5 }, "pensionerPoverty")).toBeLessThan(after({ pension: 0.2 }, "pensionerPoverty") - 0.1);
  });

  it("child benefit cuts child poverty", () => {
    expect(after({ childBenefit: 0.15 }, "childPoverty")).toBeLessThan(after({ childBenefit: 0 }, "childPoverty") - 0.03);
  });

  it("housing and sickness benefit cut poverty", () => {
    const none = after({ housingBenefit: 0, sicknessBenefit: 0 }, "poverty");
    expect(after({ housingBenefit: 1, sicknessBenefit: 0 }, "poverty")).toBeLessThan(none);
    expect(after({ housingBenefit: 0, sicknessBenefit: 0.9 }, "poverty")).toBeLessThan(none);
  });
});
