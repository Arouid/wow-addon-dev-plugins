'use strict';
// Blizzard's generated API documentation (Blizzard_APIDocumentationGenerated in a Gethe/wow-ui-source
// clone), read into plain objects: every function, event and structure, with the secrecy and
// restriction tags the client declares for it. The files are Lua table constructors; a small parser
// over the luascan lexer reads them without running any Lua.
//
// A tag says what the client declares. Only the game says what it does: nothing here is measured.

const fs = require('fs');
const path = require('path');
const { lex } = require('./luascan');

const DOCS_DIR = path.join('Interface', 'AddOns', 'Blizzard_APIDocumentationGenerated');

// Keys that describe an entry's shape. Every other key of a function, event or field is a tag.
const SHAPE = new Set([
  'Name', 'Type', 'Documentation', 'Arguments', 'Returns', 'Payload', 'Fields', 'LiteralName',
  'Values', 'MinValue', 'MaxValue', 'NumValues', 'Environment', 'Namespace', 'InnerType', 'Nilable',
  'Default', 'Mixin', 'StrideIndex', 'EnumValue', 'ObjectType', 'Functions', 'Events', 'Tables',
  'Predicates', 'Callbacks', 'Signature', 'Value', 'KeyType', 'NilableContents', 'fractionDivisor',
]);

// ---- A Lua table-constructor parser -------------------------------------------------------------

// A table comes back as an array when it holds only positional items, else as an object (its
// positional items, if any, under $list). Every table carries the line of its "{" in $line.
function parseTable(toks, k) {
  const named = {};
  const list = [];
  const line = toks[k].line;
  k++;
  while (k < toks.length && !(toks[k].t === 'op' && toks[k].v === '}')) {
    const tok = toks[k];
    if (tok.t === 'name' && toks[k + 1] && toks[k + 1].t === 'op' && toks[k + 1].v === '=') {
      const [v, next] = parseValue(toks, k + 2);
      named[tok.v] = v;
      k = next;
    } else if (tok.t === 'op' && tok.v === '[') {
      const [key, afterKey] = parseValue(toks, k + 1);
      // skip "]" and "="
      const [v, next] = parseValue(toks, afterKey + 2);
      named[String(key)] = v;
      k = next;
    } else {
      const [v, next] = parseValue(toks, k);
      list.push(v);
      k = next;
    }
    if (toks[k] && toks[k].t === 'op' && (toks[k].v === ',' || toks[k].v === ';')) k++;
  }
  const keys = Object.keys(named);
  let out;
  if (keys.length === 0) {
    out = list;
  } else {
    out = named;
    if (list.length) out.$list = list;
  }
  Object.defineProperty(out, '$line', { value: line, enumerable: false });
  return [out, k + 1];
}

// One value at toks[k]: a table, a string, a number, true/false/nil, or a dotted name
// (Enum.SecretAspect.BarValue), which is kept as its text.
function parseValue(toks, k) {
  const tok = toks[k];
  if (!tok) return [undefined, k];
  if (tok.t === 'op' && tok.v === '{') return parseTable(toks, k);
  if (tok.t === 'str') return [tok.v, k + 1];
  if (tok.t === 'num') return [Number(tok.v), k + 1];
  if (tok.t === 'kw' && (tok.v === 'true' || tok.v === 'false')) return [tok.v === 'true', k + 1];
  if (tok.t === 'kw' && tok.v === 'nil') return [null, k + 1];
  if (tok.t === 'op' && tok.v === '-' && toks[k + 1] && toks[k + 1].t === 'num') return [-Number(toks[k + 1].v), k + 2];
  if (tok.t === 'name') {
    let text = tok.v;
    let j = k + 1;
    while (toks[j] && toks[j].t === 'op' && toks[j].v === '.' && toks[j + 1] && toks[j + 1].t === 'name') {
      text += '.' + toks[j + 1].v;
      j += 2;
    }
    // A call (rare in these files): skip its arguments.
    if (toks[j] && toks[j].t === 'op' && toks[j].v === '(') {
      let depth = 0;
      for (; j < toks.length; j++) {
        if (toks[j].t === 'op' && toks[j].v === '(') depth++;
        else if (toks[j].t === 'op' && toks[j].v === ')' && --depth === 0) { j++; break; }
      }
    }
    return [text, j];
  }
  return [undefined, k + 1];
}

// Every `local Name = { ... }` at the top of a documentation file, as parsed tables. About a third
// of the files hold a table with no Name: shared structures, enums, constants and the predicates
// (the conditions a tag such as SecretWhenUnitAuraRestricted names). Those are kept too, with the
// local's name in $local (SpellShared, SecretPredicates).
function parseDocFile(src) {
  const toks = lex(src);
  const out = [];
  for (let k = 0; k < toks.length; k++) {
    const t = toks[k];
    if (t.t === 'kw' && t.v === 'local' && toks[k + 1] && toks[k + 1].t === 'name' &&
        toks[k + 2] && toks[k + 2].v === '=' && toks[k + 3] && toks[k + 3].v === '{') {
      const [table, next] = parseTable(toks, k + 3);
      if (table && !Array.isArray(table)) {
        Object.defineProperty(table, '$local', { value: toks[k + 1].v, enumerable: false });
        out.push(table);
      }
      k = next - 1;
    }
  }
  return out;
}

// ---- Entries ----------------------------------------------------------------------------------

// A tag's value as short text: true -> '', a string as is, a list of Enum.X.Y -> Y+Y, a list of
// records ({ Argument = "self", Aspect = Enum.ForbiddenAspect.AddAnimations }) -> self:AddAnimations,
// the record's values in the order of its sorted keys.
const lastPart = (x) => String(x).split('.').pop();
function tagText(v) {
  if (v === true) return '';
  if (Array.isArray(v)) {
    return v.map((x) => (x && typeof x === 'object'
      ? Object.keys(x).sort().map((k) => lastPart(x[k])).join(':')
      : lastPart(x))).join('+');
  }
  if (v && typeof v === 'object') return Object.keys(v).join('+');
  return String(v);
}

function tagsOf(obj) {
  const out = {};
  for (const [k, v] of Object.entries(obj || {})) {
    if (SHAPE.has(k) || k.startsWith('$')) continue;
    out[k] = v === false ? 'false' : tagText(v); // SecureHooksAllowed = false says no hook
  }
  return out;
}

// Tags carried by the fields of an argument, return, payload or structure list, gathered by tag:
// { NeverSecret: ['isLocalPlayer', 'classFilename'], ConditionalSecret: ['name'] }.
function fieldTags(list) {
  const out = {};
  for (const f of Array.isArray(list) ? list : []) {
    if (!f || typeof f !== 'object' || !f.Name) continue;
    for (const tag of Object.keys(tagsOf(f))) (out[tag] = out[tag] || []).push(f.Name);
  }
  return out;
}

// One string for a whole tag set, stable for comparison between builds:
// "SecretArguments=AllowedWhenTainted;SecretWhenInCombat;fields:NeverSecret=a+b;args:NeverSecret=unit".
// fields: tags on what comes back (returns, payload, structure fields); args: tags on arguments
// (NeverSecret on an argument says it must be plain, not that anything comes back plain).
function formatTags(tags, fields, args) {
  const parts = Object.keys(tags).sort().map((k) => (tags[k] ? `${k}=${tags[k]}` : k));
  for (const k of Object.keys(fields || {}).sort()) parts.push(`fields:${k}=${fields[k].join('+')}`);
  for (const k of Object.keys(args || {}).sort()) parts.push(`args:${k}=${args[k].join('+')}`);
  return parts.join(';');
}

// Read a tag string back: { tags: {name: value}, fields: {tag: [names]}, args: {tag: [names]} }.
function parseTags(text) {
  const tags = {};
  const fields = {};
  const args = {};
  for (const part of String(text || '').split(';').filter(Boolean)) {
    const eq = part.indexOf('=');
    const key = eq === -1 ? part : part.slice(0, eq);
    const value = eq === -1 ? '' : part.slice(eq + 1);
    if (key.startsWith('fields:')) fields[key.slice(7)] = value.split('+').filter(Boolean);
    else if (key.startsWith('args:')) args[key.slice(5)] = value.split('+').filter(Boolean);
    else tags[key] = value;
  }
  return { tags, fields, args };
}

function apiKey(system, name) {
  if (system.Namespace) return `${system.Namespace}.${name}`;
  if (system.Type === 'ScriptObject') return `${system.Name}:${name}`;
  return name;
}

// The documentation files of a clone (or of a folder holding an extracted tree), as
// [{ name, text }] sorted by name.
function docFiles(cloneDir) {
  const dir = path.join(cloneDir, DOCS_DIR);
  if (!fs.existsSync(dir)) {
    throw new Error(`No generated API docs at ${dir}. Clone Gethe/wow-ui-source for the client first.`);
  }
  return fs.readdirSync(dir).filter((n) => n.endsWith('.lua')).sort()
    .map((name) => ({ name, text: fs.readFileSync(path.join(dir, name), 'utf8') }));
}

// Every function, event, tagged structure and predicate of a clone, in file order. Each entry:
// { api, kind, system, file, line, tags, fields, argTags, args, returns, payload, names }, where
// file is relative to the clone and names are the words a note would use for it.
function readDocs(cloneDir, opts = {}) {
  return docEntries(docFiles(cloneDir), opts);
}

// The same from files already read ([{ name, text }], from a folder or from git). opts.all adds
// what the ledger has no use for but a diff between builds does: untagged structures, enums
// (Enum.X), constants (Constants.X) and callback types, with their members.
function docEntries(files, opts = {}) {
  const entries = [];
  for (const { name, text } of [...files].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
    const rel = `${DOCS_DIR.split(path.sep).join('/')}/${name}`;
    for (const sys of parseDocFile(text)) {
      const system = sys.Name || sys.$local;
      const kindOfFn = sys.Type === 'ScriptObject' ? 'method' : 'function';
      for (const fn of Array.isArray(sys.Functions) ? sys.Functions : []) {
        if (!fn || !fn.Name) continue;
        const args = Array.isArray(fn.Arguments) ? fn.Arguments : [];
        const returns = Array.isArray(fn.Returns) ? fn.Returns : [];
        entries.push({
          api: apiKey(sys, fn.Name), kind: kindOfFn, system, file: rel, line: fn.$line,
          tags: tagsOf(fn), fields: fieldTags(returns), argTags: fieldTags(args),
          args, returns, names: [fn.Name],
        });
      }
      for (const ev of Array.isArray(sys.Events) ? sys.Events : []) {
        if (!ev || !ev.Name) continue;
        const payload = Array.isArray(ev.Payload) ? ev.Payload : [];
        const literal = ev.LiteralName || ev.Name;
        entries.push({
          api: literal, kind: 'event', system, file: rel, line: ev.$line,
          tags: tagsOf(ev), fields: fieldTags(payload), payload, names: [literal],
        });
      }
      for (const t of Array.isArray(sys.Tables) ? sys.Tables : []) {
        if (!t || !t.Name) continue;
        const base = { system, file: rel, line: t.$line, names: [t.Name], typeName: t.Name };
        if (t.Type === 'Structure') {
          const fields = fieldTags(t.Fields);
          const tags = tagsOf(t);
          if (!opts.all && Object.keys(fields).length === 0 && Object.keys(tags).length === 0) continue;
          entries.push({ ...base, api: t.Name, kind: 'structure', tags, fields,
            structFields: Array.isArray(t.Fields) ? t.Fields : [] });
        } else if (!opts.all) {
          continue;
        } else if (t.Type === 'Enumeration') {
          entries.push({ ...base, api: `Enum.${t.Name}`, kind: 'enum', tags: {}, fields: {},
            members: Array.isArray(t.Fields) ? t.Fields : [] });
        } else if (t.Type === 'Constants') {
          entries.push({ ...base, api: `Constants.${t.Name}`, kind: 'constants', tags: {}, fields: {},
            members: Array.isArray(t.Values) ? t.Values : [] });
        } else if (t.Type === 'CallbackType') {
          entries.push({ ...base, api: t.Name, kind: 'callback', tags: tagsOf(t), fields: {},
            args: Array.isArray(t.Arguments) ? t.Arguments : [] });
        }
      }
      // A predicate is the condition a tag of the same name stands for (Type Secret: the value comes
      // back hidden while it holds; Precondition: the call fails as its FailureMode says).
      for (const p of Array.isArray(sys.Predicates) ? sys.Predicates : []) {
        if (!p || !p.Name) continue;
        entries.push({ api: p.Name, kind: 'predicate', system, file: rel, line: p.$line,
          tags: { Type: String(p.Type || ''), ...tagsOf(p) }, fields: {}, names: [p.Name], users: [] });
      }
    }
  }
  // Who carries each predicate: the entries whose tags name it.
  const preds = new Map(entries.filter((e) => e.kind === 'predicate').map((e) => [e.api, e]));
  if (preds.size) {
    for (const e of entries) {
      if (e.kind === 'predicate') continue;
      for (const tag of Object.keys(e.tags || {})) if (preds.has(tag)) preds.get(tag).users.push(e.api);
    }
  }
  return entries;
}

// Every structure of a clone by name, tagged or not, for `show` to print what a function returns.
function readStructures(cloneDir) {
  const dir = path.join(cloneDir, DOCS_DIR);
  const out = new Map();
  if (!fs.existsSync(dir)) return out;
  for (const name of fs.readdirSync(dir).filter((n) => n.endsWith('.lua'))) {
    for (const sys of parseDocFile(fs.readFileSync(path.join(dir, name), 'utf8'))) {
      for (const t of Array.isArray(sys.Tables) ? sys.Tables : []) {
        if (t && t.Type === 'Structure' && t.Name) out.set(t.Name, { ...t, file: name, line: t.$line });
      }
    }
  }
  return out;
}

// The client build of a clone: version.txt ("1.60.1.71346"), else ''.
function cloneBuild(cloneDir) {
  try {
    return fs.readFileSync(path.join(cloneDir, 'version.txt'), 'utf8').trim();
  } catch {
    return '';
  }
}

// ---- wowless lists (optional) -------------------------------------------------------------------

// wowless/wowless keeps, per product, lists dumped from the client (data/products/<product>/*.yaml,
// MIT). Only the top-level names and a few flags are read here: no YAML library needed.
// Returns { build, apis: Map(name -> flags[]), events: Map(name -> flags[]) }.
const WOWLESS_FLAGS = new Set(['restricted', 'protected', 'secureonly', 'noscript', 'callback']);
function readWowless(dir) {
  const readList = (file) => {
    const out = new Map();
    const p = path.join(dir, file);
    if (!fs.existsSync(p)) return out;
    let current = null;
    for (const line of fs.readFileSync(p, 'utf8').replace(/\r/g, '').split('\n')) {
      const top = /^([A-Za-z_][\w.:]*):\s*$/.exec(line);
      if (top) {
        current = top[1];
        out.set(current, []);
        continue;
      }
      const flag = /^ {2}([a-z]+): true\s*$/.exec(line);
      if (flag && current && WOWLESS_FLAGS.has(flag[1])) out.get(current).push(flag[1]);
    }
    return out;
  };
  let build = '';
  try {
    const text = fs.readFileSync(path.join(dir, 'build.yaml'), 'utf8');
    const b = /^build:\s*'?(\d+)/m.exec(text);
    const v = /^version:\s*'?([\d.]+)/m.exec(text);
    build = b ? (v ? `${v[1]}.${b[1]}` : b[1]) : '';
  } catch {
    build = '';
  }
  return { build, apis: readList('apis.yaml'), events: readList('events.yaml') };
}

module.exports = {
  DOCS_DIR, SHAPE, parseDocFile, parseValue, readDocs, docFiles, docEntries, readStructures, cloneBuild,
  readWowless, tagsOf, tagText, fieldTags, formatTags, parseTags, apiKey,
};
