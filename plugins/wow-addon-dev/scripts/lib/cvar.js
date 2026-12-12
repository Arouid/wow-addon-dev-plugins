'use strict';
// The cvar check, opt-in: an addon that changes a game option (a CVar) while the game runs. The
// client tells Blizzard's own code about the change inside the setter's call (CVAR_UPDATE, the
// options' callback registry, an event of its own for some options), so whatever those handlers
// store is written in the addon's taint and stays so until a /reload; a protected action that
// later reads it is blocked. The sure moment is PLAYER_LOGOUT (a /reload fires it too); at the
// addon's own load, only for an option no Blizzard code that loaded earlier listens to.
// In an addon that opted in ("cvar": { "allow": [...] } in addons.json), every call of SetCVar or
// SetCVarBitfield (global or C_CVar's) is listed outside the allowed files: a direct call, a setter
// handed as the first argument of a call (pcall(C_CVar.SetCVar, ...), a guard of the addon's own
// such as Try(set, ...)), and one through a local alias (local set = C_CVar.SetCVar, local CV = C_CVar). Left alone: a call inside an if that tests the event against
// "PLAYER_LOGOUT" or "ADDON_LOADED", inside a function named after one of them, or inside a
// function handed to a call that names one of them.
// Text heuristics, leaning towards silence. Not followed: an alias kept in a table field, a setter
// reached through a string (_G["SetCVar"]), Blizzard's Settings API.

const fs = require('fs');
const path = require('path');
const { lex, is, blockEnd } = require('./luascan');
const { luaFiles, gateSettings } = require('./workspace');
const { allowed } = require('./combat');

const SETTERS = new Set(['SetCVar', 'SetCVarBitfield']);
const SAFE_EVENTS = new Set(['PLAYER_LOGOUT', 'ADDON_LOADED']);
const OPEN = { '(': ')', '{': '}', '[': ']' };
const CLOSE = { ')': '(', '}': '{', ']': '[' };

function enclosing(toks, k) {
  let depth = 0;
  for (let j = k - 1; j >= 0; j--) {
    const tok = toks[j];
    if (tok.t === 'str') continue;
    if (CLOSE[tok.v]) depth++;
    else if (OPEN[tok.v] && depth-- === 0) return j;
  }
  return -1;
}

function closing(toks, open) {
  let depth = 0;
  for (let k = open; k < toks.length; k++) {
    const tok = toks[k];
    if (tok.t === 'str') continue;
    if (OPEN[tok.v]) depth++;
    else if (CLOSE[tok.v] && --depth === 0) return k;
  }
  return -1;
}

const dotted = (tok) => is(tok, '.') || is(tok, ':');

// The setter written at index k, or null: SetCVar (the global), C_CVar.SetCVar, <alias of C_CVar>.SetCVar,
// or a local alias of a setter. Returns { name, end } where end is the index of its last token.
function setterAt(toks, k, aliases) {
  const tok = toks[k];
  if (!tok || tok.t !== 'name' || dotted(toks[k - 1])) return null;
  if (SETTERS.has(tok.v) || aliases.setters.has(tok.v)) return { name: tok.v, end: k };
  if ((tok.v === 'C_CVar' || aliases.tables.has(tok.v)) && is(toks[k + 1], '.') && toks[k + 2] && SETTERS.has(toks[k + 2].v) && !dotted(toks[k + 3])) {
    return { name: `${tok.v}.${toks[k + 2].v}`, end: k + 2 };
  }
  return null;
}

// The values of `local a, b = x, y` (or a plain `a, b = x, y`) whose "=" is at index eq, matched
// to their names: [[name, firstTokenIndex, lastTokenIndex], ...]. Values stop at the end of the line.
function assignments(toks, eq) {
  const names = [];
  let j = eq - 1;
  while (toks[j] && toks[j].t === 'name' && !dotted(toks[j - 1])) {
    names.unshift(toks[j].v);
    if (!is(toks[j - 1], ',')) break;
    j -= 2;
  }
  if (!names.length) return [];
  const line = toks[eq].line;
  const out = [];
  let start = eq + 1;
  let depth = 0;
  for (let k = eq + 1; k <= toks.length; k++) {
    const tok = toks[k];
    const stop = !tok || (depth === 0 && (tok.line !== line && k > start)) || is(tok, ';');
    if (!stop && tok.t !== 'str' && OPEN[tok.v]) depth++;
    else if (!stop && tok.t !== 'str' && CLOSE[tok.v]) depth--;
    if (stop || (depth === 0 && is(tok, ','))) {
      if (out.length < names.length) out.push([names[out.length], start, k - 1]);
      if (stop) break;
      start = k + 1;
    }
  }
  return out;
}

// Local aliases of a setter (local set = C_CVar.SetCVar, local set = C_CVar and C_CVar.SetCVar)
// and of C_CVar itself (local CV = C_CVar), file-wide: scope is ignored, like the other checks.
function aliasesOf(toks) {
  const aliases = { setters: new Set(), tables: new Set() };
  let grew = true;
  while (grew) {
    grew = false;
    for (let eq = 0; eq < toks.length; eq++) {
      if (!is(toks[eq], '=')) continue;
      for (const [name, from, to] of assignments(toks, eq)) {
        if (aliases.setters.has(name) || aliases.tables.has(name) || SETTERS.has(name)) continue;
        let found = null;
        for (let k = from; k <= to && !found; k++) {
          // a whole operand: after "=", "and" or "or", and ending the value or before "and"/"or"
          if (!(k === from || is(toks[k - 1], 'and') || is(toks[k - 1], 'or'))) continue;
          const s = setterAt(toks, k, aliases);
          const ends = (e) => e === to || is(toks[e + 1], 'and') || is(toks[e + 1], 'or');
          if (s && ends(s.end)) found = 'setters';
          else if (!s && toks[k].t === 'name' && (toks[k].v === 'C_CVar' || aliases.tables.has(toks[k].v)) && k === from && (k === to || is(toks[k + 1], 'or'))) found = 'tables';
        }
        if (found) { aliases[found].add(name); grew = true; }
      }
    }
  }
  return aliases;
}

// The callee of the call whose "(" is at index open, as written (a.b:c), or null.
function calleeOf(toks, open) {
  let k = open - 1;
  if (!toks[k] || toks[k].t !== 'name') return null;
  let first = k;
  while (dotted(toks[first - 1]) && toks[first - 2] && toks[first - 2].t === 'name') first -= 2;
  return toks.slice(first, k + 1).map((t) => t.v).join('');
}

// Each function of the file: [startIndex ("function"), endIndex ("end")].
function functionRanges(toks) {
  const out = [];
  for (let k = 0; k < toks.length; k++) {
    if (!is(toks[k], 'function')) continue;
    let j = k + 1;
    while (toks[j] && !is(toks[j], '(')) j++;
    const close = closing(toks, j);
    const end = close === -1 ? -1 : blockEnd(toks, close + 1);
    out.push([k, end === -1 ? toks.length : end]);
  }
  return out;
}

const safeEvent = (tok) => !!tok && tok.t === 'str' && SAFE_EVENTS.has(tok.v);

// Is the function starting at index f named after a safe event (function ns:PLAYER_LOGOUT(),
// f.ADDON_LOADED = function), or handed to a call that names one (Register(f, "PLAYER_LOGOUT", function ...))?
function handlerFor(toks, f) {
  const named = toks[f + 1] && toks[f + 1].t === 'name' ? f + 1 : -1;
  if (named !== -1) {
    let k = named;
    while (dotted(toks[k + 1]) && toks[k + 2] && toks[k + 2].t === 'name') k += 2;
    if (SAFE_EVENTS.has(toks[k].v)) return true;
  }
  if (is(toks[f - 1], '=') && toks[f - 2] && SAFE_EVENTS.has(toks[f - 2].v)) return true;
  if (is(toks[f - 1], '(') || is(toks[f - 1], ',')) {
    const open = enclosing(toks, f);
    if (open !== -1 && is(toks[open], '(')) {
      for (let k = open + 1; k < f; k++) if (safeEvent(toks[k])) return true;
    }
  }
  return false;
}

// The [then, blockEnd] of every if/elseif whose condition compares with "PLAYER_LOGOUT" or "ADDON_LOADED".
function guardedBlocks(toks) {
  const out = [];
  for (let k = 0; k < toks.length; k++) {
    if (!(is(toks[k], 'if') || is(toks[k], 'elseif'))) continue;
    let t = k + 1;
    let tests = false;
    for (; toks[t] && !is(toks[t], 'then'); t++) {
      if (safeEvent(toks[t]) && (is(toks[t - 1], '==') || is(toks[t + 1], '=='))) tests = true;
    }
    if (!tests || !toks[t]) continue;
    let depth = 0;
    let e = t + 1;
    for (; e < toks.length; e++) {
      const tok = toks[e];
      if (tok.t !== 'kw') continue;
      if (['function', 'do', 'if', 'repeat'].includes(tok.v)) depth++;
      else if (depth === 0 && ['elseif', 'else', 'end'].includes(tok.v)) break;
      else if (tok.v === 'end' || tok.v === 'until') depth--;
    }
    out.push([t, e]);
  }
  return out;
}

// Where a file sets a game option itself. Returns [{ line, how }].
function cvarSets(src) {
  const toks = lex(src);
  const aliases = aliasesOf(toks);
  const fns = functionRanges(toks);
  const blocks = guardedBlocks(toks);
  const guarded = (k) => blocks.some(([a, b]) => a < k && k < b)
    || fns.some(([a, b]) => a < k && k < b && handlerFor(toks, a));
  const out = [];
  for (let k = 0; k < toks.length; k++) {
    const s = setterAt(toks, k, aliases);
    if (!s || is(toks[k - 1], 'function')) continue;
    const after = toks[s.end + 1];
    let how = null;
    if (is(after, '(')) {
      how = s.name;
    } else if (is(after, ',') && is(toks[k - 1], '(')) {
      // handed to a guard (pcall, xpcall, a wrapper of the addon's own) that calls it
      const callee = calleeOf(toks, k - 1);
      if (callee) how = `${callee}(${s.name}, ...)`;
    }
    if (how && !guarded(k)) out.push({ line: toks[k].line, how });
  }
  return out;
}

function cvarSettings(cfg) {
  if (cfg === 'skip') return { skip: '"cvar": "skip" in addons.json' };
  const keys = Object.keys(cfg).filter((key) => !key.startsWith('_'));
  if (keys.length === 0) {
    return { skip: 'not configured (optional): "cvar": { "allow": [] } in addons.json turns it on' };
  }
  for (const key of ['allow', 'exclude']) {
    if (cfg[key] !== undefined && !(Array.isArray(cfg[key]) && cfg[key].every((s) => typeof s === 'string'))) {
      return { error: `"cvar.${key}" must be a list of paths` };
    }
  }
  if (cfg.helper !== undefined && (typeof cfg.helper !== 'string' || !cfg.helper.trim())) {
    return { error: '"cvar.helper" must be the name of the function this addon changes game options through, like "MyLib.SetLater"' };
  }
  return {
    helper: cfg.helper ? cfg.helper.trim() : null,
    allow: cfg.allow || [],
    exclude: ['libs'].concat((cfg.exclude || []).map((s) => s.toLowerCase())),
  };
}

function cvarFiles(ctx, name, plan) {
  return luaFiles(ctx.root, path.join(ctx.root, name))
    .filter((rel) => !rel.toLowerCase().split('/').slice(1, -1).some((p) => plan.exclude.includes(p)))
    .filter((rel) => !allowed(rel, plan.allow, name));
}

function cvarGate(ctx, name) {
  const done = (status, summary, lines = []) => ({ gate: 'cvar', status, summary, lines });
  const plan = cvarSettings(gateSettings(ctx.ws, name, 'cvar'));
  if (plan.skip) return done('skip', plan.skip);
  if (plan.error) return done('fail', plan.error);
  const files = cvarFiles(ctx, name, plan);
  const instead = plan.helper ? `go through ${plan.helper}` : 'go through a helper of the addon (its file in "cvar.allow")';
  const lines = [];
  for (const rel of files) {
    for (const hit of cvarSets(fs.readFileSync(path.join(ctx.root, rel), 'utf8'))) {
      lines.push(`[CVAR] ${rel}:${hit.line} sets a game option while the game runs (${hit.how}): Blizzard's handlers for it run inside this call and keep what they store tainted until a /reload. Set it at PLAYER_LOGOUT (or at the addon's load), or ${instead}`);
    }
  }
  const read = `${files.length} file(s) read${plan.allow.length ? `, ${plan.allow.join(', ')} allowed` : ''}`;
  if (lines.length === 0) return done('ok', `no game option set mid-session (${read})`);
  return done('fail', `${lines.length} place(s) set a game option mid-session (${read})`, lines);
}

module.exports = { cvarGate, cvarSettings, cvarFiles, cvarSets };
