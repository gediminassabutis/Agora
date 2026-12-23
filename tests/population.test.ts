import { describe, expect, it } from "vitest";
import { defaultConfig, modelModes } from "../src/sim/config.ts";
import { Economy } from "../src/sim/economy.ts";
import { ADULT_AGE, isRetired } from "../src/sim/people.ts";
import { tellStory } from "../src/sim/story.ts";
import { World } from "../src/sim/world.ts";

function economy(seed: number, childrenPerCouple = 2): Economy {
  return new Economy(defaultConfig({ structural: { ...modelModes.realistic, seed }, policy: { childrenPerCouple } }));
}

function run(e: Economy, months: number): Economy {
  for (let i = 0; i < months; i++) e.step();
  return e;
}

function expectConsistent(e: Economy): void {
  expect(e.households.reduce((a, h) => a + h.ownership, 0)).toBeCloseTo(1, 9);
  expect(Math.abs(e.cashDrift()) / Math.abs(e.government.cash)).toBeLessThan(1e-9);
  expect(new Set(e.households.map((h) => h.id)).size).toBe(e.households.length);
  for (const h of e.households) {
    expect(e.householdById(h.id)).toBe(h);
    expect(h.cash).toBeGreaterThan(-1e-6);
    if (h.employer !== null) expect(e.firms[h.employer].workers).toContain(h.id);
  }
  for (const f of e.firms) {
    for (const id of f.workers) expect(e.household(id).employer).toBe(f.id);
    expect(f.labour).toBeCloseTo(f.workers.reduce((a, id) => a + e.household(id).skill, 0), 6);
  }
}

describe("births and deaths", () => {
  it("account for every change in the number of people", () => {
    const e = economy(1);
    for (let i = 0; i < 240; i++) {
      const before = e.households.length + e.households.reduce((a, h) => a + h.children.length, 0);
      const s = e.step();
      expect(s.adults + s.children).toBe(before + s.births - s.deaths);
      expect(s.adults).toBe(e.households.length);
    }
    expectConsistent(e);
  });

  it("make up for each other at two children per couple", () => {
    for (const seed of [1, 2, 3]) {
      const e = economy(seed);
      const start = e.households.length;
      run(e, 480);
      expect(e.households.length / start).toBeGreaterThan(0.85);
      expect(e.households.length / start).toBeLessThan(1.15);
    }
  });

  it("few children shrink and age the country, many make it grow and younger", () => {
    const [few, many] = [1, 3].map((n) => run(economy(2, n), 480));
    for (const e of [few, many]) expectConsistent(e);
    expect(few.households.length).toBeLessThan(750);
    expect(many.households.length).toBeGreaterThan(1300);
    const [a, b] = [few, many].map((e) => e.history[e.history.length - 1].retiredShare);
    expect(a).toBeGreaterThan(b + 0.08);
    // More people make more.
    const output = (e: Economy) => e.history.slice(-12).reduce((t, s) => t + s.realGdp, 0);
    expect(output(many)).toBeGreaterThan(1.3 * output(few));
  });

  it("never empty a country, however few children are born", () => {
    const e = run(economy(3, 0), 1200);
    expect(e.households.length).toBe(200);
    expect(e.history.every((s) => Object.values(s).every(Number.isFinite))).toBe(true);
    expectConsistent(e);
  });

  it("send children out to work at 18", () => {
    const e = economy(4);
    const parent = e.households.find((h) => h.age > 30 * 12 && h.age < 35 * 12)!;
    parent.children = [18 * 12 - 1];
    const known = new Set(e.households.map((h) => h.id));
    e.step();
    const child = e.households.find((h) => h.parent === parent.id && !known.has(h.id))!;
    expect(child.age).toBe(18 * 12);
    expect(child.ownership).toBe(0);
    for (let i = 0; i < 24 && child.employer === null; i++) e.step();
    expect(child.employer).not.toBeNull();
  });
});

describe("when someone dies", () => {
  /** Step until this household dies, which takes a few months at 130. Runs `before` at the start of each. */
  function die(e: Economy, id: number, before = () => {}): void {
    e.household(id).age = 130 * 12;
    for (let i = 0; i < 200; i++) {
      before();
      e.beginMonth();
      if (!e.householdById(id)) return;
      e.shopping();
      e.governmentShopping();
      e.investing();
      e.closeMonth();
    }
    throw new Error("Still alive.");
  }

  it("their grown-up children share the savings and shares", () => {
    const e = economy(5);
    const old = e.households.find((h) => isRetired(h, e.structural) && h.loan === 0 && h.children.length === 0)!;
    const heirs = e.households.filter((h) => h !== old && h.age < 40 * 12).slice(0, 2);
    for (const h of heirs) h.parent = old.id;
    let shares: number[] = [];
    die(e, old.id, () => (shares = heirs.map((h) => h.ownership)));
    heirs.forEach((h, i) => expect(h.ownership).toBeCloseTo(shares[i] + old.ownership / 2, 12));
    expect(old.cash).toBeCloseTo(0, 9);
    expect(e.obituaries.get(old.id)).toMatchObject({ heirs: heirs.map((h) => h.id) });
  });

  it("their children find a new family", () => {
    const e = economy(6);
    const h = e.households.find((x) => x.children.length === 0 && x.age > 25 * 12)!;
    h.children = [5 * 12 + 0.5];
    die(e, h.id);
    const family = e.households.filter((x) => x.children.some((c) => c % 1 === 0.5));
    expect(family).toHaveLength(1);
    expect(e.obituaries.get(h.id)!.heirs).toEqual([family[0].id]);
  });
});

describe("the rest of the model", () => {
  it("keeps the number of people fixed once switched off, with young heirs", () => {
    const e = run(economy(7), 12);
    e.setSystems({ population: false });
    const n = e.households.length;
    run(e, 60);
    expect(e.households.length).toBe(n);
    expect(e.households.some((h) => h.age >= ADULT_AGE * 12 && h.age < (ADULT_AGE + 5) * 12)).toBe(true);
  });

  it("tells the story of a shrinking population, and leaves it out when switched off", () => {
    const e = run(economy(8), 1);
    e.setPolicy({ childrenPerCouple: 0 });
    e.log("Children per couple set to 0.0.");
    run(e, 48);
    expect(tellStory(e).sentences.join(" ")).toMatch(/The population shrank by/);
    e.setSystems({ population: false });
    e.events = [];
    expect(tellStory(e).sentences.join(" ")).not.toMatch(/population/);
  });

  it("runs a world whose countries change size, with a shared budget", () => {
    const w = new World({ seed: 9, structural: modelModes.realistic });
    w.createUnion({ name: "Test Union", members: [0, 1], currency: true, budget: true });
    w.home.setPolicy({ childrenPerCouple: 3 });
    w.countries[1].economy.setPolicy({ childrenPerCouple: 1 });
    for (let i = 0; i < 120; i++) w.step();
    for (const { economy } of w.countries) expectConsistent(economy);
    const growth = w.countries.slice(0, 2).map(({ economy: { history } }) => {
      const [first, last] = [history.find((s) => s.month === 0)!, history[history.length - 1]];
      return (last.adults + last.children) / (first.adults + first.children);
    });
    expect(growth[0]).toBeGreaterThan(1.03);
    expect(growth[1]).toBeLessThan(0.97);
  });
});
