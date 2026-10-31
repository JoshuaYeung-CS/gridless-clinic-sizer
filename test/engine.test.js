import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as E from "../docs/engine.js";
import { DEFAULTS } from "../docs/presets.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const readCity = (k) => JSON.parse(fs.readFileSync(path.join(here, "..", "docs", "data", `${k}.json`), "utf8"));
const close = (a, b, tol = 1e-9, msg) => assert.ok(Math.abs(a - b) <= tol, msg ?? `${a} != ${b}`);

// A flat, hand-checkable load: 1 kW critical all day, 0.5 kW non-critical all day.
const flatLoad = () => ({ critical: new Float64Array(24).fill(1), nonCritical: new Float64Array(24).fill(0.5) });
const params = (over = {}) => ({
  usableKWh: 0,
  etaCharge: 1,
  etaDischarge: 1,
  reserveFrac: 0.3,
  gridCharge: false,
  gridChargeRate: 0.2,
  gensetKW: 10,
  fuelIntercept: 0.08,
  fuelSlope: 0.25,
  dieselCarriesNonCritical: false,
  ...over,
});

// ---------- hand-checkable days ----------

test("sunny day with no outage burns zero diesel", () => {
  const pv = Array.from({ length: 24 }, (_, h) => (h >= 7 && h < 18 ? 3 : 0));
  const day = E.simulateDay({ pv, outage: new Uint8Array(24), load: flatLoad(), params: params({ usableKWh: 20 }) });
  assert.equal(day.totals.fuel, 0);
  assert.equal(day.totals.genKWh, 0);
  assert.equal(day.totals.unservedCrit, 0);
  assert.equal(day.totals.shedNc, 0);
});

test("20 h outage, empty battery, zero PV: diesel covers exactly the critical load", () => {
  const outage = E.outageMask(4, 20); // 04:00 to 23:59 out, grid only 00:00-03:59
  const load = flatLoad();
  const day = E.simulateDay({ pv: new Array(24).fill(0), outage, load, params: params(), socStart: 0 });
  close(day.totals.genKWh, 20 * 1); // 20 outage hours x 1 kW critical
  close(day.totals.unservedCrit, 0);
  close(day.totals.shedNc, 20 * 0.5); // non-critical shed in every outage hour
  close(day.totals.grid, 4 * 1.5); // grid carries the whole load for the 4 supply hours
  close(day.totals.fuel, 20 * (0.08 * 10 + 0.25 * 1)); // straight-line fuel curve
  assert.equal(day.totals.genHours, 20);
});

test("same day with diesel allowed to carry non-critical load covers the whole ward", () => {
  const day = E.simulateDay({
    pv: new Array(24).fill(0),
    outage: E.outageMask(4, 20),
    load: flatLoad(),
    params: params({ dieselCarriesNonCritical: true }),
  });
  close(day.totals.genKWh, 20 * 1.5);
  close(day.totals.shedNc, 0);
});

test("generator smaller than critical load leaves the gap unserved", () => {
  const day = E.simulateDay({
    pv: new Array(24).fill(0),
    outage: E.outageMask(0, 24),
    load: flatLoad(),
    params: params({ gensetKW: 0.6 }),
  });
  close(day.totals.unservedCrit, 24 * 0.4, 1e-9);
});

test("generator that fails to start: a full battery carries critical load first", () => {
  // 10 kWh usable, 4 h outage at 1 kW critical: battery delivers 4 kWh, no shortfall, no fuel.
  const day = E.simulateDay({
    pv: new Array(24).fill(0),
    outage: E.outageMask(20, 4),
    load: { critical: new Float64Array(24).fill(1), nonCritical: new Float64Array(24) },
    params: params({ usableKWh: 10 }),
    genAvail: false,
    socStart: 10,
  });
  close(day.totals.unservedCrit, 0);
  close(day.totals.fuel, 0);
  close(day.socEnd, 6);
});

test("battery reserve is kept for critical load", () => {
  // reserve 30% of 10 kWh = 3 kWh. One outage hour with 5 kWh non-critical demand, battery at 5.
  const st = { soc: 5 };
  E.dispatchHour(st, params({ usableKWh: 10, gensetKW: 0 }), 0, 0, 5, false, false);
  close(st.hour.battNc, 2);
  close(st.hour.shedNc, 3);
  close(st.soc, 3);
});

test("round-trip losses: charge and discharge efficiencies are applied", () => {
  const p = params({ usableKWh: 100, etaCharge: 0.9, etaDischarge: 0.9 });
  const st = { soc: 0 };
  E.dispatchHour(st, p, 10, 0, 0, true, true); // 10 kWh surplus
  close(st.soc, 9);
  E.dispatchHour(st, p, 0, 4.05, 0, false, false); // draw 4.05 kWh delivered
  close(st.soc, 9 - 4.05 / 0.9);
});

test("fuel curve: intercept x rated kW + slope x output", () => {
  const st = { soc: 0 };
  E.dispatchHour(st, params({ gensetKW: 10 }), 0, 2, 0, false, true);
  close(st.hour.fuel, 0.08 * 10 + 0.25 * 2);
});

// ---------- building blocks ----------

test("outage mask covers exactly `len` hours for every start, wrapping midnight", () => {
  for (let len = 8; len <= 20; len++) {
    for (let s = 0; s < 24; s++) {
      const m = E.outageMask(s, len);
      assert.equal(m.reduce((a, b) => a + b, 0), len);
      assert.equal(m[s], 1);
      assert.equal(m[(s + len - 1) % 24], 1);
      if (len < 24) assert.equal(m[(s + len) % 24], 0);
    }
  }
  const wrap = E.outageMask(10, 20);
  assert.equal(wrap[23], 1);
  assert.equal(wrap[5], 1);
  assert.equal(wrap[6], 0);
});

test("load windows, including ones that wrap midnight", () => {
  const load = E.buildLoad([
    { name: "a", watts: 1000, qty: 1, duty: 1, start: 0, end: 0, critical: true },
    { name: "b", watts: 500, qty: 2, duty: 0.5, start: 22, end: 2, critical: false },
  ]);
  close(load.criticalKWhDay, 24);
  close(load.nonCriticalKWhDay, 4 * 0.5);
  assert.equal(load.nonCritical[23], 0.5);
  assert.equal(load.nonCritical[1], 0.5);
  assert.equal(load.nonCritical[2], 0);
});

test("day of year folds Feb 29 and keeps 365 days", () => {
  assert.deepEqual(E.dayOfYear(20240101), { month: 0, doy: 0 });
  assert.deepEqual(E.dayOfYear(20240229), { month: 1, doy: 58 });
  assert.deepEqual(E.dayOfYear(20240301), { month: 2, doy: 59 });
  assert.deepEqual(E.dayOfYear(20231231), { month: 11, doy: 364 });
});

// ---------- statistics and finance ----------

test("Wilson interval matches hand-computed values", () => {
  const a = E.wilson(0, 100);
  assert.equal(a.lo, 0);
  close(a.hi, 0.037, 2e-4);
  const b = E.wilson(5, 100);
  close(b.lo, 0.0215, 2e-4);
  close(b.hi, 0.1118, 2e-4);
  const c = E.wilson(1, 5000);
  close(c.hi, 0.00113, 2e-5);
  assert.equal(E.wilson(50, 50).hi, 1);
  // symmetry: lo(k) = 1 - hi(n - k)
  for (const k of [0, 3, 17, 40]) close(E.wilson(k, 40).lo, 1 - E.wilson(40 - k, 40).hi, 1e-12);
});

test("minimum days needed for a zero-failure result to meet a target", () => {
  for (const t of [0.01, 0.005, 0.001]) {
    const n = E.minTrialsForTarget(t);
    assert.ok(E.wilson(0, n).hi <= t);
    assert.ok(E.wilson(0, n - 1).hi > t);
  }
});

test("Wilson interval narrows as n grows at a fixed rate", () => {
  const w1 = E.wilson(10, 1000), w2 = E.wilson(100, 10000);
  assert.ok(w2.hi - w2.lo < w1.hi - w1.lo);
  assert.ok(w1.lo < 0.01 && 0.01 < w1.hi);
});

test("loan payment and capital recovery factor", () => {
  close(E.loanPayment(10000, 0.12, 12), 888.4879, 1e-3);
  close(E.loanPayment(1200, 0, 12), 100);
  close(E.crf(0.1, 10), 0.162745, 1e-6);
  close(E.crf(0, 20), 0.05);
});

test("financing: break-even month is the first month lease cash-out <= today's", () => {
  const inputs = { downPaymentFrac: 0.1, loanRate: 0.18, loanTermMonths: 48 };
  const sq = { runCostDay: 40 };
  const d = { runCostDay: 2, capex: 25000 };
  const f = E.financing(sq, d, inputs);
  const m = f.breakEvenMonth;
  assert.ok(m > 0);
  assert.ok(f.cumLease[m] <= f.cumToday[m]);
  assert.ok(f.cumLease[m - 1] > f.cumToday[m - 1]);
  close(f.leaseMonthly, f.payment + f.newRunningMonthly);
  close(f.simplePaybackMonths, 25000 / (f.todayMonthly - f.newRunningMonthly));
});

// ---------- Monte Carlo ----------

const kano = E.prepareCity(readCity("kano"));
const draw = { outageMinH: 8, outageMaxH: 20, gensetStartFail: 0.05 };

test("scenarios are deterministic for a seed and differ across seeds", () => {
  const a = E.drawScenarios(kano, { n: 300, seed: 42, ...draw });
  const b = E.drawScenarios(kano, { n: 300, seed: 42, ...draw });
  const c = E.drawScenarios(kano, { n: 300, seed: 43, ...draw });
  assert.deepEqual(a.pv, b.pv);
  assert.deepEqual(a.outage, b.outage);
  assert.deepEqual(a.genOk, b.genOk);
  assert.notDeepEqual(a.pv, c.pv);
});

test("drawn outage blocks stay inside the user's range", () => {
  const s = E.drawScenarios(kano, { n: 500, seed: 7, outageMinH: 12, outageMaxH: 16, gensetStartFail: 0 });
  for (let k = 0; k < s.n; k++) {
    for (const off of [0, 24]) {
      let sum = 0;
      for (let h = 0; h < 24; h++) sum += s.outage[k * 48 + off + h];
      assert.ok(sum >= 12 && sum <= 16, `outage ${sum} h`);
    }
  }
  assert.ok(s.genOk.every((g) => g === 1));
});

test("generator start failures appear at roughly the configured rate", () => {
  const s = E.drawScenarios(kano, { n: 4000, seed: 11, ...draw });
  const fails = s.genOk.reduce((a, g) => a + (g ? 0 : 1), 0) / s.genOk.length;
  assert.ok(Math.abs(fails - 0.05) < 0.01, `fail rate ${fails}`);
});

test("weather pool reproduces the PVWatts annual yield on average", () => {
  let tot = 0;
  for (let i = 0; i < kano.days.length; i++) tot += E.pvDay(kano, i, new Float64Array(24));
  const meanAnnual = (tot / kano.days.length) * 365;
  const rel = Math.abs(meanAnnual - kano.annualKWhPerKW) / kano.annualKWhPerKW;
  assert.ok(rel < 0.03, `pool ${meanAnnual.toFixed(0)} vs PVWatts ${kano.annualKWhPerKW}`);
});

test("reliability never gets worse with more PV or more battery (same simulated days)", () => {
  const load = E.buildLoad(DEFAULTS.equipment);
  const scen = E.drawScenarios(kano, { n: 400, seed: 99, ...draw });
  const pvs = [0, 4, 8, 12, 16, 24];
  const bats = [0, 10, 20, 30, 40, 60];
  const grid = bats.map((b) => pvs.map((p) => E.evaluate(scen, load, DEFAULTS, { pvKW: p, battKWh: b })));
  for (let i = 0; i < bats.length; i++) {
    for (let j = 0; j < pvs.length; j++) {
      const r = grid[i][j];
      if (j > 0) {
        assert.ok(r.failDays <= grid[i][j - 1].failDays, `PV ${pvs[j]} batt ${bats[i]}`);
        assert.ok(r.unservedKWhDay <= grid[i][j - 1].unservedKWhDay + 1e-9);
      }
      if (i > 0) {
        assert.ok(r.failDays <= grid[i - 1][j].failDays, `batt ${bats[i]} PV ${pvs[j]}`);
        assert.ok(r.unservedKWhDay <= grid[i - 1][j].unservedKWhDay + 1e-9);
      }
    }
  }
  assert.ok(grid[0][0].failDays > grid[bats.length - 1][pvs.length - 1].failDays);
});

test("design search returns the cheapest design that meets the target", () => {
  const load = E.buildLoad(DEFAULTS.equipment);
  const scen = E.drawScenarios(kano, { n: 600, seed: 5, ...draw });
  const s = E.searchDesigns(scen, load, DEFAULTS, [0, 8, 16, 24], [0, 20, 40, 60], 0.01);
  assert.ok(s.best);
  assert.ok(s.best.ciHi <= 0.01);
  for (const r of s.results) if (r.ciHi <= 0.01) assert.ok(r.costDay >= s.best.costDay - 1e-9);
  // a stricter target can never pick a cheaper design
  let last = -Infinity;
  for (const t of [0.05, 0.02, 0.01, 0.007]) {
    const b = E.pickBest(s.results, t);
    if (!b) break;
    assert.ok(b.costDay >= last - 1e-9);
    last = b.costDay;
  }
  assert.equal(E.pickBest(s.results, 0), null); // nothing has an upper bound of exactly 0
});

test("runSizer is deterministic and its confirmed design meets the target on fresh days", () => {
  const doc = readCity("kano");
  const opts = { searchN: 600, confirmN: 1500 };
  const inputs = { ...DEFAULTS, reliabilityTarget: 0.01 };
  const a = E.runSizer(doc, inputs, opts);
  const b = E.runSizer(doc, inputs, opts);
  assert.deepEqual([a.chosen.pvKW, a.chosen.battKWh, a.chosen.failDays], [b.chosen.pvKW, b.chosen.battKWh, b.chosen.failDays]);
  assert.ok(a.chosen.ciHi <= inputs.reliabilityTarget);
  assert.equal(a.chosen.n, 1500);
  assert.ok(a.statusQuo.pUnserved > a.chosen.pUnserved);
  assert.ok(a.financing.todayMonthly > a.financing.newRunningMonthly);
});
