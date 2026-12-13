'use strict';
// Two readings of Blizzard's generated API docs compared entry by entry: what a new build added,
// removed, and changed in an entry's tags (top-level and on each argument, return, payload or
// field), its signature, or an enum's or constants table's members. Pure functions; api-study.js
// reads the builds (a folder or a git commit) and prints the report.
//
// What the docs declare is not what the game does: a changed tag is a reason to measure again,
// never a measurement.

const D = require('./apidocs');

// Tags that say nothing about secrecy or restriction. Every other tag counts as one: a tag nobody
// listed here is reported rather than missed.
const NEUTRAL = new Set(['SynchronousEvent', 'UniqueEvent', 'MayReturnNothing', 'CallbackEvent', 'TransliteratorAllowed']);

// The lists compared member by member, and the label each one gets in a change.
const LISTS = [['args', 'args'], ['returns', 'returns'], ['payload', 'payload'], ['structFields', 'fields']];

function typeText(m) {
  let t = m.InnerType ? `${m.Type} of ${m.InnerType}` : String(m.Type || '?');
  if (m.Nilable) t += '?';
  if (m.Default !== undefined) t += ` = ${m.Default}`;
  return t;
}

function memberOf(m) {
  return { name: m.Name, type: typeText(m), types: [m.Type, m.InnerType].filter(Boolean).map(String), tags: D.tagsOf(m) };
}

// What the diff keeps of one entry from apidocs.docEntries.
function snapshot(e) {
  const lists = {};
  for (const [key, label] of LISTS) {
    if (Array.isArray(e[key]) && e[key].length) lists[label] = e[key].filter((m) => m && m.Name).map(memberOf);
  }
  const members = Array.isArray(e.members)
    ? e.members.filter((m) => m && m.Name).map((m) => ({ name: m.Name, value: String(m.EnumValue !== undefined ? m.EnumValue : m.Value) }))
    : null;
  return { api: e.api, kind: e.kind, system: e.system, file: e.file, line: e.line, tags: e.tags || {},
    lists, members, users: e.users || [], typeName: e.typeName || '' };
}

// api -> snapshot. A name documented twice keeps its first entry, as the ledger does.
function indexOf(entries) {
  const out = new Map();
  for (const e of entries) if (!out.has(e.api)) out.set(e.api, snapshot(e));
  return out;
}

const tagPair = (k, v) => (v ? `${k}=${v}` : k);
const isSecrecyTag = (k) => !NEUTRAL.has(k);

// Top-level tags: +Tag, -Tag, Tag: a -> b.
function topTagChanges(a, b) {
  const out = [];
  const keys = [...new Set([...Object.keys(a), ...Object.keys(b)])].sort();
  for (const k of keys) {
    const has = (o) => Object.prototype.hasOwnProperty.call(o, k);
    if (!has(a)) out.push({ text: `+${tagPair(k, b[k])}`, secrecy: isSecrecyTag(k) });
    else if (!has(b)) out.push({ text: `-${tagPair(k, a[k])}`, secrecy: isSecrecyTag(k) });
    else if (a[k] !== b[k]) out.push({ text: `${k}: ${a[k] || '(set)'} -> ${b[k] || '(set)'}`, secrecy: isSecrecyTag(k) });
  }
  return out;
}

// A member's tags as one word list: NeverSecret, SecretValue...
const tagWords = (tags) => Object.keys(tags).sort().map((k) => tagPair(k, tags[k]));

// One member's tag change in the words of a note: "specIconID NeverSecret -> SecretValue",
// "amount +SecretValue", "name -NeverSecret". Arguments carry "arg " in front.
function memberTagChange(label, name, oldTags, newTags, note = '') {
  const o = new Set(tagWords(oldTags));
  const n = new Set(tagWords(newTags));
  const gone = [...o].filter((x) => !n.has(x));
  const got = [...n].filter((x) => !o.has(x));
  if (gone.length === 0 && got.length === 0) return null;
  const who = `${label === 'args' ? 'arg ' : ''}${name}`;
  let text;
  if (gone.length && got.length) text = `${who} ${gone.join('+')} -> ${got.join('+')}`;
  else if (got.length) text = `${who} +${got.join(' +')}`;
  else text = `${who} -${gone.join(' -')}`;
  return text + note;
}

// Lists compared member by member: tag changes (all of them count as secrecy: the docs put no
// other tag on a member) and signature changes (+name:type, -name, name: type -> type, reordered).
function listChanges(a, b) {
  const tags = [];
  const sig = [];
  for (const label of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const ol = a[label] || [];
    const nl = b[label] || [];
    const om = new Map(ol.map((m) => [m.name, m]));
    const nm = new Map(nl.map((m) => [m.name, m]));
    for (const m of ol) {
      const now = nm.get(m.name);
      if (!now) {
        sig.push(`${label} -${m.name}`);
        const t = memberTagChange(label, m.name, m.tags, {}, ' (removed)');
        if (t && Object.keys(m.tags).length) tags.push(t);
        continue;
      }
      if (m.type !== now.type) sig.push(`${label} ${m.name}: ${m.type} -> ${now.type}`);
      const t = memberTagChange(label, m.name, m.tags, now.tags);
      if (t) tags.push(t);
    }
    for (const m of nl) {
      if (om.has(m.name)) continue;
      sig.push(`${label} +${m.name}:${m.type}`);
      if (Object.keys(m.tags).length) tags.push(memberTagChange(label, m.name, {}, m.tags, ' (new)'));
    }
    if (label !== 'fields') {
      const oc = ol.filter((m) => nm.has(m.name)).map((m) => m.name).join(',');
      const nc = nl.filter((m) => om.has(m.name)).map((m) => m.name).join(',');
      if (oc !== nc) sig.push(`${label} reordered`);
    }
  }
  return { tags, sig };
}

// Enum and constants members: +Name=value, -Name, Name: a -> b.
function memberChanges(a, b) {
  if (!a || !b) return [];
  const out = [];
  const om = new Map(a.map((m) => [m.name, m.value]));
  const nm = new Map(b.map((m) => [m.name, m.value]));
  for (const [k, v] of om) {
    if (!nm.has(k)) out.push(`-${k}`);
    else if (nm.get(k) !== v) out.push(`${k}: ${v} -> ${nm.get(k)}`);
  }
  for (const [k, v] of nm) if (!om.has(k)) out.push(`+${k}=${v}`);
  return out;
}

// One entry seen in both builds: null when nothing the diff tracks moved.
function compare(a, b) {
  const top = topTagChanges(a.tags, b.tags);
  const lists = listChanges(a.lists, b.lists);
  const members = memberChanges(a.members, b.members);
  const tags = [...top.map((t) => t.text), ...lists.tags];
  if (tags.length === 0 && lists.sig.length === 0 && members.length === 0) return null;
  const secrecy = top.some((t) => t.secrecy) || lists.tags.length > 0 || (a.kind === 'predicate' && top.length > 0);
  return { api: b.api, kind: b.kind, snap: b, old: a, tags, sig: lists.sig, members, secrecy };
}

// Does a new entry carry a secrecy or restriction tag (or is it a predicate)? Refusing hidden
// arguments from tainted code (SecretArguments=AllowedWhenUntainted) is what nearly every function
// declares (3,686 of them at 71346): on a new entry it says nothing worth a line.
const BASELINE = (k, v) => k === 'SecretArguments' && v === 'AllowedWhenUntainted';
function carriesSecrecy(s) {
  if (s.kind === 'predicate') return true;
  if (Object.keys(s.tags).some((k) => isSecrecyTag(k) && !BASELINE(k, s.tags[k]))) return true;
  return Object.values(s.lists).some((l) => l.some((m) => Object.keys(m.tags).length > 0));
}

// The whole comparison: { added, removed, changed }, each sorted by api.
function diffIndexes(oldIdx, newIdx) {
  const added = [];
  const removed = [];
  const changed = [];
  for (const [k, s] of newIdx) {
    const o = oldIdx.get(k);
    if (!o) added.push(s);
    else {
      const c = compare(o, s);
      if (c) changed.push(c);
    }
  }
  for (const [k, s] of oldIdx) if (!newIdx.has(k)) removed.push(s);
  const byApi = (x, y) => (x.api < y.api ? -1 : x.api > y.api ? 1 : 0);
  return { added: added.sort(byApi), removed: removed.sort(byApi), changed: changed.sort(byApi) };
}

// One line per changed entry, the way a history row or a report cites it.
function changeText(c) {
  return [...c.tags, ...c.sig, ...c.members].join(', ');
}

// Entries reached through a changed structure or callback type (they take or return it, up to two
// levels) and through a changed or removed predicate (they carry its tag): api -> [why].
function affected(diff, oldIdx, newIdx) {
  const refsOf = (idx) => {
    const refs = new Map();
    for (const s of idx.values()) {
      for (const list of Object.values(s.lists)) {
        for (const m of list) for (const t of m.types) {
          if (!refs.has(t)) refs.set(t, new Set());
          refs.get(t).add(s.api);
        }
      }
    }
    return refs;
  };
  const out = new Map();
  const add = (api, why) => {
    if (!out.has(api)) out.set(api, []);
    if (!out.get(api).includes(why)) out.get(api).push(why);
  };
  const walk = (idx, refs, s, why) => {
    const seen = new Set([s.api]);
    let level = [s.typeName];
    for (let depth = 0; depth < 2 && level.length; depth++) {
      const next = [];
      for (const name of level) {
        for (const api of refs.get(name) || []) {
          if (seen.has(api)) continue;
          seen.add(api);
          add(api, why);
          const via = idx.get(api);
          if (via && (via.kind === 'structure' || via.kind === 'callback')) next.push(via.typeName);
        }
      }
      level = next;
    }
  };
  const newRefs = refsOf(newIdx);
  const oldRefs = refsOf(oldIdx);
  for (const c of diff.changed) {
    if ((c.kind === 'structure' || c.kind === 'callback') && (c.tags.length || c.sig.length)) {
      walk(newIdx, newRefs, c.snap, `${c.api}: ${changeText(c)}`);
    }
    if (c.kind === 'predicate') for (const u of c.snap.users) add(u, `predicate ${c.api}: ${changeText(c)}`);
  }
  for (const s of diff.removed) {
    if (s.kind === 'structure' || s.kind === 'callback') walk(oldIdx, oldRefs, s, `${s.api} removed`);
    if (s.kind === 'predicate') for (const u of s.users) add(u, `predicate ${s.api} removed`);
  }
  return out;
}

// Counts for a summary line.
function summary(diff) {
  const secrecyChanged = diff.changed.filter((c) => c.secrecy);
  return {
    added: diff.added.length,
    removed: diff.removed.length,
    changed: diff.changed.length,
    secrecy: secrecyChanged.length,
    addedWithSecrecy: diff.added.filter((s) => s.kind !== 'predicate' && carriesSecrecy(s)).length,
    signatures: diff.changed.filter((c) => c.sig.length).length,
    members: diff.changed.filter((c) => c.members.length).length,
    predicates: diff.added.filter((s) => s.kind === 'predicate').length + diff.removed.filter((s) => s.kind === 'predicate').length +
      diff.changed.filter((c) => c.kind === 'predicate').length,
  };
}

module.exports = {
  NEUTRAL, snapshot, indexOf, diffIndexes, compare, changeText, affected, summary, carriesSecrecy, isSecrecyTag,
};
