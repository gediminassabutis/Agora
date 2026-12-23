import { describe, expect, it } from "vitest";
import { defaultConfig, defaultPolicy, modelModes, type PolicyConfig, updatePolicy } from "../src/sim/config.ts";
import { Economy, type MacroSnapshot } from "../src/sim/economy.ts";
import { governmentIncome, governmentSpending } from "../src/sim/finances.ts";
import { parties } from "../src/sim/politics.ts";
import { serviceDefs, serviceIds, totalBudget, usualBudgets } from "../src/sim/services.ts";
import { tellStory } from "../src/sim/story.ts";
import type { Systems } from "../src/sim/systems.ts";

const seeds = [1, 2, 3, 4];

function economy(seed: number, systems?: Partial<Systems>, policy?: Partial<PolicyConfig>): Economy {
  return new Economy(defaultConfig({ structural: { ...modelModes.realistic, seed }, systems, policy }));
}

function run(e: Economy, months: number): Economy {
  for (let i = 0; i < months; i++) e.step();
  return e;
}

/** Average of `get` over the last two years of `months`, across seeds, after `change`. */
function outcome(change: Partial<PolicyConfig>, get: (s: MacroSnapshot) => number, months = 72): number {
  const values = seeds.flatMap((seed) => {
    const e = economy(seed);
    e.setPolicy(change);
    return run(e, months).history.slice(-24).map(get);
  });
  return values.reduce((a, x) => a + x, 0) / values.length;
}

describe("budgets", () => {
  it("add up to government spending, whichever is changed", () => {
    expect(totalBudget(usualBudgets)).toBeCloseTo(defaultPolicy.govSpendingShare, 12);
    const more = updatePolicy(defaultPolicy, { healthcare: 0.1 });
    expect(more.govSpendingShare).toBeCloseTo(0.25, 12);
    expect(more.education).toBe(defaultPolicy.education);
    const half = updatePolicy(more, { govSpendingShare: 0.125 });
    expect(half.healthcare).toBeCloseTo(0.05, 12);
    expect(half.education).toBeCloseTo(defaultPolicy.education / 2, 12);
    const back = updatePolicy(updatePolicy(half, { govSpendingShare: 0 }), { govSpendingShare: 0.22 });
    for (const id of serviceIds) expect(back[id]).toBeCloseTo(usualBudgets[id], 12);
  });

  it("show up as each service's cost, and explain the balance", () => {
    const e = run(economy(1, {}, { defence: 0.04 }), 12);
    for (const s of e.history.slice(-12)) {
      const parts = serviceIds.reduce((a, id) => a + s[`${id}Spending`], 0);
      expect((parts + s.inspectorSpending) / s.govPurchases).toBeCloseTo(1, 9);
      expect(s.defenceSpending / s.healthcareSpending).toBeCloseTo(0.04 / 0.07, 9);
    }
    const [a, b] = e.history.slice(-2);
    const gap = b.governmentBalance - a.governmentBalance - (governmentIncome(b) - governmentSpending(b));
    expect(Math.abs(gap / b.governmentBalance)).toBeLessThan(1e-9);
  });

  it("are divided by a governing party its own way", () => {
    for (const id of ["fairness", "enterprise"] as const) {
      expect(totalBudget(parties[id].priorities)).toBeCloseTo(1, 12);
      const e = economy(2);
      e.setGovernment("parties", id);
      e.politics.monthsToElection = 1000;
      run(e, 60);
      expect(totalBudget(e.policy)).toBeCloseTo(e.policy.govSpendingShare, 9);
      for (const s of serviceIds) expect(e.policy[s] / e.policy.govSpendingShare).toBeCloseTo(parties[id].priorities[s], 2);
    }
  });
});

describe("effects", () => {
  it("are nil at the usual budgets: the economy runs as it does without separate services", () => {
    const strip = (e: Economy) => e.history.map((s) => [s.realGdp, s.priceLevel, s.unemployment, s.poverty, s.undeclaredShare, s.governmentBalance]);
    expect(strip(run(economy(3), 24))).toEqual(strip(run(economy(3, { services: false }), 24)));
  });

  it("arrive gradually, at each service's own pace", () => {
    const e = economy(1);
    e.setPolicy({ govSpendingShare: 0.11 });
    run(e, 12);
    for (const d of serviceDefs) expect(e.services.level[d.id]).toBeCloseTo(0.5 + 0.5 * Math.pow(1 - 1 / d.lag, 12), 9);
    expect(e.services.level.socialCare).toBeLessThan(e.services.level.education);
  });

  it("healthcare keeps people off the sick list", () => {
    const sick = (s: MacroSnapshot) => s.sickShare;
    expect(outcome({ healthcare: 0.035 }, sick)).toBeGreaterThan(outcome({}, sick) * 1.3);
    expect(outcome({ healthcare: 0.14 }, sick)).toBeLessThan(outcome({}, sick) * 0.8);
  });

  it("education (while nobody studies) and transport make workers more productive", () => {
    for (const [id, min] of [["education", 0.02], ["transport", 0.02]] as const) {
      const e = economy(1, { schooling: false });
      const other = economy(1, { schooling: false });
      e.setPolicy({ [id]: usualBudgets[id] * 2 });
      // Compare the services' own contribution: investment moves productivity too.
      const factor = (x: Economy) => Array.from({ length: 72 }, () => x.services.beginMonth()).reduce((a, m) => a * m, 1);
      expect(factor(e)).toBeGreaterThan(1 + min);
      expect(factor(other)).toBe(1);
    }
  });

  it("police and courts hold back undeclared work", () => {
    const undeclared = (s: MacroSnapshot) => s.undeclaredShare;
    expect(outcome({ policing: 0.005 }, undeclared)).toBeGreaterThan(outcome({}, undeclared) * 1.2);
  });

  it("social care keeps pensioners and children out of poverty", () => {
    const poor = (s: MacroSnapshot) => s.pensionerPoverty;
    expect(outcome({ socialCare: 0 }, poor)).toBeGreaterThan(outcome({}, poor) + 0.03);
    const e = run(economy(1, {}, { socialCare: 0 }), 1);
    const family = e.households.find((h) => h.children.length > 0)!;
    expect(e.careCost(family)).toBeGreaterThan(0);
  });

  it("are explained in the story", () => {
    const e = economy(1);
    run(e, 3);
    e.setPolicy({ healthcare: 0.02 });
    e.log("Healthcare set to 2.0% of output.");
    run(e, 24);
    expect(tellStory(e).sentences.join(" ")).toMatch(/Healthcare got worse with its budget.*more people fall ill/);
  });
});

describe("switched off", () => {
  it("spends one lump sum with no effects, and picks up without a jump in productivity", () => {
    const e = economy(4, {}, { healthcare: 0.03, education: 0.02 });
    e.setSystems({ services: false });
    run(e, 12);
    const s = e.history[e.history.length - 1];
    expect(s.generalSpending).toBeGreaterThan(0);
    for (const id of serviceIds) expect(s[`${id}Spending`]).toBe(0);
    expect(e.structural.illnessRate).toBe(defaultConfig().structural.illnessRate);
    expect(e.enforcement).toBe(e.policy.enforcement);
    e.setSystems({ services: true });
    expect(e.services.beginMonth()).toBeCloseTo(1, 9);
  });
});
