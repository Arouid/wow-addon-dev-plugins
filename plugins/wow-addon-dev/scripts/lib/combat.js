'use strict';
// The combat check, opt-in: an addon that waits for the end of a fight on its own. A workspace that
// keeps one helper for that (a queue that runs, once the fight is over, what a fight forbids) names
// it in addons.json, "combat": { "helper": "...", "allow": [...] }. In an addon that opted in, any
// other registration of PLAYER_REGEN_ENABLED is listed, outside the allowed files (the helper's
// own): every extra handler of that event is one more place to keep right, and when several fire
// at once nothing decides which goes first. Text heuristics again, leaning towards silence: an
// event name kept in a variable or in a table defined elsewhere, and a HookScript of OnEvent, are
// not followed.

const fs = require('fs');
const path = require('path');
const { lex, is, blockEnd } = require('./luascan');
const { luaFiles, gateSettings } = require('./workspace');

const EVENT = 'PLAYER_REGEN_ENABLED';
// RegisterEvent, RegisterUnitEvent, a wrapper such as RegisterEventSafe; not UnregisterEvent or
// IsEventRegistered.
const registers = (name) => /register/i.test(name) && !/unregister|registered/i.test(name);
const OPEN = { '(': ')', '{': '}', '[': ']' };
const CLOSE = { ')': '(', '}': '{', ']': '[' };

// Index of the bracket that encloses token k, or -1.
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

// Index of the bracket closing the one at index open, or -1.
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

// The dotted name ending at index k (a.b:c), as written, or null.
function chainBefore(toks, k) {
  if (!toks[k] || toks[k].t !== 'name') return null;
  let first = k;
  while ((is(toks[first - 1], '.') || is(toks[first - 1], ':')) && toks[first - 2] && toks[first - 2].t === 'name') first -= 2;
  return toks.slice(first, k + 1).map((t) => t.v).join('');
}

// The function a call whose "(" is at index open registers through: its own name
// (f:RegisterEvent(...)), or its first argument when that is a registering method handed to a
// guard (pcall(f.RegisterEvent, f, ...)). null when the call doesn't register anything.
function registrar(toks, open) {
  const callee = chainBefore(toks, open - 1);
  if (callee && registers(toks[open - 1].v)) return callee;
  let k = open + 1;
  while (toks[k] && (toks[k].t === 'name' || is(toks[k], '.') || is(toks[k], ':'))) k++;
  if (k === open + 1 || !is(toks[k], ',') || toks[k - 1].t !== 'name' || !registers(toks[k - 1].v)) return null;
  return `${callee || '(...)'}(${toks.slice(open + 1, k).map((t) => t.v).join('')}, ...)`;
}

// for _, e in ipairs({ ..., "EVENT", ... }) do <register>(..., e) end: the registering call in the
// loop's body that is handed the loop's value, or null. `brace` is the index of the "{".
function loopRegistrar(toks, brace) {
  if (!is(toks[brace - 1], '(') || !toks[brace - 2] || !['ipairs', 'pairs'].includes(toks[brace - 2].v) || !is(toks[brace - 3], 'in')) return null;
  const names = [];
  let j = brace - 4;
  while (toks[j] && toks[j].t === 'name') {
    names.unshift(toks[j].v);
    if (!is(toks[j - 1], ',')) break;
    j -= 2;
  }
  if (!is(toks[j - 1], 'for') || names.length < 2) return null;
  const value = names[1];
  const close = closing(toks, brace);
  if (close === -1 || !is(toks[close + 1], ')') || !is(toks[close + 2], 'do')) return null;
  const end = blockEnd(toks, close + 3);
  for (let k = close + 3; k < end; k++) {
    if (toks[k].t !== 'name' || toks[k].v !== value || !(is(toks[k - 1], '(') || is(toks[k - 1], ',')) || !(is(toks[k + 1], ')') || is(toks[k + 1], ','))) continue;
    const open = enclosing(toks, k);
    if (open !== -1 && is(toks[open], '(')) {
      const how = registrar(toks, open);
      if (how) return how;
    }
  }
  return null;
}

// Where a file registers PLAYER_REGEN_ENABLED itself. Returns [{ line, how, loop }].
function fightEndWaits(src) {
  const toks = lex(src);
  const out = [];
  for (let k = 0; k < toks.length; k++) {
    if (toks[k].t !== 'str' || toks[k].v !== EVENT) continue;
    if (!(is(toks[k - 1], '(') || is(toks[k - 1], ',') || is(toks[k - 1], '{'))) continue;
    const open = enclosing(toks, k);
    if (open === -1) continue;
    if (is(toks[open], '(')) {
      const how = registrar(toks, open);
      if (how) out.push({ line: toks[k].line, how, loop: false });
    } else if (is(toks[open], '{')) {
      const how = loopRegistrar(toks, open);
      if (how) out.push({ line: toks[k].line, how, loop: true });
    }
  }
  return out;
}

// Does the workspace-relative path rel end with one of the allowed paths (compared without case,
// at a folder boundary)? "Queue.lua" allows every file of that name, "MyLib/Queue.lua" one.
function allowed(rel, allow) {
  const file = `/${rel.toLowerCase()}`;
  return allow.some((a) => file.endsWith(`/${String(a).replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase()}`));
}

function combatSettings(cfg) {
  if (cfg === 'skip') return { skip: '"combat": "skip" in addons.json' };
  const keys = Object.keys(cfg).filter((key) => !key.startsWith('_'));
  if (keys.length === 0) {
    return { skip: 'not configured (optional): "combat": { "helper": "..." } in addons.json turns it on' };
  }
  if (typeof cfg.helper !== 'string' || !cfg.helper.trim()) {
    return { error: '"combat" needs a "helper": the function this addon waits for the end of a fight through, like "MyLib.AfterCombat"' };
  }
  for (const key of ['allow', 'exclude']) {
    if (cfg[key] !== undefined && !(Array.isArray(cfg[key]) && cfg[key].every((s) => typeof s === 'string'))) {
      return { error: `"combat.${key}" must be a list of paths` };
    }
  }
  return { helper: cfg.helper.trim(), allow: cfg.allow || [], exclude: ['libs'].concat((cfg.exclude || []).map((s) => s.toLowerCase())) };
}

// The Lua files of the addon the check reads: Libs and "exclude" folders left out, "allow" files too.
function combatFiles(ctx, name, plan) {
  return luaFiles(ctx.root, path.join(ctx.root, name))
    .filter((rel) => !rel.toLowerCase().split('/').slice(1, -1).some((p) => plan.exclude.includes(p)))
    .filter((rel) => !allowed(rel, plan.allow));
}

function combatGate(ctx, name) {
  const done = (status, summary, lines = []) => ({ gate: 'combat', status, summary, lines });
  const plan = combatSettings(gateSettings(ctx.ws, name, 'combat'));
  if (plan.skip) return done('skip', plan.skip);
  if (plan.error) return done('fail', plan.error);
  const files = combatFiles(ctx, name, plan);
  const lines = [];
  for (const rel of files) {
    for (const hit of fightEndWaits(fs.readFileSync(path.join(ctx.root, rel), 'utf8'))) {
      lines.push(`[COMBAT] ${rel}:${hit.line} registers ${EVENT} itself (${hit.how}${hit.loop ? ', in a loop over a list' : ''}): wait for the end of the fight through ${plan.helper}`);
    }
  }
  const read = `${files.length} file(s) read${plan.allow.length ? `, ${plan.allow.join(', ')} allowed` : ''}`;
  if (lines.length === 0) return done('ok', `no ${EVENT} outside ${plan.helper} (${read})`);
  return done('fail', `${lines.length} place(s) wait for the end of a fight without ${plan.helper} (${read})`, lines);
}

module.exports = { combatGate, combatSettings, combatFiles, fightEndWaits, allowed, EVENT };
