import { describe, expect, it } from "vitest";
import { defaultConfig, type PolicyConfig } from "../src/sim/config.ts";
import { Economy, type MacroSnapshot, type ShockKind } from "../src/sim/economy.ts";

function run(months: number, seed = 7, policy?: Partial<PolicyConfig>): Economy {
  const e = new Economy(defaultConfig({ structural: { seed }, policy }));
  for (let i = 0; i < months; i++) e.step();
  return e;
}

function mean(h: MacroSnapshot[], key: keyof MacroSnapshot): number {
  return h.reduce((a, s) => a + (s[key] as number), 0) / h.length;
}

/** Average of `key` over months 120..120+window across several seeds, after `act` at month 120. */
function scenario(act: (e: Economy) => void, key: keyof MacroSnapshot, window = 36): number {
  const seeds = [1, 2, 3, 4, 5, 6];
  let total = 0;
  for (const seed of seeds) {
    const e = run(120, seed);
    act(e);
    for (let i = 0; i < window; i++) e.step();
    total += mean(e.history.slice(-window), key);
  }
  return total / seeds.length;
}

describe("accounting", () => {
  it("never creates or destroys money (stock-flow consistency)", () => {
    const e = run(120);
    const shocks: ShockKind[] = ["helicopterMoney", "creditCrunch", "supplyShock", "confidenceCrash"];
    for (const s of shocks) {
      e.applyShock(s);
      for (let i = 0; i < 24; i++) e.step();
    }
    const scale = Math.abs(e.government.cash);
    expect(Math.abs(e.cashDrift()) / scale).toBeLessThan(1e-9);
  });

  it("keeps the bank's loan book equal to what firms owe", () => {
    const e = run(180);
    const owed = e.firms.reduce((a, f) => a + f.loan, 0);
    expect(e.bank.loanBook).toBeCloseTo(owed, 3);
  });

  it("keeps employment records consistent between households and firms", () => {
    const e = run(120);
    for (const f of e.firms) {
      for (const id of f.workers) expect(e.households[id].employer).toBe(f.id);
      const labour = f.workers.reduce((a, id) => a + e.households[id].skill, 0);
      expect(f.labour).toBeCloseTo(labour, 6);
    }
    const employed = e.households.filter((h) => h.employer !== null).length;
    expect(employed).toBe(e.firms.reduce((a, f) => a + f.workers.length, 0));
  });
});

describe("reproducibility", () => {
  it("gives identical histories for the same seed", () => {
    const a = run(60, 11);
    const b = run(60, 11);
    expect(a.history).toEqual(b.history);
  });

  it("gives different histories for different seeds", () => {
    expect(run(36, 1).history.at(-1)!.realGdp).not.toBe(run(36, 2).history.at(-1)!.realGdp);
  });
});

describe("macro behaviour emerges in a plausible range", () => {
  const e = run(25 * 12, 3);
  const late = e.history.slice(60);

  it("produces only finite numbers", () => {
    for (const s of e.history) for (const v of Object.values(s)) expect(Number.isFinite(v)).toBe(true);
  });

  it("keeps average unemployment and inflation realistic", () => {
    expect(mean(late, "unemployment")).toBeGreaterThan(0.01);
    expect(mean(late, "unemployment")).toBeLessThan(0.15);
    expect(mean(late, "inflation")).toBeGreaterThan(-0.03);
    expect(mean(late, "inflation")).toBeLessThan(0.08);
  });

  it("respects the zero lower bound", () => {
    for (const s of e.history) expect(s.policyRate).toBeGreaterThanOrEqual(0);
  });

  it("grows real output over time through productivity", () => {
    const first = mean(e.history.slice(12, 48), "realGdp");
    const last = mean(e.history.slice(-36), "realGdp");
    expect(last).toBeGreaterThan(first);
  });
});

describe("policy and shocks move the economy the right way", () => {
  const baselineU = scenario(() => {}, "unemployment");
  const baselinePi = scenario(() => {}, "inflation");

  it("tight money raises unemployment and lowers inflation", () => {
    const tight = (e: Economy) => e.setPolicy({ taylorRule: false, fixedRate: 0.08 });
    expect(scenario(tight, "unemployment")).toBeGreaterThan(baselineU);
    expect(scenario(tight, "inflation")).toBeLessThan(baselinePi);
  });

  it("a confidence crash raises unemployment", () => {
    expect(scenario((e) => e.applyShock("confidenceCrash"), "unemployment")).toBeGreaterThan(baselineU + 0.02);
  });

  it("a supply shock raises inflation", () => {
    expect(scenario((e) => e.applyShock("supplyShock"), "inflation")).toBeGreaterThan(baselinePi + 0.02);
  });

  it("more government spending lowers unemployment", () => {
    expect(scenario((e) => e.setPolicy({ govSpendingShare: 0.3 }), "unemployment")).toBeLessThan(baselineU);
  });
});
