// Demographics for all 254 counties from the Census ACS 5-year API.
// Usage: CENSUS_API_KEY=xxxx node scripts/fetch-acs.mjs [vintage=2024]
// (A key is free at https://api.census.gov/data/key_signup.html; small volumes work without one.)
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const vars = {
  B01003_001E: 'pop', B19013_001E: 'medianHHIncome', B03002_001E: 'raceTotal', B03002_003E: 'whiteNH', B03002_004E: 'blackNH',
  B03002_006E: 'asianNH', B03002_012E: 'hispanic', B17001_001E: 'povUniverse', B17001_002E: 'poverty', B25077_001E: 'medianHomeValue',
};
async function load(year) {
  const key = process.env.CENSUS_API_KEY ? `&key=${process.env.CENSUS_API_KEY}` : '';
  const r = await fetch(`https://api.census.gov/data/${year}/acs/acs5?get=NAME,${Object.keys(vars).join(',')}&for=county:*&in=state:48${key}`);
  if (!r.ok) throw new Error(`ACS ${year}: ${r.status}`);
  return r.json();
}
let year = +(process.argv[2] || 2024), rows;
for (; year >= 2021; year--) { try { rows = await load(year); break; } catch (e) { console.warn(e.message); } }
if (!rows) process.exit(1);
const [head, ...data] = rows;
const pct = (a, b) => b ? Math.round(1000 * a / b) / 10 : null;
const byFips = {};
for (const row of data) {
  const o = {}; head.forEach((h, i) => { if (vars[h]) o[vars[h]] = +row[i]; });
  const fips = row[head.indexOf('state')] + row[head.indexOf('county')];
  byFips[fips] = {
    pop: o.pop, medianHHIncome: o.medianHHIncome, medianHomeValue: o.medianHomeValue,
    pctHispanic: pct(o.hispanic, o.raceTotal), pctWhiteNH: pct(o.whiteNH, o.raceTotal), pctBlackNH: pct(o.blackNH, o.raceTotal), pctAsianNH: pct(o.asianNH, o.raceTotal),
    pctPoverty: pct(o.poverty, o.povUniverse),
  };
}
fs.writeFileSync(path.join(root, 'data/demographics.json'), JSON.stringify({ source: 'Census ACS 5-year', vintage: `${year - 4}–${year}`, updated: new Date().toISOString(), byFips }));
console.log(`ACS ${year}: ${Object.keys(byFips).length} counties`);
