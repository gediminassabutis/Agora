// Run the model without a browser and print yearly macro indicators.
// Usage: npm run sim -- [years] [seed] [dramatic|realistic] [you|youElected|parties] [cb-captured]
import { defaultConfig, type GovernmentMode, type ModelMode, modelModes } from "../src/sim/config.ts";
import { Economy } from "../src/sim/economy.ts";

const years = Number(process.argv[2] ?? 20);
const seed = Number(process.argv[3] ?? 42);
const mode = (process.argv[4] ?? "dramatic") as ModelMode;
if (!(mode in modelModes)) throw new Error(`Unknown model "${mode}": use dramatic or realistic.`);
const government = (process.argv[5] ?? "you") as GovernmentMode;
const independentCentralBank = process.argv[6] !== "cb-captured";
const eco = new Economy(defaultConfig({ structural: { ...modelModes[mode], seed }, policy: { independentCentralBank } }));
if (government !== "you") eco.setGovernment(government);
const pct = (x: number) => (x * 100).toFixed(1).padStart(6) + "%";
console.log("year   realGDP    infl   unemp    rate  realWage  debt/GDP  gini  bankr  loans  approval  gov         tax  spend");
for (let y = 1; y <= years; y++) {
  let bankr = 0;
  for (let m = 0; m < 12; m++) bankr += eco.step().bankruptcies;
  const s = eco.history[eco.history.length - 1];
  console.log(
    String(y).padStart(4),
    s.realGdp.toFixed(0).padStart(9),
    pct(s.inflation),
    pct(s.unemployment),
    pct(s.policyRate),
    s.realWage.toFixed(1).padStart(9),
    pct(s.debtToGdp).padStart(9),
    s.wealthGini.toFixed(2).padStart(5),
    String(bankr).padStart(6),
    s.firmLoans.toFixed(0).padStart(9),
    pct(s.approval).padStart(9),
    " " + eco.politics.incumbent.padEnd(10),
    pct(eco.policy.incomeTax),
    pct(eco.policy.govSpendingShare),
  );
}
for (const ev of eco.events.filter((x) => /^(Election|Government)/.test(x.text))) console.log(`  m${ev.month}: ${ev.text}`);
console.log("cash drift:", eco.cashDrift().toExponential(2));
