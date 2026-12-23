import type { Household } from "./agents.ts";
import type { StructuralConfig } from "./config.ts";
import type { Rng } from "./rng.ts";

/**
 * The parts of life that benefits exist for: growing old, raising children,
 * renting a home and falling ill. Kept deliberately simple:
 *
 * - A household is one adult plus any children under 18. Adults start at 20
 *   and stop working at the pension age.
 * - With births and deaths on, the population is whatever they make it: people
 *   who die are gone, and children who turn 18 set up a household of their
 *   own. Savings and shares go to grown-up children, or else to a younger
 *   relative.
 * - With births and deaths off, a 20-year-old takes the place of anyone who
 *   dies and inherits what is left after debts, so the number of households
 *   never changes.
 * - Some people rent. Rent goes to the people who own the firms, who own the
 *   homes too.
 * - Illness strikes at random, more often with age, and keeps people off work
 *   for a few months. They keep their job but aren't paid by their employer.
 */

export const ADULT_AGE = 20;
/** Age at which children leave home. */
export const CHILD_LEAVES = 18;
export const FIRST_CHILD_AGE = 22;
export const LAST_CHILD_AGE = 42;
export const MAX_CHILDREN = 4;

/** Structural numbers that take life stages out of the model: nobody retires or falls ill, and homes and children cost nothing. */
export const WITHOUT_LIFE_STAGES = { pensionAge: Infinity, illnessRate: 0, childSpending: 0, rentLevel: 0 } satisfies Partial<StructuralConfig>;

/** What a household needs compared with one adult living alone. */
export function needs(h: Household): number {
  return 1 + 0.3 * h.children.length;
}

export function isRetired(h: Household, s: StructuralConfig): boolean {
  return h.age >= s.pensionAge * 12;
}

/** Of working age, not studying and wanting a job (it may already have one, or be off sick). */
export function inWorkforce(h: Household, s: StructuralConfig): boolean {
  return h.seeksWork && h.studying === null && !isRetired(h, s);
}

/** Yearly chance of dying at `age` (years): tiny when young, about 1.5% at 67 and doubling every six years. */
function yearlyDeathRisk(age: number): number {
  return Math.min(1, 0.015 * Math.exp(0.12 * (age - 67)));
}

/** Monthly chance of falling ill: half the average at 20, half as much again at the pension age. */
function illnessRisk(h: Household, s: StructuralConfig): number {
  const career = (h.age / 12 - ADULT_AGE) / (s.pensionAge - ADULT_AGE);
  return s.illnessRate * (0.5 + Math.min(1, career));
}

/** Share of working-age people normally off sick. */
export function usualSickShare(s: StructuralConfig): number {
  return s.illnessRate / (s.illnessRate + s.recoveryRate);
}

/** An age in months, drawn so the mix of ages is the one these death rates lead to in the long run. */
export function randomAge(r: Rng): number {
  for (;;) {
    const age = r.uniform(ADULT_AGE, 105);
    // Chance of living to `age`: exp(−accumulated risk).
    const risk = (yearlyDeathRisk(age) - yearlyDeathRisk(ADULT_AGE)) / 0.12;
    if (r.chance(Math.exp(-risk))) return Math.floor(age * 12);
  }
}

/** Monthly chance that someone of child-bearing age has a child, for a number of children per couple. A household is one adult: half a couple. */
export function birthRateFor(childrenPerCouple: number): number {
  return childrenPerCouple / 2 / ((LAST_CHILD_AGE - FIRST_CHILD_AGE) * 12);
}

/** Ages (in months) of the children someone of this age has at home. */
export function randomChildren(age: number, birthRate: number, r: Rng): number[] {
  const children: number[] = [];
  for (let m = FIRST_CHILD_AGE * 12; m < Math.min(age, LAST_CHILD_AGE * 12); m++) {
    if (r.chance(birthRate) && age - m < CHILD_LEAVES * 12 && children.length < MAX_CHILDREN) children.push(age - m);
  }
  return children;
}

/** People on lower pay are more likely to rent. */
export function randomRenter(skill: number, s: StructuralConfig, r: Rng): boolean {
  return r.chance(s.renterShare * (skill < 1 ? 1.35 : 0.65));
}

export interface LifeMonth {
  event: "died" | "retired" | null;
  /** A child was born. */
  born: boolean;
  /** Children who turned 18 and left home. */
  grownUp: number;
}

/** One month passes for one household. The caller deals with jobs, money and new households. */
export function liveOneMonth(h: Household, s: StructuralConfig, birthRate: number, r: Rng): LifeMonth {
  const wasRetired = isRetired(h, s);
  h.age++;
  const years = h.age / 12;
  if (r.chance(yearlyDeathRisk(years) / 12)) return { event: "died", born: false, grownUp: 0 };

  let grownUp = 0;
  if (h.children.length > 0) {
    const atHome = h.children.map((c) => c + 1).filter((c) => c < CHILD_LEAVES * 12);
    grownUp = h.children.length - atHome.length;
    h.children = atHome;
  }
  const born = years >= FIRST_CHILD_AGE && years < LAST_CHILD_AGE && h.children.length < MAX_CHILDREN && r.chance(birthRate);
  if (born) h.children.push(0);

  if (isRetired(h, s)) {
    h.sick = false;
    return { event: wasRetired ? null : "retired", born, grownUp };
  }
  h.sick = h.sick ? !r.chance(s.recoveryRate) : r.chance(illnessRisk(h, s));
  return { event: null, born, grownUp };
}
