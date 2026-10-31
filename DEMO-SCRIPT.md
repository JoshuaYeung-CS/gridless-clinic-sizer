# Demo script (target 2:50, cap 3:00)

Record the live page (https://joshuayeung-cs.github.io/gridless-clinic-sizer/) in a desktop browser window about 1440 px wide, default inputs, light mode. The page runs the Kano preset on load (about 1 second). Every number below is what the page shows with the default inputs and seed 20261101. If any input was changed, click **Reset to example values** first.

| Time | On screen | Say (read aloud) |
|---|---|---|
| 0:00–0:15 | Top of the page, header text visible | "Nigerian hospitals lose grid power for 8 to 20 hours a day. Wards bridge that with diesel, and when the fuel runs out or the generator won't start, the oxygen concentrators and incubators go dark. Gridless Clinic Sizer sizes solar and batteries so that doesn't happen, and shows whether the hospital can afford it." |
| 0:15–0:45 | Point at the four headline tiles, left to right | "This is a 20-bed ward in Kano with grid outages of 8 to 20 hours a day. Today it has a critical power gap on **4.9%** of days, about 18 days a year. That is when the generator can't run. With **16 kilowatts of solar and 40 kilowatt-hours of battery**, that drops to **0.08%**, with a 95% confidence interval of **0.03 to 0.21%**. Diesel falls from **23.2 to 0.13 litres a day**." |
| 0:45–1:05 | Scroll slightly; point at the "Recommended design" card and its note | "Those numbers come from 5,000 simulated days built from 24 years of NASA satellite weather and PVWatts solar output. The search picks the cheapest design whose upper confidence bound meets a 0.5% target, then re-checks it on fresh days. A cheaper **12 kW** design passed the search but failed the fresh check, **19 failures in 5,000 days**, so the tool rejected it." |
| 1:05–1:25 | Reliability map: hover the ★ cell (16 kW, 40 kWh) so the tooltip shows, then move across a few dark cells | "Each cell is one design scored on the same simulated days. Darker means more days with a gap. Outlined cells meet the target; the star is the cheapest that also passed the fresh check." |
| 1:25–1:55 | **Click the cell at 8 kW solar, 20 kWh battery.** Then tick **Generator fails today (no fuel)** under the hourly chart | "Take a smaller system: 8 kW and 20 kWh. It has a gap on **3.72%** of days. Here's an outage day from 4 pm to 6 am, and now the generator fails. Red marks: the battery runs out overnight and **15.06 kWh** of critical load goes unserved." |
| 1:55–2:10 | **Click the ★ cell (16 kW, 40 kWh)**, leave "Generator fails today" ticked | "With the recommended system, the same night with no generator: critical gap **0.00 kWh**. Solar and battery carry the ward on their own." Untick the box. |
| 2:10–2:25 | Click **Run outage sweep**; wait for the table (about 3 seconds) | "If outages are 8 hours a day, a smaller system is enough: **12 kW and 30 kWh**. At 20 hours a day it's **16 and 40**, and today's bill there is **$1,717** a month against **$792** on the lease." |
| 2:25–2:45 | Financing card: the three boxes, then the cumulative chart's "ahead from month 7" line | "The money: today the ward spends **$1,275 a month** on diesel and grid. A lease-to-own plan costs **$808** a month including the payment, and the hospital is ahead from **month 7**. After the 4-year lease, it pays **$57** a month and owns the system." |
| 2:45–2:58 | Scroll the left panel; point at a yellow "example — replace" tag and a green "cited" tag | "Every input is tagged cited or example, and a facility replaces the examples with its own numbers. Next step is a metered pilot in two or three wards, which fits inside six months. It's free, it runs in the browser, and there's no login." |

## Recording notes

- Hide bookmarks and extensions. Zoom the browser to 100%.
- If the tooltip covers a number you're reading, move the mouse off the chart first.
- Keep it under 3:00. If you run long, cut the 1:05–1:25 hover row.
- The repo's `docs/img/` screenshots show the exact expected screens.
