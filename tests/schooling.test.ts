import { describe, expect, it } from "vitest";
import { defaultConfig, modelModes, type PolicyConfig } from "../src/sim/config.ts";
import { Economy, type MacroSnapshot } from "../src/sim/economy.ts";
import { governmentIncome, governmentSpending } from "../src/sim/finances.ts";
import { studies } from "../src/sim/schooling.ts";
import type { Systems } from "../src/sim/systems.ts";

function economy(seed: number, systems?: Partial<Systems>, policy?: Partial<PolicyConfig>): Economy {
  return new Economy(defaultConfig({ structural: { ...modelModes.realistic, seed }, systems, policy }));
}

function run(e: Economy, months: number): Economy {
  for (let i = 0; i < months; i++) e.step();
  return e;
}

const last = (e: Economy) => e.history[e.history.length - 1];
const average = (e: Economy, get: (s: MacroSnapshot) => number, months = 24) => e.history.slice(-months).reduce((a, s) => a + get(s), 0) / months;
/** A worker with this education, in the middle of their career. */
const worker = (e: Economy) => e.households.find((h) => h.employer !== null && h.education === "school" && !h.sick && h.age > 30 * 12 && h.age < 40 * 12)!;

describe("studying", () => {
  it("keeps the books balanced and students out of work over 25 years, with education levels steady", () => {
    const e = economy(1);
    const start = last(e);
    for (let i = 0; i < 300; i++) {
      const before = last(e).governmentBalance;
      const s = e.step();
      expect(Math.abs(s.governmentBalance - before - governmentIncome(s) + governmentSpending(s)) / Math.abs(before)).toBeLessThan(1e-9);
      expect(s.students).toBe(e.households.filter((h) => h.studying !== null).length);
      for (const h of e.households) if (h.studying !== null) expect(h.employer).toBeNull();
    }
    expect(Math.abs(e.cashDrift()) / Math.abs(e.government.cash)).toBeLessThan(1e-9);
    for (const f of e.firms) expect(f.labour).toBeCloseTo(f.workers.reduce((a, id) => a + e.household(id).skill, 0), 6);
    const end = last(e);
    expect(Math.abs(end.universityShare - start.universityShare)).toBeLessThan(0.1);
    expect(Math.abs(end.averageSkill / start.averageSkill - 1)).toBeLessThan(0.08);
    expect(end.studentGrants).toBeGreaterThan(0);
    expect(end.studyFees).toBeGreaterThan(0);
  });

  it("raises skill and pay, more at university than at college", () => {
    const s = last(run(economy(2), 12));
    expect(s.collegePay).toBeGreaterThan(1.05);
    expect(s.universityPay).toBeGreaterThan(s.collegePay + 0.1);
  });

  it("takes someone out of their job, then sends them back with more skill", () => {
    const e = economy(3);
    const h = worker(e);
    const skill = h.skill;
    e.sendToStudy(h.id, "college");
    expect(h.employer).toBeNull();
    const avgWage = last(e).avgWage;
    e.step();
    expect(h.benefits).toBeGreaterThanOrEqual(e.policy.studentGrant * avgWage - 1e-6);
    run(e, studies.college.months - 2);
    expect(h.studying).toBe("college");
    expect(h.skill).toBe(skill);
    e.step();
    expect(h.studying).toBeNull();
    expect(h.education).toBe("college");
    expect(h.skill).toBeCloseTo(skill * studies.college.gain, 9);
    // Going on to university afterwards only adds the difference.
    e.sendToStudy(h.id, "university");
    run(e, studies.university.months);
    expect(h.skill).toBeCloseTo(skill * studies.university.gain, 9);
  });

  it("ends early, with less learned, when nobody can pay the fees", () => {
    const e = economy(3, {}, { studentGrant: 0, studyFee: 0.3 });
    const h = worker(e);
    const skill = h.skill;
    h.parent = null;
    e.grant({ kind: "household", id: h.id }, -h.cash);
    e.grant({ kind: "household", id: h.id }, last(e).avgWage);
    h.ownership = 0;
    e.sendToStudy(h.id, "university");
    run(e, 12);
    expect(h.studying).toBeNull();
    expect(h.education).toBe("school");
    expect(h.skill).toBeGreaterThanOrEqual(skill);
    expect(h.skill).toBeLessThan(skill * 1.1);
  });
});

describe("what the government decides", () => {
  it("grants and fees decide how many can afford to study", () => {
    const students = (policy: Partial<PolicyConfig>) =>
      [1, 2, 3].reduce((a, seed) => {
        const e = economy(seed);
        e.setPolicy(policy);
        return a + average(run(e, 84), (s) => s.students) / 3;
      }, 0);
    expect(students({ studentGrant: 0.35, studyFee: 0 })).toBeGreaterThan(students({ studentGrant: 0, studyFee: 0.3 }) * 1.4);
  });

  it("the education budget changes what people learn, not firms' productivity as well", () => {
    const e = economy(1);
    e.setPolicy({ education: 0.0125 });
    const factor = Array.from({ length: 240 }, () => e.services.beginMonth()).reduce((a, x) => a * x, 1);
    expect(factor).toBeCloseTo(1, 12);
    // The same person leaving a badly funded school and a normal one.
    const skill = (policy: Partial<PolicyConfig>) => {
      const x = economy(1, {}, policy);
      const h = { ...worker(x), skill: 1 };
      x.schooling.leaveSchool(h, 1000);
      return h.skill;
    };
    expect(skill({ education: 0.0125 })).toBeLessThan(skill({}) * 0.9);
    expect(skill({ education: 0.1 })).toBeGreaterThan(skill({}) * 1.05);
  });
});

describe("switched off", () => {
  it("sends students to work, costs nothing and takes a point off income tax", () => {
    const e = economy(4);
    const tax = e.policy.incomeTax;
    expect(last(e).students).toBeGreaterThan(0);
    e.setSystems({ schooling: false });
    expect(e.policy.incomeTax).toBeCloseTo(tax - 0.01, 9);
    run(e, 24);
    const s = last(e);
    expect([s.students, s.studentGrants, s.studyFees]).toEqual([0, 0, 0]);
    e.setSystems({ schooling: true });
    expect(e.policy.incomeTax).toBeCloseTo(tax, 9);
    expect(last(run(e, 24)).students).toBeGreaterThan(0);
  });

  it("stops along with life stages, which it needs", () => {
    const e = economy(4);
    e.setSystems({ lifeStages: false });
    expect(e.schooling.on).toBe(false);
    expect(last(run(e, 1)).students).toBe(0);
  });

  it("leaves education acting on productivity, without a jump when switched", () => {
    const e = economy(4, {}, { education: 0.02 });
    run(e, 24);
    e.setSystems({ schooling: false });
    expect(e.services.beginMonth()).toBeCloseTo(1, 6);
  });
});
