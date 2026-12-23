import type { Household } from "./agents.ts";
import type { PolicyConfig } from "./config.ts";
import type { Economy } from "./economy.ts";
import { isRetired } from "./people.ts";
import { schoolFactor } from "./schooling.ts";
import { isRunning, type Systems } from "./systems.ts";

/**
 * Public services: what government spending is spent on, and what the country
 * gets for it.
 *
 * - Each service has its own budget, a share of what the economy can make.
 *   Together they add up to government spending (`govSpendingShare`).
 * - A service's level says how good it is: 1 is what the usual budget pays
 *   for. After a budget change the level moves slowly to where the new money
 *   takes it, from half a year for social care to several years for schools.
 * - Levels feed back into the economy: how many people fall ill, how much
 *   workers make, how far inspectors get, and what families must pay for care
 *   themselves. Each extra bit of money helps less than the one before.
 *
 * With the usual budgets every level is exactly 1 and nothing changes.
 */

export type ServiceId = "healthcare" | "education" | "policing" | "transport" | "socialCare" | "defence";

/** One number per service. */
export type ServiceNumbers = Record<ServiceId, number>;

export interface ServiceDef {
  id: ServiceId;
  name: string;
  /** What the money pays for, in a few words. */
  pays: string;
  /** What it does for the country, in a plain sentence or two. */
  help: string;
  /** Usual budget, as a share of potential output. Pays for level 1. */
  usual: number;
  /** Months for the level to cover about two thirds of the way to where a new budget takes it. */
  lag: number;
}

export const serviceDefs: ServiceDef[] = [
  {
    id: "healthcare",
    name: "Healthcare",
    pays: "Hospitals, doctors and medicines.",
    help: "Better healthcare means fewer people fall ill, so more are at work and less goes on sickness benefit. A change takes a year or so to show.",
    usual: 0.07,
    lag: 12,
  },
  {
    id: "education",
    name: "Education",
    pays: "Schools, colleges and training.",
    help: "Decides how much people learn at school, college and university, and so how much they make once they work. It is the slowest service of all: most workers left school long ago, so a change takes decades to show in full, long after the bill arrives.",
    usual: 0.05,
    lag: 60,
  },
  {
    id: "policing",
    name: "Police and courts",
    pays: "Police, judges and prisons.",
    help: "Tax and customs inspectors rely on them to act on what they find. With weak police and courts, more work goes undeclared and more goods are smuggled in, however strict the checks are meant to be.",
    usual: 0.02,
    lag: 9,
  },
  {
    id: "transport",
    name: "Transport and roads",
    pays: "Roads, railways and buses.",
    help: "Good transport saves firms time and money, so the same workers get more done and goods cost less to make. Neglect takes two or three years to be felt.",
    usual: 0.025,
    lag: 30,
  },
  {
    id: "socialCare",
    name: "Social care",
    pays: "Care for older people and childcare.",
    help: "Looks after pensioners and children. When it falls short, families have to pay for care themselves, which pushes more of them into poverty.",
    usual: 0.035,
    lag: 6,
  },
  {
    id: "defence",
    name: "Defence",
    pays: "The armed forces and their equipment.",
    help: "Mostly a cost: there are no wars here, so it makes nobody healthier or more productive. The money still buys from firms and so supports jobs.",
    usual: 0.02,
    lag: 12,
  },
];

export const serviceIds = serviceDefs.map((d) => d.id);

const numbers = (of: (d: ServiceDef) => number) => Object.fromEntries(serviceDefs.map((d) => [d.id, of(d)])) as ServiceNumbers;

/** The usual budgets. They add up to the default government spending. */
export const usualBudgets: ServiceNumbers = numbers((d) => d.usual);

export const totalBudget = (b: ServiceNumbers) => serviceIds.reduce((a, id) => a + b[id], 0);

/** Budgets in the same proportions as `mix` that add up to `total`. With nothing to go by, the usual proportions. */
export function splitBudget(total: number, mix: ServiceNumbers): ServiceNumbers {
  const sum = totalBudget(mix);
  if (sum === total) return numbers((d) => mix[d.id]);
  return sum > 0 ? numbers((d) => (mix[d.id] * total) / sum) : splitBudget(total, usualBudgets);
}

const MIN_LEVEL = 0.1;
const MAX_LEVEL = 2.5;
/** How strongly each level acts: a 10% better service changes the thing it acts on by about a tenth of this. */
const HEALTH_EFFECT = 0.8;
const EDUCATION_EFFECT = 0.08;
const TRANSPORT_EFFECT = 0.05;
const POLICING_EFFECT = 0.5;
/** Care a pensioner and a child need each month, as a share of the average wage. The usual budget covers what is expected of the state. */
const PENSIONER_CARE = 0.1;
const CHILD_CARE = 0.04;

/** Chance of falling ill compared with normal. */
export const illnessFactor = (l: ServiceNumbers) => Math.pow(l.healthcare, -HEALTH_EFFECT);
/** Output per worker compared with normal, from education (while schools and universities are switched off) and from transport. */
export const educationFactor = (l: ServiceNumbers) => Math.pow(l.education, EDUCATION_EFFECT);
export const transportFactor = (l: ServiceNumbers) => Math.pow(l.transport, TRANSPORT_EFFECT);
/** How much inspectors get done compared with normal. */
export const policingFactor = (l: ServiceNumbers) => Math.pow(l.policing, POLICING_EFFECT);

export class PublicServices {
  /** How good each service is now. 1 = what the usual budget pays for. */
  level: ServiceNumbers;
  /** Money spent on each this month. */
  spent: ServiceNumbers = numbers(() => 0);
  /** Government purchases this month that belong to no single service (all of them while this system is off). */
  general = 0;
  /** Spent on tax and customs inspectors this month. */
  inspectors = 0;
  /** The part of firms' productivity that is already due to these services. */
  private built = 1;

  private readonly economy: Economy;

  constructor(economy: Economy) {
    this.economy = economy;
    this.level = this.targets();
  }

  private get on(): boolean {
    return this.economy.systems.services;
  }

  /** The levels today's budgets lead to in the end. */
  private targets(): ServiceNumbers {
    const p = this.economy.policy;
    return numbers((d) => Math.min(MAX_LEVEL, Math.max(MIN_LEVEL, p[d.id] / d.usual)));
  }

  private productivity(): number {
    // With schools and universities on, education works through what people learn there instead.
    const education = isRunning(this.economy.systems, "schooling") ? 1 : educationFactor(this.level);
    return education * transportFactor(this.level);
  }

  /** Education has started or stopped working through schools: carry on from today's productivity without a jump. */
  schoolingChanged(): void {
    this.built = this.productivity();
  }

  /** Levels drift towards what the budgets pay for. Returns how much that changes every firm's productivity (1 = not at all). */
  beginMonth(): number {
    if (!this.on) return 1;
    const target = this.targets();
    this.level = numbers((d) => this.level[d.id] + (target[d.id] - this.level[d.id]) / d.lag);
    const before = this.built;
    this.built = this.productivity();
    return this.built / before;
  }

  /** Switched back on: services are as good as today's budgets make them, and firms are as productive as they are. */
  start(): void {
    this.level = this.targets();
    this.built = this.productivity();
  }

  /** Divide what the government spent this month between the services and the inspectors, by budget. */
  book(spent: number, inspectorShare: number): void {
    const p: PolicyConfig = this.economy.policy;
    const share = p.govSpendingShare + inspectorShare;
    this.inspectors = share > 0 ? (spent * inspectorShare) / share : 0;
    const rest = spent - this.inspectors;
    this.general = this.on ? 0 : rest;
    this.spent = this.on ? splitBudget(rest, p) : numbers(() => 0);
  }

  get illness(): number {
    return this.on ? illnessFactor(this.level) : 1;
  }

  get policing(): number {
    return this.on ? policingFactor(this.level) : 1;
  }

  /**
   * What a household pays each month for care that the state usually provides.
   * Negative when the state does more than usual and saves it money.
   */
  careCost(h: Household, avgWage: number): number {
    if (!this.on || !this.economy.systems.lifeStages) return 0;
    const care = (isRetired(h, this.economy.structural) ? PENSIONER_CARE : 0) + CHILD_CARE * h.children.length;
    return care * avgWage * (1 - this.level.socialCare);
  }
}

/** What a service at its current level does compared with the usual one, in a few plain words. */
export function serviceEffect(id: ServiceId, level: ServiceNumbers, systems: Systems): string {
  if (id === "defence") return "Supports jobs, nothing more";
  if ((id === "healthcare" || id === "socialCare") && !systems.lifeStages) return "None while life stages are off";
  if (id === "policing" && !systems.shadow) return "None while the shadow economy is off";
  if (Math.abs(level[id] - 1) < 0.02) return "As usual";
  const by = (factor: number, more: string, less: string) => {
    const digits = Math.abs(factor - 1) < 0.1 ? 1 : 0;
    return `${Math.abs((factor - 1) * 100).toFixed(digits)}% ${factor > 1 ? more : less}`;
  };
  switch (id) {
    case "healthcare":
      return by(illnessFactor(level), "more people fall ill", "fewer people fall ill");
    case "education":
      return isRunning(systems, "schooling")
        ? by(schoolFactor(level.education), "more skill for school-leavers", "less skill for school-leavers")
        : by(educationFactor(level), "more made per worker", "less made per worker");
    case "transport":
      return by(transportFactor(level), "more made per worker", "less made per worker");
    case "policing":
      return by(policingFactor(level), "more done by inspectors", "less done by inspectors");
    case "socialCare":
      return level.socialCare < 1 ? `Families pay for ${Math.round((1 - level.socialCare) * 100)}% of usual care` : "Families save on care";
  }
}
