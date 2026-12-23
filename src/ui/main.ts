import "./styles.css";
import { bankEquity, type Household } from "../sim/agents.ts";
import { countryDefs, countryIdeas, countryLimits, type CountrySpec, MAX_COUNTRIES } from "../sim/countries.ts";
import { type GovernmentMode, type ModelMode, modelModes, type PolicyConfig } from "../sim/config.ts";
import type { Economy, MacroSnapshot, ShockKind } from "../sim/economy.ts";
import { favouredServices, parties, type PartyId, platformWith } from "../sim/politics.ts";
import { isRetired } from "../sim/people.ts";
import { educationNames, studies } from "../sim/schooling.ts";
import { SCENARIO_LEAD_IN, SCENARIO_RUN, scenarios, type WorldScenario, worldScenarios } from "../sim/scenarios.ts";
import { serviceDefs, type ServiceId } from "../sim/services.ts";
import { lorenz } from "../sim/stats.ts";
import { allSystems, isRunning, systemDefs, type SystemId, type Systems } from "../sim/systems.ts";
import { tellStory } from "../sim/story.ts";
import { type Union, World } from "../sim/world.ts";
import { Histogram, LineChart, Scatter, type Series } from "./chart.ts";
import { addCountryHelp, chartHelp, controlHelp, kpiHelp, shockHelp, sliderHelp, unionHelp } from "./help.ts";
import { FinancesView } from "./financesView.ts";
import { Inspector } from "./inspector.ts";
import { installPhone, isPhone, reveal, showTab, syncTabs } from "./phone.ts";
import { escapeAttr, installTips, tipIcon } from "./tips.ts";
import { startTour, tourSeen, type TourStep } from "./tour.ts";
import { countryColor, WorldView } from "./worldView.ts";

// ------------------------------------------------------------ formatting

const pct = (v: number, digits = 1) => (Number.isFinite(v) ? `${(v * 100).toFixed(digits)}%` : "–");
const num = (v: number) => {
  if (!Number.isFinite(v)) return "–";
  const a = Math.abs(v);
  if (a >= 1e9) return `${(v / 1e9).toFixed(1)}B`;
  if (a >= 1e6) return `${(v / 1e6).toFixed(1)}M`;
  if (a >= 1e4) return `${(v / 1e3).toFixed(0)}k`;
  if (a >= 1e3) return `${(v / 1e3).toFixed(1)}k`;
  if (v === 0) return "0";
  return v.toFixed(a < 10 ? 2 : 0);
};
const monthLabel = (m: number) => `Year ${Math.floor(m / 12)}, month ${m % 12}`;
const shortMonth = (m: number) => `Y${Math.floor(m / 12)} M${m % 12}`;

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

// ------------------------------------------------------------ state

const MODE_KEY = "agora.mode";

function savedMode(): ModelMode {
  try {
    const m = localStorage.getItem(MODE_KEY);
    if (m === "dramatic" || m === "realistic") return m;
  } catch {
    // Storage unavailable: fall through to the default.
  }
  return "realistic";
}

let mode: ModelMode = savedMode();

const SYSTEMS_KEY = "agora.systems";

/** Parts of the model left switched off last time. Anything new or unreadable counts as on. */
function savedSystems(): Systems {
  const systems = allSystems(true);
  try {
    const saved = JSON.parse(localStorage.getItem(SYSTEMS_KEY) ?? "{}");
    for (const { id } of systemDefs) if (saved?.[id] === false) systems[id] = false;
  } catch {
    // Storage unavailable: everything stays on.
  }
  return systems;
}

const COUNTRIES_KEY = "agora.countries";

/** Countries added on an earlier visit. `World` tidies up anything out of range. */
function savedCountries(): CountrySpec[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(COUNTRIES_KEY) ?? "[]");
    if (Array.isArray(saved)) return saved.filter((c) => typeof c === "object" && c !== null);
  } catch {
    // Storage unavailable or unreadable: just the usual countries.
  }
  return [];
}

let world = new World({ seed: 42, structural: modelModes[mode], systems: savedSystems(), added: savedCountries() });
/** The country on screen. In the world view, the one last looked at. */
let selectedCountry = 0;
let economy: Economy = world.home;
let worldView = false;
let running = false;
let timer: number | null = null;
let sampleHouseholds: number[] = [];
/** When set, the dashboard pauses on reaching this month (used by scenarios). */
let stopAt: number | null = null;
/** The scenario being played, shown above the story until dismissed or reset. */
let activeScenario: WorldScenario | null = null;

// ------------------------------------------------------------ policy controls

interface SliderDef {
  key: keyof PolicyConfig | "minimumWagePct";
  label: string;
  min: number;
  max: number;
  step: number;
  format: (v: number) => string;
  help: string;
  /** Shown only when the Taylor rule is off. */
  manualOnly?: boolean;
  /** Shown only when the Taylor rule is on. */
  ruleOnly?: boolean;
  /** Set by the governing party when parties run the government. */
  govControlled?: boolean;
  /** Shown only while this part of the model is switched on. */
  system?: SystemId;
}

const noneOr = (f: (v: number) => string) => (v: number) => (v === 0 ? "None" : f(v));
const fiscal: SliderDef[] = [
  { key: "incomeTax", label: "Income tax", min: 0, max: 0.6, step: 0.01, format: pct0, help: "Tax on wages (above the allowance) and dividends.", govControlled: true },
  { key: "taxFreeAllowance", label: "Tax-free allowance", min: 0, max: 1, step: 0.05, format: noneOr((v) => `${Math.round(v * 100)}% of avg pay`), help: "Monthly pay below this isn't taxed.", govControlled: true },
  { key: "corporateTax", label: "Corporate tax", min: 0, max: 0.5, step: 0.01, format: pct0, help: "Tax on firm profits.", govControlled: true },
  { key: "wealthTax", label: "Wealth tax", min: 0, max: 0.05, step: 0.0025, format: noneOr((v) => `${(v * 100).toFixed(2).replace(/0$/, "")}% a year`), help: "On savings above three months' pay.", govControlled: true },
  { key: "govSpendingShare", label: "Government spending", min: 0, max: 0.45, step: 0.01, format: pct0, help: "Everything it buys, as a share of what the economy can make. Moves all public services together.", govControlled: true },
  { key: "enforcement", label: "Tax and customs checks", min: 0, max: 1, step: 0.05, format: noneOr(pct0), help: "How strictly undeclared work and smuggling are policed.", govControlled: true, system: "shadow" },
];
const serviceSliderMax: Record<ServiceId, number> = { healthcare: 0.15, education: 0.12, policing: 0.06, transport: 0.07, socialCare: 0.09, defence: 0.08 };
const services: SliderDef[] = serviceDefs.map((d) => ({
  key: d.id,
  label: d.name,
  min: 0,
  max: serviceSliderMax[d.id],
  step: 0.0025,
  format: noneOr((v) => `${(v * 100).toFixed(1)}% of output`),
  help: d.pays,
  govControlled: true,
  system: "services",
}));
const schooling: SliderDef[] = [
  { key: "studentGrant", label: "Student grant", min: 0, max: 0.6, step: 0.05, format: noneOr(ofAvgPay), help: "Paid every month to everyone studying.", govControlled: true, system: "schooling" },
  { key: "studyFee", label: "Fees", min: 0, max: 0.5, step: 0.05, format: noneOr(ofAvgPay), help: "What a student pays every month.", govControlled: true, system: "schooling" },
];
const benefits: SliderDef[] = [
  { key: "pension", label: "State pension", min: 0, max: 0.8, step: 0.05, format: noneOr(ofAvgPay), help: "Paid to everyone aged 67 and over.", govControlled: true, system: "lifeStages" },
  { key: "childBenefit", label: "Child benefit", min: 0, max: 0.25, step: 0.01, format: noneOr(ofAvgPay), help: "Paid for each child under 18.", govControlled: true, system: "lifeStages" },
  { key: "housingBenefit", label: "Housing benefit", min: 0, max: 1, step: 0.05, format: noneOr((v) => `${pct0(v)} of rent`), help: "For tenants on low incomes with little saved.", govControlled: true, system: "lifeStages" },
  { key: "sicknessBenefit", label: "Sickness benefit", min: 0, max: 1, step: 0.05, format: noneOr((v) => `${pct0(v)} of usual pay`), help: "For workers too ill to work.", govControlled: true, system: "lifeStages" },
  { key: "benefitReplacement", label: "Unemployment benefit", min: 0, max: 1, step: 0.05, format: pct0, help: "As a share of the average wage.", govControlled: true },
  { key: "basicIncome", label: "Basic income", min: 0, max: 0.5, step: 0.05, format: noneOr(ofAvgPay), help: "Paid to every adult every month.", govControlled: true },
];
const trade: SliderDef[] = [
  { key: "importTariff", label: "Import tariff", min: 0, max: 0.5, step: 0.01, format: noneOr(pct0), help: "Tax on goods bought from other countries.", govControlled: true },
];
const population: SliderDef[] = [
  { key: "childrenPerCouple", label: "Children per couple", min: 1, max: 3, step: 0.1, format: (v) => v.toFixed(1), help: "Over a lifetime. About 2 keeps the population steady.", system: "population" },
];
const monetary: SliderDef[] = [
  { key: "inflationTarget", label: "Inflation target", min: 0, max: 0.08, step: 0.005, format: pct1, help: "What the central bank aims for.", ruleOnly: true },
  { key: "taylorInflationWeight", label: "Reaction to inflation", min: 0.5, max: 3, step: 0.1, format: (v) => v.toFixed(1), help: "Above 1 means real rates rise when inflation rises (the Taylor principle).", ruleOnly: true },
  { key: "taylorUnemploymentWeight", label: "Reaction to unemployment", min: 0, max: 3, step: 0.1, format: (v) => v.toFixed(1), help: "How much the bank cuts rates when joblessness rises.", ruleOnly: true },
  { key: "fixedRate", label: "Policy rate (manual)", min: 0, max: 0.15, step: 0.0025, format: pct1, help: "Set the rate yourself.", manualOnly: true },
];
const markets: SliderDef[] = [
  { key: "minimumWagePct", label: "Minimum wage", min: 0, max: 1.3, step: 0.05, format: (v) => (v === 0 ? "None" : `${Math.round(v * 100)}% of avg`), help: "Set relative to today's average wage, then fixed in money terms.", govControlled: true },
  { key: "capitalRequirement", label: "Bank capital requirement", min: 0.02, max: 0.4, step: 0.01, format: pct0, help: "Equity banks must hold per loan. Higher = safer but less credit." },
  { key: "loanSpread", label: "Loan spread", min: 0, max: 0.1, step: 0.0025, format: pct1, help: "What banks charge firms above the policy rate, on average." },
  { key: "householdLoanLimit", label: "Household loan limit", min: 0, max: 1.5, step: 0.1, format: noneOr(pct0), help: "Most a household may owe, compared with its yearly income.", system: "householdLoans" },
  { key: "confidence", label: "Household confidence", min: 0.7, max: 1.2, step: 0.01, format: (v) => v.toFixed(2), help: "Multiplies how much households want to spend." },
];

function ofAvgPay(v: number) {
  return `${pct0(v)} of avg pay`;
}
function pct0(v: number) {
  return `${Math.round(v * 100)}%`;
}
function pct1(v: number) {
  return `${(v * 100).toFixed(1)}%`;
}

const sliderInputs = new Map<string, HTMLInputElement>();
let minimumWagePct = 0;
/** The minimum wage slider of every country (`minimumWagePct` is the one on screen). */
let minimumWagePcts = world.countries.map(() => 0);

function buildSliders(container: HTMLElement, defs: SliderDef[]): void {
  for (const d of defs) {
    const wrap = document.createElement("label");
    wrap.className = "slider";
    if (d.manualOnly) wrap.dataset.manualOnly = "1";
    if (d.ruleOnly) wrap.dataset.ruleOnly = "1";
    if (d.govControlled) wrap.dataset.govControlled = "1";
    if (d.system) wrap.dataset.system = d.system;
    const value = d.key === "minimumWagePct" ? minimumWagePct : (economy.policy[d.key] as number);
    const help = sliderHelp[d.key];
    wrap.innerHTML = `<span class="slider-head"><span>${d.label}${help ? tipIcon(help, d.label) : ""}</span><output>${d.format(value)}</output></span>
      <input type="range" min="${d.min}" max="${d.max}" step="${d.step}" value="${value}" />
      <small>${d.help}</small>`;
    const input = wrap.querySelector("input")!;
    const out = wrap.querySelector("output")!;
    input.addEventListener("input", () => {
      const v = Number(input.value);
      out.textContent = d.format(v);
      applySlider(d, v);
    });
    sliderInputs.set(d.key, input);
    container.appendChild(wrap);
  }
}

function avgWageOffer(): number {
  return economy.firms.reduce((a, f) => a + f.wageOffer, 0) / economy.firms.length;
}

function applySlider(d: SliderDef, v: number): void {
  if (d.key === "minimumWagePct") {
    minimumWagePct = v;
    economy.setPolicy({ minimumWage: v * avgWageOffer() });
    economy.log(v === 0 ? "Minimum wage abolished." : `Minimum wage set to ${Math.round(v * 100)}% of the average wage.`);
  } else {
    economy.setPolicy({ [d.key]: v } as Partial<PolicyConfig>);
    economy.log(`${d.label} set to ${d.format(v)}.`);
    // Total spending and the budgets it is made of move together.
    if (d.key === "govSpendingShare" || d.system === "services") syncSliders([...fiscal, ...services]);
  }
  // Collapse runs of slider moves into one log line.
  const ev = economy.events;
  if (ev.length >= 2 && ev[ev.length - 2].month === economy.month && ev[ev.length - 2].text.startsWith(d.label)) {
    ev.splice(ev.length - 2, 1);
  }
  renderEvents();
}

/** The minimum wage as a share of today's average pay, to the nearest slider step. */
function minimumWageShare(e: Economy): number {
  const avg = e.averageWageOffer();
  return avg > 0 ? Math.round((e.policy.minimumWage / avg) * 20) / 20 : 0;
}

function syncSliders(defs: SliderDef[]): void {
  for (const d of defs) {
    const input = sliderInputs.get(d.key)!;
    const v = d.key === "minimumWagePct" ? minimumWagePct : (economy.policy[d.key] as number);
    input.value = String(v);
    input.closest("label")!.querySelector("output")!.textContent = d.format(v);
  }
}

function syncSlidersFromPolicy(): void {
  // A governing party moves the minimum wage with average pay, so read it back as a share.
  if (economy.partyGoverns) minimumWagePct = minimumWageShare(economy);
  syncSliders([...fiscal, ...services, ...schooling, ...benefits, ...population, ...trade, ...monetary, ...markets]);
  const taylor = $<HTMLInputElement>("taylor");
  taylor.checked = economy.policy.taylorRule;
  updateRuleVisibility();
  updateGovLock();
}

/** When parties run the government, their sliders are read-only and follow what the party does. */
function updateGovLock(): void {
  const locked = economy.partyGoverns;
  document.querySelectorAll<HTMLElement>("[data-gov-controlled]").forEach((el) => {
    el.classList.toggle("locked", locked);
    el.querySelector("input")!.disabled = locked;
  });
  const note = $("fiscal-locked");
  note.hidden = !locked;
  const inc = economy.politics.incumbent;
  if (locked && inc !== "you") {
    note.textContent = `The ${parties[inc].name} sets these${economy.systems.services ? ", the public services" : ""}, the benefits${economy.schooling.on ? ", student grants and fees" : ""}${economy.systems.countries ? ", the import tariff" : ""} and the minimum wage while it governs. Watch them move as it carries out its plans. To set them yourself, choose "You decide" under Politics.`;
  }
}

/** In a currency union, this country's central bank settings are only one voice among several. */
function updateSharedBank(): void {
  const u = world.unionOf(selectedCountry);
  const note = $("shared-bank");
  note.hidden = !u?.currency;
  if (u?.currency) {
    note.textContent = `The ${u.name} has one central bank. It sets one rate for all members: the average of what each would choose, weighted by the size of its economy. These settings are ${world.countries[selectedCountry].def.name}'s say in it.`;
  }
}

function updateRuleVisibility(): void {
  const rule = economy.policy.taylorRule;
  document.querySelectorAll<HTMLElement>("[data-manual-only]").forEach((el) => (el.hidden = rule));
  document.querySelectorAll<HTMLElement>("[data-rule-only]").forEach((el) => (el.hidden = !rule));
}

// ------------------------------------------------------------ charts

interface MacroChartDef {
  title: string;
  subtitle: string;
  format: (v: number) => string;
  tipFormat?: (v: number) => string;
  includeZero?: boolean;
  /** Shown only while this part of the model is switched on. */
  system?: SystemId;
  series: Array<{ label: string; color: string; get: (s: MacroSnapshot, e: Economy) => number; dashed?: boolean; smooth?: number; system?: SystemId; /** Label while life stages are off. */ without?: string }>;
}

const macroDefs: MacroChartDef[] = [
  {
    title: "Real GDP",
    subtitle: "Units produced per month (3-month average).",
    format: num,
    includeZero: true,
    series: [{ label: "Real GDP", color: "--series-1", get: (s) => s.realGdp, smooth: 3 }],
  },
  {
    title: "Inflation and interest rates",
    subtitle: "Year-on-year price change, the policy rate and the target.",
    format: (v) => pct(v, 0),
    tipFormat: (v) => pct(v, 1),
    series: [
      { label: "Inflation", color: "--series-2", get: (s) => s.inflation },
      { label: "Policy rate", color: "--series-1", get: (s) => s.policyRate },
      { label: "Target", color: "--text-secondary", get: (_s, e) => e.policy.inflationTarget, dashed: true },
    ],
  },
  {
    title: "Unemployment",
    subtitle: "Share of the workforce without a job.",
    format: (v) => pct(v, 0),
    tipFormat: (v) => pct(v, 1),
    includeZero: true,
    series: [{ label: "Unemployment", color: "--series-2", get: (s) => s.unemployment }],
  },
  {
    title: "Spending",
    subtitle: "Who buys the output: households, firms, government (3-month average).",
    format: num,
    includeZero: true,
    series: [
      { label: "Consumption", color: "--series-1", get: (s) => s.consumption, smooth: 3 },
      { label: "Investment", color: "--series-2", get: (s) => s.investment, smooth: 3 },
      { label: "Government", color: "--series-3", get: (s) => s.govPurchases, smooth: 3 },
    ],
  },
  {
    title: "Trade with other countries",
    system: "countries",
    subtitle: "Goods sold abroad and bought from abroad each month (3-month average).",
    format: num,
    includeZero: true,
    series: [
      { label: "Exports", color: "--series-1", get: (s) => s.exportUnits, smooth: 3 },
      { label: "Imports", color: "--series-2", get: (s) => s.importUnits, smooth: 3 },
    ],
  },
  {
    title: "Exchange rate",
    system: "countries",
    subtitle: "Value of the currency against the others (100 = month 0).",
    format: (v) => v.toFixed(0),
    tipFormat: (v) => v.toFixed(1),
    series: [{ label: "Currency", color: "--series-1", get: (s) => s.currency * 100 }],
  },
  {
    title: "Real wage",
    subtitle: "Average monthly wage in units of goods (6-month average).",
    format: num,
    series: [{ label: "Real wage", color: "--series-1", get: (s) => s.realWage, smooth: 6 }],
  },
  {
    title: "Government debt",
    subtitle: "As a share of annual GDP.",
    format: (v) => pct(v, 0),
    includeZero: true,
    series: [{ label: "Debt / GDP", color: "--series-1", get: (s) => s.debtToGdp, smooth: 3 }],
  },
  {
    title: "Inequality",
    subtitle: "Gini coefficient (0 = equal, 1 = one household has everything).",
    format: (v) => v.toFixed(2),
    series: [
      { label: "Wealth Gini", color: "--series-1", get: (s) => s.wealthGini },
      { label: "Income Gini", color: "--series-2", get: (s) => s.incomeGini, smooth: 3 },
    ],
  },
  {
    title: "Benefits",
    subtitle: "What the government pays households, as a share of GDP (3-month average).",
    format: (v) => pct(v, 0),
    tipFormat: (v) => pct(v, 1),
    includeZero: true,
    series: [
      { label: "Pensions", color: "--series-1", get: (s) => s.pensions / s.nominalGdp, smooth: 3, system: "lifeStages" },
      { label: "Unemployment and sickness", without: "Unemployment", color: "--series-2", get: (s) => (s.unemploymentBenefits + s.sicknessBenefits) / s.nominalGdp, smooth: 3 },
      { label: "Children, housing, students and basic income", without: "Basic income", color: "--series-3", get: (s) => (s.childBenefits + s.housingBenefits + s.studentGrants + s.basicIncomes) / s.nominalGdp, smooth: 3 },
    ],
  },
  {
    title: "Poverty",
    system: "lifeStages",
    subtitle: "Share living on less than 60% of the typical income, after rent (3-month average).",
    format: (v) => pct(v, 0),
    tipFormat: (v) => pct(v, 1),
    includeZero: true,
    series: [
      { label: "Everyone", color: "--series-1", get: (s) => s.poverty, smooth: 3 },
      { label: "Children", color: "--series-2", get: (s) => s.childPoverty, smooth: 3 },
      { label: "Pensioners", color: "--series-3", get: (s) => s.pensionerPoverty, smooth: 3 },
    ],
  },
  {
    title: "Education",
    system: "schooling",
    subtitle: "Working-age people by highest qualification, and those studying now.",
    format: (v) => pct(v, 0),
    tipFormat: (v) => pct(v, 1),
    includeZero: true,
    series: [
      { label: "University", color: "--series-1", get: (s) => s.universityShare },
      { label: "College", color: "--series-2", get: (s) => s.collegeShare },
      { label: "Studying now", color: "--series-3", get: (s) => s.students / (s.adults * (1 - s.retiredShare)) },
    ],
  },
  {
    title: "What studying pays",
    system: "schooling",
    subtitle: "Average pay by highest qualification, compared with school-leavers (6-month average).",
    format: (v) => pct(v, 0),
    series: [
      { label: "University", color: "--series-1", get: (s) => s.universityPay, smooth: 6 },
      { label: "College", color: "--series-2", get: (s) => s.collegePay, smooth: 6 },
      { label: "School only", color: "--text-secondary", get: () => 1, dashed: true },
    ],
  },
  {
    title: "Population",
    system: "population",
    subtitle: "How many people there are, by stage of life.",
    format: (v) => Math.round(v).toLocaleString("en-GB"),
    includeZero: true,
    series: [
      { label: "Working age", color: "--series-1", get: (s) => s.adults * (1 - s.retiredShare) },
      { label: "Children", color: "--series-2", get: (s) => s.children },
      { label: "Pensioners", color: "--series-3", get: (s) => s.adults * s.retiredShare },
    ],
  },
  {
    title: "Births and deaths",
    system: "population",
    subtitle: "Per year (3-year average).",
    format: (v) => Math.round(v).toLocaleString("en-GB"),
    includeZero: true,
    series: [
      { label: "Births", color: "--series-2", get: (s) => s.births * 12, smooth: 36 },
      { label: "Deaths", color: "--series-1", get: (s) => s.deaths * 12, smooth: 36 },
    ],
  },
  {
    title: "Shadow economy",
    system: "shadow",
    subtitle: "Undeclared work, smuggled goods and the tax they cost (3-month average).",
    format: (v) => pct(v, 0),
    tipFormat: (v) => pct(v, 1),
    includeZero: true,
    series: [
      { label: "Workers off the books", color: "--series-1", get: (s) => s.undeclaredShare, smooth: 3 },
      { label: "Imports smuggled in", color: "--series-2", get: (s) => (s.importUnits > 0 ? s.smuggledUnits / s.importUnits : 0), smooth: 3, system: "countries" },
      { label: "Tax dodged, share of GDP", color: "--series-3", get: (s) => s.taxGap, smooth: 3 },
    ],
  },
  {
    title: "Public mood",
    system: "politics",
    subtitle: "Who would back the government, and the left-right split, in polls each month.",
    format: (v) => pct(v, 0),
    includeZero: true,
    series: [
      { label: "Back the government", color: "--series-1", get: (s) => s.approval },
      { label: "Prefer the Fairness Party", color: "--series-2", get: (s) => s.fairnessShare },
      { label: "50%", color: "--text-secondary", get: () => 0.5, dashed: true },
    ],
  },
  {
    title: "Bank lending",
    subtitle: "What is owed to the banks. Credit booms tend to come before busts.",
    format: num,
    includeZero: true,
    series: [
      { label: "Firms", color: "--series-1", get: (s) => s.firmLoans },
      { label: "Households", color: "--series-2", get: (s) => s.householdLoans, system: "householdLoans" },
    ],
  },
];

function smooth(values: number[], window: number): number[] {
  if (window <= 1) return values;
  const out: number[] = [];
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i];
    if (i >= window) sum -= values[i - window];
    out.push(sum / Math.min(i + 1, window));
  }
  return out;
}

const macroCharts: Array<{ def: MacroChartDef; chart: LineChart }> = [];

function buildMacroCharts(): void {
  const grid = $("macro-charts");
  for (const def of macroDefs) {
    const fig = document.createElement("figure");
    fig.className = "card";
    if (def.system) fig.dataset.system = def.system;
    const help = chartHelp[def.title];
    fig.innerHTML = `<figcaption><h3>${def.title}${help ? tipIcon(help, def.title) : ""}</h3><p>${def.subtitle}</p>${def.series.length > 1 ? '<div class="legend"></div>' : ""}</figcaption><div class="plot"><canvas></canvas></div>`;
    grid.appendChild(fig);
    const chart = new LineChart(fig.querySelector("canvas")!, {
      format: def.format,
      tipFormat: def.tipFormat,
      xLabel: (i) => shortMonth(visibleHistory()[i]?.month ?? i),
      includeZero: def.includeZero,
      legend: fig.querySelector<HTMLElement>(".legend"),
    });
    macroCharts.push({ def, chart });
  }
}

let wealthHist: Histogram;
let lorenzChart: LineChart;
let firmScatter: Scatter;
/** Firm generation behind each scatter point, so a click can open that firm. */
let scatterFirms: number[] = [];

function buildMicroCharts(): void {
  wealthHist = new Histogram($<HTMLCanvasElement>("wealth-hist"), num, "households");
  lorenzChart = new LineChart($<HTMLCanvasElement>("lorenz"), {
    format: (v) => pct(v, 0),
    xLabel: (i) => `Poorest ${i * 2}%`,
    includeZero: true,
    legend: $("lorenz-legend"),
  });
  firmScatter = new Scatter($<HTMLCanvasElement>("firm-scatter"), (v) => v.toFixed(0), (v) => v.toFixed(2), "Workers", "Price");
  firmScatter.onSelect = (i) => {
    inspector.open({ kind: "firm", generation: scatterFirms[i] });
    render();
  };
}

// ------------------------------------------------------------ rendering

function renderKpis(): void {
  const h = economy.history;
  const s = h[h.length - 1];
  const avg = (k: keyof MacroSnapshot, from: number, to: number) => {
    const slice = h.slice(Math.max(0, from), Math.max(1, to));
    return slice.reduce((a, x) => a + (x[k] as number), 0) / slice.length;
  };
  const n = h.length;
  const gdpNow = avg("realGdp", n - 12, n);
  const gdpPrev = n >= 24 ? avg("realGdp", n - 24, n - 12) : NaN;
  const growth = gdpNow / gdpPrev - 1;
  const total = (k: "births" | "deaths") => h.slice(-12).reduce((a, x) => a + x[k], 0);
  const tiles: Array<{ label: string; value: string; note: string; system?: SystemId }> = [
    { label: "GDP growth", value: Number.isFinite(growth) ? pct(growth) : "–", note: "last 12 months vs. the 12 before" },
    { label: "Inflation", value: pct(s.inflation), note: `target ${pct(economy.policy.inflationTarget)}` },
    { label: "Unemployment", value: pct(s.unemployment), note: `${economy.households.filter((x) => x.employer === null && x.studying === null && !isRetired(x, economy.structural)).length} people` },
    { label: "Policy rate", value: pct(s.policyRate, 2), note: economy.sharedRate !== null ? `shared by the ${world.unionOf(selectedCountry)?.name}` : economy.policy.taylorRule ? "set by Taylor rule" : "set manually" },
    { label: "Debt / GDP", value: pct(s.debtToGdp, 0), note: governmentNote(s, avg("deficitToGdp", n - 12, n)) },
    { label: "Trade balance", value: pct(avg("tradeBalance", n - 12, n)), note: "exports − imports, share of GDP", system: "countries" },
    { label: "Wealth Gini", value: s.wealthGini.toFixed(2), note: `top 10% own ${pct(s.top10WealthShare, 0)}` },
    { label: "Poverty", value: pct(avg("poverty", n - 3, n)), note: `children ${pct(avg("childPoverty", n - 3, n), 0)}, pensioners ${pct(avg("pensionerPoverty", n - 3, n), 0)}`, system: "lifeStages" },
    { label: "Population", value: (s.adults + s.children).toLocaleString("en-GB"), note: `${total("births")} born, ${total("deaths")} died in 12 months`, system: "population" },
    { label: "Students", value: num(s.students), note: `${pct(s.universityShare, 0)} of working-age people have a degree`, system: "schooling" },
    { label: "Undeclared work", value: pct(avg("undeclaredShare", n - 3, n)), note: `tax dodged ${pct(avg("taxGap", n - 12, n))} of GDP`, system: "shadow" },
    { label: "Approval", value: pct(s.approval, 0), note: approvalNote(), system: "politics" },
  ];
  // Phones keep these four in sight above the sliders.
  $("glance").innerHTML = ["GDP growth", "Inflation", "Unemployment", "Debt / GDP"]
    .map((label) => `<div><span class="kpi-label">${label}</span><b>${tiles.find((t) => t.label === label)!.value}</b></div>`)
    .join("");
  $("kpis").innerHTML = tiles
    .map((t) => `<div class="kpi"${t.system ? ` data-system="${t.system}"` : ""}><span class="kpi-label">${t.label}${kpiHelp[t.label] ? tipIcon(kpiHelp[t.label], t.label) : ""}</span><span class="kpi-value">${t.value}</span><span class="kpi-note">${t.note}</span></div>`)
    .join("");
}

/** What the government owes or holds in money, and whether that is getting better or worse. */
function governmentNote(s: MacroSnapshot, deficit: number): string {
  const b = s.governmentBalance;
  return `${b < 0 ? "owes" : "holds"} ${num(Math.abs(b))} · ${deficit < 0 ? "surplus" : "deficit"} ${pct(Math.abs(deficit))} of GDP`;
}

function approvalNote(): string {
  const pol = economy.politics;
  if (economy.policy.government === "you") return "back how things are run";
  const who = pol.incumbent === "you" ? "You" : parties[pol.incumbent].name.replace(" Party", "");
  return `${who} govern${pol.incumbent === "you" ? "" : "s"} · vote in ${duration(pol.monthsToElection)}`;
}

/** "2y 3m" style duration. */
function duration(months: number): string {
  const y = Math.floor(months / 12);
  const m = months % 12;
  if (y === 0) return `${m}m`;
  return m === 0 ? `${y}y` : `${y}y ${m}m`;
}

// ------------------------------------------------------------ politics

const partyColor: Record<PartyId, string> = { fairness: "var(--series-2)", enterprise: "var(--series-1)" };

function partyChip(id: PartyId | "you"): string {
  if (id === "you") return `<span class="party-chip" style="--c: var(--series-3)">You</span>`;
  return `<span class="party-chip" style="--c: ${partyColor[id]}">${parties[id].name}</span>`;
}

function buildPartyCards(): void {
  const row = (label: string, v: string, system?: SystemId) => `<li${system ? ` data-system="${system}"` : ""}>${label}: ${v}</li>`;
  $("party-cards").innerHTML = (Object.keys(parties) as PartyId[])
    .map((id) => {
      const p = parties[id];
      const t = platformWith(id, world.systems);
      return `<div class="party-card">${partyChip(id)}<p>${p.leaning === "left" ? "Left-leaning." : "Right-leaning."} ${p.pitch}</p><ul>
        ${row("Income tax", pct0(t.incomeTax))}${row("Corporate tax", pct0(t.corporateTax))}${row("Government spending", pct0(t.govSpendingShare))}${row("Favours", favouredServices(id).map((s) => serviceDefs.find((d) => d.id === s)!.name.toLowerCase()).join(", "), "services")}
        ${row("Unemployment benefit", pct0(t.benefitReplacement))}${row("Minimum wage", t.minimumWagePct ? `${pct0(t.minimumWagePct)} of avg pay` : "none")}
        ${row("Student grant", ofAvgPay(t.studentGrant), "schooling")}${row("College and university fees", t.studyFee ? ofAvgPay(t.studyFee) : "none", "schooling")}
        ${row("State pension", ofAvgPay(t.pension), "lifeStages")}${row("Child benefit", ofAvgPay(t.childBenefit), "lifeStages")}
        ${row("Housing benefit", `${pct0(t.housingBenefit)} of rent`, "lifeStages")}${row("Sickness benefit", `${pct0(t.sicknessBenefit)} of usual pay`, "lifeStages")}
        ${row("Tax and customs checks", pct0(t.enforcement)).replace("<li>", '<li data-system="shadow">')}${row("Tax-free allowance", t.taxFreeAllowance ? `${pct0(t.taxFreeAllowance)} of avg pay` : "none")}${row("Wealth tax", t.wealthTax ? `${(t.wealthTax * 100).toFixed(1)}% a year` : "none")}
        ${row("In a slump", `raises spending by ${pct0(p.stimulus)} of output`)}${row("Cuts back when debt passes", `${pct0(p.debtLimit)} of GDP`)}
      </ul></div>`;
    })
    .join("");
}

function renderPolitics(): void {
  const pol = economy.politics;
  const p = economy.policy;
  $<HTMLSelectElement>("gov-mode").value = p.government;
  $<HTMLSelectElement>("election-every").value = String(p.electionEvery);
  $<HTMLInputElement>("cb-independent").checked = p.independentCentralBank;
  $("election-every-label").hidden = p.government === "you";
  ($("cb-independent").closest(".toggle") as HTMLElement).hidden = p.government !== "parties";
  $("cb-independent").closest(".politics-row")!.toggleAttribute("hidden", p.government === "you");

  const meter = (label: string, v: number) =>
    `<div class="approval"><div class="approval-head"><span>${label}</span><b>${pct(v, 0)}</b></div><div class="meter${v < 0.5 ? " losing" : ""}"><span style="width:${(v * 100).toFixed(1)}%"></span></div></div>`;
  const complaint = pol.grievance ? `<div class="muted">Biggest complaint: ${pol.grievance}.</div>` : "";
  if (p.government === "you") {
    setHtml($("politics-status"), meter("People who like how things are run", pol.approval) + complaint);
    return;
  }
  const inc = pol.incumbent;
  const doing: Record<string, string> = {
    stimulus: "Spending more to fight unemployment.",
    austerity: "Cutting spending and raising taxes to bring debt down.",
    cooling: "Trimming spending to cool inflation.",
    giveaway: "Cutting taxes and spending more to win the coming election.",
    platform: "Carrying out its plans.",
  };
  const last = pol.elections[pol.elections.length - 1];
  const lastLine = last
    ? `<div class="muted">Last election ${duration(economy.month - last.month)} ago: ${last.winner === last.incumbent ? "re-elected" : "change of government"} (${pct(last.winner === last.incumbent ? last.incumbentShare : 1 - last.incumbentShare, 0)} of the vote).</div>`
    : "";
  setHtml($("politics-status"), `
    <div class="gov-line">Governing: ${partyChip(inc)} <span class="muted">for ${duration(pol.monthsInOffice)}</span></div>
    ${inc !== "you" ? `<div class="muted">${doing[pol.stance]}</div>` : ""}
    ${meter(`Would vote for ${inc === "you" ? "you" : "them"} today${pol.approval >= 0.5 ? " (would win)" : " (would lose)"}`, pol.approval)}
    ${complaint}
    <div class="gov-line">Next election in <b>${duration(pol.monthsToElection)}</b></div>
    ${lastLine}
    <div class="actions"><button type="button" id="hold-election" data-tip="${escapeAttr(controlHelp["hold-election"])}">Hold an election now</button></div>`);
}

/** Replace an element's HTML only when it changed, so hovering a tooltip inside it isn't interrupted every tick. */
const shownHtml = new WeakMap<HTMLElement, string>();
function setHtml(el: HTMLElement, html: string): void {
  if (shownHtml.get(el) === html) return;
  shownHtml.set(el, html);
  el.innerHTML = html;
}

function wirePolitics(): void {
  buildPartyCards();
  $("politics-status").addEventListener("click", (ev) => {
    if (!(ev.target as HTMLElement).closest("#hold-election")) return;
    economy.politics.holdElection(economy);
    syncSlidersFromPolicy();
    render();
  });
  $<HTMLSelectElement>("gov-mode").addEventListener("change", (ev) => {
    economy.setGovernment((ev.target as HTMLSelectElement).value as GovernmentMode);
    syncSlidersFromPolicy();
    render();
  });
  $<HTMLSelectElement>("election-every").addEventListener("change", (ev) => {
    const months = Number((ev.target as HTMLSelectElement).value);
    economy.setPolicy({ electionEvery: months });
    economy.politics.monthsToElection = Math.min(economy.politics.monthsToElection, months);
    economy.log(`Elections now every ${months / 12} years.`);
    render();
  });
  $<HTMLInputElement>("cb-independent").addEventListener("change", (ev) => {
    const on = (ev.target as HTMLInputElement).checked;
    economy.setPolicy({ independentCentralBank: on });
    economy.log(on ? "The central bank becomes independent again." : "The central bank loses its independence: the government can lean on it.");
    render();
  });
}

/** History from month 0 on (the burn-in's last year is kept only for year-on-year maths). */
function visibleHistory(): MacroSnapshot[] {
  return economy.history.filter((s) => s.month >= 0);
}

function renderMacro(): void {
  const h = visibleHistory();
  const on = (system?: SystemId) => !system || isRunning(economy.systems, system);
  for (const { def, chart } of macroCharts) {
    if (!on(def.system)) continue;
    const series: Series[] = def.series.filter((sd) => on(sd.system)).map((sd) => ({
      label: (!on("lifeStages") && sd.without) || sd.label,
      color: sd.color,
      dashed: sd.dashed,
      values: smooth(
        h.map((s) => sd.get(s, economy)),
        sd.smooth ?? 1,
      ),
    }));
    chart.setData(series);
  }
}

function renderMicro(): void {
  const wealth = economy.households.map((x) => x.cash);
  wealthHist.setValues(wealth);
  const curve = lorenz(wealth, 50);
  lorenzChart.setData([
    { label: "Actual", color: "--series-1", values: curve.map(([, y]) => y) },
    { label: "Perfect equality", color: "--text-secondary", values: curve.map(([x]) => x), dashed: true },
  ]);
  scatterFirms = economy.firms.map((f) => f.generation);
  firmScatter.setPoints(
    economy.firms.map((f) => ({
      x: f.workers.length,
      y: f.price,
      label: `Firm #${f.generation} (age ${Math.floor(f.age / 12)}y ${f.age % 12}m). Click to zoom in.`,
    })),
  );

  const top = [...economy.firms].sort((a, b) => b.workers.length - a.workers.length).slice(0, 10);
  $("firm-table").innerHTML =
    `<thead><tr><th>Firm</th><th>Age</th><th>Workers</th><th>Price</th><th>Markup</th><th>Wage offer</th><th>Monthly sales</th><th>Cash</th><th>Debt</th></tr></thead><tbody>` +
    top
      .map(
        (f) =>
          `<tr class="clickable${selected("firm", f.generation) ? " selected" : ""}" data-firm="${f.generation}" tabindex="0" title="Zoom in on firm #${f.generation}"><td>#${f.generation}</td><td>${Math.floor(f.age / 12)}y</td><td>${f.workers.length}</td><td>${f.price.toFixed(2)}</td><td>${pct(f.markup, 0)}</td><td>${num(f.wageOffer)}</td><td>${num(f.revenue)}</td><td>${num(f.cash)}</td><td>${num(f.loan)}</td></tr>`,
      )
      .join("") +
    "</tbody>";

  $("household-table").innerHTML =
    `<thead><tr><th>Household</th><th data-system="lifeStages">Age</th><th data-system="lifeStages">Children</th><th>Skill</th><th data-system="schooling">Education</th><th>Status</th><th>Monthly wage</th><th>Benefits</th><th data-system="lifeStages">Rent</th><th>Income<span data-system="lifeStages"> after rent</span></th><th>Spending</th><th>Savings</th><th data-system="householdLoans">Debt</th><th>Owns</th></tr></thead><tbody>` +
    shownHouseholds()
      .map((id) => {
        const x = economy.household(id);
        const status =
          isRetired(x, economy.structural)
            ? `<span class="badge">Retired</span>`
            : x.studying !== null
            ? `<span class="badge">At ${studies[x.studying].name}</span>`
            : x.employer === null
            ? `<span class="badge warn">Unemployed ${x.monthsUnemployed}m</span>`
            : x.sick
              ? `<span class="badge">Off sick from firm #${economy.firms[x.employer].generation}</span>`
              : `<span class="badge ok">At firm #${economy.firms[x.employer].generation}</span>`;
        return `<tr class="clickable${selected("household", x.id) ? " selected" : ""}" data-hh="${x.id}" tabindex="0" title="Zoom in on household #${x.id}"><td>#${x.id}</td><td data-system="lifeStages">${Math.floor(x.age / 12)}</td><td data-system="lifeStages">${x.children.length || "–"}</td><td>${x.skill.toFixed(2)}</td><td data-system="schooling">${educationNames[x.education]}</td><td>${status}</td><td>${x.employer === null || x.sick ? "–" : num(x.wage)}</td><td>${x.benefits > 0 ? num(x.benefits) : "–"}</td><td data-system="lifeStages">${x.renter ? num(x.rent) : "–"}</td><td>${num(x.income)}</td><td>${num(x.consumption)}</td><td>${num(x.cash)}</td><td data-system="householdLoans">${num(x.loan)}</td><td>${pct(x.ownership, 2)} of firms</td></tr>`;
      })
      .join("") +
    "</tbody>";
}

function renderBanks(): void {
  const { banking, policy } = economy;
  const customers = banking.banks.map(() => ({ households: 0, firms: 0, savings: 0 }));
  for (const h of economy.households) {
    customers[h.bank].households++;
    customers[h.bank].savings += h.cash;
  }
  for (const f of economy.firms) {
    customers[f.bank].firms++;
    customers[f.bank].savings += f.cash;
  }
  $("bank-table").innerHTML =
    `<thead><tr><th>Bank</th><th>Age</th><th>People</th><th>Firms</th><th>Savings</th><th>Firm loans</th><th data-system="householdLoans">Household loans</th><th>Firm rate</th><th data-system="householdLoans">Household rate</th><th>Savings rate</th><th>Capital / loans</th><th>Health</th></tr></thead><tbody>` +
    banking.banks
      .map((b, i) => {
        const loans = b.firmLoans + b.householdLoans;
        const ratio = loans > 0 ? bankEquity(b) / loans : Infinity;
        const health =
          ratio < policy.capitalRequirement
            ? `<span class="badge warn">Can't lend</span>`
            : ratio < 1.2 * policy.capitalRequirement
              ? `<span class="badge">Near its limit</span>`
              : `<span class="badge ok">Healthy</span>`;
        const c = customers[i];
        const capital = !Number.isFinite(ratio) ? "–" : ratio > 2 ? "over 200%" : pct(ratio, 0);
        return `<tr><td>${b.name}</td><td>${Math.floor(b.age / 12)}y</td><td>${c.households}</td><td>${c.firms}</td><td>${num(c.savings)}</td><td>${num(b.firmLoans)}</td><td data-system="householdLoans">${num(b.householdLoans)}</td><td>${pct(banking.firmRate(b))}</td><td data-system="householdLoans">${pct(banking.householdRate(b))}</td><td>${pct(banking.depositRate(b))}</td><td>${capital}</td><td>${health}</td></tr>`;
      })
      .join("") +
    "</tbody>";
}

/** The sample, plus the household being inspected so it stays in view. */
function shownHouseholds(): number[] {
  // Someone still alive takes the row of anyone who has died.
  sampleHouseholds = sampleHouseholds.filter((id) => economy.householdById(id));
  while (sampleHouseholds.length < Math.min(6, economy.households.length)) {
    const { id } = randomHousehold();
    if (!sampleHouseholds.includes(id)) sampleHouseholds.push(id);
  }
  const sel = inspector.current;
  if (sel?.kind === "household" && economy.householdById(sel.id) && !sampleHouseholds.includes(sel.id)) return [sel.id, ...sampleHouseholds.slice(0, 5)];
  return sampleHouseholds;
}

function selected(kind: "firm" | "household", key: number): boolean {
  const sel = inspector.current;
  if (!sel || sel.kind !== kind) return false;
  return sel.kind === "firm" ? sel.generation === key : sel.id === key;
}

function renderEvents(): void {
  const list = $("events");
  const recent = economy.events.slice(-12).reverse();
  $("glance-event").innerHTML = recent.length === 0 ? "Change something, then press Run." : `${shortMonth(recent[0].month)}: ${recent[0].text}`;
  list.innerHTML =
    recent.length === 0
      ? `<li class="muted">Move a slider or trigger a shock, then run the economy and watch what follows.</li>`
      : recent.map((e) => `<li><span class="muted">${shortMonth(e.month)}</span> ${e.text}</li>`).join("");
}

function renderStory(): void {
  const story = tellStory(economy);
  setHtml($("story"), `${scenarioBanner()}
    <div class="story-head">
      <h2>What's happening${selectedCountry === 0 ? "" : ` in ${world.countries[selectedCountry].def.name}`} <span class="story-badge ${story.tone}">${story.headline}</span></h2>
      <span class="muted">${story.period}</span>
    </div>
    <ul class="story-list">${story.sentences.map((s) => `<li>${s}</li>`).join("")}</ul>`);
}

function scenarioBanner(): string {
  return activeScenario
    ? `<div class="scenario-banner">
        <div><b>Scenario: ${activeScenario.title}.</b> ${activeScenario.intro(world.home.structural.shockScale)}</div>
        <div><b>What to watch:</b> ${activeScenario.watch}</div>
        <button type="button" class="link" data-scenario-close>Hide</button>
      </div>`
    : "";
}

const finances = new FinancesView($("finances"), {
  economy: () => economy,
  history: visibleHistory,
  num,
  pct,
  shortMonth,
  smooth,
  setHtml,
});

// ------------------------------------------------------------ countries

const view = new WorldView($("world-content"), {
  world: () => world,
  open: (i) => {
    selectCountry(i);
    showTab("now", true);
    window.scrollTo({ top: 0 });
  },
  pct,
  shortMonth,
  partyChip,
});

/** The country last scrolled to in the bar (-1 for the world). */
let barShows = 0;

function renderCountryBar(): void {
  const button = (label: string, dot: string, on: boolean, data: string, tip: string) =>
    `<button type="button" ${data} aria-pressed="${on}" data-tip="${escapeAttr(tip)}">${dot}${label}</button>`;
  setHtml(
    $("country-bar"),
    button("World", "", worldView, "data-world", "Compare the countries and see the trade between them.") +
      world.countries
        .map((c, i) =>
          button(
            i === 0 ? `${c.def.name} (home)` : c.def.name,
            `<span class="country-dot" style="--c: var(${countryColor(c)})"></span>`,
            !worldView && i === selectedCountry,
            `data-pick="${i}"`,
            c.def.about,
          ),
        )
        .join("") +
      `<span class="muted">${worldView ? "" : world.countries[selectedCountry].def.about}</span>`,
  );
  // On a phone the bar is one row that scrolls sideways: keep the chosen one in sight.
  const chosen = worldView ? -1 : selectedCountry;
  if (chosen !== barShows) {
    barShows = chosen;
    const bar = $("country-bar");
    const b = bar.querySelector<HTMLElement>('[aria-pressed="true"]')!;
    bar.scrollLeft = b.offsetLeft - (bar.clientWidth - b.offsetWidth) / 2;
  }
}

/** Show one country's own dashboard. Every control then acts on that country. */
function selectCountry(i: number): void {
  const changed = i !== selectedCountry;
  if (changed) {
    minimumWagePcts[selectedCountry] = minimumWagePct;
    minimumWagePct = minimumWagePcts[i];
    selectedCountry = i;
    economy = world.countries[i].economy;
    inspector.close();
    pickHouseholds();
  }
  worldView = false;
  syncSlidersFromPolicy();
  render();
}

function showWorld(): void {
  worldView = true;
  inspector.close();
  render();
}

function wireCountries(): void {
  $("country-bar").addEventListener("click", (ev) => {
    const b = (ev.target as HTMLElement).closest<HTMLButtonElement>("button");
    if (!b) return;
    if (b.dataset.pick === undefined) showWorld();
    else selectCountry(Number(b.dataset.pick));
    // The bar was redrawn: keep keyboard focus on the button just used.
    $("country-bar").querySelector<HTMLElement>('[aria-pressed="true"]')?.focus({ preventScroll: true });
  });
  document.addEventListener("click", (ev) => {
    if (!(ev.target as HTMLElement).closest("[data-scenario-close]")) return;
    activeScenario = null;
    render();
  });

  const wrap = document.createElement("label");
  wrap.className = "slider";
  const show = (v: number) => (v === 0 ? "Closed borders" : pct0(v));
  wrap.innerHTML = `<span class="slider-head"><span>Openness to trade${tipIcon(sliderHelp.openness, "openness to trade")}</span><output>${show(world.openness)}</output></span>
    <input type="range" min="0" max="0.8" step="0.05" value="${world.openness}" />
    <small>Weight people give to foreign goods. 0 closes all borders.</small>`;
  const input = wrap.querySelector("input")!;
  input.addEventListener("input", () => {
    world.openness = Number(input.value);
    wrap.querySelector("output")!.textContent = show(world.openness);
    render();
  });
  $("world-trade").appendChild(wrap);
  $<HTMLInputElement>("retaliation").addEventListener("change", (ev) => {
    world.retaliation = (ev.target as HTMLInputElement).checked;
  });
}

// ------------------------------------------------------------ unions

/** The union being put together in the "new union" form. */
const emptyDraft = (): Omit<Union, "id"> => ({ name: "", members: [], currency: false, budget: false });
let draft = emptyDraft();
const freshUnionNames = ["Harbour Union", "Four Seas Union", "Meridian Union", "Compass Union"];

function suggestedUnionName(): string {
  return freshUnionNames.find((n) => !world.unions.some((u) => u.name === n)) ?? "Union";
}

function unionFields(u: Omit<Union, "id">, key: string): string {
  const members = world.countries
    .map((c, i) => {
      const other = world.unionOf(i);
      const elsewhere = other && String(other.id) !== key ? ` title="Now in the ${escapeAttr(other.name)}. Ticking moves it."` : "";
      return `<label${elsewhere}><input type="checkbox" data-member="${i}"${u.members.includes(i) ? " checked" : ""} /><span class="country-dot" style="--c: var(${countryColor(c)})"></span>${c.def.name}</label>`;
    })
    .join("");
  const option = (id: "currency" | "budget", label: string) =>
    `<span class="toggle"><label><input type="checkbox" data-option="${id}"${u[id] ? " checked" : ""} /> ${label}</label>${tipIcon(unionHelp[id], label.toLowerCase())}</span>`;
  return `<input type="text" maxlength="30" aria-label="Name of the union" placeholder="${suggestedUnionName()}" value="${escapeAttr(u.name)}" />
    <div class="members">${members}</div>${option("currency", "Shared currency")}${option("budget", "Shared budget")}`;
}

function renderUnions(): void {
  // Don't pull the box away from someone typing a name while the world runs.
  const typing = document.activeElement;
  if (typing instanceof HTMLInputElement && typing.type === "text" && $("unions").contains(typing)) return;
  const existing = world.unions
    .map(
      (u) =>
        `<div class="union" data-union="${u.id}">${unionFields(u, String(u.id))}<div><button type="button" data-dissolve>Dissolve</button></div></div>`,
    )
    .join("");
  // A new union needs two countries that aren't in one yet.
  const free = world.countries.filter((_, i) => !world.unionOf(i)).length;
  const form =
    world.unions.length > 0 && free < 2
      ? ""
      : `<div class="union" data-union="new"><b>New union</b>${unionFields(draft, "new")}<div><button type="button" class="primary" data-create${draft.members.length < 2 ? " disabled" : ""}>Create union</button></div>${draft.members.length < 2 ? '<span class="muted">Tick at least two countries.</span>' : ""}</div>`;
  setHtml($("unions"), existing + form);
}

function wireUnions(): void {
  const root = $("unions");
  const card = (ev: Event) => (ev.target as HTMLElement).closest<HTMLElement>("[data-union]");
  /** Redraw everything, then put keyboard focus back on the same control. */
  const changed = (selector: string) => {
    (document.activeElement as HTMLElement | null)?.blur();
    render();
    root.querySelector<HTMLElement>(selector)?.focus({ preventScroll: true });
  };
  root.addEventListener("input", (ev) => {
    const t = ev.target as HTMLInputElement;
    if (t.type === "text" && card(ev)?.dataset.union === "new") draft.name = t.value;
  });
  root.addEventListener("change", (ev) => {
    const t = ev.target as HTMLInputElement;
    const key = card(ev)?.dataset.union;
    if (!key) return;
    const current = key === "new" ? draft : world.unions.find((u) => u.id === Number(key));
    if (!current) return;
    const change: Partial<Omit<Union, "id">> = {};
    let selector = `[data-union="${key}"] `;
    if (t.dataset.member !== undefined) {
      const i = Number(t.dataset.member);
      change.members = t.checked ? [...current.members, i] : current.members.filter((x) => x !== i);
      selector += `[data-member="${i}"]`;
    } else if (t.dataset.option) {
      change[t.dataset.option as "currency" | "budget"] = t.checked;
      selector += `[data-option="${t.dataset.option}"]`;
    } else {
      change.name = t.value;
      selector += "input[type=text]";
    }
    if (key === "new") {
      Object.assign(draft, change);
      // Typing a name changes nothing else on screen; redrawing would swallow a click on Create.
      if (change.name !== undefined) return;
    } else world.updateUnion(Number(key), change);
    changed(selector);
  });
  root.addEventListener("click", (ev) => {
    const t = ev.target as HTMLElement;
    const key = card(ev)?.dataset.union;
    if (t.closest("[data-create]")) {
      const u = world.createUnion({ ...draft, name: draft.name.trim() || suggestedUnionName() });
      if (!u) return;
      draft = emptyDraft();
      changed(`[data-union="${u.id}"] input[type=text]`);
    } else if (t.closest("[data-dissolve]") && key) {
      world.dissolveUnion(Number(key));
      changed('[data-union="new"] input[type=text]');
    }
  });
}

// ------------------------------------------------------------ adding countries

/** The ready-made countries that aren't in the world yet. */
function unusedIdeas(): CountrySpec[] {
  return countryIdeas.filter((idea) => !world.countries.some((c) => c.def.name === idea.name));
}

function wireAddCountry(): void {
  const form = $<HTMLFormElement>("add-country");
  const slider = (id: "households" | "productivity", label: string) => {
    const { min, max, step } = countryLimits[id];
    return `<label class="slider"><span class="slider-head"><span>${label}${tipIcon(addCountryHelp[id], label.toLowerCase())}</span><output></output></span><input type="range" name="${id}" min="${min}" max="${max}" step="${step}" /></label>`;
  };
  form.innerHTML = `
    <label class="field">Start from<select name="idea"></select></label>
    <label class="field">Name<input type="text" name="name" maxlength="16" placeholder="Newland" autocomplete="off" /></label>
    ${slider("households", "Size")}
    ${slider("productivity", "Output per worker")}
    <label class="field"><span>Growth${tipIcon(addCountryHelp.progress, "growth")}</span><select name="progress"><option value="0.5">Slow</option><option value="1">Normal</option><option value="2">Catching up fast</option></select></label>
    <label class="field" data-system="politics"><span>Government${tipIcon(addCountryHelp.party, "government")}</span><select name="party"><option value="fairness">${parties.fairness.name}</option><option value="enterprise">${parties.enterprise.name}</option><option value="">You decide</option></select></label>
    <button type="submit" class="primary">Add country</button>`;
  const field = (name: string) => form.elements.namedItem(name) as HTMLInputElement | HTMLSelectElement;
  const show = () => {
    const output = (name: string, text: string) => (field(name).closest("label")!.querySelector("output")!.textContent = text);
    output("households", `${num(Number(field("households").value))} households`);
    output("productivity", `${pct0(Number(field("productivity").value))} of Arcadia's`);
  };
  const fill = (s: CountrySpec) => {
    field("name").value = s.name;
    field("households").value = String(s.households);
    field("productivity").value = String(s.productivity);
    field("progress").value = String(s.progress);
    field("party").value = s.party ?? "";
    show();
  };
  const own: CountrySpec = { name: "", households: 800, productivity: 1, progress: 1, party: "fairness" };
  /** Offer the next ready-made country. */
  const refill = () => {
    const ideas = unusedIdeas();
    field("idea").innerHTML = [...ideas.map((s) => `<option>${s.name}</option>`), `<option value="">Your own design</option>`].join("");
    fill(ideas[0] ?? own);
  };
  refill();
  form.addEventListener("input", (ev) => {
    if (ev.target === field("idea")) fill(countryIdeas.find((s) => s.name === field("idea").value) ?? own);
    else show();
  });
  form.addEventListener("submit", (ev) => {
    ev.preventDefault();
    const spec: CountrySpec = {
      name: field("name").value,
      households: Number(field("households").value),
      productivity: Number(field("productivity").value),
      progress: Number(field("progress").value),
      party: (field("party").value || null) as CountrySpec["party"],
    };
    const button = form.querySelector<HTMLButtonElement>("button[type=submit]")!;
    button.disabled = true;
    button.textContent = "Building its past…";
    // Simulating the new country's past can take a few seconds in a long run: show the message first.
    window.setTimeout(() => {
      const c = world.addCountry(spec);
      button.disabled = false;
      button.textContent = "Add country";
      if (!c) return;
      minimumWagePcts.push(0);
      countriesChanged(`${c.def.name} has joined the world. Trade with it builds up over the next few months.`);
      refill();
    }, 50);
  });
  $("added-countries").addEventListener("click", (ev) => {
    const b = (ev.target as HTMLElement).closest<HTMLElement>("[data-remove]");
    if (!b) return;
    const i = Number(b.dataset.remove);
    const { name } = world.countries[i].def;
    minimumWagePcts[selectedCountry] = minimumWagePct;
    if (!world.removeCountry(i)) return;
    // Every country after it moves up a place.
    minimumWagePcts.splice(i, 1);
    draft.members = draft.members.filter((m) => m !== i).map((m) => (m > i ? m - 1 : m));
    if (selectedCountry === i) worldReplaced(0);
    else if (selectedCountry > i) selectedCountry--;
    countriesChanged(`${name} has left the world.`);
    refill();
    $("add-country-section").querySelector<HTMLElement>("[data-remove], [name=idea]")?.focus({ preventScroll: true });
  });
}

/** Show the new set of countries and remember it for the next visit. */
function countriesChanged(note: string): void {
  $("add-country-note").textContent = note;
  try {
    localStorage.setItem(COUNTRIES_KEY, JSON.stringify(world.added));
  } catch {
    // Not remembered between visits, but still applies now.
  }
  render();
}

function renderAddedCountries(): void {
  const full = world.countries.length >= MAX_COUNTRIES;
  $("add-country").hidden = full;
  const first = countryDefs.length;
  const rows = world.countries
    .slice(first)
    .map(
      (c, k) =>
        `<div><span class="country-dot" style="--c: var(${countryColor(c)})"></span>${c.def.name}<button type="button" data-remove="${first + k}" aria-label="Remove ${escapeAttr(c.def.name)}">Remove</button></div>`,
    );
  if (full) rows.push(`<span class="muted">The world is full, at ${MAX_COUNTRIES} countries. Remove one to add another.</span>`);
  setHtml($("added-countries"), rows.join(""));
}

/** World settings back on their controls, after a fresh world. */
function syncWorldControls(): void {
  const input = $("world-trade").querySelector("input")!;
  input.value = String(world.openness);
  $("world-trade").querySelector("output")!.textContent = world.openness === 0 ? "Closed borders" : pct0(world.openness);
  $<HTMLInputElement>("retaliation").checked = world.retaliation;
}

/** What this country trades with each of the others, and any special tariffs against it. */
function renderTradeStatus(): void {
  if (world.openness === 0) {
    setHtml($("trade-status"), `<span class="muted">Borders are closed. Open them again in the World view.</span>`);
    return;
  }
  const i = selectedCountry;
  const lines = world.countries.map((c, j) => {
    if (j === i) return "";
    const theirs = world.tariff(j, i);
    const war = world.extraTariff[j][i] > 0 || world.extraTariff[i][j] > 0;
    return `<div><span class="country-dot" style="--c: var(${countryColor(c)})"></span>${c.def.name}: sells us ${num(world.flow(j, i))}, buys ${num(world.flow(i, j))} a month, charges ${theirs > 0.004 ? `${pct0(theirs)} tariff` : "no tariff"}${war ? ' <span class="badge warn">tariff fight</span>' : ""}</div>`;
  });
  const union = world.unionOf(i);
  const unionLine = union
    ? `<div><b>Member of the ${union.name}</b> with ${union.members.filter((m) => m !== i).map((m) => world.countries[m].def.name).join(", ").replace(/, ([^,]*)$/, " and $1")}: no tariffs between members${union.currency ? ", one currency" : ""}${union.budget ? ", a shared budget" : ""}. Your tariff applies to everyone else.</div>`
    : `<div class="muted">Not in a union. You can create one in the World view.</div>`;
  setHtml($("trade-status"), unionLine + lines.join(""));
}

/** Everything on screen now belongs to a new world. */
function worldReplaced(country: number): void {
  selectedCountry = country;
  economy = world.countries[country].economy;
  minimumWagePct = minimumWagePcts[country];
  syncSlidersFromPolicy();
  syncWorldControls();
  pickHouseholds();
  inspector.economyReplaced();
}

function render(): void {
  $("clock").textContent = monthLabel(world.month);
  document.body.classList.toggle("world-view", worldView);
  syncTabs(worldView);
  renderCountryBar();
  $("shock-help").textContent = worldView
    ? "Sudden surprises that hit every country at once."
    : !world.systems.countries
      ? "Sudden surprises that hit the economy."
      : `Sudden surprises that hit ${world.countries[selectedCountry].def.name} only. In the World view they hit every country.`;
  if (worldView) {
    renderAddedCountries();
    renderUnions();
    view.render(scenarioBanner());
    return;
  }
  // A governing party (or an election you lost) changes policy by itself.
  if (economy.partyGoverns) syncSlidersFromPolicy();
  else updateGovLock();
  renderPolitics();
  renderTradeStatus();
  updateSharedBank();
  renderStory();
  renderKpis();
  renderMacro();
  finances.render();
  renderMicro();
  renderBanks();
  renderEvents();
  inspector.update();
}

// ------------------------------------------------------------ transport

function advance(months: number): void {
  for (let i = 0; i < months; i++) {
    world.step();
    inspector.record();
  }
  render();
}

function tick(): void {
  if (stopAt === null) {
    advance(Number($<HTMLSelectElement>("speed").value));
    return;
  }
  // Scenario playback: one month per tick so the change is easy to follow, then pause.
  advance(1);
  if (world.month >= stopAt) setRunning(false);
}

function setRunning(on: boolean): void {
  running = on;
  $("play").textContent = on ? "❚❚ Pause" : "▶ Run";
  if (timer !== null) {
    clearInterval(timer);
    timer = null;
  }
  if (on) timer = window.setInterval(tick, tickMs());
  else stopAt = null;
  inspector.syncTransport();
}

/** Real-time gap between ticks, in milliseconds. */
function tickMs(): number {
  return Math.max(20, Number($<HTMLSelectElement>("tick-rate").value) || 120);
}

function currentSeed(): number {
  return Math.max(1, Math.floor(Number($<HTMLInputElement>("seed").value) || 42));
}

/** Fresh world with default policies, two normal years, then the scenario, then play three years. */
function startScenario(sc: WorldScenario): void {
  setRunning(false);
  world = new World({ seed: currentSeed(), structural: modelModes[mode], systems: world.systems, added: world.added });
  minimumWagePcts = world.countries.map(() => 0);
  for (let i = 0; i < SCENARIO_LEAD_IN; i++) world.step();
  sc.apply(world);
  activeScenario = sc;
  worldView = false;
  worldReplaced(0);
  render();
  if (isPhone()) showTab("now", true);
  else $("story").scrollIntoView({ block: "nearest", behavior: "smooth" });
  setRunning(true);
  stopAt = world.month + SCENARIO_RUN;
}

/** All ready-made scenarios. Those about one economy happen in the home country. */
const allScenarios: WorldScenario[] = [...scenarios.map((sc) => ({ ...sc, apply: (w: World) => sc.apply(w.home) })), ...worldScenarios];

function buildScenarios(): void {
  const missing = (sc: WorldScenario) => (sc.needs ?? []).filter((id) => !world.systems[id]);
  const hidden = allScenarios.filter((sc) => missing(sc).length > 0);
  const note = $("scenarios-hidden");
  note.hidden = hidden.length === 0;
  const names = systemDefs.filter((d) => hidden.some((sc) => missing(sc).includes(d.id))).map((d) => d.name);
  note.textContent = `${hidden.length} more need ${names.length > 2 ? `${names.slice(0, -1).join(", ")} or ${names[names.length - 1]}` : names.join(" or ")} switched on.`;
  $("scenarios").innerHTML = allScenarios
    .filter((sc) => !hidden.includes(sc))
    .map(
      (sc) =>
        `<button type="button" data-scenario="${sc.id}" data-tip="${escapeAttr(sc.intro(modelModes[mode].shockScale ?? 1))}"><b>${sc.title}</b><span>${sc.summary}</span></button>`,
    )
    .join("");
  document.querySelectorAll<HTMLButtonElement>("[data-scenario]").forEach((b) =>
    b.addEventListener("click", () => startScenario(allScenarios.find((s) => s.id === b.dataset.scenario)!)),
  );
}

// ------------------------------------------------------------ switching parts of the model on and off

/**
 * Anything marked `data-system="x"` is on screen only while system x is on,
 * and `data-system-off="x"` only while it is off. Works for HTML drawn later too.
 */
function installSystemRules(): void {
  const sheet = new CSSStyleSheet();
  for (const { id } of systemDefs) {
    sheet.insertRule(`body.off-${id} [data-system="${id}"], body:not(.off-${id}) [data-system-off="${id}"] { display: none !important; }`);
  }
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
}

function buildSystems(): void {
  $("systems").innerHTML = systemDefs
    .map(
      (d) =>
        `<div class="system"><label><input type="checkbox" role="switch" data-switch="${d.id}" /><span><b>${d.name}</b><small>${d.summary}${d.requires ? `. Needs ${systemDefs.find((x) => x.id === d.requires)!.name.toLowerCase()}` : ""}</small></span></label>${tipIcon(`When off: ${d.off}`, d.name)}</div>`,
    )
    .join("");
  $("systems").addEventListener("change", (ev) => {
    const box = ev.target as HTMLInputElement;
    if (box.dataset.switch) switchSystems({ [box.dataset.switch]: box.checked });
  });
  document.querySelectorAll<HTMLButtonElement>("[data-systems-all]").forEach((b) =>
    b.addEventListener("click", () => switchSystems(allSystems(b.dataset.systemsAll === "on"))),
  );
  syncSystems();
}

/** Make the page match which parts of the model are on. */
function syncSystems(): void {
  const { systems } = world;
  for (const { id, requires } of systemDefs) {
    document.body.classList.toggle(`off-${id}`, !isRunning(systems, id));
    const box = document.querySelector<HTMLInputElement>(`[data-switch="${id}"]`)!;
    box.checked = isRunning(systems, id);
    box.disabled = requires !== undefined && !systems[requires];
  }
  buildScenarios();
  buildPartyCards();
}

function switchSystems(update: Partial<Systems>): void {
  // Parties hand over the minimum wage as they left it.
  minimumWagePcts[selectedCountry] = minimumWagePct;
  minimumWagePcts = world.countries.map(({ economy: e }, i) => (e.partyGoverns ? minimumWageShare(e) : minimumWagePcts[i]));
  minimumWagePct = minimumWagePcts[selectedCountry];
  world.setSystems(update);
  try {
    localStorage.setItem(SYSTEMS_KEY, JSON.stringify(world.systems));
  } catch {
    // Not remembered between visits, but still applies now.
  }
  if (activeScenario?.needs?.some((id) => !world.systems[id])) activeScenario = null;
  syncSystems();
  // Without other countries there is only home to look at.
  if (!world.systems.countries && (worldView || selectedCountry !== 0)) {
    selectCountry(0);
    return;
  }
  syncSlidersFromPolicy();
  render();
}

// ------------------------------------------------------------ help: tooltips and tour

function attachControlTips(): void {
  for (const [id, text] of Object.entries(controlHelp)) {
    const el = document.getElementById(id);
    if (!el) continue;
    // Selects and inputs sit inside a label; put the tip on the label so hovering the text works too.
    const host = el.matches("select, input[type=number]") ? (el.closest("label") ?? el) : el;
    host.dataset.tip = text;
  }
  $("taylor-tip").innerHTML = tipIcon(controlHelp.taylor, "automatic interest rates");
  delete $("taylor").dataset.tip;
  $("cb-tip").innerHTML = tipIcon(controlHelp["cb-independent"], "independent central bank");
  delete $("cb-independent").dataset.tip;
  const shocks = shockHelp(modelModes[mode].shockScale ?? 1);
  document.querySelectorAll<HTMLButtonElement>("[data-shock]").forEach((b) => {
    const text = shocks[b.dataset.shock!];
    if (text) b.dataset.tip = text;
  });
}

/** `phone` replaces parts of a stop where the phone layout differs. */
const tourSteps: Array<TourStep & { system?: SystemId; phone?: Partial<TourStep> }> = [
  {
    title: "Welcome to Agora",
    text: "This is a pretend world full of households, firms and rival banks going to work, shopping, borrowing and saving. You change the rules and watch how they react. This tour takes about a minute.",
  },
  {
    target: "#country-bar",
    system: "countries",
    title: "One world, several countries",
    text: "You start in <b>Arcadia</b>, which you run. The others have their own economies, money and elections, and they trade with you and each other. Click a country to look inside it, or <b>World</b> to compare them, join countries into unions and add countries of your own.",
  },
  {
    target: "#systems-section",
    title: "Keep it as simple as you like",
    text: "Switch whole parts of the model off to study one thing at a time. <b>Just the basics</b> leaves one country with households, firms, a bank, a government and a central bank. Add the rest back when you want it.",
  },
  {
    target: "#scenario-section",
    title: "Start with a scenario",
    text: "The easiest way in. Pick something like <b>Recession</b> or <b>Interest rate hike</b> and we play it out for you, so you can see cause and effect.",
  },
  {
    target: "#story",
    title: "What's happening, in plain words",
    text: "This panel explains what just happened in the economy and why. It updates as time passes, so keep an eye on it.",
  },
  {
    target: "#kpis",
    title: "The headline numbers",
    text: "The numbers news reports talk about. Not sure what one means? Hover over, or tap, the <b>?</b> next to it.",
  },
  {
    target: ".transport",
    title: "Control time",
    text: "<b>Run</b> plays the economy forward and pauses it again. <b>+1 month</b> and <b>+1 year</b> step forward by hand. <b>Reset</b> starts over. <b>Model</b> switches between Realistic (gentle, closer to real life) and Dramatic (big, fast reactions).",
    phone: {
      target: ".transport-main",
      text: "<b>Run</b> plays the economy forward and pauses it again. <b>+1 month</b> and <b>+1 year</b> step forward by hand. These stay here whichever tab you are on. Speed, <b>Reset</b> and the choice of model are under <b>Settings</b> at the top.",
    },
  },
  {
    target: "#fiscal-section",
    title: "Change the rules yourself",
    text: "Drag these sliders to set taxes, government spending and interest rates. Every control has a <b>?</b> that says what it does.",
  },
  {
    target: "#politics-section",
    system: "politics",
    title: "Bring in politics",
    text: "By default you run the country. Switch <b>Who runs the government</b> to let voters sack you at elections, or to hand power to two parties that take turns. Every household votes on its own job, income and views, and the winners change the sliders themselves.",
  },
  {
    target: "#shock-section",
    title: "Throw in a surprise",
    text: "Shocks hit the economy suddenly, like an energy crisis or a crash in confidence. Try one while the economy is running.",
  },
  {
    target: "#macro-charts",
    title: "Watch it over time",
    text: "The charts show how the economy changes month by month. Hover over a chart, or touch it, to read exact values.",
  },
  {
    target: "#zoom-section",
    title: "Zoom in on anyone",
    text: "Click any firm or household in the tables or the firm chart (or look one up by number) to open its own panel. You can watch how it is doing and change its settings, like a firm's prices or a person's skill, while the economy runs.",
  },
  {
    title: "You're ready",
    text: "Try the <b>Recession</b> scenario first. You can replay this tour any time from the <b>Tour</b> button at the top.",
    phone: { text: "Try the <b>Recession</b> scenario first, on the <b>Change</b> tab. You can replay this tour any time from <b>Settings</b>." },
  },
];

function openTour(): void {
  setRunning(false);
  // Most stops are on a country's page.
  if (worldView) selectCountry(selectedCountry);
  startTour(
    tourSteps.filter((s) => !s.system || world.systems[s.system]).map((s) => (isPhone() ? { ...s, ...s.phone } : s)),
    {
      reveal,
      done: () => {
        if (!isPhone()) return;
        reveal("#scenario-section");
        showTab("now", true);
      },
    },
  );
}

function randomHousehold(): Household {
  return economy.households[Math.floor(Math.random() * economy.households.length)];
}

function pickHouseholds(): void {
  const ids = economy.households.map((h) => h.id);
  sampleHouseholds = [];
  for (let i = 0; i < 6 && ids.length > 0; i++) {
    const j = Math.floor(Math.random() * ids.length);
    sampleHouseholds.push(ids.splice(j, 1)[0]);
  }
}

function reset(): void {
  const seed = currentSeed();
  activeScenario = null;
  minimumWagePcts[selectedCountry] = minimumWagePct;
  // A fresh world starts with the policies currently on every country's sliders.
  world = new World({
    seed,
    structural: modelModes[mode],
    openness: world.openness,
    retaliation: world.retaliation,
    added: world.added,
    policies: world.countries.map(({ economy: e }) => ({ ...e.policy })),
    minimumWagePcts,
    unions: world.unions.map((u) => ({ ...u })),
    systems: world.systems,
  });
  worldReplaced(selectedCountry);
  render();
}

function downloadCsv(): void {
  // The world view saves every country, one block of rows each; a country's page saves that country.
  const chosen = worldView ? world.countries : [world.countries[selectedCountry]];
  const keys = Object.keys(economy.history[0]) as Array<keyof MacroSnapshot>;
  const rows = [
    ["country", ...keys].join(","),
    ...chosen.flatMap(({ def, economy: e }) => e.history.map((s) => [def.name, ...keys.map((k) => s[k])].join(","))),
  ];
  const blob = new Blob([rows.join("\n")], { type: "text/csv" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `agora-${worldView ? "world" : world.countries[selectedCountry].def.id}-seed${world.home.structural.seed}-month${world.month}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
}

// ------------------------------------------------------------ zooming in on one agent

const inspector = new Inspector({
  economy: () => economy,
  changed: render,
  num,
  pct,
  shortMonth,
  isRunning: () => running,
  toggleRunning: () => setRunning(!running),
  stepMonth: () => advance(1),
});

function wireZoom(): void {
  const openFromRow = (ev: Event) => {
    const row = (ev.target as HTMLElement).closest<HTMLElement>("tr[data-firm], tr[data-hh]");
    if (!row) return;
    if (row.dataset.firm) inspector.open({ kind: "firm", generation: Number(row.dataset.firm) });
    else inspector.open({ kind: "household", id: Number(row.dataset.hh) });
    render();
  };
  for (const id of ["firm-table", "household-table"]) {
    const table = $(id);
    table.addEventListener("click", openFromRow);
    table.addEventListener("keydown", (ev) => {
      if (ev.key === "Enter" || ev.key === " ") {
        ev.preventDefault();
        openFromRow(ev);
      }
    });
  }
  const form = $<HTMLFormElement>("zoom-form");
  form.addEventListener("submit", (ev) => {
    ev.preventDefault();
    const kind = $<HTMLSelectElement>("zoom-kind").value;
    const n = Math.floor(Number($<HTMLInputElement>("zoom-id").value));
    const note = $("zoom-note");
    if (kind === "household") {
      // Someone who has died can still be looked up, to see who inherited.
      if (!economy.householdById(n) && !economy.obituaries.has(n)) {
        note.textContent = `There is no household #${n}. The newest is #${economy.households[economy.households.length - 1].id}.`;
        return;
      }
      inspector.open({ kind: "household", id: n });
    } else {
      if (!economy.firmByGeneration(n)) {
        const ids = economy.firms.map((f) => f.generation);
        note.textContent = `No firm #${n} is trading now. Firms open today run from #${Math.min(...ids)} to #${Math.max(...ids)}, with gaps where firms went bankrupt.`;
        return;
      }
      inspector.open({ kind: "firm", generation: n });
    }
    note.textContent = "";
    render();
  });
  $("zoom-random").addEventListener("click", () => {
    const kind = $<HTMLSelectElement>("zoom-kind").value;
    if (kind === "household") inspector.open({ kind: "household", id: randomHousehold().id });
    else inspector.open({ kind: "firm", generation: economy.firms[Math.floor(Math.random() * economy.firms.length)].generation });
    render();
  });
}

// ------------------------------------------------------------ boot

function boot(): void {
  installTips();
  installPhone(render);
  installSystemRules();
  buildSystems();
  buildSliders($("fiscal"), fiscal);
  buildSliders($("services"), services);
  buildSliders($("schooling"), schooling);
  buildSliders($("benefits"), benefits);
  buildSliders($("population"), population);
  buildSliders($("trade"), trade);
  buildSliders($("monetary"), monetary);
  buildSliders($("markets"), markets);
  updateRuleVisibility();
  buildMacroCharts();
  buildMicroCharts();
  pickHouseholds();
  wireZoom();
  wirePolitics();
  wireCountries();
  wireUnions();
  wireAddCountry();

  $("play").addEventListener("click", () => setRunning(!running));
  $("step").addEventListener("click", () => advance(1));
  // Space pauses or resumes, unless you're typing or using a control.
  document.addEventListener("keydown", (e) => {
    if (e.key !== " " || e.ctrlKey || e.metaKey || e.altKey) return;
    const t = e.target as HTMLElement;
    if (t.closest("input, select, textarea, button, [contenteditable], tr[tabindex]")) return;
    if (document.querySelector(".tour-card:not([hidden])")) return;
    e.preventDefault();
    setRunning(!running);
  });
  $("tick-rate").addEventListener("change", () => {
    if (!running) return;
    // Restart the timer at the new pace, keeping any scenario stop point.
    const keep = stopAt;
    setRunning(true);
    stopAt = keep;
  });
  $("step-year").addEventListener("click", () => advance(12));
  $("reset").addEventListener("click", reset);
  $("resample").addEventListener("click", () => {
    pickHouseholds();
    renderMicro();
  });
  $<HTMLInputElement>("taylor").addEventListener("change", (e) => {
    const on = (e.target as HTMLInputElement).checked;
    economy.setPolicy({ taylorRule: on, fixedRate: on ? economy.policy.fixedRate : economy.centralBank.rate });
    economy.log(on ? "Central bank returns to the Taylor rule." : `Central bank fixes the rate at ${pct(economy.centralBank.rate, 2)}.`);
    syncSlidersFromPolicy();
    renderEvents();
  });
  document.querySelectorAll<HTMLButtonElement>("[data-shock]").forEach((b) =>
    b.addEventListener("click", () => {
      const kind = b.dataset.shock as ShockKind;
      if (worldView) world.applyShock(kind);
      else economy.applyShock(kind);
      syncSlidersFromPolicy();
      renderEvents();
    }),
  );
  $("download").addEventListener("click", downloadCsv);
  $("tour-btn").addEventListener("click", openTour);
  const modeSelect = $<HTMLSelectElement>("mode");
  modeSelect.value = mode;
  modeSelect.addEventListener("change", () => {
    mode = modeSelect.value as ModelMode;
    try {
      localStorage.setItem(MODE_KEY, mode);
    } catch {
      // Not remembered between visits, but still applies now.
    }
    setRunning(false);
    reset();
    for (const c of world.countries) c.economy.log(`Switched to the ${mode} model and started a fresh economy.`);
    buildScenarios();
    attachControlTips();
    render();
  });
  attachControlTips();

  let resizeQueued = false;
  window.addEventListener("resize", () => {
    if (resizeQueued) return;
    resizeQueued = true;
    requestAnimationFrame(() => {
      resizeQueued = false;
      render();
    });
  });

  // Canvas colours are read at draw time, so redraw when the OS theme flips.
  window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", render);

  // Show a couple of years on first load so the charts have something in them.
  advance(24);

  if (!tourSeen()) openTour();
}

boot();
