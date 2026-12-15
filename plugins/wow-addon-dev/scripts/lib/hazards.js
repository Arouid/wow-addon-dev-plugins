'use strict';
// Two checks that read the addon's text against what the UI source says is dangerous:
//   secret: a use a secret can't take (arithmetic, comparison or concatenation; a truth test on a
//           boolean; a length, a string method or tonumber on a string; a table key; a field of a
//           returned table in an operation) on the result of a function whose returns the
//           generated docs tag as possibly secret, of secretwrap(), or of a helper the workspace
//           declares in addons.json ("secret.sources"), followed through locals, plain
//           assignments, local aliases, pcall/xpcall and declared guards, and select(n, ...).
//           Not followed: a value saved into a table or saved variables, a row's fields inside a
//           returned list, a value handed to a function of the addon and used there.
//           data/measured-secrets.json adds, for the addon's flavor, what was measured in game but
//           isn't in the docs: methods and functions whose results are secret, and arguments that
//           throw on nil (a literal nil there, or no argument at all).
//   taint:  an assignment into a Blizzard global, table or named frame (the classic way to taint
//           Blizzard's own code paths).
// Both are text heuristics that lean towards silence; both can be turned off per addon.

const fs = require('fs');
const path = require('path');
const { lex, declarations, is, blockEnd } = require('./luascan');
const { loadIndex, sourceDir, FLAVOR_BRANCH, LIVE } = require('./api');
const { luaFiles, gateSettings } = require('./workspace');
const { flavorEntries, provenance } = require('./data');

const OPS = new Set(['+', '-', '*', '/', '%', '^', '..', '<', '>', '<=', '>=', '==', '~=']);
const isOp = (tok) => !!tok && tok.t === 'op' && OPS.has(tok.v);
const SECRET_TESTS = new Set(['issecretvalue', 'canaccessvalue', 'canaccessallvalues', 'hasanysecretvalues', 'canaccesssecrets', 'scrubsecretvalues', 'scrub']);
// Functions whose results are secret by design, for when the generated docs don't tag them: the
// client's own way to make a secret out of a plain value (FrameScriptDocumentation).
const ALWAYS_SECRET = { secretwrap: 'always' };
const DECLARED = '"secret.sources" in addons.json';
// Blizzard tables that exist to be written to by addons.
const WRITABLE = new Set(['_G', 'SlashCmdList', 'StaticPopupDialogs', 'UISpecialFrames', 'BINDING_HEADER', 'CUSTOM_CLASS_COLORS']);

// Frames the engine creates itself: no Lua or XML file of the UI source defines them.
const ENGINE_FRAMES = new Set(['UIParent', 'WorldFrame']);

// Index of the ")" closing the "(" at index open, or -1.
function closeOf(toks, open) {
  let depth = 0;
  for (let k = open; k < toks.length; k++) {
    if (toks[k].t === 'str') continue;
    if (toks[k].v === '(') depth++;
    else if (toks[k].v === ')' && --depth === 0) return k;
  }
  return -1;
}

const NAME = /^[A-Za-z_][A-Za-z0-9_]*([.:][A-Za-z_][A-Za-z0-9_]*)*$/;

// The workspace's own sources, tests and guards, from the "secret" settings. A source is a dotted
// name ("MyLib.Pick": every result may be secret) or { "name": ..., "results": [2, 3] } (only
// those). A test is a function like issecretvalue: a value the file passes to it is left alone in
// that function. A guard is a function like pcall that calls the function it is handed and gives
// back a success flag first ("MyLib.Call"). Returns { sources: Map last name -> [{ name, results }],
// tests: Set of dotted names, guards: Set of dotted names, count } or { error }.
function secretSettings(cfg) {
  const sources = new Map();
  const tests = new Set();
  const guards = new Set();
  let count = 0;
  const list = (key) => (cfg[key] === undefined ? [] : Array.isArray(cfg[key]) ? cfg[key] : null);
  const sourceList = list('sources');
  const testList = list('tests');
  const guardList = list('guards');
  for (const [key, value] of [['sources', sourceList], ['tests', testList], ['guards', guardList]]) {
    if (!value) return { error: `"secret.${key}" must be a list of names` };
  }
  for (const [i, raw] of sourceList.entries()) {
    const entry = typeof raw === 'string' ? { name: raw } : raw;
    const name = entry && typeof entry.name === 'string' ? entry.name.trim() : '';
    const results = entry && entry.results;
    const goodResults = results === undefined || (Array.isArray(results) && results.length > 0 && results.every((n) => Number.isInteger(n) && n > 0));
    if (!NAME.test(name) || !goodResults) {
      return { error: `"secret.sources" entry ${i + 1} isn't a name like "MyLib.Pick" or { "name": "MyLib.Pick", "results": [1] }` };
    }
    const dotted = name.replace(/:/g, '.');
    const lastName = dotted.slice(dotted.lastIndexOf('.') + 1);
    if (!sources.has(lastName)) sources.set(lastName, []);
    // Declared twice (the workspace's block and the addon's): the results add up.
    const twin = sources.get(lastName).find((s) => s.name === dotted);
    if (twin) {
      twin.results = twin.results && results ? new Set([...twin.results, ...results]) : null;
      continue;
    }
    sources.get(lastName).push({ name: dotted, results: results ? new Set(results) : null });
    count++;
  }
  for (const [key, raw, into] of [...testList.map((t) => ['tests', t, tests]), ...guardList.map((g) => ['guards', g, guards])]) {
    if (typeof raw !== 'string' || !NAME.test(raw.trim())) return { error: `"secret.${key}" must be a list of names like "MyLib.${key === 'tests' ? 'IsSecret' : 'Call'}"` };
    into.add(raw.trim().replace(/:/g, '.'));
  }
  return { sources, tests, guards, count };
}

// data/measured-secrets.json for one flavor: { methods, functions, nonNil }, each a Map
// name -> entry, with `tag` (how it was established, for the message) and, for results, `types`.
const RETURN_TYPE = { boolean: 'bool', bool: 'bool', number: 'number', string: 'string' };
function measuredSecrets(flavor) {
  const out = { methods: new Map(), functions: new Map(), nonNil: new Map() };
  for (const [name, e] of flavorEntries('measured-secrets.json', flavor)) {
    const tag = `measured-secrets.json, ${provenance(e)}`;
    const types = e.returnType ? [RETURN_TYPE[e.returnType] || null] : null;
    if (e.kind === 'method' && NAME.test(name)) out.methods.set(name, Object.assign({ tag, types }, e));
    else if (e.kind === 'function' && NAME.test(name)) out.functions.set(name, Object.assign({ tag, types }, e));
    else if (e.kind === 'nonNilArg' && NAME.test(name) && Number.isInteger(e.argIndex) && e.argIndex >= 1) out.nonNil.set(name, Object.assign({ tag }, e));
  }
  return out;
}
const NO_MEASURED = { methods: new Map(), functions: new Map(), nonNil: new Map() };

// What a declared return type allows: 'bool', 'string', 'number', or null (a table, an object, a
// type the check doesn't know). A result with no declared type (a declared source, secretwrap)
// is 'any'.
const KIND = { bool: 'bool', string: 'string', cstring: 'string', WOWGUID: 'string', uiUnit: 'string', number: 'number', fileID: 'number', luaIndex: 'number', UnitCastBarID: 'number' };
const kindOf = (types, i) => (types ? KIND[types[i - 1]] || null : 'any');
// Which uses each kind of value can't take while it is secret. "op" (arithmetic, comparison,
// concatenation) is checked whatever the kind, as before.
const TAKES = {
  truth: new Set(['bool', 'any']), // measured: a secret boolean raises in a test, a number passes
  length: new Set(['string', 'any']),
  method: new Set(['string', 'any']),
  tonumber: new Set(['string', 'any']),
  key: new Set(['bool', 'string', 'number', 'any']),
  field: new Set([null, 'any']),
};
const USE_TEXT = {
  op: 'is used in an operation',
  truth: 'is tested for truth',
  length: 'has its length taken',
  method: 'has a string method called on it',
  tonumber: 'is handed to tonumber',
  key: 'is used as a table key',
  field: 'has a field read in an operation',
};
const TRUTH_BEFORE = new Set(['if', 'elseif', 'while', 'until', 'not', 'and', 'or']);
const TRUTH_AFTER = new Set(['then', 'and', 'or', 'do']);
// A value right after "and" or "or" is handed on as it is (a and Fn() gives Fn()'s result back
// untested): it is tested only when what follows tests it (if a and Fn() then).
const TESTED_BY = new Set(['if', 'elseif', 'while', 'until', 'not']);

// `x == nil` and `x ~= nil` are allowed on a secret (measured on build 71346).
const nilCompare = (toks, before, after) => ((is(toks[after], '==') || is(toks[after], '~=')) && is(toks[after + 1], 'nil'))
  || ((is(toks[before], '==') || is(toks[before], '~=')) && is(toks[before - 1], 'nil'));

// How the expression spanning tokens [first, last] is used, among the uses above, or [].
function usesOf(toks, first, last) {
  const prev = toks[first - 1];
  const next = toks[last + 1];
  const out = [];
  const goesOn = is(next, '.') || is(next, ':') || is(next, '[') || is(next, '(');
  if (!goesOn && (isOp(next) || isOp(prev)) && !nilCompare(toks, first - 1, last + 1)) out.push('op');
  const kwBefore = prev && prev.t === 'kw' && TESTED_BY.has(prev.v);
  const kwAfter = next && next.t === 'kw' && TRUTH_AFTER.has(next.v);
  if (!goesOn && ((kwBefore && !isOp(next)) || (kwAfter && !isOp(prev)))) out.push('truth');
  if (is(prev, '#')) out.push('length');
  if (is(next, ':') && toks[last + 2] && toks[last + 2].t === 'name' && is(toks[last + 3], '(')) out.push('method');
  if (is(prev, '(') && toks[first - 2] && toks[first - 2].v === 'tonumber' && (is(next, ')') || is(next, ','))) out.push('tonumber');
  if (is(prev, '[') && is(next, ']')) out.push('key');
  if (is(next, '.') && toks[last + 2] && toks[last + 2].t === 'name' && !is(toks[last + 3], '(') && !is(toks[last + 3], '.')
    && (isOp(toks[last + 3]) || isOp(prev)) && !nilCompare(toks, first - 1, last + 3)) out.push('field');
  return out;
}

// The dotted name written from token k on (a.b:c), with the index of its last token.
function chainAt(toks, k) {
  const parts = [toks[k].v];
  let colon = false;
  let last = k;
  while ((is(toks[last + 1], '.') || is(toks[last + 1], ':')) && toks[last + 2] && toks[last + 2].t === 'name') {
    if (is(toks[last + 1], ':')) colon = true;
    parts.push(toks[last + 2].v);
    last += 2;
  }
  return { parts, colon, last };
}

// local A = a.b.c (a plain name or a dotted one, nothing called or indexed): A -> "a.b.c". A local
// that copies a global of its own name (local UnitHealth = UnitHealth) still means the global.
function aliasesOf(toks) {
  const out = new Map();
  for (let k = 0; k < toks.length; k++) {
    if (!is(toks[k], 'local') || !toks[k + 1] || toks[k + 1].t !== 'name' || !is(toks[k + 2], '=') || !toks[k + 3] || toks[k + 3].t !== 'name') continue;
    const { parts, colon, last } = chainAt(toks, k + 3);
    const after = toks[last + 1];
    if (colon || is(after, '(') || is(after, '[') || is(after, ',') || isOp(after) || (after && after.t === 'str') || is(after, '{')) continue;
    if (after && after.t === 'kw' && ['and', 'or'].includes(after.v)) continue;
    out.set(toks[k + 1].v, parts.join('.'));
  }
  return out;
}

// The name a chain stands for once aliases are expanded (twice at most), and whether it reached a
// global through an alias.
function expand(parts, aliases) {
  let out = parts.slice();
  let viaAlias = false;
  for (let i = 0; i < 2 && aliases.has(out[0]); i++) {
    const target = aliases.get(out[0]).split('.');
    if (target[0] === out[0] && target.length === 1) { viaAlias = true; break; }
    out = target.concat(out.slice(1));
    viaAlias = true;
  }
  return { name: out.join('.'), parts: out, viaAlias };
}

// The secret function a reference names (a documented one, secretwrap, one measured-secrets.json
// lists, a declared source): { fn, tag, results, types, source } or null.
function secretFunction(parts, colon, index, locals, aliases, settings, measured = NO_MEASURED) {
  const { name: fn, parts: full, viaAlias } = expand(parts, aliases);
  const rootIsGlobal = viaAlias ? !locals.has(full[0]) || full[0] === parts[0] : !locals.has(full[0]);
  if (full.length <= 2 && !colon && rootIsGlobal) {
    const always = full.length === 1 && ALWAYS_SECRET[fn] && (index.globals[fn] & LIVE) ? ALWAYS_SECRET[fn] : null;
    const tag = index.secret[fn] || always;
    if (tag) return { fn, tag, results: null, types: (index.secretTypes || {})[fn] || (always ? null : []), source: null };
    const m = measured.functions.get(fn);
    if (m) return { fn, tag: m.tag, results: new Set([1]), types: m.types, source: fn };
  }
  for (const source of (settings && settings.sources.get(full[full.length - 1])) || []) {
    if (fn === source.name || fn.endsWith(`.${source.name}`)) return { fn, tag: DECLARED, results: source.results, types: null, source: source.name };
  }
  return null;
}

// The positions that can be secret once each result p is the old result p + delta (null: all).
const shifted = (results, delta) => ({ has: (p) => p + delta >= 1 && (!results || results.has(p + delta)) });

// The call at token k, when its results can be secret: { fn, tag, results, types, source, close }.
// results: the positions that can be (null for all), types: their declared types (null: unknown).
// Followed: a direct call (Name(), C_X.Name(), a declared source), through a local alias of it;
// pcall(Fn, ...), xpcall(Fn, handler, ...) and a declared guard (the results move one place on);
// select(n, Fn(...)).
function secretCall(toks, k, index, locals, aliases, settings, measured = NO_MEASURED) {
  const { parts, colon, last } = chainAt(toks, k);
  if (!is(toks[last + 1], '(') || is(toks[k - 1], 'function')) return null;
  const open = last + 1;
  const close = closeOf(toks, open);
  const { name: called } = expand(parts, aliases);
  const guard = ['pcall', 'xpcall'].includes(called) || [...((settings && settings.guards) || [])].some((g) => called === g || called.endsWith(`.${g}`));
  if (guard && toks[open + 1] && toks[open + 1].t === 'name') {
    const inner = chainAt(toks, open + 1);
    if (is(toks[inner.last + 1], ',') || is(toks[inner.last + 1], ')')) {
      const fnRef = secretFunction(inner.parts, inner.colon, index, locals, aliases, settings, measured);
      if (fnRef) {
        // the success flag comes first: the function's results move one place on
        return Object.assign(fnRef, { fn: `${called}(${fnRef.fn})`, results: shifted(fnRef.results, -1), types: fnRef.types ? [null].concat(fnRef.types) : null, close });
      }
    }
  }
  if (called === 'select' && toks[open + 1] && toks[open + 1].t === 'num' && is(toks[open + 2], ',') && toks[open + 3] && toks[open + 3].t === 'name') {
    const n = Number(toks[open + 1].v);
    const inner = secretCall(toks, open + 3, index, locals, aliases, settings, measured);
    if (inner && inner.close + 1 === close && Number.isInteger(n) && n >= 1) {
      return Object.assign(inner, { fn: `select(${n}, ${inner.fn})`, results: shifted(inner.results, n - 1), types: inner.types ? inner.types.slice(n - 1) : null, close });
    }
  }
  const fnRef = secretFunction(parts, colon, index, locals, aliases, settings, measured);
  return fnRef ? Object.assign(fnRef, { close }) : null;
}

// Index of the "(" or "[" opening the bracket that closes at index close, or -1.
function openOf(toks, close) {
  const pair = { ')': '(', ']': '[' }[toks[close].v];
  let depth = 0;
  for (let k = close; k >= 0; k--) {
    if (toks[k].t === 'str') continue;
    if (toks[k].v === toks[close].v) depth++;
    else if (toks[k].v === pair && --depth === 0) return k;
  }
  return -1;
}

// The first token of the expression a method is called on, when the ":" is at index colon:
// a name (a.b.c), a call or index on one (f(x), t[1]), or a parenthesized expression. -1 when the
// expression can't be read back.
function receiverStart(toks, colon) {
  let k = colon - 1;
  for (;;) {
    const tok = toks[k];
    if (!tok) return -1;
    if (tok.t === 'op' && (tok.v === ')' || tok.v === ']')) {
      const open = openOf(toks, k);
      if (open < 0) return -1;
      const before = toks[open - 1];
      // f(x) or t[x]: go on with what is called or indexed; (expr): it starts here
      if (before && (before.t === 'name' || (before.t === 'op' && (before.v === ')' || before.v === ']')))) { k = open - 1; continue; }
      return toks[open].v === '(' ? open : -1;
    }
    if (tok.t === 'name') {
      if (is(toks[k - 1], '.') || is(toks[k - 1], ':')) { k -= 2; continue; }
      return k;
    }
    return -1;
  }
}

// How a method call reads in a message: "self.timer:IsZero" when what it is called on is a plain
// dotted name, ":IsZero" otherwise.
function methodShown(toks, first, k) {
  const receiver = toks.slice(first, k - 1);
  const plain = receiver.length > 0 && receiver.every((t, i) => (i % 2 === 0 ? t.t === 'name' : is(t, '.')));
  return plain ? `${receiver.map((t) => t.v).join('')}:${toks[k].v}` : `:${toks[k].v}`;
}

// The names a file defines as methods of its own (function Obj:Name()): a call of that name is
// taken to be the file's method, not the client's.
function methodDefs(toks) {
  const out = new Set();
  for (let k = 0; k < toks.length; k++) {
    if (!is(toks[k], 'function')) continue;
    let j = k + 1;
    while (toks[j] && toks[j].t === 'name' && (is(toks[j + 1], '.') || is(toks[j + 1], ':'))) {
      if (is(toks[j + 1], ':') && toks[j + 2] && toks[j + 2].t === 'name') out.add(toks[j + 2].v);
      j += 2;
    }
  }
  return out;
}

// The [first, last] token spans of the arguments of the call whose "(" is at index open.
function argSpans(toks, open) {
  const out = [];
  let depth = 0;
  let start = open + 1;
  for (let k = open; k < toks.length; k++) {
    const tok = toks[k];
    if (tok.t === 'str') continue;
    if (tok.v === '(' || tok.v === '{' || tok.v === '[') depth++;
    else if (tok.v === ')' || tok.v === '}' || tok.v === ']') depth--;
    if (depth === 0 || (depth === 1 && tok.v === ',')) {
      if (k > start) out.push([start, k - 1]);
      start = k + 1;
      if (depth === 0) break;
    }
  }
  return out;
}

// Calls that hand nil where measured-secrets.json says the client throws on it: a literal nil in
// that place, or fewer arguments than that. A plain name is a method (obj:Name(...)); a dotted
// one is that function. Returns [{ name, tag, line, source, use: 'nil', arg }].
function nilArguments(toks, measured, own) {
  const out = [];
  if (!measured.nonNil.size) return out;
  for (let k = 0; k < toks.length; k++) {
    const tok = toks[k];
    if (tok.t !== 'name' || !is(toks[k + 1], '(') || is(toks[k - 1], 'function')) continue;
    let key = null;
    let shown = null;
    if (is(toks[k - 1], ':')) {
      if (measured.nonNil.has(tok.v) && !own.has(tok.v)) {
        key = tok.v;
        const start = receiverStart(toks, k - 1);
        shown = start >= 0 ? methodShown(toks, start, k) : `:${tok.v}`;
      }
    } else {
      let first = k;
      while (is(toks[first - 1], '.') && toks[first - 2] && toks[first - 2].t === 'name') first -= 2;
      if (is(toks[first - 1], ':') || is(toks[first - 1], '.') || is(toks[first - 1], 'function')) continue;
      const dotted = toks.slice(first, k + 1).map((t) => t.v).join('');
      if (dotted.includes('.') && measured.nonNil.has(dotted)) { key = dotted; shown = dotted; }
    }
    if (!key) continue;
    const entry = measured.nonNil.get(key);
    const span = argSpans(toks, k + 1)[entry.argIndex - 1];
    if (span && !(span[0] === span[1] && is(toks[span[0]], 'nil'))) continue;
    out.push({ name: shown, tag: entry.tag, reason: entry.reason, line: tok.line, source: key, use: 'nil', arg: entry.argIndex, missing: !span });
  }
  return out;
}

// Can token k start a statement (the token before it can end one)?
function statementStart(toks, k) {
  const prev = toks[k - 1];
  if (!prev) return true;
  if (prev.t === 'kw') return !['and', 'or', 'not', 'return', 'local', 'for', 'function', 'in', 'until', 'if', 'elseif', 'while'].includes(prev.v);
  return !(isOp(prev) || ['=', '(', '[', '{', ',', '.', ':', '#'].includes(prev.v));
}

// The names assigned by the statement whose "=" is just before index k: `local a, b =` or
// `a, b =` (plain names only), with whether it is a local. null when there is none.
function assignedNames(toks, k) {
  if (!is(toks[k - 1], '=')) return null;
  const names = [];
  let j = k - 2;
  while (toks[j] && toks[j].t === 'name') {
    names.unshift(toks[j].v);
    if (!is(toks[j - 1], ',')) break;
    j -= 2;
  }
  if (!names.length) return null;
  if (is(toks[j - 1], 'local')) return names;
  return statementStart(toks, j) ? names : null;
}

// The ranges of the file's functions: [start, end] token indexes, file level first.
function functionRanges(toks) {
  const out = [[0, toks.length]];
  for (let k = 0; k < toks.length; k++) {
    if (!is(toks[k], 'function')) continue;
    let j = k + 1;
    while (toks[j] && !is(toks[j], '(')) j++;
    const end = blockEnd(toks, closeOf(toks, j) + 1);
    out.push([k, end === -1 ? toks.length : end]);
  }
  return out;
}
const innermost = (ranges, k) => ranges.reduce((best, r) => (r[0] <= k && k <= r[1] && r[1] - r[0] < best[1] - best[0] ? r : best), ranges[0]);

// How a file asks whether a value is secret. strong: the client's own tests, the workspace's
// ("secret.tests", by full name or a name ending with it), and a local set to one of them
// (local isSecret = issecretvalue or ...). derived: a function of the file that passes its first
// parameter to one of them; it counts only where its answer is tested (if, not, and, or...), as a
// function that hands back a scrubbed copy (return nil when secret) doesn't test its argument.
function testsOf(toks, aliases, settings) {
  const configured = [...((settings && settings.tests) || [])];
  const localTests = new Set();
  const derived = new Set();
  const strong = (parts) => {
    const { name } = expand(parts, aliases);
    if (SECRET_TESTS.has(name) || localTests.has(parts.join('.'))) return true;
    return configured.some((t) => name === t || name.endsWith(`.${t}`));
  };
  for (let k = 0; k < toks.length; k++) {
    const value = toks[k + 3];
    if (is(toks[k], 'local') && toks[k + 1] && toks[k + 1].t === 'name' && is(toks[k + 2], '=') && value && value.t === 'name') {
      const { parts, last } = chainAt(toks, k + 3);
      if (strong(parts) && !is(toks[last + 1], '(')) localTests.add(toks[k + 1].v);
      continue;
    }
    if (!is(toks[k], 'function')) continue;
    let j = k + 1;
    while (toks[j] && (toks[j].t === 'name' || is(toks[j], '.') || is(toks[j], ':'))) j++;
    const name = toks[j - 1];
    const param = toks[j + 1];
    if (j === k + 1 || !is(toks[j], '(') || !param || param.t !== 'name') continue;
    const end = blockEnd(toks, closeOf(toks, j) + 1);
    for (let b = j; b < end; b++) {
      if (toks[b].t !== 'name' || is(toks[b - 1], '.') || is(toks[b - 1], ':')) continue;
      const { parts, last } = chainAt(toks, b);
      if (is(toks[last + 1], '(') && is(toks[last + 2], param.v) && strong(parts)) { derived.add(name.v); break; }
    }
  }
  return {
    // 'strong', 'derived' or null for a call written from token k.
    at(k) {
      const { parts, last } = chainAt(toks, k);
      if (!is(toks[last + 1], '(')) return null;
      if (strong(parts)) return { kind: 'strong', last };
      if (parts.length === 1 && derived.has(parts[0])) return { kind: 'derived', last };
      return null;
    },
  };
}

// The names a statement starting at token k declares again: a local, a loop variable, a parameter.
function redeclared(toks, k) {
  const out = [];
  const list = (j) => { while (toks[j] && toks[j].t === 'name') { out.push(toks[j].v); if (!is(toks[j + 1], ',')) break; j += 2; } };
  if (is(toks[k], 'local') && is(toks[k + 1], 'function')) { if (toks[k + 2] && toks[k + 2].t === 'name') out.push(toks[k + 2].v); } else if (is(toks[k], 'local') || is(toks[k], 'for')) list(k + 1);
  else if (is(toks[k], 'function')) {
    let j = k + 1;
    while (toks[j] && !is(toks[j], '(')) j++;
    list(j + 1);
  }
  return out;
}

// Uses of possibly-secret results that a secret can't take. `settings` is what secretSettings()
// read from addons.json (optional). Returns [{ name, tag, line, via, source, use }]. A name is
// followed in file order, from the call that set it (local a, b = Fn() or a = Fn()) to the next
// statement that declares or assigns it again. A test of a name clears its uses in the same
// function only (and the functions written inside it).
function secretUses(src, index, settings, measured = measuredSecrets(index.flavor)) {
  const toks = lex(src);
  const { locals } = declarations(toks);
  const own = methodDefs(toks);
  const aliases = aliasesOf(toks);
  const tests = testsOf(toks, aliases, settings);
  const ranges = functionRanges(toks);
  const out = [];
  const held = new Map(); // name -> { fn, tag, source, kind }
  const tested = new Map(); // name -> [range]
  for (let k = 0; k < toks.length; k++) {
    if (toks[k].t !== 'name' || is(toks[k - 1], '.') || is(toks[k - 1], ':')) continue;
    const test = tests.at(k);
    if (!test || !toks[test.last + 2] || toks[test.last + 2].t !== 'name') continue;
    const prev = toks[k - 1];
    if (test.kind === 'derived' && !(prev && prev.t === 'kw' && TRUTH_BEFORE.has(prev.v))) continue;
    const name = toks[test.last + 2].v;
    if (!tested.has(name)) tested.set(name, []);
    tested.get(name).push(innermost(ranges, k));
  }
  const isTested = (name, k) => (tested.get(name) || []).some((r) => r[0] <= k && k <= r[1]);
  const report = (uses, kind, hit) => {
    for (const use of uses) if (use === 'op' || TAKES[use].has(kind)) { out.push(Object.assign({ use }, hit)); return; }
  };
  // A call whose results can be secret, from its first token `first` to its ")" at `close`: its
  // own uses, and the names it is assigned to.
  const followCall = (first, line, { fn, tag, results, types, source, close }) => {
    const can = (n) => !results || results.has(n);
    if (can(1)) report(usesOf(toks, first, close), kindOf(types, 1), { name: fn, tag, line, source });
    // local a, b = Fn(...) or a, b = Fn(...) with nothing after the call (with a "," after it,
    // only a gets a result)
    const names = isOp(toks[close + 1]) || is(toks[close + 1], '.') || is(toks[close + 1], ':') ? null : assignedNames(toks, first);
    const kept = names && is(toks[close + 1], ',') ? names.slice(0, 1) : names || [];
    kept.forEach((name, i) => { if (can(i + 1)) held.set(name, { fn, tag, source, kind: kindOf(types, i + 1) }); });
  };
  for (let k = 0; k < toks.length; k++) {
    const tok = toks[k];
    if (tok.t === 'kw') redeclared(toks, k).forEach((name) => held.delete(name));
    if (is(tok, '=')) (assignedNames(toks, k + 1) || []).forEach((name) => held.delete(name));
    if (tok.t !== 'name') continue;
    const prev = toks[k - 1];
    // obj:Method(...) that measured-secrets.json lists, whatever obj is (d, self.timer, f(x))
    if (is(prev, ':') && is(toks[k + 1], '(') && measured.methods.has(tok.v) && !own.has(tok.v) && !is(toks[k - 3], 'function')) {
      const first = receiverStart(toks, k - 1);
      const m = measured.methods.get(tok.v);
      if (first >= 0) followCall(first, tok.line, { fn: methodShown(toks, first, k), tag: m.tag, results: new Set([1]), types: m.types, source: tok.v, close: closeOf(toks, k + 1) });
      continue;
    }
    if (is(prev, '.') || is(prev, ':')) continue;
    const call = secretCall(toks, k, index, locals, aliases, settings, measured);
    if (call) {
      followCall(k, tok.line, call);
      k = Math.max(k, chainAt(toks, k).last);
      continue;
    }
    const from = held.get(tok.v);
    if (from && !isTested(tok.v, k) && !(is(toks[k + 1], '=') && statementStart(toks, k))) {
      report(usesOf(toks, k, k), from.kind, { name: from.fn, tag: from.tag, line: tok.line, via: tok.v, source: from.source });
    }
  }
  return out.concat(nilArguments(toks, measured, own));
}

// The [NOTE] lines for measured-secrets.json entries that the docs of this build now tag: the
// entry has done its job and can go.
function pruneNotes(index, measured = measuredSecrets(index.flavor)) {
  const tags = index.secretTags || {};
  return [...measured.methods.keys(), ...measured.functions.keys()]
    .filter((name) => tags[name])
    .map((name) => `[NOTE] measured-secrets.json: ${name} is now tagged in Blizzard docs — safe to prune`);
}

// Writes into Blizzard's namespace. Returns [{ name, line, how }].
function taintWrites(src, index) {
  const toks = lex(src);
  const { locals } = declarations(toks);
  const blizz = (name) => !locals.has(name) && !WRITABLE.has(name) && (ENGINE_FRAMES.has(name) || (index.defs[name] & LIVE) || (index.templates[name] & LIVE));
  const out = [];
  let braces = 0;
  for (let k = 0; k < toks.length; k++) {
    const tok = toks[k];
    if (tok.t === 'op' && tok.v === '{') braces++;
    if (tok.t === 'op' && tok.v === '}') braces--;
    if (tok.t !== 'name' || braces > 0) continue;
    const prev = toks[k - 1];
    if (is(prev, '.') || is(prev, ':') || is(prev, ',') || is(prev, 'local') || is(prev, 'for')) continue;
    if (is(prev, 'function')) {
      if (is(toks[k - 2], 'local') || !blizz(tok.v)) continue;
      out.push({ name: tok.v, line: tok.line, how: is(toks[k + 1], '(') ? 'redefines the global function' : 'defines a function on' });
      continue;
    }
    // a statement starts here only if the previous token can end one
    if (prev && (isOp(prev) || is(prev, '=') || is(prev, '(') || is(prev, '[') || is(prev, 'and') || is(prev, 'or') || is(prev, 'not') || is(prev, 'return') || is(prev, '#'))) continue;
    if (!blizz(tok.v)) continue;
    let j = k + 1;
    let fields = 0;
    while (toks[j]) {
      if (is(toks[j], '.') && toks[j + 1] && toks[j + 1].t === 'name') { j += 2; fields++; continue; }
      if (is(toks[j], '[')) {
        let depth = 0;
        for (; toks[j]; j++) {
          if (toks[j].t === 'str') continue;
          if (toks[j].v === '[') depth++;
          else if (toks[j].v === ']' && --depth === 0) break;
        }
        j++;
        fields++;
        continue;
      }
      break;
    }
    if (is(toks[j], '=')) {
      out.push({ name: tok.v, line: tok.line, how: fields ? 'writes a field of' : 'replaces the global' });
    }
  }
  return out;
}

// prepare(cfg) turns the check's settings into what scan() needs: { settings, note } or { error }.
// notes(index): lines shown whatever the result, which never fail the check.
function gate(gateName, scan, describe, okText, prepare = () => ({}), notes = () => []) {
  return (ctx, name) => {
    const done = (status, summary, lines = []) => ({ gate: gateName, status, summary, lines });
    const entry = ctx.ws.addons[name];
    const cfg = gateSettings(ctx.ws, name, gateName);
    if (cfg === 'skip') return done('skip', `"${gateName}": "skip" in addons.json`);
    const { settings, note, error } = prepare(cfg);
    if (error) return done('fail', error);
    const known = new Set(Array.isArray(cfg.known) ? cfg.known : []);
    const exclude = ['libs'].concat(Array.isArray(cfg.exclude) ? cfg.exclude.map((s) => String(s).toLowerCase()) : []);
    const sourceRoot = ctx.sourceRoot || ctx.root;
    const lines = [];
    const noted = [];
    const checked = [];
    let missing = null;
    for (const flavor of [].concat(entry.flavor || [])) {
      const index = loadIndex(sourceRoot, flavor);
      if (!index) { missing = missing || flavor; continue; }
      checked.push(`${flavor} ${index.build}`);
      noted.push(...notes(index));
      for (const rel of luaFiles(ctx.root, path.join(ctx.root, name))) {
        if (rel.toLowerCase().split('/').slice(1, -1).some((p) => exclude.includes(p))) continue;
        const seen = new Set();
        for (const hit of scan(fs.readFileSync(path.join(ctx.root, rel), 'utf8'), index, settings)) {
          if (known.has(hit.name) || (hit.source && known.has(hit.source)) || seen.has(`${hit.name}|${hit.line}`)) continue;
          seen.add(`${hit.name}|${hit.line}`);
          lines.push(`[${gateName.toUpperCase()} ${flavor}] ${rel}:${hit.line} ${describe(hit)}`);
        }
      }
    }
    if (checked.length === 0) {
      const dir = missing && sourceDir(sourceRoot, missing);
      return done('skip', dir
        ? `no UI source for ${missing}: git clone --depth 1 --branch ${FLAVOR_BRANCH[missing]} https://github.com/Gethe/wow-ui-source.git "${dir}"`
        : `no UI source branch known for ${missing || 'this addon (no "flavor" in addons.json)'}`);
    }
    const where = `${checked.join(', ')}${note ? `; ${note}` : ''}`;
    if (lines.length === 0) return done('ok', `${okText} (${where})`, noted);
    return done('fail', `${lines.length} place(s) to look at (${where})`, lines.concat(noted));
  };
}

const callText = (name) => (name.includes('(') ? name : `${name}()`);
const secretGate = gate('secret', secretUses,
  (h) => (h.use === 'nil'
    ? `${callText(h.name)} gets ${h.missing ? 'no' : 'a literal nil as'} argument ${h.arg}, which throws (${h.tag}: ${h.reason || 'no reason given'}): pass a value`
    : `${h.via ? `${h.via}, the result of ${callText(h.name)}` : `the result of ${callText(h.name)}`}, can be a secret value (${h.tag}) and ${USE_TEXT[h.use] || USE_TEXT.op}: test it with issecretvalue() first`),
  'no operation on a possibly secret result',
  (cfg) => {
    const settings = secretSettings(cfg);
    if (settings.error) return settings;
    const tests = settings.tests.size;
    const guards = settings.guards.size;
    const parts = [settings.count && `${settings.count} source(s)`, tests && `${tests} test(s)`, guards && `${guards} guard(s)`].filter(Boolean);
    const note = parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}` : parts.join('');
    return { settings, note: note && `${note} from addons.json` };
  },
  (index) => pruneNotes(index));
const taintGate = gate('taint', taintWrites,
  (h) => `${h.how} ${h.name}, which is Blizzard's: use hooksecurefunc or your own table`,
  "no write into Blizzard's globals, tables or frames");

module.exports = { secretGate, taintGate, secretUses, secretSettings, taintWrites, measuredSecrets, pruneNotes };
