import { describe, expect, it } from "vitest";
import { defaultConfig, modelModes } from "../src/sim/config.ts";
import { Economy } from "../src/sim/economy.ts";
import { tellStory } from "../src/sim/story.ts";
import { allSystems, systemDefs, type Systems } from "../src/sim/systems.ts";
import { World, type WorldConfig } from "../src/sim/world.ts";

const structural = modelModes.realistic;
const alone = (seed: number, systems?: Partial<Systems>) =>
  new Economy(defaultConfig({ structural: { ...structural, seed }, systems }));
const world = (seed: number, config: Partial<WorldConfig> = {}) => new World({ seed, structural, ...config });

function run<T extends { step(): unknown }>(x: T, months: number): T {
  for (let i = 0; i < months; i++) x.step();
  return x;
}

function expectBalanced(e: Economy): void {
  expect(Math.abs(e.cashDrift()) / Math.abs(e.government.cash)).toBeLessThan(1e-9);
  for (const h of e.households) expect(h.cash).toBeGreaterThan(-1e-6);
  for (const b of e.banking.banks) {
    expect(b.firmLoans).toBeCloseTo(e.firms.filter((f) => f.bank === b.id).reduce((a, f) => a + f.loan, 0), 2);
    expect(b.householdLoans).toBeCloseTo(e.households.filter((h) => h.bank === b.id).reduce((a, h) => a + h.loan, 0), 2);
  }
}

describe("switching systems", () => {
  for (const { id, name } of systemDefs) {
    it(`${name}: keeps the books balanced when switched off and on again mid-run`, () => {
      const w = run(world(3), 6);
      for (const on of [false, true]) {
        w.setSystems({ [id]: on });
        for (const { economy } of w.countries) {
          expect(economy.systems[id]).toBe(on);
          expectBalanced(economy);
        }
        run(w, 12);
        for (const { economy } of w.countries) expectBalanced(economy);
      }
      expect(w.home.events.map((e) => e.text)).toContain(`${name} switched on.`);
    });
  }

  it("does nothing when nothing changes", () => {
    const e = run(alone(1), 3);
    e.setSystems(allSystems(true));
    expect(e.events).toEqual([]);
  });

  it("runs a stable economy with everything switched off", () => {
    const seeds = [1, 2, 3];
    const jobless = seeds.map((seed) => {
      const e = run(alone(seed, allSystems(false)), 60);
      expectBalanced(e);
      return e.history.slice(-60).reduce((a, s) => a + s.unemployment, 0) / 60;
    });
    const mean = jobless.reduce((a, x) => a + x, 0) / seeds.length;
    expect(mean).toBeGreaterThan(0.01);
    expect(mean).toBeLessThan(0.12);
  });
});

describe("other countries off", () => {
  it("runs home exactly as a single closed economy would", () => {
    const w = run(world(9, { systems: { countries: false } }), 24);
    const e = run(alone(9), 24);
    expect(w.home.history).toEqual(e.history.map((s) => ({ ...s, currency: expect.any(Number) })));
  });

  it("stops trade and pauses unions, then brings both back", () => {
    const w = world(4);
    w.createUnion({ name: "Test Union", members: [0, 1], currency: true, budget: true });
    run(w, 6);
    expect(w.home.sharedRate).not.toBeNull();
    w.setSystems({ countries: false });
    run(w, 1);
    let s = w.home.history[w.home.history.length - 1];
    expect([s.exports, s.imports, s.unionTransfers]).toEqual([0, 0, 0]);
    expect(w.home.sharedRate).toBeNull();
    w.setSystems({ countries: true });
    run(w, 6);
    s = w.home.history[w.home.history.length - 1];
    expect(s.importUnits).toBeGreaterThan(0);
    expect(s.unionTransfers).not.toBe(0);
    expect(w.home.sharedRate).not.toBeNull();
  });
});

describe("politics off", () => {
  it("holds no elections and leaves policy alone, then carries on where it stopped", () => {
    const e = alone(5);
    e.setGovernment("parties", "fairness");
    run(e, 6);
    e.setSystems({ politics: false });
    const policy = { ...e.policy };
    const clock = e.politics.monthsToElection;
    run(e, 60);
    expect(e.policy).toEqual(policy);
    expect(e.partyGoverns).toBe(false);
    expect(e.politics.elections).toEqual([]);
    expect(e.politics.holdElection(e)).toBeNull();
    expect(tellStory(e).sentences.join(" ")).not.toMatch(/Party|election|vote/i);
    e.setSystems({ politics: true });
    run(e, 1);
    expect(e.partyGoverns).toBe(true);
    expect(e.politics.incumbent).toBe("fairness");
    expect(e.politics.monthsToElection).toBe(clock - 1);
  });
});

describe("competing banks off", () => {
  it("leaves one bank with everyone's loans and all the capital, and splits it up again", () => {
    const e = run(alone(6), 24);
    const { loanBook, equity } = e.banking;
    e.setSystems({ banks: false });
    expect(e.banking.banks).toHaveLength(1);
    expect(e.banking.loanBook).toBeCloseTo(loanBook, 2);
    expect(e.banking.equity).toBeCloseTo(equity, 2);
    run(e, 24);
    expect(e.banking.banks).toHaveLength(1);
    const before = e.banking.equity;
    e.setSystems({ banks: true });
    expect(e.banking.banks).toHaveLength(5);
    expect(e.banking.equity).toBeCloseTo(before, 2);
    for (const b of e.banking.banks) expect(e.households.some((h) => h.bank === b.id)).toBe(true);
  });
});

describe("household loans off", () => {
  it("lends households nothing new, while old loans are paid off", () => {
    const never = run(alone(7, { householdLoans: false }), 24);
    expect(never.history.every((s) => s.householdLoans === 0)).toBe(true);
    const e = run(alone(7), 24);
    const owed = e.banking.householdLoans;
    expect(owed).toBeGreaterThan(0);
    e.setSystems({ householdLoans: false });
    run(e, 24);
    expect(e.banking.householdLoans).toBeLessThan(owed * 0.7);
  });
});
