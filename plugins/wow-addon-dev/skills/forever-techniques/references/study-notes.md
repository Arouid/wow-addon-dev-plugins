# Study notes: sections 6 to 20 of forever-techniques

Dated notes from reading other addons, Blizzard's source and our own runs. They were sections 6 to
20 of `SKILL.md` and keep their numbers, so "section 16" still means the same thing everywhere.
Files named here sit beside this one. Open a section when the index in `SKILL.md` sends you to it.

## 6. Learned from EllesmereUI

EllesmereUI (Ellesmere, v9.4, "all rights reserved") is the most complete Forever UI suite and its
comments explain a lot. `forevercoreskill.md` summarizes them **in our own words** with the
file of each; read the original there. The headlines:
- **Engine aura containers** (`CreateFrame("AuraContainer")`): the engine draws auras from FILTERS,
  secret or not, in instances too: the way to show auras where Lua can't read them.
- **Conditional visuals with no reading**: nested containers make a tint appear only while every
  listed debuff is present (AND logic, engine-side).
- **Secret sinks and never-secret signals**: which setters take secrets, which values never turn secret.
- **Threat is readable on Forever** through `"target"`, not on nameplate tokens; UnitIsUnit under
  identity restriction; the 12.1 script watchdog.
- **Stack counts** are plain in the open world and hidden in instances (not secret everywhere).
- 10.1.1 was read in depth in December 2026: section 16.

## 7. Learned from other installed addons

`addon-lessons.md`: installed addons read and license-checked 2026-10-10, summarized in
our own words. Whether to read a third-party addon, and how its license or AI-use notice is handled,
follows the workspace's `CLAUDE.md`; whatever lands in this skill and its references stays in our
own words, with no copied code or text, and credits the author. Headlines:
- A SECRET spell ID still gives its icon and name (`C_Spell.GetSpellTexture` / `GetSpellName` take
  secrets) and `UnitSpellTargetName` shows who a cast targets: display-only, works in battlegrounds.
- `UnitAffectingCombat("player")` can flip before `InCombatLockdown()`: a last window for secure changes.
- Secrets keep their Lua type; `..` takes them, `table.concat` throws; never store them in Blizzard tables.
- The combat log can't even be registered on Forever; nameplates scale with distance; Frost Nova
  freezes short of 10 yd.

## 8. Hooking Blizzard's Cooldown Manager

`cooldown-manager.md`: the four viewers, why hook them (Blizzard's untainted items see
secrets and raise engine edges: available, charge gained, aura applied/removed, pandemic (this
edge never fires on Forever, which has no pandemic window: section 16), on
cooldown, even with no alert set), and the ten rules (post-hook per frame at acquire, never write
onto Blizzard frames, pooled frames move, read state from the item, tiny hook bodies, the player's
layout is theirs...).

`cooldown-manager-centered.md`: what Cooldown Manager Centered v5.7.8 (its Forever build,
"all rights reserved", own-words notes) teaches. Headlines:
- **Eleven rules for engine aura containers**: style the button ONLY inside `initializeFrame`; a
  child texture inherits the button's secret visibility (a free conditional visual); anchoring a
  protected aura protects your frame; no creation in combat; target containers need a nudge on
  target change.
- Edges from hooks: buff active/inactive, pandemic, ready flash, proc glow, action key presses.
- Frame identity → `cooldownID` → static info stays readable while the live spell ID is secret.
- Per-file `[AllowLoadGameType camelot]` tags let one .toc serve Retail and Forever.

## 9. Learned from Plater (and Blizzard's aura container code)

`plater.md`: Plater Nameplates (master 2026-10-10, `## Interface-Camelot: 16001`, "all
rights reserved", own-words notes), plus Blizzard's own container code it led to. Headlines:
- **Pre-create containers out of combat and lend them** to plates (`SetParent`), disabled when idle.
- **OR logic engine-side**: two groups, the main one excluding what the include group shows.
- The full candidate-filter list, sort methods, the processing policy, and `AddDispelTypeTexture`
  (a border the engine colors by dispel type).
- Detect features, not versions: `C_XMLUtil.GetTemplateInfo("CustomAuraContainerTemplate")`.
- `C_CurveUtil.EvaluateColorValueFromBoolean` per color channel; secret "is target/focus" → false.

## 10. Learned from Enhance QoL

`enhanceqol.md`: Enhance QoL 13.9.0's Forever-only build ("all rights reserved", own-words
notes). Headlines:
- **Engine-run aura animations**: hand your animation groups to an aura button; Blizzard plays them
  when the aura shows or enters its pandemic window. Plus the button's full display kit.
- **Per-aura filter test** with a plain boolean; restriction state with its Activating step;
  `UNIT_AURA_BLOCKED`; `ShouldSpellAuraBeSecret`.
- **"Cooldown finished" as an event** from an invisible engine cooldown.
- Damage meter on Forever: secret in combat, walkable tables, per-spell data after.
- It and Cooldown Manager Centered DISAGREE on creating containers in combat: follow the stricter
  rule until measured.

## 11. Learned from TargetedSpells

`targetedspells.md` (GPL-3.0: ideas, not code): enemy casts on nameplates and whom they
target, entirely on secret values: `PlayerIsSpellTarget`, nil-test of `UnitSpellTargetName`,
`IsSpellImportant`, nested `SetAlphaFromBoolean` as AND, cast-ID pairing, 4-unit event shards, and
`nameplateShowOffscreen` (off-camera casts have no duration without it).

## 12. Learned from MiniAuras

`miniauras.md` ("all rights reserved", own words): the full filter-token vocabulary with
`!` negation and MiniAuras' rules for it; four unit states with no event that change filter
results (poll them); kicked-vs-ended from the interrupter GUID's nil-ness, with the kicker's name
and class from the secret GUID; a dev probe that scans every spell ID for the game's CC / Important
flags. It DISAGREES with Forever's source on what an unusable `includeSpellIDs` does: probe it.

## 13. Learned from the open-license addons

- `decursive.md` (GPL, ideas only): **a unit's square colored by its worst dispellable
  debuff, engine-side**: one container per unit, one `"HARMFUL"` slot per cure priority with
  `includeDispelTypes`, a white texture through `AddDispelTypeTexture` (style PreserveAsset, a
  `customDispelColorMap` / step color curve). Plus: never say "nothing to cure" while auras are
  secret; a secret image via a `|T...|t` text escape; aura sounds need exact public spell IDs.
- `grid2.md` (zlib): color a timer by remaining time with a color curve on the duration
  object; an alpha set from a secret makes every child's alpha secret (breaks glow libraries).
- `threatclassic2.md` (MIT): threat on `"target"` readable, `targettarget` secret; the
  melee-range ratio; encounter-name filters when unit names are secret.
- `battlegroundenemies.md` (GPL): the scoreboard roster, `UnitName`'s PvP exemption
  (conflicts with our measurement), `UnitIsEnemy` secret → `UnitFactionGroup` / `UnitIsFriend`, no DR
  in battlegrounds; Capping's timers from area POIs, widgets and system chat.
- `whatstraining.md` (MIT): Forever trainer prices (Honored 10 %, Friendly full, tomes
  full), `C_Reputation.GetFactionDataByID`, joining the spellbook through `EventRegistry` callbacks,
  `hooksecurefunc` misbehaving with `taintLog` on.
- `betterblizzplates.md` (all rights reserved; + AdvancedInterfaceOptions): health
  thresholds via `UnitHealthPercent` + curve; plate scale follows the CAMERA distance; tracing who
  set a CVar (`debugstack` can be secret).
- `weaponswingtimer.md` (GPL): `C_SwingTimer` (`PLAYER_SWING`, range by swing type and
  its event), enemy swing cadence from `UNIT_COMBAT` on yourself.
- `betterblizzplates.md` also covers BetterBlizzFrames: Blizzard's target / focus frames
  use aura containers on Forever (`SetMaxBuffs`, `SetMaxDebuffs`), hook arguments can be secret,
  function attributes set by addons run tainted (use `"togglemenu"`).
- `northernsky.md` (all rights reserved): secret numbers in one format call, secret text
  sizes, speaking secret text.
- `everauras.md` (GPL-2.0: ideas only, unless Context goes GPL-compatible): **a
  WeakAuras for Forever that works in combat** — the closest thing to Context — with geometry gates,
  learned aura IDs, DoT durations from descriptions, plain `IsSpellInRange` in combat, secret power
  even out of combat, and a probe addon (ForeverDevInfo) worth mirroring in Mage Kit.
- `foreverauras.md` (GPL-2.0, reusable in Context): a second WeakAuras for Forever with
  the same gates, plus Total Duration gates, centred rows from half-size "shadow" containers,
  stand-ins in mixed groups, and a CC BY 4.0 spell-rank source (talentsforever.com).
- `kethodoc.md` (MIT): dumping the live client's API, events and CVars; **CVars that
  force addon restrictions** (`addonCombatRestrictionsForced`, `addonPvPMatchRestrictionsForced`...):
  if players can set them, BG / instance secrecy can be tested anywhere → **candidate**.
- `spellactivationoverlay.md` (MIT): proc alerts as engine aura slots built from your
  OWN XML template (`templateNames`), chosen per spell by `C_Secrets.GetSpellAuraSecrecy`.
- `doesitdie.md` (MIT): an author's verified table of hidden vs readable values (target
  health secret even out of combat, combo points secret, `UNIT_COMBAT` amounts readable on its
  build, but secret since 70755: see `dec-2026-sweep.md`),
  StatusBar comparisons, `curve:Evaluate(secret)` erroring; plus TrufiGCD and tullaRange.
- `tellmewhen.md` (GPL-3.0: ideas only): the "restricted mode" aura model (no
  enumeration in combat, only lookups by identifier; caches stale when combat ends without
  `UNIT_AURA`), the access stamp that blocks EVERY call on aura buttons, recycling groups / slots by
  index, rule-formatted secret timers, a secrecy panel telling users what works in combat; Forever
  has no `UNIT_HEALTH_FREQUENT`.
- `priestly-magely.md` (MIT): two buff managers with probes and dated measurements:
  **auras are unreadable in combat for every unit** (index reads throw, by-name returns nil),
  Fortitude 3600 s, secure snippets broken, addon CVars not persisted, talents unreadable.
- `buffwarden.md` (MIT): a missing-buff helper: never ask while auras are secret ("unknown", never "missing"), weapon enchants readable mid-fight, OWN talents readable through `C_Traits`, `UnitInRange` secret (let the click decide range).
- `usefulplates.md` (GPL-3.0: ideas only): "next swing" abilities lie about range (Heroic
  Strike true at 30 yd); hunter range ladder with items; absorbs secret → StatusBar overlay; combo
  points live on the target; the client loads a `_Mainline.toc` on Forever when both exist.
- `wanteddeadordead.md` (MIT): world PvP enemy awareness compared with Mage Kit's: a
  stricter stealth test, `UNIT_TARGET` rescans, the PvP flag event, honorable kills via statistic
  588, Battle.net sharing across factions, secure rows kept in combat with alpha-only health bars.
- Unbuffed, in `buffwarden.md` (MIT): `GetUnitAuraBySpellID` keeps answering in combat
  for Blizzard's whitelisted long-term raid buffs; ID proves presence only (ranks), name decides
  absence; three-value answers, nil never drawn as missing.
- `bazui.md` (GPL-2.0-or-later, reusable in Context): secrets forbid comparing, arithmetic
  AND truth tests (secret booleans can't go in an `if`); secret colors draw black; aura reads refuse
  and `pcall` can't catch it; ask per aura index; interruptible is secret on every unit but you and
  your pet (color by `SetVertexColorFromBoolean`, decide only whether YOU can kick).
- `warlock-addons.md` (MIT / Apache-2.0 / GPL-2.0+, read 2026-12-10): the Forever
  Warlock addons: DoTs by engine aura slots with `includeSpellIDs`, or remembered from your casts
  with the aura instance-ID list as a side channel; Nightfall from Shadow Bolt's `castTime` reading 0;
  shard deletion on the next hardware event; the pet spellbook only while the demon is out.
- More in `addon-lessons.md`: your layer from creature GUIDs (RareNet; **broken since
  71037**, GUIDs are obfuscated: use `UnitPhaseReason`, see `dec-2026-sweep.md`), **mana regen facts** (FullManaForever: continuous regen,
  `GetPowerRegen` secret in combat, own casts and costs readable), Manners (`[@unit]` macro
  conditionals don't resolve on Forever; Forever-only spell ranks 1299xxx).
- Small finds in `addon-lessons.md`: **LibEditMode** (Edit Mode integration for our
  frames, embeddable unmodified: Context's drag-and-drop groups), Mechanic (dev tooling: API stubs
  generated from the docs for offline tests), KSmartDebuff, Metails, ForeverRing, Datamine, DBM-PvP,
  flyPlateBuffsFixed.
- Not summarized here: Threat Plates (its source `.toc` has no Forever line), HealBot and OPie (no
  public source). Reading any other third-party addon, and how its license or AI-use notice is
  handled, follows the workspace's `CLAUDE.md`; notes that reach this skill stay in our own words.

## 14. December 2026 sweep (501 more Forever repos, builds 70338 to 71346)

Read `dec-2026-sweep.md` for: corrections to the entries above (secure snippets, GUID
layer detection, `UNIT_COMBAT` amounts, an empty aura list meaning "unknown", Arcane Intellect
lasting 3600 s), more ways to read hidden values (combat-log message colours, frame-order
attribution, spell cost revealing procs, tooltip line counts), GCD spell 29515 and `isOnGCD`,
`IsNamePlateUnitBehindCamera`, talents by tree position, the calls now forbidden, and the open
contradictions still to probe. All of it is **reported** until seen in game. API changes between
those builds are in the `wow-forever-api` skill (`api-changes-70338-71346.md`).

## 15. Study run 2026-12-10 (the big addons: JustAC, Questie, ConsolePort, GSE, the boss mods)

Read `study-2026-12-10.md` for: spell **1283885** as a global-cooldown reference that is
never secret (prefer it to 29515, whose duration is secret in combat), the lockout on a spell as a
duration object, cast pushback steps, `UNIT_COMBAT` result words (RESIST, IMMUNE...) in combat and
`PARTY_KILL` to clear timers, no DoT carry-over on refresh, the built-in damage meter after a fight
(session IDs, wand as spell 75), the 44 macro conditionals the client knows (an unknown one reads
true), incoming-summon status per player, handing an item over with the secure `target` action,
where tooltips turn secret, what a secret string allows, and a taint-hunting method. All of it is
**reported** or **declared** until seen in game.

## 16. EllesmereUI 10.1.1 in depth (December 2026)

EllesmereUI 10.1.1 (all rights reserved; own-words notes, 2026-12-11) read module by module. It
updates section 6 (written from 9.4). All of it is **reported**, **code only** or **declared** until
seen in game. Three files:

- `ellesmereui-secrets.md`: the 10.1.1 rules of engine aura containers (the creation
  window, "mine" is the `PLAYER` filter token and not the candidate field, the identity gate, lending
  to nameplates, the group header that creates a container per member); **two stack gates with no
  Lua comparison** (the game counts through a rule formatter and a mask; or a one-unit status bar
  fed from Lua, which also gives "health below X" and "time left below X"); channel bars that
  stick; power max secret on units you don't control; **no pandemic window on Forever**; threat
  secret on nameplate tokens; the contradictions still to measure.
- `ellesmereui-taint.md`: the rules for touching Blizzard frames, each with its
  incident: hooks inside secure pipelines only schedule, ScrollBox first layout, menu callbacks,
  read-back taint, widget trees, chat edit boxes and `FCF_` functions, bag buttons made in combat;
  **Edit Mode's `...Base` methods**; the click gate on secure unit buttons and the `useOnKeyDown`
  attribute; the write window at combat start; **chat is secret in dungeon and raid maps**.
- `ellesmereui-framework.md`: the keyed combat queue, the CPU budget against the script
  watchdog, who the profiler bills, saved data / profiles / import / migrations, its layout editor's
  position model, how its action bar paging and key routing work, calls it makes with no click, and
  **its public APIs for other addons** (skin, movers, options page, and
  `GetCDMIconsForSpell` to know its Cooldown Manager already shows a spell).

The corrections this read brought to sections 1, 2, 6 and 8 are applied in those sections.

## 17. Measured in game by us, 2026-12-11 (build 71346, open world)

Moved to the top of `SKILL.md` ("Measured in game first"); the detail is in
`measured-2026-12-11.md`.

## 18. Character, gear, talents, professions and achievements (read in the source, 2026-12-11)

Read `character-and-progress-apis.md` before writing anything that shows who the
character is, its stats, its gear, its talents, its professions or its achievements. About 120
functions and events, read in the UI source of build 71346: **declared**. Two runs in game
(2026-12-10, open world, out of combat and in a solo fight) measured part of it, and the
reference marks those lines; a dungeon and a battleground are unmeasured.

- **A value you could not get is never a zero.** Keep four cases apart for every field: withheld
  (secret), no such function, the call raised, or the client's own "nothing".
- **Your own stats are secret in a fight** (`SecretWhenUnitStatsRestricted` has no unit condition;
  measured in a battleground and in a solo fight in the open world: 21 reads hidden, health and
  power maximum, resistances and item level still plain). Blizzard's character panel does
  arithmetic on them untested: don't copy it. To show one anyway: keep the last plain number and
  mark it as such, and hand the live value straight to `SetFormattedText` (declared to take a
  secret; seen once in a fight drawing 27 secret numbers as printf arguments in one call, and
  measured in a fight with the 21 hidden stats, one by one and all in one call), with no Lua
  work on it. The reads at `PLAYER_REGEN_DISABLED` and at the restriction's announcement are
  still plain (measured in two fights).
- **Talents are a trait tree**: two `C_Traits` calls give the three tabs and the points in each.
  The Classic talent globals are gone, and a class has one specialization ID.
- **`GetProfessions()` hands back First Aid in third place**, and `C_TradeSkillUI` can answer 0/0
  for a profession you have (both measured).
- **An item ID alone is not an item**: the empty ammo slot answers 0, not nil (measured). Count 0
  or less as empty.
- **Achievements are Legacy challenges**: yours means `completed and wasEarnedByMe`, and the points
  are a trait currency.
- Changed shapes (`UnitArmor`, `UnitResistance`, `GetSpellCritChance`, `UnitName`'s surname, the
  empty realm), the bare names that are only deprecation shims, and why the `.toc` line, not the
  folder name, says which Blizzard file loads.

## 19. Study runs of 2026-12-11 (build 71346)

Read `study-2026-12-11.md` before building a menu, a level colour, a unit tooltip, a
settings switch for a console variable, or anything that touches Blizzard's settings rows. From
the 23:00 UTC run (ClassicUA, Umbra Unit Frames, DynamicCam), in our own words:

- **Blizzard's dropdown from addon code works with the taint log off** (measured 2026-12-12): the
  client crash in `wow-forever-api` is corrected there. `Menu.ModifyMenu` belongs at file load:
  on a menu already built it runs your function from your own code (declared).
- **Colour a creature's level from `C_PlayerInfo.GetContentDifficultyCreatureForPlayer(unit)`**, as
  Blizzard's target frame does: the level formula shows mobs four levels below yellow where the
  game says green (measured 2026-12-12).
- A unit tooltip drops added lines unless the owner has `UpdateTooltip` (declared); NPC speech,
  chat bubbles and some tooltips can hold secrets (reported); the secure group header works on the
  release client (reported); the gamepad interface shadows 29 console variables, so `SetCVar`
  shows nothing there (declared); Blizzard's settings rows are pooled (reported).

## 20. Built in a shared library, 2026-12-12 (build 71346)

Our own words; each line says how far it is proven.

- **A row of every aura that passes a filter, drawn by the engine.** `AddAuraGroup(key, filter,
  options)` on a `CustomAuraContainerTemplate` container
  (`Blizzard_CustomAuraContainer.lua:286-328`) gives a flowing, sorted row of buttons, in a fight
  too. Measured (open world, solo): `"HARMFUL"`
  with the candidate `isFromPlayerOrPlayerPet = true` drew exactly your own DoTs on the target. It
  does not follow a token by itself: after a target change it kept the last mob's icons until
  `UpdateAllAuras()` (measured; `SetUnit` refreshes only when the token's string changes,
  `Blizzard_AuraContainer.lua:40-54`). Call it on `PLAYER_TARGET_CHANGED` (or the focus, pet and
  mouseover events) and once at the end of a fight. Build it out of combat. **Size every button
  inside `initializeFrame`**: the engine anchors a group's buttons but never sizes them (the
  layout's `elementWidth` and `elementHeight` only space the row,
  `Blizzard_CustomAuraContainer.lua:788-797`), and a button left at no size draws nothing (seen: a
  row whose setup didn't size its buttons stayed empty in a fight with three DoTs on the target;
  the measured row above sized them). A group stamps
  `UntrustedLayoutScriptExecution` on its container: anchor nothing of yours to it unless that
  frame inherits `DisableUntrustedLayoutScriptsTemplate`. Pattern after IceHUD (MIT).
- **A button setup that raises doesn't tell your code.** The container calls `initializeFrame`
  through `securecallfunction` (`Blizzard_AuraContainerFrameProviders.lua:78-79`), so the error
  never comes back to the caller and the button stays blank: run your setup in `pcall` and report
  the first error yourself (declared call site; reported by IceHUD). Whether the game's error
  handler (the error frame, an error-catching addon) still shows it is not looked at.
- **A cooldown started before a PC restart can read about 49.7 days ahead** (2^32 milliseconds):
  bring a start more than half that above `GetTime()` back by 2^32 / 1000 seconds before a "time
  left" sum or a timer. Reported by one Forever addon's changelog; unmeasured here.
- **Hunting taint while developing**: ask `issecurevariable(table, key)` over the few Blizzard
  tables your addon goes near, with `rawget` only (no `__index` runs), `canaccesstable` first,
  never into a frame, a time budget per frame, and note the first addon named for each key. Add
  `ADDON_ACTION_BLOCKED` and `ADDON_ACTION_FORBIDDEN`: their payload is the addon's name, then
  the function (`RestrictedActionsDocumentation.lua:75-95`; Blizzard's own handler shows the first
  as the addon). Idea after Forever++ (MIT). **Measured** 2026-12-12 (open world, one session):
  `issecurevariable(table, key)` names the addon for a key of a Blizzard table, not only for a
  global: it named two other addons on keys of the world map's tables, written before ours
  loaded, and nothing was blocked. A key written before your addon loads is someone else's.
- Equipment sets, weapon oils and stones, talent picks and the spell book's layout: read
  `character-and-progress-apis.md` (declared).
