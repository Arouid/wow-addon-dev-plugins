---
description: "Build or change a WoW addon feature with four agents: a Prober that checks every API against the targeted client's UI source and drafts in-game probes, a Coder that writes the Lua from the Prober's report, a Tester that runs the checks, the headless tests and the API-trap review (five fix loops at most), and an Adversarial Researcher that is called only when an agent is about to give up on or cut a feature because a value is secret (not on every routine secret or nil check): it comes back with plain signals and engine-side displays, and the Coder builds the ones that survive. Local policies (PvP scope, display features built on runtime leak or boundary findings, approved exceptions) come from the workspace's CLAUDE.md. Ends with a checklist of what a person must try in game."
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

The workspace's `CLAUDE.md` wins over this command's defaults wherever it sets a local policy: what
is in scope in PvP, whether display features may be built on runtime leak or boundary findings, and
any exception it approves by name (a helper, a read-back, a probe). Hand those rules to every agent
with its brief, and don't ask the user again about something `CLAUDE.md` already settles. Where it
says nothing, the defaults below hold.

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
  `IsEventRegistered`, not from `pcall`. Never register a restricted event: neither one tagged
  `HasRestrictions` nor one tagged `RequireNPERestricted` (such as `TUTORIAL_COMBAT_EVENT`).
- Never call `C_EquipmentSet.GetItemLocations` (reported to crash the client for some sets; read a
  set with `GetItemIDs`).
- `pcall` goes around one risky call, never around a block.
- No automation of play, no protected call from addon code in combat, nothing that goes around a
  restriction.
- Where the workspace's `CLAUDE.md` allows display features built on runtime leak or boundary
  findings, or in PvP, inside its hard limits, build them: the feature checks the kind
  (`issecretvalue` / `canaccessvalue`) on every read and falls back to "unknown" when a later build
  hides the value again. An exception `CLAUDE.md` approves by name is used as named, and nowhere
  else.
- **A secret is a hand-off, not a stop.** A routine guard is not a gap: a read checked by kind that
  falls back to "unknown" while the feature still does its job needs nobody. When an agent is about
  to give up on or cut a feature, or part of one, because a value it needs is secret, throws under a
  restriction or comes back nil, it doesn't cut it, fake a value or quietly write around it. It
  reports the gap to the conductor in four lines (the call and unit, the context, how it fails, what
  the feature needed from it), then carries on with whatever doesn't depend on it.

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
kept return a table. When the addon's entry in `addons.json` has a `locale` block, every string
shown to the player goes through the locale table; without one, write the strings as the addon
already does and don't add locale files or language overlays it doesn't have. The probes from the
report go in with the feature, behind the addon's probe command.

## 3. Tester

Writes or extends `tests/test_<Addon>.lua` (stub what the code calls, lock down contracts such as
"a secret name means no name"), then runs `/wow-addon-dev:check` and the `api-gotcha-reviewer`
agent on the diff. On a failure it finds the cause, fixes the code, and re-runs what failed. Five
fix loops at most; after the fifth it stops and reports the exact blocker. A `[SKIP]` is not a
pass, and no test is weakened, skipped or deleted to get green.

## 4. Adversarial Researcher (escalation before a cut)

The `adversarial-researcher` agent is an escalation, not a routine step. You start it yourself,
without asking the user and without waiting for the end, only when an agent is about to give up on
or cut a feature, or part of one, because of a secret:

- the Prober's report shows that a value the feature can't do without is secret, throwing or nil
  under a restriction, and nothing in the report already carries it;
- the Coder or the Tester reports a gap under the hand-off rule above;
- a probe result or a player's report shows a read the feature relies on coming back hidden, so
  the feature would have to go.

Routine secret or nil checks don't call it: a read that is guarded by kind and falls back to
"unknown", with the feature still doing its job, is the normal case.

Give it the gap as reported, the feature's real question (a yes or no, an order, a moment, a bar:
rarely the number), and the Prober's report. Several gaps can go to several researchers at once.

What comes back is a list of ideas, each with a status, a derivation, a failure case and a probe,
logged in `docs/research/workaround-log.md`. Sort them before the Coder sees any:

- **Survives**: inside the hard limits (the agent's and the workspace's `CLAUDE.md`), and every
  call it needs was found in the UI source (status `declared` or better). Hand it to the Coder, who
  builds it with its probe, guarded so that a refusal in game falls back to "unknown" and never to
  a wrong answer. It stays labelled unverified, and off by default where the addon has a switch,
  until a probe has measured it in game.
- **Waits**: status `idea`, or it needs a measurement before anyone can tell how to build it. It
  stays in the log with its probe, and goes on the in-game checklist.
- **Borderline**: only what the workspace's `CLAUDE.md` leaves open. Where it allows display
  features on runtime leak or boundary findings, or in PvP, inside its hard limits, such an idea is
  sorted as Survives or Waits like any other, with a kind check on every read, a fallback for when
  a build hides the value again, and a bug report note; an exception it approves by name is used as
  named. Where `CLAUDE.md` says nothing about them, an idea that leans on a gap in the secrecy
  mechanism itself, or gives an edge over other players, goes to the user as a decision, not to the
  Coder. Never ask again about what `CLAUDE.md` already allows.
- **Dropped**: it crosses a hard limit. Say which one.

If nothing survives, the feature is cut back to what the client allows, and the report says which
gap stopped it and what was tried.

## Conductor: finish

1. Review the diff yourself against the Prober's report.
2. Write the in-game checklist (the `human-verification` skill of `dev-workflow-core` gives the format,
   when that plugin is installed): for each probe and each thing no
   headless test can show, the gesture, what should be seen, and what each outcome changes. Record
   nothing in `docs/verified-in-game.md` until a person has seen it.
3. New facts read in the source go to the skills and to the workspace's research notes
   (`docs/research/knowledge.md`, or the file its `CLAUDE.md` names), each with its build, date and
   "not seen in game yet" where that is the case.
4. Report: what was built, what passed, what was not tried in game.
