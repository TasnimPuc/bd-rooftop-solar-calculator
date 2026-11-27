"""Fetch NASA POWER climatology (monthly GHI + 2 m air temperature) for all 64 BD districts.

Writes docs/data/climate.json, which the web page reads. Run by .github/workflows/climate.yml
(the page also falls back to a live POWER request for custom coordinates).

    python -m src.fetch_climate            # all districts
    python -m src.fetch_climate --only Dhaka Sylhet
"""
from __future__ import annotations

import argparse, json, time
from datetime import datetime, timezone
from pathlib import Path

import requests

ROOT = Path(__file__).resolve().parents[1]
GEO = ROOT / "docs/data/districts_geo.json"
OUT = ROOT / "docs/data/climate.json"
URL = "https://power.larc.nasa.gov/api/temporal/climatology/point"
MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"]
FILL = -998.0


def parse(js: dict) -> dict:
    """POWER JSON -> {"ghi": [12] kWh/m2/day, "t2m": [12] degC, "ghi_ann": float}."""
    par = js["properties"]["parameter"]
    units = (js.get("parameters") or {}).get("ALLSKY_SFC_SW_DWN", {}).get("units", "")
    f = 1 / 3.6 if "MJ" in units.upper() else 1.0

    def series(name, k=1.0):
        vals = [par[name][m] for m in MONTHS]
        if any(v is None or v <= FILL for v in vals):
            raise ValueError(f"fill value in {name}")
        return [round(v * k, 3) for v in vals]

    ghi = series("ALLSKY_SFC_SW_DWN", f)
    days = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
    return {"ghi": ghi, "t2m": series("T2M"),
            "ghi_ann": round(sum(g * d for g, d in zip(ghi, days)) / 365, 3)}


def fetch_point(lat: float, lon: float, session=None, retries: int = 3) -> dict:
    s = session or requests
    params = {"parameters": "ALLSKY_SFC_SW_DWN,T2M", "community": "RE",
              "latitude": f"{lat:.4f}", "longitude": f"{lon:.4f}", "format": "JSON"}
    for i in range(retries):
        try:
            r = s.get(URL, params=params, timeout=60)
            if r.status_code == 429 or r.status_code >= 500:
                raise requests.HTTPError(f"HTTP {r.status_code}")
            r.raise_for_status()
            return parse(r.json())
        except (requests.RequestException, ValueError):
            if i == retries - 1:
                raise
            time.sleep(5 * (i + 1))


def run(only=None, pause: float = 1.0, session=None) -> dict:
    geo = json.loads(GEO.read_text(encoding="utf-8"))["districts"]
    old = json.loads(OUT.read_text(encoding="utf-8")) if OUT.exists() else {}
    clim = dict(old.get("climate") or {})
    failed = []
    for d in geo:
        if only and d["name"] not in only:
            continue
        try:
            clim[d["name"]] = fetch_point(d["lat"], d["lon"], session)
            print(f"ok   {d['name']:<14} GHI {clim[d['name']]['ghi_ann']:.2f} kWh/m2/day")
        except Exception as e:  # keep going; old value (if any) is kept
            failed.append(d["name"]); print(f"FAIL {d['name']}: {e}")
        time.sleep(pause)
    out = {"source": "NASA POWER climatology (community=RE), ALLSKY_SFC_SW_DWN + T2M",
           "generated": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%MZ"),
           "climate": dict(sorted(clim.items()))}
    OUT.write_text(json.dumps(out, indent=1), encoding="utf-8")
    print(f"{len(clim)} districts in {OUT.name}; failed: {failed or 'none'}")
    if failed and len(failed) == len([d for d in geo if not only or d["name"] in only]):
        raise SystemExit(1)
    return out


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--only", nargs="*")
    ap.add_argument("--pause", type=float, default=1.0)
    a = ap.parse_args()
    run(a.only, a.pause)
