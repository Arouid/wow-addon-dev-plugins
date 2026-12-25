'use strict';
// Hygiene of the skill, command and agent files themselves. A description is loaded into every
// session and gets cut when the list is long, so it must be short and say first when to use the
// skill. A SKILL.md stays under the documented 500 lines, and every references/ file it names
// exists. This repository is public: the last test fails when a private name reaches it.
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const SKILLS = fs.readdirSync(path.join(ROOT, 'skills')).filter((d) => fs.existsSync(path.join(ROOT, 'skills', d, 'SKILL.md')));
const MAX_SKILL_LINES = 500;
const MAX_SKILL_DESCRIPTION = 400;
const MAX_COMMAND_DESCRIPTION = 650;
const TRIGGER = /^Use (when|whenever|before)\b/;

function frontmatter(file) {
  const text = fs.readFileSync(file, 'utf8');
  const m = /^---\n([\s\S]*?)\n---\n/.exec(text);
  assert.ok(m, `${file}: no frontmatter`);
  const d = /^description: "(.*)"$/m.exec(m[1]) || /^description: (.*)$/m.exec(m[1]);
  assert.ok(d, `${file}: no description`);
  return { text, description: d[1] };
}

test('every skill description is short and starts with when to use it', () => {
  for (const s of SKILLS) {
    const { description } = frontmatter(path.join(ROOT, 'skills', s, 'SKILL.md'));
    assert.ok(description.length <= MAX_SKILL_DESCRIPTION, `${s}: description is ${description.length} characters, over ${MAX_SKILL_DESCRIPTION}`);
    assert.match(description, TRIGGER, `${s}: the description must open with "Use when", "Use whenever" or "Use before"`);
  }
});

test('every SKILL.md stays under the line limit and names only reference files that exist', () => {
  for (const s of SKILLS) {
    const dir = path.join(ROOT, 'skills', s);
    const { text } = frontmatter(path.join(dir, 'SKILL.md'));
    const lines = text.split('\n').length;
    assert.ok(lines <= MAX_SKILL_LINES, `${s}: SKILL.md has ${lines} lines, over ${MAX_SKILL_LINES}: move dated notes into references/`);
    for (const m of text.matchAll(/`(references\/[A-Za-z0-9._-]+\.md)`/g)) {
      assert.ok(fs.existsSync(path.join(dir, m[1])), `${s}: SKILL.md names ${m[1]}, which does not exist`);
    }
  }
});

test('every command description fits in the listing', () => {
  for (const f of fs.readdirSync(path.join(ROOT, 'commands')).filter((n) => n.endsWith('.md'))) {
    const { description } = frontmatter(path.join(ROOT, 'commands', f));
    assert.ok(description.length <= MAX_COMMAND_DESCRIPTION, `${f}: description is ${description.length} characters, over ${MAX_COMMAND_DESCRIPTION}`);
  }
});

// Private names are kept out of this file too: the list holds the SHA-256 of each one. To add a
// name, add the hash of the exact word (letters and digits only, case kept).
const PRIVATE = new Set([
  '18a3207fd06f68201b23e0f9f7f95cc582f9f65e2662cdbd01366cee294fa10f',
  '2316f765edba5b290ca62291753545e97d0f2655d7add6c16d6f270d5c1db078',
  '23d0183a93992469fe806a0dcd67f6cca9555f2ac094a75f4f8b45f4552546a1',
  '2a868f31c4b098103da8b558d086c140b222503acd980b5e059ff20b288a4e99',
  '42a7775eda3a4d4b5ad7515d08819ba76c3c4d31ce6c86ac76527ea8b430949f',
  '42af221eb2dded7e9d76da14c2510e4e513fcdd553f62629ad94eedc136bc902',
  '47f2d01bd330d35182d4f846b80005cd41814cd6faea11f0c699a12cceefdd55',
  '4f9b757411f5d25f92faf62b4d174e7dabb8e35614f5e83ea52d1d990eee570c',
  '52929fae2bdd5953c732c5d6c12c8deeebf1580056ef19f4affc72eeda312c08',
  '93c11eae45d2496c4e1bcc5a118b67e129068670d9555f1af262f2791a6c36ee',
  '96c3bd642ea302520e7f55099cbd1d67e80757650067cacc59f762e8ff7b11f9',
  'ab1b3916516c725ff3f2c33a9960b9e43cd48bd93e840f26cac15c6104fc25df',
  'bef4d427caae0932ecf8dcf7811780aec3844ef08ea136520dd220e585f8c828',
  'edc3d97bd9570f8e696a4fefbfe06e5020c29036eb935a910014f3ce6297aebe',
]);

function textFiles(dir, out) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name === '.git') continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) textFiles(p, out);
    else if (/\.(md|js|json|lua|toc|txt|yml|tsv)$/.test(e.name)) out.push(p);
  }
  return out;
}

test('no private name reaches this public repository', () => {
  const repo = path.join(ROOT, '..', '..');
  const seen = new Map();
  const found = [];
  for (const file of textFiles(repo, [])) {
    const lines = fs.readFileSync(file, 'utf8').split('\n');
    lines.forEach((line, i) => {
      for (const word of line.match(/[A-Za-z][A-Za-z0-9]{4,}/g) || []) {
        if (!seen.has(word)) seen.set(word, PRIVATE.has(crypto.createHash('sha256').update(word).digest('hex')));
        if (seen.get(word)) found.push(`${path.relative(repo, file)}:${i + 1}`);
      }
    });
  }
  assert.deepEqual(found, [], 'a private name is in a public file: reword these lines');
});
