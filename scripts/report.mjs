// End-to-end run on the cached data: prints the headline result for a preset city.
//
//   node scripts/report.mjs            # Kano, default inputs
//   node scripts/report.mjs lagos      # another preset
//
// Uses exactly the engine and default inputs the web page uses (docs/engine.js, docs/presets.js).

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { runSizer } from "../docs/engine.js";
import { DEFAULTS, CITIES } from "../docs/presets.js";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const key = (process.argv[2] || DEFAULTS.city).toLowerCase();
const preset = CITIES.find((c) => c.key === key);
if (!preset) {
  console.error(`unknown city "${key}"; choose one of ${CITIES.map((c) => c.key).join(", ")}`);
  process.exit(1);
}
const doc = JSON.parse(fs.readFileSync(path.join(root, "docs", preset.file), "utf8"));

const pct = (x, d = 2) => `${(x * 100).toFixed(d)}%`;
const usd = (x) => `$${Math.round(x).toLocaleString("en-US")}`;
const l1 = (x) => x.toFixed(1);

const t0 = Date.now();
const r = runSizer(doc, DEFAULTS);
const ms = Date.now() - t0;
const sq = r.statusQuo;
const c = r.chosen;
const f = r.financing;

console.log(`Gridless Clinic Sizer — ${doc.city} preset (${doc.lat}, ${doc.lon})`);
console.log(`PV data: ${doc.pvwatts.station_info.weather_data_source}, ${doc.pvwatts.ac_annual_kwh_per_kw} kWh per kW per year`);
console.log(`Weather pool: ${r.city.days.length} NASA POWER days (2001-2024)`);
console.log(`Ward load: ${l1(r.load.criticalKWhDay)} kWh/day critical + ${l1(r.load.nonCriticalKWhDay)} kWh/day non-critical, critical peak ${r.load.peakCriticalKW.toFixed(2)} kW`);
console.log(`Outages: ${DEFAULTS.outageMinH}-${DEFAULTS.outageMaxH} h/day, generator ${DEFAULTS.gensetKW} kW, fails to run on ${pct(DEFAULTS.gensetStartFail, 0)} of outages`);
console.log(`Target: 95% upper bound on P(day with critical shortfall) <= ${pct(DEFAULTS.reliabilityTarget, 1)}`);
console.log(`Search: ${r.search.results.length} designs x ${r.searchN} simulated days; confirmed on ${r.confirmN} fresh days (${ms} ms)`);
console.log("");
console.log("TODAY (diesel backup only)");
console.log(`  days with critical shortfall: ${pct(sq.pUnserved)} (95% CI ${pct(sq.ciLo)}-${pct(sq.ciHi)}) = ${(sq.pUnserved * 365).toFixed(1)} days/yr`);
console.log(`  diesel: ${l1(sq.dieselLDay)} L/day, generator ${l1(sq.gensetHoursDay)} h/day`);
console.log(`  running cost: ${usd(f ? f.todayMonthly : sq.runCostDay * 365 / 12)}/month`);
console.log("");
if (!c) {
  console.log("No design in the search grid met the target on fresh days. Widen the grid or relax the target.");
  process.exit(0);
}
console.log(`RECOMMENDED: ${c.pvKW} kW PV + ${c.battKWh} kWh battery (keeps the ${DEFAULTS.gensetKW} kW generator as backup)`);
console.log(`  days with critical shortfall: ${pct(c.pUnserved)} (95% CI ${pct(c.ciLo)}-${pct(c.ciHi)}), ${c.failDays} of ${c.n} days`);
console.log(`  diesel: ${c.dieselLDay.toFixed(2)} L/day (${pct(1 - c.dieselLDay / sq.dieselLDay, 1)} less)`);
console.log(`  non-critical load served during outages: ${pct(c.nonCriticalServedInOutage, 1)}`);
console.log(`  capital cost: ${usd(c.capex)}`);
if (r.rejected.length) {
  for (const x of r.rejected) {
    console.log(`  (cheaper ${x.search.pvKW} kW + ${x.search.battKWh} kWh passed the search, ${x.search.failDays}/${x.search.n}, but failed the fresh check: ${x.confirm.failDays}/${x.confirm.n}, upper ${pct(x.confirm.ciHi)})`);
  }
}
console.log("");
console.log(`FINANCING (lease-to-own, ${pct(DEFAULTS.downPaymentFrac, 0)} down, ${pct(DEFAULTS.loanRate, 0)} APR, ${DEFAULTS.loanTermMonths} months)`);
console.log(`  today's bill:        ${usd(f.todayMonthly)}/month`);
console.log(`  lease + running:     ${usd(f.leaseMonthly)}/month (payment ${usd(f.payment)} + running ${usd(f.newRunningMonthly)})`);
console.log(`  saving during lease: ${usd(f.savingsDuringLease)}/month; after month ${DEFAULTS.loanTermMonths}: ${usd(f.monthlySavingsAfterLease)}/month`);
console.log(`  down payment ${usd(f.down)} recovered by month ${f.breakEvenMonth}; simple payback on the full capital cost: ${l1(f.simplePaybackMonths)} months`);
console.log("");

// Outage sweep (fixed lengths) and a grid-charging sensitivity, smaller samples for speed
console.log("OUTAGE SWEEP (fixed outage length each day)");
for (const h of [8, 12, 16, 20]) {
  const s = runSizer(doc, { ...DEFAULTS, outageMinH: h, outageMaxH: h });
  const b = s.chosen;
  const line = b
    ? `${b.pvKW} kW + ${b.battKWh} kWh, ${pct(b.pUnserved)} (upper ${pct(b.ciHi)}), diesel ${b.dieselLDay.toFixed(2)} vs ${l1(s.statusQuo.dieselLDay)} L/day today, ${usd(s.financing.leaseMonthly)} vs ${usd(s.financing.todayMonthly)}/month`
    : "no design met the target";
  console.log(`  ${String(h).padStart(2)} h: ${line}`);
}
const g = runSizer(doc, { ...DEFAULTS, gridCharge: true });
console.log("");
console.log(`WITH GRID CHARGING ON: ${g.chosen.pvKW} kW + ${g.chosen.battKWh} kWh, ${pct(g.chosen.pUnserved)} (upper ${pct(g.chosen.ciHi)}), ${usd(g.financing.leaseMonthly)}/month`);
console.log("");
console.log(
  `HEADLINE: ${doc.city} ward — ${c.pvKW} kW solar + ${c.battKWh} kWh battery cuts days with a critical power gap from ` +
    `${pct(sq.pUnserved, 1)} to ${pct(c.pUnserved)} (95% CI ${pct(c.ciLo)}-${pct(c.ciHi)}) and diesel from ${l1(sq.dieselLDay)} to ` +
    `${c.dieselLDay.toFixed(2)} L/day; lease-to-own costs ${usd(f.leaseMonthly)}/month vs ${usd(f.todayMonthly)}/month today.`,
);
