import { describe, expect, it } from "vitest";
import { defaultConfig, type ModelMode, modelModes } from "../src/sim/config.ts";
import { Economy, type MacroSnapshot } from "../src/sim/economy.ts";
import { findScenario, SCENARIO_LEAD_IN, scenarios } from "../src/sim/scenarios.ts";
import { tellStory } from "../src/sim/story.ts";

function fresh(seed: number): Economy {
  const e = new Economy(defaultConfig({ structural: { seed } }));
  for (let i = 0; i < SCENARIO_LEAD_IN; i++) e.step();
  return e;
}

function avgAfter(e: Economy, key: keyof MacroSnapshot, from: number, to: number): number {
  const h = e.history.filter((s) => s.month >= from && s.month < to);
  return h.reduce((a, s) => a + s[key], 0) / h.length;
}

/** Average of `key` 12..36 months after a scenario starts, across seeds, with and without it. */
function effect(id: string, key: keyof MacroSnapshot): { base: number; scenario: number } {
  let base = 0;
  let scenario = 0;
  const seeds = [1, 2, 3];
  for (const seed of seeds) {
    for (const on of [false, true]) {
      const e = fresh(seed);
      if (on) findScenario(id)!.apply(e);
      for (let i = 0; i < 36; i++) e.step();
      const v = avgAfter(e, key, SCENARIO_LEAD_IN + 12, SCENARIO_LEAD_IN + 36) / seeds.length;
      if (on) scenario += v;
      else base += v;
    }
  }
  return { base, scenario };
}

describe("scenarios", () => {
  it("each logs what it did and keeps the books balanced", () => {
    for (const sc of scenarios) {
      const e = fresh(5);
      const before = e.events.length;
      sc.apply(e);
      expect(e.events.length, sc.id).toBeGreaterThan(before);
      expect(e.events[e.events.length - 1].text, sc.id).toMatch(/^Scenario started: /);
      for (let i = 0; i < 24; i++) e.step();
      expect(Math.abs(e.cashDrift()) / Math.abs(e.government.cash), sc.id).toBeLessThan(1e-9);
    }
  });

  it("recession raises unemployment", () => {
    const { base, scenario } = effect("recession", "unemployment");
    expect(scenario).toBeGreaterThan(base + 0.02);
  });

  it("interest rate hike raises the rate and lowers inflation", () => {
    const rate = effect("rateHike", "policyRate");
    const infl = effect("rateHike", "inflation");
    expect(rate.scenario).toBeGreaterThan(rate.base + 0.02);
    expect(infl.scenario).toBeLessThan(infl.base);
  });

  it("stimulus lowers unemployment and raises debt", () => {
    expect(effect("stimulus", "unemployment").scenario).toBeLessThan(effect("stimulus", "unemployment").base);
    const debt = effect("stimulus", "debtToGdp");
    expect(debt.scenario).toBeGreaterThan(debt.base);
  });
});

describe("story", () => {
  it("looks back a year when nothing has changed", () => {
    const e = fresh(3);
    const s = tellStory(e);
    expect(s.period).toBe("Over the last 12 months");
    expect(s.sentences.length).toBeGreaterThanOrEqual(3);
  });

  it("says nothing has happened yet right after a change", () => {
    const e = fresh(3);
    findScenario("recession")!.apply(e);
    const s = tellStory(e);
    expect(s.sentences.join(" ")).toMatch(/no time has passed/);
  });

  it("explains a recession as job losses from weaker sales", () => {
    const e = fresh(2);
    findScenario("recession")!.apply(e);
    for (let i = 0; i < 12; i++) e.step();
    const s = tellStory(e);
    const text = s.sentences.join(" ");
    expect(s.period).toBe("Since: Recession (12 months ago)");
    expect(s.tone === "bad" || s.tone === "mixed").toBe(true);
    expect(text).toMatch(/Unemployment (rose|shot up)/);
    expect(text).toMatch(/laid people off/);
  });

  it("blames an energy crisis's inflation on costs", () => {
    const e = fresh(2);
    findScenario("energyCrisis")!.apply(e);
    for (let i = 0; i < 18; i++) e.step();
    const text = tellStory(e).sentences.join(" ");
    expect(text).toMatch(/Prices (are rising|jumped)/);
    expect(text).toMatch(/passed the extra cost on/);
  });
});

describe("realistic mode", () => {
  /** Peak rise in 3-month unemployment and peak 3-month inflation in the 3 years after a scenario. */
  function peaks(mode: ModelMode, id: string): { du: number; inflation: number } {
    const seeds = [42, 1, 2, 3];
    let du = 0;
    let inflation = 0;
    for (const seed of seeds) {
      const e = new Economy(defaultConfig({ structural: { ...modelModes[mode], seed } }));
      for (let i = 0; i < SCENARIO_LEAD_IN; i++) e.step();
      const avg = (key: "unemployment" | "inflation") => avgAfter(e, key, e.month - 3, e.month);
      const u0 = avg("unemployment");
      findScenario(id)!.apply(e);
      let pu = 0;
      let pi = -1;
      for (let i = 0; i < 36; i++) {
        e.step();
        pu = Math.max(pu, avg("unemployment"));
        pi = Math.max(pi, avg("inflation"));
      }
      du += (pu - u0) / seeds.length;
      inflation += pi / seeds.length;
    }
    return { du, inflation };
  }

  it("leaves the dramatic model exactly as it was", () => {
    expect(modelModes.dramatic).toEqual({});
  });

  it("makes a recession and an energy crisis much milder", () => {
    const recD = peaks("dramatic", "recession");
    const recR = peaks("realistic", "recession");
    expect(recR.du).toBeLessThan(recD.du * 0.75);
    const enD = peaks("dramatic", "energyCrisis");
    const enR = peaks("realistic", "energyCrisis");
    expect(enR.du).toBeLessThan(enD.du * 0.6);
    expect(enR.inflation).toBeLessThan(0.16);
    expect(enR.inflation).toBeLessThan(enD.inflation * 0.75);
  });

  it("still moves things the right way", () => {
    const base = (seed: number) => new Economy(defaultConfig({ structural: { ...modelModes.realistic, seed } }));
    let uBase = 0;
    let uRec = 0;
    let piBase = 0;
    let piHike = 0;
    for (const seed of [1, 2, 3]) {
      for (const id of [null, "recession", "rateHike"]) {
        const e = base(seed);
        for (let i = 0; i < SCENARIO_LEAD_IN; i++) e.step();
        if (id) findScenario(id)!.apply(e);
        for (let i = 0; i < 36; i++) e.step();
        const u = avgAfter(e, "unemployment", SCENARIO_LEAD_IN + 6, SCENARIO_LEAD_IN + 24);
        const pi = avgAfter(e, "inflation", SCENARIO_LEAD_IN + 12, SCENARIO_LEAD_IN + 36);
        if (id === null) {
          uBase += u;
          piBase += pi;
        } else if (id === "recession") uRec += u;
        else piHike += pi;
      }
    }
    expect(uRec).toBeGreaterThan(uBase);
    expect(piHike).toBeLessThan(piBase);
  });

  it("describes shocks at their reduced size", () => {
    const e = new Economy(defaultConfig({ structural: { ...modelModes.realistic, seed: 1 } }));
    e.applyShock("supplyShock");
    expect(e.events[e.events.length - 1].text).toMatch(/−6%/);
    expect(findScenario("energyCrisis")!.intro(e.structural.shockScale)).toMatch(/6% less productive/);
  });
});
