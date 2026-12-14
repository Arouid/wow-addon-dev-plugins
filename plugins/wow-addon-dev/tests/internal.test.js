'use strict';
// The opt-in internal check: reads of Blizzard's own frames and tables, on a made-up UI source
// (no clone and no Lua needed).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { main } = require('../scripts/check');
const { internalSettings } = require('../scripts/lib/internal');

function write(root, rel, text) {
  const file = path.join(root, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
}

function workspace(code, internal, extra = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wad-internal-'));
  const ui = 'Documentation/wow-ui-source-forever';
  write(root, `${ui}/version.txt`, '1.60.1.99999\n');
  write(root, `${ui}/Interface/AddOns/Blizzard_APIDocumentationGenerated/SpellDocumentation.lua`,
    'local Spell = {\n\tName = "Spell", Type = "System", Namespace = "C_Spell",\n\tFunctions = {\n\t\t{ Name = "GetSpellName", Type = "Function" },\n\t},\n};');
  write(root, `${ui}/Interface/AddOns/Blizzard_APIDocumentationGenerated/NamePlateDocumentation.lua`,
    'local NP = {\n\tName = "NamePlate", Type = "System", Namespace = "C_NamePlate",\n\tFunctions = {\n\t\t{ Name = "GetNamePlateForUnit", Type = "Function" },\n\t},\n};');
  write(root, `${ui}/Interface/AddOns/Blizzard_APIDocumentationGenerated/UnitDocumentation.lua`,
    'local Unit = {\n\tName = "Unit", Type = "System",\n\tFunctions = {\n\t\t{ Name = "UnitHealth", Type = "Function", SecretReturns = true },\n\t},\n};');
  write(root, `${ui}/Interface/AddOns/Blizzard_Frames/Shared/Frames.lua`, [
    'UIPanelWindows = {}',
    'SOUNDKIT = { IG_MAINMENU_OPEN = 850 }',
    'CooldownViewerUtil = {}',
    'function CooldownViewerUtil.GetTag() end',
    'function MerchantFrame_Update() end',
    'function CreateFrame() end',
    'function hooksecurefunc() end',
  ].join('\n'));
  write(root, `${ui}/Interface/AddOns/Blizzard_Frames/Shared/Frames.xml`,
    '<Ui><Frame name="PlayerFrame"/><Frame name="EssentialCooldownViewer"/></Ui>');
  write(root, 'Hello/Hello.toc', '## Interface: 16001\n## Title: Hello\nHello.lua\n');
  write(root, 'Hello/Hello.lua', code);
  const manifest = { flavors: { forever: { interface: 16001 } }, addons: { Hello: Object.assign({ kind: 'addon', flavor: 'forever', active: true }, extra) } };
  if (internal !== undefined) manifest.checks = { internal };
  write(root, 'addons.json', JSON.stringify(manifest));
  return root;
}

function only(root, ...more) {
  const out = [];
  const log = console.log;
  const error = console.error;
  console.log = (s) => out.push(String(s));
  console.error = (s) => out.push(String(s));
  try {
    return { code: main(['--root', root, '--only', 'internal', ...more]), out: out.join('\n') };
  } finally {
    console.log = log;
    console.error = error;
  }
}

const READS = [
  'local _, ns = ...',
  'local a = PlayerFrame.healthbar',
  'local b = PlayerFrame:GetWidth()',
  'local c = UIPanelWindows[ns.name]',
  'local v = _G["EssentialCooldownViewer"]',
  'local items = v:GetItemFrames()',
  'for _, item in ipairs(items) do local x = item.cooldownInfo end',
  'local dyn = _G[ns.name]',
  'local d = dyn.flag',
  'local plate = C_NamePlate.GetNamePlateForUnit("target")',
  'local lvl = plate:GetFrameLevel()',
  'local p = C_NamePlate and C_NamePlate.GetNamePlateForUnit and C_NamePlate.GetNamePlateForUnit("target")',
  'local shown = p:IsVisible()',
  'local ok, w = pcall(PlayerFrame.GetWidth, PlayerFrame)',
  'local tag = CooldownViewerUtil.GetTag()',
  'hooksecurefunc("MerchantFrame_Update", function(self) print(self) end)',
  'PlayerFrame:HookScript("OnShow", function(frame) print(frame) end)',
  'local unit = ns.Field(PlayerFrame, "unit")',
  'for key in pairs(UIPanelWindows) do print(key) end',
  'local function Hook(name, fn) hooksecurefunc(name, fn) end',
  'Hook("MerchantFrame_Update", function(arg) print(arg) end)',
  '',
].join('\n');

const QUIET = [
  'local _, ns = ...',
  'local f = CreateFrame("Frame", nil, UIParent)',
  'PlayerFrame:Show()',
  'PlayerFrame:SetPoint("CENTER")',
  'UIPanelWindows.Mine = {}',
  'if PlayerFrame.GetWidth ~= nil then end',
  'if type(PlayerFrame.IsShown) == "function" then end',
  'local name = C_Spell.GetSpellName(1)',
  'local hp = UnitHealth("player")',
  'local sound = SOUNDKIT.IG_MAINMENU_OPEN',
  'local mana = Enum.PowerType.Mana',
  'hooksecurefunc("MerchantFrame_Update", function() ns.dirty = true end)',
  'local ok = pcall(_G[ns.fn], 1)',
  'local own = {}',
  'own.x = own.y',
  'f:HookScript("OnShow", function(self) self:Hide() end)',
  'local Ask = ns.Ask',
  'local dead = Ask(UnitHealth, "pet")',
  '',
].join('\n');

const lineOf = (code, text) => code.split('\n').findIndex((l) => l.includes(text)) + 1;

test('internal: off until addons.json turns it on', () => {
  const r = only(workspace(READS));
  assert.equal(r.code, 0);
  assert.match(r.out, /\[SKIP\] internal not configured \(optional\)/);
});

test('internal: reads of Blizzard frames and tables, the frames an API hands over, globals picked at run time and hooks that use their arguments are listed', () => {
  const r = only(workspace(READS, { allow: [] }));
  assert.equal(r.code, 1);
  const want = [
    [lineOf(READS, 'PlayerFrame.healthbar'), 'reads healthbar of PlayerFrame'],
    [lineOf(READS, 'PlayerFrame:GetWidth()'), 'calls PlayerFrame:GetWidth()'],
    [lineOf(READS, 'UIPanelWindows[ns.name]'), 'reads UIPanelWindows by key'],
    [lineOf(READS, 'v:GetItemFrames()'), 'calls EssentialCooldownViewer:GetItemFrames()'],
    [lineOf(READS, 'item.cooldownInfo'), 'reads cooldownInfo of EssentialCooldownViewer:GetItemFrames() (in a loop)'],
    [lineOf(READS, 'dyn.flag'), 'reads flag of _G[...], a Blizzard global picked at run time'],
    [lineOf(READS, 'plate:GetFrameLevel()'), 'calls C_NamePlate.GetNamePlateForUnit():GetFrameLevel()'],
    [lineOf(READS, 'p:IsVisible()'), 'calls C_NamePlate.GetNamePlateForUnit():IsVisible()'],
    [lineOf(READS, 'pcall(PlayerFrame.GetWidth'), 'hands on PlayerFrame.GetWidth'],
    [lineOf(READS, 'CooldownViewerUtil.GetTag()'), 'calls CooldownViewerUtil:GetTag()'],
    [lineOf(READS, 'function(self) print(self)'), 'hooks MerchantFrame_Update and uses what Blizzard hands it (self)'],
    [lineOf(READS, 'HookScript("OnShow", function(frame)'), 'hooks PlayerFrame:HookScript and uses what Blizzard hands it (frame)'],
    [lineOf(READS, 'ns.Field(PlayerFrame, "unit")'), 'reads unit of PlayerFrame (through Field)'],
    [lineOf(READS, 'pairs(UIPanelWindows)'), 'walks the keys of UIPanelWindows'],
    [lineOf(READS, 'Hook("MerchantFrame_Update"'), 'hooks MerchantFrame_Update (through Hook) and uses what Blizzard hands it (arg)'],
  ];
  for (const [line, text] of want) assert.ok(r.out.includes(`Hello/Hello.lua:${line} ${text}`), `missing line ${line}: ${text}\n${r.out}`);
  assert.equal((r.out.match(/\[INTERNAL forever\]/g) || []).length, want.length, r.out);
});

test('internal: writes, calls that only act, existence tests, documented API, constants, our own frames and functions called by name stay quiet', () => {
  const r = only(workspace(QUIET, { allow: [] }));
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /\[OK\]\s+internal no read of Blizzard's frames or tables outside "internal.allow"/);
});

test('internal: an allow entry covers its reads, and says how many wait on a decision; one that matches nothing is stale', () => {
  const allow = [
    { file: 'Hello/Hello.lua', verdict: 'review', decided: '2026-12-13', by: 'Finess' },
  ];
  const ok = only(workspace(READS, { allow }));
  assert.equal(ok.code, 0, ok.out);
  assert.match(ok.out, /15 place\(s\) allowed in addons.json: 15 review\), 15 of them waiting on a decision/);
  const narrow = only(workspace(READS, { allow: [{ file: 'Hello/Hello.lua', object: 'PlayerFrame', reads: ['healthbar'], verdict: 'layout', decided: '2026-12-13', by: 'Finess' }] }));
  assert.equal(narrow.code, 1);
  assert.ok(!narrow.out.includes('reads healthbar of PlayerFrame'), narrow.out);
  assert.ok(narrow.out.includes('calls PlayerFrame:GetWidth()'), narrow.out);
  const stale = only(workspace(QUIET, { allow: [{ file: 'Hello/Hello.lua', object: 'PlayerFrame', reads: ['healthbar'], verdict: 'layout', decided: '2026-12-13', by: 'Finess' }] }));
  assert.equal(stale.code, 1);
  assert.match(stale.out, /\[INTERNAL stale\] "internal.allow" entry for Hello\/Hello.lua \(PlayerFrame: healthbar\) matches nothing any more/);
});

test('internal: an allow entry needs a verdict, a date and who decided; "grey" only in the grey files', () => {
  const base = { file: 'Hello/Hello.lua', verdict: 'layout', decided: '2026-12-13', by: 'Finess' };
  assert.match(internalSettings({ allow: [Object.assign({}, base, { decided: undefined })] }).error, /needs "decided"/);
  assert.match(internalSettings({ allow: [Object.assign({}, base, { by: '' })] }).error, /needs "by"/);
  assert.match(internalSettings({ allow: [Object.assign({}, base, { verdict: 'fine' })] }).error, /needs a "verdict"/);
  assert.match(internalSettings({ greyFiles: ['Hello/Grey.lua'], allow: [Object.assign({}, base, { verdict: 'grey' })] }).error, /the grey techniques live in Hello\/Grey.lua/);
  assert.equal(internalSettings({ greyFiles: ['Hello/Grey.lua'], allow: [Object.assign({}, base, { file: 'Hello/Grey.lua', verdict: 'grey' })] }).error, undefined);
  const r = only(workspace(READS, { allow: [Object.assign({}, base, { decided: 'soon' })] }));
  assert.equal(r.code, 1);
  assert.match(r.out, /\[FAIL\] internal "internal.allow" entry 1 \(Hello\/Hello.lua\) needs "decided"/);
});

test('internal: "callers" and "constants" quiet a function called by name and a constant table', () => {
  const code = 'local _, ns = ...\nlocal r = ns.Call(_G[ns.fn], 1)\nlocal m = CooldownViewerUtil.mode\n';
  assert.equal(only(workspace(code, { allow: [] })).code, 1);
  assert.equal(only(workspace(code, { callers: ['ns.Call'], constants: ['CooldownViewerUtil'] })).code, 0);
});

test('--negative: the internal check catches its planted break', () => {
  const r = only(workspace('local _, ns = ...\n', { allow: [] }), '--negative');
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /\[CAUGHT\]\s+internal\s+a field read off Blizzard's WorldFrame/);
});
