import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { CITIES } from "../docs/presets.js";

const dataDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "docs", "data");
const read = (f) => JSON.parse(fs.readFileSync(path.join(dataDir, f), "utf8"));

test("index.json lists every preset city and each file exists", () => {
  const idx = read("index.json");
  assert.equal(idx.schema, 1);
  const keys = idx.cities.map((c) => c.key).sort();
  assert.deepEqual(keys, CITIES.map((c) => c.key).sort());
  for (const c of idx.cities) assert.ok(fs.existsSync(path.join(dataDir, `${c.key}.json`)));
});

for (const { key } of CITIES) {
  test(`${key}.json matches the cache schema`, () => {
    const d = read(`${key}.json`);
    assert.equal(d.schema, 1);
    assert.equal(typeof d.city, "string");
    assert.ok(d.lat > 4 && d.lat < 14 && d.lon > 2 && d.lon < 15, "inside Nigeria");
    assert.match(d.fetched, /^\d{4}-\d{2}-\d{2}$/);

    const pv = d.pvwatts;
    assert.equal(pv.params.system_capacity, 1);
    assert.ok(!("api_key" in pv.params), "no key stored in the cache");
    assert.equal(pv.station_info.country, "Nigeria");
    assert.equal(pv.hourly_kwh_per_kw.length, 8760);
    assert.ok(pv.hourly_kwh_per_kw.every((x) => Number.isFinite(x) && x >= 0 && x <= 1.2));
    const sum = pv.hourly_kwh_per_kw.reduce((a, b) => a + b, 0);
    assert.ok(Math.abs(sum - pv.ac_annual_kwh_per_kw) / pv.ac_annual_kwh_per_kw < 0.01, `sum ${sum}`);
    assert.ok(pv.ac_annual_kwh_per_kw > 1000 && pv.ac_annual_kwh_per_kw < 2200);
    // night hours are dark (local time, UTC+1)
    for (let day = 0; day < 365; day++) assert.equal(pv.hourly_kwh_per_kw[day * 24 + 1], 0);

    const np = d.nasa_power;
    assert.equal(np.units, "kWh/m2/day");
    assert.ok(np.days.length >= 20 * 365, "at least 20 years of days");
    let prev = 0;
    for (const [date, irr] of np.days) {
      assert.ok(Number.isInteger(date) && date > prev, "dates ascending");
      assert.ok(irr >= 0 && irr <= 12, `irradiance ${irr}`);
      prev = date;
    }
  });
}
