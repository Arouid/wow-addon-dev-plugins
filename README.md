# wow-addon-workspace

The Claude Code setup I use to write and maintain my World of Warcraft addons
([Crafting Order](https://www.curseforge.com/wow/addons/crafting-and-gathering-order-classic) and
[Ley Line / Elemental Convergence Tracker](https://www.curseforge.com/wow/addons/ley-lines-tracker)),
cleaned up so it works on your addons too.

## Where it's at

It's early. There are two plugins.

`wow-addon-dev` has these commands: `init` turns a folder into an addon workspace, `check` runs the
checks I use before every commit, `new-addon` creates an addon that passes them from the start,
`patch-diff` tells you after a patch what changed in Blizzard's UI code and where your addons use
it, `study` reads the API and the top addons' code and proposes updates to the skills, and
`api-study` goes through the API surface itself, one slice at a time, with the adversarial
researcher. It also carries what my sessions read before touching the API (see below).

`dev-workflow-core` holds the hooks that keep a session honest, on any project, WoW or not: your
checks run before Claude hands back and a failure sends it back to fix it, files and functions get
measured after every write, writes into folders you declared read-only are blocked. It does nothing
until a project has a `.claude/dev-workflow.json` (see [Guardrails](#guardrails)).

## Install

In Claude Code:

```
/plugin marketplace add Arouid/wow-addon-dev-plugins
/plugin install wow-addon-dev@finess-wow-addons
```

Then start Claude Code in the folder that holds your addon folders and run:

```
/wow-addon-dev:init
```

You need Node.js 20 or newer on your PATH. The scripts are plain Node with nothing tied to an OS,
but so far I've only run them on Windows.

## What init does

It goes through the top-level folders, keeps the ones with a matching `.toc` (`MyAddon/MyAddon.toc`,
or `MyAddon_Vanilla.toc` and the other names the client loads), and reads `## Interface` to work out
which client each addon targets. Then it shows you the plan and waits for your go:

```
Addons found (2):
  BagCounter                   retail (110205), classic_era (11507)
  MyAddon                      retail (110205)

Folders without a matching .toc, left out: Libs

Files:
  addons.json            create, 2 addon(s), 2 flavor(s)
  CLAUDE.md              create, with the wow-addon-dev section
  .claude/settings.json  create, add marketplace finess-wow-addons and plugin wow-addon-dev@finess-wow-addons
```

`addons.json` lists your addons and the client each one targets. Edit it as you like, since init
only ever adds to it. In `CLAUDE.md` it writes a short section between two markers and leaves the
rest of the file alone. In `.claude/settings.json` it enables the plugin for that folder.

Run it again whenever you add an addon folder. It won't run inside the game's `Interface/AddOns`
folder, or inside an addon folder (run it one level up, in the folder that holds your addons).

## The checks

`/wow-addon-dev:check` runs nine of them on every addon marked active in `addons.json` (one only where you ask for it):

```
== Hello ==
  [OK]   syntax  4 file(s) checked, 0 error(s)
  [OK]   toc     2 .toc file(s), same Lua files in each
  [FAIL] size    3 file(s) checked, 1 over the limit
         [FUNCTION] Hello/Core.lua:12 OnEvent(): 74 lines (max 60, +14)
  [OK]   locale  12 key(s) used, 2 overlay(s), 0 blocking problem(s), 1 missing translation(s) (warning only), 0 dead key(s)
  [FAIL] api     1 name(s) not found in the UI source (forever 1.60.1.71346)
         [API forever] Hello/Chat.lua:53 SendChatMessage(): only in a Blizzard_Deprecated shim: ...

== tests ==
  [OK]   tests   2 file(s), 18 check(s) passed, 0 failed
```

Syntax is checked with the same Lua 5.1 the game runs, so `//` or `goto` that a modern Lua would
accept get caught. The `.toc` check catches a BOM, a listed file that isn't in the folder, and two `.toc` files that
don't load the same Lua files. Size flags functions over 60 lines and files over 500, the point where I stop being able to
change something without breaking something else (an agent too). Locale runs your locale files for
each language and fails on a translated string whose `%s` or `%d` don't match the key's, which
would make `string.format` error in game. A `L["..."]` the code uses that a language lacks is only
counted, since players still read the key; with `"missing": "fail"` in the addon's `locale` block,
each one is listed with the line it's used on and fails the check. Api looks up every Blizzard name the addon calls (functions, methods, `C_` functions,
`Enum` tables, events, frame templates) in Blizzard's own UI code for the client the addon targets,
the clone `patch-diff` already uses: a typo, a name that only another client has, or one that
survives only as a deprecation shim fails, each with its reason. It can't see names the engine
defines without any Lua mentioning them, so a global function it can't find is a question
(`[API?]`, the check stays green) rather than a failure, something to `/dump` in game, and
`"api": { "known": [...] }` in `addons.json` records the ones that turned out to exist. To close that gap, clone the lists the client itself
dumped ([Ketho/BlizzardInterfaceResources](https://github.com/Ketho/BlizzardInterfaceResources),
the branch named like your client) into `Documentation/BlizzardInterfaceResources-<branch>`: the
check reads them as a second source, and when they are from the same build as the UI code, a global
found in neither fails. Tests are
plain Lua files in `tests/` that run without the game.

Two more checks read the code against the same clone. Secret flags arithmetic, a comparison or a
concatenation on the result of a function the generated docs tag as possibly secret (`UnitHealth`
and the like), or of `secretwrap()`: the client throws on those, usually in combat, where you can't
see why. Your own helpers that hand such a value on can be declared in `addons.json`
(`"secret": { "sources": [...], "tests": [...] }`), and are then followed the same way. Taint flags
an assignment into a Blizzard global, table or named frame. Both give places to look at, and both
take `"known": [...]` or `"skip"` in `addons.json`, per addon or for all of them in a top-level
`"checks"` block.

Combat, cvar and internal are the ones you opt into. If your addons wait for the end of a fight through one
helper of yours, name it (`"combat": { "helper": "MyLib.AfterCombat", "allow": ["MyLib/Queue.lua"] }`)
and any other place that registers `PLAYER_REGEN_ENABLED` is listed. With `"cvar": { "allow": [] }`,
every place that changes a game option while the game runs is listed: Blizzard's handlers for that
option run inside your call and can keep what they store tainted until a `/reload` (reported on
Retail; on Forever the one option measured, auto loot, stayed clean), so set it at
`PLAYER_LOGOUT` instead (or through a helper of yours whose file you allow). With
`"internal": { "allow": [] }`, every place that reads Blizzard's own frames and tables is listed (a
field of `PlayerFrame`, a getter on a nameplate's frame, a global picked at run time through `_G`,
the arguments of a hook on Blizzard's code): those hold state Blizzard's code worked out, some of
it from values the client hides from addons, so a read there is a decision to record, not an
accident. Each one you keep goes in the `allow` list with a verdict, a date and who decided.
Without their block the three show `[SKIP]` and never fail.

`/wow-addon-dev:check --negative` checks the checks: on a throwaway copy of the workspace it plants
one known break per check (a line Lua 5.1 can't parse, a BOM, a listed file that isn't there, an
over-long function, an untranslated text, a method Blizzard doesn't have, arithmetic on a secret health value, a field
written on `UIParent`, a frame of its own waiting for the end of a fight, a field read off
`WorldFrame`, a failing test) and
demands that each check turns red. `[ESCAPED]` means a check stayed green on broken code, and
`[UNPROVEN]` that it was skipped, so it protects nothing yet.

The checks need [Elune](https://github.com/Meorawr/elune/releases), a Lua 5.1 built to behave like
the game's (MIT, builds for Windows, macOS and Linux). Unzip the archive for your system into
`tools/elune` in your workspace (the folder inside it can stay as it is), or set `WOW_ELUNE_DIR` to
wherever you put it. On macOS and Linux the program is `bin/lua5.1`; `chmod +x` it if your system
won't run it. The macOS build is an Intel one: Apple Silicon Macs run it through Rosetta
(`softwareupdate --install-rosetta` if it isn't installed). It also can't find its own library
as shipped, so the checks point it there; nothing to do on your side.

The checks run on Windows, Linux and macOS on every change, with the same Elune archives. If the only Lua around is 5.4, the checks stop and
say so rather than give you a green result that means nothing.

Translations are only checked for an addon whose entry in `addons.json` has a `locale` block, and
the `workspace` skill shows how to write one. Without it the addon shows `[SKIP]`, not `[OK]`.

## A new addon

```
/wow-addon-dev:new-addon BagCounter --title "Bag Counter"
```

It shows what it's about to create and waits for your go: a `.toc`, a core file with saved
variables and a `/bagcounter` command, locales (English keys, French, German and Spanish), a test
in `tests/` that runs without the game, a `docs/verified-in-game.md` log for what you've actually
seen work, and the addon's entry in `addons.json`. Then it runs the checks on it. The `## Interface`
number comes from `addons.json` or from `--interface`; it's never guessed. Add `--git` to make the
addon its own repository.

## After a patch

```
/wow-addon-dev:patch-diff
```

Add `--next` to look ahead instead: when the test realm's branch (`forever_ptr`, `ptr`) carries a
higher build than live, it reports what the next patch changes for your addons, and marks nothing.
It warns when that branch mirrors another product than a test realm of the live one: `forever_ptr`
has mirrored Forever's old beta product since 2026-12-03, so for Forever it previews nothing.

It compares the last build of Blizzard's UI code you reviewed with the latest one
[Gethe/wow-ui-source](https://github.com/Gethe/wow-ui-source) published for the client your addons
target, then searches your addons for every symbol that changed. What touches your code comes first,
with the lines that use it:

```
[1] TOUCHES YOUR CODE: changed at Blizzard AND used in your addons (3)
  added  global set  WOW_PROJECT_ID = WOW_PROJECT_CAMELOT;   <- Blizzard_ProjectConstants/Camelot/ProjectConstants.lua
      CraftingOrderClassic/CraftingOrderClassic_Compat.lua:248   local id = _G.WOW_PROJECT_ID
```

That's a real one: Forever build 70170 set `WOW_PROJECT_ID` to 18 in a new file, and my addon's
client detection went silently wrong. The report puts a changed global first for that reason. Once
you've read it, `--mark` records the build as reviewed so the next run starts from there. It only
sees the UI code: data and server changes you still check in game.

The first run asks you to clone the branch for your client into `Documentation/` (it gives you the
command).

## Studying the API and the top addons

```
/wow-addon-dev:study
/wow-addon-dev:study --top 30 aura reads in combat
/wow-addon-dev:study --repo someone/SomeAddon
/wow-addon-dev:study --status
```

It hands the job to the `wow-researcher` agent, in its addon-study mode. The agent starts from
`docs/research/knowledge.md` in your workspace (what earlier runs and your own research already
found, so it doesn't rediscover it), runs `patch-diff` for the API side, then keeps a ledger of the
addon repositories for your client in `docs/research/repos.tsv`: GitHub code search on the `.toc`
`Interface` lines, CurseForge downloads when it has a browser to read them with, and which commit of
each repo it last read. Every run reads only what's new or pushed since: the best-ranked repos first.

Before reading a repo it checks the license and any `AGENTS.md` or `CLAUDE.md` that refuses AI use,
following the rules in your workspace's `CLAUDE.md`, and records a refusal so it never reads that
repo again. What it finds goes into a dated report in `docs/research/runs/` with the proposed edits
to `wow-forever-api` and `forever-techniques` written out, each with its source, license and status.
It never edits the skills itself, and nothing it reads becomes "measured" until you've seen it in
game. The bookkeeping is `scripts/study.js` (`discover`, `plan`, `mark`, `import`, `status`) if you
want it without the agent.

### Checking spell and item IDs

```
node <plugin>/scripts/gamedata.js spell 1459 1460 1461
node <plugin>/scripts/gamedata.js search spell Arcane Intellect
node <plugin>/scripts/gamedata.js item 5350 --json
```

`gamedata.js` asks Blizzard's Battle.net web API (through
[@pinta365/blizzard_api](https://github.com/Pinta365/blizzard_api), MIT, which knows the Forever
namespace) what a spell or item ID is on the client you target: name and tooltip text for a spell,
name, quality, levels and class for an item, and every ID behind a name. It answers "is this vanilla
ID still the right one on Forever?" without logging in. It is the web API, not the in-game Lua API:
it says nothing about what an addon may call or read, and a spell comes back as tooltip text, so a
duration is whatever the tooltip says.

It needs two things, and tells you so if they're missing:

- the package, installed where git won't see it:
  `npm install --prefix tools/gamedata @pinta365/blizzard_api@0.9.1` from the workspace folder;
- a Battle.net API client from <https://develop.battle.net/access/clients>, as `BLIZZARD_CLIENT_ID`
  and `BLIZZARD_CLIENT_SECRET` in the environment or in a `.env` file at the workspace root. Keep
  `.env` git-ignored: the script refuses to read one that git tracks.

## Studying the API surface, with the adversarial researcher

```
/wow-addon-dev:api-study
/wow-addon-dev:api-study --slice never-secret --top 20
/wow-addon-dev:api-study --system DamageMeter
/wow-addon-dev:api-study --status
```

`study` learns from other people's addons; `api-study` reads the client itself. Blizzard's generated
API documentation tags, function by function and field by field, what the client hides from addon
code and when: a function that takes a hidden value, a field declared never hidden, a widget getter
sealed once a hidden value went in, a read that raises under a restriction. `scripts/api-study.js
index` reads every entry of that documentation from your `Documentation/wow-ui-source-<branch>`
clone into a ledger, `docs/research/apis.tsv`, sorted into families by the question a study asks of
them, with the build each entry appeared or changed in and whether your notes already name it. The
client's own lists from [wowless](https://github.com/wowless/wowless) (MIT), when cloned next to it,
add the names the docs leave out.

Between two builds, `scripts/api-study.js diff --from 70532 --to 70707` compares the docs tag by tag
(read from the clone's git history, so the clone stays where it is) and lists first the entries your
ledger marks measured whose entry changed, then the changed entries your addons call, then every
secrecy tag that moved (`DamageMeterCombatSource: specIconID NeverSecret -> SecretValue`).
`/wow-addon-dev:api-study --diff` runs it on the newest build. `scripts/api-study.js history` keeps
`docs/research/apis-history.tsv`: for every entry, the build it appeared in, each build that changed
it and how, the build it went away in.

A run takes one slice (a new build's changed entries first) and goes through three agents. The
`wow-researcher`, in its api-study mode, reads each entry with its nearest siblings and the places Blizzard's own code calls
it, and writes a brief. The `adversarial-researcher` asks of the brief what the engine can draw from
a hidden value with no Lua work on it, and which read might answer plain where its neighbours don't.
The `wow-researcher` then checks every claim against the source line by line, sorts what can be
built (display only) from what is borderline (a gap in the seal: measured at most, and you decide)
and what crosses a line (dropped, with the reason), writes the read-only probes to run in game, and
marks the ledger so the next run starts where this one stopped. The report lands in
`docs/research/api-runs/`. Nothing in it is measured until you've run the probes.

The ledger works without the agents too: `index`, `plan`, `show <api>`, `mark`, `slices`, `status`.

## What Claude reads

Skills load when the subject comes up, and agents are helpers Claude can hand a job to:

- `wow-forever-api` holds what I measured on the WoW: Forever client while porting two addons to it
  during the beta: the Classic APIs that are gone and fail without an error, taint and protected
  frames, secret values, which channels swallow addon messages, professions, mail. Every fact has
  its date. A lot of it holds on retail too, since Forever runs the same UI layer.
- `workspace` explains the layout, the checks, and the habits that saved my releases.
- `curseforge-copy` keeps your CurseForge page and changelog from sounding like a chatbot wrote
  them.
- `chat-output` keeps your addon out of the player's chat. It only answers what the player just
  did, says nothing at login except after an update, and never prints a line per cast or per
  event. It came from a comment a player left on one of my addons: "Too much chat spam, and the
  /ley signal off just turns itself back on."
- The `wow-researcher` agent looks an API up in Blizzard's UI source for the client your addon
  targets (clone [Gethe/wow-ui-source](https://github.com/Gethe/wow-ui-source) into
  `Documentation/wow-ui-source-<branch>`), and never treats a missing doc entry as proof the API is
  gone. That lookup is its default mode. Its two study modes are below; each one's procedure sits in
  `research/` and loads only when that study runs, so a lookup stays small.
- The `api-gotcha-reviewer` agent reads your diff before a release and flags the traps above, each
  with the measured fact behind it, plus any new chat line that breaks `chat-output`.
- In its addon-study mode, `wow-researcher` studies the API and the top addons' code and proposes
  skill edits (see [Studying the API and the top addons](#studying-the-api-and-the-top-addons)).
- The `adversarial-researcher` agent takes over wherever a value comes back hidden: it looks for a
  plain signal or a widget that shows the value without reading it, each with a read-only probe.
- In its api-study mode, `wow-researcher` studies the API surface slice by slice with it (see
  [Studying the API surface](#studying-the-api-surface-with-the-adversarial-researcher)).

## Guardrails

```
/plugin install dev-workflow-core@finess-wow-addons
```

Then, in a project:

```
/dev-workflow-core:setup-project
```

It measures the repository, writes `.claude/dev-workflow.json` with limits that don't complain
about everything, wires your test command if you have one, and tries the size guard on your
biggest file. Start a new session for the hooks to load.

What each guard does, its limits, and the agents and skills that come with it:
[plugins/dev-workflow-core/README.md](plugins/dev-workflow-core/README.md).

## Why a workspace

An agent writing WoW Lua from memory mixes up the clients: retail, Classic Era and the rest don't
share the same API, and the model can't tell which one it remembers. Blizzard's UI code is public,
one branch per client, at [Gethe/wow-ui-source](https://github.com/Gethe/wow-ui-source), and the
`workspace` skill has Claude check an API there before using it. The source can't tell you whether
something taints the UI in combat, though. You find that out in game, and it's worth writing down
with the date you saw it.

## Developing

```
WOW_ELUNE_DIR=/path/to/elune npm test
```

Without `WOW_ELUNE_DIR` (or a Lua 5.1 on your PATH), the tests that run Lua are skipped and say so.

## License

MIT
