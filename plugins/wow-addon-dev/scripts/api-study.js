#!/usr/bin/env node
'use strict';
// The bookkeeping half of /wow-addon-dev:api-study: which documented API entries of a client carry
// a secrecy or restriction tag (or sit untagged among tagged ones), which build added or changed
// them, whether the workspace's notes already name them, and which ones a study run has read. The
// study itself is the api-researcher agent's job, paired with the adversarial-researcher; this keeps
// a run from reading the same entry twice and puts a new build's changes first.
//
//   node api-study.js index  [--source <clone>] [--wowless <dir>] [--skills <dir>] [--notes <path> ...]
//   node api-study.js plan   [--top 30] [--slice <family|new|all>] [--system <regex>] [--name <regex>]
//                            [--unknown] [--again] [--api <name> ...] [--json]
//   node api-study.js show   <api> [--sites 12]
//   node api-study.js mark   <api> ... [--from <file>] [--alike] --verdict <v> [--note <text>]
//                            [--studied-on YYYY-MM-DD]
//   node api-study.js slices
//   node api-study.js status
//   node api-study.js diff    [--from <build|commit|folder>] [--to <build|commit|folder>] [--fetch]
//                             [--uisource <clone> | --trees <folder>] [--json]
//   node api-study.js history [--uisource <clone> | --trees <folder>] [--since <build>] [--builds a,b]
//                             [--out <file>] [--rebuild] [--fetch]
//
// Common options: --root <workspace> (default: the current folder), --ledger <file> (default:
// docs/research/apis.tsv under the root), --history <file> (default: docs/research/apis-history.tsv,
// read by show, plan and status when it exists), --branch <wow-ui-source branch> (default: from the
// active addons' flavor in addons.json, else forever). Exit code 0 = done, 1 = an input is missing.
//
// diff and history read builds from a git clone of Gethe/wow-ui-source (--uisource, default the
// workspace's clone; a build number finds its commit by Gethe's commit subject) or from a folder of
// extracted trees named by build (--trees <folder>/<build>/Interface/...).

const fs = require('fs');
const path = require('path');
const D = require('./lib/apidocs');
const L = require('./lib/apiledger');
const A = require('./lib/apidiff');
const T = require('./lib/doctree');
const { FLAVOR_BRANCH } = require('./lib/api');

const VALUE_OPTS = ['--root', '--ledger', '--branch', '--source', '--wowless', '--skills', '--top', '--slice',
  '--system', '--name', '--verdict', '--note', '--studied-on', '--from', '--sites', '--to', '--uisource', '--trees',
  '--out', '--history', '--since', '--builds'];
const LIST_OPTS = { '--api': 'apis', '--notes': 'notes' };
const FLAGS = { '--json': 'json', '--unknown': 'unknown', '--again': 'again', '--alike': 'alike', '--fetch': 'fetch',
  '--rebuild': 'rebuild' };
// wowless product folder per wow-ui-source branch.
const WOWLESS_PRODUCT = { forever: 'wowf', live: 'wow', classic_era: 'wow_classic_era' };

function parseArgs(argv) {
  const opts = { cmd: argv[0], args: [], apis: [], notes: [] };
  for (let i = 1; i < argv.length; i++) {
    const a = argv[i];
    if (VALUE_OPTS.includes(a) || LIST_OPTS[a]) {
      const v = argv[++i];
      if (v === undefined || v.startsWith('--')) throw new Error(`${a} needs a value.`);
      if (LIST_OPTS[a]) opts[LIST_OPTS[a]].push(v);
      else opts[a.slice(2).replace(/-(\w)/g, (_, c) => c.toUpperCase())] = v;
    } else if (FLAGS[a]) opts[FLAGS[a]] = true;
    else if (a.startsWith('--')) throw new Error(`Unknown option ${a}.`);
    else opts.args.push(a);
  }
  opts.root = path.resolve(opts.root || process.cwd());
  opts.ledger = path.resolve(opts.root, opts.ledger || path.join('docs', 'research', 'apis.tsv'));
  opts.branch = opts.branch || branchOf(opts.root);
  opts.source = path.resolve(opts.root, opts.source || path.join('Documentation', `wow-ui-source-${opts.branch}`));
  opts.history = path.resolve(opts.root, opts.history || path.join('docs', 'research', 'apis-history.tsv'));
  return opts;
}

// The wow-ui-source branch of the workspace's active addons (the first flavor that has one).
function branchOf(root) {
  try {
    const m = JSON.parse(fs.readFileSync(path.join(root, 'addons.json'), 'utf8'));
    for (const a of Object.values(m.addons || {})) {
      if (!a || a.active !== true) continue;
      for (const f of [].concat(a.flavor || [])) if (FLAVOR_BRANCH[f]) return FLAVOR_BRANCH[f];
    }
  } catch {
    // no manifest: the default below
  }
  return 'forever';
}

function readLedger(file) {
  return fs.existsSync(file) ? L.parseTsv(fs.readFileSync(file, 'utf8')) : [];
}

function writeLedger(file, rows) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, L.formatTsv(rows));
}

// ---- the workspace's notes: which names they already use ----------------------------------------

function walkFiles(dir, exts, out = []) {
  let list;
  try {
    list = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const e of list) {
    if (e.name.startsWith('.') || e.name === 'node_modules') continue;
    const p = path.join(dir, e.name);
    let isDir = e.isDirectory();
    if (e.isSymbolicLink()) {
      try {
        isDir = fs.statSync(p).isDirectory(); // an addon checkout linked into the workspace
      } catch {
        continue;
      }
    }
    if (isDir) walkFiles(p, exts, out);
    else if (exts.some((x) => e.name.toLowerCase().endsWith(x))) out.push(p);
  }
  return out;
}

// Every word of the workspace's CLAUDE.md, its docs (Markdown), its addons' Lua and Markdown, the
// plugin's skills (or --skills <dir>), and any --notes path. A name found there is "known": someone already wrote about
// it or calls it. Documentation/ (the clones) and TSV ledgers are left out on purpose.
function noteWords(opts) {
  const files = [path.join(opts.root, 'CLAUDE.md')];
  files.push(...walkFiles(path.join(opts.root, 'docs'), ['.md']));
  try {
    const m = JSON.parse(fs.readFileSync(path.join(opts.root, 'addons.json'), 'utf8'));
    for (const name of Object.keys(m.addons || {})) files.push(...walkFiles(path.join(opts.root, name), ['.lua', '.md', '.xml']));
  } catch {
    // no manifest: no addons
  }
  files.push(...walkFiles(opts.skills ? path.resolve(opts.root, opts.skills) : path.join(__dirname, '..', 'skills'), ['.md']));
  for (const extra of opts.notes) {
    const p = path.resolve(opts.root, extra);
    if (fs.existsSync(p) && fs.statSync(p).isDirectory()) files.push(...walkFiles(p, ['.md', '.lua', '.xml', '.txt']));
    else files.push(p);
  }
  const words = new Set();
  let read = 0;
  for (const f of files) {
    let text;
    try {
      text = fs.readFileSync(f, 'utf8');
    } catch {
      continue;
    }
    read++;
    for (const w of text.match(/[A-Za-z_][A-Za-z0-9_]*/g) || []) words.add(w);
  }
  return { words, read };
}

function knownFn(words) {
  return (e) => ((e.names || [String(e.api).split(/[.:]/).pop()]).some((n) => words.has(n)) ? 'yes' : 'no');
}

// ---- commands -----------------------------------------------------------------------------------

function index(opts) {
  const entries = D.readDocs(opts.source);
  const build = D.cloneBuild(opts.source) || 'unknown';
  for (const e of entries) e.families = L.familiesOf(e);
  L.markNeighbours(entries);
  const wowDir = opts.wowless
    ? path.resolve(opts.root, opts.wowless)
    : path.join(opts.root, 'Documentation', 'wowless', 'data', 'products', WOWLESS_PRODUCT[opts.branch] || 'wowf');
  let wowless = null;
  if (fs.existsSync(path.join(wowDir, 'apis.yaml'))) wowless = D.readWowless(wowDir);
  else if (opts.wowless) throw new Error(`No wowless lists at ${wowDir} (apis.yaml missing).`);
  let extra = [];
  if (wowless) {
    extra = L.wowlessEntries(wowless, entries);
    for (const e of entries) e.families = L.familiesOf(e).concat(e.families.includes('neighbour') ? ['neighbour'] : []);
  }
  const { words, read } = noteWords(opts);
  const before = readLedger(opts.ledger);
  const { rows, changes } = L.mergeIndex(before, entries.concat(extra), build,
    { docs: true, wowless: !!wowless }, knownFn(words));
  writeLedger(opts.ledger, rows);
  const live = rows.filter((r) => !r.gone_build);
  const out = [
    `Build ${build}: ${entries.length} documented entries read, ${live.length} worth studying in ${opts.ledger}.`,
    wowless
      ? `wowless lists (build ${wowless.build || '?'}): ${extra.length} names the client defines and the docs don't.`
      : 'No wowless lists (optional): see the api-study command for the clone line.',
    `Notes read for "known": ${read} files, ${live.filter((r) => r.known === 'no').length} entries no note names.`,
  ];
  if (wowless && wowless.build && build !== 'unknown' && !build.endsWith(wowless.build.split('.').pop())) {
    out.push(`Warning: the wowless lists are for build ${wowless.build}, the UI source for ${build}.`);
  }
  if (before.length === 0) out.push('First index: every row starts unstudied.');
  for (const [what, list] of Object.entries(changes)) {
    if (list.length) out.push(`${what} in ${build}: ${list.length}: ${list.slice(0, 25).join(', ')}${list.length > 25 ? ', ...' : ''}`);
  }
  return out.join('\n');
}

function planText(opts) {
  const rows = readLedger(opts.ledger);
  if (rows.length === 0) throw new Error(`The ledger ${opts.ledger} is empty: run index first.`);
  const families = L.FAMILIES.map((f) => f.name).concat(['new', 'all']);
  if (opts.slice && !families.includes(opts.slice)) throw new Error(`Unknown slice "${opts.slice}". One of: ${families.join(', ')}.`);
  const list = L.plan(rows, {
    top: opts.top ? Number(opts.top) : 30, slice: opts.slice, system: opts.system, name: opts.name,
    unknown: opts.unknown, again: opts.again, apis: opts.apis,
  });
  const hist = readHistory(opts.history);
  const range = hist ? historyRange(hist) : null;
  const changesOf = (api) => (hist && hist.get(api) && hist.get(api).changes) || '';
  if (opts.json) return JSON.stringify(list.map((r) => ({ ...r, history: changesOf(r.api) })), null, 2);
  if (list.length === 0) return 'Nothing waiting in that slice: every entry was studied since its last change.';
  const lines = [`Reading list (${list.length} entries, build ${L.currentBuild(rows)}), in file order:`];
  let system = '';
  for (const r of list) {
    if (r.system !== system) {
      system = r.system;
      lines.push(`\n${system}  (${r.file})`);
    }
    const alike = r.alike.length ? `  +${r.alike.length} alike (${r.alike.slice(0, 3).join(', ')}${r.alike.length > 3 ? ', ...' : ''})` : '';
    lines.push(`  ${r.score}  ${r.api}  [${r.kind}; ${r.families}; ${r.known === 'no' ? 'no note names it' : 'named in notes'}]  :${r.line}${alike}`);
    if (r.tags) lines.push(`      ${r.tags.length > 160 ? r.tags.slice(0, 157) + '...' : r.tags}`);
    const h = changesOf(r.api);
    if (h) lines.push(`      history: ${h.length > 160 ? h.slice(0, 157) + '...' : h}`);
  }
  if (range) lines.push('', `History from ${path.basename(opts.history)} (builds ${T.shortBuild(range.oldest)} to ${T.shortBuild(range.newest)}).`);
  return lines.join('\n');
}

function fieldList(list, structures, depth = 0) {
  const out = [];
  for (const f of Array.isArray(list) ? list : []) {
    if (!f || !f.Name) continue;
    const tags = Object.entries(D.tagsOf(f)).map(([k, v]) => (v ? `${k}=${v}` : k)).join(', ');
    const type = f.InnerType ? `${f.Type} of ${f.InnerType}` : f.Type;
    out.push(`${'  '.repeat(depth + 2)}${f.Name}: ${type}${f.Nilable ? '?' : ''}${tags ? `  {${tags}}` : ''}`);
    const inner = structures.get(f.InnerType || f.Type);
    if (inner && depth < 1) {
      out.push(`${'  '.repeat(depth + 3)}${inner.Name} (${inner.file}:${inner.line}):`);
      out.push(...fieldList(inner.Fields, structures, depth + 2));
    }
  }
  return out;
}

// Where Blizzard's own code uses a name (outside the generated docs): the calls show how it is fed.
function callSites(source, name, max) {
  const rx = new RegExp(`[.:]${name}\\s*\\(|\\b${name}\\s*\\(`);
  const docs = path.join(source, D.DOCS_DIR);
  const hits = [];
  for (const f of walkFiles(path.join(source, 'Interface'), ['.lua', '.xml'])) {
    if (f.startsWith(docs)) continue;
    const lines = fs.readFileSync(f, 'utf8').split('\n');
    lines.forEach((l, i) => {
      if (rx.test(l)) hits.push(`${path.relative(source, f).split(path.sep).join('/')}:${i + 1}: ${l.trim().slice(0, 140)}`);
    });
  }
  return { count: hits.length, shown: hits.slice(0, max) };
}

function show(opts) {
  const want = opts.args[0];
  if (!want) throw new Error('show needs an API name (C_Spell.GetSpellName, SimpleStatusBarAPI:SetValue, UNIT_AURA).');
  const entries = D.readDocs(opts.source, { all: true });
  let hits = entries.filter((e) => e.api === want);
  if (hits.length === 0) hits = entries.filter((e) => e.api.toLowerCase() === want.toLowerCase());
  if (hits.length === 0) hits = entries.filter((e) => e.api.split(/[.:]/).pop().toLowerCase() === want.toLowerCase());
  if (hits.length === 0) return `${want}: not in the generated docs of ${opts.source}. Not proof that it is gone: grep the source, or probe it.`;
  if (hits.length > 1) return `${want} names ${hits.length} entries: ${hits.map((e) => e.api).join(', ')}. Ask for one.`;
  const e = hits[0];
  const structures = D.readStructures(opts.source);
  const row = readLedger(opts.ledger).find((r) => r.api === e.api);
  const out = [`${e.api}  (${e.kind}, system ${e.system})`, `  ${e.file}:${e.line}`,
    `  tags: ${D.formatTags(e.tags, e.fields, e.argTags) || 'none'}`];
  if (row) {
    out.push(`  ledger: ${row.families || 'no family'}; ${row.known === 'no' ? 'no note names it' : 'named in notes'}; ` +
      (row.studied_on ? `studied ${row.studied_on} (${row.verdict || 'no verdict'})${row.note ? `: ${row.note}` : ''}` : 'not studied') +
      (row.prev_tags ? `; tags before ${row.changed_build}: ${row.prev_tags}` : ''));
  }
  // Its history between builds, and the history of the structures it takes or hands back.
  const hist = readHistory(opts.history);
  if (hist) {
    const range = historyRange(hist);
    const h = hist.get(e.api);
    out.push(`  history (${path.basename(opts.history)}, ${T.shortBuild(range.oldest)} to ${T.shortBuild(range.newest)}): ` +
      (h ? historyLine(h, range) : 'not in the file'));
    // Two levels down: a session structure that holds a list of source structures.
    const shapes = new Set();
    const collect = (list, depth) => {
      for (const f of list || []) {
        for (const t of [f && f.Type, f && f.InnerType]) {
          if (!t || !structures.has(t) || t === e.api || shapes.has(t)) continue;
          shapes.add(t);
          if (depth < 1) collect(structures.get(t).Fields, depth + 1);
        }
      }
    };
    collect([...(e.args || []), ...(e.returns || []), ...(e.payload || []), ...(e.structFields || [])], 0);
    for (const t of shapes) {
      const sh = hist.get(t);
      if (sh && sh.changes) out.push(`  history of ${t}: ${sh.changes}`);
    }
  }
  if (e.args && e.args.length) out.push('  arguments:', ...fieldList(e.args, structures));
  if (e.returns && e.returns.length) out.push('  returns:', ...fieldList(e.returns, structures));
  if (e.payload && e.payload.length) out.push('  payload:', ...fieldList(e.payload, structures));
  if (e.structFields) out.push('  fields:', ...fieldList(e.structFields, structures));
  if (e.members) out.push(`  members: ${e.members.map((m) => `${m.Name}=${m.EnumValue !== undefined ? m.EnumValue : m.Value}`).join(', ')}`);
  if (e.kind === 'predicate') {
    out.push(`  carried by ${e.users.length} entr${e.users.length === 1 ? 'y' : 'ies'}${e.users.length ? ':' : ''}`);
    out.push(...e.users.slice(0, 30).map((u) => `    ${u}`));
    if (e.users.length > 30) out.push(`    ... ${e.users.length - 30} more`);
  }
  // Its neighbours in the same doc table, nearest first: a sibling tagged where it isn't is the
  // first thing to compare (UnitChannelDuration next to UnitCastingDuration).
  const CALLABLE = new Set(['function', 'method', 'event']);
  const siblings = entries
    .filter((x) => x.system === e.system && x.file === e.file && x.api !== e.api && CALLABLE.has(x.kind))
    .sort((a, b) => Math.abs(a.line - e.line) - Math.abs(b.line - e.line));
  if (siblings.length) {
    out.push(`  same system, nearest first (${siblings.length}):`);
    for (const s of siblings.slice(0, 20)) out.push(`    ${s.api} :${s.line}: ${D.formatTags(s.tags, s.fields, s.argTags) || 'no tag'}`);
    if (siblings.length > 20) out.push(`    ... ${siblings.length - 20} more`);
  }
  if (CALLABLE.has(e.kind)) {
    const name = e.kind === 'event' ? e.api : e.api.split(/[.:]/).pop();
    const sites = e.kind === 'event' ? eventSites(opts.source, name, Number(opts.sites || 12)) : callSites(opts.source, name, Number(opts.sites || 12));
    out.push(`  Blizzard's code uses it in ${sites.count} place(s)${sites.count > sites.shown.length ? `, first ${sites.shown.length}` : ''}:`);
    out.push(...sites.shown.map((s) => `    ${s}`));
  }
  return out.join('\n');
}

function eventSites(source, name, max) {
  const docs = path.join(source, D.DOCS_DIR);
  const hits = [];
  for (const f of walkFiles(path.join(source, 'Interface'), ['.lua', '.xml'])) {
    if (f.startsWith(docs)) continue;
    fs.readFileSync(f, 'utf8').split('\n').forEach((l, i) => {
      if (l.includes(`"${name}"`)) hits.push(`${path.relative(source, f).split(path.sep).join('/')}:${i + 1}: ${l.trim().slice(0, 140)}`);
    });
  }
  return { count: hits.length, shown: hits.slice(0, max) };
}

function mark(opts) {
  const names = [...opts.args];
  if (opts.from) {
    const text = fs.readFileSync(path.resolve(opts.root, opts.from), 'utf8');
    names.push(...text.split(/\r?\n/).map((l) => l.replace(/#.*/, '').trim()).filter(Boolean));
  }
  if (names.length === 0) throw new Error('mark needs at least one API name (or --from <file>, one per line).');
  if (!opts.verdict) throw new Error(`mark needs --verdict: ${L.VERDICTS.join(', ')}.`);
  const rows = readLedger(opts.ledger);
  const today = new Date().toISOString().slice(0, 10);
  const hits = L.markRows(rows, names, { verdict: opts.verdict, note: opts.note, studied_on: opts.studiedOn }, today, !!opts.alike);
  writeLedger(opts.ledger, rows);
  return `${hits.length} entr${hits.length === 1 ? 'y' : 'ies'} marked ${opts.verdict} on ${opts.studiedOn || today}` +
    (hits.length > names.length ? ` (${hits.length - names.length} alike)` : '') + '.';
}

function slices(opts) {
  const rows = readLedger(opts.ledger);
  if (rows.length === 0) throw new Error(`The ledger ${opts.ledger} is empty: run index first.`);
  const lines = [`Slices of ${opts.ledger} (build ${L.currentBuild(rows)}): in the ledger / waiting / waiting and named in no note`];
  for (const s of L.sliceCounts(rows)) {
    lines.push(`  ${s.name.padEnd(13)} ${String(s.total).padStart(5)} ${String(s.waiting).padStart(5)} ${String(s.unknown).padStart(5)}   ${s.question}`);
  }
  return lines.join('\n');
}

function status(opts) {
  const rows = readLedger(opts.ledger);
  const live = rows.filter((r) => !r.gone_build);
  const byKind = {};
  for (const r of live) byKind[r.kind] = (byKind[r.kind] || 0) + 1;
  const build = L.currentBuild(rows);
  const verdicts = {};
  for (const r of live.filter((x) => x.verdict)) verdicts[r.verdict] = (verdicts[r.verdict] || 0) + 1;
  return [`${opts.ledger}: ${live.length} entries (${Object.entries(byKind).map(([k, n]) => `${k} ${n}`).join(', ')}), build ${build || 'none yet'}`,
    `studied: ${live.filter((r) => r.studied_on).length} (${Object.entries(verdicts).map(([k, n]) => `${k} ${n}`).join(', ') || 'none'}), ` +
      `waiting: ${live.filter((r) => L.reasonToStudy(r)).length}, changed in ${build || '-'}: ` +
      `${live.filter((r) => r.changed_build && r.changed_build === build).length}, gone: ${rows.length - live.length}`,
    `UI source clone: ${fs.existsSync(opts.source) ? `${opts.source} (${D.cloneBuild(opts.source) || 'no version.txt'})` : `missing (${opts.source})`}`,
    historyStatus(opts)].join('\n');
}

function historyStatus(opts) {
  const hist = readHistory(opts.history);
  if (!hist) return `History: none yet (${opts.history}); api-study.js history writes it.`;
  const range = historyRange(hist);
  const rows = [...hist.values()].filter((r) => r.api !== META);
  const changed = rows.filter((r) => r.changes).length;
  return `History: ${opts.history}: ${rows.length} entries, ${range.count} builds (${range.oldest} to ${range.newest}), ${changed} with a change.`;
}

// ---- builds: where diff and history read them from ----------------------------------------------

// The clone diff and history read commits from: --uisource, else the workspace's clone.
function uisourceOf(opts) {
  return opts.uisource ? path.resolve(opts.root, opts.uisource) : opts.source;
}

function needClone(opts) {
  const clone = uisourceOf(opts);
  if (!T.isGitClone(clone)) {
    throw new Error(`No git clone of Gethe/wow-ui-source at ${clone}: pass --uisource <clone>, or --trees <folder> ` +
      'holding one extracted tree per build (<folder>/<build>/Interface/...).');
  }
  return clone;
}

function fetchBranch(opts, clone, notes) {
  if (!opts.fetch) return;
  const r = T.makeGit(clone)(['fetch', '-q', 'origin', opts.branch]);
  notes.push(r.ok ? `Fetched origin/${opts.branch}.` : `[WARN] couldn't fetch origin/${opts.branch}: working from the last one fetched.`);
}

// The newest ref of the branch in a clone.
function branchHead(opts, clone) {
  const git = T.makeGit(clone);
  return git(['rev-parse', '--verify', '--quiet', `origin/${opts.branch}^{commit}`]).ok ? `origin/${opts.branch}` : 'HEAD';
}

// One side of a diff: { build, version, label } plus where its files are ({ dir } or { git, commit }).
function resolveSide(opts, value) {
  if (opts.trees) {
    const builds = T.treeBuilds(path.resolve(opts.root, opts.trees));
    const hit = builds.find((b) => b.build === T.shortBuild(value) || path.basename(b.dir) === String(value));
    if (!hit) throw new Error(`No build ${value} under ${opts.trees} (${builds.map((b) => path.basename(b.dir)).join(', ') || 'no build folder'}).`);
    return hit;
  }
  const asDir = path.resolve(opts.root, String(value));
  if (fs.existsSync(path.join(asDir, D.DOCS_DIR))) return T.folderSide(asDir);
  const clone = needClone(opts);
  return { ...T.resolveRev(clone, value, opts.branch), git: clone };
}

function sideIndex(side) {
  const files = side.dir ? D.docFiles(side.dir) : T.commitDocFiles(side.git, side.commit);
  return A.indexOf(D.docEntries(files, { all: true }));
}

// --to: given, else the newest build (the branch's head, or the last tree folder). --from: given,
// else the build the ledger was last indexed on when it is older than --to, else the build before.
function diffSides(opts, notes) {
  if (!opts.trees && opts.fetch) fetchBranch(opts, needClone(opts), notes);
  let to;
  if (opts.to) to = resolveSide(opts, opts.to);
  else if (opts.trees) {
    const all = T.treeBuilds(path.resolve(opts.root, opts.trees));
    if (all.length === 0) throw new Error(`No build folder under ${opts.trees}.`);
    to = all[all.length - 1];
  } else {
    to = resolveSide(opts, branchHead(opts, needClone(opts)));
  }
  if (opts.from) return { from: resolveSide(opts, opts.from), to, why: 'given' };
  const ledgerBuild = L.currentBuild(readLedger(opts.ledger));
  if (ledgerBuild && Number(T.shortBuild(ledgerBuild)) < Number(to.build)) {
    try {
      return { from: resolveSide(opts, ledgerBuild), to, why: `the build ${path.basename(opts.ledger)} was last indexed on` };
    } catch {
      notes.push(`[NOTE] the ledger's build ${ledgerBuild} isn't readable here: comparing with the build before instead.`);
    }
  }
  const list = opts.trees ? T.treeBuilds(path.resolve(opts.root, opts.trees))
    : to.commit ? T.gitBuilds(to.git, to.commit) : [];
  const before = list.filter((b) => Number(b.build) < Number(to.build)).pop();
  if (!before) throw new Error(`No build before ${to.label} to compare with: pass --from.`);
  return { from: before.dir ? before : { ...before, git: to.git }, to, why: 'the build before' };
}

// ---- our addons' code: where a changed entry is used --------------------------------------------

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// What to look for in Lua and XML: a namespaced function by its full name (C_Spell.GetSpellName),
// or by ".GetSpellName" in a file that names C_Spell (code that keeps the namespace in a local), a
// global function or an event by its word, an enum or constants table by Enum.X / Constants.X.
// A method only when its name is long enough to mean something, and then as a clue.
function codeNeedle(s) {
  if (s.kind === 'function' && s.api.includes('.')) {
    const [ns, fn] = [s.api.slice(0, s.api.lastIndexOf('.')), s.api.split('.').pop()];
    return { rx: new RegExp(`(^|[^\\w.])${esc(s.api)}(?![\\w])`), word: fn,
      alias: { word: ns.split('.').pop(), rx: new RegExp(`\\.${esc(fn)}(?![\\w])`) } };
  }
  if (s.kind === 'function' || s.kind === 'event') return { rx: new RegExp(`(^|[^\\w])${esc(s.api)}(?![\\w])`), word: s.api };
  if (s.kind === 'enum' || s.kind === 'constants') return { rx: new RegExp(`(^|[^\\w.])${esc(s.api)}(?![\\w])`), word: s.api.split('.').pop() };
  if (s.kind === 'method') {
    const m = s.api.split(':').pop();
    if (m.length < 8 || /^On[A-Z]/.test(m)) return null;
    return { rx: new RegExp(`:${esc(m)}\\s*\\(`), word: m, weak: true };
  }
  return null;
}

// api -> { weak, count, hits: ['Addon/file.lua:12   code'] } for the snapshots given.
function searchOurCode(opts, snaps) {
  let addons = {};
  try {
    addons = JSON.parse(fs.readFileSync(path.join(opts.root, 'addons.json'), 'utf8')).addons || {};
  } catch {
    return { files: 0, found: new Map() };
  }
  const needles = snaps.map((s) => ({ s, n: codeNeedle(s) })).filter((x) => x.n);
  const found = new Map();
  let files = 0;
  for (const name of Object.keys(addons)) {
    for (const f of walkFiles(path.join(opts.root, name), ['.lua', '.xml'])) {
      let text;
      try {
        text = fs.readFileSync(f, 'utf8');
      } catch {
        continue;
      }
      files++;
      const words = new Set(text.match(/[A-Za-z_][A-Za-z0-9_]*/g) || []);
      const lines = text.split(/\r?\n/);
      const rel = path.relative(opts.root, f).split(path.sep).join('/');
      for (const { s, n } of needles) {
        if (!words.has(n.word)) continue;
        const alias = n.alias && words.has(n.alias.word) ? n.alias.rx : null;
        lines.forEach((l, i) => {
          const full = n.rx.test(l);
          if (!full && !(alias && alias.test(l))) return;
          if (!found.has(s.api)) found.set(s.api, { weak: !!n.weak, count: 0, hits: [] });
          const hit = found.get(s.api);
          hit.count++;
          if (hit.hits.length < 4) hit.hits.push(`${rel}:${i + 1}   ${l.trim().slice(0, 110)}${full ? '' : '   [through a local]'}`);
        });
      }
    }
  }
  return { files, found };
}

// ---- diff -----------------------------------------------------------------------------------------

function computeDiff(opts) {
  const notes = [];
  const { from, to, why } = diffSides(opts, notes);
  const base = { from, to, why, notes };
  if (from.version === to.version && from.commit === to.commit) return { ...base, same: true };
  const oldIdx = sideIndex(from);
  const newIdx = sideIndex(to);
  const d = A.diffIndexes(oldIdx, newIdx);
  const reached = A.affected(d, oldIdx, newIdx);
  // Every entry the report is about, with what happened to it.
  const what = new Map();
  for (const c of d.changed) what.set(c.api, A.changeText(c));
  for (const s of d.removed) what.set(s.api, 'removed');
  for (const s of d.added) what.set(s.api, 'added');
  for (const [api, list] of reached) if (!what.has(api)) what.set(api, `via ${list.join('; ')}`);
  const snapOf = (api) => newIdx.get(api) || oldIdx.get(api);
  const rows = new Map(readLedger(opts.ledger).map((r) => [r.api, r]));
  const measured = [];
  const studied = [];
  for (const [api, change] of what) {
    const r = rows.get(api);
    if (!r || !r.studied_on || r.verdict === 'skip-irrelevant') continue;
    const item = { api, kind: snapOf(api).kind, change, verdict: r.verdict, studied_on: r.studied_on, note: r.note };
    (r.verdict === 'measured' ? measured : studied).push(item);
  }
  const code = searchOurCode(opts, [...what.keys()].map(snapOf));
  const ours = [...code.found].map(([api, h]) => ({ api, kind: snapOf(api).kind, change: what.get(api), ...h }))
    .sort((a, b) => (a.weak - b.weak) || a.api.localeCompare(b.api));
  const sec = (c) => `${c.kind} ${c.api}: ${A.changeText(c)}`;
  const tagsOfSnap = (s) => D.formatTags(s.tags, {}, {}) || Object.entries(s.lists)
    .flatMap(([l, ms]) => ms.filter((m) => Object.keys(m.tags).length).map((m) => `${l === 'args' ? 'arg ' : ''}${m.name} ${Object.keys(m.tags).join('+')}`)).join(', ');
  const secrecy = [
    ...d.changed.filter((c) => c.secrecy).map((c) => `~ ${sec(c)}`),
    ...d.added.filter(A.carriesSecrecy).map((s) => `+ ${s.kind} ${s.api}: ${tagsOfSnap(s)}`),
    ...d.removed.filter(A.carriesSecrecy).map((s) => `- ${s.kind} ${s.api} (had ${tagsOfSnap(s)})`),
  ];
  const other = [
    ...d.changed.filter((c) => !c.secrecy).map((c) => `~ ${sec(c)}`),
    ...d.added.filter((s) => !A.carriesSecrecy(s)).map((s) => `+ ${s.kind} ${s.api}`),
    ...d.removed.filter((s) => !A.carriesSecrecy(s)).map((s) => `- ${s.kind} ${s.api}`),
  ];
  return { ...base, counts: { from: oldIdx.size, to: newIdx.size, ...A.summary(d) }, measured, studied, ours,
    codeFiles: code.files, secrecy, other,
    changed: d.changed.map((c) => ({ api: c.api, kind: c.kind, tags: c.tags, sig: c.sig, members: c.members, secrecy: c.secrecy })),
    added: d.added.map((s) => ({ api: s.api, kind: s.kind, secrecy: A.carriesSecrecy(s) })),
    removed: d.removed.map((s) => ({ api: s.api, kind: s.kind, secrecy: A.carriesSecrecy(s) })),
    reached: Object.fromEntries(reached) };
}

const sideJson = (s) => ({ build: s.build, version: s.version, commit: s.commit || null, dir: s.dir || null });

function capped(list, max, fmt = (x) => x) {
  const out = list.slice(0, max).map(fmt);
  if (list.length > max) out.push(`  (+${list.length - max} more: --json for all)`);
  return out;
}

function diffText(opts) {
  const r = computeDiff(opts);
  if (opts.json) {
    const { from, to } = r;
    return JSON.stringify({ ...r, from: sideJson(from), to: sideJson(to) }, null, 2);
  }
  const out = [...r.notes, `API docs diff: ${r.from.label} -> ${r.to.label} (from: ${r.why})`];
  if (r.same) {
    out.push('Same build on both sides: nothing to compare.');
    return out.join('\n');
  }
  const c = r.counts;
  out.push(`Entries read: ${c.from} -> ${c.to}. Added ${c.added}, removed ${c.removed}, changed ${c.changed} ` +
    `(signatures ${c.signatures}, enum or constants members ${c.members}).`);
  out.push(c.secrecy || c.addedWithSecrecy || c.predicates
    ? `SECRECY OR RESTRICTION: ${c.secrecy} entr${c.secrecy === 1 ? 'y' : 'ies'} changed tags, ${c.addedWithSecrecy} new entr${c.addedWithSecrecy === 1 ? 'y carries' : 'ies carry'} a tag, ${c.predicates} predicate(s) added, removed or changed.`
    : 'No secrecy or restriction tag changed.');
  out.push('', `[1] MEASURED FACTS ON A CHANGED ENTRY: probe these again first (${r.measured.length})`);
  if (r.measured.length === 0) out.push('  none.');
  for (const m of r.measured) {
    out.push(`  ${m.api} (measured ${m.studied_on}): ${m.change}`);
    if (m.note) out.push(`      ${m.note.length > 150 ? `${m.note.slice(0, 147)}...` : m.note}`);
  }
  out.push('', `[2] IN YOUR ADDONS' CODE (${r.ours.length}, ${r.codeFiles} files searched)`);
  if (r.ours.length === 0) out.push('  none.');
  for (const o of r.ours) {
    out.push(`  ${o.api}${o.weak ? ' (method name: maybe another object\'s)' : ''}: ${o.change}  [${o.count} line${o.count === 1 ? '' : 's'}]`);
    out.push(...o.hits.map((h) => `      ${h}`));
  }
  out.push('', `[3] SECRECY AND RESTRICTION TAGS (${r.secrecy.length})`);
  out.push(...(r.secrecy.length ? capped(r.secrecy, 40, (x) => `  ${x}`) : ['  none.']));
  out.push('', `[4] OTHER CHANGES (${r.other.length})`);
  out.push(...(r.other.length ? capped(r.other, 40, (x) => `  ${x}`) : ['  none.']));
  if (r.studied.length) {
    out.push('', `[5] STUDIED IN THE LEDGER, ENTRY CHANGED: read again (${r.studied.length})`);
    out.push(...capped(r.studied, 25, (s) => `  ${s.api} (${s.verdict || 'no verdict'}, ${s.studied_on}): ${s.change}`));
  }
  out.push('', 'Declared by the generated docs only: a changed tag is a reason to measure again, never a measurement. ' +
    'Server-side changes and hotfixes never show here.');
  return out.join('\n');
}

// ---- history ----------------------------------------------------------------------------------

// One row per entry: the build it was first seen in, the build it went away in, the builds that
// changed it, and what changed ("70707: specIconID NeverSecret -> SecretValue | 70755: ..."). Only
// a changed entry's row moves when a build is added, so the file diffs well in git. The first row,
// "#builds", lists the builds read, oldest first.
const HISTORY_COLUMNS = ['api', 'kind', 'first_build', 'gone_build', 'changed_builds', 'changes'];
const META = '#builds';

function readHistory(file) {
  if (!fs.existsSync(file)) return null;
  const lines = fs.readFileSync(file, 'utf8').replace(/\r/g, '').split('\n').filter((l) => l.trim());
  const head = (lines.shift() || '').split('\t');
  const rows = new Map();
  for (const line of lines) {
    const cells = line.split('\t');
    const row = {};
    head.forEach((h, i) => { row[h] = cells[i] || ''; });
    if (!rows.has(row.api)) rows.set(row.api, row);
  }
  return rows;
}

function writeHistory(file, rows, builds) {
  const meta = { api: META, kind: 'meta', first_build: builds[0] || '', gone_build: '', changed_builds: '', changes: builds.join(',') };
  const sorted = [...rows.values()].filter((r) => r.api !== META).sort((a, b) => (a.api < b.api ? -1 : a.api > b.api ? 1 : 0));
  const cell = (v) => String(v || '').replace(/[\t\r\n]+/g, ' ');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, [HISTORY_COLUMNS.join('\t'), ...[meta, ...sorted].map((r) => HISTORY_COLUMNS.map((c) => cell(r[c])).join('\t'))].join('\n') + '\n');
}

// The builds a history file has read, oldest first, from its #builds row.
function historyBuilds(rows) {
  const meta = rows && rows.get(META);
  return meta ? meta.changes.split(',').filter(Boolean) : [];
}

function historyRange(rows) {
  const builds = historyBuilds(rows);
  return { oldest: builds[0] || '', newest: builds[builds.length - 1] || '', count: builds.length };
}

// One line for show and plan: "in 70338, the oldest build read | 70707: specIconID NeverSecret -> SecretValue".
function historyLine(row, range) {
  if (!row) return '';
  const parts = [];
  if (row.first_build === range.oldest) parts.push(`in ${T.shortBuild(range.oldest)}, the oldest build read`);
  if (row.changes) parts.push(...row.changes.split(' | '));
  else parts.push(`no change up to ${T.shortBuild(range.newest)}`);
  return parts.join(' | ');
}

function historyCmd(opts) {
  const out = opts.out ? path.resolve(opts.root, opts.out) : opts.history;
  const notes = [];
  let builds;
  if (opts.trees) {
    builds = T.treeBuilds(path.resolve(opts.root, opts.trees));
  } else {
    const clone = needClone(opts);
    fetchBranch(opts, clone, notes);
    builds = T.gitBuilds(clone, opts.to || branchHead(opts, clone)).map((b) => ({ ...b, git: clone }));
  }
  if (opts.builds) {
    const want = new Set(opts.builds.split(',').map((b) => T.shortBuild(b.trim())));
    builds = builds.filter((b) => want.has(b.build));
  }
  if (opts.since) builds = builds.filter((b) => Number(b.build) >= Number(T.shortBuild(opts.since)));
  if (builds.length === 0) throw new Error('No build to read: check --trees, --uisource, --since and --builds.');
  let rows = new Map();
  let read = [];
  let start = 0;
  let prev = null;
  const existing = opts.rebuild ? null : readHistory(out);
  if (existing && existing.size) {
    // Carry on from the newest build the file has read.
    read = historyBuilds(existing);
    const newest = read[read.length - 1];
    if (!newest) throw new Error(`${out} has no ${META} row: pass --rebuild to write it again.`);
    const at = builds.findIndex((b) => b.version === newest || b.build === T.shortBuild(newest));
    if (at === -1) throw new Error(`${out} stops at ${newest}, which isn't among the builds read here: pass --rebuild to start over.`);
    if (at === builds.length - 1) return [...notes, `${out} is already at ${newest}: nothing new.`].join('\n');
    rows = existing;
    rows.delete(META);
    prev = sideIndex(builds[at]);
    start = at + 1;
  }
  const secrecyBuilds = [];
  const stats = { added: 0, removed: 0, changed: 0 };
  for (let i = start; i < builds.length; i++) {
    const b = builds[i];
    const idx = sideIndex(b);
    read.push(b.version);
    if (!prev) {
      for (const s of idx.values()) {
        rows.set(s.api, { api: s.api, kind: s.kind, first_build: b.version, gone_build: '', changed_builds: '', changes: '' });
      }
      prev = idx;
      continue;
    }
    const d = A.diffIndexes(prev, idx);
    const push = (row, text) => { row.changes = row.changes ? `${row.changes} | ${b.build}: ${text}` : `${b.build}: ${text}`; };
    for (const s of d.added) {
      let row = rows.get(s.api);
      if (!row) {
        row = { api: s.api, kind: s.kind, first_build: b.version, gone_build: '', changed_builds: '', changes: '' };
        rows.set(s.api, row);
        push(row, 'added');
      } else {
        row.gone_build = '';
        push(row, 'back');
      }
      row.kind = s.kind;
      stats.added++;
    }
    for (const c of d.changed) {
      const row = rows.get(c.api);
      push(row, A.changeText(c));
      row.changed_builds = row.changed_builds ? `${row.changed_builds},${b.build}` : b.build;
      stats.changed++;
    }
    for (const s of d.removed) {
      const row = rows.get(s.api);
      row.gone_build = b.version;
      push(row, 'removed');
      stats.removed++;
    }
    const pred = (s) => s.kind === 'predicate';
    if (d.changed.some((c) => c.secrecy) || d.added.some(pred) || d.removed.some(pred)) secrecyBuilds.push(b.build);
    prev = idx;
  }
  writeHistory(out, rows, read);
  const fresh = builds.length - start;
  return [...notes,
    `${out}: ${rows.size} entries, builds ${read[0]} to ${read[read.length - 1]} (${read.length} in all, ${fresh} read now).`,
    `Added ${stats.added}, removed ${stats.removed}, changed ${stats.changed} (entry and build).`,
    `Builds that changed a secrecy or restriction tag or a predicate: ${secrecyBuilds.length ? secrecyBuilds.join(', ') : 'none'}.`].join('\n');
}

const COMMANDS = { index, plan: planText, show, mark, slices, status, diff: diffText, history: historyCmd };

function main(argv) {
  try {
    const opts = parseArgs(argv);
    const fn = COMMANDS[opts.cmd];
    if (!fn) throw new Error(`Usage: api-study.js <${Object.keys(COMMANDS).join('|')}> [options]`);
    console.log(fn(opts));
    return 0;
  } catch (err) {
    console.error(err.message);
    return 1;
  }
}

if (require.main === module) process.exitCode = main(process.argv.slice(2));

module.exports = { main, parseArgs };
