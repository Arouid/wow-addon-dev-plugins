'use strict';
// Negative mode: proof that each check can still fail. On a throwaway copy of the workspace, one
// known break is planted per check, and the check has to turn red. A check that stays green on a
// planted break is one that would stay green on a real one.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { ADDON_GATES, testsGate, localePlan, SIZE_DEFAULTS } = require('./gates');
const { tocFilesOf } = require('./toc');
const { luaFiles, gateSettings } = require('./workspace');
const { combatSettings, combatFiles, EVENT } = require('./combat');
const { cvarSettings, cvarFiles } = require('./cvar');
const { internalSettings } = require('./internal');
const { loadIndex, bannedApis } = require('./api');
const { measuredSecrets } = require('./hazards');

const MARK = 'PlantedBreak7f3a';

// The addons, addons.json and tests/ of a workspace, copied to a temp folder (links followed,
// .git and downloads left behind).
function copyWorkspace(root, ws) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wad-negative-'));
  const filter = (src) => !['.git', 'node_modules'].includes(path.basename(src));
  for (const item of ['addons.json', 'tests', ...Object.keys(ws.addons)]) {
    const from = path.join(root, item);
    if (fs.existsSync(from)) fs.cpSync(from, path.join(tmp, item), { recursive: true, dereference: true, filter });
  }
  return tmp;
}

// The first Lua file of the addon the check reads, outside the folders it skips.
function firstLua(ctx, name, skip = []) {
  return luaFiles(ctx.root, path.join(ctx.root, name), skip)[0] || null;
}

const append = (ctx, rel, text) => fs.appendFileSync(path.join(ctx.root, rel), `\n${text}\n`);
const flavorsOf = (ctx, name) => [].concat(ctx.ws.addons[name].flavor || []);

// The breaks the data files describe, for the addon's flavors: every event and function
// data/banned-apis.json bans, plus the first event the docs tag HasRestrictions (api check);
// every method, function and nil argument data/measured-secrets.json lists (secret check). A
// name the addon keeps on purpose ("known") is left out. Each: { code, expect }, where expect is
// the text the check's report must hold for the break to count as caught.
function apiDataBreaks(ctx, name) {
  const cfg = ctx.ws.addons[name].api;
  const known = new Set(cfg && Array.isArray(cfg.known) ? cfg.known : []);
  const out = new Map();
  for (const flavor of flavorsOf(ctx, name)) {
    for (const [api, e] of bannedApis(flavor)) {
      if (known.has(api) || out.has(api)) continue;
      out.set(api, e.kind === 'event'
        ? { code: `${MARK}:RegisterEvent("${api}")`, expect: `event ${api}: banned by banned-apis.json` }
        : { code: `local ${MARK}Got = ${api}(1)`, expect: `${api}${api.includes('.') ? '' : '()'}: banned by banned-apis.json` });
    }
    const index = loadIndex(ctx.sourceRoot || ctx.root, flavor);
    const tagged = index && Object.keys(index.restricted || {}).filter((ev) => !known.has(ev) && !out.has(ev)).sort()[0];
    if (tagged) out.set(tagged, { code: `${MARK}:RegisterEvent("${tagged}")`, expect: `event ${tagged}: registered, but the generated docs tag it` });
  }
  return [...out.values()];
}

function secretDataBreaks(ctx, name) {
  const cfg = gateSettings(ctx.ws, name, 'secret');
  const known = new Set(cfg && Array.isArray(cfg.known) ? cfg.known : []);
  const out = new Map();
  for (const flavor of flavorsOf(ctx, name)) {
    const m = measuredSecrets(flavor);
    const use = (call, e) => (e.types && e.types[0] === 'bool' ? `if ${call} then return end` : `local ${MARK}N = ${call} + 1`);
    for (const [fn, e] of m.methods) if (!known.has(fn) && !out.has(fn)) out.set(fn, { code: use(`${MARK}:${fn}()`, e), expect: `${MARK}:${fn}(), can be a secret value (measured-secrets.json` });
    for (const [fn, e] of m.functions) if (!known.has(fn) && !out.has(fn)) out.set(fn, { code: use(`${fn}()`, e), expect: `${fn}(), can be a secret value (measured-secrets.json` });
    for (const [fn, e] of m.nonNil) {
      if (known.has(fn) || out.has(fn)) continue;
      const args = Array.from({ length: e.argIndex }, (_, i) => (i === e.argIndex - 1 ? 'nil' : 'true')).join(', ');
      const call = fn.includes('.') ? fn : `${MARK}:${fn}`;
      out.set(fn, { code: `${call}(${args})`, expect: `${call}() gets a literal nil as argument ${e.argIndex}` });
    }
  }
  return [...out.values()];
}

// A plant built from a data file: it applies only when the file has something for the addon's
// flavors (no row otherwise), and all of it goes into one function in the first file the check reads.
function dataPlant(breaksOf, fileOf, what) {
  const plant = (ctx, name) => {
    const rel = fileOf(ctx, name);
    const breaks = breaksOf(ctx, name);
    if (!rel || !breaks.length) return null;
    append(ctx, rel, `local function ${MARK}Data(${MARK})\n${breaks.map((b) => `  ${b.code}`).join('\n')}\nend`);
    return { what: `${what(breaks.length)}, in ${rel}`, expect: breaks.map((b) => b.expect) };
  };
  plant.applies = (ctx, name) => breaksOf(ctx, name).length > 0;
  return plant;
}

function apiFile(ctx, name) {
  const cfg = ctx.ws.addons[name].api;
  return firstLua(ctx, name, ['Libs'].concat(cfg && Array.isArray(cfg.exclude) ? cfg.exclude : []));
}

// Each plant edits the copy and returns what it did (a text, or { what, expect } when the check's
// report must name each break), or null when it has nothing to plant on.
const PLANTS = {
  syntax: [
    (ctx, name) => {
      const rel = firstLua(ctx, name);
      if (!rel) return null;
      append(ctx, rel, `local = ${MARK} here`);
      return `a line Lua 5.1 can't parse, in ${rel}`;
    },
  ],
  toc: [
    (ctx, name) => {
      const toc = tocFilesOf(path.join(ctx.root, name))[0];
      if (!toc) return null;
      const file = path.join(ctx.root, name, toc);
      fs.writeFileSync(file, Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), fs.readFileSync(file)]));
      return `a UTF-8 BOM at the start of ${name}/${toc}`;
    },
    (ctx, name) => {
      const tocs = tocFilesOf(path.join(ctx.root, name));
      for (const toc of tocs) fs.appendFileSync(path.join(ctx.root, name, toc), `\n${MARK}.lua\n`);
      return tocs.length ? `a file that doesn't exist, listed in ${tocs.map((t) => `${name}/${t}`).join(', ')}` : null;
    },
  ],
  size: [
    (ctx, name) => {
      const cfg = ctx.ws.addons[name].size || {};
      const max = Number.isInteger(cfg.maxFunc) ? cfg.maxFunc : SIZE_DEFAULTS.maxFunc;
      const rel = firstLua(ctx, name, SIZE_DEFAULTS.exclude.concat(Array.isArray(cfg.exclude) ? cfg.exclude : []));
      if (!rel) return null;
      const body = Array.from({ length: max + 5 }, (_, i) => `  local v${i} = ${i}`).join('\n');
      append(ctx, rel, `local function ${MARK}()\n${body}\nend`);
      return `a ${max + 7}-line function in ${rel}`;
    },
  ],
  locale: [
    // A missing translation blocks only with "missing": "fail"; by default it is only counted, so
    // the break planted then is the one that always blocks: an overlay string that drops a %s.
    (ctx, name) => {
      const plan = localePlan(ctx, name);
      if (!plan.config) return null;
      const { table, missing } = plan.config;
      if (missing === 'fail') {
        const rel = plan.config.codeFiles[0];
        if (!rel) return null;
        append(ctx, rel, `local _ = ${table[table.length - 1]}["${MARK} has no translation"]`);
        return `a text no locale file translates, in ${rel}`;
      }
      const rel = plan.config.localeFiles[plan.config.localeFiles.length - 1];
      if (!rel) return null;
      const root = table[0] === 'ns' ? 'select(2, ...)' : `_G["${table[0]}"]`;
      const holder = [`${MARK}T`].concat(table.slice(1)).join('.');
      append(ctx, rel, `local ${MARK}T = ${root}\n${holder}["${MARK} %s"] = "${MARK}"`);
      return `an overlay string without the key's %s, in ${rel}`;
    },
  ],
  api: [
    (ctx, name) => {
      const rel = apiFile(ctx, name);
      if (!rel) return null;
      append(ctx, rel, `UIParent:${MARK}Method()`);
      return `a call to a method Blizzard doesn't have, in ${rel}`;
    },
    dataPlant(apiDataBreaks, apiFile, (n) => `${n} banned or restricted use(s) from banned-apis.json and the docs' HasRestrictions tags`),
  ],
  secret: [
    (ctx, name) => {
      const rel = hazardFile(ctx, name, 'secret');
      if (!rel) return null;
      append(ctx, rel, `local ${MARK} = UnitHealth("target") + 1`);
      return `arithmetic on a health value that can be secret, in ${rel}`;
    },
    dataPlant(secretDataBreaks, (ctx, name) => hazardFile(ctx, name, 'secret'), (n) => `${n} misuse(s) of what measured-secrets.json lists`),
  ],
  taint: [
    (ctx, name) => {
      const rel = hazardFile(ctx, name, 'taint');
      if (!rel) return null;
      append(ctx, rel, `UIParent.${MARK} = true`);
      return `a field written on Blizzard's UIParent, in ${rel}`;
    },
  ],
  combat: [
    (ctx, name) => {
      const plan = combatSettings(gateSettings(ctx.ws, name, 'combat'));
      const rel = plan.helper && combatFiles(ctx, name, plan)[0];
      if (!rel) return null;
      append(ctx, rel, `local ${MARK} = CreateFrame("Frame")\n${MARK}:RegisterEvent("${EVENT}")`);
      return `a frame of its own waiting for ${EVENT}, in ${rel}`;
    },
  ],
  internal: [
    (ctx, name) => {
      const plan = internalSettings(gateSettings(ctx.ws, name, 'internal')).plan;
      const rel = plan && firstLua(ctx, name, plan.exclude);
      if (!rel) return null;
      append(ctx, rel, `local ${MARK} = WorldFrame.${MARK.toLowerCase()}`);
      return `a field read off Blizzard's WorldFrame, in ${rel}`;
    },
  ],
  cvar: [
    (ctx, name) => {
      const plan = cvarSettings(gateSettings(ctx.ws, name, 'cvar'));
      const rel = !plan.skip && !plan.error && cvarFiles(ctx, name, plan)[0];
      if (!rel) return null;
      append(ctx, rel, `C_CVar.SetCVar("${MARK}", "1")`);
      return `a game option set mid-session, in ${rel}`;
    },
  ],
};

function hazardFile(ctx, name, gate) {
  const cfg = gateSettings(ctx.ws, name, gate);
  return firstLua(ctx, name, ['Libs'].concat(cfg && Array.isArray(cfg.exclude) ? cfg.exclude : []));
}

function plantTest(ctx) {
  const dir = path.join(ctx.root, 'tests');
  const file = fs.existsSync(dir) && fs.readdirSync(dir).filter((f) => /^test_.+\.lua$/i.test(f)).sort()[0];
  if (!file) return null;
  const abs = path.join(dir, file);
  fs.writeFileSync(abs, `check(false, "${MARK}")\n${fs.readFileSync(abs, 'utf8')}`);
  return `a failing check at the top of tests/${file}`;
}

// base: the results of a normal run, by `${addon}|${gate}` ('|tests' for the tests). Returns
// rows { addon, gate, verdict: 'caught' | 'escaped' | 'unproven', what }.
function negativeRun(ctx, names, gates, base) {
  const rows = [];
  const skipped = new Set();
  const trial = (addon, gate, plant, runGate) => {
    if (plant.applies && !plant.applies(ctx, addon)) return null;
    const before = base.get(`${addon || ''}|${gate}`);
    if (before && before.status === 'skip') {
      // one row per skipped check, however many plants it has
      if (skipped.has(`${addon}|${gate}`)) return null;
      skipped.add(`${addon}|${gate}`);
      return rows.push({ addon, gate, verdict: 'unproven', what: `the check is skipped (${before.summary})` });
    }
    const root = copyWorkspace(ctx.root, ctx.ws);
    try {
      const copy = Object.assign({}, ctx, { root, ws: Object.assign({}, ctx.ws, { root }), sourceRoot: ctx.sourceRoot || ctx.root });
      const planted = plant(copy, addon);
      if (!planted) return rows.push({ addon, gate, verdict: 'unproven', what: 'nothing to plant a break on' });
      const what = typeof planted === 'string' ? planted : planted.what;
      const r = runGate(copy);
      const report = r.lines.join('\n');
      const missed = r.status === 'fail' ? (planted.expect || []).filter((text) => !report.includes(text)) : [];
      const caught = r.status === 'fail' && missed.length === 0;
      const said = missed.length ? `nothing on ${missed.join('; ')}` : r.summary;
      rows.push({ addon, gate, verdict: caught ? 'caught' : 'escaped', what: caught ? what : `${what}; the check said: ${said}` });
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
    return null;
  };
  for (const addon of names) {
    for (const gate of gates.filter((g) => PLANTS[g])) {
      for (const plant of PLANTS[gate]) trial(addon, gate, plant, (copy) => ADDON_GATES[gate](copy, addon));
    }
  }
  if (gates.includes('tests')) trial(null, 'tests', plantTest, (copy) => testsGate(copy));
  return rows;
}

module.exports = { negativeRun, copyWorkspace, MARK };
