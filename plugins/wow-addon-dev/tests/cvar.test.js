'use strict';
// The opt-in cvar check: a game option changed while the game runs, on throwaway workspaces.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { main } = require('../scripts/check');
const { cvarSets } = require('../scripts/lib/cvar');

function write(root, rel, text) {
  const file = path.join(root, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
}

function workspace(code, entry = {}, checks) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wad-cvar-'));
  write(root, 'Hello/Hello.toc', '## Interface: 16001\n## Title: Hello\nHello.lua\n');
  write(root, 'Hello/Hello.lua', code);
  const manifest = { flavors: { forever: { interface: 16001 } }, addons: { Hello: Object.assign({ kind: 'addon', flavor: 'forever', active: true }, entry) } };
  if (checks) manifest.checks = checks;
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
    return { code: main(['--root', root, '--only', 'cvar', ...more]), out: out.join('\n') };
  } finally {
    console.log = log;
    console.error = error;
  }
}

const SETS = [
  'local _, ns = ...',
  'SetCVar("autoLootDefault", "1")',
  'C_CVar.SetCVar("nameplateShowAll", "1")',
  'local ok = pcall(C_CVar.SetCVar, "a", "1")',
  'local set = C_CVar and C_CVar.SetCVar',
  'set("a", "1")',
  'xpcall(set, print, "a", "1")',
  'local CV = C_CVar',
  'CV.SetCVarBitfield("b", 1, true)',
  'local function Try(fn, ...) return pcall(fn, ...) end',
  'Try(C_CVar.SetCVar, "a", "1")',
  'if type(C_CVar.SetCVar) == "function" and (ns.on and C_CVar.SetCVar) then end',
  '',
].join('\n');

const QUIET = [
  'local _, ns = ...',
  'ns.SetCVar("a", "1")',
  'ns.Options:SetCVar("a", "1")',
  'local v = C_CVar.GetCVar("a")',
  '-- SetCVar("a", "1") in a comment',
  'print("SetCVar(a)")',
  'local f = CreateFrame("Frame")',
  'f:SetScript("OnEvent", function(_, event)',
  '  if event == "PLAYER_LOGOUT" then',
  '    for name, value in pairs(ns.pending) do pcall(C_CVar.SetCVar, name, value) end',
  '  end',
  'end)',
  'function ns:ADDON_LOADED() SetCVar("a", "1") end',
  'ns.Listen(f, "PLAYER_LOGOUT", function() C_CVar.SetCVar("a", "1") end)',
  'local function SetCVarLater(n, v) ns.pending[n] = v end',
  'local found = C_CVar and C_CVar.GetCVar("x")',
  'local done = pcall(C_CVar.SetCVar, "a", "1")',
  '',
].join('\n');

test('cvarSets: direct calls, guarded calls (pcall or the addon\'s own guard) and local aliases of either setter; a test of the name is not a set', () => {
  assert.deepEqual(cvarSets(SETS).map((h) => `${h.line} ${h.how}`), [
    '2 SetCVar', '3 C_CVar.SetCVar', '4 pcall(C_CVar.SetCVar, ...)', '6 set', '7 xpcall(set, ...)', '9 CV.SetCVarBitfield',
    '11 Try(C_CVar.SetCVar, ...)',
  ]);
});

test('cvarSets: other tables, reads, comments, strings and logout or load handlers are left alone', () => {
  // Only the last line, a guarded call outside any handler, is a set; `done` is its result, not an alias.
  assert.deepEqual(cvarSets(QUIET + 'done("x")\nfound.SetCVar("x")\n').map((h) => h.line), [17]);
  const branches = [
    'f:SetScript("OnEvent", function(_, event)',
    '  if event == "PLAYER_LOGIN" then SetCVar("a", "1")',
    '  elseif event == "PLAYER_LOGOUT" then SetCVar("a", "2")',
    '  else SetCVar("a", "3") end',
    'end)',
  ].join('\n');
  assert.deepEqual(cvarSets(branches).map((h) => h.line), [2, 4]);
  assert.deepEqual(cvarSets('function SetCVar(n, v) end\nfunction ns.SetCVar(n, v) end\n'), []);
});

test('cvar: skipped, cleanly, until the addon opts in; "skip" and a setting it cannot read are told apart', () => {
  const off = only(workspace(SETS));
  assert.equal(off.code, 0, off.out);
  assert.match(off.out, /\[SKIP\] cvar\s+not configured \(optional\): "cvar": \{ "allow": \[\] \}/);
  assert.match(only(workspace(SETS, { cvar: 'skip' })).out, /\[SKIP\] cvar\s+"cvar": "skip" in addons\.json/);
  const bad = only(workspace(SETS, { cvar: { allow: 'Options.lua' } }));
  assert.equal(bad.code, 1);
  assert.match(bad.out, /"cvar\.allow" must be a list of paths/);
});

test('cvar: an addon that opted in fails on each set, naming its helper when it has one', () => {
  const r = only(workspace(SETS, { cvar: { allow: [], helper: 'ns.SetLater' } }));
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /7 place\(s\) set a game option mid-session/);
  assert.match(r.out, /\[CVAR\] Hello\/Hello\.lua:2 sets a game option while the game runs \(SetCVar\): Blizzard's handlers for it run inside this call and keep what they store tainted until a \/reload\. Set it at PLAYER_LOGOUT \(or at the addon's load\), or go through ns\.SetLater/);
  assert.match(r.out, /Hello\.lua:4 .*\(pcall\(C_CVar\.SetCVar, \.\.\.\)\)/);
  const quiet = only(workspace(QUIET.replace('local done = pcall(C_CVar.SetCVar, "a", "1")\n', ''), { cvar: { allow: [] } }));
  assert.equal(quiet.code, 0, quiet.out);
  assert.match(quiet.out, /\[OK\]\s+cvar\s+no game option set mid-session \(1 file\(s\) read\)/);
});

test('cvar: an allowed path is one file, never every file of that name; a workspace-wide block opts every addon in', () => {
  const root = workspace('local _, ns = ...\n', { cvar: { allow: ['Options.lua'] } });
  write(root, 'Hello/Options.lua', 'SetCVar("a", "1")\n');
  write(root, 'Hello/Lib/Options.lua', 'SetCVar("a", "1")\n');
  write(root, 'Hello/Libs/Other/Other.lua', 'SetCVar("a", "1")\n');
  const r = only(root);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /Hello\/Lib\/Options\.lua:1 sets a game option/);
  assert.doesNotMatch(r.out, /Hello\/Options\.lua:|Libs\/Other/);
  const all = only(workspace(SETS, {}, { cvar: { allow: [] } }));
  assert.match(all.out, /7 place\(s\) set a game option mid-session/);
  assert.equal(only(workspace(SETS, { cvar: 'skip' }, { cvar: { allow: [] } })).code, 0);
});

test('--negative: the cvar check catches its planted break once opted in, and is unproven before', () => {
  const on = only(workspace('local _, ns = ...\n', { cvar: { allow: [] } }), '--negative');
  assert.equal(on.code, 0, on.out);
  assert.match(on.out, /\[CAUGHT\]\s+cvar\s+a game option set mid-session, in Hello\/Hello\.lua/);
  const off = only(workspace('local _, ns = ...\n'), '--negative');
  assert.match(off.out, /\[UNPROVEN\] cvar\s+the check is skipped/);
});
