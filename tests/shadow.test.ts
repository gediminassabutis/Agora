import { describe, expect, it } from "vitest";
import { defaultConfig, modelModes, type PolicyConfig } from "../src/sim/config.ts";
import { Economy, type MacroSnapshot } from "../src/sim/economy.ts";
import { findScenario } from "../src/sim/scenarios.ts";
import { smugglingAttempts } from "../src/sim/shadow.ts";
import { tellStory } from "../src/sim/story.ts";
import { World } from "../src/sim/world.ts";

const make = (seed: number, policy?: Partial<PolicyConfig>) =>
  new Economy(defaultConfig({ structural: { ...modelModes.realistic, seed }, policy }));

function run<T extends { step(): unknown }>(x: T, months: number): T {
  for (let i = 0; i < months; i++) x.step();
  return x;
}

function avg(e: Economy, key: keyof MacroSnapshot, months: number): number {
  return e.history.slice(-months).reduce((a, s) => a + s[key], 0) / months;
}

/** Average of `key` in months 25 to 48 after setting `policy`, over a few seeds. */
function after(policy: Partial<PolicyConfig>, key: keyof MacroSnapshot): number {
  const seeds = [1, 2, 3];
  return seeds.reduce((a, seed) => {
    const e = make(seed);
    e.setPolicy(policy);
    return a + avg(run(e, 48), key, 24) / seeds.length;
  }, 0);
}

function expectBalanced(e: Economy): void {
  expect(Math.abs(e.cashDrift()) / Math.abs(e.government.cash)).toBeLessThan(1e-9);
  for (const h of e.households) expect(h.cash).toBeGreaterThan(-1e-6);
}

describe("undeclared work", () => {
  const usual = after({}, "undeclaredShare");

  it("is a small part of the economy at the default settings", () => {
    expect(usual).toBeGreaterThan(0.02);
    expect(usual).toBeLessThan(0.08);
  });

  it("grows with taxes and shrinks with enforcement", () => {
    expect(after({ incomeTax: 0.5 }, "undeclaredShare")).toBeGreaterThan(usual * 1.3);
    expect(after({ enforcement: 0 }, "undeclaredShare")).toBeGreaterThan(usual * 3);
    expect(after({ enforcement: 1 }, "undeclaredShare")).toBeLessThan(usual * 0.5);
  });

  it("disappears when there is no tax to dodge", () => {
    const e = make(1);
    e.setPolicy({ incomeTax: 0, corporateTax: 0 });
    expect(avg(run(e, 72), "undeclaredShare", 1)).toBeLessThan(0.002);
  });

  it("leaves the worker better off and the government worse off", () => {
    const e = make(2, { incomeTax: 0.3 });
    const f = e.firms.find((x) => x.workers.length > 0)!;
    const h = e.households[f.workers[0]];
    f.cash = 1e6;
    // Now and then the pair rethinks; try again until this month's pay went the way asked for.
    const pay = (undeclared: boolean) => {
      for (;;) {
        h.undeclared = undeclared;
        const result = e.shadow.payWorker(f, h, 1000, 0);
        if (h.undeclared === undeclared) return result;
      }
    };
    const declared = pay(false);
    const hidden = pay(true);
    expect(hidden.paid).toBeLessThan(declared.paid);
    expect(hidden.paid - hidden.tax).toBeGreaterThan(declared.paid - declared.tax);
    expect(hidden.tax).toBe(0);
    expect(declared.tax).toBeCloseTo(300, 6);
  });

  it("firms that are caught pay a fine and go straight for a while", () => {
    const e = make(3, { enforcement: 1, incomeTax: 0.5 });
    let caught = null;
    for (let i = 0; i < 120 && !caught; i++) {
      const s = e.step();
      caught = e.firms.find((f) => e.shadow.monthsCareful(f) === 24) ?? null; // caught this very month
      if (caught) expect(s.fines).toBeGreaterThan(0);
    }
    expect(caught).not.toBeNull();
    e.step();
    expect(caught!.workers.some((id) => e.households[id].undeclared)).toBe(false);
  });

  it("nobody works off the books without a job", () => {
    const e = run(make(4, { enforcement: 0 }), 36);
    for (const h of e.households) if (h.employer === null) expect(h.undeclared).toBe(false);
  });
});

describe("smuggling", () => {
  const world = (tariff: number, enforcement: number) => {
    const w = new World({ seed: 2, structural: modelModes.realistic });
    w.home.setPolicy({ importTariff: tariff, enforcement });
    return run(w, 24);
  };
  const share = (w: World) => avg(w.home, "smuggledUnits", 12) / avg(w.home, "importUnits", 12);

  it("needs a tariff, grows with it and shrinks with enforcement", () => {
    expect(smugglingAttempts(0, 0)).toBe(0);
    const none = world(0, 0);
    const normal = world(0.25, 0.5);
    const lax = world(0.25, 0);
    const strict = world(0.25, 1);
    expect(share(none)).toBe(0);
    expect(share(normal)).toBeGreaterThan(0.1);
    expect(share(lax)).toBeGreaterThan(share(normal));
    expect(share(strict)).toBeLessThan(share(normal));
    expect(smugglingAttempts(0.4, 0.5)).toBeGreaterThan(smugglingAttempts(0.1, 0.5));
    for (const w of [none, normal, lax, strict]) for (const c of w.countries) expectBalanced(c.economy);
    expect(tellStory(lax.home).sentences.join(" ")).toMatch(/smuggled in/);
  });
});

describe("the shadow economy as a whole", () => {
  it("keeps the books balanced through the scenario, which it explains", () => {
    const e = run(make(5), 24);
    findScenario("taxDodging")!.apply(e);
    run(e, 36);
    expectBalanced(e);
    const text = tellStory(e).sentences.join(" ");
    expect(text).toMatch(/More people are paid off the books/);
    expect(text).not.toMatch(/NaN|undefined/);
  });

  it("can be switched off and on again mid-run", () => {
    const e = run(make(6), 12);
    e.setSystems({ shadow: false });
    run(e, 12);
    const s = e.history[e.history.length - 1];
    expect([s.undeclaredShare, s.shadowShare, s.taxGap, s.fines]).toEqual([0, 0, 0, 0]);
    e.setSystems({ shadow: true });
    run(e, 24);
    expect(avg(e, "undeclaredShare", 1)).toBeGreaterThan(0);
    expectBalanced(e);
  });
});
