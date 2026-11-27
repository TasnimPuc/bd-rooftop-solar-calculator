# bd-rooftop-solar-calculator

![repo health](https://img.shields.io/endpoint?url=https://raw.githubusercontent.com/TasnimPuc/bd-rooftop-solar-calculator/main/.github/health/badge.json)

Rooftop solar calculator for all 64 districts of Bangladesh. It estimates system size, monthly generation, the bill under BD's telescopic residential tariff, net-metering credit and simple payback. The site is static (GitHub Pages) and the UI is in Bengali.

**Live:** `https://<user>.github.io/bd-rooftop-solar-calculator/`

## What it does
| Input | Output |
|---|---|
| District (or any lat/lon), usable roof m² or kWp, tilt | Monthly irradiance on the panel plane and monthly generation (kWh) |
| Monthly units (one average or 12 values), share used in daytime | Bill before and after solar (energy charge + 5% VAT) |
| Billing mode: net metering or self-consumption only | Export credit, annual savings, simple payback |

## Model
- **Climate:** NASA POWER monthly climatology (`ALLSKY_SFC_SW_DWN`, `T2M`, community `RE`), stored per district in `docs/data/climate.json`. For custom coordinates the page fetches the data live and caches it in the browser.
- **Irradiance on the panel:**
  - Klein (1977) monthly-mean days for the sun geometry.
  - Erbs et al. (1982) monthly diffuse fraction.
  - Liu–Jordan isotropic sky model.
  - Panels are south-facing; ground albedo is 0.2.
- **Energy:** `E = kWp × H_T × days × PR × (1 − 0.0035 × (T2M + 22 − 25))`, with PR 0.85 by default. Roof area is converted at 0.15 kWp/m².
- **Bill:** `docs/data/tariff.json`:
  - Lifeline rate up to 50 units, then telescopic slabs.
  - VAT 5%.
  - Demand charge and meter rent are not included.
- **Net metering:**
  - Each month, export is netted against import, and any surplus is carried forward as a kWh credit.
  - Credit left after 12 months is paid at the export rate. The default is Tk 10.50/kWh, the Net Metering Guidelines 2025 incentive for systems installed by 2027-02-28, paid until 2030-02-28.
- **Cost:** Tk 40,000/kWp by default. This is an assumption based on 2026 household examples; you can edit it in the UI.

These are estimates. Check eligibility and quotes with your distribution utility and installer.

## Repository layout
```
docs/                      GitHub Pages site
  index.html  app.js  style.css  charts.js
  solar.js                 irradiance + energy + bill model (also runs under Node tests)
  data/districts_geo.json  64 districts (nuhil/bangladesh-geocode, MIT)
  data/climate.json        built by climate.yml (NASA POWER)
  data/tariff.json         BD residential tariff, export rate, cost assumption
src/fetch_climate.py       NASA POWER fetcher (retries, keeps old values on failure)
tests/                     pytest (POWER mocked) + node --test (model, tariff)
climate.yml  ci.yml        → move to .github/workflows/
```

## Setup
1. Push the repo to GitHub, then move `climate.yml` and `ci.yml` into `.github/workflows/`.
2. **Settings → Actions → General → Workflow permissions:** select *Read and write*.
3. **Actions → climate → Run workflow.** This takes about 2 minutes and commits `docs/data/climate.json`.
4. **Settings → Pages:** deploy from branch `main`, folder `/docs`.
5. When the tariff changes, edit `docs/data/tariff.json`. No code change is needed.

Local run:
```bash
pip install -r requirements.txt pytest
python -m src.fetch_climate --only Dhaka Chattogram   # needs internet
python -m pytest -q && node --test tests/*.test.js
cd docs && python -m http.server 8000
```

## Data & licence
Code is MIT. Climate data: NASA Langley Research Center POWER Project. District coordinates: nuhil/bangladesh-geocode (MIT).
