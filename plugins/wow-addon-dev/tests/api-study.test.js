'use strict';
// The API study ledger (scripts/api-study.js) on a made-up UI source: the docs parser, the tag
// families, the index across two builds, the plan, mark and show. No clone and no Lua needed.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const D = require('../scripts/lib/apidocs');
const L = require('../scripts/lib/apiledger');
const { main } = require('../scripts/api-study');

function write(root, rel, text) {
  const file = path.join(root, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
}

const UI = 'Documentation/wow-ui-source-forever';
const GEN = `${UI}/Interface/AddOns/Blizzard_APIDocumentationGenerated`;

const UNIT_DOCS = (castTag) => `local Unit =
{
	Name = "Unit",
	Type = "System",
	Environment = "All",

	Functions =
	{
		{
			Name = "UnitCastingDuration",
			Type = "Function",
			${castTag}
			SecretArguments = "AllowedWhenUntainted",

			Arguments =
			{
				{ Name = "unit", Type = "UnitToken", Nilable = false },
			},

			Returns =
			{
				{ Name = "duration", Type = "LuaDurationObject", Nilable = true },
			},
		},
		{
			Name = "UnitChannelDuration",
			Type = "Function",
			SecretArguments = "AllowedWhenUntainted",

			Arguments =
			{
				{ Name = "unit", Type = "UnitToken", Nilable = false, NeverSecret = true },
			},

			Returns =
			{
				{ Name = "duration", Type = "LuaDurationObject", Nilable = true },
			},
		},
		{
			Name = "UnitIsAFK",
			Type = "Function",
		},
	},

	Events =
	{
		{
			Name = "UnitCombat",
			Type = "Event",
			LiteralName = "UNIT_COMBAT",
			SecretPayloads = true,
			Payload =
			{
				{ Name = "unitTarget", Type = "UnitToken", Nilable = false, NeverSecret = true },
				{ Name = "amount", Type = "number", Nilable = false, ConditionalSecret = true },
			},
		},
	},

	Tables =
	{
		{
			Name = "MeterRow",
			Type = "Structure",
			Fields =
			{
				{ Name = "isLocalPlayer", Type = "bool", Nilable = false, NeverSecret = true },
				{ Name = "totalAmount", Type = "number", Nilable = false, Default = -1 },
			},
		},
		{
			Name = "PlainRow",
			Type = "Structure",
			Fields =
			{
				{ Name = "id", Type = "number", Nilable = false },
			},
		},
	},
};

APIDocumentation:AddDocumentationTable(Unit);
`;

const BAR_DOCS = `local SimpleStatusBarAPI =
{
	Name = "SimpleStatusBarAPI",
	Type = "ScriptObject",
	Environment = "All",

	Functions =
	{
		{
			Name = "GetValue",
			Type = "Function",
			SecretReturnsForAspect = { Enum.SecretAspect.BarValue },

			Arguments =
			{
			},

			Returns =
			{
				{ Name = "value", Type = "number", Nilable = false },
			},
		},
		{
			Name = "SetValue",
			Type = "Function",
			SecretArguments = "AllowedWhenTainted",
			SecretArgumentsAddAspect = { Enum.SecretAspect.BarValue },

			Arguments =
			{
				{ Name = "value", Type = "number", Nilable = false },
			},
		},
		{
			Name = "GetFillStyle",
			Type = "Function",

			Returns =
			{
				{ Name = "fillStyle", Type = "StatusBarFillStyle", Nilable = false },
			},
		},
	},

	Events =
	{
	},

	Tables =
	{
	},
};

APIDocumentation:AddDocumentationTable(SimpleStatusBarAPI);
`;

const AURA_DOCS = `local UnitAuras =
{
	Name = "UnitAuras",
	Type = "System",
	Namespace = "C_UnitAuras",

	Functions =
	{
		{
			Name = "GetAuraDuration",
			Type = "Function",
			SecretArguments = "AllowedWhenTainted",
			SecretWhenUnitAuraRestricted = true,
			RequiresUnitAuraAccess = true,
		},
		{
			Name = "CancelAura",
			Type = "Function",
			HasRestrictions = true,
			SecureHooksAllowed = false,
		},
	},
};
`;

// A doc file whose table has no Name: shared structures and the predicates other files' tags name.
const SHARED_DOCS = `local SpellShared =
{
	Tables =
	{
		{
			Name = "SpellCooldownInfo",
			Type = "Structure",
			Fields =
			{
				{ Name = "startTime", Type = "number", Nilable = false },
				{ Name = "isActive", Type = "bool", Nilable = false, NeverSecret = true },
			},
		},
	},

	Predicates =
	{
		{
			Name = "SecretWhenUnitAuraRestricted",
			Type = "Secret",
			Documentation = { "Hidden while auras are restricted." },
		},
		{
			Name = "RequiresUnitAuraAccess",
			Type = "Precondition",
			FailureMode = "ReturnNothing",
		},
	},
};

APIDocumentation:AddDocumentationTable(SpellShared);
`;

const ANIM_DOCS = `local SimpleAnimAPI =
{
	Name = "SimpleAnimAPI",
	Type = "ScriptObject",

	Functions =
	{
		{
			Name = "GetProgress",
			Type = "Function",
			ChecksForbiddenAspects = { { Argument = "self", Aspect = Enum.ForbiddenAspect.QueryAnimationProgress } },
			Returns = { { Name = "progress", Type = "number", Nilable = false } },
		},
	},
};
`;

// A workspace with an addon that names UnitCastingDuration, a CLAUDE.md naming UNIT_COMBAT, and a
// UI source clone at build 100 (castTag decides whether UnitCastingDuration is tagged).
function workspace(castTag = 'SecretReturns = true,') {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wad-apistudy-'));
  write(root, 'addons.json', JSON.stringify({ addons: { Probe: { kind: 'addon', flavor: 'forever', active: true } } }));
  write(root, 'CLAUDE.md', 'UNIT_COMBAT hides only its amount.\n');
  write(root, 'Probe/Probe.lua', 'local d = UnitCastingDuration("target")\n');
  write(root, `${UI}/version.txt`, '1.60.1.100\n');
  write(root, `${GEN}/UnitDocumentation.lua`, UNIT_DOCS(castTag));
  write(root, `${GEN}/SimpleStatusBarAPIDocumentation.lua`, BAR_DOCS);
  write(root, `${GEN}/UnitAuraDocumentation.lua`, AURA_DOCS);
  write(root, `${GEN}/SpellSharedDocumentation.lua`, SHARED_DOCS);
  write(root, `${UI}/Interface/AddOns/Blizzard_CastingBar/CastingBar.lua`, [
    'local d = UnitChannelDuration(self.unit)',
    'self:RegisterUnitEvent("UNIT_COMBAT", unit)',
  ].join('\n'));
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

// --skills: an empty folder, so that the plugin's real skills don't decide what is "known".
const run = (root, ...args) => {
  fs.mkdirSync(path.join(root, 'no-skills'), { recursive: true });
  return quiet(() => main([...args, '--root', root, '--skills', 'no-skills']));
};
const ledger = (root) => L.parseTsv(fs.readFileSync(path.join(root, 'docs/research/apis.tsv'), 'utf8'));
const row = (root, api) => ledger(root).find((r) => r.api === api);

test('the parser reads nested tables, dotted names, negative numbers and lines', () => {
  const [systems] = [D.parseDocFile(UNIT_DOCS('SecretReturns = true,'))];
  assert.equal(systems.length, 1);
  const unit = systems[0];
  assert.equal(unit.Name, 'Unit');
  assert.equal(unit.Functions.length, 3);
  assert.equal(unit.Functions[0].SecretReturns, true);
  assert.equal(unit.Functions[0].$line, 9);
  assert.equal(unit.Tables[0].Fields[1].Default, -1);
  const bar = D.parseDocFile(BAR_DOCS)[0];
  assert.deepEqual(bar.Functions[0].SecretReturnsForAspect, ['Enum.SecretAspect.BarValue']);
  assert.deepEqual(bar.Events, []);
});

test('readDocs names entries by namespace, script object or global, and splits argument tags', () => {
  const root = workspace();
  const entries = D.readDocs(path.join(root, UI));
  const names = entries.map((e) => e.api);
  assert.ok(names.includes('C_UnitAuras.GetAuraDuration'));
  assert.ok(names.includes('SimpleStatusBarAPI:SetValue'));
  assert.ok(names.includes('UnitCastingDuration'));
  assert.ok(names.includes('UNIT_COMBAT'));
  assert.ok(names.includes('MeterRow'));
  assert.ok(!names.includes('PlainRow'), 'a structure with no tag is not an entry');
  const channel = entries.find((e) => e.api === 'UnitChannelDuration');
  assert.deepEqual(channel.argTags, { NeverSecret: ['unit'] });
  assert.deepEqual(channel.fields, {});
  assert.equal(D.formatTags(channel.tags, channel.fields, channel.argTags), 'SecretArguments=AllowedWhenUntainted;args:NeverSecret=unit');
  const bar = entries.find((e) => e.api === 'SimpleStatusBarAPI:GetValue');
  assert.equal(bar.tags.SecretReturnsForAspect, 'BarValue');
  const cancel = entries.find((e) => e.api === 'C_UnitAuras.CancelAura');
  assert.equal(cancel.tags.SecureHooksAllowed, 'false');
});

test('tables with no Name are read: shared structures and predicates, with who carries each', () => {
  const tables = D.parseDocFile(SHARED_DOCS);
  assert.equal(tables.length, 1);
  assert.equal(tables[0].Name, undefined);
  assert.equal(tables[0].$local, 'SpellShared');
  const root = workspace();
  const entries = D.readDocs(path.join(root, UI));
  const cd = entries.find((e) => e.api === 'SpellCooldownInfo');
  assert.equal(cd.kind, 'structure');
  assert.equal(cd.system, 'SpellShared');
  assert.deepEqual(cd.fields, { NeverSecret: ['isActive'] });
  const pred = entries.find((e) => e.api === 'SecretWhenUnitAuraRestricted');
  assert.equal(pred.kind, 'predicate');
  assert.equal(D.formatTags(pred.tags, pred.fields, pred.argTags), 'Type=Secret');
  assert.deepEqual(pred.users, ['C_UnitAuras.GetAuraDuration']);
  const pre = entries.find((e) => e.api === 'RequiresUnitAuraAccess');
  assert.equal(D.formatTags(pre.tags, {}, {}), 'FailureMode=ReturnNothing;Type=Precondition');
  assert.deepEqual(L.familiesOf(pre), ['predicate']);
  // Enums, constants and untagged structures only when asked for (diff and history).
  assert.ok(!entries.some((e) => e.kind === 'enum'));
  const all = D.readDocs(path.join(root, UI), { all: true });
  assert.ok(all.some((e) => e.api === 'PlainRow' && e.kind === 'structure'));
});

test('a tag holding a list of records prints its content, not [object Object]', () => {
  const [anim] = D.parseDocFile(ANIM_DOCS);
  const fn = anim.Functions[0];
  assert.equal(D.tagsOf(fn).ChecksForbiddenAspects, 'self:QueryAnimationProgress');
  assert.equal(D.tagText([{ Argument: 'leftFontString', Aspect: 'Enum.ForbiddenAspect.RemoveSecretAspects' },
    { Argument: 'rightFontString', Aspect: 'Enum.ForbiddenAspect.RemoveSecretAspects' }]),
  'leftFontString:RemoveSecretAspects+rightFontString:RemoveSecretAspects');
  const root = workspace();
  write(root, `${GEN}/SimpleAnimAPIDocumentation.lua`, ANIM_DOCS);
  run(root, 'index');
  const plan = run(root, 'plan', '--api', 'SimpleAnimAPI:GetProgress', '--top', '50');
  assert.match(plan.text, /ChecksForbiddenAspects=self:QueryAnimationProgress/);
  assert.doesNotMatch(plan.text, /object Object/);
  const show = run(root, 'show', 'SimpleAnimAPI:GetProgress');
  assert.match(show.text, /tags: ChecksForbiddenAspects=self:QueryAnimationProgress/);
  assert.doesNotMatch(show.text, /object Object/);
});

test('families: a NeverSecret argument is not a plain signal, an untagged sibling is a neighbour', () => {
  const root = workspace();
  const entries = D.readDocs(path.join(root, UI));
  for (const e of entries) e.families = L.familiesOf(e);
  L.markNeighbours(entries);
  const fam = (api) => entries.find((e) => e.api === api).families;
  assert.deepEqual(fam('UnitCastingDuration'), ['hidden']);
  assert.deepEqual(fam('UnitChannelDuration'), ['neighbour']);
  assert.deepEqual(fam('UnitIsAFK'), [], 'no returns: nothing to measure');
  assert.deepEqual(fam('UNIT_COMBAT'), ['never-secret', 'hidden']);
  assert.deepEqual(fam('MeterRow'), ['never-secret']);
  assert.deepEqual(fam('SimpleStatusBarAPI:SetValue'), ['takes-secret', 'aspects']);
  assert.deepEqual(fam('SimpleStatusBarAPI:GetFillStyle'), ['neighbour']);
  assert.deepEqual(fam('C_UnitAuras.GetAuraDuration'), ['takes-secret', 'hidden', 'access']);
  assert.deepEqual(fam('C_UnitAuras.CancelAura'), ['restricted', 'no-hook']);
});

test('index writes the ledger, knows which names the notes use, and stays quiet on a re-read', () => {
  const root = workspace();
  const r = run(root, 'index');
  assert.equal(r.code, 0, r.text);
  assert.match(r.text, /First index/);
  assert.equal(row(root, 'UnitCastingDuration').known, 'yes', 'named in the addon');
  assert.equal(row(root, 'UNIT_COMBAT').known, 'yes', 'named in CLAUDE.md');
  assert.equal(row(root, 'UnitChannelDuration').known, 'no');
  assert.equal(row(root, 'UnitChannelDuration').first_build, '1.60.1.100');
  assert.equal(row(root, 'UnitIsAFK'), undefined, 'nothing to study in it');
  const again = run(root, 'index');
  assert.doesNotMatch(again.text, /changed in|added in|gone in/);
});

test('a new build: changed tags, new entries and gone ones come first in the plan', () => {
  const root = workspace();
  run(root, 'index');
  // Build 101: UnitCastingDuration loses its tag, so it drops out of every family.
  write(root, `${UI}/version.txt`, '1.60.1.101\n');
  write(root, `${GEN}/UnitDocumentation.lua`, UNIT_DOCS(''));
  fs.unlinkSync(path.join(root, `${GEN}/UnitAuraDocumentation.lua`));
  const r = run(root, 'index');
  assert.equal(r.code, 0, r.text);
  assert.match(r.text, /changed in 1\.60\.1\.101: 1: UnitCastingDuration/);
  assert.match(r.text, /gone in 1\.60\.1\.101: 2/);
  const cast = row(root, 'UnitCastingDuration');
  assert.equal(cast.prev_tags, 'SecretArguments=AllowedWhenUntainted;SecretReturns');
  assert.equal(cast.changed_build, '1.60.1.101');
  assert.equal(row(root, 'C_UnitAuras.GetAuraDuration').gone_build, '1.60.1.101');
  const plan = run(root, 'plan', '--slice', 'new');
  assert.match(plan.text, /UnitCastingDuration/);
  assert.doesNotMatch(plan.text, /GetAuraDuration/, 'a gone entry is not studied');
});

test('plan ranks by family, folds alike entries, filters by slice, system and notes', () => {
  const rows = [
    { api: 'A', kind: 'event', system: 'Chat', file: 'f', line: '1', families: 'never-secret', tags: 'x', known: 'no', seen_build: '1.0.1' },
    { api: 'B', kind: 'event', system: 'Chat', file: 'f', line: '2', families: 'never-secret', tags: 'x', known: 'no', seen_build: '1.0.1' },
    { api: 'C', kind: 'function', system: 'Unit', file: 'g', line: '9', families: 'neighbour', tags: '', known: 'no', seen_build: '1.0.1' },
    { api: 'D', kind: 'function', system: 'Unit', file: 'g', line: '3', families: 'hidden', tags: 'y', known: 'yes', seen_build: '1.0.1' },
    { api: 'E', kind: 'function', system: 'Unit', file: 'g', line: '4', families: 'restricted', tags: 'z', known: 'no', seen_build: '1.0.1' },
    { api: 'F', kind: 'function', system: 'Unit', file: 'g', line: '5', families: 'hidden', tags: 'w', known: 'no', seen_build: '1.0.1', studied_on: '2026-01-01', studied_build: '1.0.1', verdict: 'read' },
  ].map((r) => ({ ...L.emptyRow(r.api), ...r }));
  assert.equal(L.score(rows[0], '1.0.1'), 7);
  assert.equal(L.score(rows[4], '1.0.1'), 1, 'restricted only: no bonus for being unnamed');
  const all = L.plan(rows, { top: 2 });
  assert.deepEqual(all.map((r) => r.api), ['A', 'C'], 'the best two groups, in file order');
  assert.deepEqual(all[0].alike, ['B']);
  assert.deepEqual(L.plan(rows, { slice: 'hidden' }).map((r) => r.api), ['D']);
  assert.deepEqual(L.plan(rows, { system: 'unit', unknown: true }).map((r) => r.api), ['E', 'C']);
  assert.deepEqual(L.plan(rows, { slice: 'hidden', again: true }).map((r) => r.api), ['D', 'F']);
  assert.deepEqual(L.plan(rows, { slice: 'never-secret', apis: ['f'] }).map((r) => r.api), ['A', 'F'], 'asked for, though studied');
});

test('mark records the study, expands alike entries, and refuses unknown names and verdicts', () => {
  const root = workspace();
  run(root, 'index');
  let r = run(root, 'mark', 'UnitChannelDuration', '--verdict', 'probe', '--note', 'B3, find-channel');
  assert.equal(r.code, 0, r.text);
  const ch = row(root, 'UnitChannelDuration');
  assert.equal(ch.verdict, 'probe');
  assert.equal(ch.studied_build, '1.60.1.100');
  assert.equal(ch.note, 'B3, find-channel');
  r = run(root, 'mark', 'NoSuchApi', '--verdict', 'read');
  assert.equal(r.code, 1);
  assert.match(r.text, /Not in the ledger: NoSuchApi/);
  r = run(root, 'mark', 'UNIT_COMBAT', '--verdict', 'maybe');
  assert.equal(r.code, 1);
  assert.match(r.text, /Unknown verdict/);
  // Studied rows leave the plan until their tags change.
  const plan = run(root, 'plan', '--slice', 'neighbour');
  assert.doesNotMatch(plan.text, /UnitChannelDuration/);
  // --from reads names one per line, comments allowed.
  write(root, 'list.txt', '# done\nUNIT_COMBAT\nMeterRow  # meter row\n');
  r = run(root, 'mark', '--from', 'list.txt', '--verdict', 'read');
  assert.equal(r.code, 0, r.text);
  assert.match(r.text, /2 entries marked read/);

  const rows = [
    { api: 'CHAT_A', kind: 'event', system: 'Chat', families: 'never-secret', tags: 'x', seen_build: '1' },
    { api: 'CHAT_B', kind: 'event', system: 'Chat', families: 'never-secret', tags: 'x', seen_build: '1' },
    { api: 'CHAT_C', kind: 'event', system: 'Chat', families: 'never-secret', tags: 'other', seen_build: '1' },
  ].map((x) => ({ ...L.emptyRow(x.api), ...x }));
  const hits = L.markRows(rows, ['chat_a'], { verdict: 'read' }, '2026-12-12', true);
  assert.deepEqual(hits.map((h) => h.api), ['CHAT_A', 'CHAT_B']);
});

test('wowless lists add undocumented names and fold their flags into documented ones', () => {
  const root = workspace();
  const wl = 'Documentation/wowless/data/products/wowf';
  write(root, `${wl}/build.yaml`, "build: '100'\ndate: Dec  7 2026\ntocversion: 16001\nversion: 1.60.1\n");
  write(root, `${wl}/apis.yaml`, [
    'GetMacroIndexByName:', '  inputs:', '  - type: string',
    'C_UnitAuras.CancelAura:', '  protected: true',
    'JumpOrAscendStart:', '  restricted: true',
  ].join('\n'));
  write(root, `${wl}/events.yaml`, ['TUTORIAL_COMBAT_EVENT:', '  payload:', '  restricted: true', 'UNIT_COMBAT:', '  payload:'].join('\n'));
  const r = run(root, 'index');
  assert.equal(r.code, 0, r.text);
  assert.match(r.text, /wowless lists \(build 1\.60\.1\.100\): 3 names/);
  assert.equal(row(root, 'GetMacroIndexByName').kind, 'undocumented');
  assert.equal(row(root, 'GetMacroIndexByName').families, 'undocumented');
  assert.equal(row(root, 'TUTORIAL_COMBAT_EVENT').families, 'restricted,undocumented');
  assert.match(row(root, 'C_UnitAuras.CancelAura').tags, /wowless:protected/);
  // Without the lists next time, undocumented rows are not called gone.
  fs.rmSync(path.join(root, 'Documentation/wowless'), { recursive: true });
  run(root, 'index');
  assert.equal(row(root, 'GetMacroIndexByName').gone_build, '');
});

test('show prints the entry, its nearest siblings and Blizzard call sites', () => {
  const root = workspace();
  run(root, 'index');
  const r = run(root, 'show', 'UnitChannelDuration');
  assert.equal(r.code, 0, r.text);
  assert.match(r.text, /UnitDocumentation\.lua:\d+/);
  assert.match(r.text, /args:NeverSecret=unit/);
  assert.match(r.text, /ledger: neighbour; no note names it; not studied/);
  assert.match(r.text, /UnitCastingDuration :\d+: SecretArguments=AllowedWhenUntainted;SecretReturns/);
  assert.match(r.text, /uses it in 1 place/);
  assert.match(r.text, /CastingBar\.lua:1/);
  const ev = run(root, 'show', 'UNIT_COMBAT');
  assert.match(ev.text, /amount: number\s+\{ConditionalSecret\}/);
  assert.match(ev.text, /CastingBar\.lua:2/);
  const missing = run(root, 'show', 'NoSuchThing');
  assert.match(missing.text, /not in the generated docs/);
  // A predicate: who carries it. A structure from a file with no Name: its fields.
  const pred = run(root, 'show', 'SecretWhenUnitAuraRestricted');
  assert.match(pred.text, /\(predicate, system SpellShared\)/);
  assert.match(pred.text, /carried by 1 entry:\s+C_UnitAuras\.GetAuraDuration/);
  assert.doesNotMatch(pred.text, /Blizzard's code uses it/);
  const cd = run(root, 'show', 'SpellCooldownInfo');
  assert.match(cd.text, /isActive: bool\s+\{NeverSecret\}/);
});

test('slices and status count what waits', () => {
  const root = workspace();
  assert.equal(run(root, 'plan').code, 1, 'no ledger yet');
  run(root, 'index');
  const s = run(root, 'slices');
  assert.match(s.text, /takes-secret\s+2\s+2\s+2/);
  assert.match(s.text, /neighbour\s+2\s+2\s+2/);
  const st = run(root, 'status');
  assert.match(st.text, /build 1\.60\.1\.100/);
  assert.match(st.text, /studied: 0 \(none\), waiting: 12/);
  assert.match(st.text, /History: none yet/);
  assert.match(s.text, /predicate\s+2\s+2\s+2/);
  assert.equal(run(root, 'plan', '--slice', 'nonsense').code, 1);
  assert.equal(run(root, 'bogus').code, 1);
});
