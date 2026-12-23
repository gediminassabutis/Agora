import { serviceDefs } from "../sim/services.ts";

/**
 * Plain-English explanations for every control and headline number, written
 * for someone who has never studied economics. Shown as tooltips.
 */
export const sliderHelp: Record<string, string> = {
  ...Object.fromEntries(serviceDefs.map((d) => [d.id, d.help])),
  incomeTax:
    "The share of everyone's pay that goes to the government as tax. Higher tax leaves people less to spend, but gives the government more money.",
  corporateTax:
    "The share of company profits paid as tax. Higher tax leaves less profit to pay out to the people who own the firms.",
  govSpendingShare:
    "How much the government buys (think schools, roads, hospitals), compared with everything the economy can make. Moving it changes every public service budget by the same proportion. More spending means more sales and jobs, but more borrowing unless taxes rise too.",
  benefitReplacement:
    "What someone out of work receives each month, compared with an average pay packet. 50% means half the average wage. Higher benefits soften job losses but cost the government more.",
  pension:
    "What everyone aged 67 and over receives each month, compared with an average pay packet. About one adult in four or five is retired here, so this is the most expensive benefit. A higher pension keeps older people out of poverty but needs higher taxes or more borrowing.",
  childBenefit:
    "Paid every month for each child under 18, whatever the parents earn. A child adds to what a household needs, so this mostly cuts child poverty.",
  housingBenefit:
    "How much of the rent the government covers for tenants on low incomes. The full share goes to those on up to half the average wage, shrinking to nothing at the average wage, and only to people with less than six months' average pay saved.",
  studentGrant:
    "What everyone at college or university gets each month, compared with an average pay packet. A bigger grant lets more people from families with little saved go on studying. It costs money now, and they are missing from work for two or three years; the extra skill arrives later and lasts a whole career.",
  studyFee:
    "What a student pays the government each month, compared with an average pay packet. Parents help if they can. Higher fees bring in a little money but put off families with little saved, and students who run out of money leave early.",
  sicknessBenefit:
    "What workers get while they are too ill to work, compared with their usual pay. Their employer keeps the job open but doesn't pay them. At None they live on savings until they recover.",
  inflationTarget:
    "How fast the central bank wants prices to rise each year. Most real central banks aim for 2%.",
  taylorInflationWeight:
    "How hard the central bank pushes interest rates up when prices rise faster than its target. Higher means it fights inflation more aggressively.",
  taylorUnemploymentWeight:
    "How hard the central bank cuts interest rates when people lose their jobs. Higher means it cares more about keeping people in work.",
  fixedRate:
    "The interest rate, set by you. Higher rates make loans more expensive and saving more rewarding, so people and firms spend less.",
  minimumWagePct:
    "The lowest pay a firm may offer, compared with today's average wage. It lifts the lowest pay, but if set too high firms may hire fewer people.",
  capitalRequirement:
    "How much of its own money a bank must put up for every loan it makes. Higher makes banks safer, but they lend less to firms and households. A bank whose losses use up all its capital fails.",
  loanSpread:
    "The extra interest banks charge on top of the central bank's rate. This sets the average: each bank goes a little above or below it to win customers or rebuild its capital, and households pay 3 points more than firms. Higher makes borrowing more expensive for everyone.",
  householdLoanLimit:
    "The most banks will lend a household, compared with its income over a year. People borrow for big purchases like a car, or to get through a rough patch. A higher limit means more spending now but more debt to repay later, and more people who can't pay if they lose their job. None means households can't borrow at all.",
  taxFreeAllowance:
    "Pay below this amount each month is not taxed, measured against an average pay packet. It makes tax fairer for low earners (they keep more of each pound), but the government collects less unless the tax rate rises.",
  wealthTax:
    "A yearly tax on savings above three months of average pay, so only the best-off savers pay it. Most of the gap between rich and poor in this model comes from who owns the firms, so this narrows it only a little.",
  basicIncome:
    "A payment every adult gets each month, in work or not, compared with an average pay packet. It gives everyone a floor and narrows the income gap, but it is expensive, and more spending also means more profit for the people who own firms.",
  importTariff:
    "A tax added to the price of everything bought from other countries. It pushes people towards home-made goods and brings in some tax, but shoppers pay more, and other governments may hit back with tariffs on what you sell them.",
  enforcement:
    "How strictly inspectors check that pay is declared and tariffs are paid. With few checks, more jobs are paid off the books and more foreign goods are smuggled in, so the government loses tax. Stricter checks catch more cheats and bring in fines, but inspectors cost money. High taxes and tariffs tempt people to dodge them however strict you are.",
  openness:
    "How keen people and firms are to buy from other countries when prices are the same. At 0 borders are closed and every country lives on its own.",
  confidence:
    "How upbeat households feel about the future. 1.00 is normal. Below 1 people worry and save more; above 1 they spend more freely.",
};

/** The choices when adding a country. */
export const addCountryHelp = {
  childrenPerCouple:
    "How many children a couple has over a lifetime. At about 2, births make up for deaths. With fewer, the population slowly shrinks and pensioners become a bigger share of it. With more, it grows. Be patient: a baby born today starts work in 18 years, so try the +1 year button.",
  households:
    "How many households live there. Arcadia starts with about 1,000. A bigger country buys and sells more, so its booms and slumps matter more to its neighbours.",
  productivity:
    "How much each worker makes at the start, compared with Arcadia. 50% is a poor country with low pay, 150% a rich one with high pay.",
  progress:
    "How fast its workers get better at what they do. A country that catches up fast grows quicker than the others and can overtake them.",
  party:
    "Who sets its taxes and spending. A party can lose power at elections. If you choose yourself, open the country to move its sliders.",
};

/** What each part of a union does. */
export const unionHelp = {
  currency:
    "Members use one money. Trade between them gets simpler to compare, but one central bank sets one interest rate for everyone, and a member in trouble can't let its own currency weaken to sell more.",
  budget:
    "Every member pays in 2% of what it makes, and the money is shared out per person, with more for members with high unemployment. Richer members usually pay more than they get back.",
};

export const controlHelp: Record<string, string> = {
  play: "Start or pause time. Each tick moves the economy forward by the amount chosen in Speed, as often as Tick every says. Pause any time to look around; the space bar does the same.",
  step: "Move forward one month, then stop. Good for watching changes slowly.",
  "step-year": "Move forward twelve months, then stop.",
  speed: "How many months pass on each tick while the economy is running.",
  "tick-rate": "How often a tick happens in real time while the economy is running. Slow it down to follow each change, or speed it up to see the long run. Speed sets how many months each tick covers.",
  seed: "A number that fixes the luck in the simulation. The same seed always gives the same story; change it and press Reset to see a different version of history.",
  reset: "Start a fresh economy with the policies currently on the sliders.",
  download: "Save every month's numbers as a spreadsheet file (CSV).",
  taylor:
    "When ticked, the central bank sets interest rates automatically: up when prices rise too fast, down when people lose their jobs. Untick it to set the rate yourself.",
  "tour-btn": "Show the short guided tour again.",
  "gov-mode-label":
    "You decide: you set taxes and spending yourself, and nobody votes. You, facing elections: you still set them, but every few years there is an election, and if you lose, the other side takes over and runs things itself. Two parties, chosen by voters: a left-leaning and a right-leaning party take turns, chosen by voters, and each sets policy its own way and reacts to slumps, debt and the polls.",
  "election-every-label": "How often voters choose the government. Shorter terms make governments more nervous about the polls.",
  "cb-independent":
    "When ticked, the central bank sets interest rates without listening to politicians, as in most rich countries today. Untick it and the governing party leans on it to keep rates low, especially before an election: a boom before the vote, higher prices after.",
  "retaliation-label":
    "When ticked, governments run by a party answer tariffs well above their own with matching ones after three months. Countries you run yourself never do this on their own.",
  "hold-election": "Ask voters right now instead of waiting for the next scheduled election.",
  mode: "Realistic: people and firms adjust gradually and shocks are moderate, closer to real economies. Dramatic: everything reacts fast and hard, so cause and effect are big and easy to see. Changing this starts a fresh economy.",
};

/** Shock explanations, sized to the model's shock scale. */
export function shockHelp(k: number): Record<string, string> {
  return {
    productivityBoom: `A new invention makes every worker ${Math.round(10 * k)}% more productive overnight.`,
    supplyShock: `Like an oil price spike: making goods suddenly takes ${Math.round(12 * k)}% more effort, so costs and prices go up.`,
    helicopterMoney: "The government hands every household a one-off cash gift worth half a month's average pay.",
    creditCrunch: "Banks suddenly become very cautious and charge more, so firms and households struggle to borrow.",
    confidenceCrash: `Households get scared about the future and cut their spending by ${Math.round(15 * k)}%.`,
    confidenceRestore: "Households stop worrying and go back to spending normally.",
  };
}

export const kpiHelp: Record<string, string> = {
  "GDP growth":
    "GDP is the total amount of goods the economy makes. Growth compares the last year with the year before: positive means the economy is getting bigger.",
  Inflation: "How much prices have gone up over the past year. A little (around 2%) is normal; a lot means your money buys less.",
  Population: "Everyone living here, children included, and how many were born and died over the last 12 months.",
  Unemployment: "The share of people of working age who don't have a job. Pensioners and students don't count, and neither does being off sick.",
  "Policy rate":
    "The interest rate set by the central bank. It feeds into every loan and savings account: higher rates cool the economy, lower rates heat it up.",
  "Debt / GDP":
    "Everything the government owes, compared with one year of the economy's output. It rises whenever the government spends more than it collects in tax.",
  "Trade balance":
    "What the country sells abroad minus what it buys, compared with everything it makes. Above zero is a surplus, below zero a deficit.",
  "Undeclared work":
    "The share of people at work who are paid off the books, so no tax is taken. It grows when taxes are high or inspections are rare. The tax dodged also counts tariffs dodged by smugglers.",
  Students:
    "People at college (two years) or university (three years). They don't work or count as unemployed.",
  Poverty:
    "The share of people, children included, in households living on less than 60% of the typical income. It counts what is left after tax and rent, and allows for children: each one adds 30% to what a household needs.",
  Approval:
    "The share of people who would vote for whoever governs if there were an election today. Each household judges on its own job and income, on how the country is doing, and on whether the government's ideas match its own views. Above 50% means the government would win.",
  "Wealth Gini":
    "A measure of how unequal wealth is: 0 means everyone owns the same, 1 means one household owns everything.",
};

export const chartHelp: Record<string, string> = {
  "Real GDP": "How much the whole economy produces each month, measured in goods so that price changes don't distort it.",
  "Inflation and interest rates":
    "Orange is how fast prices are rising. Blue is the interest rate the central bank sets in response. The dashed line is the inflation it aims for.",
  Unemployment: "The share of people without a job. It rises in bad times as firms lay workers off.",
  Spending:
    "Who buys what gets made: households (consumption), firms buying equipment (investment) and the government. A fall in any of them means fewer sales.",
  "Real wage": "What an average month's pay can actually buy, after accounting for prices.",
  "Government debt": "What the government owes, compared with a year's output. It grows when spending is higher than tax income.",
  "Income and spending":
    "Everything the government takes in (blue) and pays out (orange) each month. When orange is above blue, it borrows the difference.",
  "Government balance":
    "The government's account, in money. Below zero it owes that much. It can shrink compared with the economy even while it grows in money, because prices and output rise too: the Government debt chart shows that side.",
  Inequality: "How unevenly wealth and income are shared. Higher numbers mean a bigger gap between rich and poor.",
  "Trade with other countries":
    "Goods sold to other countries (exports) and bought from them (imports). They depend on prices, the exchange rate, tariffs, and how well the other countries are doing.",
  "Exchange rate":
    "What this country's money is worth against the others', starting at 100. Stronger makes imports cheaper but exports harder to sell. Fast-rising prices weaken it; high interest rates strengthen it.",
  Benefits:
    "What each group of benefits costs, compared with everything the economy makes. Pensions are steady, while unemployment benefit jumps in a slump.",
  Poverty:
    "Who is struggling. Try moving one benefit at a time: the pension mostly moves the pensioner line and child benefit the children line. Because poverty is measured against the typical income, it can fall in a slump if everyone gets poorer together.",
  Education:
    "It changes slowly, because only young people choose whether to study. Raise the student grant or cut fees and the green line moves within months, but it takes decades to change the blue and orange ones.",
  "What studying pays":
    "100% is the average pay of people who went to work straight from school. Part of the gap is what people learned, and part is that talented people are more likely to study in the first place.",
  "Public mood": "Blue is the share of people who back whoever governs: above the dashed 50% line they would win an election today. Orange is the share who prefer the Fairness Party to the Enterprise Party.",
  "Shadow economy":
    "What goes on out of the tax office's sight. Blue is work paid off the books: worker and firm split the tax they save. Orange is the share of foreign goods smuggled in to dodge the tariff, so it stays at zero without one. Green is the tax the government misses out on. Real statistics can only guess at all three.",
  Population:
    "People of working age make everything the country produces and pay most of the tax. Children join them at 18, and leave them for retirement at 67. When pensioners grow faster than workers, pensions take up more of what the country makes.",
  "Births and deaths":
    "When the births line is above the deaths line the population grows, and below it the population shrinks. Most people die at an advanced age, so deaths follow how many older people there are.",
  "Bank lending": "What firms (blue) and households (orange) owe the banks. Borrowing lifts spending today, but has to be repaid out of tomorrow's income, so lending booms often come before a crash.",
};
