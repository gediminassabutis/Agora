import { describe, expect, it } from "vitest";
import { defaultConfig, modelModes } from "../src/sim/config.ts";
import { countryIdeas, MAX_COUNTRIES } from "../src/sim/countries.ts";
import { Economy, type MacroSnapshot } from "../src/sim/economy.ts";
import { SCENARIO_LEAD_IN, worldScenarios } from "../src/sim/scenarios.ts";
import { tellStory } from "../src/sim/story.ts";
import { World, type WorldConfig } from "../src/sim/world.ts";
import { tellWorldStory } from "../src/sim/worldStory.ts";

const make = (seed: number, config: Partial<WorldConfig> = {}) => new World({ seed, structural: modelModes.realistic, ...config });

function run(w: World, months: number): World {
  for (let i = 0; i < months; i++) w.step();
  return w;
}

/** Average of `key` in country `c` over the last `months` months. */
function avg(w: World, c: number, key: keyof MacroSnapshot, months: number): number {
  const h = w.countries[c].economy.history.slice(-months);
  return h.reduce((a, s) => a + s[key], 0) / h.length;
}

/** Average over seeds of `key` in the two years after `act`, which happens after one normal year. */
function after(act: (w: World) => void, c: number, key: keyof MacroSnapshot): number {
  const worlds = worldsAfter(act);
  return worlds.reduce((a, w) => a + avg(w, c, key, 24) / worlds.length, 0);
}

/** One world per seed, two years after `act`. Kept, because simulating them is slow and tests only read them. */
function worldsAfter(act: (w: World) => void): World[] {
  let worlds = simulated.get(act);
  if (!worlds) {
    worlds = [1, 2, 3].map((seed) => {
      const w = run(make(seed), 12);
      act(w);
      return run(w, 24);
    });
    simulated.set(act, worlds);
  }
  return worlds;
}
const simulated = new Map<(w: World) => void, World[]>();

const nothing = () => {};

function expectBalanced(w: World): void {
  for (const { economy } of w.countries) {
    expect(Math.abs(economy.cashDrift())).toBeLessThan(1);
    for (const h of economy.households) expect(h.cash).toBeGreaterThan(-1e-6);
    for (const f of economy.firms) expect(f.inventory).toBeGreaterThan(-1e-6);
  }
}

describe("trade", () => {
  it("with closed borders, runs the home country exactly as it would alone", () => {
    const w = run(make(9, { openness: 0 }), 36);
    const alone = new Economy(defaultConfig({ structural: { ...modelModes.realistic, seed: 9 } }));
    for (let i = 0; i < 36; i++) alone.step();
    expect(w.home.history).toEqual(alone.history.map((s) => ({ ...s, currency: expect.any(Number) })));
  });

  it("is reproducible and keeps every country's books balanced", () => {
    const a = run(make(4), 36);
    const b = run(make(4), 36);
    expect(a.countries.map((c) => c.economy.history)).toEqual(b.countries.map((c) => c.economy.history));
    expectBalanced(a);
  });

  it("everything one country exports, another imports", () => {
    const w = run(make(2), 12);
    const sum = (key: "exportUnits" | "importUnits") => w.countries.reduce((a, _, i) => a + avg(w, i, key, 12), 0);
    expect(sum("exportUnits")).toBeGreaterThan(0);
    expect(sum("exportUnits")).toBeCloseTo(sum("importUnits"), 4);
  });

  it("a tariff cuts imports and raises the price level", () => {
    const tariff = (w: World) => {
      w.retaliation = false;
      w.home.setPolicy({ importTariff: 0.25 });
    };
    expect(after(tariff, 0, "importUnits")).toBeLessThan(after(nothing, 0, "importUnits") * 0.8);
    expect(after(tariff, 0, "inflation")).toBeGreaterThan(after(nothing, 0, "inflation"));
  });

  it("other governments answer a high tariff, and stop when it goes", () => {
    const w = run(make(3), 12);
    w.home.setPolicy({ importTariff: 0.25 });
    run(w, 6);
    expect(w.extraTariff[1][0]).toBeGreaterThan(0.1);
    expect(w.tariff(1, 0)).toBeCloseTo(0.25, 5);
    expect(w.tariff(1, 2)).toBeLessThan(0.1);
    expect(tellWorldStory(w).headline).toBe("Trade war");
    w.home.setPolicy({ importTariff: 0 });
    run(w, 1);
    expect(w.extraTariff[1][0]).toBe(0);
  });

  it("raising interest rates makes the currency stronger", () => {
    const hike = (w: World) => w.home.setPolicy({ taylorRule: false, fixedRate: Math.min(0.2, w.home.centralBank.rate + 0.04) });
    expect(after(hike, 0, "currency")).toBeGreaterThan(after(nothing, 0, "currency"));
  });
});

describe("unions", () => {
  const members = [0, 1, 2];

  it("drops tariffs between members and makes them trade more", () => {
    const w = run(make(5), 12);
    const twin = run(make(5), 12);
    for (const x of [w, twin]) x.home.setPolicy({ importTariff: 0.1 });
    w.createUnion({ name: "Test", members, currency: false, budget: false });
    expect(w.tariff(0, 1)).toBe(0);
    expect(w.tariff(0, 3)).toBeCloseTo(0.1, 5);
    run(w, 24);
    run(twin, 24);
    expect(w.flow(0, 1)).toBeGreaterThan(twin.flow(0, 1) * 1.2);
    expect(w.extraTariff[1][0]).toBe(0);
    expectBalanced(w);
  });

  it("a shared currency locks exchange rates and gives members one interest rate", () => {
    const w = run(make(6), 12);
    const before = w.rate(0, 1);
    const outside = w.rate(0, 3);
    w.createUnion({ name: "Test", members, currency: true, budget: false });
    run(w, 36);
    expect(w.rate(0, 1)).toBeCloseTo(before, 10);
    expect(w.rate(0, 3)).not.toBeCloseTo(outside, 4);
    const rates = w.countries.map((c) => c.economy.centralBank.rate);
    expect(rates[1]).toBe(rates[0]);
    expect(rates[2]).toBe(rates[0]);
    expect(rates[3]).not.toBe(rates[0]);

    w.leaveUnion(2);
    run(w, 6);
    expect(w.countries[2].economy.sharedRate).toBeNull();
    expect(w.countries[1].economy.centralBank.rate).toBe(w.home.centralBank.rate);
    expect(w.countries[2].economy.centralBank.rate).not.toBe(w.home.centralBank.rate);
    expectBalanced(w);
  });

  it("a shared budget moves money from the richest member to the poorest, and nothing is lost on the way", () => {
    const w = make(7);
    w.createUnion({ name: "Test", members, currency: true, budget: true });
    w.step();
    const s = w.countries.map((c) => c.economy.history[c.economy.history.length - 1]);
    // In one country's money, what members get equals what members pay.
    const net = members.map((i) => s[i].unionTransfers * s[i].nominalGdp * w.rate(0, i));
    expect(Math.abs(net.reduce((a, x) => a + x, 0))).toBeLessThan(1e-6 * Math.abs(net[1]));
    expect(s[3].unionTransfers).toBe(0);
    run(w, 24);
    expect(avg(w, 1, "unionTransfers", 24)).toBeLessThan(0);
    expect(avg(w, 2, "unionTransfers", 24)).toBeGreaterThan(0);
    expectBalanced(w);
  });

  it("keeps each country in one union, and dissolves a union left with one member", () => {
    const w = make(8);
    expect(w.createUnion({ name: "Solo", members: [1, 1], currency: false, budget: false })).toBeNull();
    const a = w.createUnion({ name: "East", members: [0, 1], currency: true, budget: false })!;
    const b = w.createUnion({ name: "East", members: [2, 3], currency: false, budget: false })!;
    expect(b.name).toBe("East 2");
    w.updateUnion(b.id, { members: [1, 2, 3] });
    expect(w.unions).toEqual([b]);
    expect(w.unionOf(0)).toBeNull();
    expect(w.unionOf(1)).toBe(b);
    expect(w.home.sharedRate).toBeNull();
    expect(w.unions.includes(a)).toBe(false);
    w.updateUnion(b.id, { name: '<img src="x">' });
    expect(b.name).not.toMatch(/[<>"&]/);
    w.dissolveUnion(b.id);
    expect(w.unions).toEqual([]);
  });

  it("a fresh world can start with unions already in place", () => {
    const w = make(3, { unions: [{ name: "Old", members: [1, 3], currency: true, budget: true }] });
    expect(w.unionOf(3)?.name).toBe("Old");
    expect(w.month).toBe(0);
    run(w, 6);
    expectBalanced(w);
  });
});

describe("adding countries", () => {
  const [elmora, farrow] = countryIdeas;

  it("joins a running world with a history as long as the others', then trades", () => {
    const w = run(make(5), 18);
    const before = w.countries.map((c) => c.economy.currency);
    const i = w.countries.length;
    const c = w.addCountry(elmora)!;
    expect(c.economy.month).toBe(w.month);
    expect(c.economy.history.map((s) => s.month)).toEqual(w.home.history.map((s) => s.month));
    // Its goods cost about what everyone else's do, and nobody's currency index jumps.
    const price = (k: number) => w.countries[k].economy.history.at(-1)!.producerPrice;
    expect((price(i) * w.rate(0, i)) / price(0)).toBeGreaterThan(0.7);
    expect((price(i) * w.rate(0, i)) / price(0)).toBeLessThan(1.4);
    run(w, 1);
    before.forEach((v, k) => expect(Math.abs(w.countries[k].economy.currency / v - 1)).toBeLessThan(0.05));
    expect(Math.abs(c.economy.currency - 1)).toBeLessThan(0.05);
    run(w, 23);
    expect(w.flow(i, 0)).toBeGreaterThan(0);
    expect(w.flow(0, i)).toBeGreaterThan(0);
    expect(avg(w, i, "unemployment", 12)).toBeLessThan(0.2);
    expect(tellWorldStory(w).sentences.join(" ")).not.toMatch(/NaN|undefined/);
    expectBalanced(w);
  });

  it("can join a union, and leaves cleanly, with the others keeping their places", () => {
    const w = run(make(6), 6);
    const a = w.countries.length;
    w.addCountry(elmora);
    const last = w.addCountry(farrow)!;
    w.createUnion({ name: "Old", members: [0, a], currency: true, budget: true });
    const u = w.createUnion({ name: "New", members: [1, a, a + 1], currency: true, budget: true })!;
    run(w, 6);
    const flow = w.flow(a + 1, 0);
    const rate = w.rate(0, a + 1);
    expect(w.removeCountry(a)).toBe(true);
    expect(w.countries[a]).toBe(last);
    expect(last.slot).toBe(a + 1);
    expect(u.members).toEqual([1, a]);
    expect(w.flow(a, 0)).toBe(flow);
    expect(w.rate(0, a)).toBe(rate);
    run(w, 12);
    expect(w.countries[a].economy.centralBank.rate).toBe(w.countries[1].economy.centralBank.rate);
    expectBalanced(w);
    // The free place is used again.
    expect(w.addCountry(elmora)!.slot).toBe(a);
  });

  it("keeps the usual countries, stops when full and starts a fresh world with the added ones", () => {
    const w = make(3);
    expect(w.removeCountry(0)).toBe(false);
    expect(w.removeCountry(9)).toBe(false);
    for (const idea of countryIdeas) expect(w.addCountry(idea)).not.toBeNull();
    expect(w.countries).toHaveLength(MAX_COUNTRIES);
    expect(w.addCountry(elmora)).toBeNull();
    const fresh = make(3, { added: w.added });
    expect(fresh.countries.map((c) => c.def)).toEqual(w.countries.map((c) => c.def));
    run(fresh, 24);
    expectBalanced(fresh);
  });

  it("tidies up odd names and numbers", () => {
    const w = make(3);
    const c = w.addCountry({ name: ' <b>"Arcadia",', households: 1e9, productivity: NaN, progress: -1, party: "pirates" as never })!;
    expect(c.def.name).not.toMatch(/[<>"&,]/);
    expect(c.def).toMatchObject({ households: 1500, productivity: 1, progress: 0.5, party: null });
    expect(w.addCountry({ ...elmora, name: "arcadia" })!.def.name).toBe("arcadia 2");
    expect(w.addCountry({ ...elmora, name: "  " })!.def.name).toBe("Newland");
    run(w, 3);
    expectBalanced(w);
  });
});

describe("world scenarios", () => {
  it("each runs, tells a story and keeps the books balanced", () => {
    for (const sc of worldScenarios) {
      const w = run(make(5), SCENARIO_LEAD_IN);
      sc.apply(w);
      expect(w.home.events.some((e) => e.text.startsWith("Scenario started"))).toBe(true);
      run(w, 24);
      expect(tellStory(w.home).sentences.length).toBeGreaterThan(2);
      expect(tellWorldStory(w).sentences.join(" ")).not.toMatch(/NaN|undefined/);
      expectBalanced(w);
    }
  });

  it("a crisis abroad hurts the countries it hits", () => {
    const crisis = worldScenarios.find((s) => s.id === "crisisAbroad")!;
    expect(after((w) => crisis.apply(w), 1, "unemployment")).toBeGreaterThan(after(nothing, 1, "unemployment"));
  });
});
