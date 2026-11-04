// Federal funds profile + competitive intel from USAspending.gov (no key needed).
//  1) Federal obligations by Texas county (place of performance) for the window.
//  2) For major counties: sub-awards where the county government is the prime
//     recipient — i.e. vendors/sub-recipients doing federally funded work for the county.
// Usage: node scripts/fetch-usaspending.mjs [startDate=2 years ago] [endDate=today]
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const today = new Date();
const start = process.argv[2] || new Date(today.getFullYear() - 2, today.getMonth(), today.getDate()).toISOString().slice(0, 10);
const end = process.argv[3] || today.toISOString().slice(0, 10);
const API = 'https://api.usaspending.gov/api/v2';
const { counties } = JSON.parse(fs.readFileSync(path.join(root, 'data/counties.json'), 'utf8'));
const majors = counties.filter(c => c.major);

async function post(p, body) {
  const r = await fetch(API + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error(`${p} ${r.status} ${await r.text()}`);
  return r.json();
}

const geo = await post('/search/spending_by_geography/', {
  scope: 'place_of_performance', geo_layer: 'county',
  filters: { time_period: [{ start_date: start, end_date: end }], place_of_performance_locations: [{ country: 'USA', state: 'TX' }] },
});
const byFips = {};
for (const g of geo.results || []) {
  if (!g.shape_code?.startsWith('48')) continue;
  byFips[g.shape_code] = { amount: g.aggregated_amount, perCapita: g.per_capita, window: `${start} → ${end}` };
}

const subawards = {};
for (const c of majors) {
  const rows = [];
  for (const codes of [['02', '03', '04', '05'], ['A', 'B', 'C', 'D']]) {
    try {
      const j = await post('/search/spending_by_award/', {
        subawards: true, limit: 50, page: 1, sort: 'Sub-Award Amount', order: 'desc',
        filters: { award_type_codes: codes, time_period: [{ start_date: start, end_date: end }], recipient_search_text: [`${c.name} County`] },
        fields: ['Sub-Award ID', 'Sub-Awardee Name', 'Sub-Award Date', 'Sub-Award Amount', 'Sub-Award Description', 'Prime Recipient Name'],
      });
      for (const r of j.results || []) {
        if (!new RegExp(`${c.name}\\s+county`, 'i').test(r['Prime Recipient Name'] || '')) continue;
        rows.push({ name: r['Sub-Awardee Name'], desc: (r['Sub-Award Description'] || '').slice(0, 160), date: r['Sub-Award Date'], amount: r['Sub-Award Amount'], prime: r['Prime Recipient Name'] });
      }
    } catch (e) { console.warn(c.name, e.message); }
    await new Promise(r => setTimeout(r, 400));
  }
  subawards[c.fips] = rows.sort((a, b) => b.amount - a.amount).slice(0, 40);
  console.log(`${c.name}: ${subawards[c.fips].length} sub-awards`);
}

fs.writeFileSync(path.join(root, 'data/federal.json'), JSON.stringify({ source: 'USAspending.gov API v2', window: { start, end }, updated: new Date().toISOString(), byFips, subawards }));
console.log(`counties with obligations: ${Object.keys(byFips).length}`);
