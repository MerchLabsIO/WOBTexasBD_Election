// Builds data/counties.json and data/tx-counties.geo.json from raw inputs.
// Usage: node scripts/build-base.mjs raw/pop.csv raw/us-counties.geo.json
// Inputs: county population CSV (County,State,"FIPS Code",Population,Area,Density)
//         US county GeoJSON keyed by 5-digit FIPS (plotly/datasets geojson-counties-fips.json)
import fs from 'node:fs';
import path from 'node:path';

const [popPath = 'raw/pop.csv', geoPath = 'raw/us-counties.geo.json'] = process.argv.slice(2);
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');

function parseCSVLine(line) {
  const out = []; let cur = ''; let q = false;
  for (const ch of line) {
    if (ch === '"') q = !q;
    else if (ch === ',' && !q) { out.push(cur); cur = ''; }
    else cur += ch;
  }
  out.push(cur);
  return out;
}

const rows = fs.readFileSync(popPath, 'utf8').trim().split(/\r?\n/).slice(1).map(parseCSVLine);
const tx = rows.filter(r => r[1] === 'Texas').map(r => ({
  fips: r[2].padStart(5, '0'),
  name: r[0].replace(/ County$/, ''),
  population: +r[3],
  areaSqMi: +r[4],
  density: +r[5],
}));

// ---- geometry: filter to Texas, round coordinates, compute centroids ----
const geo = JSON.parse(fs.readFileSync(geoPath, 'utf8'));
const round = c => Array.isArray(c[0]) ? c.map(round) : [Math.round(c[0] * 1000) / 1000, Math.round(c[1] * 1000) / 1000];
const txFeatures = geo.features.filter(f => String(f.id).startsWith('48')).map(f => ({
  type: 'Feature', id: f.id,
  properties: { name: f.properties.NAME },
  geometry: { type: f.geometry.type, coordinates: round(f.geometry.coordinates) },
}));
const centroid = {};
for (const f of txFeatures) {
  let sx = 0, sy = 0, n = 0;
  const walk = c => { if (typeof c[0] === 'number') { sx += c[0]; sy += c[1]; n++; } else c.forEach(walk); };
  walk(f.geometry.coordinates);
  centroid[f.id] = [sx / n, sy / n];
}

// Approximate zones from centroid. Labelled "approx." in the UI; swap for Comptroller regions later.
function zone([lon, lat]) {
  if (lat >= 34.3) return 'Panhandle';
  if (lon <= -102.2) return 'Far West';
  if (lat <= 27.9) return 'South Texas & Valley';
  if (lon <= -100.0) return 'West Texas';
  if (lon >= -95.9 && lat >= 30.5) return 'East Texas';
  if (lon >= -96.6 && lat < 30.5) return 'Gulf Coast';
  if (lat >= 32.0 && lon > -98.4) return 'North Texas';
  if (lat < 29.2) return 'Coastal Bend & South';
  return 'Central Texas';
}

// ---- chemistry-style symbols, assigned in population order ----
tx.sort((a, b) => b.population - a.population);
const used = new Set();
function symbol(name) {
  const words = name.replace(/[^A-Za-z ]/g, '').split(' ').filter(Boolean);
  const cands = [];
  if (words.length > 1) cands.push(words[0][0] + words[1][0].toLowerCase());
  const letters = words.join('').toLowerCase();
  for (let i = 1; i < letters.length; i++) cands.push(letters[0].toUpperCase() + letters[i]);
  for (let i = 1; i < letters.length; i++) for (let j = i + 1; j < letters.length; j++) cands.push(letters[0].toUpperCase() + letters[i] + letters[j]);
  for (const c of cands) if (!used.has(c)) { used.add(c); return c; }
  throw new Error('No symbol for ' + name);
}

const majors = new Set(JSON.parse(fs.readFileSync(path.join(root, 'data/major-counties.json'), 'utf8')));
const counties = tx.map((c, i) => ({
  rank: i + 1,
  ...c,
  slug: c.name.toLowerCase().replace(/[^a-z]+/g, '-'),
  symbol: symbol(c.name),
  zone: zone(centroid[c.fips] || [-99, 31]),
  centroid: (centroid[c.fips] || []).map(v => Math.round(v * 1000) / 1000),
  major: majors.has(c.fips),
}));

fs.writeFileSync(path.join(root, 'data/counties.json'), JSON.stringify({ generated: new Date().toISOString(), source: path.basename(popPath), counties }, null, 0));
fs.writeFileSync(path.join(root, 'data/tx-counties.geo.json'), JSON.stringify({ type: 'FeatureCollection', features: txFeatures }));
console.log(`counties: ${counties.length}, features: ${txFeatures.length}`);
const z = {}; counties.forEach(c => z[c.zone] = (z[c.zone] || 0) + 1); console.log(z);
