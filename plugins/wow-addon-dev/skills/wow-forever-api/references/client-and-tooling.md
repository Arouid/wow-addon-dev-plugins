# The client, SavedVariables and tooling

## The beta crashes on its own

Seen in the client's `Errors\` folder from 2026-09-17, before any of our addons were installed:
recurring graphics assertions (`CAS_LOCALITY_ERROR`, `texture->GetSize() ==
texturePool.resolution`, `GxResourceStateTracker.h:419`) and Lua errors in Blizzard's own
`Camelot/` files (`PaperDollFrameStats.lua:286`). Typical symptom: action bars and unit frames
"gone", actually **there but empty** (a failed texture binding, not a `Hide()`), fixed by
`/reload`. An addon bug reproduces the same way every time. Crash reports have a "Lua Stack"
section the dialog doesn't show: always read it. Crashes with different signatures
(autocompletion, GxDevicePrism, TurnOrActionStop) shouldn't be lumped together.

## SavedVariables

- **Per ACCOUNT, not per character**: two characters on the same account don't make a network test,
  and two clients on the same account at once corrupt the database.
- **The September 2026 loading outage, fixed on 2026-09-25.** The client WROTE the files but didn't
  RESTORE them on load (worked out by the `nobewayo/ForeverSVFix` repository). What still holds if
  it comes back:
  - it **can't be detected from inside**: `MyDB == nil` means "not restored" just as much as
    "first install", and telling them apart would need persistence. A warning to the player can't
    be honest;
  - **no fallback channel**: an addon CVar (`C_CVar.RegisterCVar`) returns `nil` after a full
    restart (measured 2026-09-23);
  - what survives: data **shipped in the package** (a table in a `.lua`), a **text export** the
    player copies;
  - during the outage, any scenario checked after a `/reload` is invalid.
- **A SavedVariables file can vanish** (seen three times, once emptied without a single write from
  us, cause unknown): copy what you need as soon as you read it, and copy the file before
  launching the client again.
- **Never store binary or compressed data in SavedVariables**: Auctionator's price database (a 60 KB
  binary string) came back empty while Questie (7.5 MB of text) reloads intact (reported
  2026-09-21, not proven from the disk).

## `.toc` and reloading

- **On Forever, a new `.lua` added to the `.toc` loads on `/reload`** (measured with a canary file
  on 2026-09-26, confirmed again 2026-09-30). A **brand-new addon** in the folder still needs a
  restart. You can deploy with the client open.
- On **Era** (measured 2026-06-29) it was the other way round: a full restart for any new file.
- **Never `/reload` while a deploy is still copying files**: the addon loads half-copied (a library
  missing, errors in a chain). Wait for the copy to finish.
- `.toc` metadata (icon, compartment) is read at client launch.

## Lua 5.1 and validation

The client runs **Lua 5.1**. A system `luac` is usually 5.4: it accepts syntax WoW refuses. The
judge is **Elune** (`github.com/Meorawr/elune`, Lua 5.1 built to WoW's specs), which
`/wow-addon-dev:check` uses. To check that a file *runs* (not just that it parses), execute it with
Elune's `lua` under a harness that stubs the game, like the workspace's `tests/`.

## Measure before deducing

A hidden column, a frame that seems missing and an empty frame all look the same on screen. A few
trace lines written to SavedVariables answer in one round trip what deduction chases in five. Two
rules learned: a trace must **never** be able to break what it observes; and when you take a job
away from a module, check that another one **picks it up** (removing one module's refresh left a
column nobody refreshed any more).

## The Battle.net web API doesn't publish Forever's realms or guilds (yet)

**2026-11-16**, client-credentials token on `eu.api.blizzard.com` and `us.api.blizzard.com`, while
looking for a guild roster a Discord bot could read:

- **A `forever` namespace exists.** `static-forever-eu` answers `/data/wow/playable-class/index`
  and `/data/wow/playable-race/index`, `dynamic-forever-eu` answers `/data/wow/region/index` (all
  200). A namespace the API doesn't know answers 403 (`dynamic-camelot-eu`, `static-camelot-eu`);
  `forever` answers 404 on a missing resource.
- **No realm is published.** `/data/wow/realm/index` and `/data/wow/connected-realm/index` answer
  404 in `dynamic-forever-eu` and `-us`. The live realm id 6948 (from `GetRealmID()`) is no
  connected realm in `dynamic`, `dynamic-classic`, `dynamic-classic1x`, `dynamic-classicann` or
  `dynamic-forever`, in either region, and no realm slug in their indexes contains `cam`.
- **So no guild either.** `profile-forever-eu` `/data/wow/guild/{realm}/{guild}/roster` answered 404
  for a real guild under every slug form of its realm we tried (`camwoweu4realm4pvp`,
  `camwow-eu4-realm4-pvp`, `cam-wow-eu4-realm4-pvp`, …), as it does for a made-up guild.

To list a guild's members today, read them in game and export them yourself: `C_Club` or
`GetGuildRosterInfo`, both measured (see "A guild's roster" in `chat-channels-and-communities.md`).
Check again some day: once `realm/index` answers in `dynamic-forever-eu`, the profile data may
follow.

## Watching for a new client build

Checked 2026-12-13 against the git history of each source.

- **Gethe/wow-ui-source, branch `forever`, is the signal to watch.** One commit per client build,
  its subject naming the build (`1.60.1 (71346)`). The commit times all fall on :01, :16, :31 or
  :46 past the hour, so the export most likely polls Blizzard's CDN every 15 minutes. Builds came
  every 3.5 days on average from 70338 (Oct 10) to 71346 (Dec 9), never more than 11 days apart.
  A `git ls-remote https://github.com/Gethe/wow-ui-source.git refs/heads/forever` costs nothing and
  says whether the head moved.
- **`forever_ptr` previews nothing.** Since 2026-12-03 its export workflow mirrors
  `wow_classic_beta`, Forever's old beta product, not a test realm of the live product `wowf`. It
  stopped at 71091, the same docs as live, and was never ahead. `patch-diff --next` warns about it,
  and there is no Forever preview branch to use instead.
- **Only Gethe's generated docs carry Forever's secrecy tags** (`SecretArguments`, `NeverSecret`,
  `SecretWhen…`, the predicates). Ketho's BlizzardInterfaceResources lists names only; it once had a
  build 20 hours before Gethe (70532) but skipped 71309 and 71346. wowless keeps the client's own
  lists with `restricted` flags, signatures, CVars and enums, no secrecy tag, and followed Gethe by
  14 hours to 2.5 days.
- **On a new build**, from the workspace: `scripts/api-study.js diff --fetch` compares the build the
  API ledger was last indexed on with the branch's head, tag by tag, and lists first the measured
  facts whose entry changed (probe them again), then the changed entries your addons call; then
  `scripts/api-study.js history` adds the build to `docs/research/apis-history.tsv`. A changed tag
  is a reason to measure again, not a measurement, and server hotfixes never show in the docs.

## Commands you give the player

- `/run`: **255 characters at most**, prefix included. Past that, the input box cuts silently and
  Lua raises "unfinished string near '<eof>'". For longer code: define a prefixed global function
  on a first line, call it on the next.
- **The chat box doubles `|` characters** typed or pasted: `m:match("|H...")` never finds anything.
  Write `\124`. One line per paste.
