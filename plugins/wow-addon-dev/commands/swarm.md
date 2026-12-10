---
description: "Build or change a WoW addon feature with four agents in sequence: a Prober that checks every API against the targeted client's UI source and drafts in-game probes, a Coder that writes the Lua from the Prober's report, a Tester that runs the checks, the headless tests and the API-trap review (five fix loops at most), and an Adversarial Researcher that looks for plain signals wherever a value came back secret. Ends with a checklist of what a person must try in game."
argument-hint: "<what to build or change> [in <addon>]"
---

# Four agents, one feature

You are the conductor. You don't write the implementation: you brief each agent, wait for its
result, check it, and hand the next agent what it needs. Run the roles in this order and don't
merge them. The user's request: $ARGUMENTS

Before anything else, read the workspace's `CLAUDE.md` and `addons.json` (which addon, which
client), and load the `wow-forever-api` and `forever-techniques` skills when the target is Forever.
If the request doesn't say what the feature should do, ask once, then go.

A brief given to an agent is all it knows. Each one names: the target client and addon, the files
to read (paths, not summaries), what is already settled, the exact output wanted, and the rules
below.

## Rules every agent gets

- The client is the judge, memory is a guess. An API is used only after it was found in the UI
  source of the targeted client (`Documentation/wow-ui-source-<branch>/`, `Camelot/` folders first
  on Forever). Found: it exists. Not found: nothing is proven, and the question goes to a probe.
- Read, then test `issecretvalue(v)` before any comparison, arithmetic, truth test, table key,
  string method or save. A secret is an absent value. A nil read under a restriction is "unknown",
  never "absent".
- An unknown event, script type or template throws. Ask first (`C_EventUtils.IsEventValid`,
  `HasScript`, `C_XMLUtil.GetTemplateInfo`) and take a registration's truth from
  `IsEventRegistered`, not from `pcall`. Never register an event tagged `HasRestrictions`.
- `pcall` goes around one risky call, never around a block.
- No automation of play, no protected call from addon code in combat, nothing that goes around a
  restriction.

## 1. Prober (read-only)

Use the `wow-api-lookup` agent for single lookups, a general agent with the same method for a long
list. It returns a JSON report: for each API the feature needs, where it is documented and used
(`path:line`), its signature, its restriction tags quoted as written, how it fails (throws, nil,
secret), what the skills already measured (with dates), and, for anything only the game can
settle, a read-only probe in the workspace's probe style. Wait for the report. If it shows the
feature can't be built as asked, say so to the user before going on.

## 2. Coder

Writes the Lua from the Prober's report and nothing else: an API that isn't in the report is not
called. A new addon starts from `/wow-addon-dev:new-addon`. Functions whose several results are
kept return a table. Every string shown to the player goes through the locale table. The probes
from the report go in with the feature, behind the addon's probe command.

## 3. Tester

Writes or extends `tests/test_<Addon>.lua` (stub what the code calls, lock down contracts such as
"a secret name means no name"), then runs `/wow-addon-dev:check` and the `api-gotcha-reviewer`
agent on the diff. On a failure it finds the cause, fixes the code, and re-runs what failed. Five
fix loops at most; after the fifth it stops and reports the exact blocker. A `[SKIP]` is not a
pass, and no test is weakened, skipped or deleted to get green.

## 4. Adversarial Researcher

Runs the `adversarial-researcher` agent on every value the Prober's report or a probe marked
secret, throwing or nil-under-restriction. It looks for a sanctioned way to show the value or a
plain signal that answers the feature's real question, writes the probe that would prove it, and
logs each idea with its status in `docs/research/workaround-log.md`. Nothing it proposes ships
before a probe measured it in game.

## Conductor: finish

1. Review the diff yourself against the Prober's report.
2. Write the in-game checklist (the `human-verification` skill of `dev-workflow-core` gives the format,
   when that plugin is installed): for each probe and each thing no
   headless test can show, the gesture, what should be seen, and what each outcome changes. Record
   nothing in `docs/verified-in-game.md` until a person has seen it.
3. New facts read in the source go to the skills and the workspace's "New Discoveries", each with
   its build, date and "not seen in game yet" where that is the case.
4. Report: what was built, what passed, what was not tried in game.
