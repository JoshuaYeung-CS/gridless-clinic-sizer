#!/usr/bin/env python3
"""Fetch and cache the solar data the sizer runs on.

For each preset city this writes docs/data/<city>.json with:
  - PVWatts v8 hourly AC output for a 1 kW fixed array (8,760 values, Typical Meteorological Year)
  - NASA POWER daily all-sky surface shortwave irradiance (kWh/m2/day) for 2001-2024

Standard library only. PVWatts runs on DEMO_KEY (30 requests/hour, 50/day per IP), so each city
is fetched once and the cache is reused; pass --force to refetch. Set NLR_API_KEY to use your own
key instead of DEMO_KEY.

    python3 scripts/fetch_data.py            # fetch only what is missing
    python3 scripts/fetch_data.py --force    # refetch everything (3 PVWatts calls)
"""
from __future__ import annotations

import argparse
import datetime as dt
import gzip
import http.client
import json
import os
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "docs" / "data"

CITIES = {
    "kano": {"name": "Kano", "lat": 12.00, "lon": 8.52},
    "abuja": {"name": "Abuja", "lat": 9.06, "lon": 7.49},
    "lagos": {"name": "Lagos", "lat": 6.52, "lon": 3.38},
}

PVWATTS_URL = "https://developer.nlr.gov/api/pvwatts/v8.json"
POWER_URL = "https://power.larc.nasa.gov/api/temporal/daily/point"
POWER_START, POWER_END = "20010101", "20241231"


def get_json(url: str, params: dict, tries: int = 2) -> dict:
    """GET a JSON document (gzip-compressed on the wire), retrying once on a cut connection."""
    full = url + "?" + urllib.parse.urlencode(params)
    req = urllib.request.Request(full, headers={"User-Agent": "gridless-clinic-sizer/1.0",
                                                "Accept-Encoding": "gzip"})
    for attempt in range(1, tries + 1):
        try:
            with urllib.request.urlopen(req, timeout=180) as r:
                body = r.read()
                if r.headers.get("Content-Encoding") == "gzip":
                    body = gzip.decompress(body)
                return json.loads(body)
        except (http.client.IncompleteRead, ConnectionError) as e:
            if attempt == tries:
                raise
            print(f"  connection cut ({type(e).__name__}), retrying in 20 s", flush=True)
            time.sleep(20)
    raise AssertionError("unreachable")


def fetch_pvwatts(lat: float, lon: float) -> dict:
    params = {
        "api_key": os.environ.get("NLR_API_KEY", "DEMO_KEY"),
        "lat": lat,
        "lon": lon,
        "system_capacity": 1,   # 1 kW DC, so the output scales linearly with array size
        "module_type": 0,       # standard
        "losses": 14,           # PVWatts default system losses (%)
        "array_type": 0,        # fixed, open rack
        "tilt": round(abs(lat)),
        "azimuth": 180,         # facing south (northern hemisphere)
        "timeframe": "hourly",
        "radius": 0,            # nearest weather station regardless of distance
    }
    d = get_json(PVWATTS_URL, params)
    if d.get("errors"):
        raise RuntimeError(f"PVWatts error: {d['errors']}")
    ac = d["outputs"]["ac"]
    if len(ac) != 8760:
        raise RuntimeError(f"expected 8760 hourly values, got {len(ac)}")
    safe_params = {k: v for k, v in params.items() if k != "api_key"}
    return {
        "source": "NLR PVWatts v8, " + PVWATTS_URL,
        "params": safe_params,
        "station_info": d.get("station_info", {}),
        "version": d.get("version"),
        "ac_annual_kwh_per_kw": round(d["outputs"]["ac_annual"], 1),
        "solrad_monthly": [round(x, 3) for x in d["outputs"]["solrad_monthly"]],
        # Wac per kW -> kWh per kW per hour, 3 decimals
        "hourly_kwh_per_kw": [round(max(0.0, x) / 1000.0, 3) for x in ac],
    }


def fetch_power(lat: float, lon: float) -> dict:
    params = {
        "parameters": "ALLSKY_SFC_SW_DWN",
        "community": "RE",
        "longitude": lon,
        "latitude": lat,
        "start": POWER_START,
        "end": POWER_END,
        "format": "JSON",
    }
    d = get_json(POWER_URL, params)
    series = d["properties"]["parameter"]["ALLSKY_SFC_SW_DWN"]
    fill = d.get("header", {}).get("fill_value", -999.0)
    days = []
    for k in sorted(series):
        v = series[k]
        if v is None or v == fill or v < 0:
            continue
        days.append([int(k), round(v, 2)])
    return {
        "source": "NASA POWER daily point API, " + POWER_URL,
        "params": params,
        "units": "kWh/m2/day",
        "days": days,  # [yyyymmdd, all-sky surface shortwave irradiance]
    }


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--force", action="store_true", help="refetch even if the cache exists")
    args = ap.parse_args()
    OUT.mkdir(parents=True, exist_ok=True)
    index = []
    for key, c in CITIES.items():
        path = OUT / f"{key}.json"
        if path.exists() and not args.force:
            print(f"{key}: cached, skipping ({path.name})")
        else:
            print(f"{key}: fetching PVWatts hourly ...", flush=True)
            pv = fetch_pvwatts(c["lat"], c["lon"])
            print(f"{key}: fetching NASA POWER daily ...", flush=True)
            power = fetch_power(c["lat"], c["lon"])
            doc = {
                "schema": 1,
                "city": c["name"],
                "lat": c["lat"],
                "lon": c["lon"],
                "fetched": dt.date.today().isoformat(),
                "pvwatts": pv,
                "nasa_power": power,
            }
            path.write_text(json.dumps(doc, separators=(",", ":")))
            print(f"{key}: wrote {path.name} ({path.stat().st_size // 1024} KB), "
                  f"{pv['ac_annual_kwh_per_kw']} kWh/kW/yr, {len(power['days'])} NASA days")
        index.append({"key": key, "city": c["name"], "lat": c["lat"], "lon": c["lon"],
                      "file": f"data/{key}.json"})
    (OUT / "index.json").write_text(json.dumps({"schema": 1, "cities": index}, indent=1))
    return 0


if __name__ == "__main__":
    sys.exit(main())
