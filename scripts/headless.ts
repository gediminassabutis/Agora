// Run the model without a browser and print yearly macro indicators.
// Usage: npm run sim -- [years] [seed]
import { defaultConfig } from "../src/sim/config.ts";
import { Economy } from "../src/sim/economy.ts";

const years = Number(process.argv[2] ?? 20);
const seed = Number(process.argv[3] ?? 42);
const eco = new Economy(defaultConfig({ structural: { seed } }));
const pct = (x: number) => (x * 100).toFixed(1).padStart(6) + "%";
console.log("year   realGDP    infl   unemp    rate  realWage  debt/GDP  gini  bankr  loans");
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
  );
}
console.log("cash drift:", eco.cashDrift().toExponential(2));
