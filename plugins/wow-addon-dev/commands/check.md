---
description: "Run the addon checks on the workspace: Lua 5.1 syntax (as the game parses it), .toc files (BOM, same Lua files in every .toc), file and function size, missing translations, Blizzard names that aren't in the UI source of the targeted client, operations on possibly secret values, writes into Blizzard's tables, an addon waiting for the end of a fight outside its helper (opt-in), and the headless tests in tests/. With --negative, proves the checks themselves by planting one break per check. With no argument, checks every addon marked active in addons.json."
argument-hint: "[addon ...] [--only syntax,toc,size,locale,api,secret,taint,combat,cvar,internal,tests] [--negative]"
allowed-tools: Bash(node:*)
---

# Check the workspace's addons

Run, from the workspace folder (the one holding `addons.json`):

```
node "${CLAUDE_PLUGIN_ROOT}/scripts/check.js" $ARGUMENTS
```

Then:

1. If it stops before checking anything (exit code 1 with a single message), relay that message
   and what to do about it. The usual ones: no `addons.json` (run `/wow-addon-dev:init`), or no
   Lua 5.1 found (the message says where to get Elune and where to unzip it).
2. Otherwise give the verdict first: all passed, or which checks failed on which addon.
3. For each failure, read the lines under it and fix the cause when the fix is clear and inside
   the addon's code: a syntax error, a .toc line. A missing translation only warns and
   never blocks (`"missing": "fail"` in the addon's `locale` block makes it block). For a size failure, say
   which function or file is over and propose how to split it before doing it. Never edit
   `addons.json` to make a check pass (raising a limit, turning `tocParity` off, adding to
   `untranslated`) without the user's go: that hides the problem instead of fixing it.
4. For an `api` failure, don't trust the line or dismiss it: look the name up with the
   `wow-researcher` agent (lookup mode, or in the clone yourself). A typo or another client's API gets fixed in
   the code. A name only in a `Blizzard_Deprecated` shim gets replaced by what the shim calls. A
   name you can't find anywhere may still exist in the engine: ask the user to `/dump` it in game,
   and add it to `"api": { "known": [...] }` only once it is confirmed there.
   An `[API?]` line doesn't fail the check: it is a global function the source never mentions.
   Relay it with the `/dump` to run; once the user has seen it in game, add it to
   `scripts/data/measured-globals.json` of the plugin (build, date, how) or to the addon's `known`.
   The check prints a second way to settle it: a clone of the lists the client itself dumped
   (`Documentation/BlizzardInterfaceResources-<branch>`). With them, a name the engine defines is
   found, and when the lists are from the same build as the UI source an unlisted global fails
   instead of asking. Cloning is a download: offer it, don't do it unasked.
   An `[API]` line that says `banned by banned-apis.json` or `the generated docs tag it
   HasRestrictions` is a use the client refuses or crashes on, not a missing name: remove the
   registration or the call (the line gives the reason, and for a banned function what to call
   instead). It fails even without a UI source clone. Only a deliberate use, such as a probe that
   checks the refusal, goes under `"api": { "known": [...] }`, with the user's go.
5. A `secret` or `taint` line is a place to look at, not a verdict. Read the code around it: for
   `secret`, can that value be secret where this runs (the tag in the line says when), and is it
   tested or handed to a widget that accepts secrets; for `taint`, does the write land on
   something Blizzard's secure code reads. Fix real ones; list a deliberate one under that check's
   `"known"` only with the user's go. A `secret` line tagged `("secret.sources" in addons.json)`
   comes from a helper the workspace declared: the same question, about that helper's result.
   A line tagged `(measured-secrets.json, ...)` comes from a fact measured in game that the docs
   don't state: a result measured secret (`d:IsZero()` in a fight) or an argument that throws on
   `nil` (`SetAlphaFromBoolean(nil)`). Hand the result to a widget or test it first; pass a real
   value. A `[NOTE] measured-secrets.json: ... safe to prune` line fails nothing: the docs of this
   build now tag that entry, so the plugin's data file can drop it.
   A `combat` line names a place that registers `PLAYER_REGEN_ENABLED` itself in an addon that
   opted into one helper for the end of a fight: move that work into the helper the line names, or
   add the file to `"combat": { "allow": [...] }` with the user's go. `[SKIP] combat ... not
   configured` is the normal state of an addon that never opted in: mention it once, don't push it.
   A `cvar` line names a place that changes a game option while the game runs in an addon that
   opted in: move the change to `PLAYER_LOGOUT` (it then applies at the next login or `/reload`)
   or into the addon's own helper, or add the file to `"cvar": { "allow": [...] }` with the user's
   go. `[SKIP] cvar ... not configured` is normal too.
   An `internal` line names a place that reads Blizzard's own frames or tables (a field, a getter,
   a key, a walk with `pairs`, a hook's arguments) in an addon that opted in: prefer a documented
   API or an event's payload; if the read stays, the user decides, and only then does an entry go
   under `"internal": { "allow": [...] }` with a verdict, the date and who decided. An
   `[INTERNAL stale]` line is an entry that matches nothing any more: remove it. `[SKIP] internal
   ... not configured` is normal too.
6. After fixing, run the same command again and report the new verdict.

With `--negative`, the report is about the checks, not the addons: `[CAUGHT]` lines are the
expected outcome, an `[ESCAPED]` line means that check passes on broken code (say which one and
why, usually a setting in `addons.json` that blinds it), and `[UNPROVEN]` means the check was
skipped. It refuses to start from a red run: fix the normal run first.

A `[SKIP]` is not a pass. `api ... no UI source` gives the `git clone` command that turns it on. `locale ... not configured` means that addon's translations are not
checked at all; the `wow-addon-dev:workspace` skill shows the `locale` block that turns it on.
