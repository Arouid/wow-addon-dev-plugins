#!/usr/bin/env node
'use strict';
// Look up spells and items in Blizzard's Battle.net web API (game data), to check the IDs and
// names an addon or a skill relies on. It uses the @pinta365/blizzard_api client (MIT).
//
//   node gamedata.js spell <id> [<id> ...]        name and tooltip text of each spell ID
//   node gamedata.js item <id> [<id> ...]         name, quality, levels and class of each item ID
//   node gamedata.js search spell|item <name>     IDs whose name matches
//
// Options: --client forever|retail|classic_era (default forever), --region us|eu|kr|tw (default us),
//          --locale en_US, --static-version 1.60.1_70399 (Forever only: pin a build), --json,
//          --root <workspace> (where .env is read from; default: the current folder).
//
// This is the WEB API: what Blizzard's servers publish about spells and items. It is NOT the
// in-game Lua API, and it says nothing about what an addon may call or read in combat. A spell
// comes back as a name and its tooltip text only: durations and ranks are whatever that text says.
//
// Credentials: a Battle.net API client (https://develop.battle.net/access/clients), given as the
// environment variables BLIZZARD_CLIENT_ID and BLIZZARD_CLIENT_SECRET, or as those two lines in a
// .env file at the workspace root. That file must be git-ignored: this script refuses a tracked one.
// Exit code 0 = every lookup answered, 1 = something missing or refused (the message says what).

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const PACKAGE = '@pinta365/blizzard_api';
const PINNED = '0.9.1';
const CLIENTS = { forever: 'wowForever', retail: 'wow', classic_era: 'wowClassicEra' };
const VALUE_OPTS = ['--client', '--region', '--locale', '--static-version', '--root'];

function parseArgs(argv) {
  const opts = { cmd: argv[0], args: [], json: false, client: 'forever', region: 'us' };
  for (let i = 1; i < argv.length; i++) {
    const a = argv[i];
    if (VALUE_OPTS.includes(a)) {
      const v = argv[++i];
      if (v === undefined || v.startsWith('--')) throw new Error(`${a} needs a value.`);
      opts[a.slice(2).replace(/-(\w)/g, (_, c) => c.toUpperCase())] = v;
    } else if (a === '--json') opts.json = true;
    else if (a.startsWith('--')) throw new Error(`Unknown option ${a}.`);
    else opts.args.push(a);
  }
  if (!CLIENTS[opts.client]) throw new Error(`Unknown --client ${opts.client}: one of ${Object.keys(CLIENTS).join(', ')}.`);
  opts.root = path.resolve(opts.root || process.cwd());
  return opts;
}

// KEY=value lines of a .env file; quotes around the value are dropped. No expansion, no export.
function parseEnv(text) {
  const out = {};
  for (const line of String(text).split(/\r?\n/)) {
    const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
    if (m) out[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
  }
  return out;
}

// True when git tracks the file (so a secret in it would be committed). Not a repo, or no git: false.
function isTracked(file) {
  const r = spawnSync('git', ['-C', path.dirname(file), 'ls-files', '--error-unmatch', path.basename(file)], { encoding: 'utf8' });
  return !r.error && r.status === 0;
}

function credentials(root, env = process.env, tracked = isTracked) {
  let id = env.BLIZZARD_CLIENT_ID;
  let secret = env.BLIZZARD_CLIENT_SECRET;
  const file = path.join(root, '.env');
  if ((!id || !secret) && fs.existsSync(file)) {
    if (tracked(file)) {
      throw new Error(`${file} is tracked by git: a secret in it would be committed. Run "git rm --cached .env", add .env to .gitignore, and create a new client secret if this one was pushed.`);
    }
    const fromFile = parseEnv(fs.readFileSync(file, 'utf8'));
    id = id || fromFile.BLIZZARD_CLIENT_ID;
    secret = secret || fromFile.BLIZZARD_CLIENT_SECRET;
  }
  if (!id || !secret) {
    throw new Error(
      'No Battle.net API credentials. Create a client at https://develop.battle.net/access/clients, then set\n' +
        `BLIZZARD_CLIENT_ID and BLIZZARD_CLIENT_SECRET in the environment, or as two lines in ${file}\n` +
        '(keep that file git-ignored; never paste the secret into a chat or a commit).'
    );
  }
  return { clientId: id, clientSecret: secret };
}

// The client library, from the workspace or the plugin's own node_modules.
function loadLibrary(root) {
  const from = [root, path.join(root, 'tools', 'gamedata'), path.join(__dirname, '..', '..', '..')];
  try {
    return require(require.resolve(PACKAGE, { paths: from }));
  } catch {
    throw new Error(
      `${PACKAGE} isn't installed. From the workspace folder:\n` +
        `  npm install --prefix tools/gamedata ${PACKAGE}@${PINNED}\n` +
        '(tools/ is git-ignored in a wow-addon-dev workspace; the package has no dependencies and no install scripts).'
    );
  }
}

const text = (v) => (v && typeof v === 'object' ? v.en_US || Object.values(v)[0] || '' : v || '');

function spellRow(s) {
  return { id: s.id, name: text(s.name), description: text(s.description).replace(/\s+/g, ' ').trim() };
}

function itemRow(i) {
  return {
    id: i.id,
    name: text(i.name),
    quality: text(i.quality && i.quality.name),
    level: i.level,
    required_level: i.required_level,
    class: [text(i.item_class && i.item_class.name), text(i.item_subclass && i.item_subclass.name)].filter(Boolean).join(' / '),
    stackable: i.is_stackable === true,
  };
}

function searchRow(r) {
  const d = (r && r.data) || {};
  return { id: d.id, name: text(d.name) };
}

async function lookupMany(ids, fetchOne, toRow) {
  const rows = [];
  for (const raw of ids) {
    const id = Number(raw);
    if (!Number.isInteger(id) || id <= 0) throw new Error(`Not an ID: ${raw}`);
    try {
      rows.push(toRow(await fetchOne(id)));
    } catch (err) {
      rows.push({ id, error: String((err && err.message) || err).split('\n')[0] });
    }
  }
  return rows;
}

function format(rows, json) {
  if (json) return JSON.stringify(rows, null, 2);
  return rows
    .map((r) => {
      if (r.error) return `${r.id}\tNOT FOUND or refused: ${r.error}`;
      const rest = Object.entries(r).filter(([k, v]) => k !== 'id' && k !== 'name' && v !== '' && v !== undefined);
      return [r.id, r.name, ...rest.map(([k, v]) => `${k}: ${v}`)].join('\t');
    })
    .join('\n');
}

async function run(opts, deps = {}) {
  const load = deps.loadLibrary || loadLibrary;
  const creds = (deps.credentials || credentials)(opts.root);
  const lib = load(opts.root);
  const config = { region: opts.region, ...creds };
  if (opts.locale) config.locale = opts.locale;
  if (opts.staticVersion) config.foreverStaticVersion = opts.staticVersion;
  const api = lib.createClient(config)[CLIENTS[opts.client]];
  let rows;
  if (opts.cmd === 'spell') {
    if (opts.args.length === 0) throw new Error('spell needs at least one ID.');
    rows = await lookupMany(opts.args, (id) => api.spell(id), spellRow);
  } else if (opts.cmd === 'item') {
    if (opts.args.length === 0) throw new Error('item needs at least one ID.');
    rows = await lookupMany(opts.args, (id) => api.item(id), itemRow);
  } else if (opts.cmd === 'search') {
    const [kind, ...words] = opts.args;
    if (!['spell', 'item'].includes(kind) || words.length === 0) throw new Error('Usage: gamedata.js search spell|item <name>');
    const field = `name.${opts.locale || 'en_US'}`;
    const params = { searchFields: { [field]: words.join(' ') }, orderBy: 'id', pageSize: 100 };
    const res = await (kind === 'spell' ? api.searchSpell(params) : api.searchItem(params));
    rows = ((res && res.results) || []).map(searchRow);
    if (rows.length === 0) return { code: 1, text: `No ${kind} named like "${words.join(' ')}" on ${opts.client}.` };
  } else {
    throw new Error('Usage: gamedata.js <spell|item|search> ... (see the top of the file)');
  }
  return { code: rows.some((r) => r.error) ? 1 : 0, text: format(rows, opts.json) };
}

async function main(argv, deps) {
  try {
    const { code, text: out } = await run(parseArgs(argv), deps);
    console.log(out);
    return code;
  } catch (err) {
    console.error(err.message);
    return 1;
  }
}

if (require.main === module) main(process.argv.slice(2)).then((code) => { process.exitCode = code; });

module.exports = { main, parseArgs, parseEnv, credentials, spellRow, itemRow, PACKAGE, PINNED };
