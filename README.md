# Gridless Clinic Sizer

A free browser tool that sizes solar and battery for a Nigerian hospital ward facing 8–20 hours of daily grid outage, checks the design by Monte Carlo on 24 years of real weather, and prices it against the diesel bill it replaces.

**Kano ward: 16 kW of solar + 40 kWh of battery cuts the days a ward's critical equipment loses power from 4.9% to 0.08% (95% CI 0.03%–0.21%) and diesel from 23.2 to 0.13 L/day. On a lease-to-own plan the ward pays $808 a month instead of $1,275 today.**

Scored on 5,000 simulated days the design search never saw, with 8–20 h of grid outage every day and a generator that cannot run on 5% of outages. Reproduce it with `node scripts/report.mjs`.

**Live tool (no login):** https://joshuayeung-cs.github.io/gridless-clinic-sizer/

![Gridless Clinic Sizer, Kano preset](docs/img/desktop-top.png)

## The problem

The IAS Global Energy Hackathon's Availability pillar asks for "uninterrupted 24-hour power for Nigerian hospitals experiencing 8–20 hours of daily grid outages". Today most wards bridge those hours with a diesel generator. When the fuel runs out or the set won't start, oxygen concentrators, incubators and the vaccine fridge go dark. Fuel is also expensive: diesel in Nigeria was NGN 1,855 (USD 1.38) a litre on 26 Oct 2026, up 102% in a year ([GlobalPetrolPrices.com](https://www.globalpetrolprices.com/Nigeria/diesel_prices/)).

A facility manager needs three answers before talking to an installer or a lender:
1. How much solar and battery keeps the critical load on, and how sure can I be?
2. What is the cheapest system that meets that bar?
3. Can I afford it monthly, compared with what I spend on diesel now?

## What it does

- **Ward load builder.** List the devices with watts, quantity, duty and hours, and tick which ones are critical. The example list is a 20-bed ward: 36.3 kWh/day critical, 15.6 kWh/day non-critical.
- **Monte Carlo reliability.** Simulates thousands of 48-hour scenarios. Each one draws a real historical weather day (NASA POWER 2001–2024) and an outage block of 8–20 h at a random start, plus the chance that the generator can't run. Output: the share of days with any critical shortfall, with a Wilson 95% confidence interval.
- **Hourly dispatch.** Solar serves load first and its surplus charges the battery. In an outage, the critical deficit is covered by the battery and then diesel. Non-critical load gets battery energy above a reserve, then diesel (optional), and is shed first.
- **Design search.** Scores every solar kW × battery kWh pair (143 by default) on the same simulated days. It keeps the cheapest design whose 95% upper bound meets the target, then **re-checks it on 5,000 fresh days**. A design that only passed by luck is rejected and the next cheapest is tried. In the Kano run, 12 kW + 40 kWh passed the search (3 failures in 2,000 days) but failed the fresh check (19 in 5,000), so the tool moved up to 16 kW.
- **Financing panel.** Today's monthly diesel + grid bill against a lease-to-own payment plus the new running cost. It shows the month the plan pulls ahead and a 10-year cumulative cash chart.
- **Outage sweep.** Re-runs the search with outages fixed at 8, 12, 16 and 20 h.
- **Every input is labelled.** A green *cited* tag links to its source. A yellow *example — replace* tag marks a placeholder for the facility's own number.

## Quick start

```bash
# tests (Node 22, no dependencies)
node --test

# the headline run on cached data
node scripts/report.mjs          # Kano
node scripts/report.mjs lagos    # or abuja

# open the tool locally (any static server)
python3 -m http.server -d docs 8000   # then http://localhost:8000

# rebuild the data cache (3 PVWatts calls on DEMO_KEY; set NLR_API_KEY to use your own)
python3 scripts/fetch_data.py --force

# screenshots (needs a Python with Playwright installed)
python3 scripts/screenshots.py
```

The page is static: `docs/index.html`, `docs/app.js`, `docs/engine.js` (the simulation, shared with the tests and the report script), `docs/presets.js` (every default and its source) and `docs/data/*.json`. No build step, no framework, no external scripts.

## Results on the three presets (default inputs, `node scripts/report.mjs <city>`)

| City | Recommended | Days with a critical gap: today → new | Diesel L/day: today → new | $/month: today → lease | Plan ahead from month |
|---|---|---|---|---|---|
| Kano | 16 kW + 40 kWh | 4.94% → 0.08% | 23.2 → 0.13 | $1,275 → $808 | 7 |
| Abuja | 16 kW + 40 kWh | 4.94% → 0.30% | 23.2 → 0.46 | $1,275 → $826 | 7 |
| Lagos | 20 kW + 40 kWh | 4.94% → 0.22% | 23.2 → 0.62 | $1,275 → $928 | 10 |

The status quo is the same in all three cities. Today's set-up has no solar, so the weather plays no part: the gap comes from the generator failing to run, which is drawn the same way everywhere. Lagos needs more panels because it gets the least sun of the three (1,257 vs 1,573 kWh per kW per year in Kano).

Outage sweep for Kano (outage fixed every day):

| Outage | Design | Gap days (95% upper) | Diesel L/day today → new | $/month today → lease |
|---|---|---|---|---|
| 8 h | 12 kW + 30 kWh | 0.02% (0.11%) | 13.2 → 0.13 | $829 → $652 |
| 12 h | 12 kW + 40 kWh | 0.12% (0.26%) | 19.8 → 0.31 | $1,125 → $733 |
| 16 h | 16 kW + 40 kWh | 0.10% (0.23%) | 26.5 → 0.21 | $1,421 → $802 |
| 20 h | 16 kW + 40 kWh | 0.22% (0.39%) | 33.1 → 0.41 | $1,717 → $792 |

The longer the outages, the bigger the saving. At 20 h a day the lease costs less than half of today's diesel bill.

## Data sources and attribution

| Source | Used for | Access | Terms |
|---|---|---|---|
| [NLR PVWatts v8](https://developer.nlr.gov/docs/solar/pvwatts/v8/) (`developer.nlr.gov`, formerly NREL) | Hourly AC output of a 1 kW fixed, south-facing array (tilt = latitude, 14% system losses) for Kano, Abuja and Lagos. Weather file: NSRDB PSM V4 Meteosat Prime Meridian tmy-2022. Annual yield 1,573 / 1,431 / 1,257 kWh per kW. | `DEMO_KEY`, fetched once and cached in `docs/data/` | US national-lab service; credit "NLR PVWatts". The 14% loss figure is the value passed in, not a number from the docs. |
| [NASA POWER](https://power.larc.nasa.gov/docs/services/api/temporal/daily/) daily point API | All-sky surface shortwave irradiance (`ALLSKY_SFC_SW_DWN`, kWh/m²/day), 2001–2024, 8,766 days per city: the weather-day pool | No key, cached | Credit: "Data obtained from the NASA Langley Research Center (LaRC) POWER Project funded through the NASA Earth Science/Applied Science Program." I did not capture license text on the pages I fetched; check the POWER site before reuse. |
| [GlobalPetrolPrices.com](https://www.globalpetrolprices.com/Nigeria/diesel_prices/) | Diesel price default: USD 1.38/L (NGN 1,855.00/L), 26 Oct 2026 | Page fetched 31 Oct 2026 | Cited figure only |
| [HOMER Pro docs: fuel curve](https://homerenergy.com/products/pro/docs/latest/fuel_curve.html) | The straight-line generator fuel model (intercept coefficient × rated kW + slope × output). The coefficient values in the tool are examples. | Page fetched | Cited for the model form only |
| [IAS Global Energy Hackathon](https://hackathon.anneru.com/) | The 8–20 h outage range | — | — |

Open-Meteo is not used.

**Example values (replace with the facility's own):** every equipment wattage, quantity, duty and schedule; generator size (15 kW) and failure rate (5% of outages); fuel-curve coefficients (0.08 L/h per rated kW, 0.25 L/kWh); generator maintenance ($0.50 per run hour); battery round-trip efficiency (90%), usable share (90%) and reserve (30%); grid tariff ($0.15/kWh); installed prices (solar $900/kW, battery $350/kWh); discount rate (10%); lifetimes (20 and 10 years); lease terms (10% down, 18% a year, 48 months); reliability target (0.5%).

## Method

1. **Solar per hour.** I scale the daily energy for a pool day to the NASA irradiance for that date. The scaling uses a monthly yield factor (PVWatts kWh per kW ÷ mean NASA irradiance for that month), so the pool's long-run average matches PVWatts within 3% (tested). I spread that energy over the hours with the shape of the PVWatts typical-year day for the same day of year.
2. **Scenarios.** Each scenario is two consecutive real days: a warm-up day with the battery starting half full, and a scored day. Each day gets an outage block with length uniform on the user's range and start uniform on 0–23, wrapping midnight. Each day also draws whether the generator can run. All candidate designs see the same pre-drawn scenarios (common random numbers), so differences between designs are not sampling noise.
3. **Dispatch** is described under "What it does". The battery is a single energy bucket. Charge and discharge each lose √(round-trip efficiency). There is no power limit (the inverter is assumed sized to the load).
4. **Reliability metric.** A scored day fails if any hour leaves critical demand unmet. The failure share gets a Wilson 95% interval. The target applies to the **upper bound**, so zero failures in too few days cannot pass: clearing 0.5% needs at least 765 days.
5. **Cost.** Cost per day = solar and battery capital annualised with a capital recovery factor + fuel + generator maintenance + grid energy. The cheapest design meeting the target is re-scored on an independent seed before it is reported.
6. **Financing.** Standard amortising loan payment on (capital − down payment). Break-even is the first month cumulative lease-plan spending (down payment + payments + running cost) falls to or below cumulative status-quo spending.

Tests (`node --test`, 27 tests) cover:
- hand-checkable days: a sunny day with no outage burns zero diesel; a 20 h outage with an empty battery and no solar has diesel covering exactly the critical load, with the fuel matching the curve
- Wilson values against hand-computed numbers
- loan and annuity maths
- deterministic seeding
- outage blocks wrapping midnight
- monotonicity: more solar or battery never adds failures on the same days
- the search returns the cheapest feasible design, and a stricter target never picks a cheaper one
- the schema of every cached data file

## Honest limits

- **The equipment list, prices and loan terms are examples.** The tool's value is the method; a real sizing needs the facility's metered load and local quotes.
- **No multi-day weather persistence beyond two days.** Each scenario is two consecutive real days, so a cloudy week is under-represented. Kano's dry-season sun makes this mild, but Lagos in the rainy season would be worse.
- **Outages are one block a day** with uniform length and start. Real feeders drop several times a day and cluster by season. Feeder-level outage logs would replace this, if a utility shares them.
- **Generator failure is independent day to day.** Fuel shortages in Nigeria come in waves, which would cluster failures. The tool's answer to that risk is to size the battery to carry the critical load on its own.
- **Simple battery model.** No power limit, no ageing within the life, no temperature derating. Lead-acid would need a lower usable share.
- **The confidence interval covers simulation noise only,** not uncertainty in the inputs. That is why every input is editable and the outage sweep exists.
- **Diesel price moves fast.** The cited figure was up 102% in a year, so the savings will shift with it.

## 6–18-month rollout plan

| Months | Step |
|---|---|
| 0–3 | Pilot with 2–3 wards in Kano and Abuja through a state ministry of health or an NGO. Meter each ward's load for 4 weeks with clamp meters. Log outages and generator hours. Replace every example value with measured numbers. |
| 3–6 | Size each ward with the tool. Get two installer quotes. Arrange lease-to-own through a solar finance company or a development-bank facility, using the tool's monthly comparison as the credit memo. |
| 6–12 | Install (solar + battery systems of this size typically take days to weeks). Keep the generator as backup. Compare metered gap days and diesel litres against the tool's prediction. |
| 12–18 | Publish the predicted-vs-measured comparison. Add a multi-day weather bootstrap and real outage logs. Offer the tool to state primary-health-care boards for the next wave of facilities. |

## How it meets the IAS Global Energy Hackathon brief

The brief: "Send your project, demo video, and details before the deadline".

| Required part | Where it is | Status |
|---|---|---|
| Project | Live tool (GitHub Pages) + this repository | Built; live link at the top of this README |
| Demo video | Recorded from [DEMO-SCRIPT.md](DEMO-SCRIPT.md), ≤ 3 min | Shot list in DEMO-SCRIPT.md |
| Details | Project write-up fields (name, problem, solution, data, limits, rollout plan) | Drafted |
| Realistic in 6–18 months | [Rollout plan](#618-month-rollout-plan) below | ✓ |
| Pillars | Availability (24-hour power), Affordability (lease-to-own vs diesel), Access (free browser tool, no login) | ✓ |
| Track | Digital solutions, non-residential (hospitals) | ✓ |

## Tech stack

Plain HTML, CSS and JavaScript (ES modules, hand-written SVG charts), with no build step and no dependencies. Node 22's built-in test runner. A Python 3 standard-library fetch script. GitHub Pages hosting. Data from NLR PVWatts v8 and NASA POWER.

## License

MIT, see [LICENSE](LICENSE).
