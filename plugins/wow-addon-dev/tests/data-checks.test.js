'use strict';
// What the api and secret checks read from scripts/data/: banned-apis.json (events never to
// register, functions never to call), the docs' HasRestrictions tags, and measured-secrets.json
// (secret results the docs don't tag, arguments that throw on nil), with the prune note and the
// planted breaks built from the same files. A made-up UI source: no clone and no Lua needed.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { main } = require('../scripts/check');
const { usesOf } = require('../scripts/lib/luascan');
const { buildIndex, findForbidden } = require('../scripts/lib/api');
const { secretUses, measuredSecrets, pruneNotes } = require('../scripts/lib/hazards');

const DATA = path.join(__dirname, '../scripts/data');
const EVIDENCE = ['measured', 'seen', 'declared', 'reported', 'unverified'];

function write(root, rel, text) {
  const file = path.join(root, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
}

const UI = 'Documentation/wow-ui-source-forever';
const GEN = `${UI}/Interface/AddOns/Blizzard_APIDocumentationGenerated`;

// The docs of a made-up Forever build: two tagged events and a plain one, an equipment set
// namespace, and a duration object whose IsZero carries `isZeroTag` when given.
function docs(root, isZeroTag) {
  write(root, `${GEN}/EventsDocumentation.lua`, [
    'local Events = { Name = "Events", Type = "System", Events = {',
    '{ Name = "CombatLogEventUnfiltered", Type = "Event", LiteralName = "COMBAT_LOG_EVENT_UNFILTERED", HasRestrictions = true, SynchronousEvent = true },',
    '{ Name = "TutorialCombatEvent", Type = "Event", LiteralName = "TUTORIAL_COMBAT_EVENT", RequireNPERestricted = true, SynchronousEvent = true },',
    '{ Name = "PlayerLogin", Type = "Event", LiteralName = "PLAYER_LOGIN", Payload = { { Name = "HasRestrictions", Type = "bool" } } },',
    '} };'].join('\n'));
  write(root, `${GEN}/EquipmentManagerDocumentation.lua`, [
    'local EquipmentManager = { Name = "EquipmentManager", Type = "System", Namespace = "C_EquipmentSet", Functions = {',
    '{ Name = "GetItemIDs", Type = "Function", Arguments = { { Name = "id", Type = "number" } } },',
    '{ Name = "GetItemLocations", Type = "Function", MayReturnNothing = true, Arguments = { { Name = "id", Type = "number" } } },',
    '{ Name = "GetChatTarget", Type = "Function", SecretInChatMessagingLockdown = true, Returns = { { Name = "t", Type = "cstring" } } },',
    '} };'].join('\n'));
  // the secret check's own planted break reads UnitHealth
  write(root, `${GEN}/UnitDocumentation.lua`, 'local Unit = { Name = "Unit", Type = "System", Functions = { { Name = "UnitHealth", Type = "Function", SecretReturns = true } } };');
  write(root, `${GEN}/LuaDurationObjectAPIDocumentation.lua`, [
    'local LuaDurationObjectAPI = { Name = "LuaDurationObjectAPI", Type = "ScriptObject", Functions = {',
    `{ Name = "IsZero", Type = "Function",${isZeroTag ? ` ${isZeroTag} = true,` : ''} Returns = { { Name = "isZero", Type = "bool", Nilable = false } } },`,
    '{ Name = "HasExpired", Type = "Function", Returns = { { Name = "hasExpired", Type = "bool", Nilable = false } } },',
    '} };'].join('\n'));
  write(root, `${UI}/Interface/AddOns/Blizzard_Frames/Shared/Frames.lua`, [
    'function CreateFrame() end',
    'function FrameMixin:Setup(f) f:SetAlphaFromBoolean(true, 1, 0); f:RegisterEvent("PLAYER_LOGIN"); f:UnregisterEvent("PLAYER_LOGIN"); f:RegisterUnitEvent("PLAYER_LOGIN") end',
    'FrameUtil = {}',
    'function FrameUtil.RegisterFrameForEvents(frame, events) end',
    'local d = C_Spell.GetSpellCooldownDuration(1); d:IsZero(); d:HasExpired()',
    'C_Spell = {}',
  ].join('\n'));
}

// A workspace with one Forever addon (Hello) and the made-up UI source.
function workspace(code, entry = {}, { isZeroTag, noSource, flavor = 'forever' } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wad-data-'));
  if (!noSource) {
    write(root, `${UI}/version.txt`, '1.60.1.99999\n');
    docs(root, isZeroTag);
  }
  write(root, 'Hello/Hello.toc', '## Interface: 16001\n## Title: Hello\nHello.lua\n');
  write(root, 'Hello/Hello.lua', code);
  const manifest = { flavors: { forever: { interface: 16001 } }, addons: { Hello: Object.assign({ kind: 'addon', flavor, active: true }, entry) } };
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
const only = (root, gates, ...more) => run(['--root', root, '--only', gates, ...more]);

const GOOD = [
  'local f = CreateFrame("Frame")',
  'f:RegisterEvent("PLAYER_LOGIN")',
  'f:UnregisterEvent("COMBAT_LOG_EVENT_UNFILTERED")',
  'local ids = C_EquipmentSet.GetItemIDs(1)',
  '',
].join('\n');

test('banned-apis.json and measured-secrets.json: every entry says what it is, on which build, when, how sure, and why', () => {
  const kinds = { 'banned-apis.json': ['event', 'api'], 'measured-secrets.json': ['method', 'function', 'nonNilArg'] };
  for (const [file, allowed] of Object.entries(kinds)) {
    const data = JSON.parse(fs.readFileSync(path.join(DATA, file), 'utf8'));
    assert.ok(typeof data._comment === 'string' && data._comment.length > 50, `${file} _comment`);
    let count = 0;
    for (const [flavor, names] of Object.entries(data)) {
      if (flavor.startsWith('_')) continue;
      for (const [name, e] of Object.entries(names)) {
        const at = `${file} ${flavor}.${name}`;
        count++;
        assert.ok(allowed.includes(e.kind), `${at}.kind`);
        assert.match(e.build, /^\d+\.\d+\.\d+\.\d+$/, `${at}.build`);
        assert.match(e.date, /^\d{4}-\d{2}-\d{2}$/, `${at}.date`);
        assert.ok(EVIDENCE.includes(e.evidence), `${at}.evidence`);
        assert.ok(typeof e.reason === 'string' && e.reason.length > 0, `${at}.reason`);
        if (e.kind === 'method' || e.kind === 'function') assert.ok(['boolean', 'number', 'string'].includes(e.returnType), `${at}.returnType`);
        if (e.kind === 'nonNilArg') assert.ok(Number.isInteger(e.argIndex) && e.argIndex >= 1, `${at}.argIndex`);
        if (e.kind === 'event') assert.match(name, /^[A-Z][A-Z0-9_]+$/, `${at} is an event name`);
      }
    }
    assert.ok(count > 0, `${file} has entries`);
  }
});

test('the index keeps the events the docs tag HasRestrictions, and every Secret tag of a function', () => {
  const root = workspace(GOOD, {}, { isZeroTag: 'SecretReturns' });
  const index = buildIndex(path.join(root, UI), 'forever');
  assert.deepEqual(index.restricted, { COMBAT_LOG_EVENT_UNFILTERED: 'HasRestrictions' });
  assert.equal(index.secretTags.IsZero, 'SecretReturns');
  assert.equal(index.secretTags['C_EquipmentSet.GetChatTarget'], 'SecretInChatMessagingLockdown');
  assert.equal(index.secretTags.HasExpired, undefined);
  // the secret check itself still goes by SecretReturns and SecretWhen... only
  assert.equal(index.secret['C_EquipmentSet.GetChatTarget'], undefined);
});

test('usesOf lists every event any Register...Event call names, wrappers and tables included; Unregister is not one', () => {
  const { registers } = usesOf([
    'f:RegisterEvent("A_EVENT")',
    'f:RegisterUnitEvent("B_EVENT", "player")',
    'ns.RegisterEventSafe(f, "C_EVENT")',
    'FrameUtil.RegisterFrameForEvents(f, { "D_EVENT", "E_EVENT" })',
    'f:UnregisterEvent("F_EVENT")',
    'if event == "G_EVENT" then end',
  ].join('\n'));
  assert.deepEqual(registers.map((r) => r.name), ['A_EVENT', 'B_EVENT', 'C_EVENT', 'D_EVENT', 'E_EVENT']);
});

test('api: registering a banned or HasRestrictions event fails, and so does a banned function; Unregister and other names pass', () => {
  assert.equal(only(workspace(GOOD), 'api').code, 0);
  const bad = only(workspace(GOOD + [
    'f:RegisterEvent("TUTORIAL_COMBAT_EVENT")',
    'ns.RegisterEventSafe(f, "COMBAT_LOG_EVENT_UNFILTERED")',
    'FrameUtil.RegisterFrameForEvents(f, { "PLAYER_LOGIN", "COMBAT_LOG_EVENT_UNFILTERED" })',
    'local locs = C_EquipmentSet.GetItemLocations(1)',
    '',
  ].join('\n')), 'api');
  assert.equal(bad.code, 1, bad.out);
  assert.match(bad.out, /\[API forever\] Hello\/Hello\.lua:5 event TUTORIAL_COMBAT_EVENT: banned by banned-apis\.json \(declared on 1\.60\.1\.\d+, \d{4}-\d{2}-\d{2}\): RequireNPERestricted/);
  assert.match(bad.out, /Hello\.lua:6 event COMBAT_LOG_EVENT_UNFILTERED: registered, but the generated docs tag it HasRestrictions: an addon can't register it \(\+1 more\)/);
  assert.match(bad.out, /Hello\.lua:8 C_EquipmentSet\.GetItemLocations: banned by banned-apis\.json \(reported on 1\.60\.1\.\d+, [\d-]+\): Hard client crash/);
  assert.match(bad.out, /3 banned or restricted use\(s\); every Blizzard name checked is in the UI source/);
  assert.match(bad.out, /To keep one on purpose, list it under "api": \{ "known": \[\.\.\.\] \}/);
  assert.doesNotMatch(bad.out, /not found|PLAYER_LOGIN/);
});

test('api: a banned name the addon lists as "known" passes; another flavor has no banned names', () => {
  const code = GOOD + 'f:RegisterEvent("TUTORIAL_COMBAT_EVENT")\nC_EquipmentSet.GetItemLocations(1)\nf:RegisterEvent("COMBAT_LOG_EVENT_UNFILTERED")\n';
  const kept = only(workspace(code, { api: { known: ['TUTORIAL_COMBAT_EVENT', 'C_EquipmentSet.GetItemLocations', 'COMBAT_LOG_EVENT_UNFILTERED'] } }), 'api');
  assert.equal(kept.code, 0, kept.out);
  const sources = { 'Hello/Hello.lua': usesOf(code) };
  assert.deepEqual(findForbidden({ sources }, 'classic_era', null, {}), []);
});

test('api: banned-apis.json still fails a use when there is no UI source to check names against', () => {
  const r = only(workspace(GOOD + 'f:RegisterEvent("TUTORIAL_COMBAT_EVENT")\n', {}, { noSource: true }), 'api');
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /\[FAIL\] api\s+1 banned or restricted use\(s\); names not checked, no UI source for forever: git clone/);
  assert.match(only(workspace(GOOD, {}, { noSource: true }), 'api').out, /\[SKIP\] api\s+no UI source for forever/);
});

test('api: a new banned global function only takes a data entry', () => {
  const banned = new Map([['OldCrash', { kind: 'api', build: '1.60.1.1', date: '2026-01-01', evidence: 'reported', reason: 'crashes' }]]);
  const sources = { 'Hello/Hello.lua': usesOf('local x = OldCrash()\nlocal y = ns.OldCrash()\n') };
  const found = findForbidden({ sources }, 'forever', null, {}, banned);
  assert.deepEqual(found.map((p) => `${p.kind}:${p.name}:${p.where}`), ['global:OldCrash:Hello/Hello.lua:1']);
});

const DURATION = [
  'local d = C_Spell.GetSpellCooldownDuration(1)',
  'if d:IsZero() then end',
  'local done = d:HasExpired()',
  'if not done then end',
  'if self.timer:IsZero() == true then end',
  'if C_Spell.GetSpellCooldownDuration(1):HasExpired() then end',
  '',
].join('\n');

test('secret: a truth test or comparison on IsZero or HasExpired fails, however the object is reached', () => {
  const r = only(workspace(DURATION), 'secret');
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /\[SECRET forever\] Hello\/Hello\.lua:2 the result of d:IsZero\(\), can be a secret value \(measured-secrets\.json, measured on 1\.60\.1\.\d+, [\d-]+\) and is tested for truth/);
  assert.match(r.out, /Hello\.lua:4 done, the result of d:HasExpired\(\), can be a secret value .* and is tested for truth/);
  assert.match(r.out, /Hello\.lua:5 the result of self\.timer:IsZero\(\), .* and is used in an operation/);
  assert.match(r.out, /Hello\.lua:6 the result of :HasExpired\(\), .* is tested for truth/);
  assert.match(r.out, /4 place\(s\) to look at/);
});

test('secret: IsZero handed to a widget, returned, tested first, a dotted helper or a method of the file itself passes', () => {
  const r = only(workspace([
    'local d = C_Spell.GetSpellCooldownDuration(1)',
    'bar:SetShown(d:IsZero())',
    'f:SetAlphaFromBoolean(d:HasExpired(), 1, 0)',
    'local z = d:IsZero()',
    'if not issecretvalue(z) and z then end',
    'if MyLib.IsZero(d) then end',
    'local function ready() return d:IsZero() end',
    '',
  ].join('\n')), 'secret');
  assert.equal(r.code, 0, r.out);
  const own = only(workspace('local Obj = {}\nfunction Obj:IsZero() return true end\nif Obj:IsZero() then end\n'), 'secret');
  assert.equal(own.code, 0, own.out);
  assert.equal(only(workspace(DURATION, { secret: { known: ['IsZero', 'HasExpired'] } }), 'secret').code, 0);
});

test('secret: SetAlphaFromBoolean with a literal nil or no argument fails; a value, a variable or "..." passes', () => {
  const r = only(workspace([
    'f:SetAlphaFromBoolean(nil, 1, 0)',
    'self.icon:SetAlphaFromBoolean()',
    'f:SetAlphaFromBoolean(true, 1, 0)',
    'f:SetAlphaFromBoolean(shown)',
    'f:SetAlphaFromBoolean(...)',
    'f:SetAlphaFromBoolean(nil == x)',
    '',
  ].join('\n')), 'secret');
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /Hello\.lua:1 f:SetAlphaFromBoolean\(\) gets a literal nil as argument 1, which throws \(measured-secrets\.json, measured on 1\.60\.1\.\d+, [\d-]+: Declared Nilable=false; throws on literal nil\): pass a value/);
  assert.match(r.out, /Hello\.lua:2 self\.icon:SetAlphaFromBoolean\(\) gets no argument 1/);
  assert.match(r.out, /2 place\(s\) to look at/);
  assert.equal(only(workspace('f:SetAlphaFromBoolean(nil)\n', { secret: { known: ['SetAlphaFromBoolean'] } }), 'secret').code, 0);
});

test('secret: a measured function or dotted nil argument only takes a data entry', () => {
  const index = { flavor: 'forever', secret: {}, secretTypes: {}, globals: {} };
  const measured = {
    methods: new Map(),
    functions: new Map([['C_Thing.IsReady', { tag: 'measured-secrets.json, measured', types: ['bool'] }]]),
    nonNil: new Map([['C_Thing.Set', { tag: 'measured-secrets.json, measured', argIndex: 2, reason: 'throws' }]]),
  };
  const hits = secretUses('if C_Thing.IsReady() then end\nC_Thing.Set(1, nil)\nC_Thing.Set(1, 2)\n', index, null, measured);
  assert.deepEqual(hits.map((h) => `${h.line}:${h.name}:${h.use}`), ['1:C_Thing.IsReady:truth', '2:C_Thing.Set:nil']);
});

test('secret: once the docs tag a measured method, a non-failing [NOTE] says it can be pruned', () => {
  const tagged = only(workspace(GOOD, {}, { isZeroTag: 'SecretWhenCooldownsRestricted' }), 'secret');
  assert.equal(tagged.code, 0, tagged.out);
  assert.match(tagged.out, /\[OK\]\s+secret.*\n\s+\[NOTE\] measured-secrets\.json: IsZero is now tagged in Blizzard docs — safe to prune/);
  assert.doesNotMatch(tagged.out, /HasExpired is now tagged/);
  const failing = only(workspace(GOOD + 'f:SetAlphaFromBoolean(nil)\n', {}, { isZeroTag: 'SecretInActivePvPMatch' }), 'secret');
  assert.equal(failing.code, 1);
  assert.match(failing.out, /1 place\(s\) to look at/);
  assert.match(failing.out, /\[NOTE\] measured-secrets\.json: IsZero is now tagged/);
  assert.doesNotMatch(only(workspace(GOOD), 'secret').out, /\[NOTE\]/);
  assert.deepEqual(pruneNotes({ secretTags: { IsZero: 'SecretReturns' } }, measuredSecrets('classic_era')), []);
});

test('--negative: the breaks the data files describe are planted and caught, a kept name is left out, and another flavor gets no row', () => {
  const r = only(workspace(GOOD), 'api,secret', '--negative');
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /\[CAUGHT\]\s+api\s+3 banned or restricted use\(s\) from banned-apis\.json and the docs' HasRestrictions tags, in Hello\/Hello\.lua/);
  assert.match(r.out, /\[CAUGHT\]\s+secret\s+3 misuse\(s\) of what measured-secrets\.json lists, in Hello\/Hello\.lua/);
  assert.match(r.out, /4 planted break\(s\) caught\./);
  const kept = only(workspace(GOOD, { api: { known: ['TUTORIAL_COMBAT_EVENT'] } }), 'api', '--negative');
  assert.match(kept.out, /\[CAUGHT\]\s+api\s+2 banned or restricted use\(s\)/);
  const other = only(workspace(GOOD, {}, { flavor: 'classic_era' }), 'api,secret', '--negative');
  assert.doesNotMatch(other.out, /banned-apis\.json|measured-secrets\.json/);
});

test('--negative: a data break the check cannot see is ESCAPED, naming what it missed', () => {
  // The file defines an IsZero method of its own, so the check takes every :IsZero() there for it.
  const r = only(workspace(GOOD + 'local Obj = {}\nfunction Obj:IsZero() return true end\n'), 'secret', '--negative');
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /\[ESCAPED\]\s+secret\s+3 misuse\(s\) of what measured-secrets\.json lists, in Hello\/Hello\.lua; the check said: nothing on PlantedBreak7f3a:IsZero\(\), can be a secret value/);
  assert.match(r.out, /1 planted break\(s\) ESCAPED/);
});
