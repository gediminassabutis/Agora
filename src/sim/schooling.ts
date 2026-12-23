import type { EducationLevel, Household, StudyPlace } from "./agents.ts";
import type { Economy } from "./economy.ts";
import { isRetired } from "./people.ts";
import { Rng } from "./rng.ts";
import { isRunning } from "./systems.ts";

/**
 * Schools, colleges and universities: where people get their skill.
 *
 * - Everyone goes to school. What a new adult can do depends on their own
 *   talent and on how good schools are.
 * - They then start work, or study first: two years of college or three of
 *   university. The talented are keener, a weak job market makes studying
 *   look better, and a family without the savings to get through it often
 *   can't. More is learned when education is well funded.
 * - Students don't work. They get the student grant and pay fees, with help
 *   from their parent. If the money runs out they leave early and keep only
 *   part of what they came for.
 *
 * The education budget works only through what people learn here, so it never
 * also makes firms more productive directly (see `PublicServices`).
 */

export interface StudyDef {
  name: string;
  months: number;
  /** Skill afterwards compared with before, when education has its usual budget. */
  gain: number;
}

export const studies: Record<StudyPlace, StudyDef> = {
  college: { name: "college", months: 24, gain: 1.12 },
  university: { name: "university", months: 36, gain: 1.3 },
};

export const educationNames: Record<EducationLevel, string> = { school: "School", college: "College", university: "University" };

const gainOf = (level: EducationLevel) => (level === "school" ? 1 : studies[level].gain);

/** Skill of a typical school-leaver. Set so that average skill is the same as without this system. */
const SCHOOL_SKILL = 0.905;
/** How much of the difference in talent shows as a difference in skill. */
const TALENT_EFFECT = 0.7;
/** How strongly the quality of education acts on what is learned at school, and in college or university. */
const SCHOOL_QUALITY_EFFECT = 0.15;
const STUDY_QUALITY_EFFECT = 0.1;
/** How keen a person of average talent is on each, on a logistic scale. About a third end up with a degree and a quarter with a college course. */
const UNIVERSITY_APPEAL = 0.1;
const COLLEGE_APPEAL = -0.4;
/** What a student needs to live on each month, as a share of the average wage. */
const LIVING_COST = 0.35;
/** Share of a parent's income that can go on a child's studies. */
const PARENT_HELP = 0.1;
/** Smallest chance of finding a way all the same when the family has too little. */
const FIND_A_WAY = 0.25;
/** Share of today's adults whose families could afford it when they were young. */
const COULD_AFFORD = 0.6;

/** Skill of a new school-leaver compared with one taught on the usual budget. */
export const schoolFactor = (quality: number) => Math.pow(quality, SCHOOL_QUALITY_EFFECT);
/** The same for what college or university adds. */
const studyFactor = (quality: number) => Math.pow(quality, STUDY_QUALITY_EFFECT);

const logistic = (x: number) => 1 / (1 + Math.exp(-x));

export class Schooling {
  /** Own random stream, so who studies doesn't disturb the rest of the model's luck. */
  private readonly rng: Rng;
  private readonly economy: Economy;

  constructor(economy: Economy, seed: number) {
    this.economy = economy;
    this.rng = new Rng((seed ^ 0x6c8e_9cf5) >>> 0);
  }

  get on(): boolean {
    return isRunning(this.economy.systems, "schooling");
  }

  /** How good education is: 1 = what the usual budget pays for. */
  private get quality(): number {
    return this.economy.systems.services ? this.economy.services.level.education : 1;
  }

  /** What someone with this much talent does after school. `keenness` shifts how many want to study. */
  private choose(talent: number, keenness: number, canAfford: (place: StudyPlace) => boolean): EducationLevel {
    const t = Math.log(talent) / this.economy.structural.skillSigma;
    const university = this.rng.chance(logistic(t + UNIVERSITY_APPEAL + keenness));
    if (university && canAfford("university")) return "university";
    // Those who can't afford university would still like to go to college.
    const college = university || this.rng.chance(logistic(0.5 * t + COLLEGE_APPEAL + keenness));
    return college && canAfford("college") ? "college" : "school";
  }

  /** Someone who was already an adult when the simulation began. Their skill so far stands for their talent. */
  settle(h: Household): void {
    h.education = this.choose(h.skill, 0, () => this.rng.chance(COULD_AFFORD));
    if (!this.on) return;
    h.skill = SCHOOL_SKILL * Math.pow(h.skill, TALENT_EFFECT) * gainOf(h.education);
  }

  /** Someone has just left school: work out what they learned, and whether they go on studying. Their skill so far stands for their talent. */
  leaveSchool(h: Household, avgWage: number): void {
    h.education = "school";
    h.studying = null;
    h.studyMonths = 0;
    if (!this.on) return;
    const talent = h.skill;
    h.skill = SCHOOL_SKILL * Math.pow(talent, TALENT_EFFECT) * schoolFactor(this.quality);
    const { history, policy } = this.economy;
    // When jobs are hard to find, studying looks better.
    const keenness = 5 * (history[history.length - 1].unemployment - policy.naturalUnemployment);
    const choice = this.choose(talent, keenness, (place) => this.canAfford(h, place, avgWage));
    if (choice !== "school") this.enrol(h, choice, avgWage);
  }

  /** Whether the family can see it through: what a course costs after the grant, against their savings and what a parent can spare. The closer they come, the likelier. */
  private canAfford(h: Household, place: StudyPlace, avgWage: number): boolean {
    const { studyFee, studentGrant } = this.economy.policy;
    const { months } = studies[place];
    const needed = Math.max(0, studyFee + LIVING_COST - studentGrant) * avgWage * months;
    const parent = this.parentOf(h);
    const have = Math.max(0, h.cash) + (parent ? Math.max(0, parent.cash) + PARENT_HELP * Math.max(0, parent.expectedIncome) * months : 0);
    return have >= needed || this.rng.chance(Math.max(FIND_A_WAY, have / needed));
  }

  private parentOf(h: Household): Household | undefined {
    return h.parent === null ? undefined : this.economy.householdById(h.parent);
  }

  /** Start a course. The caller sees to any job they have. */
  enrol(h: Household, place: StudyPlace, avgWage: number): void {
    h.studying = place;
    h.studyMonths = studies[place].months;
    h.monthsUnemployed = 0;
    h.expectedIncome = Math.min(h.expectedIncome, Math.max(0.1, this.economy.policy.studentGrant) * avgWage);
  }

  /** A month of study for everyone enrolled: fees are paid and some finish. */
  study(avgWage: number): void {
    if (!this.on) return;
    for (const h of this.economy.households) {
      if (h.studying === null) continue;
      if (isRetired(h, this.economy.structural) || !this.payFee(h, avgWage)) this.leave(h, avgWage);
      else if (--h.studyMonths <= 0) this.leave(h, avgWage);
    }
  }

  /** The student pays, and a parent makes up what is missing. False if they couldn't. */
  private payFee(h: Household, avgWage: number): boolean {
    const e = this.economy;
    const fee = e.policy.studyFee * avgWage;
    if (fee <= 0) return true;
    const parent = this.parentOf(h);
    let paid = e.pay(h, e.government, fee);
    if (parent) paid += e.pay(parent, e.government, fee - paid);
    e.collect("studyFee", paid);
    return paid >= fee * 0.999;
  }

  /** Finish, or leave early with part of the skill and no qualification. */
  private leave(h: Household, avgWage: number): void {
    const place = h.studying!;
    const done = 1 - Math.max(0, h.studyMonths) / studies[place].months;
    // Someone with a qualification already only gains what is new to them.
    const gain = gainOf(place) / gainOf(h.education);
    if (gain > 1) {
      h.skill *= Math.pow(gain * studyFactor(this.quality), done);
      if (h.studyMonths <= 0) h.education = place;
    }
    h.studying = null;
    h.studyMonths = 0;
    // What they now expect to earn in a first job.
    h.wage = 0.8 * avgWage * h.skill;
  }

  /** Switched off: students go to work with what they have learned so far. */
  stop(avgWage: number): void {
    for (const h of this.economy.households) if (h.studying !== null) this.leave(h, avgWage);
  }
}
