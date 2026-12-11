'use strict';
// Two checks that read the addon's text against what the UI source says is dangerous:
//   secret: arithmetic, comparison or concatenation on the result of a function whose returns the
//           generated docs tag as possibly secret (the client throws on those operations);
//   taint:  an assignment into a Blizzard global, table or named frame (the classic way to taint
//           Blizzard's own code paths).
// Both are text heuristics that lean towards silence; both can be turned off per addon.

const fs = require('fs');
const path = require('path');
const { lex, declarations, is } = require('./luascan');
const { loadIndex, sourceDir, FLAVOR_BRANCH, LIVE } = require('./api');
const { luaFiles } = require('./workspace');

const OPS = new Set(['+', '-', '*', '/', '%', '^', '..', '<', '>', '<=', '>=', '==', '~=']);
const isOp = (tok) => !!tok && tok.t === 'op' && OPS.has(tok.v);
const SECRET_TESTS = new Set(['issecretvalue', 'canaccessvalue', 'canaccessallvalues', 'hasanysecretvalues', 'canaccesssecrets', 'scrubsecretvalues', 'scrub']);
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

// Uses of possibly-secret results in an operation. Returns [{ name, tag, line, via }].
function secretUses(src, index) {
  const toks = lex(src);
  const { locals } = declarations(toks);
  const out = [];
  const held = new Map(); // local name -> { fn, tag }
  const tested = new Set();
  for (let k = 0; k < toks.length; k++) {
    if (toks[k].t === 'name' && SECRET_TESTS.has(toks[k].v) && is(toks[k + 1], '(') && toks[k + 2] && toks[k + 2].t === 'name') tested.add(toks[k + 2].v);
  }
  for (let k = 0; k < toks.length; k++) {
    const tok = toks[k];
    if (tok.t !== 'name') continue;
    const prev = toks[k - 1];
    if (is(prev, '.') || is(prev, ':')) continue;
    let fn = tok.v;
    let last = k;
    if (is(toks[k + 1], '.') && toks[k + 2] && toks[k + 2].t === 'name') { fn = `${tok.v}.${toks[k + 2].v}`; last = k + 2; }
    const tag = !locals.has(tok.v) && index.secret[fn];
    if (tag && is(toks[last + 1], '(')) {
      const close = closeOf(toks, last + 1);
      if (isOp(toks[close + 1]) || isOp(prev)) out.push({ name: fn, tag, line: tok.line });
      // local a = Fn(...)  with nothing after the call
      if (is(prev, '=') && toks[k - 2] && toks[k - 2].t === 'name' && is(toks[k - 3], 'local') && !isOp(toks[close + 1])) held.set(toks[k - 2].v, { fn, tag });
      continue;
    }
    const from = held.get(tok.v);
    if (from && !tested.has(tok.v) && !is(toks[k + 1], '=') && (isOp(toks[k + 1]) || isOp(prev))) {
      out.push({ name: from.fn, tag: from.tag, line: tok.line, via: tok.v });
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

function gate(gateName, scan, describe, okText) {
  return (ctx, name) => {
    const done = (status, summary, lines = []) => ({ gate: gateName, status, summary, lines });
    const entry = ctx.ws.addons[name];
    if (entry[gateName] === 'skip') return done('skip', `"${gateName}": "skip" in addons.json`);
    const cfg = entry[gateName] && typeof entry[gateName] === 'object' ? entry[gateName] : {};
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
        for (const hit of scan(fs.readFileSync(path.join(ctx.root, rel), 'utf8'), index)) {
          if (known.has(hit.name) || seen.has(`${hit.name}|${hit.line}`)) continue;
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
    if (lines.length === 0) return done('ok', `${okText} (${checked.join(', ')})`);
    return done('fail', `${lines.length} place(s) to look at (${checked.join(', ')})`, lines);
  };
}

const secretGate = gate('secret', secretUses,
  (h) => `${h.via ? `${h.via}, the result of ${h.name}()` : `the result of ${h.name}()`}, can be a secret value (${h.tag}) and is used in an operation: test it with issecretvalue() first`,
  'no operation on a possibly secret result');
const taintGate = gate('taint', taintWrites,
  (h) => `${h.how} ${h.name}, which is Blizzard's: use hooksecurefunc or your own table`,
  "no write into Blizzard's globals, tables or frames");

module.exports = { secretGate, taintGate, secretUses, taintWrites };
