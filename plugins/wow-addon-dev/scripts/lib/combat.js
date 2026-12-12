'use strict';
// The combat check, opt-in: an addon that waits for the end of a fight on its own. A workspace that
// keeps one helper for that (a queue that runs, once the fight is over, what a fight forbids) names
// it in addons.json, "combat": { "helper": "...", "allow": [...], "registers": [...] }. In an addon
// that opted in, any other registration of PLAYER_REGEN_ENABLED is listed, outside the allowed
// files (the helper's own): every extra handler of that event is one more place to keep right, and
// when several fire at once nothing decides which goes first. So is a registration of
// ADDON_RESTRICTION_STATE_CHANGED, whose state 0 comes just before the end of a fight: a probe that
// only records it goes in "allow".
// A registration is a call whose name says "register" (RegisterEvent, RegisterUnitEvent, a wrapper
// such as RegisterEventSafe; not UnregisterEvent, DeregisterEvent, IsEventRegistered or an addon
// message's RegisterMessage), one named in "registers" (a wrapper called something else), or
// Blizzard's EventUtil.ContinueAfterAllEvents. The event name is followed as a literal argument,
// in a table handed to the call, and in a list looped into the call (written in the loop or kept
// in a name the loop walks: ipairs, pairs, or for i = 1, #LIST).
// Text heuristics again, leaning towards silence. Not followed: an event name kept in a variable,
// a list built elsewhere than a table constructor, a HookScript of OnEvent, and an OnUpdate that
// polls InCombatLockdown() to see the fight end.

const fs = require('fs');
const path = require('path');
const { lex, is, blockEnd } = require('./luascan');
const { luaFiles, gateSettings } = require('./workspace');

const EVENT = 'PLAYER_REGEN_ENABLED';
// The restriction state's announcement: state 0 fires just before PLAYER_REGEN_ENABLED.
const STATE_EVENT = 'ADDON_RESTRICTION_STATE_CHANGED';
const EVENTS = new Set([EVENT, STATE_EVENT]);
// Blizzard's waiters that take event names and don't say "register" (Blizzard_SharedXML/EventUtil.lua).
const WAITERS = new Set(['ContinueAfterAllEvents']);
// RegisterEvent, RegisterUnitEvent, a wrapper such as RegisterEventSafe, a name from "registers";
// not UnregisterEvent, DeregisterEvent, IsEventRegistered or RegisterMessage.
const registers = (name, extra) => (extra && extra.has(name)) || WAITERS.has(name)
  || (/register/i.test(name) && !/unregister|deregister|registered|message/i.test(name));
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
// guard (pcall(f.RegisterEvent, f, ...)). null when the call doesn't register anything. `extra`:
// the last names "registers" adds.
function registrar(toks, open, extra) {
  const callee = chainBefore(toks, open - 1);
  if (callee && registers(toks[open - 1].v, extra)) return callee;
  let k = open + 1;
  while (toks[k] && (toks[k].t === 'name' || is(toks[k], '.') || is(toks[k], ':'))) k++;
  if (k === open + 1 || !is(toks[k], ',') || toks[k - 1].t !== 'name' || !registers(toks[k - 1].v, extra)) return null;
  return `${callee || '(...)'}(${toks.slice(open + 1, k).map((t) => t.v).join('')}, ...)`;
}

// The registering call in a loop body [from, end) that is handed `arg` (a name, or the tokens of
// LIST[i]) as an argument of its own, or null.
function bodyRegistrar(toks, from, end, arg, extra) {
  for (let k = from; k < end; k++) {
    if (!arg.every((v, i) => toks[k + i] && toks[k + i].t !== 'str' && toks[k + i].v === v)) continue;
    const after = toks[k + arg.length];
    if (!(is(toks[k - 1], '(') || is(toks[k - 1], ',')) || !(is(after, ')') || is(after, ','))) continue;
    const open = enclosing(toks, k);
    if (open !== -1 && is(toks[open], '(')) {
      const how = registrar(toks, open, extra);
      if (how) return how;
    }
  }
  return null;
}

// The tokens of a dotted name starting at index k (a.b.c), or null.
function chainAt(toks, k) {
  if (!toks[k] || toks[k].t !== 'name') return null;
  const out = [toks[k].v];
  while (is(toks[k + 1], '.') && toks[k + 2] && toks[k + 2].t === 'name') { out.push('.', toks[k + 2].v); k += 2; }
  return out;
}

// for _, e in ipairs(<list>) do <register>(..., e) end, where <list> starts at index `at` (a table
// constructor or a name): the registering call in the loop's body handed the loop's value, or null.
function loopRegistrar(toks, at, extra) {
  if (!is(toks[at - 1], '(') || !toks[at - 2] || !['ipairs', 'pairs'].includes(toks[at - 2].v) || !is(toks[at - 3], 'in')) return null;
  const names = [];
  let j = at - 4;
  while (toks[j] && toks[j].t === 'name') {
    names.unshift(toks[j].v);
    if (!is(toks[j - 1], ',')) break;
    j -= 2;
  }
  if (!is(toks[j - 1], 'for') || names.length < 2) return null;
  const close = is(toks[at], '{') ? closing(toks, at) : at + chainAt(toks, at).length - 1;
  if (close === -1 || !is(toks[close + 1], ')') || !is(toks[close + 2], 'do')) return null;
  return bodyRegistrar(toks, close + 3, blockEnd(toks, close + 3), [names[1]], extra);
}

// for i = 1, #<list> do <register>(..., <list>[i]) end, where the "#" is at index hash.
function countRegistrar(toks, hash, list, extra) {
  const close = hash + list.length;
  if (!is(toks[close + 1], 'do') || !is(toks[hash - 1], ',')) return null;
  let j = hash - 2;
  while (toks[j] && !is(toks[j], '=') && !is(toks[j], 'for') && !is(toks[j], 'do')) j--;
  if (!is(toks[j], '=') || !toks[j - 1] || toks[j - 1].t !== 'name' || !is(toks[j - 2], 'for')) return null;
  return bodyRegistrar(toks, close + 2, blockEnd(toks, close + 2), list.concat(['[', toks[j - 1].v, ']']), extra);
}

// A list kept in a name, `NAME = { ... }` (local or not, a field too) with the "{" at index brace:
// the registering call of a loop over that name later in the file, or null.
function namedListRegistrar(toks, brace, extra) {
  if (!is(toks[brace - 1], '=')) return null;
  let first = brace - 2;
  while (is(toks[first - 1], '.') && toks[first - 2] && toks[first - 2].t === 'name') first -= 2;
  const list = chainAt(toks, first);
  if (!list || first + list.length !== brace - 1) return null;
  for (let k = closing(toks, brace) + 1; k > 0 && k < toks.length; k++) {
    if (!list.every((v, i) => toks[k + i] && toks[k + i].t !== 'str' && toks[k + i].v === v)) continue;
    if (is(toks[k - 1], '.') || is(toks[k - 1], ':')) continue;
    const how = is(toks[k - 1], '#') ? countRegistrar(toks, k - 1, list, extra) : loopRegistrar(toks, k, extra);
    if (how) return how;
  }
  return null;
}

// Where a file registers PLAYER_REGEN_ENABLED or ADDON_RESTRICTION_STATE_CHANGED itself.
// `extra`: the last names "registers" adds (a Set, optional). Returns [{ line, how, loop, event }].
function fightEndWaits(src, extra) {
  const toks = lex(src);
  const out = [];
  for (let k = 0; k < toks.length; k++) {
    if (toks[k].t !== 'str' || !EVENTS.has(toks[k].v)) continue;
    if (!(is(toks[k - 1], '(') || is(toks[k - 1], ',') || is(toks[k - 1], '{'))) continue;
    const open = enclosing(toks, k);
    if (open === -1) continue;
    const hit = (how, loop) => out.push({ line: toks[k].line, how, loop, event: toks[k].v });
    if (is(toks[open], '(')) {
      const how = registrar(toks, open, extra);
      if (how) hit(how, false);
    } else if (is(toks[open], '{')) {
      // a table handed to the call itself (FrameUtil.RegisterFrameForEvents(f, { ... }))
      const call = (is(toks[open - 1], '(') || is(toks[open - 1], ',')) ? enclosing(toks, open) : -1;
      const direct = call !== -1 && is(toks[call], '(') ? registrar(toks, call, extra) : null;
      if (direct) { hit(direct, false); continue; }
      const how = loopRegistrar(toks, open, extra) || namedListRegistrar(toks, open, extra);
      if (how) hit(how, true);
    }
  }
  return out;
}

// Is the workspace-relative path rel one of the allowed paths (compared without case)? An entry is
// a path inside the addon's folder ("Queue.lua" is <Addon>/Queue.lua, "Lib/Queue.lua" is
// <Addon>/Lib/Queue.lua) or from the workspace's root ("MyAddon/Lib/Queue.lua"); never a file of
// that name elsewhere.
function allowed(rel, allow, addon) {
  const file = rel.toLowerCase();
  const inAddon = addon ? `${String(addon).toLowerCase()}/` : null;
  return allow.some((a) => {
    const entry = String(a).replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase();
    return file === entry || (inAddon !== null && file === inAddon + entry);
  });
}

const NAME = /^[A-Za-z_][A-Za-z0-9_]*([.:][A-Za-z_][A-Za-z0-9_]*)*$/;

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
  if (cfg.registers !== undefined && !(Array.isArray(cfg.registers) && cfg.registers.every((s) => typeof s === 'string' && NAME.test(s.trim())))) {
    return { error: '"combat.registers" must be a list of function names, like "MyLib.Listen"' };
  }
  const registersList = (cfg.registers || []).map((s) => s.trim());
  return {
    helper: cfg.helper.trim(),
    allow: cfg.allow || [],
    registers: new Set(registersList.map((s) => s.slice(Math.max(s.lastIndexOf('.'), s.lastIndexOf(':')) + 1))),
    registersList,
    exclude: ['libs'].concat((cfg.exclude || []).map((s) => s.toLowerCase())),
  };
}

// The Lua files of the addon the check reads: Libs and "exclude" folders left out, "allow" files too.
function combatFiles(ctx, name, plan) {
  return luaFiles(ctx.root, path.join(ctx.root, name))
    .filter((rel) => !rel.toLowerCase().split('/').slice(1, -1).some((p) => plan.exclude.includes(p)))
    .filter((rel) => !allowed(rel, plan.allow, name));
}

function combatGate(ctx, name) {
  const done = (status, summary, lines = []) => ({ gate: 'combat', status, summary, lines });
  const plan = combatSettings(gateSettings(ctx.ws, name, 'combat'));
  if (plan.skip) return done('skip', plan.skip);
  if (plan.error) return done('fail', plan.error);
  const files = combatFiles(ctx, name, plan);
  const lines = [];
  for (const rel of files) {
    for (const hit of fightEndWaits(fs.readFileSync(path.join(ctx.root, rel), 'utf8'), plan.registers)) {
      const how = `${hit.how}${hit.loop ? ', in a loop over a list' : ''}`;
      lines.push(hit.event === EVENT
        ? `[COMBAT] ${rel}:${hit.line} registers ${EVENT} itself (${how}): wait for the end of the fight through ${plan.helper}`
        : `[COMBAT] ${rel}:${hit.line} registers ${STATE_EVENT} (${how}), whose state 0 can wait for the end of a fight: go through ${plan.helper}, or allow the file if it only records the state`);
    }
  }
  const extra = plan.registersList.length ? `, ${plan.registersList.join(', ')} counted as registering` : '';
  const read = `${files.length} file(s) read${plan.allow.length ? `, ${plan.allow.join(', ')} allowed` : ''}${extra}`;
  if (lines.length === 0) return done('ok', `no ${EVENT} outside ${plan.helper} (${read})`);
  return done('fail', `${lines.length} place(s) wait for the end of a fight without ${plan.helper} (${read})`, lines);
}

module.exports = { combatGate, combatSettings, combatFiles, fightEndWaits, allowed, EVENT, STATE_EVENT };
