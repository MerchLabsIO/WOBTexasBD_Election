// Shared helpers for TAC results: name cleanup, office normalisation, and race status.

export function titleCase(s) {
  return String(s).toLowerCase()
    .replace(/(^|[\s"'“(\-.])([a-zà-ÿ])/g, (m, p, a) => p + a.toUpperCase())
    .replace(/\bMc ?([a-z])/g, (m, a) => 'Mc' + a.toUpperCase())
    .replace(/\bO'([a-z])/g, (m, a) => "O'" + a.toUpperCase())
    .replace(/\b(Ii|Iii|Iv)\b/g, m => m.toUpperCase())
    .replace(/\bJr\b\.?/g, 'Jr.').replace(/\bSr\b\.?/g, 'Sr.')
    .replace(/\((Write-In|Withdrew|Deceased|Deemed Ineligible)\)/gi, (m, a) => '(' + a.toLowerCase() + ')')
    .replace(/\s+,/g, ',').trim();
}

export const isInactive = name => /\((withdrew|deceased|deemed ineligible)\)/i.test(name);

// "County Commissioner Pct. 2" → { group: 'commissioner', precinct: 2 }
export function officeInfo(office) {
  if (/^County Judge/i.test(office)) return { group: 'judge', precinct: null };
  const m = office.match(/^County Commissioner.*?(\d+)/i);
  if (/^County Commissioner/i.test(office)) return { group: 'commissioner', precinct: m ? +m[1] : null };
  return { group: 'other', precinct: null };
}

// Mutates rows: sets pct, winner, uncontested, pending per office within one county.
export function scoreRaces(rows) {
  const byRace = {};
  rows.forEach(r => (byRace[r.fips + '|' + r.office] ||= []).push(r));
  for (const list of Object.values(byRace)) {
    const live = list.filter(r => !isInactive(r.candidate));
    const tot = list.reduce((s, r) => s + r.votes, 0);
    const max = Math.max(0, ...live.map(r => r.votes));
    const uncontested = live.length === 1;
    for (const r of list) {
      r.pct = tot ? Math.round(10000 * r.votes / tot) / 100 : null;
      r.uncontested = uncontested;
      r.pending = !uncontested && tot === 0;           // county posted candidates, no counts yet
      r.winner = !isInactive(r.candidate) && (uncontested || (tot > 0 && r.votes === max));
    }
  }
  return rows;
}
