'use strict';
// The API study ledger: one TSV row per documented API entry worth studying (a function, method,
// event or structure that carries a secrecy or restriction tag, or sits untagged among tagged ones,
// and every predicate: the conditions those tags name),
// with the families of tags it belongs to, the builds it was seen and changed in, whether the
// workspace's notes already name it, and what the api-researcher agent made of it.
// Pure functions here; scripts/api-study.js does the I/O.

const { formatTags, parseTags } = require('./apidocs');

const COLUMNS = [
  'api', 'kind', 'system', 'file', 'line', 'families', 'tags', 'known', 'first_build', 'seen_build',
  'changed_build', 'prev_tags', 'gone_build', 'studied_on', 'studied_build', 'verdict', 'note',
];

// What a study run may conclude about an entry. "skip-irrelevant" keeps it out of every plan for
// good; the others bring it back only when its tags change in a later build.
const VERDICTS = ['read', 'probe', 'measured', 'borderline', 'not-worth-it', 'nothing-new', 'skip-irrelevant'];

const has = (obj, keys) => keys.some((k) => Object.prototype.hasOwnProperty.call(obj, k));
const ACCESS = /^Requires.*(Access|NonSecret|Declassified|Comparable)/;

// Families of tags, best first. The weight orders the reading list; the question is what a run asks
// about the entries of that family. Kept in our own words: the tags are Blizzard's, quoted as written.
const FAMILIES = [
  {
    name: 'takes-secret', weight: 5,
    test: (t) => t.SecretArguments === 'AllowedWhenTainted',
    question: 'takes a hidden value from addon code: what can the engine draw from it, and what does it hand back?',
  },
  {
    name: 'never-secret', weight: 5,
    test: (t, f) => has(t, ['ReturnsNeverSecret']) || has(f, ['NeverSecret', 'NeverSecretContents']),
    question: 'declared never hidden next to values that are: a plain signal for what the hidden ones carry?',
  },
  {
    name: 'aspects', weight: 3,
    test: (t) => has(t, ['SecretReturnsForAspect', 'SecretArgumentsAddAspect', 'AddsForbiddenAspects',
      'ChecksForbiddenAspects', 'ConstSecretAccessor', 'CheckAllowInheritForbiddenLayoutAspects',
      'SecretWhenAnchoringSecret']),
    question: 'a widget seal: which setter stamps it, which getter is sealed, which is left open?',
  },
  {
    name: 'hidden', weight: 3,
    test: (t, f) => Object.keys(t).some((k) => k.startsWith('SecretWhen') && k !== 'SecretWhenAnchoringSecret') ||
      has(t, ['SecretReturns', 'SecretPayloads', 'SecretInChatMessagingLockdown', 'SecretInActivePvPMatch']) ||
      has(f, ['ConditionalSecret', 'ConditionalSecretContents', 'SecretValue']),
    question: 'comes back hidden in some context: what did the feature need from it, and what plain signal or widget gives that?',
  },
  {
    name: 'access', weight: 2,
    test: (t) => Object.keys(t).some((k) => ACCESS.test(k)),
    question: 'raises when a hidden value is involved: how does an addon ask first, and what is left to show?',
  },
  {
    name: 'predicate', weight: 2,
    test: (t, f, e) => !!e && e.kind === 'predicate',
    question: 'a condition the client checks before hiding a value or refusing a call: when does it hold, which entries carry it, and can an addon ask whether it holds now?',
  },
  {
    name: 'neighbour', weight: 2,
    test: () => false, // set by neighbours() below
    question: 'no secret tag, among entries that are hidden or sealed: does it answer plain where they do not? (measure only)',
  },
  {
    name: 'restricted', weight: 1,
    test: (t) => has(t, ['HasRestrictions', 'IsProtectedFunction', 'RequireNPERestricted', 'RestrictedForMacroChatMessages',
      'wowless:restricted', 'wowless:protected', 'wowless:secureonly']),
    question: 'protected or restricted: know it to stay clear of it, never to go around it.',
  },
  {
    name: 'no-hook', weight: 1,
    test: (t) => t.SecureHooksAllowed === 'false',
    question: 'Blizzard refuses a post-hook on it: know it, and never hook it.',
  },
  {
    name: 'undocumented', weight: 1,
    test: () => false, // rows from the wowless lists only
    question: 'the client defines it and the generated docs do not: no tag to go by, a probe says what it is.',
  },
];
const WEIGHT = Object.fromEntries(FAMILIES.map((f) => [f.name, f.weight]));
const SECRETISH = new Set(['takes-secret', 'never-secret', 'aspects', 'hidden', 'access']);

function familiesOf(entry) {
  return FAMILIES.filter((f) => f.test(entry.tags || {}, entry.fields || {}, entry)).map((f) => f.name);
}

// A function or method that returns something, carries no secret tag of any kind, and sits in a
// system whose other entries are hidden or sealed. Blizzard tags per function, so an untagged
// sibling is either plain by design or a tag nobody wrote: only a probe can say which.
function markNeighbours(entries) {
  const tagged = new Set();
  for (const e of entries) {
    if (e.families.some((f) => f === 'hidden' || f === 'aspects')) tagged.add(e.system);
  }
  for (const e of entries) {
    if ((e.kind !== 'function' && e.kind !== 'method') || !tagged.has(e.system)) continue;
    if (!Array.isArray(e.returns) || e.returns.length === 0) continue;
    if (e.families.some((f) => SECRETISH.has(f))) continue;
    e.families.push('neighbour');
  }
  return entries;
}

// ---- builds -------------------------------------------------------------------------------------

function buildParts(b) {
  return String(b || '').split('.').map((x) => Number(x) || 0);
}

function cmpBuild(a, b) {
  const pa = buildParts(a);
  const pb = buildParts(b);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d) return d;
  }
  return 0;
}

// The newest build any row was seen in: the build the ledger describes.
function currentBuild(rows) {
  return rows.reduce((best, r) => (r.seen_build && cmpBuild(r.seen_build, best) > 0 ? r.seen_build : best), '');
}

// ---- TSV ----------------------------------------------------------------------------------------

function parseTsv(text) {
  const lines = String(text).replace(/\r/g, '').split('\n').filter((l) => l.trim() !== '');
  if (lines.length === 0) return [];
  const head = lines[0].split('\t');
  return lines.slice(1).map((line) => {
    const cells = line.split('\t');
    const row = emptyRow('');
    head.forEach((h, i) => { row[h] = cells[i] === undefined ? '' : cells[i]; });
    return row;
  });
}

const clean = (v) => String(v === undefined || v === null ? '' : v).replace(/[\t\r\n]+/g, ' ').trim();

function formatTsv(rows) {
  const sorted = [...rows].sort((a, b) => (a.api < b.api ? -1 : a.api > b.api ? 1 : 0));
  return [COLUMNS.join('\t'), ...sorted.map((r) => COLUMNS.map((c) => clean(r[c])).join('\t'))].join('\n') + '\n';
}

function emptyRow(api) {
  const row = {};
  for (const c of COLUMNS) row[c] = '';
  row.api = api;
  return row;
}

// ---- index: fold a fresh reading of the docs into the ledger ------------------------------------

// entries: from apidocs.readDocs (families already set), plus wowless rows when read.
// sources: which kinds of rows this reading covers ({ docs: true, wowless: bool }), so that a row
// from a source not read this time is never called gone.
// Returns { rows, changes: { added, changed, gone, back } }, each a list of api names.
function mergeIndex(ledger, entries, build, sources = { docs: true, wowless: false }, known = () => '') {
  const first = ledger.length === 0;
  const byKey = new Map(ledger.map((r) => [r.api, { ...emptyRow(r.api), ...r }]));
  const changes = { added: [], changed: [], gone: [], back: [] };
  const seen = new Set();
  for (const e of entries) {
    if (seen.has(e.api)) continue; // a name documented twice: the first entry stands
    seen.add(e.api);
    const tags = formatTags(e.tags || {}, e.fields || {}, e.argTags || {});
    const families = (e.families || []).join(',');
    let row = byKey.get(e.api);
    if (!row) {
      if (!families) continue; // nothing to study in it
      row = emptyRow(e.api);
      byKey.set(e.api, row);
      row.first_build = build;
      row.tags = tags;
      if (!first) {
        row.changed_build = build;
        changes.added.push(e.api);
      }
    } else if (row.gone_build) {
      row.prev_tags = row.tags;
      row.tags = tags;
      row.gone_build = '';
      row.changed_build = build;
      changes.back.push(e.api);
    } else if (row.tags !== tags) {
      // Same build read again (a parser change): update quietly. A new build: record the change.
      if (row.seen_build && cmpBuild(row.seen_build, build) !== 0) {
        row.prev_tags = row.tags;
        row.changed_build = build;
        changes.changed.push(e.api);
      }
      row.tags = tags;
    }
    row.kind = e.kind;
    row.system = e.system || '';
    row.file = e.file || '';
    row.line = e.line ? String(e.line) : '';
    row.families = families;
    row.seen_build = build;
    row.known = known(e);
  }
  for (const row of byKey.values()) {
    if (seen.has(row.api) || row.gone_build) continue;
    const fromWowless = row.kind === 'undocumented';
    if ((fromWowless && sources.wowless) || (!fromWowless && sources.docs)) {
      row.gone_build = build;
      row.changed_build = build;
      changes.gone.push(row.api);
    }
  }
  return { rows: [...byKey.values()], changes };
}

// Rows for what the client defines and the generated docs don't (wowless lists), and the wowless
// flags (restricted, protected, secureonly) on documented ones, folded into their tags.
function wowlessEntries(wowless, docEntries) {
  const byApi = new Map(docEntries.map((e) => [e.api, e]));
  const out = [];
  const add = (name, flags, kind) => {
    const doc = byApi.get(name);
    const flagTags = Object.fromEntries(flags.filter((f) => f !== 'callback' && f !== 'noscript').map((f) => [`wowless:${f}`, '']));
    if (doc) {
      Object.assign(doc.tags, flagTags);
      return;
    }
    out.push({ api: name, kind: 'undocumented', system: kind === 'event' ? 'wowless events' : 'wowless apis',
      file: '', line: 0, tags: flagTags, fields: {}, names: [name.split(/[.:]/).pop()] });
  };
  for (const [name, flags] of wowless.apis) add(name, flags, 'api');
  for (const [name, flags] of wowless.events) add(name, flags, 'event');
  for (const e of out) {
    e.families = familiesOf(e);
    e.families.push('undocumented');
  }
  return out;
}

// ---- plan ---------------------------------------------------------------------------------------

const FINAL = new Set(['skip-irrelevant']);

// Why a row is waiting for a study run, or null when it isn't.
function reasonToStudy(row) {
  if (row.gone_build || FINAL.has(row.verdict)) return null;
  if (!row.studied_on) return row.changed_build ? `new or changed in ${row.changed_build}` : 'never studied';
  if (row.changed_build && cmpBuild(row.changed_build, row.studied_build) > 0) {
    return `changed in ${row.changed_build}, studied on ${row.studied_build || row.studied_on}`;
  }
  return null;
}

function score(row, build) {
  const fams = String(row.families || '').split(',').filter(Boolean);
  if (fams.length === 0) return 0;
  const best = Math.max(...fams.map((f) => WEIGHT[f] || 0));
  let s = best + (fams.length - 1);
  // Never named in the workspace's notes: new ground, unless it is only restricted or undocumented.
  if (row.known === 'no' && best >= 2) s += 2;
  if (row.changed_build && build && cmpBuild(row.changed_build, build) === 0) s += 4;
  return s;
}

// Rows with the same system, kind and tags are one thing to study (a hundred chat events that share
// one payload): the plan shows the first and counts the others.
const alikeKey = (r) => `${r.system}|${r.kind}|${r.tags}`;

// The reading list. opts: top, slice (a family, 'new' or 'all'), system, name (regex), unknown
// (only rows the notes never name), again (studied rows too), apis (forced in, before the rest).
function plan(rows, opts = {}) {
  const build = currentBuild(rows);
  const top = opts.top || 30;
  const nameRx = opts.name ? new RegExp(opts.name, 'i') : null;
  const sysRx = opts.system ? new RegExp(opts.system, 'i') : null;
  const forced = new Set((opts.apis || []).map((a) => a.toLowerCase()));
  const pick = [];
  for (const r of rows) {
    const isForced = forced.has(r.api.toLowerCase());
    const reason = isForced ? 'asked for' : (opts.again && !r.gone_build ? reasonToStudy(r) || 'again' : reasonToStudy(r));
    if (!reason) continue;
    if (!isForced) {
      const fams = r.families.split(',').filter(Boolean);
      if (opts.slice && opts.slice !== 'all') {
        if (opts.slice === 'new') {
          if (!(r.changed_build && cmpBuild(r.changed_build, build) === 0)) continue;
        } else if (!fams.includes(opts.slice)) continue;
      }
      if (sysRx && !sysRx.test(r.system)) continue;
      if (nameRx && !nameRx.test(r.api)) continue;
      if (opts.unknown && r.known !== 'no') continue;
    }
    pick.push({ ...r, score: isForced ? 99 : score(r, build), reason });
  }
  pick.sort((a, b) => b.score - a.score || a.system.localeCompare(b.system) || Number(a.line) - Number(b.line));
  const groups = new Map();
  for (const r of pick) {
    const key = alikeKey(r);
    if (groups.has(key)) groups.get(key).alike.push(r.api);
    else if (groups.size < top) groups.set(key, { ...r, alike: [] });
  }
  // Read in file order within the chosen set: entries of one system side by side.
  return [...groups.values()].sort((a, b) => a.system.localeCompare(b.system) || Number(a.line) - Number(b.line));
}

// The rows a mark applies to: the names given, and with alike, every waiting row that has the same
// system, kind and tags as one of them.
function expandAlike(rows, names, alike) {
  const wanted = new Set(names.map((n) => n.toLowerCase()));
  const hits = rows.filter((r) => wanted.has(r.api.toLowerCase()));
  if (!alike) return hits;
  const keys = new Set(hits.map(alikeKey));
  return rows.filter((r) => wanted.has(r.api.toLowerCase()) || (keys.has(alikeKey(r)) && reasonToStudy(r)));
}

function markRows(rows, names, fields, today, alike = false) {
  if (fields.verdict && !VERDICTS.includes(fields.verdict)) {
    throw new Error(`Unknown verdict "${fields.verdict}". One of: ${VERDICTS.join(', ')}.`);
  }
  const hits = expandAlike(rows, names, alike);
  const found = new Set(hits.map((r) => r.api.toLowerCase()));
  const missing = names.filter((n) => !found.has(n.toLowerCase()));
  if (missing.length) throw new Error(`Not in the ledger: ${missing.join(', ')}. Run index first, or check the name with show.`);
  const build = currentBuild(rows);
  for (const r of hits) {
    r.studied_on = fields.studied_on || today;
    r.studied_build = build;
    if (fields.verdict) r.verdict = fields.verdict;
    if (fields.note !== undefined) r.note = clean(fields.note);
  }
  return hits;
}

// Counts per family: in the ledger, waiting, and waiting while no note names them.
function sliceCounts(rows) {
  const build = currentBuild(rows);
  const live = rows.filter((r) => !r.gone_build);
  const out = FAMILIES.map((f) => {
    const inFam = live.filter((r) => r.families.split(',').includes(f.name));
    const waiting = inFam.filter((r) => reasonToStudy(r));
    return { name: f.name, weight: f.weight, question: f.question, total: inFam.length,
      waiting: waiting.length, unknown: waiting.filter((r) => r.known === 'no').length };
  });
  const fresh = live.filter((r) => r.changed_build && cmpBuild(r.changed_build, build) === 0);
  out.push({ name: 'new', weight: 4, question: `added or changed in ${build || 'the last build indexed'}: read these first`,
    total: fresh.length, waiting: fresh.filter((r) => reasonToStudy(r)).length,
    unknown: fresh.filter((r) => reasonToStudy(r) && r.known === 'no').length });
  return out;
}

module.exports = {
  COLUMNS, VERDICTS, FAMILIES, familiesOf, markNeighbours, cmpBuild, currentBuild, parseTsv, formatTsv,
  emptyRow, mergeIndex, wowlessEntries, reasonToStudy, score, plan, markRows, sliceCounts, parseTags,
};
