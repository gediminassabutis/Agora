import type { Economy, MacroSnapshot } from "./economy.ts";
import { parties } from "./politics.ts";
import { serviceDefs, serviceEffect } from "./services.ts";
import { isRunning } from "./systems.ts";

/**
 * Turns the numbers into a short plain-English account of what just happened
 * and why, for readers who don't speak economics. Rule-based: it compares the
 * economy now with how it was before the last thing that changed (or a year
 * ago if nothing did), and links each big move to its usual cause.
 */
export interface Story {
  /** A few words, e.g. "Recession". */
  headline: string;
  tone: "good" | "bad" | "mixed" | "calm";
  /** What the comparison is against, e.g. "Since the confidence crash 14 months ago". */
  period: string;
  sentences: string[];
}

const pct = (v: number, digits = 1) => `${(v * 100).toFixed(digits)}%`;
const pts = (v: number) => `${Math.abs(v * 100).toFixed(1)} points`;

/** Average of a few months of history ending at `month` (inclusive). */
function around(h: MacroSnapshot[], month: number, span = 3): Record<string, number> {
  const slice = h.filter((s) => s.month <= month && s.month > month - span);
  const use = slice.length > 0 ? slice : [h[0]];
  const out: Record<string, number> = {};
  for (const key of Object.keys(use[0]) as Array<keyof MacroSnapshot>) {
    out[key] = use.reduce((a, s) => a + s[key], 0) / use.length;
  }
  // Real spending by buyer, so price changes don't masquerade as volume changes.
  out.realConsumption = out.consumption / out.priceLevel;
  out.realInvestment = out.investment / out.priceLevel;
  out.realGov = out.govPurchases / out.priceLevel;
  // Output per employed person: a rough productivity measure.
  out.productivity = out.realGdp / Math.max(0.01, 1 - out.unemployment);
  return out;
}

const change = (a: number, b: number) => (a > 0 ? b / a - 1 : 0);

/** The first clause of an event, e.g. "Recession" or "Income tax set to 30%". */
function shortEvent(text: string): string {
  if (text.startsWith("Election: ")) return `Election, ${text.slice(10).split(/[.,](?:\s|$)/)[0]}`;
  const t = text.replace(/^(Scenario started|Politics|Union): /, "");
  return t.charAt(0).toUpperCase() + t.slice(1).split(/[:.,](?:\s|$)/)[0];
}

/** Routine reactions by a governing party, other countries' tariffs and bank failures don't reset the story's starting point; elections and your changes do. */
const isRoutine = (text: string) => /^(Government|Trade|Bank failure): /.test(text);

export function tellStory(e: Economy): Story {
  const h = e.history;
  const now = e.month;
  const target = e.policy.inflationTarget;
  const shared = e.sharedRate !== null;
  const latest = [...e.events].reverse().find((ev) => !isRoutine(ev.text));
  const newest = e.events[e.events.length - 1];

  if (newest && newest.month === now) {
    const text = newest.text.replace(/^(Scenario started|Politics|Union|Government|Election|Trade|Bank failure): /, "");
    const byYou = !/^(Government|Election|Trade|Bank failure): /.test(newest.text);
    return {
      headline: "Something just changed",
      tone: "calm",
      period: "Right now",
      sentences: [
        byYou ? `You just made a change: ${text}` : `Just now: ${text.charAt(0).toUpperCase() + text.slice(1)}`,
        "Nothing has happened yet because no time has passed. Press Run (or +1 year) and this panel will explain what follows.",
      ],
    };
  }

  // Compare against the moment just before the last change, if it was in the last five years.
  let from: number;
  let period: string;
  if (latest && now - latest.month <= 60) {
    from = latest.month - 1;
    const ago = now - latest.month;
    period = `Since: ${shortEvent(latest.text)} (${ago} month${ago === 1 ? "" : "s"} ago)`;
  } else {
    from = now - 13;
    period = "Over the last 12 months";
  }
  const before = around(h, from);
  const after = around(h, now - 1);
  // Match the headline tiles, which show the latest month.
  after.unemployment = h[h.length - 1].unemployment;
  const months = now - 1 - from;
  const sentences: string[] = [];

  // ---- output and who is buying
  const gdp = change(before.realGdp, after.realGdp);
  const productivity = change(before.productivity, after.productivity);
  const cons = change(before.realConsumption, after.realConsumption);
  const shrank = gdp < -0.02;
  const grew = gdp > 0.02;

  // The worst point in between, so a slump that has already recovered isn't missed.
  let trough = { month: from, v: before };
  let peakU = { month: from, v: before };
  let peakI = { month: from, v: before };
  for (let m = from + 1; m < now - 1; m++) {
    const v = around(h, m);
    if (v.realGdp < trough.v.realGdp) trough = { month: m, v };
    if (v.unemployment > peakU.v.unemployment) peakU = { month: m, v };
    if (v.inflation > peakI.v.inflation) peakI = { month: m, v };
  }
  const dip = change(before.realGdp, trough.v.realGdp);
  const hadSlump = dip < -0.04 && trough.v.realGdp < after.realGdp * 0.97;

  // Causes that the spending numbers alone may not show.
  const loans = change(before.firmLoans, after.firmLoans);
  const contextWhy = (dir: 1 | -1): string[] => {
    const out: string[] = [];
    if (dir < 0 && e.policy.confidence < 0.97) out.push("households are nervous and holding back");
    if (dir < 0 && loans < -0.15) out.push("banks are lending less");
    return out;
  };

  if (hadSlump) {
    const why = reasons(before, trough.v, -1);
    if (why.length === 0) why.push(...contextWhy(-1));
    sentences.push(
      `Output fell by ${pct(-dip)} at its worst, ${when(trough.month, from)}` +
        (why.length ? `, because ${joinList(why)}.` : ".") +
        (Math.abs(gdp) <= 0.02
          ? " It has since recovered to about where it started."
          : ` It has since recovered, and is now ${pct(Math.abs(gdp))} ${gdp > 0 ? "above" : "below"} where it started.`),
    );
  } else if (shrank || grew) {
    const why = reasons(before, after, shrank ? -1 : 1);
    if (why.length === 0) why.push(...contextWhy(shrank ? -1 : 1));
    sentences.push(
      `The economy ${shrank ? "shrank" : "grew"} by ${pct(Math.abs(gdp))}` +
        (why.length ? ` because ${joinList(why)}.` : "."),
    );
  } else {
    sentences.push("The economy produced about the same amount as before.");
  }

  // ---- jobs
  const du = after.unemployment - before.unemployment;
  const spike = peakU.v.unemployment - Math.max(before.unemployment, after.unemployment);
  if (spike > 0.03) {
    sentences.push(
      `Unemployment shot up from ${pct(before.unemployment)} to ${pct(peakU.v.unemployment)} ${when(peakU.month, from)}: ` +
        "when firms sell less they need fewer workers, so they laid people off. " +
        `As sales picked up again firms rehired, and it is now ${pct(after.unemployment)}.`,
    );
  } else if (du > 0.01) {
    sentences.push(
      `Unemployment rose from ${pct(before.unemployment)} to ${pct(after.unemployment)}. ` +
        (shrank || cons < 0
          ? "When firms sell less they need fewer workers, so they laid people off."
          : productivity > 0.05
            ? "Each worker now produces more, so firms need fewer people to make what they can sell."
            : "Firms are hiring fewer people than are looking for work."),
    );
  } else if (du < -0.01) {
    sentences.push(
      `Unemployment fell from ${pct(before.unemployment)} to ${pct(after.unemployment)} as busier firms hired more workers.`,
    );
  } else {
    sentences.push(`Unemployment stayed around ${pct(after.unemployment)}.`);
  }

  // ---- prices
  const infl = h[h.length - 1].inflation;
  // Prices rising while output falls points at costs, not demand.
  const costPush = (b: Record<string, number>) =>
    change(before.productivity, b.productivity) < -0.04 || change(before.realGdp, b.realGdp) < -0.02;
  // A new tariff lifts prices directly, whatever demand is doing.
  const tariffRate = (v: Record<string, number>) => (v.imports > 0 ? v.tariffs / v.imports : 0);
  const newTariff = tariffRate(after) > tariffRate(before) + 0.05;
  if (peakI.v.inflation > Math.max(target + 0.02, infl + 0.02, before.inflation + 0.02)) {
    sentences.push(
      `Prices jumped: inflation hit ${pct(peakI.v.inflation)} ${when(peakI.month, from)}` +
        (newTariff
          ? ", as the new tariff made foreign goods dearer."
          : costPush(peakI.v)
          ? ", because making goods got more expensive and firms passed the extra cost on to customers."
          : ", because spending ran ahead of what firms could make.") +
        ` It has since eased to ${pct(infl)}.`,
    );
  } else if (infl > target + 0.015) {
    let why = "";
    if (newTariff) why = " The new tariff makes foreign goods dearer.";
    else if (costPush(after)) why = " Making goods got more expensive, and firms passed the extra cost on to customers.";
    else if (after.unemployment < e.policy.naturalUnemployment)
      why = " Demand is strong: goods sell out, so firms raise prices, and they compete for scarce workers by offering higher pay.";
    sentences.push(`Prices are rising ${pct(infl)} a year, above the ${pct(target)} target.${why}`);
  } else if (infl < target - 0.015) {
    sentences.push(
      infl < 0
        ? `Prices are falling (${pct(infl)} a year). With weak demand, unsold goods pile up and firms cut prices to shift them.`
        : `Prices are rising only ${pct(infl)} a year, below the ${pct(target)} target, because demand is weak.`,
    );
  } else {
    sentences.push(`Inflation is ${pct(infl)}, close to the ${pct(target)} target.`);
  }

  // ---- the central bank
  const rateNow = h[h.length - 1].policyRate;
  const dr = after.policyRate - before.policyRate;
  if (!e.policy.taylorRule && !shared) {
    sentences.push(
      `The interest rate is fixed at ${pct(rateNow, 2)} by hand, so the central bank isn't reacting to what happens.` +
        (rateNow > before.policyRate + 0.01 ? " Higher rates make borrowing costly and saving attractive, which slows spending." : ""),
    );
  } else if (dr > 0.005) {
    sentences.push(
      `The ${shared ? "union's " : ""}central bank raised interest rates from ${pct(before.policyRate)} to ${pct(after.policyRate)} to cool inflation by making borrowing more expensive.`,
    );
  } else if (dr < -0.005) {
    sentences.push(
      `The ${shared ? "union's " : ""}central bank cut interest rates from ${pct(before.policyRate)} to ${pct(after.policyRate)} to make borrowing cheaper and support jobs.`,
    );
  }
  if (shared) {
    const own = e.preferredRate();
    // The bank moves in small steps, so compare where each is heading, not just this month's step.
    if (Math.abs(own - rateNow) > 0.003) {
      sentences.push(
        `This country shares its central bank. On its own it would want ${own > rateNow ? "higher" : "lower"} interest rates, but one rate has to suit every member.`,
      );
    }
  }
  if (e.policy.taylorRule && rateNow < 0.001 && after.unemployment > e.policy.naturalUnemployment + 0.02) {
    sentences.push("Rates are already at zero and can't go lower, so the central bank has run out of room to help.");
  }

  // ---- living standards
  const rw = change(before.realWage, after.realWage);
  if (rw < -0.03) {
    sentences.push(`Real wages (what a month's pay can buy) fell by ${pct(-rw)}, because prices rose faster than pay.`);
  } else if (rw > 0.03) {
    sentences.push(
      `Real wages (what a month's pay can buy) rose by ${pct(rw)}` +
        (infl < 0
          ? ", because prices fell while pay held up better."
          : productivity > 0.03 && !shrank
            ? ", because workers produce more."
            : ", because pay rose faster than prices."),
    );
  }

  // ---- government finances
  const dd = after.debtToGdp - before.debtToGdp;
  if (dd > 0.03) {
    sentences.push(
      `Government debt rose by ${pts(dd)} to ${pct(after.debtToGdp, 0)} of GDP. ` +
        (du > 0.01
          ? "In a slump, tax income falls and more people need benefits, so the government borrows more."
          : "The government is spending more than it collects in taxes."),
    );
  } else if (dd < -0.03) {
    sentences.push(`Government debt fell by ${pts(dd)} to ${pct(after.debtToGdp, 0)} of GDP, as taxes now cover more than spending.`);
  }

  // ---- poverty
  const poorer = after.poverty - before.poverty;
  if (e.systems.lifeStages && Math.abs(poorer) > 0.02) {
    const groups: Array<[string, number]> = [
      ["pensioners", after.pensionerPoverty - before.pensionerPoverty],
      ["children", after.childPoverty - before.childPoverty],
    ];
    const [who, by] = groups.sort((a, b) => Math.sign(poorer) * (b[1] - a[1]))[0];
    sentences.push(
      `Poverty ${poorer > 0 ? "rose" : "fell"} from ${pct(before.poverty, 0)} to ${pct(after.poverty, 0)} of people.` +
        (by * Math.sign(poorer) > 0.05 ? ` The change was biggest among ${who}.` : ""),
    );
  }

  // ---- population
  if (isRunning(e.systems, "population")) {
    const span = h.filter((s) => s.month > from && s.month <= now);
    const [first, last] = [span[0], span[span.length - 1]];
    const people = (s: MacroSnapshot) => s.adults + s.children;
    const grown = people(last) / people(first) - 1;
    if (Math.abs(grown) > 0.015) {
      const total = (k: "births" | "deaths") => span.reduce((a, s) => a + s[k], 0);
      const older = last.retiredShare - first.retiredShare;
      sentences.push(
        `The population ${grown > 0 ? "grew" : "shrank"} by ${pct(Math.abs(grown))} to ${people(last).toLocaleString("en-GB")}: ${total("births")} people were born and ${total("deaths")} died.` +
          (older > 0.02 ? ` It is also getting older: ${pct(last.retiredShare, 0)} of adults are now retired, so fewer workers pay for more pensions.` : ""),
      );
    }
  }

  // ---- public services
  if (e.systems.services) sentences.push(...serviceSentences(before, after, e));

  // ---- schools and universities
  if (e.schooling.on) sentences.push(...schoolingSentences(before, after, e));

  // ---- the shadow economy
  if (e.systems.shadow) sentences.push(...shadowSentences(before, after, e));

  // ---- trade and the currency
  if (e.systems.countries) sentences.push(...tradeSentences(before, after, e));

  // ---- firms and banks
  const bust = h.filter((s) => s.month > from && s.month < now).reduce((a, s) => a + s.bankruptcies, 0);
  if (bust >= 3) {
    sentences.push(
      `${bust} firms went bust in ${months} months. Their workers lost their jobs and their banks wrote off what they owed.`,
    );
  }
  if (loans < -0.15) {
    sentences.push(`Bank lending to firms fell by ${pct(-loans, 0)}, so firms have less money to pay wages and invest.`);
  } else if (loans > 1) {
    sentences.push(
      `Bank lending to firms is now ${(loans + 1).toFixed(0)} times what it was. Credit booms like this often come before a bust.`,
    );
  } else if (loans > 0.25) {
    sentences.push(`Bank lending to firms grew by ${pct(loans, 0)}. Credit booms like this often come before a bust.`);
  }

  const people = change(before.householdLoans, after.householdLoans);
  if (people < -0.12) {
    sentences.push(`Households owe the banks ${pct(-people, 0)} less than before: they are paying off debt rather than taking on new loans, which holds back spending.`);
  } else if (people > 0.2) {
    sentences.push(
      `Households owe the banks ${people > 1 ? `${(people + 1).toFixed(1)} times what they did` : `${pct(people, 0)} more than before`}. Borrowing lifts spending now, but it has to be repaid later.`,
    );
  }
  const since = h.filter((s) => s.month > from && s.month <= now);
  const defaults = since.reduce((a, s) => a + s.householdDefaults, 0);
  if (defaults >= 5) sentences.push(`${defaults} households couldn't keep up with their loans, most often after losing a job, and their banks took the loss.`);
  const failed = since.reduce((a, s) => a + s.bankFailures, 0);
  if (failed > 0) {
    sentences.push(
      !e.systems.banks
        ? "The only bank lost too much on bad loans and ran out of money, so the government rescued it."
        : `${failed === 1 ? "A bank" : `${failed} banks`} failed after losing too much on bad loans. Savers were protected by the government, and rivals took over the customers.`,
    );
  }

  // ---- politics
  sentences.push(...politicsSentences(e));

  // ---- headline
  const hot = infl > target + 0.02;
  const cold = infl < target - 0.02;
  let headline: string;
  let tone: Story["tone"];
  if (hot && (du > 0.01 || shrank)) [headline, tone] = ["Stagflation: prices up, jobs down", "bad"];
  else if (shrank && du > 0.01) [headline, tone] = ["Recession", "bad"];
  else if (hadSlump && !shrank) [headline, tone] = ["Recovering after a slump", "mixed"];
  else if (du > 0.015) [headline, tone] = grew ? ["Growing, but with fewer jobs", "mixed"] : ["Jobs are being lost", "bad"];
  else if (hot) [headline, tone] = [grew || du < -0.01 ? "Boom, but overheating" : "Inflation running hot", "mixed"];
  else if (grew && du <= 0.005) [headline, tone] = ["Growing", "good"];
  else if (du < -0.015) [headline, tone] = ["Recovering", "good"];
  else if (cold) [headline, tone] = ["Weak demand", "mixed"];
  else [headline, tone] = ["Steady", "calm"];

  return { headline, tone, period, sentences };
}

/** Which buyers (or productivity) moved output in direction `dir` between two moments. */
function reasons(a: Record<string, number>, b: Record<string, number>, dir: 1 | -1): string[] {
  const cons = change(a.realConsumption, b.realConsumption) * dir;
  const inv = change(a.realInvestment, b.realInvestment) * dir;
  const gov = change(a.realGov, b.realGov) * dir;
  const prod = change(a.productivity, b.productivity) * dir;
  const out: string[] = [];
  const word = dir > 0 ? "more" : "less";
  if (cons > 0.02) out.push(`households bought ${pct(cons, 0)} ${word}`);
  if (inv > 0.05) out.push(dir > 0 ? `firms invested ${pct(inv, 0)} more` : `firms cut investment by ${pct(inv, 0)}`);
  if (gov > 0.05) out.push(`the government bought ${pct(gov, 0)} ${word}`);
  // Foreign sales count by how much they move total output, since they start from a smaller base.
  if (((b.exportUnits - a.exportUnits) / Math.max(1, a.realGdp)) * dir > 0.01)
    out.push(`other countries bought ${pct(Math.abs(change(a.exportUnits, b.exportUnits)), 0)} ${word}`);
  if (prod > 0.05) out.push(`each worker produced ${word}`);
  return out;
}

/** "5 months in" style timing, relative to the start of the comparison. */
function when(month: number, from: number): string {
  const m = month - from;
  return `${m} month${m === 1 ? "" : "s"} in`;
}

function joinList(items: string[]): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

const share = (v: number) => `${Math.round(v * 100)}%`;

function inMonths(m: number): string {
  if (m < 12) return `${m} month${m === 1 ? "" : "s"}`;
  const y = Math.floor(m / 12);
  const r = m % 12;
  return `${y} year${y === 1 ? "" : "s"}${r ? ` and ${r} month${r === 1 ? "" : "s"}` : ""}`;
}

/** Public services that got clearly better or worse, and what people notice. The two biggest changes only. */
function serviceSentences(a: Record<string, number>, b: Record<string, number>, e: Economy): string[] {
  const changes = serviceDefs
    .map((d) => ({ d, now: b[`${d.id}Level`], diff: b[`${d.id}Level`] - a[`${d.id}Level`] }))
    .filter((c) => Math.abs(c.diff) > 0.1)
    .sort((x, y) => Math.abs(y.diff) - Math.abs(x.diff))
    .slice(0, 2);
  return changes.map(({ d, now, diff }) => {
    const effect = d.id === "defence" ? "That changes little besides the jobs it pays for" : `Compared with usual: ${serviceEffect(d.id, e.services.level, e.systems).replace(/^[A-Z]/, (c) => c.toLowerCase())}`;
    return `${d.name} got ${diff > 0 ? "better" : "worse"} with its budget: it is now at ${pct(now, 0)} of its usual level. ${effect}.`;
  });
}

/** College and university: more or fewer students, and what that means. */
function schoolingSentences(a: Record<string, number>, b: Record<string, number>, e: Economy): string[] {
  const now = b.students / b.adults;
  const diff = now - a.students / a.adults;
  if (Math.abs(diff) < 0.01) return [];
  const { studentGrant, studyFee } = e.policy;
  if (diff > 0) {
    const why = studentGrant - studyFee > 0.2 ? " With this much help from the state, more families can afford it." : b.unemployment > e.policy.naturalUnemployment + 0.02 ? " Jobs are hard to find, so studying looks better." : "";
    return [`More people are studying: ${pct(now)} of adults, up from ${pct(a.students / a.adults)}.${why} They are missing from work for now, but will bring more skill later.`];
  }
  const why = studentGrant - studyFee < 0.1 ? " Fees are high compared with the student grant, so fewer families can afford it." : "";
  return [`Fewer people are studying: ${pct(now)} of adults, down from ${pct(a.students / a.adults)}.${why} More are at work now, but later there will be fewer skilled workers.`];
}

/** Undeclared work and smuggling: what changed, why, and what it costs the government. */
function shadowSentences(a: Record<string, number>, b: Record<string, number>, e: Economy): string[] {
  const out: string[] = [];
  const cost = `The government misses out on tax worth ${pct(b.taxGap)} of GDP.`;
  const diff = b.undeclaredShare - a.undeclaredShare;
  const { incomeTax } = e.policy;
  const enforcement = e.enforcement;
  if (diff > 0.02) {
    const why =
      enforcement < 0.35 ? (e.policy.enforcement < 0.35 ? " Few inspectors are checking, so dodging tax feels safe." : " Police and courts are short of money, so few cheats are caught.") : incomeTax > 0.4 ? " Taxes are high, so firms and workers save a lot by not declaring pay." : "";
    out.push(`More people are paid off the books: ${pct(b.undeclaredShare, 0)} of those at work, up from ${pct(a.undeclaredShare, 0)}.${why} ${cost}`);
  } else if (diff < -0.02) {
    const why = enforcement > 0.65 ? " Strict inspections make dodging tax risky." : "";
    out.push(`Fewer people are paid off the books: ${pct(b.undeclaredShare, 0)} of those at work, down from ${pct(a.undeclaredShare, 0)}.${why}`);
  } else if (b.undeclaredShare > 0.1) {
    out.push(`${pct(b.undeclaredShare, 0)} of people at work are paid off the books. ${cost}`);
  }
  const smuggled = b.importUnits > 0 ? b.smuggledUnits / b.importUnits : 0;
  if (smuggled > 0.08) out.push(`${pct(smuggled, 0)} of foreign goods are smuggled in, because dodging the tariff makes them cheaper.`);
  return out;
}

/** Exports, imports and the exchange rate, for countries that trade. */
function tradeSentences(a: Record<string, number>, b: Record<string, number>, e: Economy): string[] {
  const out: string[] = [];
  if (!(a.exportUnits > 0) && !(b.exportUnits > 0)) return out;
  const ex = change(a.exportUnits, b.exportUnits);
  const im = change(a.importUnits, b.importUnits);
  const parts: string[] = [];
  if (Math.abs(ex) > 0.08) parts.push(`sales to other countries ${ex > 0 ? "rose" : "fell"} by ${pct(Math.abs(ex), 0)}`);
  if (Math.abs(im) > 0.08) parts.push(`purchases from them ${im > 0 ? "rose" : "fell"} by ${pct(Math.abs(im), 0)}`);
  if (parts.length > 0) {
    const text = parts.join(" and ");
    out.push(
      `${text.charAt(0).toUpperCase()}${text.slice(1)}.` +
        (im < -0.08 && b.tariffs / Math.max(1, b.imports) > 0.08
          ? " The tariff makes foreign goods dearer, so people buy fewer of them and pay more for the rest."
          : ""),
    );
  }
  const net = b.unionTransfers;
  if (Math.abs(net) > 0.002) {
    out.push(
      net > 0
        ? `The union's shared budget brings in money worth ${pct(net)} of GDP, paid out to households here.`
        : `The government pays ${pct(-net)} of GDP into the union's shared budget to support other members.`,
    );
  }
  const fx = change(a.currency, b.currency);
  if (Math.abs(fx) > 0.05) {
    out.push(
      `The currency is ${pct(Math.abs(fx), 0)} ${fx > 0 ? "stronger" : "weaker"} against other countries' money` +
        (fx > 0 && b.policyRate > a.policyRate + 0.01
          ? ", helped by higher interest rates, which attract savers from abroad."
          : fx < 0 && b.inflation > e.policy.inflationTarget + 0.02
            ? ", because prices here are rising fast."
            : "."),
    );
  }
  return out;
}

/** Who governs, what voters think and what the government is up to. */
function politicsSentences(e: Economy): string[] {
  const pol = e.politics;
  const out: string[] = [];
  if (!e.systems.politics) return out;
  const unhappy = pol.grievance ? ` People are most unhappy about ${pol.grievance}.` : "";
  if (e.policy.government === "you") {
    if (pol.approval < 0.4) out.push(`Only ${share(pol.approval)} of people like how the country is being run.${unhappy}`);
    else if (pol.approval > 0.6) out.push(`${share(pol.approval)} of people approve of how the country is being run.`);
    return out;
  }
  const you = pol.incumbent === "you";
  const who = you ? "You govern" : `The ${parties[pol.incumbent as keyof typeof parties].name} governs`;
  const verdict = pol.approval >= 0.5 ? "win" : "lose";
  out.push(
    `${who}. ${share(pol.approval)} of voters would back ${you ? "you" : "it"} at an election today, so ${you ? "you" : "it"} would ${verdict}. ` +
      `The next election is in ${inMonths(pol.monthsToElection)}.${unhappy}`,
  );
  if (!you) {
    const name = `the ${parties[pol.incumbent as keyof typeof parties].name}`;
    const doing: Record<string, string> = {
      stimulus: `With many people out of work, ${name} is spending more to create jobs.`,
      austerity: `Worried about the debt, ${name} is cutting spending and raising taxes, which slows the economy for a while.`,
      cooling: `With prices rising fast, ${name} is trimming spending to cool things down.`,
      giveaway: `Behind in the polls with an election close, ${name} is cutting taxes and spending more to win voters over. Governments often do this, and it can overheat the economy.`,
    };
    if (doing[pol.stance]) out.push(doing[pol.stance]);
  }
  if (pol.ratePressure(e) > 0 && e.policy.taylorRule && e.sharedRate === null) {
    out.push(
      "The central bank isn't independent, so the government is pushing it to keep interest rates low" +
        (pol.monthsToElection <= 18 ? " ahead of the vote" : "") +
        ". Cheap borrowing feels good now but tends to push prices up later.",
    );
  }
  return out;
}
