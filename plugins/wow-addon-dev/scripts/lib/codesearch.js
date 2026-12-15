'use strict';
// Where the workspace's addons use a name from Blizzard's generated docs: a plain text search of
// their Lua and XML, shared by api-study.js (--diff) and patch-diff.js (--watch-branch).

const fs = require('fs');
const path = require('path');

// Every file under dir with one of the extensions, linked folders followed (an addon checkout
// linked into the workspace), hidden folders and node_modules left out.
function walkFiles(dir, exts, out = []) {
  let list;
  try {
    list = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const e of list) {
    if (e.name.startsWith('.') || e.name === 'node_modules') continue;
    const p = path.join(dir, e.name);
    let isDir = e.isDirectory();
    if (e.isSymbolicLink()) {
      try {
        isDir = fs.statSync(p).isDirectory(); // an addon checkout linked into the workspace
      } catch {
        continue;
      }
    }
    if (isDir) walkFiles(p, exts, out);
    else if (exts.some((x) => e.name.toLowerCase().endsWith(x))) out.push(p);
  }
  return out;
}

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// What to look for in Lua and XML: a namespaced function by its full name (C_Spell.GetSpellName),
// or by ".GetSpellName" in a file that names C_Spell (code that keeps the namespace in a local), a
// global function or an event by its word, an enum or constants table by Enum.X / Constants.X.
// A method only when its name is long enough to mean something, and then as a clue.
function codeNeedle(s) {
  if (s.kind === 'function' && s.api.includes('.')) {
    const [ns, fn] = [s.api.slice(0, s.api.lastIndexOf('.')), s.api.split('.').pop()];
    return { rx: new RegExp(`(^|[^\\w.])${esc(s.api)}(?![\\w])`), word: fn,
      alias: { word: ns.split('.').pop(), rx: new RegExp(`\\.${esc(fn)}(?![\\w])`) } };
  }
  if (s.kind === 'function' || s.kind === 'event') return { rx: new RegExp(`(^|[^\\w])${esc(s.api)}(?![\\w])`), word: s.api };
  if (s.kind === 'enum' || s.kind === 'constants') return { rx: new RegExp(`(^|[^\\w.])${esc(s.api)}(?![\\w])`), word: s.api.split('.').pop() };
  if (s.kind === 'method') {
    const m = s.api.split(':').pop();
    if (m.length < 8 || /^On[A-Z]/.test(m)) return null;
    return { rx: new RegExp(`:${esc(m)}\\s*\\(`), word: m, weak: true };
  }
  return null;
}

// api -> { weak, count, hits: ['Addon/file.lua:12   code'] } for the snapshots given.
function searchOurCode(opts, snaps) {
  let addons = {};
  try {
    addons = JSON.parse(fs.readFileSync(path.join(opts.root, 'addons.json'), 'utf8')).addons || {};
  } catch {
    return { files: 0, found: new Map() };
  }
  const needles = snaps.map((s) => ({ s, n: codeNeedle(s) })).filter((x) => x.n);
  const found = new Map();
  let files = 0;
  for (const name of Object.keys(addons)) {
    for (const f of walkFiles(path.join(opts.root, name), ['.lua', '.xml'])) {
      let text;
      try {
        text = fs.readFileSync(f, 'utf8');
      } catch {
        continue;
      }
      files++;
      const words = new Set(text.match(/[A-Za-z_][A-Za-z0-9_]*/g) || []);
      const lines = text.split(/\r?\n/);
      const rel = path.relative(opts.root, f).split(path.sep).join('/');
      for (const { s, n } of needles) {
        if (!words.has(n.word)) continue;
        const alias = n.alias && words.has(n.alias.word) ? n.alias.rx : null;
        lines.forEach((l, i) => {
          const full = n.rx.test(l);
          if (!full && !(alias && alias.test(l))) return;
          if (!found.has(s.api)) found.set(s.api, { weak: !!n.weak, count: 0, hits: [] });
          const hit = found.get(s.api);
          hit.count++;
          if (hit.hits.length < 4) hit.hits.push(`${rel}:${i + 1}   ${l.trim().slice(0, 110)}${full ? '' : '   [through a local]'}`);
        });
      }
    }
  }
  return { files, found };
}

module.exports = { walkFiles, codeNeedle, searchOurCode };
