import type { PolicyConfig } from "./config.ts";
import type { PartyId } from "./politics.ts";

/** The countries every world starts with, and the ones a user can add to it. */

export interface CountryDef {
  id: string;
  name: string;
  /** One line on what sets the country apart. */
  about: string;
  households: number;
  firms: number;
  /** Output per worker compared with the home country. */
  productivity: number;
  /** Multiplies the normal rate of technical progress. */
  progress: number;
  /** Party in office at the start; null = the dashboard user decides. */
  party: PartyId | null;
  policy?: Partial<PolicyConfig>;
  /** Months from the start to the first election, so countries don't all vote at once. */
  firstElection: number;
}

export const countryDefs: CountryDef[] = [
  {
    id: "arcadia",
    name: "Arcadia",
    about: "Your country: middle-sized and middle-income.",
    households: 1000,
    firms: 60,
    productivity: 1,
    progress: 1,
    party: null,
    firstElection: 48,
  },
  {
    id: "borealis",
    name: "Borealis",
    about: "Rich and high-tech, with high pay and a generous state.",
    households: 700,
    firms: 42,
    productivity: 1.3,
    progress: 1,
    party: "fairness",
    firstElection: 20,
  },
  {
    id: "cassara",
    name: "Cassara",
    about: "Big, with lower pay, and catching up fast.",
    households: 1400,
    firms: 84,
    productivity: 0.65,
    progress: 2,
    party: "enterprise",
    firstElection: 32,
  },
  {
    id: "dorvan",
    name: "Dorvan",
    about: "Small, and its politicians lean on the central bank, so prices rise faster.",
    households: 600,
    firms: 36,
    productivity: 0.9,
    progress: 1,
    party: "enterprise",
    policy: { independentCentralBank: false },
    firstElection: 44,
  },
];

/** What the user chooses about a country they add. */
export type CountrySpec = Pick<CountryDef, "name" | "households" | "productivity" | "progress" | "party">;

/** More than this and the charts get hard to read and the simulation slow. */
export const MAX_COUNTRIES = 8;

export const countryLimits = {
  households: { min: 300, max: 1500, step: 100 },
  productivity: { min: 0.4, max: 1.6, step: 0.05 },
  progress: { min: 0.5, max: 2 },
};

/** Ready-made neighbours to add as they are or to change first. */
export const countryIdeas: CountrySpec[] = [
  { name: "Elmora", households: 400, productivity: 1.5, progress: 1, party: "enterprise" },
  { name: "Farrow", households: 1500, productivity: 0.5, progress: 2, party: "fairness" },
  { name: "Galdor", households: 800, productivity: 1, progress: 0.5, party: "fairness" },
  { name: "Hestmark", households: 500, productivity: 0.6, progress: 1, party: "enterprise" },
];

/** One line on an added country, from the numbers behind it. */
export function describeCountry(s: CountrySpec): string {
  const size = s.households <= 500 ? "Small" : s.households <= 1000 ? "Middle-sized" : "Big";
  const income = s.productivity < 0.7 ? "poor" : s.productivity < 0.9 ? "lower-income" : s.productivity <= 1.15 ? "middle-income" : "rich";
  const growth = s.progress >= 1.5 ? ", and catching up fast" : s.progress <= 0.7 ? ", and growing slowly" : "";
  return `${size} and ${income}${growth}. You added this country.`;
}

/**
 * A usable country from what the user typed (or the browser remembered): numbers
 * within limits, and a name that is safe to display and not in `taken`.
 */
export function makeCountry(spec: Partial<CountrySpec>, taken: string[], firstElection: number): CountryDef {
  const within = (v: unknown, { min, max }: { min: number; max: number }, otherwise: number) =>
    typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : otherwise;
  const base = String(spec.name ?? "").replace(/[<>&",]/g, "").replace(/\s+/g, " ").trim().slice(0, 16).trim() || "Newland";
  const used = new Set(taken.map((n) => n.toLowerCase()));
  let name = base;
  for (let k = 2; used.has(name.toLowerCase()); k++) name = `${base} ${k}`;
  const households = Math.round(within(spec.households, countryLimits.households, 800));
  const clean: CountrySpec = {
    name,
    households,
    productivity: within(spec.productivity, countryLimits.productivity, 1),
    progress: within(spec.progress, countryLimits.progress, 1),
    party: spec.party === "fairness" || spec.party === "enterprise" ? spec.party : null,
  };
  return {
    ...clean,
    id: name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "country",
    about: describeCountry(clean),
    firms: Math.round(households * 0.06),
    firstElection,
  };
}
