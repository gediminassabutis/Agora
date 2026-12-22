import { describe, expect, it } from "vitest";
import { defaultConfig } from "../src/sim/config.ts";
import { Economy } from "../src/sim/economy.ts";

function small(seed = 3, burnInMonths = 24): Economy {
  return new Economy(defaultConfig({ structural: { seed, households: 300, firms: 20, burnInMonths } }));
}

const labourOf = (e: Economy, gen: number) => {
  const f = e.firmByGeneration(gen)!;
  return f.workers.reduce((a, id) => a + e.households[id].skill, 0);
};

describe("inspector edits", () => {
  it("keeps the books balanced through grants, levies and loan forgiveness", () => {
    const e = small();
    const h = e.households[0];
    const f = e.firms[0];
    const before = h.cash;
    expect(e.grant({ kind: "household", id: 0 }, 5000)).toBeCloseTo(5000);
    expect(h.cash).toBeCloseTo(before + 5000);
    // A levy can't take more than the agent has.
    const taken = e.grant({ kind: "household", id: 0 }, -1e12);
    expect(-taken).toBeCloseTo(before + 5000);
    expect(h.cash).toBeCloseTo(0);
    e.grant({ kind: "firm", generation: f.generation }, 10000);
    f.loan = 0; // forgiving nothing is a no-op
    e.forgiveLoan(f.generation);
    for (let i = 0; i < 24; i++) e.step();
    const indebted = e.firms.find((x) => x.loan > 0);
    if (indebted) {
      const book = e.banking.loanBook;
      const loan = indebted.loan;
      e.forgiveLoan(indebted.generation);
      expect(indebted.loan).toBe(0);
      expect(e.banking.loanBook).toBeCloseTo(book - loan);
    }
    for (let i = 0; i < 12; i++) e.step();
    expect(Math.abs(e.cashDrift())).toBeLessThan(1e-3);
  });

  it("keeps a firm's labour equal to its workers' skill when a worker's skill changes", () => {
    const e = small();
    const h = e.households.find((x) => x.employer !== null)!;
    const gen = e.firms[h.employer!].generation;
    e.editHousehold(h.id, { skill: h.skill * 2 });
    expect(e.firmByGeneration(gen)!.labour).toBeCloseTo(labourOf(e, gen));
    expect(e.events.at(-1)!.text).toMatch(/skill/);
  });

  it("a household that stops working leaves its job and stays out", () => {
    const e = small();
    const h = e.households.find((x) => x.employer !== null)!;
    e.editHousehold(h.id, { seeksWork: false });
    expect(h.employer).toBeNull();
    for (let i = 0; i < 12; i++) e.step();
    expect(h.employer).toBeNull();
    e.editHousehold(h.id, { seeksWork: true });
    for (let i = 0; i < 24 && h.employer === null; i++) e.step();
    expect(h.employer).not.toBeNull();
  });

  it("quitting a job frees the household", () => {
    const e = small();
    const h = e.households.find((x) => x.employer !== null)!;
    const gen = e.firms[h.employer!].generation;
    e.quitJob(h.id);
    expect(h.employer).toBeNull();
    expect(e.firmByGeneration(gen)!.workers).not.toContain(h.id);
  });

  it("a household that spends nothing saves its income", () => {
    const e = small();
    const h = e.households[5];
    e.editHousehold(h.id, { spendingFactor: 0 });
    for (let i = 0; i < 6; i++) {
      e.step();
      expect(h.consumption).toBe(0);
    }
  });

  it("pinned markup and wage hold while the firm trades, and unpin hands control back", () => {
    const e = small();
    const gen = e.firms[2].generation;
    e.editFirm(gen, { pinnedMarkup: 0.5, pinnedWage: 1500 });
    for (let i = 0; i < 6; i++) {
      e.step();
      const f = e.firmByGeneration(gen);
      if (!f) return; // went bankrupt: nothing left to check
      expect(f.markup).toBe(0.5);
      expect(f.wageOffer).toBe(1500);
    }
    e.editFirm(gen, { pinnedMarkup: null, pinnedWage: null });
    const f = e.firmByGeneration(gen)!;
    expect(f.pinnedMarkup).toBeNull();
    for (let i = 0; i < 6; i++) e.step();
    if (e.firmByGeneration(gen)) expect(e.firmByGeneration(gen)!.wageOffer).not.toBe(1500);
  });

  it("an expensive firm loses customers to its rivals", () => {
    const run = (pin: boolean) => {
      let sales = 0;
      for (const seed of [1, 2, 3, 4, 5, 6]) {
        // Full burn-in: early on, household borrowing is still building up and even dear goods sell out.
        const e = small(seed, 60);
        const gen = e.firms[4].generation;
        if (pin) e.editFirm(gen, { pinnedMarkup: 1 });
        for (let i = 0; i < 6; i++) {
          e.step();
          sales += e.firmByGeneration(gen)?.sales ?? 0;
        }
      }
      return sales;
    };
    expect(run(true)).toBeLessThan(run(false) * 0.7);
  });
});
