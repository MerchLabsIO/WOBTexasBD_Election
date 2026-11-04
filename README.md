# Witt O’Brien’s — Texas County Election Hub (prelim v0.3)

Election hub for **Texas counties and cities only**. All 254 counties are laid out as a periodic table — atomic number = population rank, symbol = county — with the **County Judge** as the principal executive tracked on every tile. Ten major counties get full intelligence profiles.

Branded to match the WOB 2026 Election & Transition Intelligence Hub (charcoal header with lime rule, Tahoma, WOB party/status palette; tokens at the top of `assets/styles.css`, logo at `assets/wob-logo.png`).

Static site, no framework, no build step. Deploys to Netlify as-is.

## Run locally

```bash
npm install          # only needed for the TAC scraper (cheerio)
npm run dev          # http://localhost:5173
```

Must be served over HTTP (the app fetches `/data/*.json`); opening `index.html` from disk won't load data.

## Deploy

1. Push this folder to the new repo.
2. Netlify → *Add new site → Import from Git* → pick the repo. Publish directory `.`, no build command (already in `netlify.toml`).
3. In GitHub → *Settings → Actions → General* → allow **Read and write** workflow permissions (the refresh job commits data).
4. Optional: add a `CENSUS_API_KEY` repo secret.
5. *Actions → Refresh data → Run workflow* to populate everything the first time.

## Views

| Route | What it shows |
|---|---|
| `#/` | Periodic table of 254 counties. Color by region, population, judge party, 2026 Judge race (flip / held / open / unopposed / pending), or 2026 Commissioner races. Hover = key panel; click = county page. |
| `#/map` | Same coloring as a county choropleth. |
| `#/results` | 2026 County Judge + Commissioners Court results for all counties: counties posted, flips, unopposed/pending counts, filter by race type, status, county or candidate. |
| `#/cities` | Major cities (over 200K, 2020 Census — 15 cities). Each city page shows the mayor plus the Judge and Commissioner races in every county the city sits in. |
| `#/county/<slug>` | County page: Overview · Election · Priorities* · Disasters · Federal funds · Demographics · Competitive intel. (*major counties) |
| `#/sources` | Which datasets are loaded and where each comes from. |

Major counties (`data/major-counties.json`): Harris, Dallas, Tarrant, Bexar, Travis, Collin, Denton, Fort Bend, Hidalgo, El Paso. Add a FIPS there and a block in `data/profiles.json` to promote another county, then `npm run build:base`.

## Data pipelines

| Data | Script | Source | Output |
|---|---|---|---|
| Counties, population, symbols, regions, map shapes | `build-base.mjs` | Census county estimates CSV + county GeoJSON (in `raw/`) | `data/counties.json`, `data/tx-counties.geo.json` |
| Election results, all counties, one POST per county | `fetch-tac-results.mjs` (`import-tac-snapshot.mjs` for browser captures) | [TAC CIP General Election Results (unofficial)](https://imis.county.org/imis/CountyInformationProgram/TACMember/Elections/General_Election_Results.aspx) | `data/results/2026-general.json` |
| Disaster declarations | `fetch-fema.mjs` | OpenFEMA `DisasterDeclarationsSummaries` v2 | `data/disasters.json` |
| Federal obligations by county + sub-awards to vendors | `fetch-usaspending.mjs` | USAspending.gov API v2 | `data/federal.json` |
| Demographics | `fetch-acs.mjs` | Census ACS 5-year | `data/demographics.json` |
| County procurement (who has contracts) | `build-intel.mjs` | `data/intel/contracts.csv` you maintain from purchasing portals / court orders | `data/intel/contracts.json` |

Pipeline outputs override the seed values in `profiles.json` automatically.

## What's real vs. seeded in this build — read before publishing

- **Counties, population, area, map**: generated from real source files.
- **2026 results** (`data/results/2026-general.json`) are a real TAC snapshot captured 2026-11-04 11:40 ET: County Judge and all County Commissioner races, 852 candidate rows. 239 of 254 counties had posted; 71 had vote counts (the rest show candidates with zero votes, displayed as "count pending" unless unopposed). Not yet posted: El Paso, Maverick, Rusk, Hale, Gaines, Karnes, Trinity, Madison, Stephens, Dimmit, Martin, Kinney, Schleicher, Throckmorton, Edwards. For Bexar (no counts posted yet) the site falls back to the reported Nirenberg victory and labels it "reported".
- **Flip detection** compares the winner to the incumbent on the ballot ("I" candidate type). Open seats are shown as "Open seat" because TAC doesn't carry the previous holder's party.
- **Profiles** tag every item `reported` (from cited coverage) or `verify` (seed from prior knowledge: ARPA SLFRF amounts, disaster DR numbers, some priorities, incumbents for Travis/Collin/Denton/Hidalgo/El Paso). Confirm `verify` items before the site goes public.
- **Competitive intel** starts nearly empty on purpose (one reported item: Harris County's Flock camera contract). Sub-awards fill from USAspending; county-level procurement needs the CSV.
- **TAC scraper** matches the live page (verified 2026-11-04): it's an SSRS ReportViewer with year + county dropdowns and a Refresh button, no login and no auto-postback, so the script POSTs once per county (3 at a time, 250 ms apart) and parses the `Race:` blocks. It captures every county office; the site surfaces Judge and Commissioners first and lists other offices on each county's Election tab.
- **Regions** are approximated from county centroids (labelled "approx."). Swap in Comptroller economic regions or COG regions when you have the crosswalk.
- **City mayors / government form** are seed values flagged `verify`. City elections (mostly May) aren't in TAC; add them per city.

## Next steps

1. Let the Action re-scrape TAC every 3 hours through canvass (counts are still coming in).
2. Verify the `verify` items in `data/profiles.json`.
3. Start the procurement CSV for the ten major counties (last 24 months of Commissioners Court awards).
4. Add Comptroller region crosswalk, commissioners-court composition, and city-level council data.
