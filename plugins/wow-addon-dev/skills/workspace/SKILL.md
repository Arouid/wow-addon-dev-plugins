---
name: workspace
description: "How a WoW addon workspace set up by wow-addon-dev is organized: addons.json (which folders are addons, the client each one targets, which ones the tools include, the settings of the checks), how a flavor is read from the .toc ## Interface line, what each check of /wow-addon-dev:check catches and how to configure it (Elune, size limits, the locale block, toc parity, your own sources of hidden values, the opt-in combat, cvar and internal rules, headless tests), and how to check a Blizzard API against the UI source of the targeted client instead of from memory. Use when adding or renaming an addon, when a folder seems ignored, when a check fails or is skipped, when writing a headless test, or before calling or keeping a Blizzard API."
---

# WoW addon workspace

A workspace is one folder that holds your addon folders side by side, plus the files the tools
read. `/wow-addon-dev:init` sets it up and can be run again at any time: it only adds.

```
MyWorkspace/
  addons.json          which folders are addons, and what they target
  CLAUDE.md            a short section written by init, the rest is yours
  .claude/settings.json
  MyAddon/             one addon = one folder; its own git repo works well
    MyAddon.toc
    MyAddon.lua
  MyOtherAddon/
    MyOtherAddon_Vanilla.toc
    MyOtherAddon_Mainline.toc
```

Keep the workspace out of the game's `Interface/AddOns` folder. The game gets copies (or links) of
the addon folders; the workspace is where you work.

A new addon comes from `/wow-addon-dev:new-addon <Name>`: `.toc`, a core file (saved variables,
slash command), locales with English keys and French, German and Spanish overlays, a headless test
in `tests/`, `docs/verified-in-game.md`, and its entry in `addons.json` with the `locale` block
already filled in. It passes every check as created; start from it rather than copying an
existing addon, which drags that addon's name into places the checks don't look.

`docs/verified-in-game.md` is the one thing no check can fill: what was seen working in game, on
which build and commit, and what wasn't tried. Write a line only after seeing it.

## addons.json

```json
{
  "flavors": { "retail": { "interface": 110205 } },
  "addons": {
    "MyAddon": { "kind": "addon", "flavor": "retail", "active": true }
  }
}
```

- `kind`: `addon` is shipped to players, `lib` is an embedded library (no `.toc` of its own),
  `tool` is a local dev addon you never publish.
- `flavor`: a key of `flavors`. A list (`["classic_era", "retail"]`) when one addon ships for
  several clients.
- `active`: `true` puts the addon in the default set of the workspace tools.
- `size`, `locale`, `tocParity`, `api`, `secret`, `taint`, `combat`, `cvar`, `internal`: settings of the checks, below.
- `checks` (at the top, next to `addons`): settings of the `secret`, `taint`, `combat`, `cvar` and `internal` checks
  shared by every addon, for what a library embedded in several of them brings (its helpers that
  hand back hidden values, its one way to wait for the end of a fight). An addon's own block adds
  to it (lists are joined, any other value is the addon's) and `"secret": "skip"` in the addon's
  entry still turns that check off for it. `"checks": { "secret": "skip" }` turns it off for every
  addon that doesn't set a block of its own.
- `flavors.<flavor>.addonsPath`: the game's `Interface/AddOns` folder for that client. With it,
  `/wow-addon-dev:link` (and `new-addon`) link addon folders into the game: a junction on Windows,
  a symlink elsewhere, so the game loads the copy you edit. `link.js --set-path <folder> --flavor
  <flavor>` writes it. A real folder already in AddOns is never touched.
- Keys starting with `_` are comments. Any other key you add is kept.

init never changes an entry that's already there and never removes one. A folder you deleted is
reported as "declared but not found on disk" and left for you to remove.

## The checks (`/wow-addon-dev:check`)

They run with **Elune**, a Lua 5.1 built to behave like the game's
(`https://github.com/Meorawr/elune/releases`, MIT, Windows, macOS and Linux builds). Unzip the
archive into `<workspace>/tools/elune` (its top folder can stay) or point `WOW_ELUNE_DIR` at it. The
checks look for `bin/lua.exe` on Windows and `bin/lua5.1` on macOS and Linux, directly there or one
folder down. A system Lua 5.4 is refused on purpose: it
accepts `//`, `goto` and bitwise operators, which the game rejects.

| Check | What fails it | Settings in the addon's entry |
|---|---|---|
| `syntax` | a `.lua` file (any, `Libs/` included) that doesn't compile under Lua 5.1 | none |
| `toc` | a `.toc` saved with a UTF-8 BOM; a listed file that isn't in the folder; two `.toc` files that don't list the same `.lua` files | `"tocParity": false` when the difference is on purpose |
| `size` | a file over 500 lines or a function over 60 | `"size": { "maxFile": 500, "maxFunc": 60, "exclude": ["Data"] }`; `Libs`, `Locale`, `Locales` are always left out |
| `locale` | a key the code uses through `L["..."]` that an overlay lacks, a `%s`/`%d` mismatch, overlays that don't hold the same keys | the `locale` block below; without it the addon is skipped, not passed |
| `api` | a Blizzard name the code calls (global function, `:Method()`, `C_X.Func`, `Enum.X`, a literal event in `RegisterEvent`, a literal template in `CreateFrame`) that the UI source clone of the addon's client (`Documentation/wow-ui-source-<branch>`) doesn't have in code that client loads: not found at all, only in a `Blizzard_Deprecated*` shim, or only in another client's folders. Also, for the addon's flavor: an event registered (by any `Register...Event` call, wrappers and event tables included) that the generated docs tag `HasRestrictions` or that `scripts/data/banned-apis.json` bans, and a function that file bans (called or referenced). Skipped, with the clone command, when the clone isn't there, except a banned use, which fails anyway | `"api": { "known": ["Name", "C_X.Func", "EVENT_NAME"], "exclude": ["Data"] }` or `"api": "skip"`; `Libs` is always left out |
| `secret` | a use a secret can't take on the result of a function whose entry in the generated docs carries `SecretReturns` or a `SecretWhen...` tag, of a method or function `scripts/data/measured-secrets.json` lists for the addon's flavor (`obj:IsZero()`, whatever `obj` is), of `secretwrap()`, or of a helper the workspace declares under `sources` (below): arithmetic, a comparison or `..` (a comparison with `nil` passes); a truth test on a boolean; a length, a string method or `tonumber` on a string; a table key; a field of a returned table in an operation. Followed directly, through the names it was assigned to (`local a, b = Fn()`, `a = Fn()`), through a local alias (`local UnitHealth = UnitHealth`), `pcall`/`xpcall` and the `guards` (below), and `select(n, Fn())`. A name the file passes to `issecretvalue()` (or `canaccessvalue`, `scrubsecretvalues`..., a local set to one of them, or a name under `tests`) is left alone in that function; a function of the file that passes its first parameter to one counts where its answer is tested (`if`, `not`, `and`...). Also a call that hands `nil` (a literal, or no argument at all) where `measured-secrets.json` says the client throws (`SetAlphaFromBoolean(nil)`). Needs the UI source clone | `"secret": { "known": ["UnitGUID"], "exclude": ["Data"], "sources": [...], "tests": [...], "guards": [...] }` or `"secret": "skip"` |
| `taint` | an assignment to a Blizzard global, to a field of a Blizzard table or named frame, or a `function Blizzard:Name()` definition (names Blizzard defines at top level or in XML). `SlashCmdList`, `StaticPopupDialogs`, `UISpecialFrames` and `_G` are meant to be written. Needs the UI source clone | `"taint": { "known": ["UIPanelWindows"] }` or `"taint": "skip"` |
| `combat` | opt-in: in an addon that names the one helper it waits for the end of a fight through, a registration of `PLAYER_REGEN_ENABLED` (or of `ADDON_RESTRICTION_STATE_CHANGED`, whose state 0 comes just before it) anywhere else: `RegisterEvent`, `RegisterUnitEvent`, any call named `...Register...` (not `Unregister`, `Deregister`, `IsEventRegistered` or `RegisterMessage`), a name under `registers`, or `EventUtil.ContinueAfterAllEvents`, with the event as a literal argument, in a table handed to the call, handed to `pcall`, or in a list looped into the call (written in the loop or kept in a name the loop walks). Skipped, not passed, until configured | `"combat": { "helper": "MyLib.AfterCombat", "allow": ["MyLib/Queue.lua"], "registers": ["MyLib.Listen"] }` or `"combat": "skip"` |
| `cvar` | opt-in: in an addon that turned it on, a game option changed while the game runs: a call of `SetCVar` or `SetCVarBitfield` (the global or `C_CVar`'s), direct, handed as the first argument of a call (`pcall`, `xpcall`, a guard of the addon's own), or through a local alias (`local set = C_CVar.SetCVar`, `local CV = C_CVar`). A call inside an `if` that compares the event with `"PLAYER_LOGOUT"` or `"ADDON_LOADED"`, in a function named after one of them, or in a function handed to a call that names one is left alone. Skipped, not passed, until configured | `"cvar": { "allow": ["MyLib/Options.lua"], "helper": "MyLib.SetLater" }` (`"allow": []` is enough to turn it on) or `"cvar": "skip"` |
| `internal` | opt-in: in an addon that turned it on, a read of Blizzard's own frames and tables: a field, a key or a getter (`Get...`, `Is...`, `Has...`, `Can...`, `Enumerate...`, `Find...`, `Num...`, `Should...`) on a frame or table Blizzard's Lua or XML defines (`UIParent` and `WorldFrame` too), reached by name, through `_G`, a local copy, a helper handed the object and a field name (`rawget(t, k)`, `Field(t, "list")`), or a global picked at run time (`_G[name]`); the same on a frame an API hands over (nameplates, `EnumerateFrames`, `GetMouseFoci`, `frameSources`); a walk with `pairs`; a hook on Blizzard's code (`hooksecurefunc`, `HookScript` on its frame, `TooltipDataProcessor.AddTooltipPostCall`) whose function uses what it is handed. Skipped, not passed, until configured | `"internal": { "allow": [{ "file": "MyAddon/Plates.lua", "object": "C_NamePlate.GetNamePlateForUnit()", "reads": ["GetCenter"], "verdict": "layout", "decided": "2026-12-13", "by": "Me" }], "constants": [...], "frameSources": [...], "callers": [...], "greyFiles": [...] }` (`"allow": []` is enough to turn it on) or `"internal": "skip"` |
| `tests` | a `check(...)` that's false in `tests/test_*.lua`, or a test file that errors | none |

The `api` check reads text, not the running game. It stays quiet about a name the file tests
for before using it (`if C_X and C_X.Func then`), a name the addon defines itself, a method of a
library fetched through `LibStub`, and an event registered through a wrapper named `...Safe`. It
can't know names the engine defines when no Lua file and no generated doc mentions them. So a
global function the source never mentions is listed as `[API?]`, a question that doesn't fail the
check (`"api": { "strict": true }` makes it fail); the other findings (a method, a `C_` function,
an event, a template, a shim, another client's API) do fail. Names already seen in game are kept,
with build and date, in the plugin's `scripts/data/measured-globals.json` and count as present.
Two more files sit next to it, in the same layout (a `_comment`, then one block per flavor, each
entry with its build, date, evidence tag and reason): `banned-apis.json`, events an addon must never
register and functions it must never call (the `api` check fails on any use, with the reason;
events the docs tag `HasRestrictions` need no entry, the check reads the tag), and
`measured-secrets.json`, what the `secret` check needs that the docs don't say: methods and
functions measured secret (`"kind": "method"`, `"returnType": "boolean"`) and arguments that throw
on nil (`"kind": "nonNilArg"`, `"argIndex": 1`). A new fact on a new build is a line in one of
these files, never a change to the checks' code, and `--negative` plants a break for every entry.
When a later build's docs tag a method or function `measured-secrets.json` lists (`SecretReturns`,
`SecretWhen...`, `SecretIn...`), the `secret` check prints a `[NOTE]` that fails nothing: that
entry can go. A deliberate banned use (a probe that checks the refusal) goes under `api.known`. For
engine names in bulk, clone the lists the client itself dumped (Ketho's BlizzardInterfaceResources,
the branch of the same name) into `Documentation/BlizzardInterfaceResources-<branch>`: the check
then reads its global functions, events, frames, templates and widget methods too, and says so
(`+ client lists`). When those lists are from the same build as the UI source, a global in neither
fails outright; from another build, it stays a question, since the function may be newer than the
list. For
a "not found", `/dump Name` in game first, and add it to `api.known` only when it exists there (with
the user's go, like any edit of `addons.json` that turns a failure off).

The `secret` check follows a name in file order, from the call that set it to the next statement
that declares or assigns the same name again (a new `local`, a loop variable, a parameter, `a =`),
never across files. Its return types come from the generated docs: a truth test is asked of a
boolean only (a secret number passes one in game, a secret boolean raises), a length or a string
method of a string, a field of a table. A value right after `and` or `or` is handed on, not tested
(`local up = ok and Fn()` gives `Fn()`'s result back as it is), unless what follows tests the whole
(`if ok and Fn() then`); a declared source or `secretwrap()` has no declared type
and is asked all of them. Not followed: a value saved into a table or into saved
variables, the fields of rows inside a returned list, a value handed to a function of yours and
used there. Three settings teach it what your own code hands back:

```json
"secret": {
  "sources": ["MyLib.Pick", { "name": "MyLib.LiveStat", "results": [2, 3, 4] }],
  "tests": ["MyLib.IsSecret"],
  "guards": ["MyLib.Call"]
}
```

- `sources`: helpers of yours that pass a value the client may hide back to the caller as it came
  (a stat for a font string, an answer the engine picked). A name alone says every result may be
  secret; `results` lists the positions that may be, counted from 1, so a plain first result (a
  format string, an ok flag) isn't followed. A source matches a call written with that name or
  ending with it (`ns.MyLib.Pick(...)` matches `MyLib.Pick`), also through a local alias
  (`local Pick = MyLib.Pick`, `local Lib = ns.MyLib`). A line it finds says
  `("secret.sources" in addons.json)` where a documented function shows its tag.
- `tests`: helpers that answer "is this secret?" like `issecretvalue` does; matched by their full
  name, a call ending with it, or a local alias of it (`local IsSecret = MyLib.IsSecret`). Another
  function that happens to be called `IsSecret` is not a test.
- `guards`: helpers that call the function they are handed and give back a success flag first,
  like `pcall` (which is always followed, with `xpcall`): `MyLib.Call(UnitHealth, "target")` is
  then read as `UnitHealth("target")` with its results one place on.

List a helper only when its own comment or code says it may hand back a hidden value: a generic
wrapper such as a guarded call returns whatever it calls, and listing it turns every use into a
question.

The `combat` check is for a workspace that keeps one way to wait for the end of a fight (a queue
that runs, once the fight is over, what a fight forbids): every extra handler of that event is
one more place to keep right, and when several of them fire at once nothing decides which goes
first. `helper` is the function to use instead,
named in every line; `allow` lists the files that may register the event themselves (the helper's
own, a probe that only records when it fires), each one path from the addon's folder or from the
workspace, without case (`"Queue.lua"` is `<Addon>/Queue.lua` only, `"MyLib/Queue.lua"` or
`"<Addon>/MyLib/Queue.lua"` that file); `registers` names wrappers that register an event without
"register" in their name (matched by last name); `exclude` leaves folders out like the other
checks, `Libs` always. An event name kept in a variable, a list built other than as a table
written in the file, a `HookScript("OnEvent")` and an `OnUpdate` that polls `InCombatLockdown()`
aren't followed. It never runs on an addon that didn't opt in, so put the block on the addons that
use the helper, or in `checks` for all of them (an addon still on its own handlers then says
`"combat": "skip"`).

The `cvar` check is for a workspace that changes game options from addon code. When an addon sets
one while the game runs, the client tells Blizzard's own code inside that very call (the
`CVAR_UPDATE` event, the options' callback registry, an event of its own for some options), so
what those handlers store can be written in the addon's taint and stay that way until a `/reload`;
a protected action that reads it later can be blocked, out of combat too (reported on Retail for
the combined bags option and vendor sales). Measured on Forever 1.60.1 (build 71346, 2026-12-12)
for one option only: after an addon switched auto loot from a click, the copy the gamepad action
bar keeps stayed secure. So the check flags a risk, not a proven fault. The sure moment is
`PLAYER_LOGOUT`, which a `/reload` fires as well: the change applies at the next login. At the
addon's own load it helps only for an option no Blizzard code that loaded earlier listens to
already. `allow` lists the files that may set an option themselves (the addon's own helper that
waits for logout, a probe that restores what it changed), with the same path rules as `combat`;
`helper` only names that function in every line; `exclude` leaves folders out, `Libs` always. An
alias kept in a table field, a setter reached through a string and Blizzard's Settings API
aren't followed. Like `combat`, it never runs on an addon that didn't opt in.

The `internal` check is for a workspace that wants every read of Blizzard's internals to be a
choice someone made. Blizzard's frames and tables hold state its code worked out, on a client
that hides values from addons some of it was worked out from a hidden one, and nothing promises
the next build keeps a field's name or meaning. The check doesn't judge a read: it lists it, and
the addon that keeps it records the decision in `allow`. An entry names the `file` (the path from
the workspace, or its end), and may narrow to an `object` (the name the line prints, or its start
before a `.`, `:` or space), to `reads` (the field or getter names) and to `lines`; it carries a
`verdict`, `decided` (`YYYY-MM-DD`), `by` (who decided) and, best, a `why` in a sentence. The verdicts: `layout` (where a frame
sits, its size, whether it is shown), `api` (a documented getter called on Blizzard's object),
`probe` (a measuring tool, not a feature), `review` (kept for now, a decision still owed; the
summary counts them), and `grey` (a read the person approved on purpose; once `greyFiles` lists
files, only in those, so it can't spread). An entry that matches nothing any more fails the
check: a stale decision is removed, not kept. Quiet: writes (the `taint` check's), calls that only
act (`Show`, `SetPoint`, `AddLine`), a method tested for existence (`X.Method ~= nil`), documented
namespaces, `Enum`, `Constants`, ALL_CAPS names (constants, global strings), `AnchorUtil`, and the
names under `constants`. `callers` names the addon's own functions that call the function handed
to them first (like `pcall`), so `Guard(_G[name], ...)` is a call, not a global handed on; `frameSources` adds APIs that
hand over Blizzard's frames. A text heuristic leaning towards silence: a frame kept in a table and
read in another file, or handed to a function of the addon and read there, isn't followed.

`check.js --negative` proves the checks rather than the code: it needs a green run, then plants
one known break per check on a temp copy and reports `[CAUGHT]`, `[ESCAPED]` (exit code 1: the
check is blind, fix the check) or `[UNPROVEN]` (the check was skipped). For the `api` and `secret`
checks it also plants every entry of `banned-apis.json` and `measured-secrets.json` for the addon's
flavor (and one event the docs tag `HasRestrictions`) in one go, and each has to be named in the
report; an addon of a flavor those files don't cover gets no such row. Run it after changing a
check's settings in `addons.json`, after adding a check, and before trusting a long green streak.

Something the checks can't read is a failure, never a pass: no file to check, an addon declared but
missing on disk, an addon folder that isn't declared, an unknown option.

### The locale block

```json
"locale": {
  "overlays": ["frFR", "deDE"],
  "table": "ns.L",
  "files": ["Locales/enUS.lua", "Locales/*.lua"],
  "untranslated": ["OK"],
  "dynamicKeys": ["Built at run time"]
}
```

- `overlays`: the locales to check. The language your keys are written in is not one of them.
- `table`: where the strings end up once the locale files ran. `ns.L` is the addon's private table
  (the second value of `...`); `MyAddon.L` is a global.
- `files`: the locale files in load order, relative to the addon folder, `*` allowed in the file
  name. A pattern's matches load in name order and a file is loaded once, so name the base file
  first. Default: `<Name>_Locale.lua` then `<Name>_Locale_*.lua`.
- `untranslated`: keys allowed to stay as they are in every language. `dynamicKeys`: keys the code
  builds at run time, which the scan can't see. `whitelist`: a Lua file returning
  `{ dynamic = {...}, allowedUntranslated = {...} }`, relative to the workspace, for long lists.

The locale files are really run, once per overlay, with `GetLocale()` returning that overlay: the
expected shape is a base file that creates the table with a key-to-key fallback, and one file per
language that returns early unless `GetLocale()` matches. AceLocale-3.0 isn't supported.
`L["..."]` inside comments and other strings is ignored.

### Tests

`tests/test_*.lua` at the workspace root, plain Lua run without the game. A test loads the code it
exercises, stubs the game API it needs, and calls `check(condition, "what should be true")`.
`WORKSPACE_ROOT` holds the workspace path, and each file starts from a clean `_G`:

```lua
local ns = { L = setmetatable({}, { __index = function(_, k) return k end }) }
assert(loadfile(WORKSPACE_ROOT .. "/MyAddon/Core.lua"))("MyAddon", ns)
check(ns.FormatGold(12345) == "1g 23s 45c", "formats gold")
```

Test the logic that doesn't need the game (parsing, formatting, data rules). What only the game can
show (frames, events, taint) is checked in game.

## Flavor from ## Interface

init reads every `<Folder>.toc`, `<Folder>_<Suffix>.toc` and `<Folder>-<Suffix>.toc` (the names the
client itself loads) and maps each `## Interface` value:

| Interface | flavor |
|---|---|
| 100000 and up | `retail` |
| 50000 to 59999 | `mists` |
| 40000 to 49999 | `cata` |
| 30000 to 39999 | `wrath` |
| 20000 to 29999 | `tbc` |
| 16000 to 19999 | `forever` (WoW: Forever; 16001 was read off the 1.60.1 client) |
| 10000 to 15999 | `classic_era` (also Hardcore and Season of Discovery) |

The ranges come from Blizzard's usual `major * 10000` numbering. When a client ships with a number
that lands in the wrong bucket, fix `flavor` by hand: init won't touch it again.

## Check an API against the client's own UI source

An agent writing WoW Lua from memory mixes up clients: an API that exists on retail can be missing on
Classic, and the other way round. Blizzard's UI code is mirrored, one branch per client, at
`https://github.com/Gethe/wow-ui-source`. Branches seen on 2026-10-04: `live`, `ptr`, `beta`,
`classic`, `classic_era`, `classic_anniversary`, `forever` and their `_ptr` / `_beta` variants.

Clone the branch of each client you target into `Documentation/` at the workspace root, where the
`wow-api-lookup` agent looks:

```
git clone --depth 1 --branch <branch> https://github.com/Gethe/wow-ui-source.git Documentation/wow-ui-source-<branch>
```

| flavor | branch |
|---|---|
| `retail` | `live` |
| `forever` | `forever` (look in `Camelot/` folders first: that's what the client loads) |
| `classic_era` | `classic_era` |
| the progression Classic of the moment | `classic` |
| anniversary realms | `classic_anniversary` |

Then, before calling or keeping an API:

1. Search the API name in the clone of the branch the addon targets (`Interface/AddOns/Blizzard_*`
   and the `Blizzard_APIDocumentationGenerated` folder, which lists signatures). The
   `wow-api-lookup` agent does this for you.
2. If Blizzard's own UI calls it, copy how they call it: argument order, return values, the event
   they wait for first.
3. If it isn't there, don't assume it exists on that client, and don't assume it's gone either: the
   generated docs are incomplete. `/dump TheApi` in game settles it.

The source says what the client *declares*. Whether it works in game is only settled in game; write
down what you saw and when, so the next session doesn't re-learn it.

After a patch, `/wow-addon-dev:patch-diff` diffs that same clone between the last build you
reviewed and the latest one, and lists every changed symbol your addons use. Its mark is a local
git tag in the clone, `wow-addon-dev/reviewed-<branch>`, moved by `--mark` once you've read the
report. Changed API docs are named down to the member and the tag that moved (`Fields: specIconID
NeverSecret -> SecretValue`), predicates included. `--next` looks the other way: it compares live
with the test-realm branch (`forever_ptr` for Forever, `ptr` for retail) when that one carries a
higher build, so you see what the next patch changes for your addons before it ships. It marks
nothing, and it warns when the test branch mirrors another product than a test realm of the live
one: `forever_ptr` has mirrored Forever's old beta product since 2026-12-03 and previews nothing.
`--watch-branch <other>` compares live with any other branch Gethe mirrors (`ptr`, `ptr2`, `live`,
`beta`...), from the generated API docs only, since two clients' UI code differs everywhere: the
documented names your addons use that the other branch changed or doesn't document, the secrecy
and argument-tag changes on names both document (yours first), and the tag names and values the
other branch uses that yours has nowhere yet. That last list is where an upstream tightening
shows before it reaches your client (Retail 12.2's `SecretReturnTags=Quantity` on unit health and
power, and `SecretArguments=AllowedWhenTaintedIfTagged` with `SecretArgumentsRequiredTags=Quantity`
on status bar and curve setters, read on `ptr2` 12.2.0.71371 on 2026-12-15). It marks nothing and
goes with neither `--mark`, `--next`, `--from` nor `--to`.
For Forever, the `wow-forever-api` skill holds what's been measured so far.

The same clone feeds `/wow-addon-dev:api-study`, which studies the API surface itself rather than
the code that uses it. `scripts/api-study.js index` reads every entry of
`Blizzard_APIDocumentationGenerated` with its tags into `docs/research/apis.tsv`, sorted into
families by what a study asks of them (`takes-secret`, `never-secret`, `aspects`, `hidden`,
`access`, `predicate`, `neighbour` for an untagged entry among tagged ones, `restricted`, `no-hook`, and
`undocumented` for names only the client's own lists from wowless carry), and records the build
each entry was added or changed in, and whether the workspace's notes already name it. `plan`
gives the next slice, `show <api>` an entry with its nearest siblings and Blizzard's calls,
`mark` what a run concluded. A new build's changed entries come first in every plan. The doc files
whose table has no name are read too: the predicates (the conditions a tag such as
`SecretWhenUnitAuraRestricted` names, each with the entries that carry it) and shared structures
such as `SpellCooldownInfo`.

Between builds, `diff --from <build> --to <build>` compares the generated docs of two builds tag by
tag (from git commits of the clone, found by the build in Gethe's commit subject, or from folders),
and lists first the entries the ledger marks measured whose entry changed, directly or through a
structure they return, then the changed entries the addons call. `history` writes
`docs/research/apis-history.tsv`: for every entry, the build it first appeared in, each build that
changed it and what changed, the build it went away in. `show` and `plan` print an entry's line from
it.

## Habits that saved releases

These hold on every client.

- **Guard the risky call, never the block.** A `pcall` around a whole setup function turns one
  missing API into a feature that silently isn't there.
- **`local a, b = X and X:f()` keeps one value**: `b` is nil. Have functions whose several
  results you keep return a table.
- **When a data shape changes, find every reader**, not just the ones the first search shows.
- **Network values stay language-neutral.** Send canonical values and translate only what's
  displayed, or an English client and a French one won't agree on what they exchanged.
- **One way for data to flow**: network → memory → SavedVariables → UI. The UI reads the memory
  cache, never the network structures.
- **A state learned from the network must expire.** "Peer X is online", "version Y exists": if
  nothing refreshes it, it goes stale and stays wrong forever.
- **Don't spam players.** Send to the people concerned, grouped, never "to everyone" because of
  something that happened locally. Players notice, even when the messages are invisible addon
  traffic.
- **Match chat keywords on word boundaries**, or "LF" matches "woLF".
- **Edit the source, deploy a copy.** Never edit the copy inside the game's `AddOns` folder: the
  next deploy overwrites it.
- **Never rename an addon's folder** once published: the SavedVariables file depends on it.
- **Localize every piece of interface text.** A string hard-coded in one language is a bug for
  every other client.
