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
 * 4. On the dashboard, mark what belongs to it: `data-system="<id>"` in the
 *    HTML, or `system: "<id>"` on a slider, chart, tile or scenario.
 */
export type SystemId = "countries" | "politics" | "banks" | "householdLoans" | "shadow";

export type Systems = Record<SystemId, boolean>;

export interface SystemDef {
  id: SystemId;
  name: string;
  /** What it adds, in a few words, for the switch itself. */
  summary: string;
  /** What happens without it, in one or two plain sentences. */
  off: string;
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
    id: "shadow",
    name: "Shadow economy",
    summary: "Undeclared work and smuggling",
    off: "Everyone declares their pay and pays their tariffs, so no tax inspectors are needed.",
  },
];

/** Everything on, or everything off (the simplest economy the model can run). */
export function allSystems(on: boolean): Systems {
  return Object.fromEntries(systemDefs.map((d) => [d.id, on])) as Systems;
}
