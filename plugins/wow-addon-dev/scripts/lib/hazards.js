'use strict';
// Two checks that read the addon's text against what the UI source says is dangerous:
//   secret: arithmetic, comparison or concatenation on the result of a function whose returns the
//           generated docs tag as possibly secret (the client throws on those operations), of
//           secretwrap(), or of a helper the workspace declares in addons.json ("secret.sources");
//   taint:  an assignment into a Blizzard global, table or named frame (the classic way to taint
//           Blizzard's own code paths).
// Both are text heuristics that lean towards silence; both can be turned off per addon.

const fs = require('fs');
const path = require('path');
const { lex, declarations, is, blockEnd } = require('./luascan');
const { loadIndex, sourceDir, FLAVOR_BRANCH, LIVE } = require('./api');
const { luaFiles, gateSettings } = require('./workspace');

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

// The workspace's own sources and tests, from the "secret" settings. A source is a dotted name
// ("MyLib.Pick": every result may be secret) or { "name": ..., "results": [2, 3] } (only those).
// A test is a function like issecretvalue: a local the file passes to it is left alone. Returns
// { sources: Map last name -> [{ name, results }], tests: Set of last names, count } or { error }.
function secretSettings(cfg) {
  const sources = new Map();
  const tests = new Set();
  let count = 0;
  const list = (key) => (cfg[key] === undefined ? [] : Array.isArray(cfg[key]) ? cfg[key] : null);
  const sourceList = list('sources');
  const testList = list('tests');
  if (!sourceList || !testList) return { error: `"secret.${sourceList ? 'tests' : 'sources'}" must be a list of names` };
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
  for (const raw of testList) {
    if (typeof raw !== 'string' || !NAME.test(raw.trim())) return { error: '"secret.tests" must be a list of names like "MyLib.IsSecret"' };
    const dotted = raw.trim().replace(/:/g, '.');
    tests.add(dotted.slice(dotted.lastIndexOf('.') + 1));
  }
  return { sources, tests, count };
}

// The function called at token k, when its results can be secret: { fn, tag, results, source,
// close } (results: the positions that can be, null for all of them). Documented functions are
// looked up as written (Name or C_X.Name, never on a local); a declared source matches a call
// written with its name or ending with it (ns.MyLib.Pick matches MyLib.Pick).
function secretCall(toks, k, index, locals, settings) {
  const parts = [toks[k].v];
  let colon = false;
  let last = k;
  while ((is(toks[last + 1], '.') || is(toks[last + 1], ':')) && toks[last + 2] && toks[last + 2].t === 'name') {
    if (is(toks[last + 1], ':')) colon = true;
    parts.push(toks[last + 2].v);
    last += 2;
  }
  if (!is(toks[last + 1], '(') || is(toks[k - 1], 'function')) return null;
  const close = closeOf(toks, last + 1);
  const fn = parts.join('.');
  if (parts.length <= 2 && !colon && !locals.has(parts[0])) {
    const always = parts.length === 1 && ALWAYS_SECRET[fn] && (index.globals[fn] & LIVE) ? ALWAYS_SECRET[fn] : null;
    const tag = index.secret[fn] || always;
    if (tag) return { fn, tag, results: null, close };
  }
  for (const source of (settings && settings.sources.get(parts[parts.length - 1])) || []) {
    if (fn === source.name || fn.endsWith(`.${source.name}`)) return { fn, tag: DECLARED, results: source.results, source: source.name, close };
  }
  return null;
}

// `local a, b = ` ending at the "=" before index k: the names, or null.
function localNames(toks, k) {
  if (!is(toks[k - 1], '=')) return null;
  const names = [];
  let j = k - 2;
  while (toks[j] && toks[j].t === 'name') {
    names.unshift(toks[j].v);
    if (!is(toks[j - 1], ',')) break;
    j -= 2;
  }
  return names.length && is(toks[j - 1], 'local') ? names : null;
}

// The names a file uses to ask whether a value is secret: the client's own, the workspace's
// ("secret.tests"), a local set to one of them (local isSecret = issecretvalue or ...), and a
// function of the file that passes its first parameter to one of them.
function testNamesOf(toks, settings) {
  const names = new Set([...SECRET_TESTS, ...(settings ? settings.tests : [])]);
  for (let k = 0; k < toks.length; k++) {
    const value = toks[k + 3];
    if (is(toks[k], 'local') && toks[k + 1] && toks[k + 1].t === 'name' && is(toks[k + 2], '=') && value && value.t === 'name') {
      if (names.has(value.v) && !is(toks[k + 4], '(') && !is(toks[k + 4], '.')) names.add(toks[k + 1].v);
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
      if (toks[b].t === 'name' && names.has(toks[b].v) && is(toks[b + 1], '(') && is(toks[b + 2], param.v)) { names.add(name.v); break; }
    }
  }
  return names;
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

// Uses of possibly-secret results in an operation. `settings` is what secretSettings() read from
// addons.json (optional). Returns [{ name, tag, line, via, source }]. A local is followed in file
// order, from the call that set it to the next statement that declares that name again.
function secretUses(src, index, settings) {
  const toks = lex(src);
  const { locals } = declarations(toks);
  const out = [];
  const held = new Map(); // local name -> { fn, tag, source }
  const tested = new Set();
  const testNames = testNamesOf(toks, settings);
  for (let k = 0; k < toks.length; k++) {
    if (toks[k].t === 'name' && testNames.has(toks[k].v) && is(toks[k + 1], '(') && toks[k + 2] && toks[k + 2].t === 'name') tested.add(toks[k + 2].v);
  }
  for (let k = 0; k < toks.length; k++) {
    const tok = toks[k];
    if (tok.t === 'kw') redeclared(toks, k).forEach((name) => held.delete(name));
    if (tok.t !== 'name') continue;
    const prev = toks[k - 1];
    if (is(prev, '.') || is(prev, ':')) continue;
    const call = secretCall(toks, k, index, locals, settings);
    if (call) {
      const { fn, tag, results, source, close } = call;
      const can = (n) => !results || results.has(n);
      if (can(1) && (isOp(toks[close + 1]) || isOp(prev))) out.push({ name: fn, tag, line: tok.line, source });
      // local a, b = Fn(...)  with nothing after the call (with a "," after it, only a gets a result)
      const names = isOp(toks[close + 1]) ? null : localNames(toks, k);
      const kept = names && is(toks[close + 1], ',') ? names.slice(0, 1) : names || [];
      kept.forEach((name, i) => { if (can(i + 1)) held.set(name, { fn, tag, source }); });
      continue;
    }
    const from = held.get(tok.v);
    if (from && !tested.has(tok.v) && !is(toks[k + 1], '=') && (isOp(toks[k + 1]) || isOp(prev))) {
      out.push({ name: from.fn, tag: from.tag, line: tok.line, via: tok.v, source: from.source });
    }
  }
  return out;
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
function gate(gateName, scan, describe, okText, prepare = () => ({})) {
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
    const checked = [];
    let missing = null;
    for (const flavor of [].concat(entry.flavor || [])) {
      const index = loadIndex(sourceRoot, flavor);
      if (!index) { missing = missing || flavor; continue; }
      checked.push(`${flavor} ${index.build}`);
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
    if (lines.length === 0) return done('ok', `${okText} (${where})`);
    return done('fail', `${lines.length} place(s) to look at (${where})`, lines);
  };
}

const secretGate = gate('secret', secretUses,
  (h) => `${h.via ? `${h.via}, the result of ${h.name}()` : `the result of ${h.name}()`}, can be a secret value (${h.tag}) and is used in an operation: test it with issecretvalue() first`,
  'no operation on a possibly secret result',
  (cfg) => {
    const settings = secretSettings(cfg);
    if (settings.error) return settings;
    const tests = settings.tests.size;
    const note = [settings.count && `${settings.count} source(s)`, tests && `${tests} test(s)`].filter(Boolean).join(' and ');
    return { settings, note: note && `${note} from addons.json` };
  });
const taintGate = gate('taint', taintWrites,
  (h) => `${h.how} ${h.name}, which is Blizzard's: use hooksecurefunc or your own table`,
  "no write into Blizzard's globals, tables or frames");

module.exports = { secretGate, taintGate, secretUses, secretSettings, taintWrites };
