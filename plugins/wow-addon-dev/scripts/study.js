#!/usr/bin/env node
'use strict';
// The bookkeeping half of /wow-addon-dev:study: which addon repositories exist for a client, what
// their licenses are, which ones were read and at which commit. The reading itself is the
// wow-researcher agent's job (addon-study mode); this keeps it from reading the same repo twice or missing a new one.
//
//   node study.js discover [--interface 16001,Interface-Camelot,...] [--max-pages 10]
//   node study.js plan     [--top 15] [--classes permissive,copyleft,custom,none] [--repo a/b ...] [--json]
//   node study.js mark <owner/name> [--sha <commit>] [--verdict <v>] [--note <text>] [--downloads <n>]
//                      [--studied-on YYYY-MM-DD] [--add]
//   node study.js import <list.tsv> [--studied-on YYYY-MM-DD]
//   node study.js status
//
// Common options: --root <workspace> (default: the current folder), --ledger <file> (default:
// docs/research/repos.tsv under the root). discover needs the GitHub CLI (gh), signed in.
// Exit code 0 = done, 1 = an input missing or a call refused (the message says which).

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const L = require('./lib/study');

// Interface lines that mark a WoW: Forever .toc (16001 read off the 1.60.1 client).
const DEFAULT_MARKERS = ['Interface: 16001', 'Interface-Camelot', 'Interface-Forever'];
const VALUE_OPTS = ['--root', '--ledger', '--interface', '--max-pages', '--top', '--classes', '--sha',
  '--verdict', '--note', '--downloads', '--studied-on', '--repo'];

function parseArgs(argv) {
  const opts = { cmd: argv[0], args: [], repos: [], json: false, add: false };
  for (let i = 1; i < argv.length; i++) {
    const a = argv[i];
    if (VALUE_OPTS.includes(a)) {
      const v = argv[++i];
      if (v === undefined || v.startsWith('--')) throw new Error(`${a} needs a value.`);
      if (a === '--repo') opts.repos.push(v);
      else opts[a.slice(2).replace(/-(\w)/g, (_, c) => c.toUpperCase())] = v;
    } else if (a === '--json') opts.json = true;
    else if (a === '--add') opts.add = true;
    else if (a.startsWith('--')) throw new Error(`Unknown option ${a}.`);
    else opts.args.push(a);
  }
  opts.root = path.resolve(opts.root || process.cwd());
  opts.ledger = path.resolve(opts.root, opts.ledger || path.join('docs', 'research', 'repos.tsv'));
  return opts;
}

function readLedger(file) {
  return fs.existsSync(file) ? L.parseTsv(fs.readFileSync(file, 'utf8')) : [];
}

function writeLedger(file, rows) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, L.formatTsv(rows));
}

// gh api, GET with fields. Returns the parsed JSON or throws with gh's own message.
function ghApi(endpoint, fields) {
  const args = ['api', '-X', 'GET', endpoint];
  for (const [k, v] of Object.entries(fields)) args.push('-f', `${k}=${v}`);
  const r = spawnSync('gh', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (r.error) throw new Error('The GitHub CLI (gh) is needed for discover: https://cli.github.com, then gh auth login.');
  if (r.status !== 0) throw new Error(`gh api ${endpoint} failed: ${(r.stderr || r.stdout).trim()}`);
  return JSON.parse(r.stdout);
}

// GitHub's search API allows about 10 code searches a minute: wait between calls.
function pause(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function discover(opts, api = ghApi, wait = pause) {
  const markers = opts.interface ? opts.interface.split(',').map((s) => s.trim()).filter(Boolean) : DEFAULT_MARKERS;
  const maxPages = Number(opts.maxPages || 10);
  const found = new Set();
  const log = [];
  for (const m of markers) {
    let n = 0;
    for (let page = 1; page <= maxPages; page++) {
      const json = api('search/code', { q: `"${m}" extension:toc`, per_page: 100, page });
      const repos = L.reposFromCodeSearch(json);
      repos.forEach((r) => found.add(r));
      n += repos.length;
      wait(6500);
      if (!json.items || json.items.length < 100) break;
    }
    log.push(`  "${m}": ${n} repos`);
  }
  const facts = [];
  for (const q of L.repoQueries([...found])) {
    facts.push(...L.rowsFromRepoSearch(api('search/repositories', { q, per_page: 100 })));
    wait(2200);
  }
  const ledger = readLedger(opts.ledger);
  const { rows, added } = L.mergeRows(ledger, facts);
  writeLedger(opts.ledger, rows);
  return [`Code search (${markers.length} markers):`, ...log,
    `${found.size} repos found, ${added} new to the ledger (${rows.length} in all): ${opts.ledger}`].join('\n');
}

function planText(opts) {
  const rows = readLedger(opts.ledger);
  if (rows.length === 0) throw new Error(`The ledger ${opts.ledger} is empty: run discover (or import) first.`);
  const classes = opts.classes ? opts.classes.split(',').map((s) => s.trim()) : [];
  const list = L.plan(rows, { top: opts.top ? Number(opts.top) : 15, classes, repos: opts.repos });
  if (opts.json) return JSON.stringify(list, null, 2);
  if (list.length === 0) return 'Nothing to read: every repo in the ledger was read since its last push.';
  const lines = list.map((r) => [r.score, r.repo, `${r.license || 'no license'} (${r.class})`,
    `stars ${r.stars || 0}`, r.downloads ? `dl ${r.downloads}` : '', r.reason].filter(Boolean).join('  |  '));
  return [`Reading list (${list.length}), best first:`, ...lines].join('\n');
}

function mark(opts) {
  const repo = opts.args[0];
  if (!repo || !repo.includes('/')) throw new Error('mark needs a repo as owner/name.');
  const rows = readLedger(opts.ledger);
  if (opts.add && !rows.some((r) => r.repo.toLowerCase() === repo.toLowerCase())) rows.push({ repo });
  const today = new Date().toISOString().slice(0, 10);
  const row = L.markRow(rows, repo, {
    studied_sha: opts.sha, verdict: opts.verdict, note: opts.note, downloads: opts.downloads,
    studied_on: opts.studiedOn,
  }, today);
  writeLedger(opts.ledger, rows);
  return `${row.repo}: ${row.verdict || 'no verdict'}${row.studied_sha ? ` at ${row.studied_sha.slice(0, 12)}` : ''}${row.studied_on ? ` (${row.studied_on})` : ''}`;
}

function importList(opts) {
  const file = opts.args[0];
  if (!file || !fs.existsSync(file)) throw new Error(`import needs an existing TSV file (got ${file || 'nothing'}).`);
  const incoming = L.importRows(L.parseTsv(fs.readFileSync(file, 'utf8')), opts.studiedOn);
  const { rows, added } = L.mergeRows(readLedger(opts.ledger), incoming);
  writeLedger(opts.ledger, rows);
  return `${incoming.length} rows read, ${added} new to the ledger (${rows.length} in all).`;
}

function status(opts) {
  const rows = readLedger(opts.ledger);
  const count = (f) => rows.filter(f).length;
  const byClass = ['permissive', 'copyleft', 'custom', 'none'].map((c) => `${c} ${count((r) => r.class === c)}`);
  return [`${opts.ledger}: ${rows.length} repos (${byClass.join(', ')})`,
    `read: ${count((r) => r.studied_on)}, skipped for good: ${count((r) => /^skip-/.test(r.verdict))}, ` +
      `waiting: ${L.plan(rows).length}`].join('\n');
}

const COMMANDS = { discover, plan: planText, mark, import: importList, status };

function main(argv) {
  try {
    const opts = parseArgs(argv);
    const fn = COMMANDS[opts.cmd];
    if (!fn) throw new Error(`Usage: study.js <${Object.keys(COMMANDS).join('|')}> [options]`);
    console.log(fn(opts));
    return 0;
  } catch (err) {
    console.error(err.message);
    return 1;
  }
}

if (require.main === module) process.exitCode = main(process.argv.slice(2));

module.exports = { main, parseArgs, discover };
