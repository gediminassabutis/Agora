# Agora

An agent-based economics simulator that goes from micro to macro. Several countries trade with each other (four to start with, up to eight), and in each one hundreds of households and firms, five competing banks, a government and a central bank follow simple, local rules. GDP, inflation, unemployment, inequality and business cycles are not programmed in: they are measured from what the agents do.

Everything runs in the browser. There is no server.

## What you can do

New to economics? The dashboard is built to be picked up without any background:

- **Guided tour** on your first visit (replay it from the **Tour** button) walks through the page in ten short steps.
- **Ready-made scenarios**: Recession, Interest rate hike, Government stimulus, Energy crisis, Technology boom, Austerity, tax inspectors sent home, a left-leaning or right-leaning government taking power, and politicians taking control of interest rates before an election. One click starts a fresh economy, plays two normal years, makes the change and plays three more, then pauses.
- **"What's happening" panel** explains in plain words what just happened and why: since your last change (or over the last year), what happened to output, jobs, prices, interest rates, wages, debt and lending, including slumps and price spikes that have already passed.
- **Realistic or Dramatic model**: a switch at the top. Realistic (the default) has people and firms adjust gradually and uses half-size shocks, so a recession costs a few points of unemployment and an energy crisis peaks near 10% inflation. Dramatic is the original tuning: fast, big reactions that make cause and effect obvious, but swings far larger than real economies.
- **Switch whole systems on or off**: under "What's included", turn off other countries, politics, competing banks, household loans, life stages (age, children, rent and illness, with their benefits), births and deaths, schools and universities, public services or the shadow economy to study one thing at a time, or press **Just the basics** to switch them all off. It works in the middle of a run, hides everything that belongs to the system, and is remembered for your next visit. Everything starts switched on.
- **Plain-English tooltips**: every slider, button, headline number and chart has a **?** that says what it means and what it does.
- **Made for phones too**: on a small screen the page becomes tabs along the bottom (Now, Charts, Budget, People, Change) with **Run** always in reach. The headline numbers stay in sight above the sliders, and speed, model, reset and download are under **Settings**.

For everyone:

- **Run the economy** month by month or year by year, choosing how many months pass per tick (Speed) and how often a tick happens in real time (Tick every: fast, 0.5, 1, 2 or 4 seconds). Pause any time with **Pause**, the space bar, or the Pause button in the zoom-in panel, and watch the macro dashboard: real GDP, inflation vs. the policy rate, unemployment, the spending mix (consumption, investment, government), real wages, government debt, inequality and bank lending.
- **Several countries**: you run Arcadia. Rich Borealis, big and fast-growing Cassara, and small Dorvan (whose politicians lean on its central bank) each have their own people, firms, money and elections. Switch between them at the top of the page; every control works on whichever country is open, so you can take over any of them.
- **Add countries**: in the World view, add up to four more, ready-made or your own design (name, size, output per worker, growth and who governs). A new country joins the running world with a past of its own, lived without trade, and can be opened, traded with and put in unions like the others. Added countries are remembered for your next visit and can be removed again.
- **World view**: compare the countries, see who sells to whom, and follow currencies and trade balances. Shocks pressed here hit every country at once. **Openness to trade** goes from closed borders to very open.
- **Tariffs**: set a country's import tariff. Governments run by a party answer unusually high tariffs with their own (switch this off in the World view).
- **Unions**: join two or more countries. Members trade without tariffs and buy more from each other. Optionally they share a currency (exchange rates between them are locked, and one central bank sets a single rate for all) and a budget (each pays in 2% of GDP, shared out per person, with more for high unemployment). Unions can be changed or dissolved while the world runs.
- **Politics**: choose who runs the government.
  - **You decide** (the default): you set every lever and nobody votes. A poll still shows how many people like how things are run, and their biggest complaint.
  - **You, facing elections**: you still set the levers, but every 3, 4 or 5 years voters decide. Lose, and the opposition party takes over and runs policy itself.
  - **Two parties, chosen by voters**: the left-leaning Fairness Party and the right-leaning Enterprise Party take turns. Each moves the levers gradually toward its own platform, spends more in a slump, cuts back when debt passes its limit, trims spending when inflation runs hot, and hands out tax cuts when it trails in the polls before an election.
  - Untick **Independent central bank** and the governing party leans on the central bank to keep rates low, hardest in the 18 months before a vote: a boom before the election, higher inflation after (the political business cycle).
  - Voting is agent-based: each household judges the government on its own job and real income, on unemployment, inflation and growth, and on how close each side's policies are to its own views (richer households lean towards lower taxes, the unemployed towards more support). The **Public mood** chart and **Approval** tile show the polls, and the story panel explains who governs, what they're doing and why.
- **Change policy live**: income and corporate tax, a tax-free allowance, a wealth tax on larger savings, government spending, the inflation target and how hard the central bank reacts (or switch off the Taylor rule and set the rate yourself), a minimum wage, bank capital requirements, loan spreads and how much households may borrow.
- **Public services**: healthcare, education, police and courts, transport and roads, social care, and defence. Each has its own budget slider, and together they make up government spending (move that slider to scale them all). The table under Government finances shows what each costs in total and per person, the jobs it supports, how good it is and what that does to the economy. Each party divides the money its own way.
- **Schools, colleges and universities**: young people leave school with skill that depends on talent and on the education budget, then start work or study for two or three more years. Set the student grant and fees, watch the **Education** and **What studying pays** charts, or zoom in on someone and send them to university yourself.
- **Police the shadow economy**: high taxes push work off the books and high tariffs bring in smugglers. One slider sets how strictly inspectors check. The **Shadow economy** chart shows the result and the tax lost, and zooming in on a firm or household shows who is paid off the books.
- **Support households**: a state pension, child benefit, housing benefit, sickness benefit, unemployment benefit and a basic income, each with its own slider. The **Benefits** chart shows what they cost and the **Poverty** chart who they help.
- **Let the population grow, shrink or age**: older people die and children grow up to join the workforce. **Children per couple** sets how many are born: about 2 keeps the population steady, fewer makes the country smaller and older. The **Population** and **Births and deaths** charts show where it is heading.
- **Government finances**: what the government holds or owes in money, what each tax, tariff and fine brought in over the last 12 months, and what went on each public service, tax and customs inspectors, each benefit, interest, bank rescues and unions. Every payment is counted once, so income minus spending is always the change in the balance.
- **Trigger shocks**: a technology boom, a supply shock, helicopter money, a credit crunch, a confidence crash.
- **Zoom in on one firm or household**: click a row in the firm or household table, a dot in the firm chart, or look one up by number. A side panel shows how that agent is doing in plain words and in charts tracked month by month, and lets you change it while the economy runs:
  - a firm's productivity, a fixed markup or a fixed wage offer (untick to hand the decision back to the firm), a cash grant or levy, or forgiving its bank debt; jump from a firm to any of its workers;
  - a household's age, children, whether it rents, its skill, how much it spends compared with normal, whether it wants to work, quitting its job, a cash grant or levy, or forgiving its bank debt; jump from a household to its employer or usual shop.
  Every change is logged in the timeline, and grants and levies come from and go to the government's account, so the books still balance. A household here is one adult and any children.
- **Compare the banks**: a table of every bank's customers, savings, loans, rates and health. They undercut each other for customers, charge more after losses, and can fail.
- **Look inside**: the wealth distribution and Lorenz curve, every firm's size and price, the largest employers, and a sample of individual households you can follow over time.
- **Export** every monthly indicator as CSV.

## The model

One step is one month:

1. **Central bank** sets the policy rate with a smoothed Taylor rule and a zero lower bound.
2. **Firms plan** production from adaptive sales expectations and an inventory target, adjust wage offers (expected inflation, productivity trend, a Phillips-curve slack term, and pressure from unfilled vacancies) and borrow if they can't cover the wage bill. Banks lend subject to a capital requirement, a leverage cap, a limit on how much one customer may owe (25% of the bank's capital), and refuse firms that owe far more than they own.
3. **Labour market**: layoffs (capped per month), natural separations, and search. Unemployed households apply to a few firms and take the best offer above a reservation wage that decays with time out of work. Some employed workers search on the job.
4. **Production, wages, benefits and rent**: output = labour at work (skill-weighted) × productivity. Wages are taxed; workers off sick aren't paid. The government then pays benefits, and tenants pay rent (see below).
5. **Banks and interest**: interest on loans, deposits and government debt; households repay part of their loans. A household out of work holds on to its savings, and after three missed payments the loan is written off and it can't borrow for five years.
6. **Goods market**: households spend out of smoothed income and wealth, damped by the real interest rate and scaled by confidence. Each visits a few firms and buys from the cheapest first. Now and then a household in work makes a big purchase and borrows what its savings don't cover, less often when real rates are high or confidence is low. The government buys its share. Firms invest, more when busy and when real borrowing costs are low, and investment raises their productivity.
7. **Books**: corporate tax, loan repayment, dividends to owners (ownership is heavily skewed, which drives wealth inequality). Prices are a markup over unit labour cost; the markup rises when a firm sells out and falls when stock piles up, with competition pulling it toward a normal level.
8. **Exit and entry**: insolvent or idle firms go bankrupt; the bank writes off what it can't recover; investors fund a replacement firm.
9. **Bank competition** (`banking.ts`): each customer has one bank for savings and loans. Banks with a small share undercut on rates, banks short of capital or nursing losses charge more, and a few customers each month move to a better rate, refinancing their loan. A bank with no capital left fails: the government covers the hole, rivals take over the customers and a new bank opens.

### Life and benefits

`people.ts` gives each household an age, children, a home it owns or rents, and health:

- **Pension.** People stop working at 67. Death rates leave a bit under a quarter of adults retired. Default pension: 35% of the average wage.
- **Child benefit.** People aged 22 to 42 sometimes have children, who stay until 18. Families spend a little more of their income. Default: 5% of the average wage per child.
- **Housing benefit.** About 35% rent, more often those on low pay, at a quarter of the average wage plus 15% per child. Rent goes to the people who own the firms. The benefit covers half the rent up to half the average wage and tapers to nothing at the average wage, for people with less than six months' average pay saved.
- **Sickness benefit.** About 2% of workers are off sick at any time, for four months on average. Default: 50% of usual pay.

Poverty is the share of people in households with less than 60% of the median income, after tax and rent, counting each child as 0.3 of an adult. Unemployment counts only people below the pension age. Rent is a transfer and isn't part of GDP here. Income tax starts at 36%, which roughly pays for these benefits and makes up for undeclared work.

### Births and deaths

- **Births.** `childrenPerCouple` (2 by default) is spread over ages 22 to 42. A household is one adult, so each has half as many on average.
- **Growing up.** At 18 a child becomes a household of its own, with no savings or shares, and looks for a job or goes on studying (see Schools and skill).
- **Deaths.** The yearly chance of dying is about 1.5% at 67 and doubles every six years. Savings pay off debts, then savings and shares are split between grown-up children. Someone without any leaves them to a younger relative, picked at random. Children still at home move in with another family, which inherits if there are no grown-up children.
- **Size.** Firms, government spending, trade and union budgets all follow the number of people. The number of firms stays the same, so they get bigger or smaller. A country never falls below a fifth of its starting size: from there on, a young heir replaces anyone who dies.
- **Switched off**, a 20-year-old heir takes the place of anyone who dies and the number of households never changes.

### Public services

`services.ts` divides government spending into six budgets, each a share of potential output. A service's level is its budget compared with the usual one (between 0.1 and 2.5), reached gradually:

| Service | Usual budget | Time to adjust | Effect of the level |
| --- | --- | --- | --- |
| Healthcare | 7% | 12 months | chance of falling ill × level^-0.8 |
| Education | 5% | 60 months | how much people learn (see below); with schools and universities off, every firm's productivity × level^0.08 |
| Police and courts | 2% | 9 months | effective tax and customs checks × level^0.5 |
| Transport and roads | 2.5% | 30 months | every firm's productivity × level^0.05 |
| Social care | 3.5% | 6 months | pensioners and families pay for the care that is missing |
| Defence | 2% | 12 months | none, beyond the jobs its spending supports |

"Time to adjust" is how long a level takes to cover about two thirds of the way. At the usual budgets every level is 1 and the economy runs exactly as it would with one lump sum. The strengths are illustrative. Care costs a pensioner 10% of the average wage a month and a child 4%; whatever part the state doesn't cover comes out of what the household has to live on and counts in the poverty figures.

### Schools and skill

`schooling.ts` decides how people get their skill:

- **School.** Everyone goes. A school-leaver's skill is 0.905 × talent^0.7 × level^0.15, where talent varies from person to person and level is the quality of education under Public services.
- **College or university.** New adults with more talent are keener to go on, and so is everyone when unemployment is above 5%. A family has to cover fees and living costs (35% of the average wage) beyond the grant from its savings and a tenth of the parent's income; the further it falls short, the less likely they go. College takes two years and multiplies skill by 1.12, university three years and 1.3 (both × level^0.1).
- **Students** don't work or count as unemployed. By default they get a grant of 25% of the average wage and pay fees of 10%, with help from a parent. If nobody can pay, they leave early with part of the skill.
- At the default settings about 30% of working-age people have a degree, 22% a college qualification, and 2 to 3% of adults are studying. Average skill is the same as with the system off. Because only young people study, a change in the education budget takes decades to reach the whole workforce.

### The shadow economy

`shadow.ts` lets people dodge taxes and tariffs:

- **Undeclared work.** Each worker and firm now and then weigh the tax they would save against how cautious the worker is, how visible the firm is (big firms are easier to spot) and how strict checks are. Off the books, no income tax is paid, the firm keeps 40% of the saving and the worker the rest, and the matching share of profit escapes corporate tax. About 4% of workers are undeclared at the default settings.
- **Inspections.** Up to 2% of firms are inspected each month. One that is caught pays a year of the tax it dodged (at most 40% of its cash) and keeps everything on the books for two years.
- **Smuggling.** Some buyers of foreign goods pay a smuggler, a poorer household, half the tariff instead of the tariff itself. The share grows with the tariff. Up to half of smuggled deliveries are stopped: the buyer then pays the tariff and the smuggler a fine as big.
- **Tax and customs checks** (`enforcement`) sets how strict all this is. Inspectors cost up to 0.4% of potential output.

GDP here includes undeclared work, which real statistics can only estimate.

Money only moves through a single `pay` function, so the model is stock-flow consistent: the sum of every balance stays exactly constant, and government debt is the mirror image of private savings. The test suite checks this.

### Between countries

- **Trade.** Private buyers split their spending between home and abroad depending on last month's prices, exchange rates and tariffs, then buy from individual foreign firms, cheapest first. Shoppers from all countries take turns, so nobody gets first pick.
- **Money stays home.** Importers pay currency traders in their own money and exporters are paid by them in theirs (`Economy.external`), so each country's books balance on their own.
- **Currencies** follow differences in inflation, and gradually strengthen with higher real interest rates, a trade surplus and low foreign debt.
- With openness at 0, each country runs exactly as a single closed economy would. The tests check this.

Each run starts with a five-year burn-in so you begin from a settled economy rather than from the hand-made initial conditions.

## Develop

```bash
npm install
npm run dev        # dashboard at http://localhost:5173
npm test           # accounting, reproducibility, and "policy moves things the right way" tests
npm run sim -- 30  # 30 years headless, printed as a yearly table (optional: seed, dramatic|realistic, you|youElected|parties, cb-captured)
npm run build      # static site in dist/
```

Code layout:

- `src/sim/`: the model, no browser dependencies. `economy.ts` is the monthly step; `banking.ts` the competing banks, lending and defaults; `config.ts` holds every parameter with defaults; `agents.ts` the agent state; `finances.ts` the government's income, spending and balance; `stats.ts` Gini and Lorenz; `systems.ts` the parts of the model that can be switched off, and how to add one; `scenarios.ts` the ready-made scenarios; `story.ts` the rule-based plain-English narrator; `people.ts` age, births, deaths, children, renting and illness; `schooling.ts` schools, colleges, universities and skill; `shadow.ts` undeclared work, smuggling and inspections; `politics.ts` voters, elections and the two parties; `countries.ts` the countries a world starts with and what users can add; `world.ts` trade, currencies, tariffs and unions; `worldStory.ts` the world-level narrator.
- `src/ui/`: the dashboard. `chart.ts` is a small canvas chart library with hover tooltips; `main.ts` wires controls, charts and tables; `help.ts` holds every tooltip text; `tips.ts` the tooltip widget; `tour.ts` the guided tour; `inspector.ts` the zoom-in panel for one firm or household; `worldView.ts` the World page; `financesView.ts` the government's books. `phone.ts` the phone layout: put `data-tab="now|charts|budget|people|change"` on any new part of the page so it lands on a tab.
- `tests/`: Vitest suites.

## Deploy to Azure

The app is a static site, so **Azure Static Web Apps (Free plan)** is all you need.

`infra/main.bicep` describes the Azure side: a resource group called `Agora` with one Static Web App in it, reachable at `agora.sabutis.uk`. `infra/deploy.ps1` creates them, saves the site's deployment token as the GitHub secret `AZURE_STATIC_WEB_APPS_API_TOKEN`, and re-runs the latest workflow run on `main` to publish the app.

1. Install the [Azure CLI](https://aka.ms/installazurecli) and the [GitHub CLI](https://cli.github.com).
2. Sign in to both, then run the script from the repository folder:

   ```powershell
   az login
   gh auth login
   powershell -ExecutionPolicy Bypass -File infra/deploy.ps1
   ```

   On macOS or Linux, install PowerShell and use `pwsh infra/deploy.ps1`. The region defaults to West Europe; change it with `-Location`. Use `-Subscription` if you have several, and `-SkipGitHub` to create only the Azure resources. It is safe to run again.

   The domain is set up when its DNS zone (`sabutis.uk`) is in the same Azure subscription; otherwise the script says so and leaves it alone. Use `-Domain` for another address, or `-SkipDomain` for none.

From then on every push to `main` deploys: `.github/workflows/ci.yml` type-checks, tests, builds and uploads. Pull requests get their own preview URL, removed when the PR closes.

To remove the app from Azure, run `az group delete --name Agora`, then delete the `agora` CNAME record from the `sabutis.uk` DNS zone. A record left pointing at a deleted site can be hijacked.

Until the secret exists the deploy step is skipped and CI only runs the tests and build. `public/staticwebapp.config.json` sets SPA fallback, caching for hashed assets and a few security headers.

## Limitations and ideas

- Calibration is illustrative, not estimated. Expect visible business cycles, and some seeds run hotter than others.
- A credit crunch cuts investment and household borrowing clearly, but output only a little: the central bank cuts rates quickly, and no bank failure spreads to the others because banks don't lend to each other.
- What a household buys on credit isn't counted as wealth, so the wealth charts show savings only, before debts.
- Natural next steps: housing and mortgages, lending between banks, multiple sectors with an input–output table (all goods are alike today, so trade shows spillovers but not the gains from specialising), migration and investment between countries, voters who care about union membership, an adjustable pension age, saved scenarios and side-by-side comparisons, and moving the simulation into a Web Worker for much larger populations.
