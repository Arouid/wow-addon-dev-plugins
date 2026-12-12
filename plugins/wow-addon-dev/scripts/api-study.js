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
//
// Common options: --root <workspace> (default: the current folder), --ledger <file> (default:
// docs/research/apis.tsv under the root), --branch <wow-ui-source branch> (default: from the
// active addons' flavor in addons.json, else forever). Exit code 0 = done, 1 = an input is missing.

const fs = require('fs');
const path = require('path');
const D = require('./lib/apidocs');
const L = require('./lib/apiledger');
const { FLAVOR_BRANCH } = require('./lib/api');

const VALUE_OPTS = ['--root', '--ledger', '--branch', '--source', '--wowless', '--skills', '--top', '--slice',
  '--system', '--name', '--verdict', '--note', '--studied-on', '--from', '--sites'];
const LIST_OPTS = { '--api': 'apis', '--notes': 'notes' };
const FLAGS = { '--json': 'json', '--unknown': 'unknown', '--again': 'again', '--alike': 'alike' };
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
  if (opts.json) return JSON.stringify(list, null, 2);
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
  }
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
  const entries = D.readDocs(opts.source);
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
  if (e.args && e.args.length) out.push('  arguments:', ...fieldList(e.args, structures));
  if (e.returns && e.returns.length) out.push('  returns:', ...fieldList(e.returns, structures));
  if (e.payload && e.payload.length) out.push('  payload:', ...fieldList(e.payload, structures));
  if (e.structFields) out.push('  fields:', ...fieldList(e.structFields, structures));
  // Its neighbours in the same doc table, nearest first: a sibling tagged where it isn't is the
  // first thing to compare (UnitChannelDuration next to UnitCastingDuration).
  const siblings = entries
    .filter((x) => x.system === e.system && x.file === e.file && x.api !== e.api && x.kind !== 'structure')
    .sort((a, b) => Math.abs(a.line - e.line) - Math.abs(b.line - e.line));
  if (siblings.length) {
    out.push(`  same system, nearest first (${siblings.length}):`);
    for (const s of siblings.slice(0, 20)) out.push(`    ${s.api} :${s.line}: ${D.formatTags(s.tags, s.fields, s.argTags) || 'no tag'}`);
    if (siblings.length > 20) out.push(`    ... ${siblings.length - 20} more`);
  }
  if (e.kind !== 'structure') {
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
    `UI source clone: ${fs.existsSync(opts.source) ? `${opts.source} (${D.cloneBuild(opts.source) || 'no version.txt'})` : `missing (${opts.source})`}`].join('\n');
}

const COMMANDS = { index, plan: planText, show, mark, slices, status };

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
