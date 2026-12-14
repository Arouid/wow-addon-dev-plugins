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

// Each plant edits the copy and returns what it did, or null when it has nothing to plant on.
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
    (ctx, name) => {
      const plan = localePlan(ctx, name);
      const rel = plan.config && plan.config.codeFiles[0];
      if (!rel) return null;
      const L = plan.config.table[plan.config.table.length - 1];
      append(ctx, rel, `local _ = ${L}["${MARK} has no translation"]`);
      return `a text no locale file translates, in ${rel}`;
    },
  ],
  api: [
    (ctx, name) => {
      const cfg = ctx.ws.addons[name].api;
      const rel = firstLua(ctx, name, ['Libs'].concat(cfg && Array.isArray(cfg.exclude) ? cfg.exclude : []));
      if (!rel) return null;
      append(ctx, rel, `UIParent:${MARK}Method()`);
      return `a call to a method Blizzard doesn't have, in ${rel}`;
    },
  ],
  secret: [
    (ctx, name) => {
      const rel = hazardFile(ctx, name, 'secret');
      if (!rel) return null;
      append(ctx, rel, `local ${MARK} = UnitHealth("target") + 1`);
      return `arithmetic on a health value that can be secret, in ${rel}`;
    },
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
  const trial = (addon, gate, plant, runGate) => {
    const before = base.get(`${addon || ''}|${gate}`);
    if (before && before.status === 'skip') return rows.push({ addon, gate, verdict: 'unproven', what: `the check is skipped (${before.summary})` });
    const root = copyWorkspace(ctx.root, ctx.ws);
    try {
      const copy = Object.assign({}, ctx, { root, ws: Object.assign({}, ctx.ws, { root }), sourceRoot: ctx.sourceRoot || ctx.root });
      const what = plant(copy, addon);
      if (!what) return rows.push({ addon, gate, verdict: 'unproven', what: 'nothing to plant a break on' });
      const r = runGate(copy);
      rows.push({ addon, gate, verdict: r.status === 'fail' ? 'caught' : 'escaped', what: r.status === 'fail' ? what : `${what}; the check said: ${r.summary}` });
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
