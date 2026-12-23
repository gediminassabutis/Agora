/**
 * Whole parts of the model that can be switched off, so you can study one
 * thing at a time. With a system off, each month runs as if it had never been
 * built; everything else carries on.
 *
 * To add a system:
 * 1. Give it an id and an entry in `systemDefs` below.
 * 2. Check `economy.systems.<id>` wherever its rules run. Its random choices
 *    need their own stream, so switching it doesn't change everyone else's luck.
 * 3. If it leaves something behind when it stops or needs something to start,
 *    handle that in `Economy.setSystems`. Money still only moves through `pay`.
 * 4. If the default income tax pays for it, say how much with `incomeTax`, so
 *    the economy stays in balance without it.
 * 5. If it only makes sense together with another system, name that in `requires`.
 * 6. On the dashboard, mark what belongs to it: `data-system="<id>"` in the
 *    HTML, or `system: "<id>"` on a slider, chart, tile or scenario.
 */
export type SystemId = "countries" | "politics" | "banks" | "householdLoans" | "lifeStages" | "population" | "schooling" | "services" | "shadow";

export type Systems = Record<SystemId, boolean>;

export interface SystemDef {
  id: SystemId;
  name: string;
  /** What it adds, in a few words, for the switch itself. */
  summary: string;
  /** What happens without it, in one or two plain sentences. */
  off: string;
  /** Another system it can't run without. */
  requires?: SystemId;
  /** Part of the default income tax that is only there because of this system. Comes off when it is switched off. */
  incomeTax?: number;
}

export const systemDefs: SystemDef[] = [
  {
    id: "countries",
    name: "Other countries",
    summary: "Trade, currencies, tariffs and unions",
    off: "Borders are closed and unions are paused, so your country lives entirely on its own.",
  },
  {
    id: "politics",
    name: "Politics",
    summary: "Voters, elections and parties",
    off: "Nobody votes and no party governs. Taxes and spending stay where they are until you move them.",
  },
  {
    id: "banks",
    name: "Competing banks",
    summary: "Five rival banks instead of one",
    off: "One big bank serves everyone. Nobody shops around, and if it runs out of money the government rescues it.",
  },
  {
    id: "householdLoans",
    name: "Household loans",
    summary: "People borrow as well as firms",
    off: "Only firms can borrow. Households live on their income and savings, and pay off what they already owe.",
  },
  {
    id: "lifeStages",
    name: "Life stages",
    summary: "Age, children, rent and illness, and the benefits for them",
    off: "Nobody ages, raises children, rents or falls ill, and everyone can work. It switches off births and deaths, schools and universities too. Without pensions, family benefits and students to pay for, income tax is 15 points lower.",
    incomeTax: 0.14,
  },
  {
    id: "population",
    name: "Births and deaths",
    summary: "The population grows or shrinks",
    off: "The number of households never changes: when someone dies, a 20-year-old heir takes their place, and children who grow up aren't counted.",
    requires: "lifeStages",
  },
  {
    id: "schooling",
    name: "Schools and universities",
    summary: "People study to gain skill",
    off: "Nobody studies: new adults start work straight away, with skill that comes down to luck. Without grants and with everyone at work, income tax is 1 point lower.",
    requires: "lifeStages",
    incomeTax: 0.01,
  },
  {
    id: "services",
    name: "Public services",
    summary: "Six services with their own budgets and effects",
    off: "The government spends one lump sum. It still buys from firms and supports jobs, but what the money goes on makes no difference.",
  },
  {
    id: "shadow",
    name: "Shadow economy",
    summary: "Undeclared work and smuggling",
    off: "Everyone declares their pay and pays their tariffs, so no tax inspectors are needed. Income tax is 1 point lower, because none is dodged.",
    incomeTax: 0.01,
  },
];

/** Everything on, or everything off (the simplest economy the model can run). */
export function allSystems(on: boolean): Systems {
  return Object.fromEntries(systemDefs.map((d) => [d.id, on])) as Systems;
}

/** Whether a system is really running: switched on, and so is what it can't run without. */
export function isRunning(systems: Systems, id: SystemId): boolean {
  const { requires } = systemDefs.find((d) => d.id === id)!;
  return systems[id] && (requires === undefined || systems[requires]);
}

/** How much lower income tax is than with everything on, because some systems it pays for are off. */
export function incomeTaxSaved(systems: Systems): number {
  return systemDefs.reduce((a, d) => a + (isRunning(systems, d.id) ? 0 : (d.incomeTax ?? 0)), 0);
}

/** An income tax set with everything on, adjusted to the systems that are on. */
export function adjustIncomeTax(rate: number, systems: Systems): number {
  return Math.max(0, Math.round((rate - incomeTaxSaved(systems)) * 1e6) / 1e6);
}
