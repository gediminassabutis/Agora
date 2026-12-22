import { describe, expect, it } from "vitest";
import { defaultConfig, modelModes, type PolicyConfig } from "../src/sim/config.ts";
import { Economy, type MacroSnapshot } from "../src/sim/economy.ts";
import { parties, policyPosition } from "../src/sim/politics.ts";
import { findScenario } from "../src/sim/scenarios.ts";
import { tellStory } from "../src/sim/story.ts";

function economy(seed: number, policy?: Partial<PolicyConfig>, realistic = true): Economy {
  return new Economy(defaultConfig({ structural: { ...(realistic ? modelModes.realistic : {}), seed }, policy }));
}

function avg(e: Economy, key: keyof MacroSnapshot, from: number, to: number): number {
  const h = e.history.filter((s) => s.month >= from && s.month < to);
  return h.reduce((a, s) => a + s[key], 0) / h.length;
}

/** Average of `key` from month `from` to `to` across seeds. */
function across(seeds: number[], make: (seed: number) => Economy, months: number, key: keyof MacroSnapshot, from: number): number {
  let total = 0;
  for (const seed of seeds) {
    const e = make(seed);
    for (let i = 0; i < months; i++) e.step();
    total += avg(e, key, from, months) / seeds.length;
  }
  return total;
}

describe("politics off (you decide)", () => {
  it("leaves the economy exactly as it was before politics existed", () => {
    // Same seed with and without anyone watching the polls: politics has its own dice.
    const a = economy(9, {}, false);
    const b = economy(9, { electionEvery: 36 }, false);
    for (let i = 0; i < 60; i++) {
      a.step();
      b.step();
    }
    expect(b.history.map((s) => s.realGdp)).toEqual(a.history.map((s) => s.realGdp));
    // Banks can fail on their own; nothing political may happen.
    expect(a.events.filter((ev) => !ev.text.startsWith("Bank failure: "))).toEqual([]);
    expect(a.politics.elections).toEqual([]);
  });

  it("still measures what voters think", () => {
    const e = economy(3);
    for (let i = 0; i < 24; i++) e.step();
    const s = e.history[e.history.length - 1];
    expect(s.approval).toBeGreaterThan(0.2);
    expect(s.approval).toBeLessThan(0.9);
    expect(s.fairnessShare).toBeGreaterThan(0.1);
    expect(s.fairnessShare).toBeLessThan(0.9);
  });
});

describe("new policy levers", () => {
  it("keep the books balanced", () => {
    const e = economy(4, { taxFreeAllowance: 0.4, wealthTax: 0.03, basicIncome: 0.2 });
    for (let i = 0; i < 60; i++) e.step();
    expect(Math.abs(e.cashDrift()) / Math.abs(e.government.cash)).toBeLessThan(1e-9);
  });

  it("a wealth tax collects money from the best-off savers", () => {
    const a = economy(1);
    // Identical economies until the tax starts, so the tax is the only difference.
    const b = economy(1);
    b.setPolicy({ wealthTax: 0.05 });
    a.step();
    b.step();
    expect(b.government.taxes).toBeGreaterThan(a.government.taxes);
  });

  it("a basic income narrows the income gap", () => {
    const seeds = [1, 2, 3];
    const base = across(seeds, (s) => economy(s), 60, "incomeGini", 24);
    const ubi = across(seeds, (s) => economy(s, { basicIncome: 0.2 }), 60, "incomeGini", 24);
    expect(ubi).toBeLessThan(base);
  });

  it("a tax-free allowance narrows the income gap", () => {
    const seeds = [1, 2, 3];
    const base = across(seeds, (s) => economy(s), 60, "incomeGini", 24);
    const allowance = across(seeds, (s) => economy(s, { taxFreeAllowance: 0.5, incomeTax: 0.35 }), 60, "incomeGini", 24);
    expect(allowance).toBeLessThan(base);
  });
});

describe("parties and elections", () => {
  it("places the two parties on opposite sides", () => {
    expect(policyPosition(parties.fairness.platform)).toBeLessThan(-0.3);
    expect(policyPosition(parties.enterprise.platform)).toBeGreaterThan(0.3);
  });

  it("holds elections on schedule and moves policy toward the winner's platform", () => {
    const e = economy(2);
    e.setGovernment("parties");
    const party = e.politics.incumbent as "fairness" | "enterprise";
    for (let i = 0; i < 36; i++) e.step();
    expect(e.politics.elections).toEqual([]);
    const want = parties[party].platform.corporateTax;
    // Corporate tax isn't touched by short-term reactions, so it should be most of the way there.
    expect(Math.abs(e.policy.corporateTax - want)).toBeLessThan(Math.abs(0.2 - want) * 0.2);
    for (let i = 0; i < 12; i++) e.step();
    expect(e.politics.elections.length).toBe(1);
    expect(e.events.some((x) => x.text.startsWith("Election:"))).toBe(true);
    expect(Math.abs(e.cashDrift()) / Math.abs(e.government.cash)).toBeLessThan(1e-9);
  });

  it("changes government sometimes over a long run", () => {
    let changes = 0;
    for (const seed of [1, 2, 3, 4]) {
      const e = economy(seed);
      e.setGovernment("parties");
      for (let i = 0; i < 12 * 30; i++) e.step();
      changes += e.politics.elections.filter((r) => r.winner !== r.incumbent).length;
      // ...but not at every single election.
      expect(e.politics.elections.filter((r) => r.winner === r.incumbent).length).toBeGreaterThan(0);
    }
    expect(changes).toBeGreaterThan(1);
  });

  it("hands power to the opposition if you lose an election", () => {
    // Make yourself unpopular: huge taxes, tiny state, no benefits.
    const e = economy(5, { incomeTax: 0.6, govSpendingShare: 0.05, benefitReplacement: 0 });
    e.setGovernment("youElected");
    e.politics.monthsToElection = 24;
    for (let i = 0; i < 24; i++) e.step();
    expect(e.politics.elections.length).toBe(1);
    expect(e.politics.elections[0].winner).not.toBe("you");
    expect(e.policy.government).toBe("parties");
    expect(e.events.some((x) => /you lose/.test(x.text))).toBe(true);
  });

  it("a government that controls the central bank holds rates down before elections", () => {
    const seeds = [1, 2, 3, 4, 5, 6];
    const run = (independentCentralBank: boolean) => (seed: number) => {
      const e = economy(seed, { independentCentralBank });
      e.setGovernment("parties");
      e.politics.monthsToElection = 18;
      return e;
    };
    expect(across(seeds, run(false), 18, "policyRate", 6)).toBeLessThan(across(seeds, run(true), 18, "policyRate", 6) - 0.01);
    // Cheap money now, higher prices a year or so later.
    expect(across(seeds, run(false), 30, "inflation", 12)).toBeGreaterThan(across(seeds, run(true), 30, "inflation", 12));
  });
});

describe("politics in the story and scenarios", () => {
  it("the story mentions the government and the polls", () => {
    const e = economy(2);
    e.setGovernment("parties");
    for (let i = 0; i < 30; i++) e.step();
    const text = tellStory(e).sentences.join(" ");
    expect(text).toMatch(/Party (governs|has governed)/);
    expect(text).toMatch(/election/);
  });

  it("the political scenarios run and keep the books balanced", () => {
    for (const id of ["electionCycle", "fairnessWins", "enterpriseWins"]) {
      const e = economy(3);
      for (let i = 0; i < 24; i++) e.step();
      findScenario(id)!.apply(e);
      for (let i = 0; i < 36; i++) e.step();
      expect(Math.abs(e.cashDrift()) / Math.abs(e.government.cash), id).toBeLessThan(1e-9);
      expect(e.policy.government, id).toBe("parties");
    }
  });
});
