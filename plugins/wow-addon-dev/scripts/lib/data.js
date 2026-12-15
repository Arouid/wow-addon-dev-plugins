'use strict';
// The data files under scripts/data/ that the checks read: one JSON object per file, keyed by
// flavor ("forever", "retail"...), each flavor a table of name -> entry, plus a "_comment". A new
// fact for a new build goes into these files, not into the checks' code.
//   measured-globals.json  names the engine defines that the UI source never mentions (api check)
//   banned-apis.json       events an addon must never register, functions it must never call (api check)
//   measured-secrets.json  results measured secret that the docs don't tag, arguments that refuse nil (secret check)

const fs = require('fs');
const path = require('path');

const DIR = path.join(__dirname, '..', 'data');
const cache = new Map();

function readData(file) {
  if (!cache.has(file)) {
    let all = {};
    try {
      all = JSON.parse(fs.readFileSync(path.join(DIR, file), 'utf8'));
    } catch {
      // a missing or unreadable file adds nothing
    }
    cache.set(file, all && typeof all === 'object' ? all : {});
  }
  return cache.get(file);
}

// The entries of one flavor, as [name, entry] pairs (entries that aren't objects are left out).
function flavorEntries(file, flavor) {
  const block = readData(file)[flavor];
  if (!block || typeof block !== 'object') return [];
  return Object.entries(block).filter(([name, e]) => !name.startsWith('_') && e && typeof e === 'object');
}

// "measured on 1.60.1.71346, 2026-12-12": how an entry was established, for a check's message.
const provenance = (e) => [e.evidence, e.build && `on ${e.build}`, e.date].filter(Boolean).join(' ').replace(/ (\d{4}-)/, ', $1');

module.exports = { readData, flavorEntries, provenance, DATA_DIR: DIR };
