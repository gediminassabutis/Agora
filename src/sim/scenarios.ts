import type { Economy } from "./economy.ts";
import type { SystemId } from "./systems.ts";
import type { World } from "./world.ts";

/**
 * Ready-made "what if" experiments for people new to economics. Each one
 * changes the economy the way a real-world event would, in one click.
 */
export interface Scenario {
  id: string;
  title: string;
  /** One line for the scenario button. */
  summary: string;
  /** What we did, in plain words, given the model's shock scale. Shown when the scenario starts. */
  intro(shockScale: number): string;
  /** What to look for on the charts. */
  watch: string;
  /** Parts of the model it can't do without. Not offered while one of them is switched off. */
  needs?: SystemId[];
  apply(e: Economy): void;
}

export const scenarios: Scenario[] = [
  {
    id: "recession",
    title: "Recession",
    summary: "People get worried and stop spending.",
    intro: (k) =>
      `Households suddenly feel nervous about the future, so they cut their spending by ${Math.round(15 * k)}%, and banks become cautious about lending.`,
    watch:
      "Watch GDP fall and unemployment rise as shops sell less and lay people off. Then see the central bank cut interest rates to help.",
    apply(e) {
      e.applyShock("confidenceCrash");
      e.applyShock("creditCrunch");
      e.log("Scenario started: Recession. Households lose confidence and banks tighten lending.");
    },
  },
  {
    id: "rateHike",
    title: "Interest rate hike",
    summary: "The central bank raises rates by 4 points.",
    intro: () =>
      "The central bank stops following its usual rule and raises the interest rate by 4 percentage points, the way central banks do to fight inflation.",
    watch:
      "Borrowing gets expensive and saving more attractive, so spending and investment slow. Watch inflation drift down while unemployment creeps up.",
    apply(e) {
      const rate = Math.min(0.15, e.centralBank.rate + 0.04);
      e.setPolicy({ taylorRule: false, fixedRate: rate });
      e.log(`Scenario started: Interest rate hike. The central bank raises its rate to ${(rate * 100).toFixed(1)}%.`);
    },
  },
  {
    id: "stimulus",
    title: "Government stimulus",
    summary: "The government spends more and cuts taxes.",
    intro: () =>
      "The government raises its spending from 22% to 30% of the economy and cuts income tax by 5 points, paying for it by borrowing.",
    watch:
      "Extra spending creates sales and jobs, so watch unemployment fall. The cost shows up as rising government debt and, if the economy overheats, inflation.",
    apply(e) {
      const incomeTax = Math.max(0, e.policy.incomeTax - 0.05);
      e.setPolicy({ govSpendingShare: 0.3, incomeTax });
      e.log(`Scenario started: Government stimulus. Spending up to 30% of output, income tax down to ${Math.round(incomeTax * 100)}%.`);
    },
  },
  {
    id: "energyCrisis",
    title: "Energy crisis",
    summary: "Making things suddenly costs more.",
    intro: (k) =>
      `Something like an oil price spike makes every firm ${Math.round(12 * k)}% less productive: the same workers now produce fewer goods.`,
    watch:
      "Firms raise prices to cover their costs, so inflation jumps even though the economy is weaker. Real wages fall. This mix is called stagflation.",
    apply(e) {
      e.applyShock("supplyShock");
      e.log("Scenario started: Energy crisis. Production becomes more expensive for every firm.");
    },
  },
  {
    id: "techBoom",
    title: "Technology boom",
    summary: "A new invention makes workers more productive.",
    intro: (k) => `A breakthrough technology lets every worker produce ${Math.round(10 * k)}% more goods in the same time.`,
    watch:
      "Goods get cheaper to make, so prices ease and real wages rise. Watch output and living standards climb.",
    apply(e) {
      e.applyShock("productivityBoom");
      e.log("Scenario started: Technology boom. Every worker becomes more productive.");
    },
  },
  {
    id: "austerity",
    title: "Austerity",
    summary: "The government cuts spending to reduce debt.",
    intro: () =>
      "The government cuts its spending from 22% to 15% of the economy and raises income tax by 5 points to pay down its debt.",
    watch:
      "Less public spending means fewer sales for firms, so watch for job losses. Then check whether government debt actually falls as a share of GDP.",
    apply(e) {
      const incomeTax = e.policy.incomeTax + 0.05;
      e.setPolicy({ govSpendingShare: 0.15, incomeTax });
      e.log(`Scenario started: Austerity. Spending cut to 15% of output, income tax up to ${Math.round(incomeTax * 100)}%.`);
    },
  },
  {
    id: "taxDodging",
    title: "Nobody checks",
    summary: "Tax and customs inspectors are sent home.",
    intro: () =>
      "To save money, the government all but stops checking who pays tax: enforcement drops from 50% to 5%. Tax rates stay exactly the same.",
    watch:
      "Watch the Shadow economy chart: over the next couple of years more and more work is paid off the books, so less tax comes in. People have more to spend, but the government has to borrow to fill the gap, and prices and interest rates climb.",
    needs: ["shadow"],
    apply(e) {
      e.setPolicy({ enforcement: 0.05 });
      e.log("Scenario started: Nobody checks. Tax and customs enforcement cut to 5%.");
    },
  },
  {
    id: "fairnessWins",
    title: "Left-leaning government",
    needs: ["politics"],
    summary: "The Fairness Party wins power.",
    intro: () =>
      "The Fairness Party wins an election and takes over. Over the next year it raises taxes on pay and profits, spends more, raises benefits, brings in a minimum wage and a tax-free allowance, and taxes the biggest savers. Voters get their say at an election two and a half years from now.",
    watch:
      "Watch income inequality narrow and public spending rise. Then see whether jobs and growth hold up with higher taxes, and what voters make of it at the next election.",
    apply(e) {
      e.setGovernment("parties", "fairness");
      e.politics.monthsToElection = 30;
      e.log("Scenario started: Left-leaning government. The Fairness Party takes office.");
    },
  },
  {
    id: "enterpriseWins",
    title: "Right-leaning government",
    needs: ["politics"],
    summary: "The Enterprise Party wins power.",
    intro: () =>
      "The Enterprise Party wins an election and takes over. Over the next year it cuts taxes on pay and profits, shrinks public spending and benefits, and scraps any minimum wage. Voters get their say at an election two and a half years from now.",
    watch:
      "Watch take-home pay and profits rise while public spending falls. Then see what happens to jobs, inequality and government debt, and whether voters keep the party in.",
    apply(e) {
      e.setGovernment("parties", "enterprise");
      e.politics.monthsToElection = 30;
      e.log("Scenario started: Right-leaning government. The Enterprise Party takes office.");
    },
  },
  {
    id: "electionCycle",
    title: "Politicians control rates",
    needs: ["politics"],
    summary: "The government leans on the central bank before an election.",
    intro: () =>
      "The central bank loses its independence and an election is 15 months away. The government pushes for cheap borrowing to make voters feel good before the vote.",
    watch:
      "Watch interest rates fall below what the central bank would normally choose, jobs and spending pick up before the election, and then inflation climb after it. Economists call this the political business cycle.",
    apply(e) {
      e.setPolicy({ independentCentralBank: false });
      e.setGovernment("parties");
      e.politics.monthsToElection = 15;
      e.log("Scenario started: Politicians control rates. The central bank loses its independence 15 months before an election.");
    },
  },
];

/** Experiments that need other countries. `apply` gets the whole world; the story is told from the home country. */
export interface WorldScenario extends Omit<Scenario, "apply"> {
  apply(w: World): void;
}

export const worldScenarios: WorldScenario[] = [
  {
    id: "tradeWar",
    title: "Trade war",
    // The other governments only hit back when parties run them.
    needs: ["countries", "politics"],
    summary: "Your country puts a 25% tariff on imports.",
    intro: () =>
      "Your government puts a 25% tax on everything bought from other countries, hoping people will buy home-made goods instead. Three months later the other governments hit back.",
    watch:
      "Watch imports fall at first, then exports fall as the others answer with tariffs of their own. Fewer goods cross borders and shoppers pay more. Open the World tab to see who charges whom.",
    apply(w) {
      w.home.setPolicy({ importTariff: 0.25 });
      w.home.log("Scenario started: Trade war. A 25% tariff on everything bought from other countries.");
    },
  },
  {
    id: "currencyUnion",
    title: "Join a union",
    needs: ["countries"],
    summary: "Share free trade, a currency and a budget with two neighbours.",
    intro: () =>
      "Your country, Borealis and Cassara form a union. They drop tariffs between them, lock their currencies together under one central bank, and pool 2% of what they make to support members that need it.",
    watch:
      "Watch trade with the other members grow, while Dorvan, left outside, sells less to them. Your interest rate is now set for all three countries, so it may not suit yours. Change the union in the World view.",
    apply(w) {
      w.createUnion({ name: "Northern Union", members: [0, 1, 2], currency: true, budget: true });
      w.home.log("Scenario started: Join a union. Free trade, one currency and a shared budget with Borealis and Cassara.");
    },
  },
  {
    id: "crisisAbroad",
    title: "Crisis abroad",
    needs: ["countries"],
    summary: "Every other country falls into recession.",
    intro: (k) =>
      `Nothing changes in your country, but people in all the others lose confidence and cut their spending by ${Math.round(15 * k)}%, and their banks stop lending so freely.`,
    watch:
      "Watch whether your exports fall as foreign customers cut back, and how much of the slump reaches your own jobs. Open the World tab to compare the countries.",
    apply(w) {
      for (const { economy } of w.countries.slice(1)) {
        economy.applyShock("confidenceCrash");
        economy.applyShock("creditCrunch");
      }
      w.home.log("Scenario started: Crisis abroad. Households in every other country lose confidence.");
    },
  },
];

/** Months of normal life simulated before the scenario starts, so the charts show a "before". */
export const SCENARIO_LEAD_IN = 24;
/** Months the dashboard plays after the scenario starts, then pauses. */
export const SCENARIO_RUN = 36;

export function findScenario(id: string): Scenario | undefined {
  return scenarios.find((s) => s.id === id);
}
