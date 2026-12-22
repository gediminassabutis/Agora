import type { MacroSnapshot } from "./economy.ts";
import type { Story } from "./story.ts";
import type { Country, World } from "./world.ts";

/** A plain-English account of how the countries are doing next to each other. Rule-based, like `tellStory`. */

const pct = (v: number, digits = 1) => `${(v * 100).toFixed(digits)}%`;

/** Average of `key` over `months` months ending `ago` months back. */
export function recent(c: Country, key: keyof MacroSnapshot, months = 12, ago = 0): number {
  const h = c.economy.history;
  const slice = h.slice(Math.max(0, h.length - ago - months), Math.max(1, h.length - ago));
  return slice.reduce((a, s) => a + s[key], 0) / slice.length;
}

/** Output growth, the last 12 months against the 12 before (NaN in the first year). */
export function growth(c: Country): number {
  return c.economy.history.length >= 24 ? recent(c, "realGdp") / recent(c, "realGdp", 12, 12) - 1 : NaN;
}

const join = (items: string[]) =>
  items.length <= 1 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;

export function tellWorldStory(w: World): Story {
  const cs = w.countries;
  const names = (list: Country[]) => join(list.map((c) => c.def.name));
  const out: string[] = [];

  const growing = cs.map((c) => ({ c, g: growth(c) })).filter((x) => Number.isFinite(x.g));
  const shrinking = growing.filter((x) => x.g < -0.005);
  if (growing.length > 0) {
    const best = growing.reduce((a, b) => (b.g > a.g ? b : a));
    out.push(
      shrinking.length > 0
        ? `${names(shrinking.map((x) => x.c))} ${shrinking.length === 1 ? "is" : "are"} shrinking. ${best.g > 0.005 ? `${best.c.def.name} is growing fastest, at ${pct(best.g)} a year.` : "Nowhere is growing much."}`
        : best.g > 0.005
          ? `No country is shrinking. ${best.c.def.name} is growing fastest, at ${pct(best.g)} a year.`
          : "Output is about flat everywhere.",
    );
  }

  const jobless = cs.filter((c) => recent(c, "unemployment", 3) > 0.07);
  if (jobless.length > 0) {
    out.push(
      `Unemployment is high in ${join(jobless.map((c) => `${c.def.name} (${pct(recent(c, "unemployment", 3), 0)})`))}. ` +
        (w.openness > 0 ? "People there buy less from abroad too, which costs their trading partners sales." : ""),
    );
  }

  if (w.openness === 0) {
    out.push("Borders are closed: nobody trades, and each country is on its own.");
  } else {
    const share = cs.reduce((a, c) => a + recent(c, "exportUnits"), 0) / cs.reduce((a, c) => a + recent(c, "realGdp"), 0);
    out.push(`${pct(share, 0)} of everything made is sold to another country.`);
    const balances = cs.map((c) => ({ c, b: recent(c, "tradeBalance") })).sort((a, b) => b.b - a.b);
    const top = balances[0];
    const bottom = balances[balances.length - 1];
    if (top.b > 0.01 && bottom.b < -0.01) {
      out.push(
        `${top.c.def.name} sells more abroad than it buys (a trade surplus of ${pct(top.b)} of GDP), while ${bottom.c.def.name} buys more than it sells (a deficit of ${pct(-bottom.b)}).`,
      );
    }
  }

  // Currencies: the biggest mover over the last year.
  const moves = cs.map((c) => {
    const h = c.economy.history;
    return { c, m: h[h.length - 1].currency / h[Math.max(0, h.length - 13)].currency - 1 };
  });
  const mover = moves.reduce((a, b) => (Math.abs(b.m) > Math.abs(a.m) ? b : a));
  if (w.openness > 0 && Math.abs(mover.m) > 0.03) {
    const others = cs.filter((c) => c !== mover.c);
    const gap = recent(mover.c, "inflation") - others.reduce((a, c) => a + recent(c, "inflation"), 0) / others.length;
    const why =
      mover.m < 0 && gap > 0.01
        ? ", mostly because its prices are rising faster than elsewhere"
        : mover.m > 0 && gap < -0.01
          ? ", mostly because its prices are rising more slowly than elsewhere"
          : "";
    out.push(`${mover.c.def.name}'s currency has ${mover.m > 0 ? "gained" : "lost"} ${pct(Math.abs(mover.m), 0)} against the others in a year${why}.`);
  }

  for (const u of w.unions) {
    const members = u.members.map((i) => cs[i]);
    out.push(
      `${names(members)} trade freely as the ${u.name}${u.currency && u.budget ? ", sharing a currency and a budget" : u.currency ? " and share a currency" : u.budget ? " and share a budget" : ""}.`,
    );
    if (u.currency) {
      const byInflation = members.map((c) => ({ c, v: recent(c, "inflation") })).sort((a, b) => b.v - a.v);
      const hot = byInflation[0];
      const cool = byInflation[byInflation.length - 1];
      if (hot.v - cool.v > 0.015) {
        out.push(
          `One interest rate has to fit all of the ${u.name}: prices rise ${pct(hot.v)} a year in ${hot.c.def.name} but ${pct(cool.v)} in ${cool.c.def.name}, and neither can adjust its own currency.`,
        );
      }
    }
    if (u.budget) {
      const net = members.map((c) => ({ c, v: recent(c, "unionTransfers") })).sort((a, b) => b.v - a.v);
      if (net[0].v > 0.001) {
        out.push(`The shared budget gives the most to ${net[0].c.def.name} (${pct(net[0].v)} of its GDP); ${net[net.length - 1].c.def.name} pays the most in.`);
      }
    }
  }

  const wars: string[] = [];
  cs.forEach((target, j) => {
    const against = cs.filter((_, i) => w.extraTariff[i][j] > 0);
    if (against.length === 0) return;
    const answer = Math.max(...against.map((c) => w.tariff(cs.indexOf(c), j)));
    wars.push(
      `${target.def.name} charges ${pct(target.economy.policy.importTariff, 0)} on imports, and ${names(against)} ${against.length === 1 ? "has" : "have"} answered with up to ${pct(answer, 0)} on its goods`,
    );
  });
  if (wars.length > 0) out.push(`There is a trade war. ${wars.join(". ")}. Both sides sell less, and shoppers pay more.`);

  let headline = "Steady";
  let tone: Story["tone"] = "calm";
  if (wars.length > 0) [headline, tone] = ["Trade war", "bad"];
  else if (shrinking.length >= cs.length / 2) [headline, tone] = ["World downturn", "bad"];
  else if (shrinking.length > 0) [headline, tone] = [`${names(shrinking.map((x) => x.c))} in trouble`, "mixed"];
  else if (growing.length > 0 && growing.every((x) => x.g > 0.005)) [headline, tone] = ["Growing together", "good"];

  return { headline, tone, period: "Over the last 12 months", sentences: out };
}
