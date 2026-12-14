'use strict';
// The internal check, opt-in: where an addon reads Blizzard's own frames and tables instead of what
// a documented API returns or an event hands over. Blizzard's frames hold state its own code worked
// out, some of it from values the client hides from addons; reading it is how an addon ends up
// leaning on something nobody decided to give it. This check doesn't judge a read: it lists each
// one, and an addon that keeps one records the decision in addons.json, "internal": { "allow": [...] }.
//
// Listed, in each Lua file of an addon that opted in (Libs and "exclude" folders left out):
//   - a field read on a Blizzard global (a frame or table its Lua or XML defines, UIParent,
//     WorldFrame): `PlayerFrame.healthbar`, `Viewer["items"]`, a key read `UIPanelWindows[name]`;
//   - a getter called on one (a method or function named Get..., Is..., Has..., Can..., Enumerate...,
//     Find..., Num..., Should...): `EditModeManagerFrame:IsEditModeActive()`;
//   - the same through `_G.Name`, `_G["Name"]`, a local copy (`local v = PlayerFrame`), and a global
//     picked at run time (`_G[name]`, and a local set from it);
//   - the same on a frame an API hands back (C_NamePlate.GetNamePlateForUnit, GetNamePlates,
//     EnumerateFrames, GetMouseFoci, and "frameSources"), kept in a local or walked in a loop;
//   - a hook on Blizzard's code (hooksecurefunc, HookScript on a Blizzard frame,
//     TooltipDataProcessor.AddTooltipPostCall) whose function uses the arguments Blizzard hands it.
// Quiet: writes (the taint check's), calls that only act (Show, SetPoint, AddLine...), a method
// tested for existence (`X.Method ~= nil`), documented namespaces (C_...), Enum and Constants,
// ALL_CAPS globals (constants and global strings) and the names in "constants".
// A text heuristic like the others, leaning towards silence: not followed are a frame kept in a
// table and read in another file, and a value handed to a function of the addon and read there.

const fs = require('fs');
const path = require('path');
const { lex, declarations, is, blockEnd } = require('./luascan');
const { loadIndex, sourceDir, FLAVOR_BRANCH, LIVE } = require('./api');
const { luaFiles, gateSettings } = require('./workspace');

const ENGINE_FRAMES = new Set(['UIParent', 'WorldFrame']);
const NOT_BLIZZARD = new Set(['_G', 'Enum', 'Constants', 'self']);
// Blizzard's own enum-like tables, quiet like "constants".
const DEFAULT_CONSTANTS = ['AnchorUtil'];
const GETTER = /^(Get|Is|Has|Can|Enumerate|Find|Num|Should|Was|Are|Count)([A-Z_0-9]|$)/;
const FRAME_SOURCES = ['C_NamePlate.GetNamePlateForUnit', 'C_NamePlate.GetNamePlates', 'EnumerateFrames', 'GetMouseFoci', 'GetMouseFocus'];
// grey: an approved grey technique; layout: the shape of the screen, a constant, an anchor; probe: a
// debug or probe read, kinds only; api: a documented function or namespace reached by name;
// review: listed, waiting on a decision.
const VERDICTS = new Set(['grey', 'layout', 'probe', 'api', 'review']);
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const NAME = /^[A-Za-z_][A-Za-z0-9_]*(\.[A-Za-z_][A-Za-z0-9_]*)*$/;

// What the generated docs document (C_Spell, C_Timer..., and the global functions of a file with no
// namespace, UnitHealth...): documented API, not Blizzard's state.
const nsCache = new Map();
function docNamespaces(root, flavor) {
  const dir = sourceDir(root, flavor);
  if (!dir) return new Set();
  if (nsCache.has(dir)) return nsCache.get(dir);
  const out = new Set();
  const docs = path.join(dir, 'Interface', 'AddOns', 'Blizzard_APIDocumentationGenerated');
  if (fs.existsSync(docs)) {
    for (const f of fs.readdirSync(docs)) {
      if (!/\.lua$/i.test(f)) continue;
      const src = fs.readFileSync(path.join(docs, f), 'utf8');
      const spaces = [...src.matchAll(/\bNamespace\s*=\s*"([A-Za-z_][A-Za-z0-9_]*)"/g)].map((m) => m[1]);
      spaces.forEach((n) => out.add(n));
      if (spaces.length) continue;
      const fns = src.match(/\bFunctions\s*=\s*\{[\s\S]*?\n\t\},/);
      for (const m of (fns ? fns[0] : '').matchAll(/\bName\s*=\s*"([A-Za-z_][A-Za-z0-9_]*)",\s*Type\s*=\s*"Function"/g)) out.add(m[1]);
    }
  }
  nsCache.set(dir, out);
  return out;
}

// Reads "internal" from addons.json: { plan } | { skip } | { error }.
function internalSettings(cfg) {
  if (cfg === 'skip') return { skip: '"internal": "skip" in addons.json' };
  const keys = Object.keys(cfg).filter((key) => !key.startsWith('_'));
  if (keys.length === 0) return { skip: 'not configured (optional): "internal": { "allow": [] } in addons.json turns it on' };
  for (const key of ['constants', 'frameSources', 'exclude', 'greyFiles', 'callers']) {
    if (cfg[key] !== undefined && !(Array.isArray(cfg[key]) && cfg[key].every((s) => typeof s === 'string' && s.trim()))) {
      return { error: `"internal.${key}" must be a list of ${key === 'exclude' ? 'folder names' : key === 'greyFiles' ? 'file paths' : 'names'}` };
    }
  }
  const sources = FRAME_SOURCES.concat(cfg.frameSources || []).map((s) => s.trim());
  const bad = sources.find((s) => !NAME.test(s));
  if (bad) return { error: `"internal.frameSources": "${bad}" isn't a function name like "C_NamePlate.GetNamePlateForUnit"` };
  const allow = cfg.allow === undefined ? [] : cfg.allow;
  if (!Array.isArray(allow)) return { error: '"internal.allow" must be a list of entries' };
  const greyFiles = (cfg.greyFiles || []).map((s) => s.trim());
  for (const [i, e] of allow.entries()) {
    const where = `"internal.allow" entry ${i + 1}`;
    if (!e || typeof e !== 'object' || typeof e.file !== 'string' || !e.file.trim()) return { error: `${where} needs a "file" (a path like "MyAddon/Core.lua")` };
    if (!VERDICTS.has(e.verdict)) return { error: `${where} (${e.file}) needs a "verdict": ${[...VERDICTS].join(', ')}` };
    if (typeof e.decided !== 'string' || !DATE.test(e.decided)) return { error: `${where} (${e.file}) needs "decided", the date of the decision (YYYY-MM-DD)` };
    if (typeof e.by !== 'string' || !e.by.trim()) return { error: `${where} (${e.file}) needs "by": who decided` };
    if (e.object !== undefined && typeof e.object !== 'string') return { error: `${where} (${e.file}): "object" must be a name` };
    if (e.reads !== undefined && !(Array.isArray(e.reads) && e.reads.every((s) => typeof s === 'string'))) return { error: `${where} (${e.file}): "reads" must be a list of names` };
    if (e.lines !== undefined && !(Array.isArray(e.lines) && e.lines.every((n) => Number.isInteger(n) || /^\d+-\d+$/.test(String(n))))) return { error: `${where} (${e.file}): "lines" must list line numbers or ranges like "10-20"` };
    if (e.verdict === 'grey' && greyFiles.length && !greyFiles.some((g) => e.file === g || e.file.endsWith(`/${g}`))) {
      return { error: `${where} (${e.file}) says "grey", but the grey techniques live in ${greyFiles.join(', ')} ("internal.greyFiles"): move the read there` };
    }
  }
  return {
    plan: {
      constants: new Set(DEFAULT_CONSTANTS.concat(cfg.constants || [])),
      sources: new Set(sources),
      callers: new Set(['pcall', 'xpcall'].concat((cfg.callers || []).map((s) => s.trim()))),
      exclude: ['libs'].concat((cfg.exclude || []).map((s) => s.toLowerCase())),
      allow: allow.map((e) => Object.assign({}, e, { used: 0 })),
    },
  };
}

// The dotted name written from token k on (a.b.c, no colon), with the index of its last token.
function dotted(toks, k) {
  const parts = [toks[k].v];
  let last = k;
  while (is(toks[last + 1], '.') && toks[last + 2] && toks[last + 2].t === 'name') { parts.push(toks[last + 2].v); last += 2; }
  return { parts, last };
}

const PAIR = { '(': ')', '[': ']', '{': '}' };
function closeOf(toks, open) {
  const want = PAIR[toks[open].v];
  let depth = 0;
  for (let k = open; k < toks.length; k++) {
    if (toks[k].t === 'str') continue;
    if (toks[k].v === toks[open].v) depth++;
    else if (toks[k].v === want && --depth === 0) return k;
  }
  return toks.length - 1;
}

const isCall = (tok) => !!tok && (tok.t === 'str' || is(tok, '(') || is(tok, '{'));
const nilTest = (toks, j) => (is(toks[j], '==') || is(toks[j], '~=')) && is(toks[j + 1], 'nil');
const BINARY = new Set(['+', '-', '*', '/', '%', '^', '..', '<', '>', '<=', '>=', '==', '~=', 'and', 'or']);
const isBinary = (tok) => !!tok && tok.t !== 'str' && BINARY.has(tok.v);

// Can token k start a statement?
function statementStart(toks, k) {
  const prev = toks[k - 1];
  if (!prev) return true;
  if (prev.t === 'kw') return !['and', 'or', 'not', 'return', 'local', 'for', 'function', 'in', 'until', 'if', 'elseif', 'while'].includes(prev.v);
  return !(isBinary(prev) || ['=', '(', '[', '{', ',', '.', ':', '#'].includes(prev.v));
}

// The last token of the operand starting at j (a name with its fields, calls and indexes, a
// literal, a bracketed expression, a table, a function).
function operandEnd(toks, j) {
  const t = toks[j];
  if (!t) return j - 1;
  if (is(t, 'not') || is(t, '-') || is(t, '#')) return operandEnd(toks, j + 1);
  if (is(t, 'function')) { const e = blockEnd(toks, closeOf(toks, j + 1) + 1); return e === -1 ? toks.length - 1 : e; }
  let k;
  if (is(t, '(') || is(t, '{')) k = closeOf(toks, j);
  else if (t.t === 'name' || t.t === 'str' || t.t === 'num' || ['nil', 'true', 'false', '...'].includes(t.v)) k = j;
  else return j - 1;
  for (;;) {
    const n = toks[k + 1];
    if (is(n, '.') && toks[k + 2] && toks[k + 2].t === 'name') k += 2;
    else if (is(n, ':') && toks[k + 2] && toks[k + 2].t === 'name') k += 2;
    else if (is(n, '[') || is(n, '(') || is(n, '{')) k = closeOf(toks, k + 1);
    else if (n && n.t === 'str' && (toks[k].t === 'name' || is(toks[k], ')'))) k += 1;
    else return k;
  }
}

// The last token of the expression starting at j.
function exprEnd(toks, j) {
  let k = operandEnd(toks, j);
  while (isBinary(toks[k + 1])) k = operandEnd(toks, k + 2);
  return k;
}

// The top-level comma-separated pieces of the tokens (a, b): [[from, to], ...].
function splitArgs(toks, a, b) {
  const out = [];
  let from = a;
  for (let k = a; k <= b; k++) {
    if (toks[k].t !== 'str' && PAIR[toks[k].v]) { k = closeOf(toks, k); continue; }
    if (is(toks[k], ',')) { out.push([from, k - 1]); from = k + 1; }
  }
  if (from <= b) out.push([from, b]);
  return out;
}

// The Lua state of one file: which names hold what, and the tests on Blizzard names.
function makeScope(toks, index, plan, namespaces) {
  const { locals } = declarations(toks);
  const blizzName = (name) => !NOT_BLIZZARD.has(name) && !namespaces.has(name) && !plan.constants.has(name) && !/^[A-Z][A-Z0-9_]*$/.test(name)
    && (ENGINE_FRAMES.has(name) || (index.defs[name] & LIVE) || (index.templates[name] & LIVE));
  const tracked = new Map(); // name -> { kind: 'global' | 'dyn' | 'frame', object }
  const blizz = (n) => (tracked.has(n) ? tracked.get(n).kind === 'global' : !locals.has(n) && blizzName(n));
  // A name that stands for Blizzard's state: { object } or null.
  const baseOf = (n) => (tracked.has(n) ? tracked.get(n) : blizz(n) ? { kind: 'global', object: n } : null);
  return { blizzName, tracked, blizz, baseOf };
}

// _G["X"], _G[expr], rawget(_G, "X"), rawget(_G, expr) at token k: { kind, object, last } or null.
function globalFetch(toks, k, scope) {
  if (toks[k] && toks[k].v === '_G' && is(toks[k + 1], '[')) {
    const close = closeOf(toks, k + 1);
    const key = toks[k + 2];
    if (key && key.t === 'str' && close === k + 3) return scope.blizzName(key.v) ? { kind: 'global', object: key.v, last: close } : { skip: true, last: close };
    return { kind: 'dyn', object: '_G[...]', last: close };
  }
  if (toks[k] && toks[k].v === 'rawget' && is(toks[k + 1], '(') && toks[k + 2] && toks[k + 2].v === '_G' && is(toks[k + 3], ',')) {
    const close = closeOf(toks, k + 1);
    const key = toks[k + 4];
    if (key && key.t === 'str' && close === k + 5) return scope.blizzName(key.v) ? { kind: 'global', object: key.v, last: close } : { skip: true, last: close };
    return { kind: 'dyn', object: '_G[...]', last: close };
  }
  return null;
}

// What the expression [a, b] hands back, when it is Blizzard's: { kind, object, shift } or null.
// `A and B and V` stands for V, `V or default` for V; pcall(T.Get, T) gives its value second.
function valueOf(toks, a, b, scope, plan) {
  let ops = [[a, operandEnd(toks, a)]];
  while (ops[ops.length - 1][1] < b && isBinary(toks[ops[ops.length - 1][1] + 1])) {
    const op = toks[ops[ops.length - 1][1] + 1].v;
    if (op === 'or') break;
    if (op !== 'and') return null;
    const from = ops[ops.length - 1][1] + 2;
    ops.push([from, operandEnd(toks, from)]);
  }
  let [x, y] = ops[ops.length - 1];
  while (is(toks[x], '(') && closeOf(toks, x) === y) { x++; y--; }
  if (x === y && toks[x].v === '_G') return { kind: 'dyn', object: '_G', shift: 0 };
  const fetch = globalFetch(toks, x, scope);
  if (fetch) return fetch.skip || fetch.last !== y ? null : { kind: fetch.kind, object: fetch.object, shift: 0 };
  if (!toks[x] || toks[x].t !== 'name') return null;
  const { parts, last } = dotted(toks, x);
  const name = parts.join('.');
  if (is(toks[last + 1], '(') && closeOf(toks, last + 1) === y) {
    if (plan.sources.has(name)) return { kind: 'frame', object: `${name}()`, shift: 0 };
    if (['pcall', 'xpcall'].includes(name)) {
      const args = splitArgs(toks, last + 2, y - 1);
      const f = args[0] && toks[args[0][0]];
      if (!f || f.t !== 'name') return null;
      const inner = dotted(toks, args[0][0]);
      if (inner.last !== args[0][1]) return null;
      const iname = inner.parts.join('.');
      if (plan.sources.has(iname)) return { kind: 'frame', object: `${iname}()`, shift: 1 };
      const base = scope.baseOf(inner.parts[0]);
      const m = inner.parts[inner.parts.length - 1];
      if (base && inner.parts.length > 1 && GETTER.test(m)) return { kind: 'frame', object: `${base.object}:${m}()`, shift: 1 };
      return null;
    }
    const base = scope.baseOf(parts[0]);
    const m = parts[parts.length - 1];
    if (base && parts.length > 1 && GETTER.test(m)) return { kind: 'frame', object: `${base.object}:${m}()`, shift: 0 };
    return null;
  }
  if (is(toks[last + 1], ':') && toks[last + 2] && GETTER.test(toks[last + 2].v) && is(toks[last + 3], '(') && closeOf(toks, last + 3) === y) {
    const base = scope.baseOf(parts[0]);
    if (base) return { kind: 'frame', object: `${[base.object].concat(parts.slice(1)).join('.')}:${toks[last + 2].v}()`, shift: 0 };
    return null;
  }
  if (last !== y) return null;
  if (parts[0] === '_G' && parts.length > 1) parts.shift();
  const base = scope.baseOf(parts[0]);
  if (base && parts.slice(1).every((p) => !/^[a-z_]/.test(p))) return { kind: base.kind, object: [base.object].concat(parts.slice(1)).join('.'), shift: 0 };
  return null;
}

// Fills scope.tracked from the file's assignments and loops, in file order.
function track(toks, scope, plan) {
  for (let k = 0; k < toks.length; k++) {
    if (is(toks[k], 'for')) {
      let j = k + 1;
      const names = [];
      while (toks[j] && toks[j].t === 'name') { names.push(toks[j].v); if (!is(toks[j + 1], ',')) break; j += 2; }
      if (!is(toks[j + 1], 'in') || !toks[j + 2] || !['ipairs', 'pairs'].includes(toks[j + 2].v) || !is(toks[j + 3], '(')) continue;
      const close = closeOf(toks, j + 3);
      const v = valueOf(toks, j + 4, close - 1, scope, plan);
      if (v && names.length) scope.tracked.set(names[names.length - 1], { kind: v.kind === 'global' ? 'frame' : v.kind, object: `${v.object} (in a loop)` });
      continue;
    }
    const isLocal = is(toks[k], 'local') && toks[k + 1] && toks[k + 1].t === 'name';
    if (!isLocal && !(toks[k].t === 'name' && statementStart(toks, k) && !is(toks[k - 1], '.') && !is(toks[k - 1], ':'))) continue;
    let j = isLocal ? k + 1 : k;
    const names = [];
    while (toks[j] && toks[j].t === 'name') { names.push(toks[j].v); if (!is(toks[j + 1], ',')) break; j += 2; }
    if (!is(toks[j + 1], '=')) continue;
    let from = j + 2;
    const values = [];
    for (;;) {
      const end = exprEnd(toks, from);
      if (end < from) break;
      values.push([from, end]);
      if (!is(toks[end + 1], ',')) break;
      from = end + 2;
    }
    names.forEach((n, i) => {
      if (values.length === 1 && i > 0) {
        const v = valueOf(toks, values[0][0], values[0][1], scope, plan);
        if (v && v.shift === i) scope.tracked.set(n, { kind: v.kind, object: v.object });
        return;
      }
      const v = values[i] && valueOf(toks, values[i][0], values[i][1], scope, plan);
      if (v && v.shift === 0) scope.tracked.set(n, { kind: v.kind, object: v.object });
    });
    k = j;
  }
}

// The first read along the chain that starts after token k (the base, written from token `start`),
// or null. Returns { read, how: 'field' | 'getter' | 'index' | 'ref' }.
function readAfter(toks, k, start) {
  let j = k + 1;
  const handedOn = (end) => (is(toks[start - 1], '(') || is(toks[start - 1], ',')) && (is(toks[end + 1], ',') || is(toks[end + 1], ')'));
  while (toks[j]) {
    if (is(toks[j], '.') && toks[j + 1] && toks[j + 1].t === 'name') {
      const name = toks[j + 1].v;
      const after = toks[j + 2];
      if (isCall(after)) return GETTER.test(name) ? { read: name, how: 'getter' } : null;
      if (is(after, '=') && statementStart(toks, start)) return null; // a write: the taint check's
      if (nilTest(toks, j + 2) || (is(toks[start - 1], '(') && toks[start - 2] && toks[start - 2].v === 'type')) return null;
      if (/^[a-z_]/.test(name)) return { read: name, how: 'field' };
      if (GETTER.test(name) && handedOn(j + 1)) return { read: name, how: 'ref' };
      j += 2; // a sub-object (Viewer.Bar), or a method tested for existence
      continue;
    }
    if (is(toks[j], ':') && toks[j + 1] && toks[j + 1].t === 'name') {
      return GETTER.test(toks[j + 1].v) ? { read: toks[j + 1].v, how: 'getter' } : null;
    }
    if (is(toks[j], '[')) {
      const close = closeOf(toks, j);
      const key = toks[j + 1];
      if (is(toks[close + 1], '=') && statementStart(toks, start)) return null;
      if (key && key.t === 'str' && close === j + 2) {
        if (/^[a-z_]/.test(key.v)) return { read: key.v, how: 'field' };
        j = close + 1;
        continue;
      }
      return { read: '[...]', how: 'index' };
    }
    if (j === k + 1 && handedOn(k)) return { read: '', how: 'handed' };
    return null;
  }
  return null;
}

// The parameters a function uses: the literal at token k, or the file's function named there.
function paramsUsed(toks, k, defs) {
  let at = k;
  if (toks[k] && toks[k].t === 'name' && !is(toks[k + 1], '.') && defs.has(toks[k].v)) at = defs.get(toks[k].v);
  if (!is(toks[at], 'function') || !is(toks[at + 1], '(')) return null;
  const close = closeOf(toks, at + 1);
  const params = toks.slice(at + 2, close).filter((t) => t.t === 'name' || is(t, '...')).map((t) => t.v);
  const end = blockEnd(toks, close + 1);
  return params.filter((p) => {
    for (let b = close + 1; b < (end === -1 ? toks.length : end); b++) {
      if (toks[b].v === p && (p === '...' || toks[b].t === 'name') && !is(toks[b - 1], '.') && !is(toks[b - 1], ':')) return true;
    }
    return false;
  });
}

// The hooks on Blizzard's code whose function uses the arguments Blizzard hands it.
function hooks(toks, scope, index) {
  const out = [];
  const rawDefs = new Map();
  for (let k = 0; k < toks.length; k++) {
    if (is(toks[k], 'function') && toks[k + 1] && toks[k + 1].t === 'name' && is(toks[k + 2], '(')) {
      // write a synthetic "function (" position: the params start at k + 2
      rawDefs.set(toks[k + 1].v, k);
    } else if (toks[k].t === 'name' && is(toks[k + 1], '=') && is(toks[k + 2], 'function')) rawDefs.set(toks[k].v, k + 2);
  }
  const used = (k) => {
    if (toks[k] && toks[k].t === 'name' && rawDefs.has(toks[k].v) && !is(toks[k + 1], '.')) {
      const at = rawDefs.get(toks[k].v);
      if (is(toks[at + 1], '(')) return paramsUsed(toks, at, new Map());
      // function F( : shift so that "function" is followed by "("
      const fake = toks.slice(0, at + 1).concat(toks.slice(at + 2));
      return paramsUsed(fake, at, new Map());
    }
    return paramsUsed(toks, k, new Map());
  };
  const target = (a, b) => {
    // a Blizzard object written over tokens [a, b]: { object } or null
    const fetch = globalFetch(toks, a, scope);
    if (fetch) return fetch.skip || fetch.last !== b ? null : { object: fetch.object };
    if (!toks[a] || toks[a].t !== 'name') return null;
    const parts = [toks[a].v];
    for (let j = a + 1; j <= b; j += 2) {
      if (!is(toks[j], '.') || !toks[j + 1] || toks[j + 1].t !== 'name') return null;
      parts.push(toks[j + 1].v);
    }
    const base = scope.baseOf(parts[0]);
    return base ? { object: [base.object].concat(parts.slice(1)).join('.') } : null;
  };
  const push = (object, k, line, through) => {
    const u = used(k);
    if (u && u.length) out.push({ object, read: u.join(', '), how: 'hook', line, through });
  };
  const blizzFunction = (n) => scope.blizzName(n) && !index.templates[n];
  for (let k = 0; k < toks.length; k++) {
    const tok = toks[k];
    if (tok.t !== 'name' || is(toks[k - 1], '.') || is(toks[k - 1], ':') || !is(toks[k + 1], '(')) {
      // X:HookScript(...) and X.AddTooltipPostCall(...)
      if (tok.t === 'name' && (tok.v === 'HookScript' || tok.v === 'AddTooltipPostCall') && (is(toks[k - 1], ':') || is(toks[k - 1], '.')) && is(toks[k + 1], '(')) {
        let a = k - 2;
        while (is(toks[a - 1], '.') && toks[a - 2] && toks[a - 2].t === 'name') a -= 2;
        const t = target(a, k - 2);
        if (!t) continue;
        const args = splitArgs(toks, k + 2, closeOf(toks, k + 1) - 1);
        const fn = args[args.length - 1];
        if (fn) push(`${t.object}:${tok.v}`, fn[0], tok.line);
      }
      continue;
    }
    const close = closeOf(toks, k + 1);
    let args = splitArgs(toks, k + 2, close - 1);
    let callee = dotted(toks, k).parts.join('.');
    if (['pcall', 'xpcall'].includes(tok.v) && args[0] && args[0][0] === args[0][1]) {
      callee = toks[args[0][0]].v;
      args = args.slice(tok.v === 'xpcall' ? 2 : 1);
      if (callee === 'HookScript') continue;
    }
    if (callee === 'hooksecurefunc') {
      if (args.length === 2) {
        const s = toks[args[0][0]];
        if (s.t === 'str' && args[0][0] === args[0][1]) { if (blizzFunction(s.v)) push(s.v, args[1][0], tok.line); }
        else push('a function picked at run time', args[1][0], tok.line);
      } else if (args.length === 3) {
        const t = target(args[0][0], args[0][1]);
        const m = toks[args[1][0]];
        if (t && m.t === 'str') push(`${t.object}.${m.v}`, args[2][0], tok.line);
      }
      continue;
    }
    // a wrapper of the addon's: Hook("ActionButtonDown", function(id) ... end)
    const s = args[0] && toks[args[0][0]];
    if (args.length >= 2 && s.t === 'str' && args[0][0] === args[0][1] && blizzFunction(s.v) && (index.defs[s.v] & LIVE)
      && !scope.blizz(tok.v) && !['type', 'rawget', 'print', 'tostring', 'format'].includes(callee)) {
      const last = args[args.length - 1];
      if (is(toks[last[0]], 'function') || (toks[last[0]].t === 'name' && rawDefs.has(toks[last[0]].v))) push(s.v, last[0], tok.line, callee);
    }
  }
  return out;
}

// Calls whose (object, "name") arguments are no read of the object's field.
const NOT_HELPERS = ['type', 'pcall', 'xpcall', 'ipairs', 'pairs', 'select', 'print', 'tostring',
  'insert', 'tinsert', 'remove', 'tremove'];

// Every read of Blizzard's internals in one file: [{ object, read, how, line }].
function internalReads(src, index, plan, namespaces) {
  const toks = lex(src);
  const scope = makeScope(toks, index, plan, namespaces);
  track(toks, scope, plan);
  const out = [];
  for (let k = 0; k < toks.length; k++) {
    const tok = toks[k];
    if (tok.t !== 'name' || is(toks[k - 1], 'function')) continue;
    const member = is(toks[k - 1], '.') || is(toks[k - 1], ':');
    // a helper handed Blizzard's object and a field name: rawget(item, "auraInstanceID"), Field(x, "list"),
    // ns.Field(x, "list") (a table insert or remove writes, so it is left out)
    if (is(toks[k + 1], '(') && !NOT_HELPERS.includes(tok.v)) {
      const args = splitArgs(toks, k + 2, closeOf(toks, k + 1) - 1);
      const key = args[1] && args[1][0] === args[1][1] && toks[args[1][0]];
      if (!member && tok.v === 'rawget' && args.length === 2 && key && key.t !== 'str' && args[0][0] === args[0][1] && toks[args[0][0]].v !== '_G') {
        const b = toks[args[0][0]].t === 'name' && scope.baseOf(toks[args[0][0]].v);
        if (b) { out.push({ object: b.object, read: '[...]', how: 'index', line: tok.line, through: 'rawget' }); continue; }
      }
      if (key && key.t === 'str' && (/^[a-z_]/.test(key.v) || GETTER.test(key.v))) {
        const [a, b] = args[0];
        const fetch = globalFetch(toks, a, scope);
        let base = null;
        if (fetch && !fetch.skip && fetch.last === b) base = fetch;
        else if (toks[a].t === 'name' && a === b && toks[a].v !== '_G') base = scope.baseOf(toks[a].v);
        if (base) {
          out.push({ object: base.object, read: key.v, how: GETTER.test(key.v) ? 'getter' : 'field', line: tok.line, through: tok.v });
          continue;
        }
      }
    }
    if (member) continue;
    // pairs(X): walking a Blizzard table's keys
    if (tok.v === 'pairs' && is(toks[k + 1], '(')) {
      const close = closeOf(toks, k + 1);
      const v = valueOf(toks, k + 2, close - 1, scope, plan);
      if (v && v.kind !== 'frame') out.push({ object: v.object, read: '', how: 'walk', line: tok.line });
      continue;
    }
    let object;
    let base = k;
    const fetch = globalFetch(toks, k, scope);
    if (fetch) {
      if (fetch.skip) { k = fetch.last; continue; }
      object = fetch.object;
      base = fetch.last;
      if (is(toks[k - 1], '(') && toks[k - 2] && toks[k - 2].v === 'type') { k = fetch.last; continue; }
    } else if (tok.v === '_G' && is(toks[k + 1], '.') && toks[k + 2] && toks[k + 2].t === 'name') {
      if (!scope.blizzName(toks[k + 2].v)) continue;
      object = toks[k + 2].v;
      base = k + 2;
    } else {
      const b = scope.baseOf(tok.v);
      if (!b) continue;
      object = b.object;
    }
    const hit = readAfter(toks, base, k);
    // the first argument of pcall (or of a "callers" function): a function called, not read
    const called = is(toks[k - 1], '(') && toks[k - 2] && (plan.callers.has(toks[k - 2].v)
      || plan.callers.has(toks.slice(Math.max(0, k - 4), k - 1).map((t) => t.v).join('')));
    // handing on: only a global fetched right there (a local holding one is followed where it is read)
    if (hit && !(hit.how === 'handed' && (!fetch || fetch.kind !== 'dyn' || called))) out.push({ object, read: hit.read, how: hit.how, line: tok.line });
    if (fetch) k = fetch.last;
  }
  // a frame source read straight off its call: C_NamePlate.GetNamePlates()[1].namePlateUnitToken
  for (let k = 0; k < toks.length; k++) {
    if (toks[k].t !== 'name' || is(toks[k - 1], '.') || is(toks[k - 1], ':')) continue;
    const { parts, last } = dotted(toks, k);
    const name = parts.join('.');
    if (!plan.sources.has(name) || !is(toks[last + 1], '(')) continue;
    const close = closeOf(toks, last + 1);
    const hit = readAfter(toks, close, k);
    if (hit && hit.how !== 'handed') out.push({ object: `${name}()`, read: hit.read, how: hit.how, line: toks[k].line });
    k = last;
  }
  return out.concat(hooks(toks, scope, index));
}

function lineMatches(lines, n) {
  return lines.some((l) => (Number.isInteger(l) ? l === n : (([a, b]) => n >= a && n <= b)(String(l).split('-').map(Number))));
}

// The allow entry that covers a hit in file rel, or null.
function allowedBy(allow, rel, hit) {
  return allow.find((e) => (rel === e.file || rel.endsWith(`/${e.file}`))
    && (e.object === undefined || e.object === hit.object || hit.object.startsWith(`${e.object}.`) || hit.object.startsWith(`${e.object} `) || hit.object.startsWith(`${e.object}:`))
    && (e.reads === undefined || e.reads.includes(hit.read))
    && (e.lines === undefined || lineMatches(e.lines, hit.line))) || null;
}

const HOW = {
  field: (h) => `reads ${h.read} of ${h.object}${h.through ? ` (through ${h.through})` : ''}`,
  index: (h) => `reads ${h.object} by key (${h.object}[...])`,
  getter: (h) => `calls ${h.object}:${h.read}()`,
  ref: (h) => `hands on ${h.object}.${h.read}`,
  handed: (h) => `hands on ${h.object}`,
  walk: (h) => `walks the keys of ${h.object}`,
  hook: (h) => `hooks ${h.object}${h.through ? ` (through ${h.through})` : ''} and uses what Blizzard hands it (${h.read})`,
};
const OWNER = (h) => (h.object.startsWith('_G[') ? 'a Blizzard global picked at run time'
  : h.object.includes('()') ? 'a frame the client hands over, Blizzard\'s' : 'Blizzard\'s');

function internalGate(ctx, name) {
  const done = (status, summary, lines = []) => ({ gate: 'internal', status, summary, lines });
  const s = internalSettings(gateSettings(ctx.ws, name, 'internal'));
  if (s.skip) return done('skip', s.skip);
  if (s.error) return done('fail', s.error);
  const { plan } = s;
  const entry = ctx.ws.addons[name];
  const sourceRoot = ctx.sourceRoot || ctx.root;
  const lines = [];
  const checked = [];
  const verdicts = {};
  let missing = null;
  for (const flavor of [].concat(entry.flavor || [])) {
    const index = loadIndex(sourceRoot, flavor);
    if (!index) { missing = missing || flavor; continue; }
    checked.push(`${flavor} ${index.build}`);
    const namespaces = docNamespaces(sourceRoot, flavor);
    for (const rel of luaFiles(ctx.root, path.join(ctx.root, name))) {
      if (rel.toLowerCase().split('/').slice(1, -1).some((p) => plan.exclude.includes(p))) continue;
      const seen = new Set();
      for (const hit of internalReads(fs.readFileSync(path.join(ctx.root, rel), 'utf8'), index, plan, namespaces)) {
        const key = `${hit.line}|${hit.object}|${hit.read}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const ok = allowedBy(plan.allow, rel, hit);
        if (ok) { ok.used++; verdicts[ok.verdict] = (verdicts[ok.verdict] || 0) + 1; continue; }
        lines.push(`[INTERNAL ${flavor}] ${rel}:${hit.line} ${HOW[hit.how](hit)}, ${OWNER(hit)}: use a documented API, or record the decision in "internal.allow"`);
      }
    }
  }
  if (checked.length === 0) {
    const dir = missing && sourceDir(sourceRoot, missing);
    return done('skip', dir
      ? `no UI source for ${missing}: git clone --depth 1 --branch ${FLAVOR_BRANCH[missing]} https://github.com/Gethe/wow-ui-source.git "${dir}"`
      : `no UI source branch known for ${missing || 'this addon (no "flavor" in addons.json)'}`);
  }
  for (const e of plan.allow) {
    if (!e.used && (e.file.split('/')[0] === name || !e.file.includes('/'))) {
      lines.push(`[INTERNAL stale] "internal.allow" entry for ${e.file}${e.object ? ` (${e.object}${e.reads ? `: ${e.reads.join(', ')}` : ''})` : ''} matches nothing any more: remove it`);
    }
  }
  const total = Object.values(verdicts).reduce((x, y) => x + y, 0);
  const counted = Object.entries(verdicts).map(([v, n]) => `${n} ${v}`).join(', ');
  const where = `${checked.join(', ')}${total ? `; ${total} place(s) allowed in addons.json: ${counted}` : ''}`;
  const waiting = verdicts.review ? `, ${verdicts.review} of them waiting on a decision ("review")` : '';
  if (lines.length === 0) return done('ok', `no read of Blizzard's frames or tables outside "internal.allow" (${where})${waiting}`);
  return done('fail', `${lines.length} place(s) to look at (${where})`, lines);
}

module.exports = { internalGate, internalSettings, internalReads, docNamespaces };
