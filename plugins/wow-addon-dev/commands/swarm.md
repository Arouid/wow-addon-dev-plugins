---
description: "Build or change a WoW addon feature with four agents: a Prober that checks every API against the targeted client's UI source and drafts in-game probes, a Coder that writes the Lua from the Prober's report, a Tester that runs the checks, the headless tests and the API-trap review (five fix loops at most), and an Adversarial Researcher that is called automatically, at any step, as soon as an agent finds it can't do something because a value is secret: it comes back with plain signals and engine-side displays, and the Coder builds the ones that survive. Ends with a checklist of what a person must try in game."
argument-hint: "<what to build or change> [in <addon>]"
---

# Four agents, one feature

You are the conductor. You don't write the implementation: you brief each agent, wait for its
result, check it, and hand the next agent what it needs. Prober, Coder and Tester run in this order
and are not merged; the Adversarial Researcher is an escalation that any of them can set off (see
"A secret is a hand-off" below). The user's request: $ARGUMENTS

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
- **A secret is a hand-off, not a stop.** An agent that finds it can't do something because a value
  is secret, throws under a restriction or comes back nil does not cut the feature, fake a value or
  quietly write around it. It reports the gap to the conductor in four lines (the call, the unit,
  the context, how it fails, and what the feature needed from it), then carries on with whatever
  doesn't depend on it.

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

## 4. Adversarial Researcher (automatic escalation)

You start the `adversarial-researcher` agent yourself, without asking the user and without waiting
for the end, each time one of these happens:

- the Prober's report marks a value the feature needs as secret, throwing or nil under a
  restriction;
- the Coder or the Tester reports a gap under the hand-off rule above;
- a probe result or a player's report shows a read that was expected plain coming back hidden.

Give it the gap as reported, the feature's real question (a yes or no, an order, a moment, a bar:
rarely the number), and the Prober's report. Several gaps can go to several researchers at once.

What comes back is a list of ideas, each with a status, a derivation, a failure case and a probe,
logged in `docs/research/workaround-log.md`. Sort them before the Coder sees any:

- **Survives**: inside the agent's hard limits, and every call it needs was found in the UI source
  (status `declared` or better). Hand it to the Coder, who builds it with its probe, guarded so
  that a refusal in game falls back to "unknown" and never to a wrong answer. It stays labelled
  unverified, and off by default where the addon has a switch, until a probe has measured it in
  game.
- **Waits**: status `idea`, or it needs a measurement before anyone can tell how to build it. It
  stays in the log with its probe, and goes on the in-game checklist.
- **Borderline**: it leans on a gap in the secrecy mechanism itself, or gives an edge over other
  players. It goes to the user as a decision, not to the Coder.
- **Dropped**: it crosses a hard limit. Say which one.

If nothing survives, the feature is cut back to what the client allows, and the report says which
gap stopped it and what was tried.

## Conductor: finish

1. Review the diff yourself against the Prober's report.
2. Write the in-game checklist (the `human-verification` skill of `dev-workflow-core` gives the format,
   when that plugin is installed): for each probe and each thing no
   headless test can show, the gesture, what should be seen, and what each outcome changes. Record
   nothing in `docs/verified-in-game.md` until a person has seen it.
3. New facts read in the source go to the skills and the workspace's "New Discoveries", each with
   its build, date and "not seen in game yet" where that is the case.
4. Report: what was built, what passed, what was not tried in game.
