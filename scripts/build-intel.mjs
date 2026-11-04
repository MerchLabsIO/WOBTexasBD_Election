// Converts the hand-maintained procurement log (data/intel/contracts.csv) into
// data/intel/contracts.json for the site. Only rows with start/end within the last
// two years (or still active) are kept unless --all is passed.
// Columns: county_fips,vendor,description,amount,start,end,court_order,source_url,notes
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const src = path.join(root, 'data/intel/contracts.csv');
const keepAll = process.argv.includes('--all');
const lines = fs.readFileSync(src, 'utf8').split(/\r?\n/).filter(l => l.trim() && !l.startsWith('#'));
const parse = line => { const out = []; let cur = '', q = false; for (const ch of line) { if (ch === '"') q = !q; else if (ch === ',' && !q) { out.push(cur); cur = ''; } else cur += ch; } out.push(cur); return out.map(s => s.trim()); };
const [head, ...rows] = lines.map(parse);
const cutoff = new Date(); cutoff.setFullYear(cutoff.getFullYear() - 2);
const out = rows.map(r => Object.fromEntries(head.map((h, i) => [h, r[i] ?? '']))).map(r => ({ ...r, county_fips: r.county_fips.padStart(5, '0'), amount: r.amount ? Number(r.amount.replace(/[$,]/g, '')) : null }))
  .filter(r => keepAll || !r.end || new Date(r.end) >= cutoff || (r.start && new Date(r.start) >= cutoff));
fs.writeFileSync(path.join(root, 'data/intel/contracts.json'), JSON.stringify({ updated: new Date().toISOString(), rows: out }, null, 1));
console.log(`intel rows: ${out.length}`);
