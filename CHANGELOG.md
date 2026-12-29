# Changelog

Each plugin's `version` in `plugins/<plugin>/.claude-plugin/plugin.json` goes up with every
release: Claude Code files an installed plugin by its version, so an update that keeps the same
number may never reach people who already installed it.

## wow-addon-dev 0.5.60 - 2026-12-29

Three notes from a study of a public Forever addon:

- `forever-techniques` (secure buttons): a weapon oil or stone in one click with `target-slot`.
- `wow-forever-api` `taint-and-protected-frames.md`: a keybinding row built on an addon's own
  settings page taints the Keybindings page in combat; `Settings.OpenToCategory` is restricted
  on 71619.
- `wow-forever-api` `missing-apis-and-guards.md`: the 3rd argument of `UnitHealthPercent` and
  `UnitPowerPercent` means different things.

## wow-addon-dev 0.5.59 - 2026-12-28

Three research agents become one, `wow-researcher`, with three modes:

- `lookup` (the default) is the old `wow-api-lookup`: same method, same output, writes nothing, Sonnet.
- `api-study` is the old `api-researcher`, and `addon-study` the old `addon-researcher`. Their
  procedures move word for word to `research/api-study.md` and `research/addon-study.md`, which the
  agent reads only in that mode. A lookup no longer loads them, and it no longer preloads
  `forever-techniques`: a study mode loads it with `Skill`.
- The agent list a session carries goes from three long descriptions to one. `api-study` and `study`
  name the mode and pass the session's model, because the agent's own default (Sonnet) is sized
  for lookups. `check`, `swarm`, the `workspace` skill, the scripts' comments and this README use
  the new name.

## wow-addon-dev 0.5.58 - 2026-12-27

- `api-gotcha-reviewer`: in a PR review, the description and commit messages are claims to check
  against the diff; a claim the code doesn't back is reported.

## wow-addon-dev 0.5.57 - 2026-12-25 (Finess's copy)

Skills that cost less to load, and a test that keeps them that way:

- `forever-techniques`: `SKILL.md` goes from 644 lines to 371. Sections 0 to 5 stay as the core. The
  dated study notes (sections 6 to 20) move, under the same numbers, to
  `references/study-notes.md`, behind an index that says which one to open. What we measured in game
  (was section 17) now leads the file. The five corrections that sat at the end of section 16 are
  applied in the lines they correct (the identity gate's line range, the nameplate range, threat
  through `"target"` only, stack counts, the pandemic edge). The three researcher agents preload
  this skill, so each starts about 22,000 characters lighter.
- Every skill description opens with when to use it and fits in 400 characters, so a cut listing
  still shows the trigger. The `swarm`, `study` and `api-study` descriptions open with their size
  rule (a swarm only for a feature that splits into independent parts; the studies only when asked).
- New test `tests/skills-lint.test.js`: a description that is too long or does not open with its
  trigger, a `SKILL.md` over 500 lines, a `references/` file that is named but missing, and a
  private name in any file of this repository all fail the suite. The private names are held as
  hashes, so the list itself gives nothing away. Four lines that carried such a name are reworded.
- One wording for two facts: the `adversarial-researcher` status ladder uses the five evidence tags
  (`unverified` in place of `idea`, plus `seen`), and the banned equipment-set call names the same
  replacements in `banned-apis.json` and `swarm` as in `wow-forever-api`.

## wow-addon-dev 0.5.56 - 2026-12-25 (Finess's copy)

- Missing translations warn, they no longer fail the `locale` check. A `L["..."]` an overlay lacks
  (`[MISSING]`) and overlays that don't hold the same keys (`[PARITY]`) are counted in the summary,
  `N missing translation(s) (warning only)`, and not listed. Players still read the key, in the
  language it's written in. A translated string whose `%s`/`%d` don't match the key's still fails,
  since `string.format` would error in game, and so does a locale file that doesn't load.
- `"missing": "fail"` in an addon's `locale` block brings the old behaviour back: each missing
  translation is listed with where it's used, and fails. Any other value is refused.
- `--negative` proves the `locale` check on a `%s` dropped from an overlay string by default, and on a
  missing translation when `"missing": "fail"` is set.

## wow-addon-dev 0.5.54 - 2026-12-16 (Finess's copy)

- `api-gotcha-reviewer` runs on `sonnet` again (was `opus` since 0.5.51): a diff against a checklist
  is quick work, and a deep secret or taint question can still be put to a stronger model directly.
  New "Speed & Scope Budget" section: review only the changed hunks, open only the reference file a
  trap in the diff calls for, stop after 8-10 tool calls, and answer `ready` in a few lines when
  nothing matches. The aim is 1-2 minutes per PR instead of 15 or more.

## wow-addon-dev 0.5.53 - 2026-12-15 (Finess's copy)

Checks driven by data files, a branch watch for patch-diff, and dated facts:

- New data files next to `scripts/data/measured-globals.json`, same layout (a `_comment`, one block
  per flavor, each entry with build, date, evidence tag and reason). A new fact on a new build is a
  line there, never a change to the checks' code:
  - `banned-apis.json`: events never to register, functions never to call. Forever:
    `TUTORIAL_COMBAT_EVENT` (`RequireNPERestricted`) and `C_EquipmentSet.GetItemLocations`
    (reported to crash the client for some saved sets).
  - `measured-secrets.json`: what the docs don't say. Forever: `IsZero` and `HasExpired` on a
    duration object (measured secret booleans in a fight), `SetAlphaFromBoolean` (throws on a nil
    first argument).
- `api` check: fails on the registration of an event the generated docs tag `HasRestrictions` or
  that `banned-apis.json` bans, through any `Register...Event` call (wrappers and event tables
  included, `Unregister` left alone), and on a use of a banned function, with the reason. Fails on
  those even without a UI source clone. A deliberate use goes under `"api": { "known": [...] }`.
  The cached index format moves to 6 (rebuilt once).
- `secret` check: follows `obj:IsZero()` / `obj:HasExpired()` whatever `obj` is (a local, a field,
  a call's result), fails a literal `nil` or a missing first argument to `SetAlphaFromBoolean`, and
  leaves alone a file's own methods of those names. Prints a non-failing `[NOTE] measured-secrets.json:
  <name> is now tagged in Blizzard docs — safe to prune` once a build's docs tag an entry
  (`SecretReturns`, `SecretWhen...`, `SecretIn...`). A value right after `and` / `or` is no longer
  taken as tested (`local up = ok and Fn()` hands `Fn()`'s result back untested); `if ok and Fn()
  then` still is.
- `--negative` plants every entry of both files for the addon's flavor, plus one event the docs tag
  `HasRestrictions`, and each must be named in the report. One `[UNPROVEN]` row per skipped check.
- `patch-diff --watch-branch <other>` (`ptr`, `ptr2`, `live`...): the live branch's generated API
  docs against any other branch Gethe mirrors, marking nothing: names your addons use that it
  changed or doesn't document, secrecy and argument-tag changes on names both document, and the tag
  names and values the other branch uses that yours has nowhere (Retail 12.2's `Quantity` tags and
  `AllowedWhenTaintedIfTagged` show there). The code search it shares with `api-study --diff` moved
  to `scripts/lib/codesearch.js`.
- `wow-forever-api` references, dated, in our own words: `InCombatLockdown()` still false inside a
  `PLAYER_REGEN_DISABLED` handler; Smart Navigation's `CreateFrame` post-hook and frames created
  inside an open Blizzard window; the cache of `CVarCallbackRegistry` written from tainted code on
  a mid-session `SetCVar`; `IsZero` / `HasExpired` secret in a fight; `SetAlphaFromBoolean(nil)`
  throws; `TruncateWhenZero(0.5)` gives one character; engine aura buttons stay 0 by 0 unless sized
  in `initializeFrame`; the eight restricted events; `GetItemLocations` and what to call instead.

## wow-addon-dev 0.5.52 - 2026-12-15 (Finess's copy)

The commands and skills defer to the workspace's `CLAUDE.md` instead of overruling it. 0.5.51 is
the number of a separate change (`api-gotcha-reviewer` on `opus`).

- `swarm`: the workspace's `CLAUDE.md` sets PvP scope, whether display features may be built on
  runtime leak or boundary findings (a kind check on every read, a fallback when a build hides the
  value again) and any exception it approves by name; its agents get those rules with their brief.
  The adversarial researcher is called only when an agent is about to give up on or cut a feature
  because of a secret, not on every routine secret or nil check. Borderline now means what
  `CLAUDE.md` leaves open. Never register a `RequireNPERestricted` event (such as
  `TUTORIAL_COMBAT_EVENT`) either, and never call `C_EquipmentSet.GetItemLocations`. The locale
  table is required only when the addon's `addons.json` entry has a `locale` block. New facts go to
  `docs/research/knowledge.md` (the old "New Discoveries" pointed nowhere).
- `api-study`: leak, boundary and PvP items are candidates where `CLAUDE.md` allows building on
  them; only what it leaves open goes to the person as a decision.
- `study`: license and AI-use notices are handled as `CLAUDE.md` says; proposed skill edits stay in
  our own words. The adversarial researcher joins only when asked or when a gap blocks a feature.
- `forever-techniques`: the status table uses the five evidence tags (measured, seen, declared,
  reported, unverified), with broken and partly as outcome labels. Widget read-backs and PvP scope
  defer to `CLAUDE.md`'s approved exceptions. The fixed list of addons never to read is replaced by
  a note that third-party reading follows `CLAUDE.md` (here and in `references/addon-lessons.md`).
- `wow-forever-api` and `link`: Forever's game folder is `_forever_` (`_classic_beta_` was the
  beta's).
- `plugin.json`: homepage and repository point to `Arouid/wow-addon-dev-plugins`; the `study`,
  `api-study`, `swarm` and `addon-researcher` sentences match the above. License and credit to
  Wafhien unchanged.
- `init` adds the marketplace from `Arouid/wow-addon-dev-plugins` (was the repository's old name),
  and the README's install lines use that repository and the `finess-wow-addons` marketplace name.

## dev-workflow-core 2.0.2 - 2026-12-15 (Finess's copy)

- `setup-project` no longer hard-codes the marketplace name: it reads it from the project's
  `.claude/settings.json` and writes `"dev-workflow-core@<marketplace-name>": true` with the real
  name.
- `plugin.json`: homepage and repository point to `Arouid/wow-addon-dev-plugins`. License and
  credit to Wafhien unchanged.

## wow-addon-dev 0.5.51 - 2026-12-15

- `api-gotcha-reviewer` runs on `opus` (was `sonnet`). It is the last check before a PR and covers
  secret values and taint; it runs about once per PR, so the stronger model costs little.

## wow-addon-dev 0.5.50 - 2026-12-15 (Finess's copy)

Five agents rewritten by Finess, same jobs:

- `wow-api-lookup` runs on `sonnet` (was `haiku`), so traces across several files, secrecy tags and
  PTR differences don't miss tags. It now quotes every secrecy and restriction tag as written
  (or says "untagged, unknown, not plain"), cites the build from `version.txt`, and reports PTR
  drift when a PTR clone is there.
- `api-gotcha-reviewer` gains a second mode, a trap audit of a studied addon's patterns before we
  adopt them, and more traps in its table: `DurationObject:IsZero()`/`HasExpired()` in a Lua `if`,
  `SetAlphaFromBoolean(nil)`, `TUTORIAL_COMBAT_EVENT`, `InCombatLockdown()` inside
  `PLAYER_REGEN_DISABLED`, frames parented to an open Blizzard window, engine aura containers,
  `C_EquipmentSet.GetItemLocations`.
- `addon-researcher` gains a targeted mode for one addon (answers its caller instead of a sweep
  report), sorts findings as guard, sink, read-back, taint or perf, and the run report gets a table
  of other addons' decoding.
- `api-researcher` and `adversarial-researcher` defer to the workspace's `CLAUDE.md` on leaks,
  boundary findings and PvP, and check a PTR clone for incoming tags when one exists. The
  adversarial researcher adds heal-prediction calculators and twin-bar crossfades to its routes and
  patch risk to every log entry. `api-researcher` now carries the 0.5.49 line on other addons'
  decoding too (in place of #29).

## dev-workflow-core 2.0.1 - 2026-12-15 (Finess's copy)

- `docs-consistency-auditor` and `spec-updater` rewritten by Finess. The auditor also looks for a
  rule changed in one file but not in its copies (handoffs, agents, skills) and for tag sets or
  log timestamps that disagree. The spec updater also sweeps command cheat sheets, agent and skill
  definitions (frontmatter too) and tests that hold a doc equal to the code.

## wow-addon-dev 0.5.49 - 2026-12-15 (Finess's copy)

- `addon-researcher` and `adversarial-researcher`: when an addon they read turns a hidden value into a
  readable one, they write down exactly what it does and where (`file:line`, the calls, what comes out
  readable), with no hedging and nothing left out. Writing it down changes nothing in what they may
  propose: the workspace's own rules still decide that.

## wow-addon-dev 0.5.48 - 2026-12-14 (Finess's copy)

- `check`: a new opt-in check, `internal`. In an addon that turned it on (`"internal": { "allow":
  [] }` in `addons.json`), every read of Blizzard's own frames and tables is listed: a field, a key
  or a getter on a frame or table Blizzard's Lua or XML defines, reached by name, through `_G`, a
  local copy, a helper handed the object and a field name, or a global picked at run time; the same
  on a frame an API hands over (nameplates, `EnumerateFrames`, `GetMouseFoci`); a walk with
  `pairs`; a hook on Blizzard's code whose function uses what it is handed. A read that stays is
  recorded in `allow` with a verdict (`layout`, `api`, `probe`, `review`, `grey`), the date and who
  decided; `grey` only in the files named under `greyFiles`; an entry that matches nothing any more
  fails the check. `--negative` plants a field read off `WorldFrame` for it. Workspace skill,
  check command and README say how to set it up.
- `check`: the check name column is one character wider, for `internal`.

## wow-addon-dev 0.5.47 - 2026-12-14 (Finess's copy)

- `wow-forever-api`: how to keep a live list of the client's globals honest (who set each one, closed
  namespaces, walking over several frames) and why the in-game copy of the API docs adds nothing to
  the UI source export; `UnitAura`, `UnitBuff`, `UnitDebuff`, the bare `GetSpellCooldown` and spell
  61304 are absent from Forever's Blizzard code (build 71346, read in the source, not seen in game).
- `forever-techniques`: 23 of the 27 `C_Secrets` predicates take required arguments; a snapshot that
  calls them empty keeps nothing worth having.

## wow-addon-dev 0.5.46 - 2026-12-13 (Finess's copy)

- `scripts/api-study.js diff --from <build|commit|folder> --to <build|commit|folder>`: the generated
  API docs of two builds compared tag by tag. A tag gained, lost or given a new value, and in an
  argument, return, payload or field list the member and its tag (`specIconID NeverSecret ->
  SecretValue`); signatures, enum and constants members, predicates. Builds come from the clone's
  git history (a build number finds its commit by Gethe's commit subject; a blobless clone fetches
  what a commit needs in one request), from `--trees <folder>/<build>`, or from a folder. The report
  lists first the ledger's measured entries whose entry changed, directly or through a structure
  they hand back (probe them again), then the changed entries the addons call (a namespace kept in
  a local is found too), then every secrecy or restriction tag that moved. Without `--from`, it
  starts at the build the ledger was last indexed on; `--fetch` fetches the branch; `--json`.
- `scripts/api-study.js history`: `docs/research/apis-history.tsv`, one row per documented entry
  with the build it appeared in, each build that changed it and what changed, and the build it went
  away in; a `#builds` row lists the builds read. It carries on from the newest build it holds, so
  only the rows that moved change. `show`, `plan` and `status` print from it when it exists, `show`
  with the history of the structures an entry hands back.
- The docs parser reads the doc tables that have no `Name` (233 of 644 files at Forever 71346):
  the predicates (kind `predicate`, a new family, each with the entries that carry it) and the
  shared structures such as `SpellCooldownInfo`. Existing ledger keys are unchanged.
- A tag holding a list of records prints its content (`ChecksForbiddenAspects=self:AddAnimations`),
  not `[object Object]`.
- `patch-diff`: predicates are diffed, and a changed list names the member and the tag that moved.
  `--next` warns when the test-realm branch mirrors another product than a test realm of the live
  one, as `forever_ptr` has since 2026-12-03 (Forever's old beta product): it previews nothing.
- `wow-forever-api`: `C_Navigation.GetDistance` (not `C_InGameNavigation`); the pet's move-to order
  (70707), the deserialize size limit (70959) and `Enum.ViewRaidSize.Twenty` (71346); 4 of 17 builds
  moved a secrecy tag; a new section on watching for a client build (which sources carry the
  secrecy tags). `forever-techniques`: the damage meter's `specIconID` is `SecretValue` since 70707.

## wow-addon-dev 0.5.45 - 2026-12-12 (Finess's copy)

- New command `/wow-addon-dev:api-study` and agent `api-researcher`: a study of the client's API
  surface itself, slice by slice, paired with the `adversarial-researcher`. A survey pass reads a
  slice of entries with their neighbours and Blizzard's calls and writes a brief; the adversarial
  pass asks what the engine can draw from the hidden values and which reads might answer plain; a
  verify pass checks every claim against the source, sorts candidates (display only) from
  borderline (measured at most, the person decides) and dropped, writes read-only probes and
  proposes skill edits. Reports go to `docs/research/api-runs/`.
- New script `scripts/api-study.js` (`index`, `plan`, `show`, `mark`, `slices`, `status`): the
  ledger `docs/research/apis.tsv` of every documented function, method, event and tagged structure
  worth studying, read from `Blizzard_APIDocumentationGenerated` with a small parser (no Lua run),
  in families (`takes-secret`, `never-secret`, `aspects`, `hidden`, `access`, `neighbour`,
  `restricted`, `no-hook`, `undocumented`), with the build each entry was added, changed or removed
  in, the tags it had before, and whether the workspace's notes name it. Tags on arguments are kept
  apart from tags on what comes back (a never-hidden argument is not a plain signal). Optional:
  wowless's client lists (MIT) add the names the docs leave out and their restricted flags.
- `adversarial-researcher` may write the section of a run report its caller names; `workspace`
  says what the ledger holds.

## wow-addon-dev 0.5.44 - 2026-12-12 (Finess's copy)

- `forever-techniques`: size each button of an engine aura group inside `initializeFrame`. The
  engine anchors the buttons but gives them no size, and one left at no size draws nothing (a row
  built without it stayed empty in a fight).
- `workspace` and the README: the `cvar` check's reason is now a risk, not a proven fault. On
  Forever build 71346 the one option measured (auto loot, switched from an addon's click) left the
  gamepad bar's stored copy secure. The taint is reported on Retail for the combined bags option.

## wow-addon-dev 0.5.43 - 2026-12-12 (Finess's copy)

- `check`, new opt-in `cvar` check: in an addon that turns it on (`"cvar": { "allow": [] }` in
  `addons.json`, or in `checks` for all of them), every place that changes a game option while
  the game runs: `SetCVar` or `SetCVarBitfield`, the global or `C_CVar`'s, called directly, handed
  as the first argument of a call (`pcall`, `xpcall`, a guard of the addon's own) or through a
  local alias. The client tells Blizzard's own code about the change inside that call, so what its
  handlers store keeps the addon's taint until a `/reload`. A call inside an `if` that compares
  the event with `"PLAYER_LOGOUT"` or `"ADDON_LOADED"`, in a function named after one of them, or
  in a function handed to a call that names one is left alone; `allow` lists the files that may
  set options themselves (same path rules as `combat`), `helper` names the function to use in
  every line. `--negative` plants a set on the first file read. Skipped, not passed, until an
  addon opts in.

## wow-addon-dev 0.5.42 - 2026-12-12 (Finess's copy)

After a red-team pass on the two checks added in 0.5.41 (their blind spots and false alarms):

- `check`, `secret`: follows a hidden value further: through `pcall`, `xpcall` and a workspace's
  own guarded calls (`"secret": { "guards": [...] }`), `select(n, Fn())`, a plain assignment
  (`a = Fn()`) and a local alias (`local UnitHealth = UnitHealth`, `local Lib = ns.MyLib`). Asks
  more than arithmetic, comparison and `..`: a truth test on a boolean, a length, a string method
  or `tonumber` on a string, a table key, a field of a returned table in an operation, using the
  return types of the generated docs (the API index is rebuilt once). Fewer false alarms: a
  comparison with `nil` passes (allowed on a secret, measured), a name assigned again is let go, a
  test clears its own function only, a declared test matches by its full name, and a file's own
  function that hands back a scrubbed copy counts as a test only where its answer is tested.
- `check`: `"checks": { "<check>": "skip" }` at the top of `addons.json` now turns that check off
  for every addon without a block of its own (it was ignored without a word).
- `check`, `combat`: also sees `ADDON_RESTRICTION_STATE_CHANGED` (its state 0 comes just before the
  end of a fight), a wrapper named under `"registers"`, Blizzard's
  `EventUtil.ContinueAfterAllEvents`, an event in a table handed to the call, and a list kept in a
  name and looped into a registration. No longer flags `DeregisterEvent` or `RegisterMessage`.
  `"allow"` names one file, from the addon's folder or the workspace (it matched any file of that
  name anywhere).
- `forever-techniques`: the four loadout reads are measured (they answered out of combat);
  `issecurevariable` names the addon for a table key too (measured); an aura button setup's error
  doesn't come back to the caller, and whether the error handler still shows it is unchecked.

## wow-addon-dev 0.5.41 - 2026-12-12 (Finess's copy)

- `check`, `secret`: knows more sources of hidden values. `secretwrap()` counts as secret (its
  generated doc carries no `Secret...` tag on its returns). A workspace can declare its own helpers
  that hand a hidden value back, `"secret": { "sources": [...], "tests": [...] }` in an addon's
  entry or in a new top-level `"checks"` block for every addon: dotted names of any depth, matched
  on a call written with the name or ending with it, each with the results that may be secret
  (`{ "name": "MyLib.LiveStat", "results": [2, 3] }`), and the helpers that ask "is this secret?".
  `local a, b = Fn()` now follows every name it sets, from the call to the next statement that
  declares that name again (a parameter, a loop variable, a new local); a local set to
  `issecretvalue`, and a function of the file that passes its first parameter to it, count as
  tests. A setting the check can't read fails instead of passing. Run on three Forever addons
  (about 190 files) with their library's helpers declared, it adds no finding.
- `check`, new `combat` check, opt-in: in an addon that names the one helper it waits for the end of
  a fight through (`"combat": { "helper": "...", "allow": [...] }`), a registration of
  `PLAYER_REGEN_ENABLED` anywhere else is listed (`RegisterEvent`, `RegisterUnitEvent`, a
  `...Register...` wrapper or `pcall` with the event as a literal, a loop over a literal list that
  registers each one), outside the allowed files. Without the block it shows `[SKIP]` and never
  fails. `--only` and `--negative` know it (the planted break: a frame of its own waiting for the
  event).
- `workspace` skill, `README`, `/wow-addon-dev:check`: the settings above and how to read the new
  lines.

## wow-addon-dev 0.5.40 - 2026-12-12 (Finess's copy)

- `forever-techniques`, new section 20: a row of every aura that passes a filter, drawn by the
  engine (`AddAuraGroup`; measured drawing your own DoTs in a fight, and measured staying on the
  last mob until `UpdateAllAuras`), a button setup that raises in silence, a cooldown start that
  reads about 49.7 days ahead after a PC restart (reported), and hunting taint with
  `issecurevariable` plus the blocked and forbidden events (declared).
- `character-and-progress-apis.md`: equipment sets, temporary weapon enchants, talent picks and
  the spell book's layout, read in the source (declared); three values to a row seen fitting in a
  fight.

## wow-addon-dev 0.5.39 - 2026-12-12 (Finess's copy)

- `wow-forever-api`, `taint-and-protected-frames.md`, "Menus": the client crash on opening a
  Menu-system dropdown made by an addon is corrected. Measured on build 71346 (2026-12-12,
  `taintLog` 0, open world): the dropdown opens, no error. Another Forever addon's author ties
  the old crash to `taintLog 2`. `Menu.ModifyMenu` is safe only when registered before the menu
  is first built (declared, `Menu.lua:2751-2786`), with the two reported failures (a secret
  unit, the gamepad interface). The `api-gotcha-reviewer` row follows.
- `forever-techniques`, new `references/study-2026-12-11.md` and section 19 (the 23:00 UTC
  study run, own words): a creature's level colour from the game's difficulty answer (measured:
  the level formula is wrong four levels below), `UpdateTooltip` keeps added tooltip lines, secret
  NPC speech and chat bubbles, the secure group header on the release client, the 29 console
  variables the gamepad interface shadows, Blizzard's pooled settings rows.

## wow-addon-dev 0.5.38 - 2026-12-11 (Finess's copy)

- `forever-techniques`, `character-and-progress-apis.md` and section 18: the probe line taken
  during a fight is read (build 71346, open world, solo, run in two fights). `SetFormattedText`
  took each of the 21 stats the client hides in a fight as a printf argument, and all 21 in one
  call. The second fight showed the same order at its start and end as the first, and fired two
  stat events where the first fired one.

## wow-addon-dev 0.5.37 - 2026-12-11 (Finess's copy)

- `forever-techniques`, `character-and-progress-apis.md` and section 18: two probe lines read
  from the game (build 71346, open world, solo). A font string takes a secret made with
  `secretwrap` as a `%.1f` and as a `%d` argument of `SetFormattedText`. At the start of a fight
  `PLAYER_REGEN_DISABLED` comes before the restriction's announcement, and a character's stats
  still read plain at both; at the end the "Inactive" event comes before `PLAYER_REGEN_ENABLED`.
  One stat event fired in a whole short fight. `C_TradeSkillUI` is 0/0 again at the start of a
  new session.

## wow-addon-dev 0.5.36 - 2026-12-11 (Finess's copy)

- `forever-techniques`, `character-and-progress-apis.md` and section 18: showing a hidden stat
  through `SetFormattedText` was seen in game (build 71346, a solo fight in the open world, one
  screenshot): 27 secret numbers passed as `%d`, `%+d` and `%.1f` arguments in one call were
  drawn. A probe line is still to be read. New: a layout note, three values to a row.

## wow-addon-dev 0.5.35 - 2026-12-11 (Finess's copy)

- `forever-techniques`, `character-and-progress-apis.md` and section 18: a second run in game
  (build 71346, open world, out of combat and in a solo fight). A character's own stats are
  secret in any fight (21 reads), while health and power maximum, the resistances, the item level
  and every other part of a character sheet stay plain. The empty ammo slot answers item ID 0,
  not nil, and the client's two "is ammo used" answers disagree on a Warlock, so the rule built on
  them is gone. `C_TradeSkillUI` answered 0/0 early in a session and agreed later. New: two ways
  to show a hidden stat without a hidden value in Lua (the last plain number, marked as such; the
  live value handed straight to `SetFormattedText`, declared and not yet measured), the stat
  events, and the two announcements of a fight with the `InCombatLockdown()` trap inside
  `PLAYER_REGEN_DISABLED`.

## wow-addon-dev 0.5.34 - 2026-12-11 (Finess's copy)

- `forever-techniques`, `character-and-progress-apis.md` and section 18: the first measurements
  (build 71346, one run, open world, out of combat). A character's own stats are plain there;
  `GetProfessions()` hands back seven values with First Aid third; `C_TradeSkillUI` answers 0/0
  with no profession window open; the Classic talent and skill globals are nil; the realm reads
  are still empty; `GetAverageItemLevel()` hands back three values. New: an item ID alone is not
  an item (a slot answered an ID with no link and no icon), with the two slots Blizzard's own
  panel leaves out. A fight, a dungeon and a battleground stay unmeasured.

## wow-addon-dev 0.5.33 - 2026-12-11 (Finess's copy)

- `forever-techniques`: new reference `character-and-progress-apis.md` and section 18, what the UI
  source of build 71346 declares for a character sheet (identity, stats, gear, talents,
  professions, achievements). A character's own stats can be secret; talents are a trait tree read
  with two `C_Traits` calls; the third value of `GetProfessions()` is First Aid; achievements are
  Legacy challenges that count only when this character earned them; several Classic shapes
  changed (`UnitArmor`, `UnitResistance`, `GetSpellCritChance`). Declared, not seen in game.

## wow-addon-dev 0.5.32 - 2026-12-11 (Finess's copy)

- `forever-techniques`: new reference `measured-2026-12-11.md` and section 17, our first own
  measurements on build 71346 (open world, in and out of combat). Curve and duration objects are
  userdata, so a `type(x) == "table"` guard refuses them (and a headless stub must be userdata); a
  truth test raises on a secret boolean; `secretwrap` is callable by addon code; `UnitHealth` is
  secret out of combat; every widget read-back is sealed; the one-unit status bar gate works on
  hidden whole numbers; a plain `1 / 0` does not raise.

## wow-addon-dev 0.5.31 - 2026-12-11 (Finess's copy)

- New agent `adversarial-researcher`: when a read comes back secret, throws under a restriction or
  returns nil, it looks for a plain signal or an engine-side display that answers the feature's
  real question, writes the read-only probe that would prove it, and logs the idea with a status
  (idea, declared, reported, measured). Hard limits: plain signals only, never an attempt to turn a
  secret into a readable value, nothing that drives an action.
- New command `/wow-addon-dev:swarm`: Prober, Coder, Tester (five fix loops at most), with the
  adversarial researcher as an **automatic escalation**: any agent that hits "can't, the value is
  secret" reports the gap instead of cutting the feature, the conductor starts the researcher at
  once, and the Coder builds the ideas that survive (found in the UI source, guarded, labelled
  unverified until measured in game). Borderline ideas go to the user as a decision.
- `/wow-addon-dev:study` and the `addon-researcher` agent hand the same kind of gap to the
  adversarial researcher at the end of a run.

## wow-addon-dev 0.5.30 - 2026-12-11 (Finess's copy)

- `forever-techniques`: three reference files from a module-by-module read of EllesmereUI 10.1.1
  (own-words notes; its license reserves all rights, no code copied), indexed in a new section 16
  of the skill: `ellesmereui-secrets.md` (engine aura container rules, two stack gates with no Lua
  comparison, channel bars, what is secret where), `ellesmereui-taint.md` (rules for touching
  Blizzard frames with the incident behind each, Edit Mode's `...Base` methods, the click gate on
  secure unit buttons, chat secrecy in dungeon and raid maps) and `ellesmereui-framework.md`
  (combat queue, CPU budget, saved data and import, action bar paging model, its public APIs for
  other addons). Everything is reported, code only or declared: nothing seen in game.
- `cooldown-manager.md` corrected: on Forever the pandemic edge never fires (checked in Blizzard's
  code at 71346).

## wow-addon-dev 0.5.29 - 2026-12-11 (Finess's copy)

- `check`: the `api` check reads a second source when it is there, the lists the game client
  itself dumped (a clone of Ketho/BlizzardInterfaceResources in
  `Documentation/BlizzardInterfaceResources-<branch>`): global functions, events, frames, templates
  and widget methods the engine defines and no Lua file mentions. The summary says `+ client
  lists`. Lists from the same build as the UI source turn an unlisted global from a question into
  a failure; lists from another build only vouch for what they hold. Without the clone, the
  `[API?]` lines print the command to get it.
- `patch-diff --next`: previews the next patch by comparing live with the test-realm branch
  (`forever_ptr`, `ptr`, `classic_ptr`, `classic_era_ptr`) when it carries a higher build. Marks
  nothing.

## wow-addon-dev 0.5.28 - 2026-12-11 (Finess's copy)

- `api` check: a global function the UI source never mentions is now a question (`[API?]`, the
  check stays green), not a failure: `GetMacroIndexByName` was reported missing and a `/dump` on
  Forever 71346 showed it exists, defined by the engine with no doc. `"api": { "strict": true }`
  brings the failure back. A method, a `C_` function, an event or a template that isn't found, a
  shim and another client's API still fail.
- `scripts/data/measured-globals.json`: names seen in game that the source lacks, each with the
  build, the date and how it was seen. The check counts them as present. First entry:
  `GetMacroIndexByName` (Forever).

## wow-addon-dev 0.5.27 - 2026-12-11 (Finess's copy)

- `check`: a sixth check, `api`. Every Blizzard name an addon calls (global functions, methods,
  `C_` functions, `Enum` tables, literal events and frame templates) is looked up in the UI source
  clone of the client the addon targets. Three reasons to fail: not found, only in a
  `Blizzard_Deprecated*` shim, only in folders that client doesn't load. Names the file tests for
  first, the addon's own names and `LibStub` libraries are left alone; `"api": { "known": [...] }`
  records names confirmed in game, since the source can't prove an engine name is gone. Skipped,
  with the clone command, without the clone. No Lua needed; the index is cached next to the clone.
- `check --negative`: plants one known break per check on a temp copy of the workspace and demands
  that each check turns red (`[CAUGHT]`, `[ESCAPED]`, `[UNPROVEN]` for a skipped check).
- `check`: two more checks on the same clone. `secret`: an operation on the result of a function
  the generated docs tag as possibly secret (`SecretReturns`, `SecretWhen...`), unless the file
  tests the value first. `taint`: an assignment into a Blizzard global, table or named frame.
  `--negative` plants a break for each.
- `toc` check: a file the `.toc` lists that isn't in the folder now fails (compared without case).
- The idea of both additions comes from the gates of toresoysal/wow-forever-addon-creator (MIT),
  rebuilt here from scratch on the UI source clone instead of a hand-kept list.

## wow-addon-dev 0.5.25 - 2026-12-10 (Finess's copy)

- `forever-techniques`: the first study run's findings (`references/study-2026-12-10.md`, own-words
  notes from JustAC, the Necrosis port, Questie, ConsolePort, oUF, GSE, DBM, BigWigs, ElvUI and All
  The Things): spell 1283885 as a global-cooldown reference that is never secret, the lockout on a
  spell as a duration object, cast pushback steps, `UNIT_COMBAT` result words and `PARTY_KILL` in
  combat, the built-in damage meter after a fight, the 44 macro conditionals the client knows,
  incoming-summon status, handing an item over with the secure `target` action, where tooltips
  turn secret, a taint-hunting method. All reported or declared, nothing seen in game yet.
- `forever-techniques`: secure snippets are no longer "contradictory": broken on 69893 and 70009
  only, working from 70338 on (the 70425 measurement in `wow-forever-api`, plus four addons that
  ship them). The December sweep's GCD entry now points to 1283885.

## wow-addon-dev 0.5.24 - 2026-12-10 (Finess's copy)

- `study.js plan --repo`: asked-for repos now lead the list. They were sorted by score with the
  rest, so `--top` dropped the small ones (found on the first study run).

## wow-addon-dev 0.5.23 - 2026-12-10 (Finess's copy)

- New `addon-researcher` agent and `/wow-addon-dev:study` command: studies the client's API
  (through `patch-diff`) and the top addons' code, license-checked before reading, starting from the
  workspace's `docs/research/knowledge.md` and appending to it, and writes a dated report with
  proposed edits to `wow-forever-api` and `forever-techniques`. It never edits the skills itself.
- `scripts/study.js`: the ledger of addon repositories (`docs/research/repos.tsv`): `discover`
  (GitHub code search on `.toc` Interface lines, then license, stars and last push), `plan` (unread
  or pushed since read, best first), `mark`, `import`, `status`.
- `scripts/gamedata.js`: spell and item lookups in Blizzard's Battle.net web API through
  `@pinta365/blizzard_api` 0.9.1 (MIT, no dependencies, no install scripts; it knows the Forever
  namespace): `spell <id>...`, `item <id>...`, `search spell|item <name>`. Credentials come from the
  environment or a git-ignored `.env`; a tracked `.env` is refused. Not the in-game Lua API. The
  `addon-researcher` agent uses it to check IDs when it's set up.

## wow-addon-dev 0.5.22 - 2026-10-14 (Finess's copy)

- Merged Wafhien's 0.3.10 to 0.4.1 (the four entries below Finess's 0.4.0): the Discord bridge
  facts, the `chat-output` skill (loaded by `api-gotcha-reviewer`, followed by the `new-addon`
  template), the toast stack open to addons, and `GetPlayerAuraBySpellID` returning `nil` in combat.
  Nothing of Finess's copy changed: `link`, `forever-techniques` and the catalog name stay.

## wow-addon-dev 0.5.21 - 2026-10-10 (Finess's copy)

- `forever-techniques`: BazUI (`bazui.md`, GPL-2.0-or-later): secret colors draw black, aura reads
  refuse and `pcall` can't catch it, ask per aura index (never-secret spells stay readable in
  combat), interruptible secret on all units but you and your pet. ZEUS, wow-qnMod, KamiUI,
  forever-guide-mate and cjber's addons sorted (suites / guides, nothing on secrets).

## wow-addon-dev 0.5.20 - 2026-10-10 (Finess's copy)

- `forever-techniques`: RareNet (layer detection from creature GUIDs, GPL-3.0 ideas only),
  FullManaForever (measured mana regen facts, MIT), Manners (Forever data checks, `[@unit]`
  conditionals, MIT).

## wow-addon-dev 0.5.19 - 2026-10-10 (Finess's copy)

- `forever-techniques`: joipov's overlays (MIT): a secrets helper (`issecretvalue` vs
  `canaccessvalue`, `issecrettable` / `canaccesstable`), spell cost entries (`cost` 0 vs `minCost`),
  nil-never-arms rule; Nerve skipped (no code published).

## wow-addon-dev 0.5.18 - 2026-10-10 (Finess's copy)

- `forever-techniques`: Wanted: Dead or... Dead (`wanteddeadordead.md`, MIT): world PvP enemy
  awareness compared with Mage Kit's, the PvP flag event, honorable kills via statistic 588;
  Unbuffed (in `buffwarden.md`, MIT): by-ID aura lookups survive combat for whitelisted raid buffs,
  ID proves presence, name decides absence.

## wow-addon-dev 0.5.17 - 2026-10-10 (Finess's copy)

- `forever-techniques`: LibEditMode (Edit Mode integration, embeddable unmodified) and Mechanic
  (developer tooling with API stubs generated from the docs) added to the small finds.

## wow-addon-dev 0.5.16 - 2026-10-10 (Finess's copy)

- `forever-techniques`: Useful Plates and Tooltips (`usefulplates.md`, GPL-3.0, ideas only): the
  next-swing range trap, item range ladder, absorbs drawn by a StatusBar, combo points on the target;
  KSmartDebuff's per-button dispel containers re-filtered in place (own words).

## wow-addon-dev 0.5.15 - 2026-10-10 (Finess's copy)

- `forever-techniques`: BuffWarden (`buffwarden.md`, MIT): never ask for auras while secret, weapon
  enchants readable mid-fight, own talents readable through `C_Traits`, `UnitInRange` secret; small
  finds (Metails, ForeverRing, Datamine); ElvUI and Bleakfiber's addons excluded (an AGENTS.md
  forbidding AI reference use; a private-study-only license).

## wow-addon-dev 0.5.14 - 2026-10-10 (Finess's copy)

- `forever-techniques`: Priestly / Magely / LibGroupBuffs (`priestly-magely.md`, MIT): measured on
  70009, auras are unreadable in combat for every unit (index reads throw, by-name returns nil);
  Fortitude 3600 s; secure snippets broken; addon CVars not persisted across a full exit; talents
  unreadable. Cautions added where the catalog relied on aura reads in combat or state drivers.

## wow-addon-dev 0.5.13 - 2026-10-10 (Finess's copy)

- `forever-techniques`: the full list of 27 `C_Secrets` predicates (way E) from Forever's docs;
  flyPlateBuffsFixed (unit-comparison predicates, tests that mock secret mode) and DBM-PvP.

## wow-addon-dev 0.5.12 - 2026-10-10 (Finess's copy)

- `forever-techniques`: TellMeWhen (`tellmewhen.md`, GPL-3.0, ideas only): aura reading in
  restricted mode (lookups by identifier only; instance-ID reads error), combat-ready icons on aura
  containers, secret timers via a rule formatter; a caution added on `IsAuraFilteredOutByInstanceID`
  and `GetUnitAuraInstanceIDs` until measured.

## wow-addon-dev 0.5.11 - 2026-10-10 (Finess's copy)

- `forever-techniques`: SpellActivationOverlay (`spellactivationoverlay.md`: proc art on engine aura
  slots via `templateNames`), DoesItDie (`doesitdie.md`: comparing secret numbers with a StatusBar, a
  verified hidden/readable table, `curve:Evaluate(secret)` erroring), TrufiGCD, tullaRange; Arc Auras
  excluded (its license forbids reusing its methods).

## wow-addon-dev 0.5.10 - 2026-10-10 (Finess's copy)

- `forever-techniques`: ForeverAuras (`foreverauras.md`, GPL-2.0) and KethoDoc (`kethodoc.md`, MIT):
  Total Duration gates, centred secret rows, stand-ins; dumping the client; CVars that force addon
  restrictions for testing.

## wow-addon-dev 0.5.9 - 2026-10-10 (Finess's copy)

- `forever-techniques`: EverAuras (`references/everauras.md`, GPL-2.0, ideas only), a WeakAuras for
  Forever: **geometry gates** (NOT / time left / stacks / packing computed as engine-set sizes and
  clips), secret anchoring around aura buttons, learned aura IDs, and its ForeverDevInfo probes.

## wow-addon-dev 0.5.8 - 2026-10-10 (Finess's copy)

- `forever-techniques`: BetterBlizzFrames (in `betterblizzplates.md`) and Northern Sky Raid Tools
  (`northernsky.md`): Blizzard's unit frames run aura containers on Forever, secret hook arguments,
  tainted function attributes, formatting secret numbers in one call, secret text sizes, and
  `C_VoiceChat.SpeakText` taking secret text.

## wow-addon-dev 0.5.7 - 2026-10-10 (Finess's copy)

- `forever-techniques`: What's Training? (`whatstraining.md`), BetterBlizzPlates + AdvancedInterfaceOptions
  (`betterblizzplates.md`), WeaponSwingTimer (`weaponswingtimer.md`), Capping (in
  `battlegroundenemies.md`): Forever trainer prices, health thresholds via `UnitHealthPercent` and a
  curve, plate scale following the camera, `C_SwingTimer` by swing type (a possible wand / melee range
  rung for mages), enemy swing cadence without the combat log.

## wow-addon-dev 0.5.6 - 2026-10-10 (Finess's copy)

- `forever-techniques`: four open-license addons (`decursive.md`, `grid2.md`, `threatclassic2.md`,
  `battlegroundenemies.md`): engine-side dispel coloring of unit squares with every dispel-texture
  option, color curves on durations, secret alpha propagation, threat and the melee-range ratio,
  the battleground scoreboard as a never-secret roster, and `UnitName`'s PvP exemption (which
  conflicts with Mage Kit's measurement: to re-measure).

## wow-addon-dev 0.5.5 - 2026-10-10 (Finess's copy)

- `forever-techniques`: MiniAuras (`references/miniauras.md`, own words): every aura filter token
  with `!` negation (from Forever's `AuraUtil`), disjoint categories, out-of-range and visibility
  caveats, event-less unit states to poll, kick detection on secret GUIDs, a spell-flag scan probe,
  and a disagreement with Forever's source to measure.

## wow-addon-dev 0.5.4 - 2026-10-10 (Finess's copy)

- `forever-techniques`: TargetedSpells (`references/targetedspells.md`, GPL: ideas only): "is this
  cast aimed at me" with `PlayerIsSpellTarget`, AND of two secret booleans through nested
  `SetAlphaFromBoolean`, cast-ID pairing, 4-unit event registration, and why
  `nameplateShowOffscreen` matters for off-camera casts.

## wow-addon-dev 0.5.3 - 2026-10-10 (Finess's copy)

- `forever-techniques`: Enhance QoL's Forever build (`references/enhanceqol.md`, own words):
  engine-run aura animations, the aura button's full display kit (caster name, pandemic region and
  animations...), the per-aura filter test `IsAuraFilteredOutByInstanceID` (plain boolean),
  "cooldown finished" as an `OnCooldownDone` edge from an invisible engine cooldown, the damage
  meter on Forever, and where it disagrees with Cooldown Manager Centered (containers in combat).

## wow-addon-dev 0.5.2 - 2026-10-10 (Finess's copy)

- `forever-techniques`: Plater Nameplates on Forever (`references/plater.md`, own words): containers
  pre-created and lent to nameplates, OR logic as two groups, per-client `.toc` interface lines,
  feature detection by template. From Blizzard's container code: every candidate filter, the
  identity rule (spell-ID filters ignored, and include-groups emptied, for friendly debuffs and
  enemy buffs), sort methods, the processing policy, dispel-type borders. From Forever's settings:
  the Offscreen Nameplates option.

## wow-addon-dev 0.5.1 - 2026-10-10 (Finess's copy)

- `forever-techniques` grows from other addons' code, license-checked and summarized in our own
  words: the five ways to derive a conditional as the catalog's organizing principle; EllesmereUI's
  notes (`forevercoreskill.md`); every installed addon that allows reading (`addon-lessons.md`);
  the rules of hooking Blizzard's Cooldown Manager (`cooldown-manager.md`); and Cooldown Manager
  Centered's Forever build (`cooldown-manager-centered.md`: engine aura container rules, aura
  sounds the engine plays, curves on duration objects, hook points).
- From Forever's own docs: the fields Blizzard declares never secret (cooldown `isActive` /
  `isOnGCD`, battleground scoreboard names and classes...), and `ADDON_RESTRICTION_STATE_CHANGED`'s
  `Activating` state, an official last window before lockdown.

## wow-addon-dev 0.5.0 - 2026-10-10 (Finess's copy)

- New command `/wow-addon-dev:link`: links the workspace's addons into the game's
  `Interface/AddOns` (a junction on Windows: no administrator rights, no Developer Mode; a
  symlink elsewhere), so the game loads the copy you edit. The game folder is saved per client in
  `addons.json` (`flavors.<flavor>.addonsPath`, set with `--set-path`). Dry run first; a real folder
  or a link elsewhere is never touched.
- `new-addon` links the new addon itself when the game folder is known.

## wow-addon-dev 0.4.0 - 2026-10-09 (Finess's copy)

- New skill `forever-techniques`: what to BUILD on Forever, learned making Mage Kit. Reading what the
  game hides (aura filters with `GetUnitAuraInstanceIDs`, engine-drawn timers from duration
  objects, `SetAlphaFromBoolean`), full names, trainer service info; distance without a distance
  API (LibRangeCheck's Forever items as a ladder, measured switch points, trilateration from
  range-check flips and your own position); stealth and targeting awareness; secure buttons; and the
  frontier still to probe (engine radar, spoken alerts, CC on units, damage meter, secrecy
  predicates, color curves, rotation helper). Every entry: proof, status, date.

## wow-addon-dev 0.4.1 - 2026-10-11

A correction in `wow-forever-api` (`secret-values-and-lockdowns.md`, Forever build 70338). The page
recommended a targeted `GetPlayerAuraBySpellID` read as the safer way to read an aura in combat. It
doesn't throw there: it returns `nil` with no error when the aura is secret, as its
`RequiresNonSecretAura` tag in the client's documentation says. In combat, "no buff" and "hidden
buff" read the same. One of our addons took that `nil` for "the buff is gone" and showed the same
reminder toast after every fight. The page now says to tie one-shot state to the aura instance (its
`expirationTime`) and never to conclude "absent" from a read under a restriction.

Also measured: `C_Secrets.ShouldSpellAuraBeSecret(spellID)` returned `false` out of combat and `true`
in combat for that buff. `api-gotcha-reviewer` now flags a `nil` from `GetPlayerAuraBySpellID` taken
for "buff gone".

## wow-addon-dev 0.4.0 - 2026-10-11

A new skill, `chat-output`: what an addon may print to the chat frame, and when. It started with a
player's comment on one of our addons, "Too much chat spam, and the /ley signal off just turns
itself back on".

- The chat only answers something the player just did: a slash command, a click on the addon's own
  frames, a keybinding. Nothing at login except one line after an install or an update. A repeated
  game event or another player's message never writes to chat, and a debug mode the player turns on
  by command is the one exception.
- An on/off command typed alone shows the state and the word that changes it. Only `on` and `off`
  change it.
- What doesn't belong in chat goes to a toast in the game's own stack (`AlertFrame`), or to an icon
  for a state that lasts. A toast is for news: coming back to something the addon already knows
  shows nothing.
- `api-gotcha-reviewer` loads the skill and flags new lines that break it.
- The `new-addon` template stops printing "loaded" at every login. It says so once after an install
  or an update, and its test checks that.

New in `wow-forever-api` (`taint-and-protected-frames.md`, Forever build 70338): the game's toast
stack is open to addons. Toasts registered with `AlertFrame:AddQueuedAlertFrameSubSystem` showed in
combat with nothing blocked, two at once sat one above the other, and a Blizzard toast after ours
went through. A toast fed by an aura read gets nothing in combat, because the read itself throws;
deciding once combat ends was seen working.

## wow-addon-dev 0.3.11 - 2026-10-10

One more Discord fact in `wow-forever-api`, measured on Forever build 70338: a Discord bot can't post
in a guild's linked channel, but with "Manage Messages" on it, it can delete a line relayed from the
game, and that line then disappears from the guild's Discord stream in game too.

## wow-addon-dev 0.3.10 - 2026-10-10

More in `wow-forever-api`: guild chat linked to a Discord channel, measured on Forever build 70338
with two accounts in one guild.

- A line written on Discord reaches the game as `CHAT_MSG_GUILD`, or as `CHAT_MSG_GUILD_DISCORD` when
  the guild keeps Discord in a separate stream. Its text is an opaque K-string you can't read, and
  its sender is a Discord name, not a character. Check `discordInfo.fromDiscord` (the 18th argument)
  before you treat the sender as a player.
- Your addon can post to the guild's Discord stream with `C_Club.SendMessage`, from a click, even
  for a regular member. That stream only exists when the separate stream is on, so it's also the
  only way to tell that a guild is linked.
- Nearly all of `C_Discord` is protected, read-only getters included.
- On Discord, item and profession links turn into plain text, and a Discord bot can't post in a
  linked channel (error 20062).

## wow-addon-dev 0.3.9 - 2026-10-09

More in `wow-forever-api`, measured on Forever between 2026-10-05 and 2026-10-09:

- Addon messages to your own group work outdoors. In a raid, `PARTY` only reaches your own
  subgroup, while `RAID` crosses subgroups, so pick `RAID` when `IsInRaid()`. Every message also
  comes back to you once, so drop your own.
- Dragging a panel that holds secure buttons is blocked in combat. If `StartMoving` is the script
  itself, BugGrabber blames `UNKNOWN()`. Refusing the drag while `InCombatLockdown()` and finishing
  it when combat ends was checked in game and leaves no error.

## wow-addon-dev 0.3.8 - 2026-10-09

One fact in `wow-forever-api`, checked by a player on Forever build 70291: an addon can open the
game's Keybindings page already scrolled to its own section, with
`Settings.OpenToCategory(Settings.KEYBINDINGS_CATEGORY_ID, <section name>)`. The section name is the
value of the global named in your `Bindings.xml` `category=`. The page ID only exists once the
game's settings have loaded, so read it on click. `GetBindingKey` plus `GetBindingText(key, 1)` show
the current key, and `UPDATE_BINDINGS` tells you when the player changed it on that page.

## wow-addon-dev 0.3.7 - 2026-10-09

One fact in `wow-forever-api`, read in Blizzard's API docs for Forever build 70291 and not seen in
game yet: a frame's strata can turn secret. `GetFrameStrata` may return a secret, and
`SetFrameStrata` now takes a secret from Blizzard's own code but not from an addon, the same rules
`GetFrameLevel` / `SetFrameLevel` already had. Code that copies a Blizzard frame's strata onto its
own frame should check `issecretvalue` first.

## wow-addon-dev 0.3.6 - 2026-10-07

Three more facts in `wow-forever-api`, measured the same day on Forever build 70245:

- `C_ChatInfo.SwapChatChannelsByChannelIndex(1, n)` works from addon code, even from a timer, and the
  new order survives a `/reload`. An addon whose hidden channel took `/1` can hand it back to the
  game's General. Compare the channel names only after checking they aren't secret (boss fights), and
  note that the chat colors aren't swapped.
- Guilds seem to cross the hidden realms: a character on one realm signed a guild charter offered by
  a character on the other. Guild chat between realms isn't measured yet.
- The game's friend list is back after a week off. Two characters on the same Battle.net still can't
  add each other.

## wow-addon-dev 0.3.5 - 2026-10-07

More on Forever's realms in `wow-forever-api`, measured the same day with three accounts:

- The game's own Trade channel is split by realm too. Two characters on different realms, side by
  side in Ironforge, had Trade member lists with no name in common and two unrelated conversations
  at the same moment. A Trade scanner only sees its own realm, and a line posted there only reaches
  that realm.
- The realm follows the account: every PvE character of an account sat on the same realm, whatever
  its race or faction. Grouping, a quest together and 30 minutes offline didn't move a character.
- The game keeps each character's channel numbers between sessions: a custom channel that took `/1`
  at the first login keeps it, so wait for a game channel on `/1` before joining.

## wow-addon-dev 0.3.4 - 2026-10-07

One more fact in `wow-forever-api`, measured on Forever build 70245 with three accounts:

- Realms still exist under the megaserver, and a custom channel only reaches your own underlying
  realm. Players pick PvE or PvP and the game assigns the realm, so two players in the same city
  can sit in two copies of the same channel while their whispers go through. `GetRealmID()` gives
  the realm (it's the server part of the GUID); `instanceID` is 0 in every copy, and no API lists
  the realms.

## wow-addon-dev 0.3.3 - 2026-10-05

One more fact in `wow-forever-api`, measured on Forever build 70205 with two accounts:

- An addon whisper longer than 255 bytes still returns `Success`, and the other side gets the
  first 255 bytes, with no error anywhere. A list cut that way can end with a wrong last item.
  Split anything that grows (ID lists, registries) into parts that each fit and read on their own.

## wow-addon-dev 0.3.2 - 2026-10-05

Three more facts in `wow-forever-api`, measured on Forever 1.60.1 with the same buff addon, this
time in a group and in a dungeon:

- For your own party, the unit token works in a macro conditional: `/cast [@party1,help,nodead]
  <spell>` buffs the member and leaves your target alone, which the by-name macro for strangers
  can't do. Nothing in secure code can check that `raid3` is still the same player, though.
- In a dungeon, your group's names and auras still read plainly through `partyN` / `raidN` out of
  combat (1644 aura reads, none unreadable).
- Which buffs came back "Target is too low level" on a level 2 player (Kings, Wisdom rank 1), and
  how an addon can learn that threshold per spell rank instead of hard-coding it.

## wow-addon-dev 0.3.1 - 2026-10-04

New facts in `wow-forever-api`, measured on Forever build 70205 while writing a buff addon:

- Nameplates are for reading, not for casting: friendly player plates are forbidden inside an
  instance; name, range and auras still read through a `nameplateN` token; a spell cast on that
  token is ignored without a sound. A `type="macro"` button that targets by full name
  (`/targetexact First Surname`) does cast on a stranger.
- Who cast a buff on someone else is `sourceUnit`; `isFromPlayerOrPlayerPet` means "a player",
  not "you".
- A `CLICK` key binding declared in `Bindings.xml` works.
- Spell ranks still exist (read auras by name); a refused spell comes as the generic
  `ERR_SPELL_FAILED_S`, the reason being in the text.

## dev-workflow-core 2.0.0 - 2026-10-04

First public version. The 1.x line lived in a private marketplace, in French; this one is the same
code with its messages, docs and records in English.

- Hooks: the project's checks before Claude hands back (`testGuard`), files and functions measured
  after every write (`fileSizeGuard`), writes to read-only paths blocked (`readonlyPathGuard`), a
  warning before editing a file that changed on origin (`coordinationGuard`). All off until a
  project has a `.claude/dev-workflow.json`.
- `/dev-workflow-core:setup-project`, the `feature-spec` and `human-verification` skills, the
  `spec-updater` and `docs-consistency-auditor` agents.
- Coming from 1.x: size baselines with French keys (`[FICHIER]`, `[FONCTION] name`) still work, they
  are read as `[FILE]` and `[FUNCTION] name`. `braces.js --porcelain` moved to contract 2: its
  records are now `CONTRACT`, `FILE`, `FUNCTION`, `UNREADABLE`, `UNKNOWN-DIALECT`, so a script that
  looks for `CONTRAT` will report the analysis as not done until it's updated. The Stop hook is now
  `stop-test-guard.js` (`node --test` took `test-guard.js` for a test file and waited on its stdin
  forever). The `apiReference` hooks (generated API corpus for Unity/IL2CPP projects) are not part
  of this version.

## wow-addon-dev 0.3.0 - 2026-10-04

- `/wow-addon-dev:patch-diff`: after a patch, what changed in Blizzard's UI code (a Gethe clone in
  `Documentation/wow-ui-source-<branch>`, the branch picked from your addons' client) and where your
  addons use it. Globals set and removed functions first, then the documented API, the files to
  read, weak clues. `--mark` records the build as reviewed. Replayed on Forever builds
  70124 → 70170: same report as the tool it comes from, `WOW_PROJECT_ID` at the top.

## wow-addon-dev 0.2.2 - 2026-10-04

- macOS: Elune runs. Its macOS build can't find `lib/liblua5.1.dylib` on its own ("Library not
  loaded"); the checks now start it with that folder in `DYLD_LIBRARY_PATH`.
- The tests run on Windows, Linux and macOS for every change, with the real Elune archives.
- Issue forms: "Something doesn't work" and "Claude got WoW wrong".

## wow-addon-dev 0.2.1 - 2026-10-04

- Elune is found the way its archives come: unzipped as is into `tools/elune` (the
  `elune-3.1-<system>/` folder inside can stay), and as `bin/lua5.1` on macOS and Linux. Before,
  only `tools/elune/bin/lua` was looked for, which none of the archives give you.

## wow-addon-dev 0.2.0 - 2026-10-04

First public version.

- `/wow-addon-dev:init` declares the addons already in a folder in `addons.json`, with the client
  each one targets read from its `.toc`.
- `/wow-addon-dev:check`: Lua 5.1 syntax with Elune, `.toc` files, size, translations, headless
  tests.
- `/wow-addon-dev:new-addon` creates an addon that passes those checks.
- Skills `wow-forever-api`, `workspace`, `curseforge-copy`; agents `wow-api-lookup` and
  `api-gotcha-reviewer`.
