'use strict';
// The api check: every Blizzard name an addon calls (global functions, methods, C_ functions,
// Enum tables, events, frame templates) is looked up in the UI source of the client it targets,
// the Gethe/wow-ui-source clone in Documentation/. A name that isn't there is a typo, an API of
// another client, or one this build dropped. The generated docs are incomplete and the engine
// defines names no Lua file mentions, so "not found" is a question to settle in game, not a proof.

const fs = require('fs');
const path = require('path');
const { lex, usesOf } = require('./luascan');
const { luaFiles } = require('./workspace');
const { flavorEntries, provenance } = require('./data');

const FLAVOR_BRANCH = { retail: 'live', forever: 'forever', classic_era: 'classic_era' };
const INDEX_FORMAT = 6;
const LIVE = 1; // seen in code the client loads
const SHIM = 2; // seen in a Blizzard_Deprecated* addon
const OTHER = 4; // seen in a folder kept for another client

// Sub-folders of a Blizzard addon that a client doesn't load. Unknown flavor: everything counts.
const CLASSIC_FOLDERS = ['classic', 'vanilla', 'tbc', 'wrath', 'cata', 'mists'];
const NOT_LOADED = {
  forever: [...CLASSIC_FOLDERS, 'wowlabs', 'wowhack', 'standard'],
  retail: [...CLASSIC_FOLDERS, 'camelot'],
  classic_era: ['mainline', 'camelot', 'standard', 'wowlabs', 'wowhack', 'tbc', 'wrath', 'cata', 'mists'],
};

// Lua 5.1 base functions Blizzard's own code may never call.
const LUA_BASE = new Set(['assert', 'collectgarbage', 'dofile', 'error', 'gcinfo', 'getfenv', 'getmetatable', 'ipairs',
  'load', 'loadfile', 'loadstring', 'module', 'newproxy', 'next', 'pairs', 'pcall', 'print', 'rawequal', 'rawget', 'rawset',
  'require', 'select', 'setfenv', 'setmetatable', 'tonumber', 'tostring', 'type', 'unpack', 'xpcall']);

// Engine names seen in game that the UI source never mentions: data/measured-globals.json.
function measuredNames(flavor) {
  return new Set(flavorEntries('measured-globals.json', flavor).map(([name]) => name));
}

// What an addon of that client must never register or call: data/banned-apis.json, as a Map
// name -> { kind: 'event' | 'api', build, date, evidence, reason }.
function bannedApis(flavor) {
  return new Map(flavorEntries('banned-apis.json', flavor).filter(([, e]) => e.kind === 'event' || e.kind === 'api'));
}

function sourceDir(root, flavor) {
  const branch = FLAVOR_BRANCH[flavor];
  return branch ? path.join(root, 'Documentation', `wow-ui-source-${branch}`) : null;
}

// A second clone, optional: Ketho/BlizzardInterfaceResources, lists dumped from the running client
// (global functions, frames, events, templates, widget methods). It knows the names the engine
// defines itself, which the UI source can't show.
function resourcesDir(root, flavor) {
  const branch = FLAVOR_BRANCH[flavor];
  return branch ? path.join(root, 'Documentation', `BlizzardInterfaceResources-${branch}`) : null;
}

function gitHead(dir) {
  try {
    const head = fs.readFileSync(path.join(dir, '.git', 'HEAD'), 'utf8').trim();
    const ref = /^ref: (.+)$/.exec(head);
    return ref ? fs.readFileSync(path.join(dir, '.git', ref[1]), 'utf8').trim() : head;
  } catch {
    return '';
  }
}

// The build the lists were dumped on, as their README states it ('GetBuildInfo() => "1.60.1", "71139", ...').
function listsBuild(dir) {
  try {
    const m = /GetBuildInfo\(\)\s*=>\s*"([\d.]+)",\s*"(\d+)"/.exec(fs.readFileSync(path.join(dir, 'README.md'), 'utf8'));
    return m ? `${m[1]}.${m[2]}` : '';
  } catch {
    return '';
  }
}

// Adds the client's own lists to the index. Returns true when the main one, GlobalAPI.lua, was read.
function indexResources(index, dir) {
  const strings = (file) => {
    try {
      return lex(fs.readFileSync(path.join(dir, 'Resources', file), 'utf8')).filter((t) => t.t === 'str').map((t) => t.v);
    } catch {
      return null;
    }
  };
  const api = strings('GlobalAPI.lua');
  if (!api) return false;
  for (const name of api) {
    const dot = name.indexOf('.');
    if (dot === -1) { mark(index.globals, name, LIVE); mark(index.defs, name, LIVE); continue; }
    mark(index.pairs, name, LIVE);
    mark(index.globals, name.slice(0, dot), LIVE);
    mark(index.members, name.slice(dot + 1), LIVE);
  }
  for (const name of strings('Frames.lua') || []) { mark(index.globals, name, LIVE); mark(index.defs, name, LIVE); }
  for (const name of strings('Events.lua') || []) mark(index.events, name, LIVE);
  for (const name of strings('Templates.lua') || []) mark(index.templates, name, LIVE);
  for (const file of ['WidgetAPI.lua', 'ScriptObjectAPI.lua']) for (const name of strings(file) || []) mark(index.members, name, LIVE);
  return true;
}

// What identifies the clone's state: its build line and, when readable, its commit.
function sourceKey(dir) {
  const build = fs.readFileSync(path.join(dir, 'version.txt'), 'utf8').trim();
  let head = '';
  try {
    head = fs.readFileSync(path.join(dir, '.git', 'HEAD'), 'utf8').trim();
    const ref = /^ref: (.+)$/.exec(head);
    if (ref) head = fs.readFileSync(path.join(dir, '.git', ref[1]), 'utf8').trim();
  } catch {
    // a packed ref or no .git: the build line alone is the key
  }
  return { build, key: `${INDEX_FORMAT}|${build}|${head}` };
}

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, e.name);
    if (e.isDirectory()) walk(abs, out);
    else if (/\.(lua|xml)$/i.test(e.name)) out.push(abs);
  }
  return out;
}

function bitOf(rel, flavor) {
  const parts = rel.toLowerCase().split('/');
  if (/^blizzard_deprecated|^deprecated_/.test(parts[0]) || /deprecated/.test(parts[parts.length - 1])) return SHIM;
  const off = NOT_LOADED[flavor] || [];
  return parts.slice(1, -1).some((p) => off.includes(p)) ? OTHER : LIVE;
}

const mark = (map, name, bit) => { map[name] = (map[name] || 0) | bit; };
const PAIR_BASE = /^(C_|[A-Z])/;

// Bare identifiers go to `globals`, names after a "." or ":" (and table keys) to `members`: a
// function that moved into a C_ table must not vouch for its old global name.
function indexLua(index, src, bit, isDocs) {
  const toks = lex(src);
  const op = (tok, v) => !!tok && tok.t === 'op' && tok.v === v;
  let namespace = null;
  const docFunctions = [];
  for (let k = 0; k < toks.length; k++) {
    const tok = toks[k];
    const prev = toks[k - 1];
    if (tok.t === 'name') {
      const a = toks[k + 1];
      const b = toks[k + 2];
      // Top-level definitions: `Name = ...` and `function Name...` opening a line at column 0.
      if (tok.bol && op(a, '=')) mark(index.defs, tok.v, bit);
      if (op(prev, '.') || op(prev, ':')) mark(index.members, tok.v, bit);
      else {
        mark(index.globals, tok.v, bit);
        if (op(a, '=')) mark(index.members, tok.v, bit);
      }
      if (op(a, '.') && b && b.t === 'name' && PAIR_BASE.test(tok.v)) mark(index.pairs, `${tok.v}.${b.v}`, bit);
    } else if (tok.t === 'kw' && tok.v === 'function' && tok.bol && toks[k + 1] && toks[k + 1].t === 'name') {
      mark(index.defs, toks[k + 1].v, bit);
    } else if (tok.t === 'str') {
      if (/^[A-Z][A-Z0-9_]+$/.test(tok.v)) mark(index.events, tok.v, bit);
      if (!isDocs || !op(prev, '=') || !toks[k - 2]) continue;
      const key = toks[k - 2].v;
      // { Name = "X", Type = "Function" | "Enumeration" | "Constants" ... }
      const type = toks[k + 2] && toks[k + 2].v === 'Type' && toks[k + 4] && toks[k + 4].t === 'str' ? toks[k + 4].v : null;
      if (key === 'Namespace') namespace = tok.v;
      else if (key === 'LiteralName') {
        mark(index.events, tok.v, bit);
        if (bit & LIVE && entryFlags(toks, k + 1).includes('HasRestrictions')) index.restricted[tok.v] = 'HasRestrictions';
      } else if (key === 'Name' && type === 'Function') {
        const secret = secretTag(toks, k + 5);
        docFunctions.push({ name: tok.v, secret, returns: secret ? returnTypes(toks, k + 5) : null, anyTag: secretTag(toks, k + 5, ANY_SECRET_TAG) });
      }
      else if (key === 'Name' && type === 'Enumeration') mark(index.pairs, `Enum.${tok.v}`, bit);
      else if (key === 'Name' && type === 'Constants') mark(index.pairs, `Constants.${tok.v}`, bit);
    }
  }
  for (const { name, secret, returns, anyTag } of docFunctions) {
    mark(index.members, name, bit);
    if (anyTag) index.secretTags[namespace ? `${namespace}.${name}` : name] = anyTag;
    if (namespace) mark(index.pairs, `${namespace}.${name}`, bit);
    else mark(index.globals, name, bit);
    if (!namespace) mark(index.defs, name, bit);
    if (secret) index.secret[namespace ? `${namespace}.${name}` : name] = secret;
    if (secret && returns) index.secretTypes[namespace ? `${namespace}.${name}` : name] = returns;
  }
  if (namespace) mark(index.defs, namespace, bit);
  if (namespace) mark(index.globals, namespace, bit);
}

// The tag of a documented function saying its returns can be secret values: SecretReturns (always
// possible) or a SecretWhen... condition. Read from the entry's own lines, before its arguments.
// ANY_SECRET_TAG adds the SecretIn... conditions: only data/measured-secrets.json's prune note
// reads those, so the secret check itself doesn't change with them.
const SECRET_TAG = /^Secret(Returns|When\w+)$/;
const ANY_SECRET_TAG = /^Secret(Returns|When\w+|In\w+)$/;
function secretTag(toks, k, re = SECRET_TAG) {
  for (; toks[k] && !['Arguments', 'Returns', 'Name'].includes(toks[k].v); k++) {
    if (toks[k].t === 'name' && re.test(toks[k].v) && toks[k + 2] && toks[k + 2].v === 'true') return toks[k].v;
  }
  return null;
}

// The `Flag = true` lines of a doc entry from token k to the end of its own lines (the next "{"
// or "}"): an event's HasRestrictions comes after its LiteralName.
function entryFlags(toks, k) {
  const out = [];
  for (; toks[k] && !(toks[k].t === 'op' && (toks[k].v === '{' || toks[k].v === '}')); k++) {
    if (toks[k].t === 'name' && toks[k + 1] && toks[k + 1].v === '=' && toks[k + 2] && toks[k + 2].t === 'kw' && toks[k + 2].v === 'true') out.push(toks[k].v);
  }
  return out;
}

// The declared type of each return of the function entry that token k is inside ("number",
// "bool", "SpellCooldownInfo"...), in order; [] when the entry has no Returns block.
function returnTypes(toks, k) {
  let depth = 0;
  for (; toks[k]; k++) {
    const tok = toks[k];
    if (tok.t === 'str') continue;
    if (tok.v === '{') depth++;
    else if (tok.v === '}' && --depth < 0) return [];
    else if (depth === 0 && tok.v === 'Returns' && toks[k + 1] && toks[k + 1].v === '=' && toks[k + 2] && toks[k + 2].v === '{') break;
  }
  const types = [];
  depth = 0;
  for (k += 2; toks[k]; k++) {
    const tok = toks[k];
    if (tok.t !== 'str' && tok.v === '{') depth++;
    else if (tok.t !== 'str' && tok.v === '}' && --depth === 0) break;
    else if (depth === 2 && tok.v === 'Type' && toks[k + 1] && toks[k + 1].v === '=' && toks[k + 2] && toks[k + 2].t === 'str') types.push(toks[k + 2].v);
  }
  return types;
}

function indexXml(index, src, bit) {
  for (const m of src.matchAll(/[A-Za-z_][A-Za-z0-9_]*/g)) {
    mark(index.globals, m[0], bit);
    mark(index.members, m[0], bit);
  }
  for (const m of src.matchAll(/\bname\s*=\s*"([^"$]+)"/g)) mark(index.templates, m[1], bit);
}

function buildIndex(dir, flavor, resources) {
  const { build, key } = sourceKey(dir);
  const index = { key: `${key}|${resources ? gitHead(resources) : ''}`, build, flavor, engineLists: false, globals: {}, members: {}, pairs: {}, events: {}, templates: {}, defs: {}, secret: {}, secretTypes: {}, secretTags: {}, restricted: {} };
  const addons = path.join(dir, 'Interface', 'AddOns');
  for (const file of walk(fs.existsSync(addons) ? addons : dir)) {
    const rel = path.relative(addons, file).split(path.sep).join('/');
    const src = fs.readFileSync(file, 'utf8');
    const bit = bitOf(rel, flavor);
    if (/\.xml$/i.test(file)) indexXml(index, src, bit);
    else indexLua(index, src, bit, /^Blizzard_APIDocumentationGenerated\//i.test(rel));
  }
  if (resources) {
    index.engineLists = indexResources(index, resources);
    if (index.engineLists) index.listsBuild = listsBuild(resources);
  }
  return index;
}

// The index is rebuilt only when the clone moves: it is cached next to the clone.
function loadIndex(root, flavor) {
  const dir = sourceDir(root, flavor);
  if (!dir || !fs.existsSync(path.join(dir, 'version.txt'))) return null;
  const cache = `${dir}.api-index.json`;
  const res = resourcesDir(root, flavor);
  const resources = res && fs.existsSync(path.join(res, 'Resources', 'GlobalAPI.lua')) ? res : null;
  const key = `${sourceKey(dir).key}|${resources ? gitHead(resources) : ''}`;
  try {
    const cached = JSON.parse(fs.readFileSync(cache, 'utf8'));
    if (cached.key === key && cached.flavor === flavor) return cached;
  } catch {
    // no cache yet, or an unreadable one: build it
  }
  const index = buildIndex(dir, flavor, resources);
  try {
    fs.writeFileSync(cache, JSON.stringify(index));
  } catch {
    // a read-only Documentation folder only costs the rebuild next time
  }
  return index;
}

// Everything the addon declares itself, across all its files (embedded libraries included).
function addonDeclares(root, dir) {
  const defined = new Set();
  const templates = new Set();
  const read = (abs) => {
    for (const e of fs.readdirSync(abs, { withFileTypes: true })) {
      const file = path.join(abs, e.name);
      if (e.isDirectory()) { if (!e.name.startsWith('.')) read(file); continue; }
      if (/\.xml$/i.test(e.name)) {
        const src = fs.readFileSync(file, 'utf8');
        for (const m of src.matchAll(/[A-Za-z_][A-Za-z0-9_]*/g)) defined.add(m[0]);
        for (const m of src.matchAll(/\bname\s*=\s*"([^"$]+)"/g)) templates.add(m[1]);
      } else if (/\.toc$/i.test(e.name)) {
        for (const m of fs.readFileSync(file, 'utf8').matchAll(/^##\s*SavedVariables\w*\s*:\s*(.*)$/gim)) {
          m[1].split(',').forEach((s) => s.trim() && defined.add(s.trim()));
        }
      }
    }
  };
  read(dir);
  const sources = {};
  for (const rel of luaFiles(root, dir)) {
    sources[rel] = usesOf(fs.readFileSync(path.join(root, rel), 'utf8'));
    sources[rel].defined.forEach((n) => defined.add(n));
  }
  return { defined, templates, sources };
}

const WHY = {
  [SHIM]: "only in a Blizzard_Deprecated shim: it goes away when the shims are off, call what the shim calls",
  [OTHER]: "only in folders this client doesn't load (another client's API)",
  0: 'not found',
};

function verdict(map, name) {
  const bits = map[name] || 0;
  if (bits & LIVE) return null;
  return WHY[bits & SHIM ? SHIM : bits & OTHER ? OTHER : 0];
}

const SHOWN = { global: (n) => `${n}()`, method: (n) => `:${n}()`, pair: (n) => n, event: (n) => `event ${n}`, template: (n) => `template ${n}` };

// One problem per name: { name, kind, why, where: 'file:line', count, soft }. `soft` marks a
// global function the source doesn't mention at all: the engine defines some in C with no doc, so
// that alone is a question for the game, not a failure, unless the addon asks for "strict" or
// the client's own list of globals (indexResources) is there to settle it.
function findProblems(index, declares, cfg) {
  const known = new Set(Array.isArray(cfg.known) ? cfg.known : []);
  for (const name of measuredNames(index.flavor)) known.add(name);
  // a banned name gets its own line from findForbidden, not a second one here
  for (const name of bannedApis(index.flavor).keys()) known.add(name);
  const exclude = ['libs'].concat(Array.isArray(cfg.exclude) ? cfg.exclude.map((s) => String(s).toLowerCase()) : []);
  const found = new Map();
  for (const [rel, file] of Object.entries(declares.sources)) {
    if (rel.toLowerCase().split('/').slice(1, -1).some((p) => exclude.includes(p))) continue;
    for (const use of file.uses) {
      if (known.has(use.name) || file.guarded.has(use.name)) continue;
      let why = null;
      if (use.kind === 'global') {
        if (declares.defined.has(use.name) || LUA_BASE.has(use.name)) continue;
        why = verdict(index.globals, use.name);
      } else if (use.kind === 'method') {
        if (declares.defined.has(use.name)) continue;
        why = verdict(index.members, use.name);
      } else if (use.kind === 'pair') {
        if (declares.defined.has(use.base) || file.guarded.has(use.base) || known.has(use.base)) continue;
        if (!(index.globals[use.base] & LIVE)) continue; // an unknown table: its own call or test reports it
        why = verdict(index.pairs, use.name);
      } else if (use.kind === 'event') {
        why = verdict(index.events, use.name);
      } else if (use.kind === 'template') {
        if (declares.templates.has(use.name)) continue;
        why = verdict(index.templates, use.name);
      }
      if (!why) continue;
      const id = `${use.kind}|${use.name}`;
      const seen = found.get(id);
      if (seen) seen.count++;
      else found.set(id, { name: use.name, kind: use.kind, why, where: `${rel}:${use.line}`, count: 1, soft: use.kind === 'global' && why === WHY[0] && cfg.strict !== true && !(index.engineLists && index.listsBuild === index.build) });
    }
  }
  return [...found.values()];
}

// Uses an addon of that client must never make, in every file the check reads: an event that
// data/banned-apis.json bans or the docs tag HasRestrictions (registered by any Register...Event
// call), a function banned-apis.json bans (called or referenced). A name the addon lists under
// "api": { "known": [...] } is its own choice and passes. `index` may be null (no UI source):
// banned-apis.json is still read. Returns [{ name, kind, why, where, count }].
function findForbidden(declares, flavor, index, cfg, banned = bannedApis(flavor)) {
  const known = new Set(Array.isArray(cfg.known) ? cfg.known : []);
  const exclude = ['libs'].concat(Array.isArray(cfg.exclude) ? cfg.exclude.map((s) => String(s).toLowerCase()) : []);
  const restricted = (index && index.restricted) || {};
  const found = new Map();
  const add = (name, kind, why, rel, line) => {
    const id = `${kind}|${name}`;
    const seen = found.get(id);
    if (seen) seen.count++;
    else found.set(id, { name, kind, why, where: `${rel}:${line}`, count: 1 });
  };
  const bannedWhy = (e) => `banned by banned-apis.json (${provenance(e)}): ${e.reason || 'no reason given'}`;
  for (const [rel, file] of Object.entries(declares.sources)) {
    if (rel.toLowerCase().split('/').slice(1, -1).some((p) => exclude.includes(p))) continue;
    for (const reg of file.registers || []) {
      if (known.has(reg.name)) continue;
      const e = banned.get(reg.name);
      if (e && e.kind === 'event') add(reg.name, 'event', bannedWhy(e), rel, reg.line);
      else if (restricted[reg.name]) add(reg.name, 'event', `registered, but the generated docs tag it ${restricted[reg.name]}: an addon can't register it`, rel, reg.line);
    }
    for (const use of file.uses) {
      if (use.kind !== 'global' && use.kind !== 'pair') continue;
      const e = banned.get(use.name);
      if (e && e.kind === 'api' && !known.has(use.name)) add(use.name, use.kind, bannedWhy(e), rel, use.line);
    }
  }
  return [...found.values()];
}

const KEEP_HOW = 'To keep one on purpose, list it under "api": { "known": [...] } for this addon in addons.json.';

function apiGate(ctx, name) {
  const done = (status, summary, lines = []) => ({ gate: 'api', status, summary, lines });
  const entry = ctx.ws.addons[name];
  if (entry.api === 'skip') return done('skip', '"api": "skip" in addons.json');
  const cfg = entry.api && typeof entry.api === 'object' ? entry.api : {};
  const flavors = [].concat(entry.flavor || []);
  const sourceRoot = ctx.sourceRoot || ctx.root;
  const declares = addonDeclares(ctx.root, path.join(ctx.root, name));
  const lines = [];
  const asks = [];
  const forbidden = [];
  let lacksLists = null;
  const checked = [];
  const missing = [];
  for (const flavor of flavors) {
    const index = loadIndex(sourceRoot, flavor);
    for (const p of findForbidden(declares, flavor, index, cfg)) {
      forbidden.push(`[API ${flavor}] ${p.where} ${SHOWN[p.kind](p.name)}: ${p.why}${p.count > 1 ? ` (+${p.count - 1} more)` : ''}`);
    }
    if (!index) { missing.push(flavor); continue; }
    const sameBuild = index.engineLists && index.listsBuild === index.build;
    checked.push(`${flavor} ${index.build}${index.engineLists ? ` + client lists${sameBuild ? '' : ` of ${index.listsBuild || 'an unknown build'}`}` : ''}`);
    const where = index.engineLists
      ? `in neither the UI source nor the client's own lists, which are from ${index.listsBuild ? `build ${index.listsBuild}` : 'an unknown build'}, not this one`
      : "not in the UI source, which doesn't list every engine function";
    if (!index.engineLists) lacksLists = resourcesDir(sourceRoot, flavor);
    for (const p of findProblems(index, declares, cfg)) {
      const more = p.count > 1 ? ` (+${p.count - 1} more)` : '';
      if (p.soft) asks.push(`[API? ${flavor}] ${p.where} ${SHOWN[p.kind](p.name)}: ${where}${more}`);
      else lines.push(`[API ${flavor}] ${p.where} ${SHOWN[p.kind](p.name)}: ${p.why}${more}`);
    }
  }
  const banned = forbidden.length ? `${forbidden.length} banned or restricted use(s)` : '';
  if (forbidden.length) forbidden.push(KEEP_HOW);
  if (checked.length === 0) {
    const f = missing[0];
    const dir = f && sourceDir(sourceRoot, f);
    const skipText = dir
      ? `no UI source for ${f}: git clone --depth 1 --branch ${FLAVOR_BRANCH[f]} https://github.com/Gethe/wow-ui-source.git "${dir}"`
      : `no UI source branch known for ${f || 'this addon (no "flavor" in addons.json)'}`;
    // banned-apis.json needs no clone: its finds fail the check even then
    return banned ? done('fail', `${banned}; names not checked, ${skipText}`, forbidden) : done('skip', skipText);
  }
  const HOW = '/dump the name in game. If it prints a function, list it under "api": { "known": [...] } for this addon in addons.json; if it prints nil, it is a typo or another client\'s API.';
  const toConfirm = asks.length;
  if (asks.length) asks.push(`To confirm: ${HOW}`);
  if (asks.length && lacksLists) asks.push(`Or settle it for good with the client's own list of globals: git clone --depth 1 --branch ${path.basename(lacksLists).replace('BlizzardInterfaceResources-', '')} https://github.com/Ketho/BlizzardInterfaceResources.git "${lacksLists}"`);
  const confirm = toConfirm ? `; ${toConfirm} global(s) to confirm in game` : '';
  if (lines.length === 0 && !banned) return done('ok', `every Blizzard name checked is in the UI source (${checked.join(', ')})${confirm}`, asks);
  const count = lines.length;
  if (count && !asks.length) lines.push(`Not found is not proof it is gone: ${HOW}`);
  const notFound = count ? `${count} name(s) not found in the UI source` : 'every Blizzard name checked is in the UI source';
  return done('fail', `${banned ? `${banned}; ` : ''}${notFound} (${checked.join(', ')})${confirm}`, forbidden.concat(lines, asks));
}

module.exports = { apiGate, sourceDir, resourcesDir, buildIndex, loadIndex, findProblems, findForbidden, bannedApis, addonDeclares, bitOf, FLAVOR_BRANCH, LIVE, SHIM, OTHER };
