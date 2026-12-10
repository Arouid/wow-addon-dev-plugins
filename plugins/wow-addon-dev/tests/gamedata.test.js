'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { main, parseArgs, parseEnv, credentials } = require('../scripts/gamedata');

function tmp() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'gamedata-'));
}

async function quiet(fn) {
  const out = [];
  const log = console.log;
  const error = console.error;
  console.log = (s) => out.push(String(s));
  console.error = (s) => out.push(String(s));
  try {
    return { code: await fn(), text: out.join('\n') };
  } finally {
    console.log = log;
    console.error = error;
  }
}

// A stand-in for @pinta365/blizzard_api: records the config and which client was used.
function fakeLibrary(seen) {
  const api = (name) => ({
    spell: async (id) => {
      if (id === 999) throw new Error('404 Not Found\nbody');
      return { id, name: 'Arcane Intellect', description: 'Increases the target\'s Intellect by 31\nfor 30 min.' };
    },
    item: async (id) => ({
      id, name: { en_US: 'Conjured Water' }, quality: { name: 'Common' }, level: 5, required_level: 5,
      item_class: { name: 'Consumable' }, item_subclass: { name: 'Food & Drink' }, is_stackable: true,
    }),
    searchSpell: async (p) => {
      seen.search = p;
      return { results: [{ data: { id: 1459, name: { en_US: 'Arcane Intellect' } } }] };
    },
    searchItem: async () => ({ results: [] }),
    _name: name,
  });
  return {
    createClient: (config) => {
      seen.config = config;
      return new Proxy({}, { get: (_, name) => { seen.client = name; return api(name); } });
    },
  };
}

const deps = (seen) => ({ loadLibrary: () => fakeLibrary(seen), credentials: () => ({ clientId: 'id', clientSecret: 'secret' }) });

test('parseArgs defaults to the Forever client and refuses unknown ones', () => {
  const o = parseArgs(['spell', '1459', '--region', 'eu', '--static-version', '1.60.1_70399']);
  assert.equal(o.client, 'forever');
  assert.equal(o.region, 'eu');
  assert.equal(o.staticVersion, '1.60.1_70399');
  assert.deepEqual(o.args, ['1459']);
  assert.throws(() => parseArgs(['spell', '1', '--client', 'wrath']), /Unknown --client/);
});

test('parseEnv reads KEY=value lines and drops quotes', () => {
  assert.deepEqual(parseEnv('# c\nBLIZZARD_CLIENT_ID=abc\nBLIZZARD_CLIENT_SECRET = "s e"\nnot a line\n'), {
    BLIZZARD_CLIENT_ID: 'abc', BLIZZARD_CLIENT_SECRET: 's e',
  });
});

test('credentials come from the environment, then .env, and never from a tracked .env', () => {
  const root = tmp();
  assert.throws(() => credentials(root, {}, () => false), /develop\.battle\.net/);
  assert.deepEqual(credentials(root, { BLIZZARD_CLIENT_ID: 'a', BLIZZARD_CLIENT_SECRET: 'b' }, () => true), { clientId: 'a', clientSecret: 'b' });
  fs.writeFileSync(path.join(root, '.env'), 'BLIZZARD_CLIENT_ID=fromfile\nBLIZZARD_CLIENT_SECRET=shh\n');
  assert.deepEqual(credentials(root, {}, () => false), { clientId: 'fromfile', clientSecret: 'shh' });
  assert.throws(() => credentials(root, {}, () => true), /tracked by git/);
});

test('spell prints name and tooltip, and a missing ID fails the run without hiding the others', async () => {
  const seen = {};
  const r = await quiet(() => main(['spell', '1459', '999', '--region', 'eu'], deps(seen)));
  assert.equal(r.code, 1);
  assert.match(r.text, /1459\tArcane Intellect\tdescription: Increases the target's Intellect by 31 for 30 min\./);
  assert.match(r.text, /999\tNOT FOUND or refused: 404 Not Found/);
  assert.equal(seen.client, 'wowForever');
  assert.equal(seen.config.region, 'eu');
  assert.doesNotMatch(r.text, /secret/);
});

test('item prints its facts as JSON and --client picks the API', async () => {
  const seen = {};
  const r = await quiet(() => main(['item', '5350', '--json', '--client', 'classic_era'], deps(seen)));
  assert.equal(r.code, 0);
  assert.deepEqual(JSON.parse(r.text), [{
    id: 5350, name: 'Conjured Water', quality: 'Common', level: 5, required_level: 5,
    class: 'Consumable / Food & Drink', stackable: true,
  }]);
  assert.equal(seen.client, 'wowClassicEra');
});

test('search lists matching IDs and says when there are none', async () => {
  const seen = {};
  let r = await quiet(() => main(['search', 'spell', 'Arcane', 'Intellect'], deps(seen)));
  assert.equal(r.code, 0);
  assert.match(r.text, /1459\tArcane Intellect/);
  assert.equal(seen.search.searchFields['name.en_US'], 'Arcane Intellect');
  r = await quiet(() => main(['search', 'item', 'Nothing'], deps(seen)));
  assert.equal(r.code, 1);
  assert.match(r.text, /No item named like/);
});

test('bad input and a missing library give one clear message', async () => {
  const seen = {};
  assert.equal((await quiet(() => main(['spell', 'abc'], deps(seen)))).code, 1);
  assert.equal((await quiet(() => main(['nope'], deps(seen)))).code, 1);
  const r = await quiet(() => main(['spell', '1', '--root', tmp()], { credentials: () => ({ clientId: 'a', clientSecret: 'b' }) }));
  assert.equal(r.code, 1);
  assert.match(r.text, /npm install --prefix tools\/gamedata @pinta365\/blizzard_api@0\.9\.1/);
});
