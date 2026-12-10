'use strict';
// The study ledger: one TSV row per addon repository found on GitHub, with its license class, its
// popularity, and what the addon-researcher agent made of it (which commit it read, when, verdict).
// Pure functions here; scripts/study.js does the I/O and the GitHub calls.

const COLUMNS = [
  'repo', 'license', 'class', 'stars', 'downloads', 'pushed', 'description',
  'studied_sha', 'studied_on', 'verdict', 'note',
];

// Verdicts that keep a repo out of every plan until someone clears them by hand.
const FINAL_SKIPS = new Set(['skip-license', 'skip-refusal', 'skip-irrelevant']);

const PERMISSIVE = new Set([
  'MIT', 'MIT-0', 'BSD-2-CLAUSE', 'BSD-3-CLAUSE', '0BSD', 'ISC', 'ZLIB', 'UNLICENSE', 'WTFPL',
  'CC0-1.0', 'APACHE-2.0', 'BSL-1.0',
]);
const COPYLEFT = /^(A?GPL|LGPL|MPL|EPL|EUPL|ARTISTIC|CC-BY-SA)/i;

// What kind of license a repo has, as GitHub reports it (SPDX id, NOASSERTION, or nothing).
// The workspace's own rules (its CLAUDE.md) say what each class may be used for.
function licenseClass(spdx) {
  const id = String(spdx || '').trim();
  if (!id || id === '-' || id.toLowerCase() === 'none') return 'none';
  if (id === 'NOASSERTION' || id.toLowerCase() === 'other') return 'custom';
  if (PERMISSIVE.has(id.toUpperCase())) return 'permissive';
  if (COPYLEFT.test(id)) return 'copyleft';
  return 'custom';
}

function parseTsv(text) {
  const lines = String(text).replace(/\r/g, '').split('\n').filter((l) => l.trim() !== '');
  if (lines.length === 0) return [];
  const head = lines[0].split('\t');
  return lines.slice(1).map((line) => {
    const cells = line.split('\t');
    const row = {};
    head.forEach((h, i) => { row[h] = cells[i] === undefined ? '' : cells[i]; });
    return row;
  });
}

const clean = (v) => String(v === undefined || v === null ? '' : v).replace(/[\t\r\n]+/g, ' ').trim();

function formatTsv(rows) {
  const sorted = [...rows].sort((a, b) => a.repo.toLowerCase().localeCompare(b.repo.toLowerCase()));
  const body = sorted.map((r) => COLUMNS.map((c) => clean(r[c])).join('\t'));
  return [COLUMNS.join('\t'), ...body].join('\n') + '\n';
}

function emptyRow(repo) {
  const row = {};
  for (const c of COLUMNS) row[c] = '';
  row.repo = repo;
  return row;
}

// Merge fresh facts about repos into the ledger. Facts from GitHub (license, stars, pushed,
// description) overwrite; what a person or the agent recorded (studied_*, verdict, note, downloads)
// is only filled in when the ledger has nothing yet. Repo names compare case-insensitively.
const OBSERVED = ['license', 'stars', 'pushed', 'description'];
function mergeRows(ledger, incoming) {
  const byKey = new Map(ledger.map((r) => [r.repo.toLowerCase(), { ...emptyRow(r.repo), ...r }]));
  let added = 0;
  for (const inc of incoming) {
    if (!inc || !inc.repo) continue;
    const key = inc.repo.toLowerCase();
    let row = byKey.get(key);
    if (!row) {
      row = emptyRow(inc.repo);
      byKey.set(key, row);
      added++;
    }
    for (const c of COLUMNS) {
      if (c === 'repo' || inc[c] === undefined || inc[c] === '') continue;
      if (OBSERVED.includes(c) || row[c] === '') row[c] = clean(inc[c]);
    }
    row.class = licenseClass(row.license);
  }
  return { rows: [...byKey.values()], added };
}

// Map an older list (the October and December sweeps) onto ledger columns: status "scanned" counts
// as read on studiedOn, "excluded..." as skipped for good; anything else stays unread.
function importRows(rows, studiedOn) {
  return rows
    .filter((r) => r.repo)
    .map((r) => {
      const out = { repo: r.repo, license: r.license, stars: r.stars, pushed: r.pushed, description: r.description };
      if (r.status === 'scanned' && studiedOn) {
        out.studied_on = studiedOn;
        out.verdict = 'scanned';
      } else if (r.status && /^excluded/i.test(r.status)) {
        out.verdict = 'skip-license';
        out.note = r.status;
      }
      return out;
    });
}

const num = (v) => {
  const n = Number(String(v || '').replace(/[^0-9.]/g, ''));
  return Number.isFinite(n) ? n : 0;
};

// Popularity first (CurseForge downloads weigh more than GitHub stars), then a small bonus for
// recent activity. A rough ranking, meant to put the top addons at the head of the reading list.
function score(row, today) {
  const stars = Math.log2(num(row.stars) + 1);
  const downloads = 2 * Math.log10(num(row.downloads) + 1);
  const days = row.pushed ? (Date.parse(today) - Date.parse(row.pushed)) / 86400000 : 999;
  const fresh = days <= 30 ? 2 : days <= 90 ? 1 : 0;
  return Math.round((stars + downloads + fresh) * 10) / 10;
}

// Why a repo is (or isn't) worth reading now.
function reasonToRead(row) {
  if (FINAL_SKIPS.has(row.verdict)) return null;
  if (!row.studied_on) return 'never read';
  if (row.pushed && row.pushed > row.studied_on) return `pushed ${row.pushed}, read ${row.studied_on}`;
  return null;
}

// The reading list: repos never read, or pushed since they were read, best score first.
// opts.classes limits the license classes (the workspace's policy); opts.repos forces given repos
// in, ahead of the ranked ones.
function plan(rows, opts = {}) {
  const today = opts.today || new Date().toISOString().slice(0, 10);
  const forced = new Set((opts.repos || []).map((r) => r.toLowerCase()));
  const classes = opts.classes && opts.classes.length ? new Set(opts.classes) : null;
  const picked = [];
  for (const row of rows) {
    const isForced = forced.has(row.repo.toLowerCase());
    const reason = isForced ? 'asked for' : reasonToRead(row);
    if (!reason) continue;
    if (!isForced && classes && !classes.has(row.class || licenseClass(row.license))) continue;
    picked.push({ ...row, class: row.class || licenseClass(row.license), score: score(row, today), reason, forced: isForced });
  }
  // Asked-for repos lead, whatever their score: otherwise --top cuts the small ones off the list.
  picked.sort((a, b) => (b.forced - a.forced) || b.score - a.score || a.repo.localeCompare(b.repo));
  for (const r of picked) delete r.forced;
  return opts.top ? picked.slice(0, opts.top) : picked;
}

// Record what was read. Only the fields given change.
function markRow(rows, repo, fields, today) {
  const row = rows.find((r) => r.repo.toLowerCase() === repo.toLowerCase());
  if (!row) throw new Error(`${repo} isn't in the ledger: run discover first, or add it with --add.`);
  for (const [k, v] of Object.entries(fields)) {
    if (!COLUMNS.includes(k) || k === 'repo') throw new Error(`Unknown ledger field: ${k}.`);
    if (v !== undefined) row[k] = clean(v);
  }
  if (fields.studied_sha !== undefined || fields.verdict !== undefined) row.studied_on = fields.studied_on || today;
  row.class = licenseClass(row.license);
  return row;
}

// The repos in one page of GitHub code-search results (owner/name, as GitHub spells it).
function reposFromCodeSearch(json) {
  const items = (json && json.items) || [];
  return [...new Set(items.map((i) => i.repository && i.repository.full_name).filter(Boolean))];
}

// Ledger rows from one page of GitHub repository-search results.
function rowsFromRepoSearch(json) {
  const items = (json && json.items) || [];
  return items.map((i) => ({
    repo: i.full_name,
    license: (i.license && i.license.spdx_id) || '',
    stars: String(i.stargazers_count || 0),
    pushed: String(i.pushed_at || '').slice(0, 10),
    description: i.description || '',
  }));
}

// GitHub's search query is capped at 256 characters: split repo: qualifiers into batches that fit.
function repoQueries(repos, limit = 256) {
  const out = [];
  let cur = '';
  for (const r of repos) {
    const part = `repo:${r}`;
    if (cur && cur.length + 1 + part.length > limit) {
      out.push(cur);
      cur = part;
    } else cur = cur ? `${cur} ${part}` : part;
  }
  if (cur) out.push(cur);
  return out;
}

module.exports = {
  COLUMNS, licenseClass, parseTsv, formatTsv, mergeRows, importRows, score, plan, markRow,
  reposFromCodeSearch, rowsFromRepoSearch, repoQueries,
};
