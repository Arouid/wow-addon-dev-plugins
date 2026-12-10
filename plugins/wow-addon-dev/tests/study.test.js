'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const L = require('../scripts/lib/study');
const { main, parseArgs, discover } = require('../scripts/study');

function tmp() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'study-'));
}

function quiet(fn) {
  const out = [];
  const log = console.log;
  const error = console.error;
  console.log = (s) => out.push(String(s));
  console.error = (s) => out.push(String(s));
  try {
    return { code: fn(), text: out.join('\n') };
  } finally {
    console.log = log;
    console.error = error;
  }
}

test('licenseClass sorts GitHub license ids', () => {
  assert.equal(L.licenseClass('MIT'), 'permissive');
  assert.equal(L.licenseClass('BSD-3-Clause'), 'permissive');
  assert.equal(L.licenseClass('Unlicense'), 'permissive');
  assert.equal(L.licenseClass('GPL-2.0'), 'copyleft');
  assert.equal(L.licenseClass('AGPL-3.0'), 'copyleft');
  assert.equal(L.licenseClass('NOASSERTION'), 'custom');
  assert.equal(L.licenseClass(''), 'none');
  assert.equal(L.licenseClass('-'), 'none');
});

test('TSV round trip keeps the columns and strips tabs from values', () => {
  const text = L.formatTsv([{ repo: 'b/x', description: 'has\ta tab' }, { repo: 'A/y', license: 'MIT' }]);
  const rows = L.parseTsv(text);
  assert.deepEqual(rows.map((r) => r.repo), ['A/y', 'b/x']);
  assert.equal(rows[1].description, 'has a tab');
  assert.equal(text.split('\n')[0], L.COLUMNS.join('\t'));
});

test('mergeRows updates what GitHub says but keeps what a reader recorded', () => {
  const ledger = [{ repo: 'Foo/Bar', license: '', stars: '1', studied_on: '2026-10-10', verdict: 'read', note: 'kept' }];
  const { rows, added } = L.mergeRows(ledger, [
    { repo: 'foo/bar', license: 'MIT', stars: '9', verdict: 'scanned', note: 'lost' },
    { repo: 'new/one', license: 'GPL-3.0' },
  ]);
  assert.equal(added, 1);
  const fb = rows.find((r) => r.repo === 'Foo/Bar');
  assert.equal(fb.license, 'MIT');
  assert.equal(fb.class, 'permissive');
  assert.equal(fb.stars, '9');
  assert.equal(fb.verdict, 'read');
  assert.equal(fb.note, 'kept');
  assert.equal(rows.find((r) => r.repo === 'new/one').class, 'copyleft');
});

test('importRows maps the earlier sweep lists', () => {
  const rows = L.importRows([
    { repo: 'a/scanned', license: 'MIT', status: 'scanned' },
    { repo: 'a/listed', license: '-' },
    { repo: 'a/out', license: 'NOASSERTION', status: 'excluded (license)' },
    { repo: 'a/later', license: '-', status: 'skipped: no license' },
  ], '2026-12-10');
  assert.equal(rows[3].verdict, undefined);
  assert.equal(rows[0].studied_on, '2026-12-10');
  assert.equal(rows[1].studied_on, undefined);
  assert.equal(rows[2].verdict, 'skip-license');
});

test('plan lists unread and pushed-since repos, best first, and honors skips and classes', () => {
  const rows = [
    { repo: 'a/unread', license: 'MIT', stars: '100', pushed: '2026-12-01' },
    { repo: 'a/stale', license: 'MIT', stars: '500', pushed: '2026-10-01', studied_on: '2026-11-01', verdict: 'read' },
    { repo: 'a/pushed', license: 'GPL-2.0', stars: '1', pushed: '2026-12-05', studied_on: '2026-11-01', verdict: 'read' },
    { repo: 'a/refuses', license: 'MIT', stars: '900', verdict: 'skip-refusal' },
    { repo: 'a/nolicense', license: '', stars: '50', downloads: '200000' },
  ];
  const all = L.plan(rows, { today: '2026-12-10' });
  assert.deepEqual(all.map((r) => r.repo), ['a/nolicense', 'a/unread', 'a/pushed']);
  assert.match(all[2].reason, /pushed 2026-12-05/);
  const licensed = L.plan(rows, { today: '2026-12-10', classes: ['permissive', 'copyleft'] });
  assert.ok(!licensed.some((r) => r.repo === 'a/nolicense'));
  const forced = L.plan(rows, { today: '2026-12-10', repos: ['A/STALE'], top: 10 });
  assert.ok(forced.some((r) => r.repo === 'a/stale' && r.reason === 'asked for'));
  // An asked-for repo leads the list even when --top would cut it by score.
  const small = L.plan(rows, { today: '2026-12-10', repos: ['a/pushed'], top: 1 });
  assert.deepEqual(small.map((r) => r.repo), ['a/pushed']);
  assert.equal(small[0].reason, 'asked for');
  assert.ok(!('forced' in small[0]));
  assert.equal(L.plan(rows, { today: '2026-12-10', top: 1 }).length, 1);
});

test('markRow records a reading and refuses unknown repos and fields', () => {
  const rows = [{ repo: 'a/b', license: 'MIT' }];
  L.markRow(rows, 'A/B', { studied_sha: 'abc123', verdict: 'read' }, '2026-12-10');
  assert.equal(rows[0].studied_on, '2026-12-10');
  assert.throws(() => L.markRow(rows, 'x/y', { verdict: 'read' }, '2026-12-10'), /isn't in the ledger/);
  assert.throws(() => L.markRow(rows, 'a/b', { bogus: '1' }, '2026-12-10'), /Unknown ledger field/);
});

test('repoQueries keeps each search query under the limit', () => {
  const repos = Array.from({ length: 40 }, (_, i) => `someowner${i}/somerepo${i}`);
  const qs = L.repoQueries(repos, 256);
  assert.ok(qs.length > 1);
  assert.ok(qs.every((q) => q.length <= 256));
  assert.equal(qs.join(' ').split(' ').length, 40);
});

test('discover merges code search hits with repository facts into the ledger', () => {
  const root = tmp();
  const calls = [];
  const api = (endpoint, fields) => {
    calls.push(endpoint);
    if (endpoint === 'search/code') {
      return { items: [{ repository: { full_name: 'x/one' } }, { repository: { full_name: 'x/two' } }] };
    }
    return {
      items: [
        { full_name: 'x/one', license: { spdx_id: 'MIT' }, stargazers_count: 3, pushed_at: '2026-12-01T00:00:00Z', description: 'd' },
        { full_name: 'x/two', license: null, stargazers_count: 0, pushed_at: '2026-11-01T00:00:00Z' },
      ],
    };
  };
  const text = discover(parseArgs(['discover', '--root', root, '--interface', 'Interface: 16001']), api, () => {});
  assert.match(text, /2 repos found, 2 new/);
  assert.deepEqual(calls, ['search/code', 'search/repositories']);
  const rows = L.parseTsv(fs.readFileSync(path.join(root, 'docs', 'research', 'repos.tsv'), 'utf8'));
  assert.deepEqual(rows.map((r) => `${r.repo}:${r.class}`), ['x/one:permissive', 'x/two:none']);
});

test('the CLI marks, plans and reports, and says what is missing', () => {
  const root = tmp();
  const list = path.join(root, 'old.tsv');
  fs.writeFileSync(list, 'repo\tlicense\tstars\tpushed\tstatus\na/b\tMIT\t5\t2026-12-01\tscanned\nc/d\tGPL-3.0\t2\t2026-12-02\t\n');
  assert.equal(quiet(() => main(['plan', '--root', root])).code, 1);
  assert.equal(quiet(() => main(['import', list, '--root', root, '--studied-on', '2026-12-10'])).code, 0);
  let r = quiet(() => main(['plan', '--root', root]));
  assert.match(r.text, /c\/d/);
  assert.doesNotMatch(r.text, /a\/b/);
  r = quiet(() => main(['mark', 'c/d', '--root', root, '--sha', 'deadbeef', '--verdict', 'read']));
  assert.equal(r.code, 0);
  assert.match(quiet(() => main(['plan', '--root', root])).text, /Nothing to read/);
  assert.match(quiet(() => main(['status', '--root', root])).text, /2 repos/);
  assert.equal(quiet(() => main(['mark', 'zz/new', '--root', root, '--add', '--verdict', 'skip-refusal'])).code, 0);
  assert.equal(quiet(() => main(['nope'])).code, 1);
});
