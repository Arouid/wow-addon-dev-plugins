'use strict';
// Where a build's generated API docs come from, for a diff or a history between builds:
//   - a folder: a clone's working tree, or one extracted tree per build (<dir>/<build>/Interface/...);
//   - a commit of a Gethe/wow-ui-source clone, read from git's objects without touching the
//     working tree. Gethe's commit subjects name the build ("1.60.1 (71346)"), so a build number
//     finds its commit without reading a file. In a blobless clone (--filter=blob:none) the files
//     a commit needs are fetched in one request before they are read.

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { DOCS_DIR, docFiles } = require('./apidocs');

const DOCS_POSIX = DOCS_DIR.split(path.sep).join('/');

function makeGit(dir) {
  return (args, input) => {
    const r = spawnSync('git', ['-c', 'core.quotepath=false', '-C', dir, ...args], {
      input: input === undefined ? undefined : Buffer.from(input, 'utf8'), maxBuffer: 256 * 1024 * 1024, encoding: 'buffer',
    });
    const out = r.stdout || Buffer.alloc(0);
    return { ok: !r.error && r.status === 0, buf: out, out: out.toString('utf8').trim(), err: String(r.stderr || '').trim() };
  };
}

// A clone whose top is this folder: a plain folder inside some other repository (a workspace kept
// in git) doesn't count. Git says it itself (an empty prefix = the top of the work tree): comparing
// paths fails on Windows, where a folder may come in 8.3 form (RUNNER~1) and git prints long names.
function isGitClone(dir) {
  if (!fs.existsSync(dir)) return false;
  const r = makeGit(dir)(['rev-parse', '--is-inside-work-tree', '--show-prefix']);
  if (!r.ok) return false;
  const lines = r.out.split(/\r?\n/);
  return lines[0] === 'true' && (lines[1] || '') === '';
}

// "1.60.1 (71346)" -> { build: '71346', version: '1.60.1.71346' }, else null.
function buildOfSubject(subject) {
  const m = /^\s*(\d+(?:\.\d+)*)?\s*\((\d+)\)\s*$/.exec(String(subject || ''));
  if (!m) return null;
  return { build: m[2], version: m[1] ? `${m[1]}.${m[2]}` : m[2] };
}

const shortBuild = (v) => String(v || '').split('.').pop();

// The builds on a branch of the clone, oldest first: { commit, build, version, label }. Two commits
// for one build (a re-export): the newer one stands.
function gitBuilds(dir, ref) {
  const git = makeGit(dir);
  const r = git(['log', '--first-parent', '--format=%H%x09%s', ref]);
  if (!r.ok) throw new Error(`git log ${ref} failed in ${dir}: ${r.err}`);
  const seen = new Set();
  const out = [];
  for (const line of r.out.split('\n')) {
    const [commit, subject] = line.split('\t');
    const b = buildOfSubject(subject);
    if (!b || seen.has(b.build)) continue;
    seen.add(b.build);
    out.push({ commit, build: b.build, version: b.version, label: `${b.version} (${commit.slice(0, 8)})` });
  }
  return out.reverse();
}

function refExists(git, ref) {
  return git(['rev-parse', '--verify', '--quiet', `${ref}^{commit}`]).ok;
}

// The refs a build number is looked for on, in order.
function buildRefs(git, branch) {
  return [`origin/${branch}`, branch, 'HEAD'].filter((r, i, all) => all.indexOf(r) === i && refExists(git, r));
}

// A build number (71346 or 1.60.1.71346) or any git revision -> { commit, build, version, label }.
function resolveRev(dir, value, branch) {
  const git = makeGit(dir);
  const v = String(value);
  // A build: up to six digits (a commit abbreviation has seven or more), or a dotted version.
  if (/^\d{1,6}$/.test(v) || /^\d+(\.\d+){2,}$/.test(v)) {
    const want = shortBuild(v);
    let named = false;
    for (const ref of buildRefs(git, branch)) {
      const builds = gitBuilds(dir, ref);
      named = named || builds.length > 0;
      const hit = builds.find((b) => b.build === want);
      if (hit) return hit;
    }
    // Subjects that don't name the build (not Gethe's): read version.txt along the branch.
    for (const ref of named ? [] : buildRefs(git, branch)) {
      const log = git(['log', '--first-parent', '--format=%H', ref, '--', 'version.txt']);
      for (const commit of log.ok ? log.out.split('\n').filter(Boolean) : []) {
        const txt = git(['cat-file', '-p', `${commit}:version.txt`]);
        if (txt.ok && shortBuild(txt.out) === want) {
          return { commit, build: want, version: txt.out, label: `${txt.out} (${commit.slice(0, 8)})` };
        }
      }
    }
    throw new Error(`Build ${v} is on no commit of ${buildRefs(git, branch).join(', ') || 'the clone'} in ${dir}. ` +
      'Fetch the branch first (--fetch), or name a commit.');
  }
  const c = git(['rev-parse', '--verify', '--quiet', `${v}^{commit}`]);
  if (!c.ok) throw new Error(`Unknown revision ${v} in ${dir}: neither a build number on ${branch} nor a commit.`);
  const commit = c.out;
  const subject = buildOfSubject(git(['log', '-1', '--format=%s', commit]).out);
  let version = subject ? subject.version : '';
  if (!version) {
    const txt = git(['cat-file', '-p', `${commit}:version.txt`]);
    version = txt.ok ? txt.out : '';
  }
  return { commit, build: shortBuild(version) || commit.slice(0, 8), version: version || commit.slice(0, 8),
    label: `${version || '?'} (${commit.slice(0, 8)})` };
}

// The doc files of a commit, read from git's objects: [{ name, text }].
function commitDocFiles(dir, commit) {
  const git = makeGit(dir);
  const tree = git(['rev-parse', '--verify', '--quiet', `${commit}:${DOCS_POSIX}`]);
  if (!tree.ok) throw new Error(`No ${DOCS_POSIX} at ${commit.slice(0, 8)} in ${dir}.`);
  const ls = git(['ls-tree', tree.out]);
  const blobs = [];
  for (const line of ls.out.split('\n')) {
    const m = /^\d+ blob ([0-9a-f]+)\t(.+)$/.exec(line);
    if (m && m[2].endsWith('.lua')) blobs.push({ oid: m[1], name: m[2] });
  }
  // A blobless clone: fetch what is missing in one request, as git's own lazy fetch would one
  // file at a time. Best effort: whatever is still missing is fetched by cat-file below.
  const missing = git(['rev-list', '--objects', '--missing=print', '--no-object-names', tree.out]);
  const want = missing.ok ? missing.out.split('\n').filter((l) => l.startsWith('?')).map((l) => l.slice(1)) : [];
  if (want.length) {
    git(['-c', 'fetch.negotiationAlgorithm=noop', 'fetch', '-q', '--no-tags', '--no-write-fetch-head',
      '--recurse-submodules=no', '--filter=blob:none', 'origin', '--stdin'], want.join('\n') + '\n');
  }
  const cat = git(['cat-file', '--batch'], blobs.map((b) => b.oid).join('\n') + '\n');
  if (!cat.ok) throw new Error(`Couldn't read the docs of ${commit.slice(0, 8)} from git: ${cat.err}`);
  const out = [];
  let pos = 0;
  for (const b of blobs) {
    const nl = cat.buf.indexOf(10, pos);
    const header = cat.buf.slice(pos, nl).toString('utf8');
    const m = /^([0-9a-f]+) blob (\d+)$/.exec(header);
    if (!m) throw new Error(`Couldn't read ${b.name} at ${commit.slice(0, 8)}: ${header}`);
    const size = Number(m[2]);
    out.push({ name: b.name, text: cat.buf.slice(nl + 1, nl + 1 + size).toString('utf8') });
    pos = nl + 1 + size + 1;
  }
  return out;
}

// One build folder per subfolder named by its build (71346 or 1.60.1.71346), oldest first:
// { dir, build, version, label }. Other folders (71091ptr) are left out.
function treeBuilds(dir) {
  if (!fs.existsSync(dir)) throw new Error(`No folder ${dir}.`);
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!e.isDirectory() || !/^\d+(\.\d+)*$/.test(e.name)) continue;
    const sub = path.join(dir, e.name);
    if (!fs.existsSync(path.join(sub, DOCS_DIR))) continue;
    let version = e.name;
    try {
      version = fs.readFileSync(path.join(sub, 'version.txt'), 'utf8').trim() || e.name;
    } catch {
      // no version.txt: the folder's name
    }
    out.push({ dir: sub, build: shortBuild(version), version, label: version });
  }
  return out.sort((a, b) => Number(a.build) - Number(b.build));
}

// A folder that holds the docs itself (a clone's working tree or one extracted build).
function folderSide(dir) {
  let version = '';
  try {
    version = fs.readFileSync(path.join(dir, 'version.txt'), 'utf8').trim();
  } catch {
    version = '';
  }
  return { dir, build: shortBuild(version) || path.basename(dir), version: version || path.basename(dir), label: version || dir };
}

// The doc files of a side, wherever it lives.
function sideFiles(side, gitDir) {
  if (side.dir) return docFiles(side.dir);
  return commitDocFiles(gitDir, side.commit);
}

module.exports = {
  makeGit, isGitClone, buildOfSubject, shortBuild, gitBuilds, resolveRev, commitDocFiles, treeBuilds,
  folderSide, sideFiles, DOCS_POSIX,
};
