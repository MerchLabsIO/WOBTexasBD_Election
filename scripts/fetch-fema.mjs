// Pulls every Texas disaster declaration from OpenFEMA and writes data/disasters.json
// keyed by county FIPS. Usage: node scripts/fetch-fema.mjs [sinceYear=2000]
import fs from 'node:fs';
import path from 'node:path';

const since = process.argv[2] || '2000';
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const base = 'https://www.fema.gov/api/open/v2/DisasterDeclarationsSummaries';
const select = 'disasterNumber,declarationType,declarationDate,incidentType,declarationTitle,fipsStateCode,fipsCountyCode,designatedArea';
const filter = `state eq 'TX' and declarationDate ge '${since}-01-01T00:00:00.000Z'`;

const all = [];
for (let skip = 0; ; skip += 1000) {
  const url = `${base}?$filter=${encodeURIComponent(filter)}&$select=${select}&$top=1000&$skip=${skip}&$orderby=declarationDate desc`;
  const r = await fetch(url);
  if (!r.ok) throw new Error('OpenFEMA ' + r.status);
  const j = await r.json();
  const rows = j.DisasterDeclarationsSummaries || [];
  all.push(...rows);
  if (rows.length < 1000) break;
}

const byFips = {};
for (const d of all) {
  if (!d.fipsCountyCode || d.fipsCountyCode === '000') continue; // statewide rows
  const fips = d.fipsStateCode + d.fipsCountyCode;
  const list = (byFips[fips] ||= []);
  if (list.some(x => x.dr === d.disasterNumber)) continue;
  list.push({ dr: d.disasterNumber, kind: d.declarationType, year: +d.declarationDate.slice(0, 4), date: d.declarationDate.slice(0, 10), title: d.declarationTitle, type: d.incidentType });
}
Object.values(byFips).forEach(l => l.sort((a, b) => b.date.localeCompare(a.date)));
fs.writeFileSync(path.join(root, 'data/disasters.json'), JSON.stringify({ source: 'OpenFEMA DisasterDeclarationsSummaries v2', since, updated: new Date().toISOString(), byFips }));
console.log(`declarations: ${all.length}; counties: ${Object.keys(byFips).length}`);
