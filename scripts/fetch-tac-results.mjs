// Scrapes the Texas Association of Counties (TAC) County Information Program
// "General Election Results by County (Unofficial)" report, one county at a time,
// and writes data/results/<year>-general.json.
//
// Usage: node scripts/fetch-tac-results.mjs [year=2026] [--only=County Judge,County Commissioner]
//        DEBUG=1 node scripts/fetch-tac-results.mjs     (saves raw HTML for the first counties to raw/)
//
// Page structure (verified 2026-11-04): an iMIS / SSRS ReportViewer page. No login.
//   - <select> Input0 = year (2026, 2024, 2022, 2020)
//   - <select> Input1 = county (254 options, value = TAC county code, text "Anderson County")
//   - submit button ParamSheet1$SubmitButton ("Refresh") — dropdowns do NOT auto-postback
// The rendered report is a table of rows:
//   "Race: County Judge" → header "Candidate | Party | Candidate Type | Election Votes | Percent"
//   → candidate rows → "Race Total: n"
// Each county requires its own POST carrying the page's form state (viewstate etc.).
import fs from 'node:fs';
import path from 'node:path';
import * as cheerio from 'cheerio';
import { titleCase, scoreRaces } from './lib-results.mjs';

const URL_ = 'https://imis.county.org/imis/CountyInformationProgram/TACMember/Elections/General_Election_Results.aspx';
const args = process.argv.slice(2);
const YEAR = args.find(a => /^\d{4}$/.test(a)) || '2026';
const ONLY = (args.find(a => a.startsWith('--only=')) || '').slice(7).split(',').filter(Boolean);
const DEBUG = !!process.env.DEBUG;
const CONCURRENCY = 3;
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const counties = JSON.parse(fs.readFileSync(path.join(root, 'data/counties.json'), 'utf8')).counties;
const norm = s => String(s).toLowerCase().replace(/\bcounty\b/g, '').replace(/[^a-z]/g, '');
const fipsByName = Object.fromEntries(counties.map(c => [norm(c.name), c.fips]));

let cookie = '';
async function http(method, body) {
  const res = await fetch(URL_, {
    method,
    headers: {
      'User-Agent': 'Mozilla/5.0 (compatible; tx-county-hub/0.2)',
      ...(cookie ? { Cookie: cookie } : {}),
      ...(body ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}),
    },
    body: body ? new URLSearchParams(body).toString() : undefined,
  });
  const set = res.headers.getSetCookie?.() || [];
  if (set.length) {
    const jar = Object.fromEntries(cookie.split('; ').filter(Boolean).map(c => c.split(/=(.*)/s).slice(0, 2)));
    set.forEach(s => { const [k, v] = s.split(';')[0].split(/=(.*)/s); jar[k] = v; });
    cookie = Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ');
  }
  if (!res.ok) throw new Error(`${method} ${res.status}`);
  return res.text();
}

// Serialize the form the way a browser would (inputs + selects + textareas, no buttons).
function formState($) {
  const st = {};
  $('form input').each((_, el) => {
    const t = ($(el).attr('type') || 'text').toLowerCase(), n = $(el).attr('name');
    if (!n || ['submit', 'button', 'image', 'reset', 'file'].includes(t)) return;
    if ((t === 'checkbox' || t === 'radio') && $(el).attr('checked') === undefined) return;
    st[n] = $(el).attr('value') ?? (t === 'checkbox' ? 'on' : '');
  });
  $('form textarea').each((_, el) => { const n = $(el).attr('name'); if (n) st[n] = $(el).text(); });
  $('form select').each((_, el) => {
    const n = $(el).attr('name'); if (!n) return;
    const sel = $(el).find('option[selected]').first();
    st[n] = (sel.length ? sel : $(el).find('option').first()).attr('value') ?? '';
  });
  return st;
}

function controls($) {
  const yearSel = $('select[name$="Input0$ctl00"]').attr('name') || $('select').eq(0).attr('name');
  const countySel = $('select[name$="Input1$ctl00"]').attr('name') || $('select').eq(1).attr('name');
  const submit = $('input[type=submit][name$="SubmitButton"]');
  const counties = $(`select[name="${countySel}"] option`).map((_, o) => ({ v: $(o).attr('value'), t: $(o).text().trim() })).get();
  return { yearSel, countySel, submit: { [submit.attr('name')]: submit.attr('value') || 'Refresh' }, counties };
}

function parseReport(html, fips) {
  const $ = cheerio.load(html);
  const rows = [];
  let race = null;
  $('tr').each((_, tr) => {
    if ($(tr).find('table').length) return; // only leaf rows
    const cells = $(tr).children('td,th').map((_, c) => $(c).text().replace(/\s+/g, ' ').trim()).get().filter(Boolean);
    if (!cells.length) return;
    const m = cells[0].match(/^Race:\s*(.+)$/);
    if (m) { race = m[1].trim(); return; }
    if (!race || cells[0] === 'Candidate' || /^Race Total/i.test(cells[0])) return;
    if (cells.length >= 4 && /^[\d,]+$/.test(cells[3])) {
      rows.push({ fips, office: race, candidate: titleCase(cells[0]), party: cells[1], type: cells[2], votes: +cells[3].replace(/,/g, '') });
    }
  });
  return rows;
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const first = await http('GET');
  const $0 = cheerio.load(first);
  if (DEBUG) fs.writeFileSync(path.join(root, 'raw/tac-initial.html'), first);
  const ctl = controls($0);
  if (!ctl.yearSel || !ctl.countySel || ctl.counties.length < 200) { console.error('Report controls not found — page changed? Run with DEBUG=1.'); process.exit(2); }
  const baseState = formState($0);

  const all = [], missing = [];
  let idx = 0;
  async function worker(id) {
    while (idx < ctl.counties.length) {
      const opt = ctl.counties[idx++];
      const fips = fipsByName[norm(opt.t)];
      if (!fips) { missing.push(opt.t + ' (no FIPS match)'); continue; }
      for (let attempt = 1; attempt <= 3; attempt++) {
        try {
          const html = await http('POST', { ...baseState, [ctl.yearSel]: YEAR, [ctl.countySel]: opt.v, ...ctl.submit });
          if (DEBUG && all.length < 1) fs.writeFileSync(path.join(root, `raw/tac-${fips}.html`), html);
          let rows = parseReport(html, fips);
          if (ONLY.length) rows = rows.filter(r => ONLY.some(o => r.office.startsWith(o)));
          if (!rows.length) missing.push(opt.t + ' (no rows yet)');
          all.push(...rows);
          break;
        } catch (e) {
          if (attempt === 3) missing.push(`${opt.t} (${e.message})`);
          await sleep(1500 * attempt);
        }
      }
      process.stdout.write(`\r[w${id}] ${idx}/${ctl.counties.length} ${opt.t.padEnd(22)}`);
      await sleep(250);
    }
  }
  await Promise.all(Array.from({ length: CONCURRENCY }, (_, i) => worker(i + 1)));
  console.log();

  if (!all.length) { console.error('No rows parsed; keeping existing file.'); process.exit(4); }
  scoreRaces(all);
  all.sort((a, b) => a.fips.localeCompare(b.fips) || a.office.localeCompare(b.office) || b.votes - a.votes);
  const out = {
    _meta: { election: `${YEAR} General`, source: 'TAC County Information Program — General Election Results by County (Unofficial)', sourceUrl: URL_, updated: new Date().toISOString(), counties: new Set(all.map(r => r.fips)).size, missing },
    rows: all,
  };
  fs.writeFileSync(path.join(root, `data/results/${YEAR}-general.json`), JSON.stringify(out));
  console.log(`wrote ${all.length} rows for ${out._meta.counties} counties; ${missing.length} without rows`);
})().catch(e => { console.error(e); process.exit(1); });
