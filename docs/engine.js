// Gridless Clinic Sizer: simulation engine.
// Plain ES module with no dependencies. Runs in the browser and under Node 22.
//
// Pipeline: city data -> weather-day pool -> pre-drawn Monte Carlo scenarios (common random
// numbers, so every candidate design is scored on the same simulated days) -> hourly dispatch
// -> reliability and cost metrics -> design search -> financing.

// ---------- random numbers ----------

/** Small seeded PRNG (mulberry32). Returns floats in [0, 1). */
export function rng(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Integer uniform on [lo, hi] inclusive. */
export function randInt(next, lo, hi) {
  return lo + Math.floor(next() * (hi - lo + 1));
}

// ---------- statistics ----------

/** Wilson score interval for k successes in n trials (default 95%). */
export function wilson(k, n, z = 1.959963984540054) {
  if (n <= 0) return { p: NaN, lo: 0, hi: 1 };
  const p = k / n;
  const z2 = z * z;
  const denom = 1 + z2 / n;
  const centre = (p + z2 / (2 * n)) / denom;
  const half = (z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / denom;
  return { p, lo: k === 0 ? 0 : Math.max(0, centre - half), hi: k === n ? 1 : Math.min(1, centre + half) };
}

/** Smallest n for which zero failures gives a Wilson upper bound at or below `target`. */
export function minTrialsForTarget(target, z = 1.959963984540054) {
  if (!(target > 0)) return Infinity;
  return Math.ceil((z * z * (1 - target)) / target);
}

/** Capital recovery factor: turns an upfront cost into an equal annual payment. */
export function crf(rate, years) {
  if (years <= 0) return 0;
  if (rate === 0) return 1 / years;
  const g = Math.pow(1 + rate, years);
  return (rate * g) / (g - 1);
}

// ---------- load profile ----------

/** True if hour h (0-23) falls in the window [start, end). Windows may wrap midnight. */
export function inWindow(h, start, end) {
  if (start === end) return true; // all day
  if (start < end) return h >= start && h < end;
  return h >= start || h < end;
}

/**
 * Build the 24-hour load profile (kWh per hour) from an equipment list.
 * Each item: { name, watts, qty, duty (0-1), start, end, critical }.
 */
export function buildLoad(equipment) {
  const critical = new Float64Array(24);
  const nonCritical = new Float64Array(24);
  for (const e of equipment) {
    const kw = (Number(e.watts) * Number(e.qty) * Number(e.duty)) / 1000;
    if (!(kw > 0)) continue;
    for (let h = 0; h < 24; h++) {
      if (!inWindow(h, Number(e.start), Number(e.end))) continue;
      if (e.critical) critical[h] += kw;
      else nonCritical[h] += kw;
    }
  }
  const sum = (a) => a.reduce((s, x) => s + x, 0);
  return {
    critical,
    nonCritical,
    criticalKWhDay: sum(critical),
    nonCriticalKWhDay: sum(nonCritical),
    peakCriticalKW: Math.max(...critical),
    peakTotalKW: Math.max(...critical.map((c, h) => c + nonCritical[h])),
  };
}

// ---------- weather-day pool ----------

const MONTH_DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const MONTH_START = MONTH_DAYS.reduce((acc, d, i) => (acc.push(i ? acc[i - 1] + MONTH_DAYS[i - 1] : 0), acc), []);

/** Map yyyymmdd to { month (0-11), doy (0-364) }. Feb 29 folds onto Feb 28. */
export function dayOfYear(yyyymmdd) {
  const m = Math.floor(yyyymmdd / 100) % 100;
  let d = yyyymmdd % 100;
  if (m === 2 && d === 29) d = 28;
  return { month: m - 1, doy: MONTH_START[m - 1] + d - 1 };
}

/**
 * Prepare a cached city document (docs/data/<city>.json) for simulation.
 * Daily PV energy comes from NASA POWER history (all-sky irradiance x a monthly yield factor
 * calibrated so the long-run average matches PVWatts); the hourly shape comes from the PVWatts
 * typical-year day with the same day of year.
 */
export function prepareCity(doc) {
  const tmy = Float64Array.from(doc.pvwatts.hourly_kwh_per_kw);
  if (tmy.length !== 8760) throw new Error("PVWatts series must have 8760 hours");
  const raw = doc.nasa_power.days;
  const days = raw.map(([date, irr]) => ({ date, irr, ...dayOfYear(date) }));

  // Monthly yield factor: kWh per kW of PV per kWh/m2 of horizontal irradiance.
  const pvMonth = new Float64Array(12);
  for (let d = 0; d < 365; d++) {
    let s = 0;
    for (let h = 0; h < 24; h++) s += tmy[d * 24 + h];
    pvMonth[monthOfDoy(d)] += s;
  }
  const irrSum = new Float64Array(12);
  const irrN = new Float64Array(12);
  for (const d of days) {
    irrSum[d.month] += d.irr;
    irrN[d.month] += 1;
  }
  const yieldFactor = new Float64Array(12);
  for (let m = 0; m < 12; m++) {
    const pvPerDay = pvMonth[m] / MONTH_DAYS[m];
    const irrPerDay = irrN[m] ? irrSum[m] / irrN[m] : 0;
    yieldFactor[m] = irrPerDay > 0 ? pvPerDay / irrPerDay : 0;
  }

  // Normalised hourly shapes per typical-year day, with a monthly-mean fallback.
  const shapes = new Float64Array(365 * 24);
  const monthShape = Array.from({ length: 12 }, () => new Float64Array(24));
  for (let d = 0; d < 365; d++) {
    for (let h = 0; h < 24; h++) monthShape[monthOfDoy(d)][h] += tmy[d * 24 + h];
  }
  for (const s of monthShape) normalise(s);
  for (let d = 0; d < 365; d++) {
    let tot = 0;
    for (let h = 0; h < 24; h++) tot += tmy[d * 24 + h];
    const src = tot > 0.05 ? tmy.subarray(d * 24, d * 24 + 24) : monthShape[monthOfDoy(d)];
    const t = tot > 0.05 ? tot : 1;
    for (let h = 0; h < 24; h++) shapes[d * 24 + h] = src[h] / t;
  }

  return {
    city: doc.city,
    lat: doc.lat,
    lon: doc.lon,
    annualKWhPerKW: doc.pvwatts.ac_annual_kwh_per_kw,
    station: doc.pvwatts.station_info,
    tmy,
    days,
    yieldFactor,
    shapes,
  };
}

function monthOfDoy(d) {
  let m = 11;
  while (MONTH_START[m] > d) m--;
  return m;
}

function normalise(a) {
  let s = 0;
  for (const x of a) s += x;
  if (s > 0) for (let i = 0; i < a.length; i++) a[i] /= s;
}

/** Hourly PV output (kWh per kW of PV) for pool day i, written into out[offset..offset+23]. */
export function pvDay(city, i, out, offset = 0) {
  const d = city.days[i];
  const energy = d.irr * city.yieldFactor[d.month];
  for (let h = 0; h < 24; h++) out[offset + h] = energy * city.shapes[d.doy * 24 + h];
  return energy;
}

// ---------- Monte Carlo scenarios ----------

/** Outage mask for one day: a block of `len` hours starting at `start`, wrapping midnight. */
export function outageMask(start, len, out = new Uint8Array(24), offset = 0) {
  for (let h = 0; h < 24; h++) out[offset + h] = 0;
  for (let i = 0; i < Math.min(len, 24); i++) out[offset + ((start + i) % 24)] = 1;
  return out;
}

/**
 * Pre-draw N scenarios. Each is 48 hours: a warm-up day (pool day i-1, its own outage draw,
 * battery starting half full) followed by the scored day (pool day i). Every design is
 * evaluated on the same arrays, so differences between designs are not sampling noise.
 */
export function drawScenarios(city, { n, seed, outageMinH, outageMaxH, gensetStartFail }) {
  const next = rng(seed);
  const pv = new Float64Array(n * 48);
  const outage = new Uint8Array(n * 48);
  const genOk = new Uint8Array(n * 2);
  const meta = new Array(n);
  const lo = Math.max(0, Math.min(outageMinH, outageMaxH));
  const hi = Math.min(24, Math.max(outageMinH, outageMaxH));
  for (let k = 0; k < n; k++) {
    const i = randInt(next, 1, city.days.length - 1);
    pvDay(city, i - 1, pv, k * 48);
    pvDay(city, i, pv, k * 48 + 24);
    const len0 = randInt(next, lo, hi);
    const s0 = randInt(next, 0, 23);
    const len1 = randInt(next, lo, hi);
    const s1 = randInt(next, 0, 23);
    outageMask(s0, len0, outage, k * 48);
    outageMask(s1, len1, outage, k * 48 + 24);
    genOk[k * 2] = next() >= gensetStartFail ? 1 : 0;
    genOk[k * 2 + 1] = next() >= gensetStartFail ? 1 : 0;
    meta[k] = { date: city.days[i].date, outageStart: s1, outageHours: len1 };
  }
  return { n, pv, outage, genOk, meta };
}

// ---------- hourly dispatch ----------

/**
 * Dispatch one hour. Mutates and returns `st` (state + running totals).
 *
 * Grid on:  PV -> load, grid covers the rest, PV surplus -> battery, optional grid charging.
 * Outage:   PV -> critical -> non-critical; surplus -> battery.
 *           Critical deficit: battery -> diesel. Anything left is unserved critical load.
 *           Non-critical deficit: battery above the reserve -> diesel (if allowed) -> shed.
 */
export function dispatchHour(st, p, pvKWh, crit, nc, gridOn, genAvail) {
  const cap = p.usableKWh;
  const etaC = p.etaCharge;
  const etaD = p.etaDischarge;
  const out = st.hour || (st.hour = {});

  const pvCrit = Math.min(pvKWh, crit);
  const pvNc = Math.min(pvKWh - pvCrit, nc);
  let surplus = pvKWh - pvCrit - pvNc;
  let dc = crit - pvCrit;
  let dn = nc - pvNc;

  // PV surplus into the battery
  let pvCharge = 0;
  if (surplus > 0 && cap > 0) {
    const stored = Math.min(surplus * etaC, cap - st.soc);
    st.soc += stored;
    pvCharge = stored / etaC;
  }
  const curtailed = surplus - pvCharge;

  let grid = 0, battCrit = 0, battNc = 0, genCrit = 0, genNc = 0, gridCharge = 0;
  if (gridOn) {
    grid = dc + dn;
    dc = 0;
    dn = 0;
    if (p.gridCharge && cap > 0) {
      const add = Math.min(p.gridChargeRate * cap, cap - st.soc);
      if (add > 0) {
        st.soc += add;
        gridCharge = add / etaC;
        grid += gridCharge;
      }
    }
  } else {
    // critical first: battery, then diesel
    if (dc > 0 && st.soc > 0) {
      battCrit = Math.min(dc, st.soc * etaD);
      st.soc -= battCrit / etaD;
      dc -= battCrit;
    }
    let genRoom = genAvail ? p.gensetKW : 0;
    if (dc > 0 && genRoom > 0) {
      genCrit = Math.min(dc, genRoom);
      genRoom -= genCrit;
      dc -= genCrit;
    }
    // non-critical: battery above reserve, then diesel if allowed
    const reserve = p.reserveFrac * cap;
    if (dn > 0 && st.soc > reserve) {
      battNc = Math.min(dn, (st.soc - reserve) * etaD);
      st.soc -= battNc / etaD;
      dn -= battNc;
    }
    if (dn > 0 && genRoom > 0 && p.dieselCarriesNonCritical) {
      genNc = Math.min(dn, genRoom);
      dn -= genNc;
    }
  }
  if (st.soc < 1e-12) st.soc = 0;

  const genOut = genCrit + genNc;
  const fuel = genOut > 0 ? p.fuelIntercept * p.gensetKW + p.fuelSlope * genOut : 0;

  out.pv = pvKWh - curtailed;
  out.pvCharge = pvCharge;
  out.curtailed = curtailed;
  out.grid = grid;
  out.gridCharge = gridCharge;
  out.battCrit = battCrit;
  out.battNc = battNc;
  out.genCrit = genCrit;
  out.genNc = genNc;
  out.fuel = fuel;
  out.unservedCrit = dc;
  out.shedNc = dn;
  out.soc = st.soc;
  return st;
}

/** Derive dispatch parameters from user inputs and a design { pvKW, battKWh }. */
export function dispatchParams(inputs, design) {
  const rte = inputs.batteryRoundTrip;
  return {
    pvKW: design.pvKW,
    battKWh: design.battKWh,
    usableKWh: design.battKWh * inputs.batteryUsableFrac,
    etaCharge: Math.sqrt(rte),
    etaDischarge: Math.sqrt(rte),
    reserveFrac: inputs.batteryReserveFrac,
    gridCharge: inputs.gridCharge,
    gridChargeRate: inputs.gridChargeRate,
    gensetKW: inputs.gensetKW,
    fuelIntercept: inputs.fuelInterceptLPerHrPerKW,
    fuelSlope: inputs.fuelSlopeLPerKWh,
    dieselCarriesNonCritical: design.dieselCarriesNonCritical ?? inputs.dieselCarriesNonCritical,
  };
}

/**
 * Simulate one day of hours directly (used by tests and the "typical day" chart).
 * pv: 24 values in kWh (already scaled to the array size), outage: 24 flags.
 */
export function simulateDay({ pv, outage, load, params, genAvail = true, socStart = 0 }) {
  const st = { soc: socStart };
  const hours = [];
  const tot = { fuel: 0, grid: 0, unservedCrit: 0, shedNc: 0, genKWh: 0, genHours: 0, pvUsed: 0 };
  for (let h = 0; h < 24; h++) {
    dispatchHour(st, params, pv[h], load.critical[h], load.nonCritical[h], !outage[h], genAvail);
    const o = { ...st.hour, h, outage: !!outage[h] };
    hours.push(o);
    tot.fuel += o.fuel;
    tot.grid += o.grid;
    tot.unservedCrit += o.unservedCrit;
    tot.shedNc += o.shedNc;
    tot.genKWh += o.genCrit + o.genNc;
    tot.genHours += o.genCrit + o.genNc > 0 ? 1 : 0;
    tot.pvUsed += o.pv;
  }
  return { hours, totals: tot, socEnd: st.soc };
}

// ---------- evaluation of one design over all scenarios ----------

const EPS = 1e-9;

/**
 * Score a design on pre-drawn scenarios. Only the second day of each 48-hour scenario counts.
 * Returns reliability (with Wilson 95% CI), energy and cost metrics per scored day.
 */
export function evaluate(scen, load, inputs, design) {
  const p = dispatchParams(inputs, design);
  const st = { soc: 0 };
  let failDays = 0, fuel = 0, grid = 0, genHours = 0, unserved = 0, shed = 0, ncDemandOutage = 0;
  for (let k = 0; k < scen.n; k++) {
    st.soc = 0.5 * p.usableKWh;
    let failed = false;
    for (let t = 0; t < 48; t++) {
      const h = t % 24;
      const idx = k * 48 + t;
      const gridOn = scen.outage[idx] === 0;
      const genAvail = scen.genOk[k * 2 + (t < 24 ? 0 : 1)] === 1;
      dispatchHour(st, p, scen.pv[idx] * p.pvKW, load.critical[h], load.nonCritical[h], gridOn, genAvail);
      if (t < 24) continue;
      const o = st.hour;
      if (o.unservedCrit > EPS) failed = true;
      fuel += o.fuel;
      grid += o.grid;
      genHours += o.genCrit + o.genNc > 0 ? 1 : 0;
      unserved += o.unservedCrit;
      shed += o.shedNc;
      if (!gridOn) ncDemandOutage += load.nonCritical[h];
    }
    if (failed) failDays++;
  }
  const n = scen.n;
  const ci = wilson(failDays, n);
  const fuelL = fuel / n;
  const gridKWh = grid / n;
  const gHours = genHours / n;
  const runCost = fuelL * inputs.dieselPrice + gHours * inputs.gensetOMPerHour + gridKWh * inputs.gridTariff;
  const capex = design.pvKW * inputs.pvCostPerKW + design.battKWh * inputs.battCostPerKWh;
  const capexDaily =
    (design.pvKW * inputs.pvCostPerKW * crf(inputs.discountRate, inputs.pvLifeYears) +
      design.battKWh * inputs.battCostPerKWh * crf(inputs.discountRate, inputs.battLifeYears)) /
    365;
  return {
    pvKW: design.pvKW,
    battKWh: design.battKWh,
    n,
    failDays,
    pUnserved: ci.p,
    ciLo: ci.lo,
    ciHi: ci.hi,
    unservedKWhDay: unserved / n,
    dieselLDay: fuelL,
    gensetHoursDay: gHours,
    gridKWhDay: gridKWh,
    nonCriticalServedInOutage: ncDemandOutage > 0 ? 1 - shed / ncDemandOutage : 1,
    runCostDay: runCost,
    capex,
    capexDaily,
    costDay: runCost + capexDaily,
  };
}

/** Today's set-up: no PV, no battery, the generator carries the whole ward during outages. */
export function evaluateStatusQuo(scen, load, inputs) {
  return evaluate(scen, load, inputs, { pvKW: 0, battKWh: 0, dieselCarriesNonCritical: true });
}

// ---------- design search ----------

/** Inclusive grid lo, lo + step, ..., hi, rounded to 3 decimals so float steps land exactly. */
export function range(lo, hi, step) {
  const out = [];
  for (let x = lo; x <= hi + 1e-9; x += step) out.push(Math.round(x * 1000) / 1000);
  return out;
}

/**
 * Score every PV kW x battery kWh candidate and pick the cheapest (lowest total cost per day,
 * capex annualised) whose Wilson 95% upper bound on P(critical unserved) is at or below target.
 */
export function searchDesigns(scen, load, inputs, pvGrid, battGrid, target) {
  const results = [];
  for (const battKWh of battGrid) {
    for (const pvKW of pvGrid) results.push(evaluate(scen, load, inputs, { pvKW, battKWh }));
  }
  const best = pickBest(results, target);
  return { pvGrid, battGrid, results, best, target };
}

/** Lowest cost per day among results whose upper bound meets the target; ties go to lower capital. */
export function pickBest(results, target) {
  let best = null;
  for (const r of results) {
    if (r.ciHi > target) continue;
    if (!best || r.costDay < best.costDay - 1e-9 || (Math.abs(r.costDay - best.costDay) <= 1e-9 && r.capex < best.capex)) {
      best = r;
    }
  }
  return best;
}

// ---------- financing ----------

/** Level monthly payment on a loan. */
export function loanPayment(principal, annualRate, months) {
  if (months <= 0) return 0;
  const r = annualRate / 12;
  if (r === 0) return principal / months;
  return (principal * r) / (1 - Math.pow(1 + r, -months));
}

/**
 * Today's monthly bill vs the lease-to-own plan.
 * statusQuo / design are evaluate() results (running costs per day).
 */
export function financing(statusQuo, design, inputs, horizonMonths = 120) {
  const perMonth = 365 / 12;
  const todayMonthly = statusQuo.runCostDay * perMonth;
  const newRunningMonthly = design.runCostDay * perMonth;
  const capex = design.capex;
  const down = capex * inputs.downPaymentFrac;
  const payment = loanPayment(capex - down, inputs.loanRate, inputs.loanTermMonths);
  const leaseMonthly = payment + newRunningMonthly;
  const monthlySavingsAfterLease = todayMonthly - newRunningMonthly;
  // cumulative cash out: status quo vs lease-to-own (down payment at month 0)
  const cumToday = [0];
  const cumLease = [down];
  let breakEvenMonth = null;
  for (let m = 1; m <= horizonMonths; m++) {
    cumToday.push(cumToday[m - 1] + todayMonthly);
    const pay = m <= inputs.loanTermMonths ? payment : 0;
    cumLease.push(cumLease[m - 1] + newRunningMonthly + pay);
    if (breakEvenMonth === null && cumLease[m] <= cumToday[m]) breakEvenMonth = m;
  }
  const simplePaybackMonths = monthlySavingsAfterLease > 0 ? capex / monthlySavingsAfterLease : Infinity;
  return {
    capex,
    down,
    payment,
    todayMonthly,
    newRunningMonthly,
    leaseMonthly,
    savingsDuringLease: todayMonthly - leaseMonthly,
    monthlySavingsAfterLease,
    simplePaybackMonths,
    breakEvenMonth,
    cumToday,
    cumLease,
  };
}

// ---------- one-call entry point ----------

/**
 * Run the whole sizer. Selection uses `searchN` scenarios; the chosen design and today's set-up
 * are then re-scored on `confirmN` fresh scenarios (a different seed), so the headline numbers
 * are not biased by having picked the luckiest design on the search sample. A design that passes
 * the search but fails the fresh check is rejected and the next cheapest is tried.
 */
export function runSizer(cityDoc, inputs, opts = {}) {
  const city = cityDoc.tmy ? cityDoc : prepareCity(cityDoc);
  const load = buildLoad(inputs.equipment);
  const searchN = opts.searchN ?? inputs.searchN;
  const confirmN = opts.confirmN ?? inputs.confirmN;
  const seed = opts.seed ?? inputs.seed;
  const draw = {
    outageMinH: inputs.outageMinH,
    outageMaxH: inputs.outageMaxH,
    gensetStartFail: inputs.gensetStartFail,
  };
  const scenSearch = drawScenarios(city, { n: searchN, seed, ...draw });
  const pvGrid = range(0, inputs.pvMaxKW, inputs.pvStepKW);
  const battGrid = range(0, inputs.battMaxKWh, inputs.battStepKWh);
  const search = searchDesigns(scenSearch, load, inputs, pvGrid, battGrid, inputs.reliabilityTarget);

  // Confirm on fresh days: walk the search-feasible designs from cheapest up and keep the first
  // one that also meets the target on the independent sample.
  const scenConfirm = drawScenarios(city, { n: confirmN, seed: seed + 7919, ...draw });
  const statusQuo = evaluateStatusQuo(scenConfirm, load, inputs);
  const feasible = search.results
    .filter((r) => r.ciHi <= inputs.reliabilityTarget)
    .sort((a, b) => a.costDay - b.costDay || a.capex - b.capex);
  let chosen = null;
  const rejected = [];
  for (const cand of feasible.slice(0, opts.maxConfirm ?? 25)) {
    const c = evaluate(scenConfirm, load, inputs, cand);
    if (c.ciHi <= inputs.reliabilityTarget) {
      chosen = c;
      break;
    }
    rejected.push({ search: cand, confirm: c });
  }
  const fin = chosen ? financing(statusQuo, chosen, inputs) : null;
  const minN = minTrialsForTarget(inputs.reliabilityTarget);
  return { city, load, search, statusQuo, chosen, rejected, financing: fin, searchN, confirmN, seed, minN, scenConfirm };
}

/** A representative outage day for the chart: median-irradiance day, outage at `start`. */
export function typicalDay(city, load, inputs, design, { outageHours, outageStart = 18, genAvail = true }) {
  const sorted = city.days.map((d, i) => [d.irr, i]).sort((a, b) => a[0] - b[0]);
  const i = sorted[Math.floor(sorted.length / 2)][1];
  const pv1 = new Float64Array(24);
  pvDay(city, i, pv1);
  const pv = Array.from(pv1, (x) => x * design.pvKW);
  const outage = outageMask(outageStart, outageHours);
  const params = dispatchParams(inputs, design);
  // warm-up: run the same day once so the battery starts where it would on a run of such days
  const warm = simulateDay({ pv, outage, load, params, genAvail, socStart: 0.5 * params.usableKWh });
  const day = simulateDay({ pv, outage, load, params, genAvail, socStart: warm.socEnd });
  return { date: city.days[i].date, irr: city.days[i].irr, ...day };
}
