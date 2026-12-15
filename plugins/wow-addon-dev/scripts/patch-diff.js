#!/usr/bin/env node
'use strict';
// After a game patch: what changed in Blizzard's UI code (a Gethe/wow-ui-source clone), and where
// the workspace's addons use it. The report itself comes from scripts/lua/ui_report.lua.
//
//   node patch-diff.js [--root <ws>] [--branch <b>] [--source <clone>] [--from <rev>] [--to <rev>]
//                      [--no-fetch] [--mark] [--next] [--watch-branch <other>]
//
// --next looks ahead instead of back: from the build that is live on <branch> to the one on its
// test-realm branch (forever_ptr for forever, ptr for live...), which Gethe mirrors before the
// patch ships. Nothing is marked: it is a preview of what the next patch changes for your addons.
// Each branch names the product it mirrors in .github/workflows/export.yml; when the test branch's
// product is not a test realm of the live one (forever_ptr has mirrored Forever's old beta product,
// wow_classic_beta, since 2026-12-03), the preview says so: that branch shows nothing to come.
//
// --watch-branch <other> sets the live branch against any other branch Gethe mirrors (ptr, ptr2,
// live, beta...), from the generated API docs only, since two clients' UI code differs everywhere:
// first the documented names your addons use that the other branch changed or dropped, then the
// secrecy and argument-tag changes on names both branches document, then the tag names and values
// the other branch has and yours has none of yet (a new tightening coming upstream shows there
// first). Nothing is marked.
//
// The clone lives in Documentation/wow-ui-source-<branch>. A local tag, wow-addon-dev/reviewed-<b>,
// marks the last revision you read: the report runs from it to origin/<branch>, and --mark (after
// reading) moves the clone and the tag forward. Exit code 0 = a report (it's a reading aid, not a
// gate), 1 = an input missing or unreadable, never "nothing touches you" on a missing input.

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { findLua, makeScratch, runLua } = require('./lib/lua');
const { loadWorkspace } = require('./lib/workspace');
const D = require('./lib/apidocs');
const A = require('./lib/apidiff');
const { commitDocFiles } = require('./lib/doctree');
const { searchOurCode } = require('./lib/codesearch');

const FLAVOR_BRANCH = { retail: 'live', forever: 'forever', classic_era: 'classic_era' };
const NEXT_BRANCH = { forever: 'forever_ptr', live: 'ptr', classic: 'classic_ptr', classic_era: 'classic_era_ptr' };
// The product each live branch mirrors, when its export.yml can't be read.
const LIVE_PRODUCT = { forever: 'wowf', live: 'wow', classic: 'wow_classic', classic_era: 'wow_classic_era' };
const VALUE_OPTS = ['--root', '--branch', '--source', '--from', '--to', '--watch-branch'];
// A Gethe branch name as git takes it, and nothing a shell or a refspec could read otherwise.
const BRANCH_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

function parseArgs(argv) {
  const opts = { root: process.cwd(), fetch: true, mark: false, next: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (VALUE_OPTS.includes(a)) {
      const v = argv[++i];
      if (v === undefined || v.startsWith('--')) throw new Error(`${a} needs a value.`);
      opts[a === '--watch-branch' ? 'watch' : a.slice(2)] = v;
    } else if (a === '--no-fetch') opts.fetch = false;
    else if (a === '--mark') opts.mark = true;
    else if (a === '--next') opts.next = true;
    else throw new Error(`Unknown option ${a}.`);
  }
  if (opts.next && (opts.mark || opts.from || opts.to)) throw new Error('--next goes with neither --mark, --from nor --to: it compares the live build with the test realm\'s.');
  if (opts.watch !== undefined) {
    if (opts.mark || opts.next || opts.from || opts.to) throw new Error('--watch-branch goes with neither --mark, --next, --from nor --to: it compares the live branch with another one and marks nothing.');
    if (!BRANCH_NAME.test(opts.watch)) throw new Error(`--watch-branch needs a branch name like ptr or ptr2, not "${opts.watch}".`);
  }
  opts.root = path.resolve(opts.root);
  return opts;
}

// The branch of the client the active addons target, unless --branch says otherwise.
function pickBranch(ws, given) {
  if (given) return given;
  const active = Object.values(ws.addons).filter((a) => a && a.active === true);
  const flavors = [...new Set(active.flatMap((a) => [].concat(a.flavor || [])))];
  const branches = [...new Set(flavors.map((f) => FLAVOR_BRANCH[f]).filter(Boolean))];
  if (branches.length === 1) return branches[0];
  if (branches.length > 1) throw new Error(`Your active addons target several clients (${branches.join(', ')}): pass --branch <one of them>.`);
  throw new Error(
    `No Gethe branch known for the client(s) your active addons target (${flavors.join(', ') || 'none'}): ` +
      'pass --branch (live, forever, classic_era, classic, classic_anniversary...).'
  );
}

function makeGit(source) {
  return (...args) => {
    const r = spawnSync('git', ['-c', 'core.quotepath=false', '-C', source, ...args], { encoding: 'utf8' });
    return { ok: !r.error && r.status === 0, out: (r.stdout || '').trim(), err: (r.stderr || '').trim() };
  };
}

function revOf(git, ref) {
  const r = git('rev-parse', '--verify', '--quiet', `${ref}^{commit}`);
  return r.ok ? r.out : null;
}

function versionOf(git, ref) {
  const r = git('cat-file', '-p', `${ref}:version.txt`);
  return r.ok ? r.out : '?';
}

// The product a branch's export workflow mirrors ("product: wowf"), or null.
function productOf(git, ref) {
  const r = git('cat-file', '-p', `${ref}:.github/workflows/export.yml`);
  if (!r.ok) return null;
  const m = /^\s*product:\s*['"]?([\w.-]+)/m.exec(r.out);
  return m ? m[1] : null;
}

// A warning when the test branch mirrors something other than a test realm of the live product
// (wowt for wow, wow_classic_ptr for wow_classic: the live name and a suffix), else null.
function productWarning(liveProduct, testProduct, branch, next) {
  if (!liveProduct || !testProduct) return null;
  if (testProduct === liveProduct) {
    return `[WARN] ${next} mirrors the live product itself ("${testProduct}"): it can only follow live, so it previews nothing.`;
  }
  if (testProduct.startsWith(liveProduct)) return null;
  return `[WARN] ${next} mirrors the product "${testProduct}", not a test realm of ${branch}'s live product "${liveProduct}" ` +
    `(.github/workflows/export.yml): whatever build it carries, it is no preview of the next ${branch} patch. ` +
    'Watch the live branch for new builds instead.';
}

function mark(git, branch, to, tag) {
  const current = git('symbolic-ref', '--short', 'HEAD').out;
  if (current !== branch) throw new Error(`The clone is on "${current}", not "${branch}": nothing moved.`);
  if (git('status', '--porcelain').out) throw new Error('The clone has local changes: nothing moved.');
  if (!git('merge', '--ff-only', '--quiet', to).ok) throw new Error(`Couldn't move the clone forward (merge --ff-only ${to}).`);
  git('tag', '-f', tag, to);
  return `Clone moved forward and ${tag} set on ${versionOf(git, tag)}.`;
}

// Every .lua, .xml and .toc of the declared addons that are on disk.
function ourFiles(ws) {
  const out = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.isDirectory()) {
        if (e.name !== '.git') walk(path.join(dir, e.name));
      } else if (/\.(lua|xml|toc)$/i.test(e.name)) out.push(path.join(dir, e.name));
    }
  };
  for (const name of Object.keys(ws.addons)) {
    const dir = path.join(ws.root, name);
    if (fs.existsSync(dir)) walk(dir);
  }
  return out;
}

const IN_GAME =
  'Gethe mirrors the UI code only: changes to game data, assets and server behavior don\'t show here. ' +
  'Those you check in game.';

function report(opts, git, branch, from, to) {
  const files = ourFiles(loadWorkspace(opts.root));
  if (files.length === 0) throw new Error('None of the addons in addons.json is on disk: nothing to search.');
  const lua = findLua(opts.root);
  const scratch = makeScratch();
  try {
    const list = scratch.write('files.txt', files.join('\n') + '\n');
    const args = ['--src', opts.source, '--from', from, '--to', to, '--files', list, '--root', opts.root];
    const r = runLua(lua, 'ui_report.lua', args, opts.root);
    return { code: r.code === 0 ? 0 : 1, lines: r.lines };
  } finally {
    scratch.dispose();
  }
}

// The look-ahead: origin/<branch> (live) against origin/<test branch>. The clone usually follows
// one branch only, so the test branch is fetched by name into its own remote ref.
function previewNext(opts, git, branch) {
  const next = NEXT_BRANCH[branch];
  if (!next) throw new Error(`No test-realm branch known for ${branch}: nothing to look ahead to.`);
  const out = [];
  if (opts.fetch) {
    const shallow = git('rev-parse', '--is-shallow-repository').out === 'true' ? ['--depth', '1'] : [];
    git('fetch', '--quiet', ...shallow, 'origin', branch);
    if (!git('fetch', '--quiet', ...shallow, 'origin', `+refs/heads/${next}:refs/remotes/origin/${next}`).ok && !revOf(git, `origin/${next}`)) {
      throw new Error(`Couldn't fetch origin/${next}: Gethe may have no test-realm branch for ${branch} right now.`);
    }
  }
  const from = revOf(git, `origin/${branch}`) ? `origin/${branch}` : 'HEAD';
  const to = `origin/${next}`;
  if (!revOf(git, to)) throw new Error(`No origin/${next} in the clone yet: run without --no-fetch once.`);
  const live = versionOf(git, from);
  const test = versionOf(git, to);
  const build = (v) => Number(String(v).split('.').pop()) || 0;
  const warning = productWarning(productOf(git, from) || LIVE_PRODUCT[branch], productOf(git, to), branch, next);
  if (warning) out.push(warning);
  out.push(`Looking ahead on ${branch}: live is ${live}, the test realm (${next}) is ${test}.`);
  if (revOf(git, from) === revOf(git, to) || build(test) <= build(live)) {
    out.push(`The test realm is not ahead of live: no next patch to preview yet.`, '', IN_GAME);
    return { code: 0, text: out.join('\n') };
  }
  const r = report(opts, git, branch, from, to);
  out.push(...r.lines, '', IN_GAME, '', 'A preview only: a test-realm build can still change before it ships, and nothing was marked as read.');
  return { code: r.code, text: out.join('\n') };
}

// ---- --watch-branch -----------------------------------------------------------------------------

// The tag words of a snapshot, its members' included: a flag by its name (HasRestrictions), a tag
// that carries a value as name=value (SecretArguments=AllowedWhenTainted).
function tagWordsOf(snap) {
  const out = new Set();
  const add = (tags) => {
    for (const [k, v] of Object.entries(tags || {})) out.add(v ? `${k}=${v}` : k);
  };
  add(snap.tags);
  for (const list of Object.values(snap.lists)) for (const m of list) add(m.tags);
  return out;
}

// The tag words the watched branch uses and the live one doesn't use anywhere: word -> [api].
function newTagWords(liveIdx, watchIdx) {
  const live = new Set();
  for (const s of liveIdx.values()) for (const w of tagWordsOf(s)) live.add(w);
  const out = new Map();
  for (const s of watchIdx.values()) {
    for (const w of tagWordsOf(s)) {
      if (live.has(w)) continue;
      if (!out.has(w)) out.set(w, []);
      out.get(w).push(s.api);
    }
  }
  return out;
}

function listed(list, max, fmt) {
  const out = list.slice(0, max).map(fmt);
  if (list.length > max) out.push(`  (+${list.length - max} more)`);
  return out.length ? out : ['  none.'];
}

// origin/<branch> against origin/<watch>, read from git: nothing in the clone moves.
function watchBranch(opts, git, branch) {
  const watch = opts.watch;
  if (watch === branch) throw new Error(`--watch-branch ${watch} is the branch the clone follows: name another one (ptr, ptr2, live...).`);
  const out = [];
  if (opts.fetch) {
    const shallow = git('rev-parse', '--is-shallow-repository').out === 'true' ? ['--depth', '1'] : [];
    if (!git('fetch', '--quiet', ...shallow, 'origin', branch).ok) out.push(`[WARN] couldn't fetch origin/${branch}; working from the last one fetched.`);
    if (!git('fetch', '--quiet', ...shallow, 'origin', `+refs/heads/${watch}:refs/remotes/origin/${watch}`).ok && !revOf(git, `origin/${watch}`)) {
      throw new Error(`Couldn't fetch origin/${watch}: is it a branch of Gethe/wow-ui-source (ptr, ptr2, live, beta...)?`);
    }
  }
  const from = revOf(git, `origin/${branch}`) ? `origin/${branch}` : 'HEAD';
  const to = `origin/${watch}`;
  if (!revOf(git, to)) throw new Error(`No origin/${watch} in the clone yet: run without --no-fetch once.`);
  const indexAt = (ref) => A.indexOf(D.docEntries(commitDocFiles(opts.source, revOf(git, ref)), { all: true }));
  const liveIdx = indexAt(from);
  const watchIdx = indexAt(to);
  const d = A.diffIndexes(liveIdx, watchIdx);
  out.push(`Watching ${watch} from ${branch}: ${branch} is ${versionOf(git, from)}, ${watch} is ${versionOf(git, to)}. ` +
    `Generated API docs only: ${liveIdx.size} entries against ${watchIdx.size}; ${d.changed.length} documented on both changed, ` +
    `${d.removed.length} only on ${branch}, ${d.added.length} only on ${watch}.`);

  // [1] what your code uses: changed on the other branch, or not there at all
  const what = new Map();
  for (const c of d.changed) what.set(c.api, { text: A.changeText(c), secrecy: c.secrecy, kind: c.kind });
  for (const s of d.removed) what.set(s.api, { text: `not documented on ${watch}`, secrecy: false, kind: s.kind });
  const snapOf = (api) => watchIdx.get(api) || liveIdx.get(api);
  const code = searchOurCode(opts, [...what.keys()].map(snapOf));
  const ours = [...code.found].map(([api, h]) => ({ api, ...what.get(api), ...h }))
    .sort((a, b) => (b.secrecy - a.secrecy) || (a.weak - b.weak) || a.api.localeCompare(b.api));
  out.push('', `[1] USED BY YOUR ADDONS, DIFFERENT ON ${watch.toUpperCase()} (${ours.length}, ${code.files} files searched)`);
  if (ours.length === 0) out.push('  none.');
  for (const o of ours) {
    out.push(`  ${o.secrecy ? '[TAGS] ' : ''}${o.kind} ${o.api}${o.weak ? ' (method name: maybe another object\'s)' : ''}: ${o.text}  [${o.count} line${o.count === 1 ? '' : 's'}]`);
    out.push(...o.hits.map((h) => `      ${h}`));
  }

  // [2] secrecy and argument tags that moved on names both branches document, yours first
  const tagged = d.changed.filter((c) => c.secrecy).sort((a, b) => (code.found.has(b.api) - code.found.has(a.api)) || a.api.localeCompare(b.api));
  out.push('', `[2] SECRECY AND ARGUMENT TAGS CHANGED ON NAMES BOTH DOCUMENT (${tagged.length})`);
  out.push(...listed(tagged, 60, (c) => `  ${code.found.has(c.api) ? '* ' : ''}${c.kind} ${c.api}: ${c.tags.join(', ')}`));

  // [3] tag names and values new upstream: what a tightening looks like before it reaches you
  const fresh = [...newTagWords(liveIdx, watchIdx)].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]));
  out.push('', `[3] TAGS ${watch.toUpperCase()} USES THAT ${branch.toUpperCase()} HAS NOWHERE (${fresh.length})`);
  out.push(...listed(fresh, 30, ([word, apis]) => {
    const mine = apis.filter((api) => code.found.has(api));
    return `  ${word}: ${apis.length} entr${apis.length === 1 ? 'y' : 'ies'} (${apis.slice(0, 3).join(', ')}${apis.length > 3 ? ', ...' : ''})${mine.length ? `; yours: ${mine.join(', ')}` : ''}`;
  }));

  out.push('', `Declared by the generated docs only, on another branch: a tag there is a reason to look again at what ${branch} does, never a measurement. ` +
    'Server-side changes and hotfixes never show here. Nothing was marked as read.', '', IN_GAME);
  return { code: 0, text: out.join('\n') };
}

function run(opts) {
  const ws = loadWorkspace(opts.root);
  const branch = pickBranch(ws, opts.branch);
  opts.source = opts.source ? path.resolve(opts.source) : path.join(opts.root, 'Documentation', `wow-ui-source-${branch}`);
  if (!fs.existsSync(path.join(opts.source, 'version.txt'))) {
    throw new Error(
      `No clone of Blizzard's UI source in ${opts.source}. Get it with:\n` +
        `  git clone --depth 1 --branch ${branch} https://github.com/Gethe/wow-ui-source.git "${opts.source}"`
    );
  }
  const git = makeGit(opts.source);
  if (opts.next) return previewNext(opts, git, branch);
  if (opts.watch !== undefined) return watchBranch(opts, git, branch);
  const tag = `wow-addon-dev/reviewed-${branch}`;
  const out = [];
  if (opts.fetch && !(opts.from && opts.to) && !git('fetch', '--quiet', 'origin', branch).ok) {
    out.push(`[WARN] couldn't fetch origin/${branch}; working from the last one fetched.`);
  }
  const to = opts.to || `origin/${branch}`;
  if (!revOf(git, to)) throw new Error(`Unknown revision: ${to}`);
  if (opts.mark) return { code: 0, text: [...out, mark(git, branch, to, tag)].join('\n') };
  let from = opts.from;
  if (!from) {
    from = revOf(git, tag) ? tag : 'HEAD';
    if (from === 'HEAD') out.push(`[NOTE] no ${tag} mark yet: starting from the clone's HEAD.`);
  }
  if (!revOf(git, from)) throw new Error(`Unknown revision: ${from}`);
  if (revOf(git, from) === revOf(git, to)) {
    out.push(`Nothing new in the UI: ${versionOf(git, to)} is the latest build Gethe published on ${branch}.`, '', IN_GAME);
    return { code: 0, text: out.join('\n') };
  }
  const r = report(opts, git, branch, from, to);
  out.push(...r.lines, '', IN_GAME);
  if (r.code === 0 && !opts.from && !opts.to) out.push('', 'Once you have read it: /wow-addon-dev:patch-diff --mark (moves the clone and the mark forward).');
  return { code: r.code, text: out.join('\n') };
}

function main(argv) {
  try {
    const { code, text } = run(parseArgs(argv));
    console.log(text);
    return code;
  } catch (err) {
    console.error(err.message);
    return 1;
  }
}

if (require.main === module) process.exitCode = main(process.argv.slice(2));

module.exports = { main, parseArgs, pickBranch, run, productWarning, newTagWords };
