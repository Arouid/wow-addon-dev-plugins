'use strict';
// api-study.js diff and history on made-up builds: the tag-level diff between two builds (from
// folders and from git commits), what it crosses with the ledger and the addons' code, and the
// history file that show and plan read. Modelled on what Forever builds 70707, 70755 and 71309 did
// to the damage meter, UNIT_COMBAT and C_Navigation; nothing of Blizzard's is read here.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const A = require('../scripts/lib/apidiff');
const D = require('../scripts/lib/apidocs');
const T = require('../scripts/lib/doctree');
const { main } = require('../scripts/api-study');

const HAS_GIT = !spawnSync('git', ['--version']).error;
const needsGit = HAS_GIT ? {} : { skip: 'needs git' };
const GIT_ENV = { GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.com', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.com' };
const GEN = 'Interface/AddOns/Blizzard_APIDocumentationGenerated';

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

// One build of a tiny damage meter. b = 100, 101 or 102.
function meterDocs(b) {
  const spec = b >= 101 ? 'SecretValue = true' : 'NeverSecret = true';
  const amount = b >= 101 ? ', SecretValue = true' : '';
  const range = b >= 101 ? 'RequiresPositionAccess = true,' : '';
  const pending = b >= 101 ? '{ Name = "IsPending", Type = "Function", Returns = { { Name = "pending", Type = "bool", Nilable = false } } },' : '';
  const old = b <= 101 ? '{ Name = "GetLegacy", Type = "Function" },' : '';
  const twenty = b >= 101 ? ', { Name = "Twenty", Type = "MeterKind", EnumValue = 3 }' : '';
  return `local DamageMeter =
{
	Name = "DamageMeter",
	Type = "System",
	Namespace = "C_DamageMeter",

	Functions =
	{
		{
			Name = "GetSession",
			Type = "Function",
			SecretArguments = "AllowedWhenUntainted",
			Returns =
			{
				{ Name = "session", Type = "MeterSession", Nilable = false },
			},
		},
		{
			Name = "GetRange",
			Type = "Function",
			${range}
			Returns = { { Name = "range", Type = "number", Nilable = true } },
		},
		${pending}
		${old}
	},

	Events =
	{
		{
			Name = "MeterReset",
			Type = "Event",
			LiteralName = "METER_RESET",
			SynchronousEvent = true,
			Payload = { { Name = "amount", Type = "number", Nilable = false${amount} } },
		},
	},

	Tables =
	{
		{ Name = "MeterSession", Type = "Structure", Fields = { { Name = "sources", Type = "table", InnerType = "MeterSource", Nilable = false } } },
		{ Name = "MeterSource", Type = "Structure", Fields = {
			{ Name = "specIconID", Type = "number", Nilable = false, ${spec} },
			{ Name = "isLocalPlayer", Type = "bool", Nilable = false, NeverSecret = true },
		} },
		{ Name = "MeterKind", Type = "Enumeration", Fields = { { Name = "Ten", Type = "MeterKind", EnumValue = 0 }${twenty} } },
	},
};

APIDocumentation:AddDocumentationTable(DamageMeter);
`;
}

function predicateDocs(b) {
  const extra = b >= 101 ? `
		{
			Name = "RequiresPositionAccess",
			Type = "Precondition",
			FailureMode = "ReturnNothing",
		},` : '';
  return `local MeterPredicates =
{
	Tables =
	{
	},

	Predicates =
	{
		{
			Name = "SecretWhenMeterRestricted",
			Type = "Secret",
		},${extra}
	},
};

APIDocumentation:AddDocumentationTable(MeterPredicates);
`;
}

function writeBuild(dir, b) {
  write(dir, 'version.txt', `1.60.1.${b}\n`);
  write(dir, `${GEN}/DamageMeterDocumentation.lua`, meterDocs(b));
  write(dir, `${GEN}/MeterPredicatesDocumentation.lua`, predicateDocs(b));
}

const LEDGER_HEAD = ['api', 'kind', 'system', 'file', 'line', 'families', 'tags', 'known', 'first_build', 'seen_build',
  'changed_build', 'prev_tags', 'gone_build', 'studied_on', 'studied_build', 'verdict', 'note'];
const ledgerRow = (api, kind, verdict, note) => [api, kind, 'DamageMeter', '', '1', 'hidden', '', 'yes', '1.60.1.100',
  '1.60.1.100', '', '', '', '2026-12-12', '1.60.1.100', verdict, note].join('\t');

// A workspace whose addon keeps C_DamageMeter in a local and listens to METER_RESET, a ledger at
// build 100 with one measured function and one probed structure, and trees/100, trees/101.
function workspace() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wad-apidiff-'));
  write(root, 'addons.json', JSON.stringify({ addons: { Probe: { kind: 'addon', flavor: 'forever', active: true } } }));
  write(root, 'Probe/Probe.lua', [
    'local dm = C_DamageMeter',
    'local session = dm and dm.GetSession()',
    'frame:RegisterEvent("METER_RESET")',
    'local r = C_DamageMeter.GetRange()',
  ].join('\n'));
  write(root, 'docs/research/apis.tsv', [LEDGER_HEAD.join('\t'),
    ledgerRow('C_DamageMeter.GetSession', 'function', 'measured', 'own row found in a fight, numbers hidden'),
    ledgerRow('MeterSource', 'structure', 'probe', 'specIconID never secret: to measure'),
  ].join('\n') + '\n');
  writeBuild(path.join(root, 'trees', '100'), 100);
  writeBuild(path.join(root, 'trees', '101'), 101);
  return root;
}

function quiet(fn) {
  const out = [];
  const log = console.log;
  const error = console.error;
  console.log = (s) => out.push(String(s));
  console.error = (s) => out.push(String(s));
  try {
    return { code: fn(), text: out.join('\n') };
  } finally {
    console.log = log;
    console.error = error;
  }
}
const run = (root, ...args) => quiet(() => main([...args, '--root', root]));

test('the diff engine names the tag that moved, member by member', () => {
  const root = workspace();
  const idx = (b) => A.indexOf(D.readDocs(path.join(root, 'trees', String(b)), { all: true }));
  const d = A.diffIndexes(idx(100), idx(101));
  const byApi = Object.fromEntries(d.changed.map((c) => [c.api, c]));
  assert.equal(A.changeText(byApi.MeterSource), 'specIconID NeverSecret -> SecretValue');
  assert.equal(A.changeText(byApi.METER_RESET), 'amount +SecretValue');
  assert.equal(A.changeText(byApi['C_DamageMeter.GetRange']), '+RequiresPositionAccess');
  assert.equal(A.changeText(byApi['Enum.MeterKind']), '+Twenty=3');
  assert.ok(byApi.MeterSource.secrecy && byApi.METER_RESET.secrecy && byApi['C_DamageMeter.GetRange'].secrecy);
  assert.ok(!byApi['Enum.MeterKind'].secrecy);
  assert.deepEqual(d.added.map((s) => s.api), ['C_DamageMeter.IsPending', 'RequiresPositionAccess']);
  // Reached through what changed: the session that holds the sources, and the function that returns it.
  const reached = A.affected(d, idx(100), idx(101));
  assert.deepEqual([...reached.keys()].sort(), ['C_DamageMeter.GetSession', 'MeterSession']);
  assert.match(reached.get('C_DamageMeter.GetSession')[0], /^MeterSource: specIconID NeverSecret -> SecretValue$/);
  const s = A.summary(d);
  assert.equal(s.secrecy, 3);
  assert.equal(s.predicates, 1);
});

test('diff between two tree folders: measured facts first, then our code, then the tags', () => {
  const root = workspace();
  const r = run(root, 'diff', '--trees', 'trees', '--from', '100', '--to', '101');
  assert.equal(r.code, 0, r.text);
  assert.match(r.text, /API docs diff: 1\.60\.1\.100 -> 1\.60\.1\.101 \(from: given\)/);
  assert.match(r.text, /SECRECY OR RESTRICTION: 3 entries changed tags/);
  const one = r.text.slice(r.text.indexOf('[1]'), r.text.indexOf('[2]'));
  assert.match(one, /\(1\)/);
  assert.match(one, /C_DamageMeter\.GetSession \(measured 2026-12-12\): via MeterSource: specIconID NeverSecret -> SecretValue/);
  const two = r.text.slice(r.text.indexOf('[2]'), r.text.indexOf('[3]'));
  assert.match(two, /C_DamageMeter\.GetSession: via MeterSource/);
  assert.match(two, /Probe\/Probe\.lua:2 .*\[through a local\]/);
  assert.match(two, /METER_RESET: amount \+SecretValue/);
  assert.match(two, /Probe\/Probe\.lua:3/);
  assert.match(two, /C_DamageMeter\.GetRange: \+RequiresPositionAccess/);
  const three = r.text.slice(r.text.indexOf('[3]'), r.text.indexOf('[4]'));
  assert.match(three, /~ structure MeterSource: specIconID NeverSecret -> SecretValue/);
  assert.match(three, /\+ predicate RequiresPositionAccess: FailureMode=ReturnNothing;Type=Precondition/);
  const four = r.text.slice(r.text.indexOf('[4]'), r.text.indexOf('[5]'));
  assert.match(four, /~ enum Enum\.MeterKind: \+Twenty=3/);
  assert.match(four, /\+ function C_DamageMeter\.IsPending/);
  assert.match(r.text, /\[5\] STUDIED IN THE LEDGER.*\n\s+MeterSource \(probe, 2026-12-12\): specIconID NeverSecret -> SecretValue/);

  const j = JSON.parse(run(root, 'diff', '--trees', 'trees', '--from', '100', '--to', '101', '--json').text);
  assert.equal(j.from.version, '1.60.1.100');
  assert.equal(j.counts.secrecy, 3);
  assert.deepEqual(j.measured.map((m) => m.api), ['C_DamageMeter.GetSession']);

  // No --from: the ledger's build when it is older than --to; no --to: the newest folder.
  const def = run(root, 'diff', '--trees', 'trees');
  assert.match(def.text, /1\.60\.1\.100 -> 1\.60\.1\.101 \(from: the build apis\.tsv was last indexed on\)/);
  // Two folders given as paths work without --trees.
  const paths = run(root, 'diff', '--from', 'trees/100', '--to', 'trees/101');
  assert.match(paths.text, /\+ predicate RequiresPositionAccess/);
  assert.equal(run(root, 'diff', '--trees', 'trees', '--from', '99', '--to', '101').code, 1);
});

test('diff and history read builds from git commits by their build number', needsGit, () => {
  const root = workspace();
  const repo = path.join(root, 'uisrc');
  fs.mkdirSync(repo);
  git(repo, 'init', '-q', '-b', 'forever');
  for (const b of [100, 101]) {
    writeBuild(repo, b);
    git(repo, 'add', '-A');
    git(repo, 'commit', '-q', '-m', `1.60.1 (${b})`);
    if (b === 100) {
      write(repo, 'README.md', 'not a build\n');
      git(repo, 'add', '-A');
      git(repo, 'commit', '-q', '-m', 'Monitor product');
    }
  }
  assert.deepEqual(T.gitBuilds(repo, 'HEAD').map((b) => b.version), ['1.60.1.100', '1.60.1.101']);
  assert.equal(T.resolveRev(repo, '1.60.1.100', 'forever').version, '1.60.1.100');
  const r = run(root, 'diff', '--uisource', 'uisrc', '--from', '100', '--to', '101');
  assert.equal(r.code, 0, r.text);
  assert.match(r.text, /1\.60\.1\.100 \([0-9a-f]{8}\) -> 1\.60\.1\.101 \([0-9a-f]{8}\)/);
  assert.match(r.text, /~ structure MeterSource: specIconID NeverSecret -> SecretValue/);
  // Defaults: --to is the head; --from the ledger's build.
  const def = run(root, 'diff', '--uisource', 'uisrc');
  assert.match(def.text, /from: the build apis\.tsv was last indexed on/);
  // The same history from git as from the folders.
  run(root, 'history', '--uisource', 'uisrc', '--out', 'git.tsv');
  run(root, 'history', '--trees', 'trees', '--out', 'trees.tsv');
  assert.equal(fs.readFileSync(path.join(root, 'git.tsv'), 'utf8'), fs.readFileSync(path.join(root, 'trees.tsv'), 'utf8'));
  assert.equal(run(root, 'diff', '--uisource', 'uisrc', '--from', '555', '--to', '101').code, 1);
});

test('history: one row per entry, carried on build by build, read by show, plan and status', () => {
  const root = workspace();
  let r = run(root, 'history', '--trees', 'trees');
  assert.equal(r.code, 0, r.text);
  assert.match(r.text, /builds 1\.60\.1\.100 to 1\.60\.1\.101 \(2 in all, 2 read now\)/);
  assert.match(r.text, /secrecy or restriction tag or a predicate: 101/);
  const file = path.join(root, 'docs/research/apis-history.tsv');
  const text = () => fs.readFileSync(file, 'utf8');
  assert.match(text(), /^api\tkind\tfirst_build\tgone_build\tchanged_builds\tchanges\n#builds\tmeta\t1\.60\.1\.100\t\t\t1\.60\.1\.100,1\.60\.1\.101\n/);
  assert.match(text(), /\nMeterSource\tstructure\t1\.60\.1\.100\t\t101\t101: specIconID NeverSecret -> SecretValue\n/);
  assert.match(text(), /\nRequiresPositionAccess\tpredicate\t1\.60\.1\.101\t\t\t101: added\n/);
  assert.match(text(), /\nC_DamageMeter\.GetSession\tfunction\t1\.60\.1\.100\t\t\t\n/);
  // Nothing new: nothing written.
  assert.match(run(root, 'history', '--trees', 'trees').text, /already at 1\.60\.1\.101: nothing new/);
  // Build 102 drops GetLegacy: the file carries on from 101, only the rows that moved change.
  writeBuild(path.join(root, 'trees', '102'), 102);
  const before = text().split('\n');
  r = run(root, 'history', '--trees', 'trees');
  assert.match(r.text, /3 in all, 1 read now/);
  const after = text().split('\n');
  const moved = after.filter((l) => !before.includes(l));
  assert.deepEqual(moved.map((l) => l.split('\t')[0]), ['#builds', 'C_DamageMeter.GetLegacy']);
  assert.match(text(), /\nC_DamageMeter\.GetLegacy\tfunction\t1\.60\.1\.100\t1\.60\.1\.102\t\t102: removed\n/);
  // The same file from scratch.
  run(root, 'history', '--trees', 'trees', '--out', 'again.tsv');
  assert.equal(fs.readFileSync(path.join(root, 'again.tsv'), 'utf8'), text());

  // show: the entry's line, and the line of the structure it hands back two levels down.
  write(root, 'Documentation/wow-ui-source-forever/version.txt', '1.60.1.102\n');
  write(root, `Documentation/wow-ui-source-forever/${GEN}/DamageMeterDocumentation.lua`, meterDocs(102));
  write(root, `Documentation/wow-ui-source-forever/${GEN}/MeterPredicatesDocumentation.lua`, predicateDocs(102));
  const show = run(root, 'show', 'C_DamageMeter.GetSession', '--skills', 'trees');
  assert.match(show.text, /history \(apis-history\.tsv, 100 to 102\): in 100, the oldest build read \| no change up to 102/);
  assert.match(show.text, /history of MeterSource: 101: specIconID NeverSecret -> SecretValue/);
  const pred = run(root, 'show', 'RequiresPositionAccess');
  assert.match(pred.text, /history \(apis-history\.tsv, 100 to 102\): 101: added/);
  assert.match(pred.text, /carried by 1 entry:\s+C_DamageMeter\.GetRange/);
  const plan = run(root, 'plan', '--api', 'MeterSource', '--again');
  assert.match(plan.text, /history: 101: specIconID NeverSecret -> SecretValue/);
  assert.match(run(root, 'status').text, /History: .*apis-history\.tsv: \d+ entries, 3 builds \(1\.60\.1\.100 to 1\.60\.1\.102\)/);
});
