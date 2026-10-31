// Page wiring for the Gridless Clinic Sizer. All maths lives in engine.js.
import { runSizer, prepareCity, evaluate, financing, typicalDay, buildLoad } from "./engine.js";
import { DEFAULTS, CITIES, SOURCES, EXAMPLE } from "./presets.js";

const $ = (id) => document.getElementById(id);
const pct = (x, d = 2) => `${(x * 100).toFixed(d)}%`;
const usd = (x) => `$${Math.round(x).toLocaleString("en-US")}`;
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const NS = "http://www.w3.org/2000/svg";

// Input fields: id -> [key in inputs, scale (100 for percent), source key or null]
const FIELDS = {
  outageMinH: ["outageMinH", 1, "hackathon"],
  outageMaxH: ["outageMaxH", 1, "hackathon"],
  reliabilityTargetPct: ["reliabilityTarget", 100, null],
  gensetKW: ["gensetKW", 1, null],
  gensetStartFailPct: ["gensetStartFail", 100, null],
  fuelInterceptLPerHrPerKW: ["fuelInterceptLPerHrPerKW", 1, null],
  fuelSlopeLPerKWh: ["fuelSlopeLPerKWh", 1, null],
  gensetOMPerHour: ["gensetOMPerHour", 1, null],
  batteryRoundTripPct: ["batteryRoundTrip", 100, null],
  batteryUsableFracPct: ["batteryUsableFrac", 100, null],
  batteryReserveFracPct: ["batteryReserveFrac", 100, null],
  dieselPrice: ["dieselPrice", 1, "diesel"],
  gridTariff: ["gridTariff", 1, null],
  pvCostPerKW: ["pvCostPerKW", 1, null],
  battCostPerKWh: ["battCostPerKWh", 1, null],
  discountRatePct: ["discountRate", 100, null],
  pvLifeYears: ["pvLifeYears", 1, null],
  battLifeYears: ["battLifeYears", 1, null],
  downPaymentFracPct: ["downPaymentFrac", 100, null],
  loanRatePct: ["loanRate", 100, null],
  loanTermMonths: ["loanTermMonths", 1, null],
  pvMaxKW: ["pvMaxKW", 1, "search"],
  pvStepKW: ["pvStepKW", 1, "search"],
  battMaxKWh: ["battMaxKWh", 1, "search"],
  battStepKWh: ["battStepKWh", 1, "search"],
  searchN: ["searchN", 1, "search"],
  confirmN: ["confirmN", 1, "search"],
  seed: ["seed", 1, "search"],
};
const CHECKS = ["dieselCarriesNonCritical", "gridCharge"];
const NO_TAG = new Set(["reliabilityTargetPct", "search"]);

const cache = {};
let state = { inputs: structuredClone(DEFAULTS), result: null, focus: null };

// ---------- inputs ----------

function tagHtml(srcKey) {
  if (srcKey && SOURCES[srcKey]) {
    const s = SOURCES[srcKey];
    return `<span class="tag cited">cited: <a href="${s.url}" target="_blank" rel="noopener" title="${esc(s.label)}">${esc(s.short || s.label)}</a></span>`;
  }
  return `<span class="tag example">${EXAMPLE}</span>`;
}

function buildForm() {
  const sel = $("city");
  sel.innerHTML = CITIES.map((c) => `<option value="${c.key}">${c.city}</option>`).join("");
  for (const [id, [, , src]] of Object.entries(FIELDS)) {
    const el = $(id);
    const field = el.closest(".field");
    if (NO_TAG.has(id) || src === "search") continue;
    let srcDiv = field.querySelector(".src");
    if (!srcDiv) {
      srcDiv = document.createElement("div");
      srcDiv.className = "src";
      field.appendChild(srcDiv);
    }
    let html = tagHtml(src);
    if (id === "fuelSlopeLPerKWh" || id === "fuelInterceptLPerHrPerKW") {
      html += ` <span class="tag cited">model form: <a href="${SOURCES.fuelCurve.url}" target="_blank" rel="noopener">HOMER fuel curve</a></span>`;
    }
    srcDiv.innerHTML = html;
  }
  $("city-src").innerHTML = `<span class="tag cited">cited: <a href="${SOURCES.pvwatts.url}" target="_blank" rel="noopener">PVWatts v8</a> + <a href="${SOURCES.nasa.url}" target="_blank" rel="noopener">NASA POWER</a></span>`;
}

function writeForm(inp) {
  $("city").value = inp.city;
  for (const [id, [key, scale]] of Object.entries(FIELDS)) $(id).value = +(inp[key] * scale).toFixed(4);
  for (const id of CHECKS) $(id).checked = !!inp[id];
  renderEquipment(inp.equipment);
}

function readForm() {
  const inp = structuredClone(DEFAULTS);
  inp.city = $("city").value;
  for (const [id, [key, scale]] of Object.entries(FIELDS)) {
    const v = parseFloat($(id).value);
    inp[key] = Number.isFinite(v) ? v / scale : DEFAULTS[key];
  }
  for (const id of CHECKS) inp[id] = $(id).checked;
  inp.searchN = Math.max(200, Math.round(inp.searchN));
  inp.confirmN = Math.max(200, Math.round(inp.confirmN));
  inp.equipment = readEquipment();
  return inp;
}

function renderEquipment(list) {
  const tb = $("equip").querySelector("tbody");
  tb.innerHTML = list
    .map(
      (e, i) => `<tr data-i="${i}">
      <td><input type="text" data-k="name" value="${esc(e.name)}" aria-label="Device name"></td>
      <td class="n"><input type="number" data-k="watts" value="${e.watts}" min="0" step="10" aria-label="Watts"></td>
      <td class="n"><input type="number" data-k="qty" value="${e.qty}" min="0" step="1" aria-label="Quantity"></td>
      <td class="n"><input type="number" data-k="duty" value="${e.duty}" min="0" max="1" step="0.05" aria-label="Duty (0-1)"></td>
      <td class="n"><input type="number" data-k="start" value="${e.start}" min="0" max="23" step="1" aria-label="On from hour"></td>
      <td class="n"><input type="number" data-k="end" value="${e.end}" min="0" max="23" step="1" aria-label="Off at hour"></td>
      <td class="x"><input type="checkbox" data-k="critical" ${e.critical ? "checked" : ""} aria-label="Critical"></td>
      <td class="x"><button type="button" data-del="${i}" aria-label="Remove">×</button></td></tr>`,
    )
    .join("");
  updateLoadSummary();
}

function readEquipment() {
  return [...$("equip").querySelectorAll("tbody tr")].map((tr) => {
    const g = (k) => tr.querySelector(`[data-k="${k}"]`);
    return {
      name: g("name").value,
      watts: +g("watts").value || 0,
      qty: +g("qty").value || 0,
      duty: Math.min(1, Math.max(0, +g("duty").value || 0)),
      start: Math.round(+g("start").value || 0) % 24,
      end: Math.round(+g("end").value || 0) % 24,
      critical: g("critical").checked,
    };
  });
}

function updateLoadSummary() {
  const l = buildLoad(readEquipment());
  $("load-summary").textContent =
    `Critical ${l.criticalKWhDay.toFixed(1)} kWh/day (peak ${l.peakCriticalKW.toFixed(2)} kW) · non-critical ${l.nonCriticalKWhDay.toFixed(1)} kWh/day. Duty = share of the window the device draws its watts; From = To means all day.`;
}

// ---------- data ----------

async function loadCity(key) {
  if (cache[key]) return cache[key];
  const preset = CITIES.find((c) => c.key === key);
  const res = await fetch(preset.file);
  if (!res.ok) throw new Error(`could not load ${preset.file}`);
  const doc = await res.json();
  cache[key] = { doc, city: prepareCity(doc) };
  return cache[key];
}

// ---------- run ----------

async function run() {
  const inp = readForm();
  state.inputs = inp;
  $("status").textContent = "Simulating…";
  $("run").disabled = true;
  await new Promise((r) => setTimeout(r, 20));
  try {
    const { doc, city } = await loadCity(inp.city);
    const t0 = performance.now();
    const r = runSizer(city, inp);
    r.doc = doc;
    r.ms = performance.now() - t0;
    state.result = r;
    state.focus = r.chosen;
    render();
    $("status").textContent = `${r.search.results.length} designs × ${r.searchN.toLocaleString()} simulated days, confirmed on ${r.confirmN.toLocaleString()} fresh days, in ${(r.ms / 1000).toFixed(1)} s.`;
  } catch (e) {
    $("status").textContent = `Error: ${e.message}`;
    console.error(e);
  } finally {
    $("run").disabled = false;
  }
}

function render() {
  const r = state.result;
  renderHeadline(r);
  renderDesign(r);
  renderHeatmap(r);
  renderFocus();
}

function renderFocus() {
  const r = state.result;
  const d = state.focus;
  renderDay(r, d);
  renderFinance(r, d);
  renderCompare(r, d);
}

function renderHeadline(r) {
  const sq = r.statusQuo, c = r.chosen, f = r.financing;
  const el = $("headline");
  if (!c) {
    el.innerHTML = `<div class="stat" style="grid-column:1/-1"><div class="k">No design met the target</div><div class="s">Nothing in the search grid kept the 95% upper bound under ${pct(r.search.target, 2)} on fresh days. Widen the grid, relax the target, or simulate more days (a zero-failure result needs at least ${r.minN.toLocaleString()} days to clear this target).</div></div>`;
    return;
  }
  el.innerHTML = `
    <div class="stat"><div class="k">Days with a critical power gap</div><div class="v">${pct(c.pUnserved)}<span class="was">${pct(sq.pUnserved, 1)}</span></div><div class="s">95% CI ${pct(c.ciLo)}–${pct(c.ciHi)} · today ${pct(sq.ciLo, 1)}–${pct(sq.ciHi, 1)}</div></div>
    <div class="stat"><div class="k">Diesel burned</div><div class="v">${c.dieselLDay.toFixed(c.dieselLDay < 1 ? 2 : 1)} L/day<span class="was">${sq.dieselLDay.toFixed(1)}</span></div><div class="s">${pct(1 - c.dieselLDay / Math.max(sq.dieselLDay, 1e-9), 0)} less fuel to buy and truck in</div></div>
    <div class="stat"><div class="k">Monthly cost on lease-to-own</div><div class="v">${usd(f.leaseMonthly)}<span class="was">${usd(f.todayMonthly)}</span></div><div class="s">${f.savingsDuringLease >= 0 ? "saves " + usd(f.savingsDuringLease) : "costs " + usd(-f.savingsDuringLease) + " more"} per month from month 1</div></div>
    <div class="stat"><div class="k">Recommended system</div><div class="v">${c.pvKW} kW + ${c.battKWh} kWh</div><div class="s">solar + battery, ${usd(c.capex)} installed; keeps the generator as backup</div></div>`;
}

function renderDesign(r) {
  const c = r.chosen, inp = state.inputs;
  if (!c) {
    $("design-card").innerHTML = "";
    $("design-note").textContent = "";
    return;
  }
  $("design-card").innerHTML = `
    <span><b>${c.pvKW} kW</b> solar</span><span><b>${c.battKWh} kWh</b> battery (${(c.battKWh * inp.batteryUsableFrac).toFixed(0)} kWh usable)</span>
    <span><b>${inp.gensetKW} kW</b> generator kept</span>
    <span>${c.failDays} gap days in ${c.n.toLocaleString()} fresh simulated days <span class="${c.ciHi <= r.search.target ? "ok" : "no"}">${c.ciHi <= r.search.target ? "meets" : "misses"} the ${pct(r.search.target, 2)} target</span></span>`;
  let note = `Target: the 95% Wilson upper bound on P(a day with any critical shortfall) must be at or below ${pct(r.search.target, 2)}. Chosen as the lowest total cost per day (solar and battery annualised at ${pct(inp.discountRate, 0)} over ${inp.pvLifeYears} and ${inp.battLifeYears} years, plus fuel, maintenance and grid energy).`;
  if (r.rejected.length) {
    const x = r.rejected.map((q) => `${q.search.pvKW} kW + ${q.search.battKWh} kWh (${q.search.failDays}/${q.search.n} on the search days, ${q.confirm.failDays}/${q.confirm.n} on fresh days)`).join("; ");
    note += ` Cheaper design${r.rejected.length > 1 ? "s" : ""} that passed the search but failed on fresh days, so ${r.rejected.length > 1 ? "were" : "was"} rejected: ${x}.`;
  }
  $("design-note").textContent = note;
}

// ---------- charts ----------

function svg(w, h) {
  const s = document.createElementNS(NS, "svg");
  s.setAttribute("viewBox", `0 0 ${w} ${h}`);
  s.setAttribute("role", "img");
  return s;
}
function el(tag, attrs, parent) {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (parent) parent.appendChild(e);
  return e;
}
function text(parent, x, y, str, attrs = {}) {
  const t = el("text", { x, y, ...attrs }, parent);
  t.textContent = str;
  return t;
}
const tip = () => $("tip");
function showTip(ev, html) {
  const t = tip();
  t.innerHTML = html;
  t.style.display = "block";
  const x = Math.min(ev.clientX + 14, window.innerWidth - t.offsetWidth - 8);
  const y = Math.min(ev.clientY + 14, window.innerHeight - t.offsetHeight - 8);
  t.style.left = `${x}px`;
  t.style.top = `${y}px`;
}
const hideTip = () => (tip().style.display = "none");

const BINS = [
  [0, "0", "var(--seq-0)"],
  [0.001, "< 0.1%", "var(--seq-1)"],
  [0.005, "0.1–0.5%", "var(--seq-2)"],
  [0.01, "0.5–1%", "var(--seq-3)"],
  [0.02, "1–2%", "var(--seq-4)"],
  [0.05, "2–5%", "var(--seq-5)"],
  [Infinity, "≥ 5%", "var(--seq-6)"],
];
function binOf(p) {
  if (p === 0) return BINS[0];
  for (let i = 1; i < BINS.length; i++) if (p < BINS[i][0]) return BINS[i];
  return BINS[BINS.length - 1];
}

function renderHeatmap(r) {
  const { pvGrid, battGrid, results, target } = r.search;
  const W = 560, left = 48, top = 8, bottom = 64, right = 8;
  const cw = (W - left - right) / pvGrid.length;
  const ch = Math.min(26, cw);
  const H = top + ch * battGrid.length + bottom;
  const s = svg(W, H);
  s.setAttribute("aria-label", "Heatmap of the share of simulated days with a critical power gap for each solar and battery size");
  const byKey = new Map(results.map((x) => [`${x.pvKW}|${x.battKWh}`, x]));
  battGrid.forEach((b, i) => {
    const y = top + (battGrid.length - 1 - i) * ch;
    text(s, left - 6, y + ch / 2 + 4, String(b), { "text-anchor": "end" });
    pvGrid.forEach((p, j) => {
      const x = left + j * cw;
      const res = byKey.get(`${p}|${b}`);
      const ok = res.ciHi <= target;
      const rect = el("rect", { x: x + 1, y: y + 1, width: cw - 2, height: ch - 2, rx: 3, fill: binOf(res.pUnserved)[2] }, s);
      if (ok) el("rect", { x: x + 2, y: y + 2, width: cw - 4, height: ch - 4, rx: 2, fill: "none", stroke: "var(--text)", "stroke-width": 1.5, "pointer-events": "none" }, s);
      const isChosen = r.chosen && r.chosen.pvKW === p && r.chosen.battKWh === b;
      const isFocus = state.focus && state.focus.pvKW === p && state.focus.battKWh === b;
      if (isChosen) text(s, x + cw / 2, y + ch / 2 + 5, "★", { "text-anchor": "middle", style: "fill:#fff;font-size:15px;pointer-events:none;paint-order:stroke;stroke:#000;stroke-width:2px" });
      if (isFocus && !isChosen) el("circle", { cx: x + cw / 2, cy: y + ch / 2, r: 4, fill: "#fff", stroke: "#000", "stroke-width": 1.5, "pointer-events": "none" }, s);
      rect.style.cursor = "pointer";
      rect.addEventListener("mousemove", (ev) =>
        showTip(ev, `<b>${p} kW solar + ${b} kWh battery</b><br>Gap days: ${res.failDays}/${res.n} = ${pct(res.pUnserved)}<br>95% CI ${pct(res.ciLo)}–${pct(res.ciHi)} ${ok ? '<span class="ok">meets target</span>' : '<span class="no">misses target</span>'}<br>Diesel ${res.dieselLDay.toFixed(1)} L/day · total ${usd(res.costDay)}/day<br>Installed ${usd(res.capex)}`),
      );
      rect.addEventListener("mouseleave", hideTip);
      rect.addEventListener("click", () => {
        const c = r.scenConfirm ? evaluate(r.scenConfirm, r.load, state.inputs, { pvKW: p, battKWh: b }) : res;
        state.focus = c;
        renderHeatmap(r);
        renderFocus();
      });
    });
  });
  const yAxis = top + ch * battGrid.length;
  const every = Math.ceil(pvGrid.length / 12);
  pvGrid.forEach((p, j) => {
    if (j % every === 0) text(s, left + j * cw + cw / 2, yAxis + 14, String(p), { "text-anchor": "middle" });
  });
  text(s, left + (W - left - right) / 2, yAxis + 30, "Solar array (kW)", { "text-anchor": "middle", style: "fill:var(--text-2);font-size:12px" });
  text(s, 10, top + (ch * battGrid.length) / 2, "Battery (kWh)", { transform: `rotate(-90 10 ${top + (ch * battGrid.length) / 2})`, "text-anchor": "middle", style: "fill:var(--text-2);font-size:12px" });
  // legend
  let lx = left;
  const ly = yAxis + 44;
  for (const [, label, fill] of BINS) {
    el("rect", { x: lx, y: ly, width: 12, height: 12, rx: 3, fill }, s);
    text(s, lx + 16, ly + 10, label);
    lx += 16 + label.length * 6.2 + 12;
  }
  const box = $("heatmap");
  box.innerHTML = "";
  box.appendChild(s);
}

function renderDay(r, d) {
  const box = $("dayplot");
  box.innerHTML = "";
  if (!d) return;
  const inp = state.inputs;
  const hours = Math.round((inp.outageMinH + inp.outageMaxH) / 2);
  const genAvail = !$("genFail").checked;
  const day = typicalDay(r.city, r.load, inp, d, { outageHours: hours, outageStart: 16, genAvail });
  const ds = String(day.date);
  $("day-label").textContent = `${d.pvKW} kW + ${d.battKWh} kWh · ${hours} h outage from 16:00 · median-sun day (${ds.slice(0, 4)}-${ds.slice(4, 6)}-${ds.slice(6)})`;
  const W = 560, H = 250, left = 36, right = 8, top = 10, bottom = 30;
  const s = svg(W, H);
  s.setAttribute("aria-label", "Stacked hourly energy sources for one outage day");
  const rows = day.hours.map((o) => ({
    h: o.h,
    outage: o.outage,
    grid: o.grid - o.gridCharge,
    diesel: o.genCrit + o.genNc,
    battery: o.battCrit + o.battNc,
    pv: o.pv - o.pvCharge,
    crit: r.load.critical[o.h],
    total: r.load.critical[o.h] + r.load.nonCritical[o.h],
    gap: o.unservedCrit,
    shed: o.shedNc,
    soc: o.soc,
  }));
  const ymax = Math.max(1, ...rows.map((x) => Math.max(x.total, x.grid + x.diesel + x.battery + x.pv))) * 1.1;
  const pw = (W - left - right) / 24;
  const y = (v) => top + (H - top - bottom) * (1 - v / ymax);
  // outage band
  rows.forEach((x) => {
    if (x.outage) el("rect", { x: left + x.h * pw, y: top, width: pw, height: H - top - bottom, fill: "var(--surface-2)" }, s);
  });
  // gridlines
  const step = ymax > 4 ? 1 : 0.5;
  for (let v = 0; v <= ymax; v += step) {
    el("line", { x1: left, x2: W - right, y1: y(v), y2: y(v), stroke: "var(--border)", "stroke-width": 1 }, s);
    text(s, left - 6, y(v) + 4, v.toFixed(step < 1 ? 1 : 0), { "text-anchor": "end" });
  }
  text(s, left, top - 1, "kW", { style: "fill:var(--muted)" });
  const series = [["grid", "var(--grid)"], ["diesel", "var(--diesel)"], ["battery", "var(--battery)"], ["pv", "var(--pv)"]];
  rows.forEach((x) => {
    let acc = 0;
    const bx = left + x.h * pw + 2, bw = pw - 4;
    for (const [k, c] of series) {
      if (x[k] <= 1e-6) continue;
      const y0 = y(acc), y1 = y(acc + x[k]);
      el("rect", { x: bx, y: y1 + 1, width: bw, height: Math.max(0, y0 - y1 - 2), rx: 2, fill: c }, s);
      acc += x[k];
    }
    if (x.gap > 1e-6) text(s, bx + bw / 2, y(x.crit) - 6, "!", { "text-anchor": "middle", style: "fill:var(--bad);font-weight:700;font-size:14px" });
    const hit = el("rect", { x: left + x.h * pw, y: top, width: pw, height: H - top - bottom, fill: "transparent" }, s);
    hit.addEventListener("mousemove", (ev) =>
      showTip(ev, `<b>${String(x.h).padStart(2, "0")}:00 ${x.outage ? "· grid out" : "· grid on"}</b><br>Critical ${x.crit.toFixed(2)} kW · ward ${x.total.toFixed(2)} kW<br>Solar ${x.pv.toFixed(2)} · battery ${x.battery.toFixed(2)} · diesel ${x.diesel.toFixed(2)} · grid ${x.grid.toFixed(2)}<br>Battery state ${x.soc.toFixed(1)} kWh${x.gap > 1e-6 ? `<br><span class="no">Critical gap ${x.gap.toFixed(2)} kW</span>` : ""}${x.shed > 1e-6 ? `<br>Non-critical shed ${x.shed.toFixed(2)} kW` : ""}`),
    );
    hit.addEventListener("mouseleave", hideTip);
  });
  // load lines
  const path = (k) => rows.map((x, i) => `${i ? "L" : "M"}${left + x.h * pw + 1} ${y(x[k])} H${left + (x.h + 1) * pw - 1}`).join(" ");
  el("path", { d: path("total"), fill: "none", stroke: "var(--unserved)", "stroke-width": 1.5, "stroke-dasharray": "4 3", "pointer-events": "none" }, s);
  el("path", { d: path("crit"), fill: "none", stroke: "var(--unserved)", "stroke-width": 2, "pointer-events": "none" }, s);
  for (let h = 0; h <= 24; h += 3) text(s, left + h * pw, H - bottom + 16, `${String(h % 24).padStart(2, "0")}h`, { "text-anchor": "middle" });
  box.appendChild(s);
  const t = day.totals;
  $("day-note").textContent =
    `Shaded hours are grid outage. Solid line = critical load, dashed = whole ward. This day: diesel ${t.fuel.toFixed(1)} L, critical gap ${t.unservedCrit.toFixed(2)} kWh, non-critical shed ${t.shedNc.toFixed(1)} kWh.` +
    (genAvail ? "" : " With the generator down, only solar and battery carry the ward.");
}

function renderFinance(r, d) {
  const box = $("cashplot");
  box.innerHTML = "";
  if (!d) {
    $("fin").innerHTML = "";
    return;
  }
  const inp = state.inputs;
  const f = financing(r.statusQuo, d, inp);
  $("fin").innerHTML = `
    <div><div class="k">Today, diesel + grid</div><div class="v">${usd(f.todayMonthly)}</div><div class="k">per month</div></div>
    <div><div class="k">Lease payment + running</div><div class="v">${usd(f.leaseMonthly)}</div><div class="k">${usd(f.payment)} + ${usd(f.newRunningMonthly)} per month for ${inp.loanTermMonths} months</div></div>
    <div><div class="k">After the lease</div><div class="v">${usd(f.newRunningMonthly)}</div><div class="k">per month; the hospital owns the system</div></div>`;
  const months = f.cumToday.length - 1;
  const W = 560, H = 220, left = 52, right = 10, top = 10, bottom = 30;
  const s = svg(W, H);
  s.setAttribute("aria-label", "Cumulative spending, status quo versus lease-to-own");
  const ymax = Math.max(f.cumToday[months], f.cumLease[months]) * 1.05;
  const x = (m) => left + ((W - left - right) * m) / months;
  const y = (v) => top + (H - top - bottom) * (1 - v / ymax);
  const tick = niceStep(ymax / 5);
  for (let v = 0; v <= ymax; v += tick) {
    el("line", { x1: left, x2: W - right, y1: y(v), y2: y(v), stroke: "var(--border)" }, s);
    text(s, left - 6, y(v) + 4, `$${Math.round(v / 1000)}k`, { "text-anchor": "end" });
  }
  for (let m = 0; m <= months; m += 12) text(s, x(m), H - bottom + 16, `${m / 12}y`, { "text-anchor": "middle" });
  const line = (arr, c) => el("path", { d: arr.map((v, m) => `${m ? "L" : "M"}${x(m)} ${y(v)}`).join(" "), fill: "none", stroke: c, "stroke-width": 2 }, s);
  line(f.cumToday, "var(--diesel)");
  line(f.cumLease, "var(--grid)");
  if (f.breakEvenMonth) {
    const bx = x(f.breakEvenMonth);
    el("line", { x1: bx, x2: bx, y1: top, y2: H - bottom, stroke: "var(--muted)", "stroke-dasharray": "3 3" }, s);
    text(s, bx + 4, top + 12, `ahead from month ${f.breakEvenMonth}`, { style: "fill:var(--text);font-size:11.5px" });
  }
  const end = months;
  text(s, x(end) - 2, y(f.cumToday[end]) - 6, usd(f.cumToday[end]), { "text-anchor": "end", style: "fill:var(--text);font-size:11.5px" });
  text(s, x(end) - 2, y(f.cumLease[end]) + 14, usd(f.cumLease[end]), { "text-anchor": "end", style: "fill:var(--text);font-size:11.5px" });
  const hit = el("rect", { x: left, y: top, width: W - left - right, height: H - top - bottom, fill: "transparent" }, s);
  const cross = el("line", { y1: top, y2: H - bottom, stroke: "var(--text-2)", "stroke-width": 1, visibility: "hidden", "pointer-events": "none" }, s);
  hit.addEventListener("mousemove", (ev) => {
    const rect = s.getBoundingClientRect();
    const mx = ((ev.clientX - rect.left) / rect.width) * W;
    const m = Math.max(0, Math.min(months, Math.round(((mx - left) / (W - left - right)) * months)));
    cross.setAttribute("x1", x(m));
    cross.setAttribute("x2", x(m));
    cross.setAttribute("visibility", "visible");
    showTip(ev, `<b>Month ${m}</b><br>Diesel status quo: ${usd(f.cumToday[m])}<br>Lease-to-own: ${usd(f.cumLease[m])}`);
  });
  hit.addEventListener("mouseleave", () => {
    cross.setAttribute("visibility", "hidden");
    hideTip();
  });
  box.appendChild(s);
  $("fin-note").textContent =
    `Cumulative cash out over ${months / 12} years. Capital ${usd(f.capex)}: ${pct(inp.downPaymentFrac, 0)} down (${usd(f.down)}), the rest at ${pct(inp.loanRate, 0)} a year over ${inp.loanTermMonths} months. Simple payback on the full capital cost: ${Number.isFinite(f.simplePaybackMonths) ? f.simplePaybackMonths.toFixed(1) + " months" : "never"}. Diesel at $${inp.dieselPrice.toFixed(2)}/L.`;
}

function niceStep(raw) {
  const p = Math.pow(10, Math.floor(Math.log10(raw)));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= raw) return m * p;
  return 10 * p;
}

function renderCompare(r, d) {
  const sq = r.statusQuo;
  const t = $("compare");
  if (!d) {
    t.innerHTML = "";
    return;
  }
  const rows = [
    ["Days with a critical power gap", pct(sq.pUnserved), pct(d.pUnserved)],
    ["95% confidence interval", `${pct(sq.ciLo)}–${pct(sq.ciHi)}`, `${pct(d.ciLo)}–${pct(d.ciHi)}`],
    ["Gap days per year (expected)", (sq.pUnserved * 365).toFixed(1), (d.pUnserved * 365).toFixed(2)],
    ["Critical energy not served (kWh/day)", sq.unservedKWhDay.toFixed(3), d.unservedKWhDay.toFixed(4)],
    ["Diesel (L/day)", sq.dieselLDay.toFixed(1), d.dieselLDay.toFixed(2)],
    ["Generator run time (h/day)", sq.gensetHoursDay.toFixed(1), d.gensetHoursDay.toFixed(2)],
    ["Grid energy bought (kWh/day)", sq.gridKWhDay.toFixed(1), d.gridKWhDay.toFixed(1)],
    ["Non-critical load served in outages", pct(sq.nonCriticalServedInOutage, 1), pct(d.nonCriticalServedInOutage, 1)],
    ["Running cost ($/day)", sq.runCostDay.toFixed(2), d.runCostDay.toFixed(2)],
    ["Total cost incl. annualised capital ($/day)", sq.costDay.toFixed(2), d.costDay.toFixed(2)],
    ["Simulated days scored", sq.n.toLocaleString(), d.n.toLocaleString()],
  ];
  t.innerHTML = `<thead><tr><th>Metric</th><th>Today</th><th>${d.pvKW} kW + ${d.battKWh} kWh</th></tr></thead><tbody>${rows.map((x) => `<tr><td>${x[0]}</td><td>${x[1]}</td><td>${x[2]}</td></tr>`).join("")}</tbody>`;
}

async function sweep() {
  const base = readForm();
  const t = $("sweep-table");
  t.innerHTML = "<tbody><tr><td>Running 4 searches…</td></tr></tbody>";
  $("sweep").disabled = true;
  await new Promise((r) => setTimeout(r, 20));
  const { city } = await loadCity(base.city);
  const out = [];
  for (const h of [8, 12, 16, 20]) {
    const s = runSizer(city, { ...base, outageMinH: h, outageMaxH: h });
    out.push([h, s]);
  }
  t.innerHTML =
    `<thead><tr><th>Outage</th><th>Design</th><th>Gap days (CI upper)</th><th>Diesel L/day today → new</th><th>$/month today → lease</th></tr></thead><tbody>` +
    out
      .map(([h, s]) => {
        const c = s.chosen;
        if (!c) return `<tr><td>${h} h</td><td colspan="4">no design met the target</td></tr>`;
        return `<tr><td>${h} h</td><td>${c.pvKW} kW + ${c.battKWh} kWh</td><td>${pct(c.pUnserved)} (${pct(c.ciHi)})</td><td>${s.statusQuo.dieselLDay.toFixed(1)} → ${c.dieselLDay.toFixed(2)}</td><td>${usd(s.financing.todayMonthly)} → ${usd(s.financing.leaseMonthly)}</td></tr>`;
      })
      .join("") +
    "</tbody>";
  $("sweep").disabled = false;
}

// ---------- events ----------

function init() {
  buildForm();
  writeForm(DEFAULTS);
  $("run").addEventListener("click", run);
  $("city").addEventListener("change", run);
  $("sweep").addEventListener("click", sweep);
  $("genFail").addEventListener("change", () => state.result && renderDay(state.result, state.focus));
  $("reset").addEventListener("click", () => {
    writeForm(DEFAULTS);
    run();
  });
  $("add-row").addEventListener("click", () => {
    const list = readEquipment();
    list.push({ name: "New device", watts: 100, qty: 1, duty: 1, start: 0, end: 0, critical: false });
    renderEquipment(list);
  });
  $("equip").addEventListener("input", updateLoadSummary);
  $("equip").addEventListener("click", (ev) => {
    const i = ev.target.getAttribute && ev.target.getAttribute("data-del");
    if (i === null || i === undefined) return;
    const list = readEquipment();
    list.splice(+i, 1);
    renderEquipment(list);
  });
  run();
}

init();
