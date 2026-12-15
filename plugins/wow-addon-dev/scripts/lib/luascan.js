'use strict';
// A small Lua 5.1 lexer, and what the api check reads off an addon's files with it: which names a
// file calls, which ones it declares itself, and which ones it tests for before using them.
// No parser: every rule here leans towards silence, since a wrong alarm costs more than a miss.

const KEYWORDS = new Set([
  'and', 'break', 'do', 'else', 'elseif', 'end', 'false', 'for', 'function', 'if', 'in', 'local',
  'nil', 'not', 'or', 'repeat', 'return', 'then', 'true', 'until', 'while',
]);

// A long bracket [[ or [=[ at position i: returns the position after its closing bracket, or -1.
function longBracketEnd(src, i) {
  let j = i + 1;
  while (src[j] === '=') j++;
  if (src[j] !== '[') return -1;
  const close = ']' + '='.repeat(j - i - 1) + ']';
  const end = src.indexOf(close, j + 1);
  return end === -1 ? src.length : end + close.length;
}

function countLines(src, from, to) {
  let n = 0;
  for (let k = from; k < to; k++) if (src.charCodeAt(k) === 10) n++;
  return n;
}

// Tokens: { t: 'name' | 'kw' | 'str' | 'num' | 'op', v, line }. Comments are dropped; a string
// keeps its text (escapes left as written, which is enough to compare names).
function lex(src) {
  const out = [];
  const n = src.length;
  let i = 0;
  let line = 1;
  let lineStart = 0;
  while (i < n) {
    const c = src[i];
    if (c === '\n') { line++; i++; lineStart = i; continue; }
    if (c === ' ' || c === '\t' || c === '\r') { i++; continue; }
    if (c === '-' && src[i + 1] === '-') {
      const end = src[i + 2] === '[' ? longBracketEnd(src, i + 2) : -1;
      const stop = end !== -1 ? end : (src.indexOf('\n', i) === -1 ? n : src.indexOf('\n', i));
      line += countLines(src, i, stop);
      i = stop;
      continue;
    }
    if (c === '[' && (src[i + 1] === '[' || src[i + 1] === '=')) {
      const end = longBracketEnd(src, i);
      if (end !== -1) {
        const open = src.indexOf('[', i + 1);
        out.push({ t: 'str', v: src.slice(open + 1, Math.max(open + 1, end - (open - i + 1))), line });
        line += countLines(src, i, end);
        i = end;
        continue;
      }
    }
    if (c === '"' || c === "'") {
      let j = i + 1;
      while (j < n && src[j] !== c && src[j] !== '\n') j += src[j] === '\\' ? 2 : 1;
      out.push({ t: 'str', v: src.slice(i + 1, j), line });
      i = j + 1;
      continue;
    }
    if (/[A-Za-z_]/.test(c)) {
      let j = i + 1;
      while (j < n && /[A-Za-z0-9_]/.test(src[j])) j++;
      const v = src.slice(i, j);
      // bol: the token opens a line at column 0, where top-level statements start.
      out.push({ t: KEYWORDS.has(v) ? 'kw' : 'name', v, line, bol: i === lineStart });
      i = j;
      continue;
    }
    if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(src[i + 1] || ''))) {
      let j = i + 1;
      while (j < n && /[0-9A-Za-z_.]/.test(src[j])) j++;
      out.push({ t: 'num', v: src.slice(i, j), line });
      i = j;
      continue;
    }
    const two = src.slice(i, i + 2);
    const three = src.slice(i, i + 3);
    const v = three === '...' ? three : two === '==' || two === '~=' || two === '<=' || two === '>=' || two === '..' ? two : c;
    out.push({ t: 'op', v, line });
    i += v.length;
  }
  return out;
}

const is = (tok, v) => !!tok && tok.t !== 'str' && tok.v === v;
const isCallOpener = (tok) => !!tok && (tok.t === 'str' || is(tok, '(') || is(tok, '{'));
// After an expression: is it being tested rather than used?
const TEST_AFTER = new Set(['then', 'and', 'or', '==', '~=', ')']);
const TEST_BEFORE = new Set(['if', 'elseif', 'not', 'and', 'or']);
const testedAfter = (tok) => !!tok && tok.t !== 'str' && TEST_AFTER.has(tok.v);
const testedBefore = (tok) => !!tok && tok.t === 'kw' && TEST_BEFORE.has(tok.v);

// Index of the "end" (or "until") closing the block whose body starts at token k, or -1. Counts
// the keywords that open a block (function, do, if, repeat), so while/for count through their "do".
function blockEnd(toks, k) {
  let depth = 1;
  for (; k < toks.length; k++) {
    if (toks[k].t !== 'kw') continue;
    if (['function', 'do', 'if', 'repeat'].includes(toks[k].v)) depth++;
    else if ((toks[k].v === 'end' || toks[k].v === 'until') && --depth === 0) return k;
  }
  return -1;
}

// Names a file declares: locals, parameters and loop variables (file-wide, scope ignored) in
// `locals`; anything assigned or defined as a function, at any depth of a dotted path, in `defined`.
function declarations(toks) {
  const locals = new Set();
  const defined = new Set();
  // Adds the names of a list starting at k; returns the index of the last one.
  const nameList = (k) => {
    while (toks[k] && toks[k].t === 'name') {
      locals.add(toks[k].v);
      if (!is(toks[k + 1], ',')) break;
      k += 2;
    }
    return k;
  };
  for (let k = 0; k < toks.length; k++) {
    const tok = toks[k];
    const next = toks[k + 1];
    if (is(tok, 'local')) {
      if (is(next, 'function')) { if (toks[k + 2] && toks[k + 2].t === 'name') locals.add(toks[k + 2].v); } else k = nameList(k + 1);
    } else if (is(tok, 'for')) {
      nameList(k + 1);
    } else if (is(tok, 'function')) {
      let j = k + 1;
      while (toks[j] && (toks[j].t === 'name' || is(toks[j], '.') || is(toks[j], ':'))) {
        if (toks[j].t === 'name' && !(j === k + 1 && is(toks[k - 1], 'local'))) defined.add(toks[j].v);
        j++;
      }
      if (is(toks[j], '(')) {
        j++;
        while (toks[j] && !is(toks[j], ')')) { if (toks[j].t === 'name') locals.add(toks[j].v); j++; }
      }
    } else if (tok.t === 'name' && is(next, '=')) {
      defined.add(tok.v);
    } else if (tok.t === 'str' && is(toks[k - 1], '[') && is(next, ']') && is(toks[k + 2], '=')) {
      defined.add(tok.v);
    }
  }
  return { locals, defined };
}

// `local A, B = A, B` at the end of a statement: the usual way to cache a global. The local then
// hides every later call, so the caching line itself counts as the use. Returns the tokens.
function cachedGlobals(toks) {
  const out = [];
  for (let k = 0; k < toks.length; k++) {
    if (!is(toks[k], 'local') || is(toks[k + 1], 'function')) continue;
    const names = [];
    let j = k + 1;
    while (toks[j] && toks[j].t === 'name') {
      names.push(toks[j].v);
      if (!is(toks[j + 1], ',')) break;
      j += 2;
    }
    if (!is(toks[j + 1], '=')) continue;
    j += 2;
    for (let n = 0; n < names.length && toks[j] && toks[j].t === 'name'; n++) {
      const after = toks[j + 1];
      const ends = !after || is(after, ',') || after.line > toks[j].line;
      if (ends && toks[j].v === names[n]) out.push(toks[j]);
      if (!is(after, ',')) break;
      j += 2;
    }
  }
  return out;
}

// Locals holding a library fetched through LibStub: `local LSM = LibStub and LibStub("Name", true)`.
// Their methods belong to that library, which may not even be installed, not to Blizzard.
function libLocals(toks) {
  const out = new Set();
  for (let k = 0; k < toks.length; k++) {
    if (!is(toks[k], 'local') || !toks[k + 1] || toks[k + 1].t !== 'name' || !is(toks[k + 2], '=')) continue;
    for (let j = k + 3; toks[j] && toks[j].line === toks[k].line; j++) {
      if (is(toks[j], 'LibStub')) { out.add(toks[k + 1].v); break; }
    }
  }
  return out;
}

// The literal arguments of the call whose "(" is at index open: one entry per argument, the
// string token when the argument is a single string literal, null otherwise.
function literalArgs(toks, open) {
  const args = [];
  let depth = 0;
  let start = open + 1;
  for (let k = open; k < toks.length; k++) {
    const tok = toks[k];
    if (tok.t === 'str') continue;
    if (tok.v === '(' || tok.v === '{' || tok.v === '[') depth++;
    else if (tok.v === ')' || tok.v === '}' || tok.v === ']') depth--;
    const closing = depth === 0;
    if (closing || (depth === 1 && tok.v === ',')) {
      if (k > start) args.push(k - start === 1 && toks[start].t === 'str' ? toks[start] : null);
      start = k + 1;
      if (closing) break;
    }
  }
  return args;
}

// A wrapper named ...Safe is taken to handle an event the client doesn't know.
const EVENT_CALLEE = /^Register(Unit)?Event(?!.*Safe)/;
const EVENT_NAME = /^[A-Z][A-Z0-9]*(_[A-Z0-9]+)+$/;
// Any call that registers events, wrappers included (RegisterEvent, RegisterUnitEvent,
// RegisterEventSafe, RegisterFrameEventAndCallback, RegisterFrameForEvents...): every event name
// written as a string inside its parentheses counts as registered. UnregisterEvent doesn't match.
const REGISTERS_CALLEE = /^Register\w*Event/;

// What one file uses. `locals` are the file's own; `guarded` holds every name (or "Base.field")
// the file tests for somewhere, which is taken as a sign that its absence is handled.
function usesOf(src) {
  const toks = lex(src);
  const { locals, defined } = declarations(toks);
  const uses = [];
  const registers = [];
  const guarded = new Set();
  const cached = new Set(cachedGlobals(toks));
  const libs = libLocals(toks);
  for (let k = 0; k < toks.length; k++) {
    const tok = toks[k];
    const prev = toks[k - 1];
    const next = toks[k + 1];
    if (tok.t === 'str') {
      // _G["Name"] and rawget(_G, "Name") are lookups that can't throw.
      if ((is(prev, '[') && is(toks[k - 2], '_G')) || (is(prev, ',') && is(toks[k - 2], '_G'))) guarded.add(tok.v);
      continue;
    }
    if (tok.t !== 'name') continue;
    const member = is(prev, '.') || is(prev, ':');
    const call = isCallOpener(next);
    if (is(next, '(') && REGISTERS_CALLEE.test(tok.v)) registeredIn(toks, k + 1, registers);
    if (!member) {
      if (is(prev, 'function')) continue;
      if (is(next, '.') && toks[k + 2] && toks[k + 2].t === 'name') {
        const field = toks[k + 2];
        const after = toks[k + 3];
        const pair = `${tok.v}.${field.v}`;
        if (tok.v === '_G') guarded.add(field.v);
        else if (testedAfter(after)) guarded.add(pair);
        else if (!locals.has(tok.v) && /^(C_|[A-Z])/.test(tok.v) && (isCallOpener(after) || tok.v === 'Enum' || /^C_/.test(tok.v))) {
          uses.push({ kind: 'pair', name: pair, base: tok.v, line: field.line });
        }
      }
      if (cached.has(tok)) uses.push({ kind: 'global', name: tok.v, line: tok.line });
      else if (call && !locals.has(tok.v)) uses.push({ kind: 'global', name: tok.v, line: tok.line });
      else if (!call && (testedAfter(next) || testedBefore(prev))) guarded.add(tok.v);
      if (call && EVENT_CALLEE.test(tok.v)) eventUse(toks, k, uses);
      if (call && tok.v === 'CreateFrame') templateUse(toks, k, uses);
      continue;
    }
    if (!call && testedAfter(next)) guarded.add(tok.v);
    const receiver = toks[k - 2];
    const onLib = !!receiver && receiver.t === 'name' && libs.has(receiver.v) && !is(toks[k - 3], '.');
    if (call && is(prev, ':') && !onLib) uses.push({ kind: 'method', name: tok.v, line: tok.line });
    if (call && EVENT_CALLEE.test(tok.v)) eventUse(toks, k, uses);
  }
  return { uses, locals, defined, guarded, registers };
}

// The event names written as strings anywhere inside the parentheses opened at index open.
function registeredIn(toks, open, out) {
  let depth = 0;
  for (let k = open; k < toks.length; k++) {
    const tok = toks[k];
    if (tok.t === 'str') { if (depth > 0 && EVENT_NAME.test(tok.v)) out.push({ name: tok.v, line: tok.line }); continue; }
    if (tok.v === '(' || tok.v === '{' || tok.v === '[') depth++;
    else if ((tok.v === ')' || tok.v === '}' || tok.v === ']') && --depth === 0) return;
  }
}

function eventUse(toks, k, uses) {
  if (!is(toks[k + 1], '(')) return;
  const first = literalArgs(toks, k + 1)[0];
  if (first && EVENT_NAME.test(first.v)) uses.push({ kind: 'event', name: first.v, line: first.line });
}

function templateUse(toks, k, uses) {
  if (!is(toks[k + 1], '(')) return;
  const fourth = literalArgs(toks, k + 1)[3];
  if (!fourth) return;
  for (const name of fourth.v.split(',').map((s) => s.trim()).filter(Boolean)) {
    uses.push({ kind: 'template', name, line: fourth.line });
  }
}

module.exports = { lex, declarations, usesOf, is, isCallOpener, blockEnd, KEYWORDS };
