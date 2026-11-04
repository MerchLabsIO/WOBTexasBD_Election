// Converts a pipe-delimited TAC snapshot (county|race|candidate|party|type|votes; race = J or C<n>)
// into data/results/2026-general.json. Used to seed the site from a browser capture;
// the full scraper (fetch-tac-results.mjs) replaces it on the next scheduled run.
// Usage: node scripts/import-tac-snapshot.mjs raw/tac-2026-judge-commish.psv "2026-11-04T11:40:00-05:00"
import fs from 'node:fs';
import path from 'node:path';
import { titleCase, scoreRaces } from './lib-results.mjs';

const [src, capturedAt = new Date().toISOString()] = process.argv.slice(2);
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const { counties } = JSON.parse(fs.readFileSync(path.join(root, 'data/counties.json'), 'utf8'));
const norm = s => s.toLowerCase().replace(/[^a-z]/g, '');
const fipsByName = Object.fromEntries(counties.map(c => [norm(c.name), c.fips]));

const rows = [];
const unmatched = new Set();
for (const line of fs.readFileSync(src, 'utf8').split(/\r?\n/)) {
  if (!line.trim()) continue;
  const [county, race, cand, party, type, votes] = line.split('|');
  const fips = fipsByName[norm(county)];
  if (!fips) { unmatched.add(county); continue; }
  const office = race === 'J' ? 'County Judge' : `County Commissioner Pct. ${race.slice(1)}`;
  rows.push({ fips, office, candidate: titleCase(cand), party, type, votes: +votes });
}
scoreRaces(rows);

const reporting = new Set(rows.map(r => r.fips));
const counted = new Set(rows.filter(r => r.votes > 0).map(r => r.fips));
const notPosted = counties.filter(c => !reporting.has(c.fips)).map(c => c.name);
const out = {
  _meta: {
    election: '2026 General',
    source: 'TAC County Information Program — General Election Results by County (Unofficial). Snapshot of County Judge and County Commissioner races.',
    sourceUrl: 'https://imis.county.org/imis/CountyInformationProgram/TACMember/Elections/General_Election_Results.aspx',
    updated: capturedAt,
    scope: 'County Judge + County Commissioner (snapshot). Full scraper adds all county offices.',
    countiesPosted: reporting.size, countiesWithVotes: counted.size, notPosted,
  },
  rows,
};
fs.writeFileSync(path.join(root, 'data/results/2026-general.json'), JSON.stringify(out));
console.log(`rows ${rows.length} · posted ${reporting.size} · with votes ${counted.size} · not posted ${notPosted.length}`, unmatched.size ? [...unmatched] : '');
