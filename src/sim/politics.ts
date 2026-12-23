import type { GovernmentMode, PolicyConfig } from "./config.ts";
import type { Economy, MacroSnapshot } from "./economy.ts";
import { inWorkforce } from "./people.ts";
import { Rng } from "./rng.ts";
import { type ServiceNumbers, splitBudget, usualBudgets } from "./services.ts";
import { adjustIncomeTax, incomeTaxSaved, type Systems } from "./systems.ts";

/**
 * Politics: what voters think of the government, elections, and (optionally)
 * two parties that run policy themselves.
 *
 * Voting is agent-based like the rest of the model. Every household judges
 * the government on its own experience (has it got a job, is its real income
 * rising) and on the national picture (unemployment, inflation, growth), and
 * weighs that against how close each side's policies are to its own views.
 * Richer households lean towards low taxes, poorer ones and the unemployed
 * towards more redistribution. Adding up every household gives the polls and
 * the election result.
 *
 * Politics has its own random numbers, so switching it on or off never
 * changes the economy's luck: with "you decide" the economy runs exactly as
 * it did before politics existed.
 */

export type PartyId = "fairness" | "enterprise";

/** The levers a party wants to set. Minimum wage is a share of the average wage. */
export interface Platform {
  incomeTax: number;
  corporateTax: number;
  govSpendingShare: number;
  benefitReplacement: number;
  minimumWagePct: number;
  taxFreeAllowance: number;
  wealthTax: number;
  basicIncome: number;
  pension: number;
  childBenefit: number;
  housingBenefit: number;
  sicknessBenefit: number;
  studentGrant: number;
  studyFee: number;
  importTariff: number;
  enforcement: number;
}

export interface Party {
  id: PartyId;
  name: string;
  leaning: "left" | "right";
  /** One line on what the party stands for. */
  pitch: string;
  platform: Platform;
  /** How it divides government spending between the public services (adds up to 1). */
  priorities: ServiceNumbers;
  /** Debt / GDP above which the party starts cutting back. */
  debtLimit: number;
  /** How much it raises spending (share of output) when unemployment is high. */
  stimulus: number;
}

export const parties: Record<PartyId, Party> = {
  fairness: {
    id: "fairness",
    name: "Fairness Party",
    leaning: "left",
    pitch:
      "Higher taxes on profits and the well-off, more public spending, better benefits, a minimum wage and a tax-free allowance for low earners.",
    platform: {
      incomeTax: 0.4,
      corporateTax: 0.24,
      govSpendingShare: 0.25,
      benefitReplacement: 0.58,
      minimumWagePct: 0.35,
      taxFreeAllowance: 0.15,
      wealthTax: 0.005,
      basicIncome: 0,
      pension: 0.38,
      childBenefit: 0.07,
      housingBenefit: 0.65,
      sicknessBenefit: 0.6,
      studentGrant: 0.35,
      studyFee: 0,
      importTariff: 0.04,
      enforcement: 0.6,
    },
    priorities: { healthcare: 0.34, education: 0.24, policing: 0.07, transport: 0.11, socialCare: 0.18, defence: 0.06 },
    debtLimit: 1.2,
    stimulus: 0.04,
  },
  enterprise: {
    id: "enterprise",
    name: "Enterprise Party",
    leaning: "right",
    pitch: "Lower taxes on pay and profits, a smaller state, leaner benefits and no minimum wage, so firms keep more and hire.",
    platform: {
      incomeTax: 0.31,
      corporateTax: 0.12,
      govSpendingShare: 0.17,
      benefitReplacement: 0.35,
      minimumWagePct: 0,
      taxFreeAllowance: 0,
      wealthTax: 0,
      basicIncome: 0,
      pension: 0.32,
      childBenefit: 0.03,
      housingBenefit: 0.35,
      sicknessBenefit: 0.4,
      studentGrant: 0.2,
      studyFee: 0.15,
      importTariff: 0.01,
      enforcement: 0.4,
    },
    priorities: { healthcare: 0.3, education: 0.22, policing: 0.12, transport: 0.13, socialCare: 0.12, defence: 0.11 },
    debtLimit: 0.7,
    stimulus: 0.02,
  },
};

/** What a party would do given which parts of the model are on: it doesn't tax for things that don't exist. */
export function platformWith(id: PartyId, systems: Systems): Platform {
  const { platform } = parties[id];
  return { ...platform, incomeTax: adjustIncomeTax(platform.incomeTax, systems) };
}

/** Services that get a bigger share of the budget from this party than usual. */
export function favouredServices(id: PartyId): Array<keyof ServiceNumbers> {
  const usual = splitBudget(1, usualBudgets);
  return (Object.keys(usual) as Array<keyof ServiceNumbers>).filter((s) => parties[id].priorities[s] > usual[s] + 0.01);
}

export function otherParty(id: PartyId): PartyId {
  return id === "fairness" ? "enterprise" : "fairness";
}

/** Who governs: a party, or the person using the dashboard. */
export type Incumbent = PartyId | "you";

export interface ElectionResult {
  month: number;
  /** Who held office going in. */
  incumbent: Incumbent;
  /** Who holds office now. */
  winner: Incumbent;
  /** Vote share of the incumbent (0..1). */
  incumbentShare: number;
}

/** What the government is reacting to right now (parties mode). */
export type Stance = "platform" | "stimulus" | "austerity" | "cooling" | "giveaway";

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/**
 * Where a set of policies sits from left (−1) to right (+1). Built from five
 * groups so that adding more redistributive levers doesn't swamp the classic
 * ones: tax rates, public spending, benefits, the minimum wage and
 * redistribution (tax-free allowance, wealth tax, basic income).
 */
export function policyPosition(p: Platform): number {
  const left = [
    clamp(((p.incomeTax - 0.36) / 0.1 + (p.corporateTax - 0.2) / 0.1) / 2, -1, 1),
    clamp((p.govSpendingShare - 0.22) / 0.06, -1, 1),
    clamp(generosity(p), -1, 1),
    clamp(p.minimumWagePct / 0.6, -1, 1),
    clamp((p.taxFreeAllowance / 0.4 + p.wealthTax / 0.015) / 2, -1, 1),
  ];
  return -left.reduce((a, x) => a + x, 0) / left.length;
}

/** How generous benefits are compared with the usual ones (0): half unemployment benefit, half the rest, plus any basic income. */
function generosity(p: Platform): number {
  const others = [(p.pension - 0.35) / 0.1, (p.childBenefit - 0.05) / 0.05, (p.housingBenefit - 0.5) / 0.4, (p.sicknessBenefit - 0.5) / 0.3];
  const rest = others.reduce((a, x) => a + clamp(x, -1.5, 1.5), 0) / others.length;
  return (0.5 * (p.benefitReplacement - 0.5)) / 0.2 + 0.5 * rest + p.basicIncome / 0.2;
}

/**
 * The levers of a live policy, ready to compare with the parties' platforms: the
 * minimum wage is measured against today's average wage offer, and income tax as
 * it would be with every system on.
 */
export function platformOf(p: PolicyConfig, avgWageOffer: number, systems: Systems): Platform {
  return {
    incomeTax: p.incomeTax + incomeTaxSaved(systems),
    corporateTax: p.corporateTax,
    govSpendingShare: p.govSpendingShare,
    benefitReplacement: p.benefitReplacement,
    minimumWagePct: avgWageOffer > 0 ? p.minimumWage / avgWageOffer : 0,
    taxFreeAllowance: p.taxFreeAllowance,
    wealthTax: p.wealthTax,
    basicIncome: p.basicIncome,
    pension: p.pension,
    childBenefit: p.childBenefit,
    housingBenefit: p.housingBenefit,
    sicknessBenefit: p.sicknessBenefit,
    studentGrant: p.studentGrant,
    studyFee: p.studyFee,
    importTariff: p.importTariff,
    enforcement: p.enforcement,
  };
}

export class Politics {
  incumbent: Incumbent = "you";
  /** Months until the next election (ignored when nobody stands for election). */
  monthsToElection: number;
  /** Months the current government has been in office. */
  monthsInOffice = 0;
  /** Share of households who would back the government at an election today. */
  approval = 0.5;
  /** Share who would vote for the Fairness Party over the Enterprise Party. */
  fairnessShare = 0.5;
  /** What people are least happy about, in a few plain words, or null if nothing stands out. */
  grievance: string | null = null;
  stance: Stance = "platform";
  private monthsInStance = 0;
  elections: ElectionResult[] = [];

  private mode: GovernmentMode;
  private readonly rng: Rng;
  /** Each household's own left (−) / right (+) leaning before wealth and job status. */
  private readonly baseIdeology: number[] = [];
  /** Fast and slow averages of each household's real income, to judge "am I better off?". */
  private readonly fastIncome: number[] = [];
  private readonly slowIncome: number[] = [];
  private started = false;

  constructor(seed: number, households: number, mode: GovernmentMode, electionEvery: number) {
    this.rng = new Rng((seed ^ 0x5eed_b0a7) >>> 0);
    for (let i = 0; i < households; i++) this.addVoter(i);
    this.mode = mode;
    this.monthsToElection = electionEvery;
  }

  /** Someone reaches voting age, with views of their own. */
  addVoter(id: number): void {
    this.baseIdeology[id] = this.rng.normal(0, 0.6);
    this.fastIncome[id] = 0;
    this.slowIncome[id] = 0;
  }

  get governmentMode(): GovernmentMode {
    return this.mode;
  }

  /** How far the government is pushing the central bank to hold rates down (annual, 0 = none). */
  ratePressure(e: Economy): number {
    const p = e.policy;
    if (!e.systems.politics || p.independentCentralBank || this.mode !== "parties") return 0;
    return this.monthsToElection <= 18 ? 0.03 : 0.01;
  }

  /** Start or change who governs. Called when the dashboard switches mode. `party` forces who takes office. */
  setMode(e: Economy, mode: GovernmentMode, party?: PartyId): void {
    if (mode === this.mode && this.started && (party === undefined || party === this.incumbent)) return;
    const was = this.mode;
    this.mode = mode;
    this.started = true;
    this.monthsToElection = e.policy.electionEvery;
    this.stance = "platform";
    if (mode === "parties") {
      // The party whose ideas are closest to today's policies forms the government.
      const here = policyPosition(platformOf(e.policy, e.averageWageOffer(), e.systems));
      const pick: PartyId =
        party ??
        (Math.abs(here - policyPosition(parties.fairness.platform)) <= Math.abs(here - policyPosition(parties.enterprise.platform))
          ? "fairness"
          : "enterprise");
      const changed = this.incumbent !== pick;
      if (changed) this.monthsInOffice = 0;
      this.incumbent = pick;
      if (was !== mode || changed)
        e.log(`Politics: the ${parties[pick].name} takes office. Voters will choose who governs every ${years(e.policy.electionEvery)}.`);
    } else {
      if (this.incumbent !== "you") this.monthsInOffice = 0;
      this.incumbent = "you";
      if (was !== mode)
        e.log(
          mode === "youElected"
            ? `Politics: you set the policies, and face voters every ${years(e.policy.electionEvery)}.`
            : "Politics: you set the policies, with no elections.",
        );
    }
  }

  /** The party challenging the government: the other party, or for "you" the party least like your policies. */
  challenger(e: Economy): PartyId {
    if (this.incumbent !== "you") return otherParty(this.incumbent);
    const here = policyPosition(platformOf(e.policy, e.averageWageOffer(), e.systems));
    return here <= 0 ? "enterprise" : "fairness";
  }

  /** Monthly update, after the month's numbers are in. */
  update(e: Economy, snap: MacroSnapshot): void {
    this.trackIncomes(e, snap);
    // Switched off: nobody is asked, nobody campaigns, and the election clock stands still.
    if (!e.systems.politics) return;
    if (!this.started) {
      this.started = true;
      if (this.mode !== "you") {
        const m = this.mode;
        this.mode = "you";
        this.setMode(e, m);
      }
    }
    this.monthsInOffice++;
    const poll = this.poll(e, snap, 0);
    this.approval = poll.incumbentShare;
    this.fairnessShare = poll.fairnessShare;
    this.grievance = this.mainGrievance(e, snap);

    if (this.mode === "you") return;
    this.monthsToElection--;
    if (this.monthsToElection <= 0) this.holdElection(e, snap);
    if (this.mode === "parties") this.govern(e, snap);
  }

  /** Hold an election now. Returns the result, or null if nobody stands for election. */
  holdElection(e: Economy, snap?: MacroSnapshot): ElectionResult | null {
    if (this.mode === "you" || !e.systems.politics) return null;
    const s = snap ?? e.history[e.history.length - 1];
    const before = this.incumbent;
    const challenger = this.challenger(e);
    const { incumbentShare } = this.poll(e, s, 0.25);
    const won = incumbentShare >= 0.5;
    const result: ElectionResult = { month: e.month, incumbent: before, winner: won ? before : challenger, incumbentShare };
    this.elections.push(result);
    this.monthsToElection = e.policy.electionEvery;
    const share = `${Math.round(incumbentShare * 100)}%`;
    const other = `${Math.round((1 - incumbentShare) * 100)}%`;
    const why = this.grievance ? ` Voters were most unhappy about ${this.grievance}.` : "";
    if (won) {
      e.log(
        before === "you"
          ? `Election: you win another term with ${share} of the vote.`
          : `Election: the ${parties[before as PartyId].name} is re-elected with ${share} of the vote.`,
      );
    } else {
      this.incumbent = challenger;
      this.monthsInOffice = 0;
      this.stance = "platform";
      if (before === "you") {
        this.mode = "parties";
        e.setPolicy({ government: "parties" });
        e.log(
          `Election: you lose, ${share} to ${other}. The ${parties[challenger].name} takes over and will now run policy itself.${why}`,
        );
      } else {
        e.log(
          `Election: the ${parties[challenger].name} wins ${other} to ${share} and takes over from the ${parties[before as PartyId].name}.${why}`,
        );
      }
    }
    this.approval = this.poll(e, s, 0).incumbentShare;
    return result;
  }

  // ------------------------------------------------------------ voters

  private trackIncomes(e: Economy, snap: MacroSnapshot): void {
    const price = snap.priceLevel > 0 ? snap.priceLevel : 1;
    for (const h of e.households) {
      const real = Math.max(0, h.income) / price;
      const i = h.id;
      if (this.slowIncome[i] === 0) {
        this.fastIncome[i] = real;
        this.slowIncome[i] = real;
      } else {
        this.fastIncome[i] += 0.25 * (real - this.fastIncome[i]);
        this.slowIncome[i] += (real - this.slowIncome[i]) / 18;
      }
    }
  }

  /** How the country as a whole is doing, from a voter's point of view (0 = normal). */
  private nationalMood(e: Economy, snap: MacroSnapshot): number {
    return (
      -8 * (snap.unemployment - 0.05) -
      6 * Math.max(0, Math.abs(snap.inflation - e.policy.inflationTarget) - 0.01) +
      4 * clamp(this.growth(e), -0.1, 0.1)
    );
  }

  private growth(e: Economy): number {
    const h = e.history;
    if (h.length < 24) return 0;
    let a = 0;
    let b = 0;
    for (let k = 1; k <= 12; k++) {
      a += h[h.length - k].realGdp;
      b += h[h.length - 12 - k].realGdp;
    }
    return b > 0 ? a / b - 1 : 0;
  }

  /**
   * Ask every household who it would vote for. `noise` adds election-day
   * randomness (turnout, candidates, the weather) to each voter.
   */
  private poll(e: Economy, snap: MacroSnapshot, noise: number): { incumbentShare: number; fairnessShare: number } {
    const hh = e.households;
    const n = hh.length;
    // Wealth rank: the better off lean towards lower taxes.
    const order = hh.map((_, k) => k).sort((a, b) => hh[a].cash - hh[b].cash);
    const rank = new Float64Array(n);
    order.forEach((who, k) => (rank[who] = n > 1 ? k / (n - 1) : 0.5));

    const challenger = this.challenger(e);
    // You are judged on the policies you have set; a party on what it stands for.
    const govPos =
      this.incumbent === "you"
        ? policyPosition(platformOf(e.policy, e.averageWageOffer(), e.systems))
        : policyPosition(parties[this.incumbent].platform);
    const chalPos = policyPosition(parties[challenger].platform);
    const fairPos = policyPosition(parties.fairness.platform);
    const entPos = policyPosition(parties.enterprise.platform);
    const national = this.nationalMood(e, snap);
    // "Time for a change": long-serving governments slowly wear out their welcome.
    // Only when there are elections to grow tired of.
    const fatigue = this.mode === "you" ? 0 : Math.min(0.15, Math.max(0, this.monthsInOffice - 48) * 0.002);

    let backGov = 0;
    let backFair = 0;
    for (const [k, h] of hh.entries()) {
      const i = h.id;
      const unemployed = h.employer === null && inWorkforce(h, e.structural);
      const ideology = this.baseIdeology[i] + 0.6 * (rank[k] - 0.5) - (unemployed ? 0.15 : 0);
      const better = this.slowIncome[i] > 0 ? this.fastIncome[i] / this.slowIncome[i] - 1 : 0;
      const personal = (unemployed ? -0.4 : 0) + 1.5 * clamp(better, -0.3, 0.3);
      // Capped: even in a deep slump, people with strong views mostly stick with their side.
      const econ = clamp(0.35 * national + 0.35 * personal, -0.4, 0.4);
      const shock = noise > 0 ? this.rng.normal(0, noise) : 0;
      const uGov = econ - Math.abs(ideology - govPos) - fatigue + shock;
      const uChal = -Math.abs(ideology - chalPos);
      if (uGov >= uChal) backGov++;
      // Party preference, judging whichever party governs on the economy.
      const fairBonus = this.incumbent === "fairness" ? econ : this.incumbent === "enterprise" ? -econ : 0;
      if (fairBonus - Math.abs(ideology - fairPos) >= -Math.abs(ideology - entPos)) backFair++;
    }
    return { incumbentShare: backGov / n, fairnessShare: backFair / n };
  }

  private mainGrievance(e: Economy, snap: MacroSnapshot): string | null {
    const complaints: Array<[number, string]> = [
      [8 * (snap.unemployment - 0.06), "unemployment"],
      [6 * (snap.inflation - e.policy.inflationTarget - 0.02), "rising prices"],
      [-4 * (this.growth(e) + 0.01), "a shrinking economy"],
    ];
    let fallingIncomes = 0;
    for (const h of e.households) if (this.slowIncome[h.id] > 0 && this.fastIncome[h.id] < this.slowIncome[h.id] * 0.95) fallingIncomes++;
    complaints.push([(fallingIncomes / e.households.length - 0.3) * 1.5, "falling living standards"]);
    complaints.sort((a, b) => b[0] - a[0]);
    return complaints[0][0] > 0 ? complaints[0][1] : null;
  }

  // ------------------------------------------------------------ a party in government

  /** Nudge policy toward what the governing party wants, given the state of the economy. */
  private govern(e: Economy, snap: MacroSnapshot): void {
    if (this.incumbent === "you") return;
    const party = parties[this.incumbent];
    const p = e.policy;
    const t = platformWith(this.incumbent, e.systems);

    // Decide what to react to. Each reaction starts at one threshold and stops at a
    // lower one, and lasts at least six months, so the government doesn't flip-flop.
    const was = this.stance;
    const holding = was !== "platform" && was !== "giveaway" && this.monthsInStance < 6;
    const slump = snap.unemployment > p.naturalUnemployment + (was === "stimulus" ? 0.01 : 0.025);
    const debt = snap.debtToGdp > party.debtLimit - (was === "austerity" ? 0.05 : 0);
    const hot = snap.inflation > p.inflationTarget + (was === "cooling" ? 0.015 : 0.03);
    let stance: Stance = holding ? was : slump ? "stimulus" : debt ? "austerity" : hot ? "cooling" : "platform";
    // Trailing in the polls with an election within a year: sweeteners.
    if (this.monthsToElection <= 12 && this.approval < 0.5 && stance !== "austerity") stance = "giveaway";
    if (stance === "stimulus") t.govSpendingShare += party.stimulus;
    if (stance === "austerity") {
      t.govSpendingShare -= 0.03;
      t.incomeTax += 0.02;
    }
    if (stance === "cooling") t.govSpendingShare -= 0.02;
    if (stance === "giveaway") {
      t.incomeTax -= 0.03;
      t.govSpendingShare += 0.02;
    }

    if (stance !== this.stance) {
      const name = `the ${party.name}`;
      const lines: Record<Stance, string> = {
        platform: `Government: ${name} goes back to its usual plans.`,
        stimulus: `Government: with unemployment at ${(snap.unemployment * 100).toFixed(1)}%, ${name} raises public spending to support jobs.`,
        austerity: `Government: with debt at ${Math.round(snap.debtToGdp * 100)}% of GDP, ${name} cuts spending and raises taxes.`,
        cooling: `Government: with inflation at ${(snap.inflation * 100).toFixed(1)}%, ${name} trims spending to cool the economy.`,
        giveaway: `Government: behind in the polls with an election coming, ${name} cuts income tax and spends more.`,
      };
      e.log(lines[stance]);
      this.stance = stance;
      this.monthsInStance = 0;
    }
    this.monthsInStance++;

    // Governments change things gradually: close about a tenth of the gap each month.
    const step = 0.1;
    const move = (cur: number, target: number) => {
      const next = cur + step * (target - cur);
      // Finish the job once close, so "none" really becomes none.
      return Math.abs(next - target) < 1e-3 * Math.max(1, Math.abs(target)) ? target : next;
    };
    const avgWage = e.averageWageOffer();
    const budgets = splitBudget(t.govSpendingShare, party.priorities);
    for (const id of Object.keys(budgets) as Array<keyof ServiceNumbers>) budgets[id] = move(p[id], budgets[id]);
    e.setPolicy({
      // The total below decides how much there is; these decide how it is divided.
      ...budgets,
      incomeTax: clamp(move(p.incomeTax, t.incomeTax), 0, 0.6),
      corporateTax: clamp(move(p.corporateTax, t.corporateTax), 0, 0.5),
      govSpendingShare: clamp(move(p.govSpendingShare, t.govSpendingShare), 0.05, 0.45),
      benefitReplacement: clamp(move(p.benefitReplacement, t.benefitReplacement), 0, 1),
      minimumWage: Math.max(0, avgWage * move(avgWage > 0 ? p.minimumWage / avgWage : 0, t.minimumWagePct)),
      taxFreeAllowance: clamp(move(p.taxFreeAllowance, t.taxFreeAllowance), 0, 1),
      wealthTax: clamp(move(p.wealthTax, t.wealthTax), 0, 0.05),
      basicIncome: clamp(move(p.basicIncome, t.basicIncome), 0, 0.5),
      pension: clamp(move(p.pension, t.pension), 0, 1),
      childBenefit: clamp(move(p.childBenefit, t.childBenefit), 0, 0.5),
      housingBenefit: clamp(move(p.housingBenefit, t.housingBenefit), 0, 1),
      sicknessBenefit: clamp(move(p.sicknessBenefit, t.sicknessBenefit), 0, 1),
      studentGrant: clamp(move(p.studentGrant, t.studentGrant), 0, 0.6),
      studyFee: clamp(move(p.studyFee, t.studyFee), 0, 0.5),
      importTariff: clamp(move(p.importTariff, t.importTariff), 0, 1),
      enforcement: clamp(move(p.enforcement, t.enforcement), 0, 1),
    });
  }
}

function years(months: number): string {
  return months % 12 === 0 ? `${months / 12} years` : `${months} months`;
}
