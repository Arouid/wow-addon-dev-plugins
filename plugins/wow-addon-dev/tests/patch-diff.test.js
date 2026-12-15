'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { main, parseArgs, pickBranch, productWarning } = require('../scripts/patch-diff');
const { findLua, makeScratch, runLua } = require('../scripts/lib/lua');

const LUA = (() => {
  try {
    return findLua(os.tmpdir());
  } catch {
    return null;
  }
})();
const HAS_GIT = !spawnSync('git', ['--version']).error;
const needsLua = LUA ? {} : { skip: 'no Lua 5.1 found: set WOW_ELUNE_DIR to an unzipped Elune to run this' };
const needsBoth = LUA && HAS_GIT ? {} : { skip: 'needs a Lua 5.1 and git' };
const needsGit = HAS_GIT ? {} : { skip: 'needs git' };
const GIT_ENV = { GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.com', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.com' };

function write(root, rel, text) {
  const file = path.join(root, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
}

function git(cwd, ...args) {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, ...GIT_ENV } });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`);
  return r.stdout.trim();
}

function run(args) {
  const out = [];
  const log = console.log;
  const error = console.error;
  console.log = (s) => out.push(String(s));
  console.error = (s) => out.push(String(s));
  try {
    return { code: main(args), out: out.join('\n') };
  } finally {
    console.log = log;
    console.error = error;
  }
}

const ws = (addons) => ({ addons });

test('the branch comes from the active addons, or from --branch', () => {
  assert.equal(pickBranch(ws({ A: { flavor: 'forever', active: true } })), 'forever');
  assert.equal(pickBranch(ws({ A: { flavor: 'retail', active: true }, B: { flavor: 'classic_era' } })), 'live');
  assert.equal(pickBranch(ws({ A: { flavor: ['classic_era', 'retail'], active: true } }), 'live'), 'live');
  assert.throws(() => pickBranch(ws({ A: { flavor: ['classic_era', 'retail'], active: true } })), /several clients \(classic_era, live\)/);
  assert.throws(() => pickBranch(ws({ A: { flavor: 'mists', active: true } })), /pass --branch/);
});

test('no clone: the error gives the command to get one', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wad-pd-'));
  write(root, 'addons.json', JSON.stringify({ addons: { A: { kind: 'addon', flavor: 'forever', active: true } } }));
  const r = run(['--root', root]);
  assert.equal(r.code, 1);
  assert.match(r.out, /git clone --depth 1 --branch forever https:\/\/github\.com\/Gethe\/wow-ui-source\.git/);
});

test('the Lua tests of the diff reader pass', needsLua, () => {
  const plugin = path.join(__dirname, '..');
  const scratch = makeScratch();
  try {
    const list = scratch.write('t.txt', path.join(__dirname, 'lua', 'test_ui_diff.lua') + '\n');
    const r = runLua(LUA, 'run_tests.lua', [plugin.split(path.sep).join('/'), list], plugin);
    assert.equal(r.code, 0, r.lines.join('\n'));
    assert.match(r.lines.join('\n'), /check\(s\) passed, 0 failed/);
  } finally {
    scratch.dispose();
  }
});

// A tiny "Gethe" origin, a workspace with a clone of it, then a new build upstream.
function fixture() {
  const origin = fs.mkdtempSync(path.join(os.tmpdir(), 'wad-gethe-'));
  git(origin, 'init', '-q', '-b', 'forever');
  write(origin, 'version.txt', '1.60.1.1\n');
  write(origin, 'Interface/AddOns/Blizzard_Thing/Thing.lua', 'function ThingFrame_Open()\n\treturn 1;\nend\nTHING_LIMIT = 5;\n');
  git(origin, 'add', '-A');
  git(origin, 'commit', '-q', '-m', 'build 1');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wad-pdws-'));
  write(root, 'addons.json', JSON.stringify({ flavors: { forever: { interface: 16001 } }, addons: { Hello: { kind: 'addon', flavor: 'forever', active: true } } }));
  write(root, 'Hello/Hello.toc', '## Interface: 16001\nHello.lua\n');
  write(root, 'Hello/Hello.lua', 'if THING_LIMIT > 3 then\n  ThingFrame_Open()\nend\n');
  git(root, 'clone', '-q', '--branch', 'forever', origin, path.join('Documentation', 'wow-ui-source-forever'));
  write(origin, 'version.txt', '1.60.1.2\n');
  write(origin, 'Interface/AddOns/Blizzard_Thing/Thing.lua', 'THING_LIMIT = 10;\n');
  git(origin, 'commit', '-q', '-am', 'build 2');
  return root;
}

test('end to end: fetch, report what touches the addon, --mark, then nothing new', needsBoth, () => {
  const root = fixture();
  Object.assign(process.env, GIT_ENV);
  let r = run(['--root', root]);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /no wow-addon-dev\/reviewed-forever mark yet/);
  assert.match(r.out, /from 1\.60\.1\.1 .* to 1\.60\.1\.2/);
  assert.match(r.out, /\[1\] TOUCHES YOUR CODE.*\(2\)/);
  assert.match(r.out, /global set\s+THING_LIMIT\s+\(5;\s+->\s+10;\)/);
  assert.match(r.out, /REMOVED\s+function\s+ThingFrame_Open/);
  assert.match(r.out, /Hello\/Hello\.lua:2\s+ThingFrame_Open\(\)/);
  assert.match(r.out, /--mark/);

  r = run(['--root', root, '--mark']);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /reviewed-forever set on 1\.60\.1\.2/);

  r = run(['--root', root, '--no-fetch']);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /Nothing new in the UI: 1\.60\.1\.2/);
});

test('--next: previews the test-realm branch against live, and says so when there is none or it is not ahead', needsBoth, () => {
  const root = fixture();
  Object.assign(process.env, GIT_ENV);
  const clone = path.join(root, 'Documentation', 'wow-ui-source-forever');
  const origin = git(clone, 'remote', 'get-url', 'origin');
  let r = run(['--root', root, '--next']);
  assert.equal(r.code, 1);
  assert.match(r.out, /Couldn't fetch origin\/forever_ptr/);

  git(origin, 'checkout', '-q', '-b', 'forever_ptr');
  r = run(['--root', root, '--next']);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /live is 1\.60\.1\.2, the test realm \(forever_ptr\) is 1\.60\.1\.2/);
  assert.match(r.out, /not ahead of live/);

  write(origin, 'version.txt', '1.60.2.5\n');
  write(origin, 'Interface/AddOns/Blizzard_Thing/Thing.lua', 'THING_LIMIT = 20;\n');
  git(origin, 'commit', '-q', '-am', 'test realm build');
  const head = git(clone, 'rev-parse', 'HEAD');
  r = run(['--root', root, '--next']);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /the test realm \(forever_ptr\) is 1\.60\.2\.5/);
  assert.match(r.out, /global set\s+THING_LIMIT\s+\(10;\s+->\s+20;\)/);
  assert.match(r.out, /A preview only/);
  assert.equal(git(clone, 'rev-parse', 'HEAD'), head, 'the clone itself is not moved');
  assert.equal(git(clone, 'tag'), '', 'nothing is marked as read');

  assert.equal(run(['--root', root, '--next', '--mark']).code, 1);
  assert.doesNotMatch(r.out, /\[WARN\]/, 'no export.yml on either branch: nothing to warn about');

  // The test branch switched to another product (forever_ptr on 2026-12-03): a clear warning.
  const yml = (product) => `name: Extract interface files from CDN\njobs:\n  build:\n    steps:\n      - uses: Gethe/wow-ui-source@automation\n        with:\n          product: ${product}\n`;
  write(origin, '.github/workflows/export.yml', yml('wow_classic_beta'));
  git(origin, 'add', '-A');
  git(origin, 'commit', '-q', '-m', 'TACT product update');
  git(origin, 'checkout', '-q', 'forever');
  write(origin, '.github/workflows/export.yml', yml('wowf'));
  git(origin, 'add', '-A');
  git(origin, 'commit', '-q', '-m', 'Monitor wowf product');
  r = run(['--root', root, '--next']);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /\[WARN\] forever_ptr mirrors the product "wow_classic_beta", not a test realm of forever's live product "wowf"/);
});

test('--next: the product check knows a test realm from another product', () => {
  assert.equal(productWarning('wow', 'wowt', 'live', 'ptr'), null);
  assert.equal(productWarning('wow_classic_era', 'wow_classic_era_ptr', 'classic_era', 'classic_era_ptr'), null);
  assert.match(productWarning('wowf', 'wow_classic_beta', 'forever', 'forever_ptr'), /not a test realm of forever's live product "wowf"/);
  assert.match(productWarning('wowf', 'wowf', 'forever', 'forever_ptr'), /mirrors the live product itself/);
  assert.equal(productWarning(null, 'wowt', 'live', 'ptr'), null, 'unknown product: no guess');
});

test('--watch-branch: takes a branch name, and goes with neither --mark, --next, --from nor --to', () => {
  assert.equal(parseArgs(['--watch-branch', 'ptr2']).watch, 'ptr2');
  for (const more of [['--mark'], ['--next'], ['--from', 'a'], ['--to', 'b']]) {
    assert.throws(() => parseArgs(['--watch-branch', 'ptr2', ...more]), /--watch-branch goes with neither --mark, --next, --from nor --to/);
  }
  assert.throws(() => parseArgs(['--watch-branch', '+refs/heads/x:y']), /needs a branch name like ptr or ptr2/);
  assert.throws(() => parseArgs(['--watch-branch']), /--watch-branch needs a value/);
});

// Generated docs as Blizzard writes them, one Unit system with the given function entries.
const unitDocs = (fns) => `local Unit =\n{\n\tName = "Unit",\n\tType = "System",\n\tFunctions =\n\t{\n${fns.map((f) => `\t\t${f},`).join('\n')}\n\t},\n\tEvents = {},\n\tTables = {},\n};\n`;
const DOCS = 'Interface/AddOns/Blizzard_APIDocumentationGenerated/UnitDocumentation.lua';

test('--watch-branch: the docs of another branch against live, your names first, then tags, then tags live has nowhere; nothing moves', needsGit, () => {
  const origin = fs.mkdtempSync(path.join(os.tmpdir(), 'wad-gethe-'));
  git(origin, 'init', '-q', '-b', 'forever');
  write(origin, 'version.txt', '1.60.1.1\n');
  write(origin, DOCS, unitDocs([
    '{ Name = "UnitHealth", Type = "Function", SecretReturns = true, Returns = { { Name = "health", Type = "number", Nilable = false } } }',
    '{ Name = "UnitOld", Type = "Function" }',
    '{ Name = "UnitQuiet", Type = "Function", SecretReturns = true }',
  ]));
  git(origin, 'add', '-A');
  git(origin, 'commit', '-q', '-m', 'forever build');
  git(origin, 'checkout', '-q', '-b', 'ptr2');
  write(origin, 'version.txt', '12.2.0.5\n');
  write(origin, DOCS, unitDocs([
    '{ Name = "UnitHealth", Type = "Function", SecretReturns = true, SecretReturnTags = "Quantity", Returns = { { Name = "health", Type = "number", Nilable = false } } }',
    '{ Name = "UnitQuiet", Type = "Function", SecretReturns = true, HasRestrictions = true }',
    '{ Name = "UnitNew", Type = "Function" }',
  ]));
  git(origin, 'commit', '-q', '-am', 'ptr2 build');
  git(origin, 'checkout', '-q', 'forever');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wad-pdws-'));
  write(root, 'addons.json', JSON.stringify({ addons: { Hello: { kind: 'addon', flavor: 'forever', active: true } } }));
  write(root, 'Hello/Hello.lua', 'local hp = UnitHealth("player")\nUnitOld()\n');
  const clone = path.join(root, 'Documentation', 'wow-ui-source-forever');
  git(root, 'clone', '-q', '--branch', 'forever', origin, clone);
  const head = git(clone, 'rev-parse', 'HEAD');

  const r = run(['--root', root, '--watch-branch', 'ptr2']);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /Watching ptr2 from forever: forever is 1\.60\.1\.1, ptr2 is 12\.2\.0\.5\. Generated API docs only: 3 entries against 3; 2 documented on both changed, 1 only on forever, 1 only on ptr2\./);
  assert.match(r.out, /\[1\] USED BY YOUR ADDONS, DIFFERENT ON PTR2 \(2, 1 files searched\)\n  \[TAGS\] function UnitHealth: \+SecretReturnTags=Quantity  \[1 line\]\n      Hello\/Hello\.lua:1/);
  assert.match(r.out, /  function UnitOld: not documented on ptr2  \[1 line\]/);
  assert.match(r.out, /\[2\] SECRECY AND ARGUMENT TAGS CHANGED ON NAMES BOTH DOCUMENT \(2\)\n  \* function UnitHealth: \+SecretReturnTags=Quantity\n  function UnitQuiet: \+HasRestrictions/);
  assert.match(r.out, /\[3\] TAGS PTR2 USES THAT FOREVER HAS NOWHERE \(2\)/);
  assert.match(r.out, /  SecretReturnTags=Quantity: 1 entry \(UnitHealth\); yours: UnitHealth/);
  assert.match(r.out, /  HasRestrictions: 1 entry \(UnitQuiet\)\n/);
  assert.match(r.out, /Nothing was marked as read/);
  assert.equal(git(clone, 'rev-parse', 'HEAD'), head, 'the clone itself is not moved');
  assert.equal(git(clone, 'tag'), '', 'nothing is marked as read');

  const same = run(['--root', root, '--watch-branch', 'forever']);
  assert.equal(same.code, 1);
  assert.match(same.out, /is the branch the clone follows/);
  const none = run(['--root', root, '--watch-branch', 'nope']);
  assert.equal(none.code, 1);
  assert.match(none.out, /Couldn't fetch origin\/nope/);
});
