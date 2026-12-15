'use strict';
// The api, secret, taint and combat checks and negative mode, on a made-up UI source: no clone
// and no Lua needed.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { main } = require('../scripts/check');
const { lex, usesOf } = require('../scripts/lib/luascan');
const { buildIndex, bitOf, LIVE, SHIM, OTHER } = require('../scripts/lib/api');

function write(root, rel, text) {
  const file = path.join(root, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
}

const DOCS = `local Spell = {
	Name = "Spell", Type = "System", Namespace = "C_Spell",
	Functions = {
		{ Name = "GetSpellName", Type = "Function" },
		{ Name = "GetSpellCharges", Type = "Function", SecretWhenCooldownsRestricted = true, Returns = { { Name = "n", Type = "number" } } },
		{ Name = "GetSpellCooldown", Type = "Function", SecretWhenCooldownsRestricted = true, Arguments = { { Name = "spell", Type = "number" } }, Returns = { { Name = "info", Type = "SpellCooldownInfo" } } },
	},
	Events = {
		{ Name = "SpellsChanged", Type = "Event", LiteralName = "SPELLS_CHANGED" },
	},
	Tables = {
		{ Name = "PowerType", Type = "Enumeration" },
	},
};`;

// A workspace with one Forever addon and a tiny UI source clone for it.
function workspace(code, entry = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wad-api-'));
  const ui = 'Documentation/wow-ui-source-forever';
  write(root, `${ui}/version.txt`, '1.60.1.99999\n');
  write(root, `${ui}/Interface/AddOns/Blizzard_APIDocumentationGenerated/SpellDocumentation.lua`, DOCS);
  write(root, `${ui}/Interface/AddOns/Blizzard_Frames/Shared/Frames.lua`, [
    'function CreateFrame() end',
    'function FrameMixin:SetShown(shown) self:Show() end',
    'local n = C_Timer.After(1, print) -- NotInSource() only in a comment',
    'local name = C_Spell.GetSpellName(1)',
    'frame:RegisterEvent("SPELLS_CHANGED")',
    'local mana = Enum.PowerType.Mana',
    'UIPanelWindows = {}',
  ].join('\n'));
  write(root, `${ui}/Interface/AddOns/Blizzard_APIDocumentationGenerated/UnitDocumentation.lua`,
    ['local Unit = { Name = "Unit", Type = "System", Functions = {',
      '{ Name = "UnitHealth", Type = "Function", SecretReturns = true, Arguments = {} },',
      '{ Name = "UnitName", Type = "Function", SecretWhenUnitNameIdentityRestricted = true, Arguments = { { Name = "unit", Type = "cstring" } }, Returns = { { Name = "name", Type = "cstring" }, { Name = "realm", Type = "cstring" } } },',
      '{ Name = "UnitIsDeadOrGhost", Type = "Function", SecretReturns = true, Returns = { { Name = "dead", Type = "bool" } } },',
      '} };'].join('\n'));
  // secretwrap as the client documents it: no Secret... tag on its returns.
  write(root, `${ui}/Interface/AddOns/Blizzard_APIDocumentationGenerated/FrameScriptDocumentation.lua`,
    'local FrameScript = { Name = "FrameScript", Type = "System", Functions = { { Name = "secretwrap", Type = "Function", SecretArguments = "AllowedWhenUntainted", Arguments = {}, Returns = {} } } };');
  write(root, `${ui}/Interface/AddOns/Blizzard_Frames/Shared/Frames.xml`, '<Ui><Frame name="BackdropTemplate" virtual="true"/><Frame name="PlayerFrame"/></Ui>');
  write(root, `${ui}/Interface/AddOns/Blizzard_Frames/Classic/Old.lua`, 'local x = GetSpellInfo(1)');
  write(root, `${ui}/Interface/AddOns/Blizzard_DeprecatedChat/Shim.lua`, 'function SendChatMessage(...) end');
  write(root, 'Hello/Hello.toc', '## Interface: 16001\n## Title: Hello\n## SavedVariables: HelloDB\nHello.lua\n');
  write(root, 'Hello/Hello.lua', code);
  const manifest = { flavors: { forever: { interface: 16001 } }, addons: { Hello: Object.assign({ kind: 'addon', flavor: 'forever', active: true }, entry) } };
  write(root, 'addons.json', JSON.stringify(manifest));
  return root;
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

const api = (root, ...more) => run(['--root', root, '--only', 'api', ...more]);

const GOOD = [
  'local _, ns = ...',
  'local f = CreateFrame("Frame", nil, nil, "BackdropTemplate")',
  'f:SetShown(true)',
  'f:RegisterEvent("SPELLS_CHANGED")',
  'local name = C_Spell.GetSpellName(1)',
  'local mana = Enum.PowerType.Mana',
  'HelloDB = HelloDB or {}',
  'function ns.Helper(a) return a end',
  'ns.Helper(1)',
  'function f:Own() end',
  'f:Own()',
  '',
].join('\n');

test('lex drops comments and keeps strings, with line numbers', () => {
  const toks = lex('a = "x(" -- b()\n--[[ c()\n]] d[=[ e() ]=] f\'g\'');
  assert.deepEqual(toks.map((t) => `${t.t}:${t.v}:${t.line}`), ['name:a:1', 'op:=:1', 'str:x(:1', 'name:d:3', 'str: e() :3', 'name:f:3', 'str:g:3']);
});

test('usesOf reads calls, cached globals, events and templates, and what the file tests for', () => {
  const u = usesOf([
    'local Cached = Cached',
    'local Safe = Safe or Other',
    'if Maybe then Maybe() end',
    'x:Method("a")',
    'f:RegisterEvent("SOME_EVENT")',
    'ns.RegisterEventSafe("OTHER_EVENT")',
    'CreateFrame("Frame", "n", parent, "A, B")',
    'local LSM = LibStub and LibStub("Lib", true)',
    'LSM:Fetch("font")',
  ].join('\n'));
  const got = u.uses.map((x) => `${x.kind}:${x.name}`);
  assert.ok(got.includes('global:Cached'));
  assert.ok(!got.includes('global:Safe'));
  assert.ok(u.guarded.has('Maybe') && u.guarded.has('Safe'));
  assert.ok(got.includes('method:Method') && !got.includes('method:Fetch'));
  assert.ok(got.includes('event:SOME_EVENT') && !got.includes('event:OTHER_EVENT'));
  assert.ok(got.includes('template:A') && got.includes('template:B'));
});

test('the index tells loaded code from shims and from other clients\' folders', () => {
  const root = workspace(GOOD);
  const index = buildIndex(path.join(root, 'Documentation/wow-ui-source-forever'), 'forever');
  assert.equal(index.build, '1.60.1.99999');
  assert.equal(index.globals.CreateFrame, LIVE);
  assert.equal(index.globals.SendChatMessage, SHIM);
  assert.equal(index.globals.GetSpellInfo, OTHER);
  assert.equal(index.globals.NotInSource, undefined);
  assert.equal(index.globals.GetSpellName, undefined, 'a C_ function does not vouch for a global of the same name');
  assert.equal(index.pairs['C_Spell.GetSpellName'], LIVE);
  assert.equal(index.events.SPELLS_CHANGED, LIVE);
  assert.equal(index.templates.BackdropTemplate, LIVE);
  assert.equal(bitOf('Blizzard_X/Mainline/A.lua', 'forever'), LIVE);
  assert.equal(bitOf('Blizzard_X/Wrath/A.lua', 'forever'), OTHER);
});

test('api: an addon that only uses names from the UI source passes, and the index is cached', () => {
  const root = workspace(GOOD);
  const r = api(root);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /\[OK\]\s+api\s+every Blizzard name checked is in the UI source \(forever 1\.60\.1\.99999\)/);
  assert.ok(fs.existsSync(path.join(root, 'Documentation/wow-ui-source-forever.api-index.json')));
});

test('api: a typo, a shim, another client\'s API, an unknown event and template all fail, each with its reason', () => {
  const root = workspace(GOOD + [
    'f:SetShwon(true)',
    'SendChatMessage("hi")',
    'local n = GetSpellInfo(1)',
    'f:RegisterEvent("SPELLS_CHANGD")',
    'CreateFrame("Frame", nil, nil, "NoSuchTemplate")',
    'C_Spell.GetSpelName(1)',
    'local e = Enum.NoSuchEnum.A',
    'local UnitBuff = UnitBuff',
    '',
  ].join('\n'));
  const r = api(root);
  assert.equal(r.code, 1);
  assert.match(r.out, /Hello\.lua:12 :SetShwon\(\): not found/);
  assert.match(r.out, /SendChatMessage\(\): only in a Blizzard_Deprecated shim/);
  assert.match(r.out, /GetSpellInfo\(\): only in folders this client doesn't load/);
  assert.match(r.out, /event SPELLS_CHANGD: not found/);
  assert.match(r.out, /template NoSuchTemplate: not found/);
  assert.match(r.out, /C_Spell\.GetSpelName: not found/);
  assert.match(r.out, /Enum\.NoSuchEnum: not found/);
  assert.match(r.out, /\[API\? forever\] Hello\/Hello\.lua:19 UnitBuff\(\): not in the UI source/);
  assert.match(r.out, /7 name\(s\) not found in the UI source \(forever 1\.60\.1\.99999\); 1 global\(s\) to confirm in game/);
  assert.match(r.out, /To confirm: \/dump the name in game/);
});

test('api: a name the file tests for first, or listed as known, is left alone', () => {
  const code = GOOD + 'if C_Later and C_Later.Thing then C_Later.Thing() end\nif NewGlobal then NewGlobal() end\nf:NoSuchMethod()\n';
  assert.equal(api(workspace(code)).code, 1);
  const r = api(workspace(code, { api: { known: ['NoSuchMethod'] } }));
  assert.equal(r.code, 0, r.out);
});

test('api: a global the source never mentions is a question, not a failure, unless "strict"; measured names are present', () => {
  const code = GOOD + 'EngineOnly()\nlocal i = GetMacroIndexByName("x")\n';
  const r = api(workspace(code));
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /\[OK\]\s+api\s+every Blizzard name checked is in the UI source \(forever 1\.60\.1\.99999\); 1 global\(s\) to confirm in game/);
  assert.match(r.out, /\[API\? forever\] Hello\/Hello\.lua:12 EngineOnly\(\): not in the UI source/);
  assert.doesNotMatch(r.out, /GetMacroIndexByName/);
  const strict = api(workspace(code, { api: { strict: true } }));
  assert.equal(strict.code, 1);
  assert.match(strict.out, /\[API forever\] Hello\/Hello\.lua:12 EngineOnly\(\): not found/);
  assert.equal(api(workspace(code, { api: { known: ['EngineOnly'] } })).out.includes('EngineOnly'), false);
});

// The client's own lists (a clone of Ketho/BlizzardInterfaceResources), made up here.
function withLists(root, build) {
  const dir = 'Documentation/BlizzardInterfaceResources-forever';
  write(root, `${dir}/README.md`, `GetBuildInfo() => "1.60.1", "${build}", "Nov 24 2026", 16001\n`);
  write(root, `${dir}/Resources/GlobalAPI.lua`, 'local GlobalAPI = {\n\t"EngineOnly",\n\t"C_Engine.Hidden",\n}\nreturn GlobalAPI\n');
  write(root, `${dir}/Resources/Events.lua`, 'local Events = {\n\t"ENGINE_EVENT",\n}\n');
  write(root, `${dir}/Resources/Frames.lua`, 'local Frames = {\n\t"WorldFrame",\n}\n');
  write(root, `${dir}/Resources/Templates.lua`, 'local Templates = {\n\t["EngineTemplate"] = {type = "Frame"},\n}\n');
  write(root, `${dir}/Resources/WidgetAPI.lua`, 'local WidgetAPI = {\n\tFrame = {\n\t\t"EngineMethod",\n\t},\n}\n');
  return root;
}

test("api: with the client's own lists of the same build, engine names pass and an unlisted global fails", () => {
  const code = GOOD + [
    'EngineOnly()', 'C_Engine.Hidden()', 'f:RegisterEvent("ENGINE_EVENT")', 'f:EngineMethod()',
    'WorldFrame:Show()', 'local g = CreateFrame("Frame", nil, nil, "EngineTemplate")', '',
  ].join('\n');
  const bare = api(workspace(code));
  assert.equal(bare.code, 1, bare.out);
  assert.match(bare.out, /settle it for good with the client's own list of globals: git clone --depth 1 --branch forever https:\/\/github\.com\/Ketho\/BlizzardInterfaceResources\.git/);
  const r = api(withLists(workspace(code), '99999'));
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /\[OK\]\s+api\s+every Blizzard name checked is in the UI source \(forever 1\.60\.1\.99999 \+ client lists\)\n/);
  const typo = api(withLists(workspace(code + 'EngineOnyl()\n'), '99999'));
  assert.equal(typo.code, 1, typo.out);
  assert.match(typo.out, /\[API forever\] Hello\/Hello\.lua:\d+ EngineOnyl\(\): not found/);
  assert.doesNotMatch(typo.out, /to confirm in game|settle it for good/);
});

test("api: lists from another build still vouch for names, but an unlisted global stays a question", () => {
  const r = api(withLists(workspace(GOOD + 'EngineOnly()\nNewInThisBuild()\n'), '99000'));
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /\(forever 1\.60\.1\.99999 \+ client lists of 1\.60\.1\.99000\); 1 global\(s\) to confirm in game/);
  assert.match(r.out, /\[API\? forever\] Hello\/Hello\.lua:\d+ NewInThisBuild\(\): in neither the UI source nor the client's own lists, which are from build 1\.60\.1\.99000, not this one/);
  assert.doesNotMatch(r.out, /EngineOnly|settle it for good/);
});

test('measured-globals.json: every entry says on which build, when and how it was seen', () => {
  const data = JSON.parse(fs.readFileSync(path.join(__dirname, '../scripts/data/measured-globals.json'), 'utf8'));
  for (const [flavor, names] of Object.entries(data)) {
    if (flavor.startsWith('_')) continue;
    for (const [name, e] of Object.entries(names)) {
      assert.match(e.build, /^\d+\.\d+\.\d+\.\d+$/, `${flavor}.${name}.build`);
      assert.match(e.date, /^\d{4}-\d{2}-\d{2}$/, `${flavor}.${name}.date`);
      assert.ok(e.how, `${flavor}.${name}.how`);
    }
  }
});

test('api: skipped, with the clone command, when the UI source is not there; and on "api": "skip"', () => {
  const root = workspace(GOOD);
  fs.rmSync(path.join(root, 'Documentation'), { recursive: true });
  const r = api(root);
  assert.equal(r.code, 0);
  assert.match(r.out, /\[SKIP\] api\s+no UI source for forever: git clone --depth 1 --branch forever https:\/\/github\.com\/Gethe\/wow-ui-source\.git/);
  assert.match(api(workspace(GOOD, { api: 'skip' })).out, /\[SKIP\] api\s+"api": "skip"/);
});

test('toc: a listed file that is not in the folder fails; case and backslashes are forgiven', () => {
  const root = workspace(GOOD);
  write(root, 'Hello/Sub/Other.lua', '');
  write(root, 'Hello/Hello.toc', '## Interface: 16001\nhello.lua\nsub\\other.lua\n');
  assert.equal(run(['--root', root, '--only', 'toc']).code, 0);
  write(root, 'Hello/Hello.toc', '## Interface: 16001\nHello.lua\nGone.lua\n');
  const r = run(['--root', root, '--only', 'toc']);
  assert.equal(r.code, 1);
  assert.match(r.out, /\[TOC FILE\] Hello\/Hello\.toc lists Gone\.lua/);
});

test('--negative: every planted break is caught, and the workspace itself is left untouched', () => {
  const root = workspace(GOOD);
  const before = fs.readFileSync(path.join(root, 'Hello/Hello.lua'), 'utf8');
  const r = run(['--root', root, '--only', 'toc,api', '--negative']);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /\[CAUGHT\]\s+toc\s+a UTF-8 BOM/);
  assert.match(r.out, /\[CAUGHT\]\s+toc\s+a file that doesn't exist/);
  assert.match(r.out, /\[CAUGHT\]\s+api\s+a call to a method Blizzard doesn't have/);
  assert.match(r.out, /\[CAUGHT\]\s+api\s+2 banned or restricted use\(s\) from banned-apis\.json/);
  assert.match(r.out, /4 planted break\(s\) caught\./);
  assert.equal(fs.readFileSync(path.join(root, 'Hello/Hello.lua'), 'utf8'), before);
});

test('--negative: a skipped check is reported unproven, and a red workspace is refused', () => {
  const skipped = run(['--root', workspace(GOOD, { api: 'skip' }), '--only', 'api', '--negative']);
  assert.equal(skipped.code, 0);
  assert.match(skipped.out, /\[UNPROVEN\] api\s+the check is skipped/);
  assert.match(skipped.out, /1 check\(s\) unproven/);
  const red = run(['--root', workspace(GOOD + 'f:NoSuchThing()\n'), '--only', 'api', '--negative']);
  assert.equal(red.code, 1);
  assert.match(red.out, /already fail: negative mode needs a green run/);
});

test('--negative: a check that cannot see the planted break is reported as ESCAPED', () => {
  // Every method name is declared known, so the api check is blind to the planted one.
  const { MARK } = require('../scripts/lib/negative');
  const r = run(['--root', workspace(GOOD, { api: { known: [`${MARK}Method`] } }), '--only', 'api', '--negative']);
  assert.equal(r.code, 1);
  assert.match(r.out, /\[ESCAPED\]\s+api/);
  assert.match(r.out, /1 planted break\(s\) ESCAPED/);
});

const only = (root, gates, ...more) => run(['--root', root, '--only', gates, ...more]);

test('secret: an operation on a possibly secret result fails, directly or through a local; a tested value passes', () => {
  const bad = only(workspace(GOOD + [
    'local pct = UnitHealth("target") / 100',
    'local hp = UnitHealth("pet")',
    'if hp < 10 then end',
    'local n = C_Spell.GetSpellCharges(1) + 1',
    '',
  ].join('\n')), 'secret');
  assert.equal(bad.code, 1);
  assert.match(bad.out, /Hello\.lua:12 the result of UnitHealth\(\), can be a secret value \(SecretReturns\)/);
  assert.match(bad.out, /Hello\.lua:14 hp, the result of UnitHealth\(\)/);
  assert.match(bad.out, /C_Spell\.GetSpellCharges\(\), can be a secret value \(SecretWhenCooldownsRestricted\)/);
  assert.match(bad.out, /3 place\(s\) to look at/);
  const good = only(workspace(GOOD + 'local hp = UnitHealth("pet")\nif not issecretvalue(hp) and hp < 10 then end\nbar:SetValue(UnitHealth("pet"))\n'), 'secret');
  assert.equal(good.code, 0, good.out);
});

test('taint: writing into a Blizzard table or frame fails; own tables, locals and SlashCmdList pass', () => {
  const bad = only(workspace(GOOD + 'UIParent.mine = true\nUIPanelWindows["Mine"] = {}\nfunction UIParent:Mine() end\n'), 'taint');
  assert.equal(bad.code, 1);
  assert.match(bad.out, /Hello\.lua:12 writes a field of UIParent, which is Blizzard's/);
  assert.match(bad.out, /Hello\.lua:13 writes a field of UIPanelWindows/);
  assert.match(bad.out, /Hello\.lua:14 defines a function on UIParent/);
  const good = only(workspace(GOOD + 'SlashCmdList.HELLO = function() end\nlocal t = { UIParent = 1 }\nf.x = UIParent\nif f == UIParent then end\n'), 'taint');
  assert.equal(good.code, 0, good.out);
  assert.equal(only(workspace(GOOD + 'UIParent.mine = true\n', { taint: { known: ['UIParent'] } }), 'taint').code, 0);
});

test('--negative: the secret and taint checks catch their planted breaks', () => {
  const r = only(workspace(GOOD), 'secret,taint', '--negative');
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /\[CAUGHT\]\s+secret\s+arithmetic on a health value/);
  assert.match(r.out, /\[CAUGHT\]\s+taint\s+a field written on Blizzard's UIParent/);
});

// addons.json with a workspace-wide "checks" block added.
function withChecks(root, checks) {
  const file = path.join(root, 'addons.json');
  const manifest = JSON.parse(fs.readFileSync(file, 'utf8'));
  manifest.checks = checks;
  fs.writeFileSync(file, JSON.stringify(manifest));
  return root;
}

const SOURCES = { sources: [{ name: 'Kit.Stat', results: [2] }, 'Lib.Pick'], tests: ['Lib.IsHidden'] };
const SOURCED = GOOD + [
  'local w = secretwrap(5) + 1',
  'local piece, v = ns.Kit.Stat("armor")',
  'local a = v * 2',
  'local b = piece .. "!"',
  'local alpha = ns.Lib.Pick(true, 1, 0)',
  'if alpha > 0 then end',
  'local hp = Lib.Pick(true, 1, 0)',
  'if not Lib.IsHidden(hp) and hp > 0 then end',
  'function Lib.Pick(cond, x, y) return x + 1 end',
  '',
].join('\n');

test('secret: secretwrap counts as secret; so do the sources addons.json declares, at the results it names', () => {
  const bad = only(workspace(SOURCED, { secret: SOURCES }), 'secret');
  assert.equal(bad.code, 1, bad.out);
  assert.match(bad.out, /Hello\.lua:12 the result of secretwrap\(\), can be a secret value \(always\)/);
  assert.match(bad.out, /Hello\.lua:14 v, the result of ns\.Kit\.Stat\(\), can be a secret value \("secret\.sources" in addons\.json\)/);
  assert.match(bad.out, /Hello\.lua:17 alpha, the result of ns\.Lib\.Pick\(\)/);
  assert.match(bad.out, /3 place\(s\) to look at \(forever 1\.60\.1\.99999; 2 source\(s\) and 1 test\(s\) from addons\.json\)/);
  // Without the setting only secretwrap is known; "known" silences a declared source by its name.
  const plain = only(workspace(SOURCED), 'secret');
  assert.match(plain.out, /1 place\(s\) to look at \(forever 1\.60\.1\.99999\)/);
  const known = only(workspace(SOURCED, { secret: Object.assign({ known: ['secretwrap', 'Kit.Stat', 'ns.Lib.Pick'] }, SOURCES) }), 'secret');
  assert.equal(known.code, 0, known.out);
});

test('secret: a workspace-wide "checks" block applies to every addon, joined with its own; "skip" still wins', () => {
  // The addon declares Kit.Stat again with every result: the two declarations add up.
  const shared = only(withChecks(workspace(SOURCED, { secret: { sources: ['Kit.Stat'] } }), { secret: SOURCES }), 'secret');
  assert.match(shared.out, /4 place\(s\) to look at \(forever 1\.60\.1\.99999; 2 source\(s\) and 1 test\(s\) from addons\.json\)/);
  assert.match(shared.out, /Hello\.lua:15 piece, the result of ns\.Kit\.Stat\(\)/);
  const skipped = only(withChecks(workspace(SOURCED, { secret: 'skip' }), { secret: SOURCES }), 'secret');
  assert.match(skipped.out, /\[SKIP\] secret\s+"secret": "skip"/);
});

test('secret: a setting it cannot read fails instead of passing', () => {
  const notList = only(workspace(GOOD, { secret: { sources: 'Lib.Pick' } }), 'secret');
  assert.equal(notList.code, 1);
  assert.match(notList.out, /"secret\.sources" must be a list of names/);
  const badEntry = only(workspace(GOOD, { secret: { sources: [{ name: 'Lib.Pick', results: [0] }] } }), 'secret');
  assert.match(badEntry.out, /"secret\.sources" entry 1 isn't a name/);
});

test('secret: every name of local a, b = Fn() is followed, until a parameter or a local declares it again; wrappers of issecretvalue are tests', () => {
  const r = only(workspace(GOOD + [
    'local cur, top = UnitHealth("pet")',
    'print(top + 1)',
    'local function Show(cur) return cur + 1 end',
    'local isHidden = issecretvalue or function() return false end',
    'local function Hidden(v) return issecretvalue ~= nil and issecretvalue(v) == true end',
    'local hp = UnitHealth("pet")',
    'local mp = UnitHealth("pet")',
    'if not isHidden(hp) and hp > 1 then end',
    'if not Hidden(mp) and mp > 1 then end',
    'local first, other = UnitHealth("pet"), 2',
    'print(other + 1)',
    '',
  ].join('\n')), 'secret');
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /Hello\.lua:13 top, the result of UnitHealth\(\)/);
  assert.match(r.out, /1 place\(s\) to look at/);
});

test('secret: guarded reads, plain assignments, local aliases and select() are followed; a value assigned again is let go', () => {
  const r = only(workspace(GOOD + [
    'local ok, h = pcall(UnitHealth, "target")',
    'print(h + 1)',
    'print(ok and 1)',
    'local cur',
    'cur = UnitHealth("pet")',
    'print(cur * 2)',
    'cur = 5',
    'print(cur * 2)',
    'local UnitHealth = UnitHealth',
    'print(UnitHealth("x") - 1)',
    'local second = select(2, UnitName("x"))',
    'print(#second)',
    'local g, v = ns.Lib.Call(UnitHealth, "x")',
    'print(v / 2, g and 1)',
    'local first = select(1, UnitName("x")) .. "!"',
    '',
  ].join('\n'), { secret: { guards: ['Lib.Call'] } }), 'secret');
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /Hello\.lua:13 h, the result of pcall\(UnitHealth\), can be a secret value \(SecretReturns\) and is used in an operation/);
  assert.match(r.out, /Hello\.lua:17 cur, the result of UnitHealth\(\)/);
  assert.match(r.out, /Hello\.lua:21 the result of UnitHealth\(\)/);
  assert.match(r.out, /Hello\.lua:23 second, the result of select\(2, UnitName\), can be a secret value \(SecretWhenUnitNameIdentityRestricted\) and has its length taken/);
  assert.match(r.out, /Hello\.lua:25 v, the result of ns\.Lib\.Call\(UnitHealth\)/);
  assert.match(r.out, /Hello\.lua:26 the result of select\(1, UnitName\)/);
  assert.match(r.out, /6 place\(s\) to look at \(forever 1\.60\.1\.99999; 1 guard\(s\) from addons\.json\)/);
});

test('secret: a boolean in a truth test, a string in a method, tonumber or a key, a field of a returned table; nil comparisons pass', () => {
  const r = only(workspace(GOOD + [
    'local dead = UnitIsDeadOrGhost("target")',
    'if dead then end',
    'local hp = UnitHealth("target")',
    'if hp then end',
    'if hp ~= nil and nil ~= hp then end',
    'local name = UnitName("target")',
    'local short = name:sub(1, 3)',
    'local seen = {}',
    'seen[name] = true',
    'local info = C_Spell.GetSpellCooldown(1)',
    'if info and info.startTime > 0 then end',
    'local n = tonumber(UnitName("x"))',
    'if C_Spell.GetSpellCooldown(1).duration == nil then end',
    'local up = not UnitIsDeadOrGhost("pet")',
    'local handed = up and UnitIsDeadOrGhost("pet")',
    'if up and UnitIsDeadOrGhost("pet") then end',
    '',
  ].join('\n')), 'secret');
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /Hello\.lua:13 dead, the result of UnitIsDeadOrGhost\(\), can be a secret value \(SecretReturns\) and is tested for truth/);
  assert.match(r.out, /Hello\.lua:18 name, the result of UnitName\(\), .* has a string method called on it/);
  assert.match(r.out, /Hello\.lua:20 name, the result of UnitName\(\), .* is used as a table key/);
  assert.match(r.out, /Hello\.lua:22 info, the result of C_Spell\.GetSpellCooldown\(\), .* has a field read in an operation/);
  assert.match(r.out, /Hello\.lua:23 the result of UnitName\(\), .* is handed to tonumber/);
  assert.match(r.out, /Hello\.lua:25 the result of UnitIsDeadOrGhost\(\), .* is tested for truth/);
  // after "and", handed on untested (26); tested by the if around it (27)
  assert.match(r.out, /Hello\.lua:27 the result of UnitIsDeadOrGhost\(\), .* is tested for truth/);
  assert.doesNotMatch(r.out, /Hello\.lua:26 /);
  assert.match(r.out, /7 place\(s\) to look at/);
});

test('secret: a test clears its own function only, a scrubber is no test, a declared test matches by its full name; a shared "skip" is honoured', () => {
  const code = GOOD + [
    'local hp = UnitHealth("x")',
    'local function A() if issecretvalue(hp) then return end return hp + 1 end',
    'local function B() return hp + 2 end',
    'local function Plain(v) if issecretvalue(v) then return nil end return v end',
    'local mp = UnitHealth("y")',
    'local p = Plain(mp)',
    'print(mp + 1)',
    'local sp = UnitHealth("z")',
    'if not Other.IsHidden(sp) and sp > 0 then end',
    'local IsHidden = Lib.IsHidden',
    'local ap = UnitHealth("w")',
    'if not IsHidden(ap) and ap > 0 then end',
    'local bp = UnitHealth("v")',
    'if not Plain(bp) then return end',
    'print(bp + 1)',
    '',
  ].join('\n');
  const r = only(workspace(code, { secret: { tests: ['Lib.IsHidden'] } }), 'secret');
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /Hello\.lua:14 hp, the result of UnitHealth\(\)/);
  assert.match(r.out, /Hello\.lua:18 mp, the result of UnitHealth\(\)/);
  assert.match(r.out, /Hello\.lua:20 sp, the result of UnitHealth\(\)/);
  assert.match(r.out, /3 place\(s\) to look at/);
  const skipped = only(withChecks(workspace(code), { secret: 'skip' }), 'secret');
  assert.match(skipped.out, /\[SKIP\] secret\s+"secret": "skip"/);
  const notList = only(workspace(GOOD, { secret: { guards: 'Lib.Call' } }), 'secret');
  assert.match(notList.out, /"secret\.guards" must be a list of names/);
});

const COMBAT = { helper: 'Lib.AfterCombat', allow: ['Lib/Queue.lua'] };
const WAITERS = GOOD + [
  'f:RegisterEvent("PLAYER_REGEN_ENABLED")',
  'ns:RegisterEventSafe(f, "PLAYER_REGEN_ENABLED")',
  'pcall(f.RegisterEvent, f, "PLAYER_REGEN_ENABLED")',
  'for _, e in ipairs({ "PLAYER_REGEN_DISABLED",',
  '    "PLAYER_REGEN_ENABLED" }) do',
  '  if C_EventUtils.IsEventValid(e) then f:RegisterUnitEvent(e, "player") end',
  'end',
  'f:UnregisterEvent("PLAYER_REGEN_ENABLED")',
  'if f:IsEventRegistered("PLAYER_REGEN_ENABLED") then end',
  'f:SetScript("OnEvent", function(_, event) if event == "PLAYER_REGEN_ENABLED" then end end)',
  'for _, e in ipairs({ "PLAYER_REGEN_ENABLED" }) do print(e) end',
  'local LIST = { "PLAYER_REGEN_ENABLED" }',
  '',
].join('\n');

test('combat: skipped, cleanly, until the addon opts in; "skip" and a block without a helper are told apart', () => {
  const off = only(workspace(WAITERS), 'combat');
  assert.equal(off.code, 0, off.out);
  assert.match(off.out, /\[SKIP\] combat\s+not configured \(optional\)/);
  assert.match(only(workspace(WAITERS, { combat: 'skip' }), 'combat').out, /\[SKIP\] combat\s+"combat": "skip" in addons\.json/);
  const noHelper = only(workspace(WAITERS, { combat: { allow: ['Lib/Queue.lua'] } }), 'combat');
  assert.equal(noHelper.code, 1);
  assert.match(noHelper.out, /"combat" needs a "helper"/);
});

test('combat: an addon that opted in fails on its own PLAYER_REGEN_ENABLED, outside the allowed files', () => {
  const root = workspace(WAITERS, { combat: COMBAT });
  write(root, 'Hello/Lib/Queue.lua', 'local q = CreateFrame("Frame")\nq:RegisterEvent("PLAYER_REGEN_ENABLED")\n');
  write(root, 'Hello/Libs/Other/Other.lua', 'local o = CreateFrame("Frame")\no:RegisterEvent("PLAYER_REGEN_ENABLED")\n');
  const r = only(root, 'combat');
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /Hello\/Hello\.lua:12 registers PLAYER_REGEN_ENABLED itself \(f:RegisterEvent\): wait for the end of the fight through Lib\.AfterCombat/);
  assert.match(r.out, /Hello\.lua:13 registers PLAYER_REGEN_ENABLED itself \(ns:RegisterEventSafe\)/);
  assert.match(r.out, /Hello\.lua:14 registers PLAYER_REGEN_ENABLED itself \(pcall\(f\.RegisterEvent, \.\.\.\)\)/);
  assert.match(r.out, /Hello\.lua:16 registers PLAYER_REGEN_ENABLED itself \(f:RegisterUnitEvent, in a loop over a list\)/);
  assert.match(r.out, /4 place\(s\) wait for the end of a fight without Lib\.AfterCombat \(1 file\(s\) read, Lib\/Queue\.lua allowed\)/);
  assert.doesNotMatch(r.out, /Queue\.lua:|Other\.lua:/);
  const clean = workspace(GOOD + 'Lib.AfterCombat("hello", print)\n', { combat: COMBAT });
  assert.match(only(clean, 'combat').out, /\[OK\]\s+combat\s+no PLAYER_REGEN_ENABLED outside Lib\.AfterCombat/);
});

test('combat: a workspace-wide block opts every addon in, except one that says "skip"', () => {
  const all = withChecks(workspace(WAITERS), { combat: COMBAT });
  assert.match(only(all, 'combat').out, /4 place\(s\) wait for the end of a fight/);
  const out = withChecks(workspace(WAITERS, { combat: 'skip' }), { combat: COMBAT });
  assert.equal(only(out, 'combat').code, 0);
});

const MORE_WAITERS = GOOD + [
  'f:DeregisterEvent("PLAYER_REGEN_ENABLED")',
  'AceEvent:RegisterMessage("PLAYER_REGEN_ENABLED", print)',
  'local EVENTS = { "PLAYER_REGEN_DISABLED",',
  '  "PLAYER_REGEN_ENABLED" }',
  'for _, e in ipairs(EVENTS) do f:RegisterEvent(e) end',
  'ns.MORE = { "PLAYER_REGEN_ENABLED" }',
  'for i = 1, #ns.MORE do f:RegisterEvent(ns.MORE[i]) end',
  'EventUtil.ContinueAfterAllEvents(print, "PLAYER_REGEN_ENABLED")',
  'f:RegisterEvent("ADDON_RESTRICTION_STATE_CHANGED")',
  'Listen(f, "PLAYER_REGEN_ENABLED")',
  'FrameUtil.RegisterFrameForEvents(f, { "PLAYER_REGEN_ENABLED" })',
  'local QUIET = { "PLAYER_REGEN_ENABLED" }',
  'for _, e in pairs(QUIET) do print(e) end',
  'local x = EVENTS',
  '',
].join('\n');

test('combat: lists kept in a name, Blizzard\'s waiter, a table handed to the call and the restriction state are caught; Deregister and RegisterMessage are not', () => {
  const r = only(workspace(MORE_WAITERS, { combat: { helper: 'Lib.AfterCombat' } }), 'combat');
  assert.equal(r.code, 1, r.out);
  assert.doesNotMatch(r.out, /Hello\.lua:1[23] /);
  assert.match(r.out, /Hello\.lua:15 registers PLAYER_REGEN_ENABLED itself \(f:RegisterEvent, in a loop over a list\)/);
  assert.match(r.out, /Hello\.lua:17 registers PLAYER_REGEN_ENABLED itself \(f:RegisterEvent, in a loop over a list\)/);
  assert.match(r.out, /Hello\.lua:19 registers PLAYER_REGEN_ENABLED itself \(EventUtil\.ContinueAfterAllEvents\)/);
  assert.match(r.out, /Hello\.lua:20 registers ADDON_RESTRICTION_STATE_CHANGED \(f:RegisterEvent\), whose state 0 can wait for the end of a fight: go through Lib\.AfterCombat, or allow the file if it only records the state/);
  assert.match(r.out, /Hello\.lua:22 registers PLAYER_REGEN_ENABLED itself \(FrameUtil\.RegisterFrameForEvents\)/);
  assert.doesNotMatch(r.out, /Hello\.lua:(21|23|24|25) /);
  assert.match(r.out, /5 place\(s\) wait for the end of a fight/);
});

test('combat: "registers" names a wrapper that registers without saying so; a setting it cannot read fails', () => {
  const r = only(workspace(MORE_WAITERS, { combat: { helper: 'Lib.AfterCombat', registers: ['Lib.Listen'] } }), 'combat');
  assert.match(r.out, /Hello\.lua:21 registers PLAYER_REGEN_ENABLED itself \(Listen\)/);
  assert.match(r.out, /6 place\(s\) wait for the end of a fight without Lib\.AfterCombat \(1 file\(s\) read, Lib\.Listen counted as registering\)/);
  for (const registers of ['Listen', ['not a name'], [3]]) {
    const bad = only(workspace(GOOD, { combat: { helper: 'Lib.AfterCombat', registers } }), 'combat');
    assert.equal(bad.code, 1, bad.out);
    assert.match(bad.out, /"combat\.registers" must be a list of function names/);
  }
});

test('combat: an allowed path is one file, in the addon or from the workspace\'s root, never every file of that name', () => {
  const root = workspace(GOOD, { combat: { helper: 'Lib.AfterCombat', allow: ['Queue.lua'] } });
  const waits = 'local q = CreateFrame("Frame")\nq:RegisterEvent("PLAYER_REGEN_ENABLED")\n';
  write(root, 'Hello/Queue.lua', waits);
  write(root, 'Hello/Lib/Queue.lua', waits);
  const r = only(root, 'combat');
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /Hello\/Lib\/Queue\.lua:2 registers PLAYER_REGEN_ENABLED itself/);
  assert.doesNotMatch(r.out, /Hello\/Queue\.lua:/);
  const both = workspace(GOOD, { combat: { helper: 'Lib.AfterCombat', allow: ['Queue.lua', 'Hello/Lib/Queue.lua'] } });
  write(both, 'Hello/Queue.lua', waits);
  write(both, 'Hello/Lib/Queue.lua', waits);
  assert.equal(only(both, 'combat').code, 0);
});

test('--negative: the combat check catches its planted break once opted in, and is unproven before', () => {
  const on = only(workspace(GOOD, { combat: COMBAT }), 'combat', '--negative');
  assert.equal(on.code, 0, on.out);
  assert.match(on.out, /\[CAUGHT\]\s+combat\s+a frame of its own waiting for PLAYER_REGEN_ENABLED/);
  const off = only(workspace(GOOD), 'combat', '--negative');
  assert.match(off.out, /\[UNPROVEN\] combat\s+the check is skipped/);
});
