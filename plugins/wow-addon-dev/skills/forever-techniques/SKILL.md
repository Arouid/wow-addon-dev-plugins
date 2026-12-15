---
name: forever-techniques
description: "A catalog of TECHNIQUES that work (or are expected to) on WoW: Forever 1.60.1: the five ways to derive a conditional from hidden (secret) values, learned building Mage Kit (Finess, 2026-10-07 to 10-10) and from reading 40+ Forever addons whose licenses allow it (EverAuras, ForeverAuras, Plater, TellMeWhen, Cooldown Manager Centered, Enhance QoL, Priestly, BazUI, ...; own-words notes in references/). Covers: reading what the game hides (aura filters and their identity rule, engine-drawn timers, colors and GEOMETRY GATES from secret values, aura sounds and animations the engine plays), which aura reads survive combat, exact distance without a distance API, enemy awareness (stealth, who targets you, PvP flags, layers), secure buttons (snippets: broken on the first builds, working since 70338), Cooldown Manager hooks, the full C_Secrets predicate kit, and the frontier still to probe. Each entry: the technique, its proof (Blizzard source, in-game measurement or another author's dated report) and its evidence tag (measured / seen / declared / reported / unverified; broken and partly mark the outcome). Use when designing a Forever feature, when an old technique fails on secret values, before calling something impossible, or before reading another addon (that follows the workspace's CLAUDE.md; notes here stay in our own words). Complements wow-forever-api (facts) with ways to build on them."
---

# Forever techniques (from Mage Kit)

Facts say what the client does (`wow-forever-api`); this says **what to build with them**. Every
technique carries one of five evidence tags, and only `measured` and `seen` mean it worked in game:

| Tag | Meaning |
|---|---|
| **measured** | recorded in game by a probe or a log; date and build in Mage Kit's `docs/verified-in-game.md` |
| **seen** | seen on screen in game, not recorded by a probe; date and build |
| **declared** | in Blizzard's Forever source (`Gethe/wow-ui-source`, branch `forever`), not yet tried in game |
| **reported** | another addon's author says it's field-tested (e.g. EllesmereUI's comments); not seen by us yet |
| **unverified** | an idea, an inference or a new system that could carry it; to probe first (Mage Kit: Debug > Probing for secrets) |

Two outcome labels go with a tag, never instead of one: **broken** = measured or seen NOT to work
(don't retry without a reason), **partly** = measured or seen working in some conditions, the rest
untested (said which). Older entries use **candidate** for what is now **unverified**, and their
**measured** also covers what is now **seen**.

Build 70245 unless said. Mage Kit's files are the working examples (`MageKit/<file>`). Section 6
summarizes what EllesmereUI's source comments teach (`references/forevercoreskill.md`).
Promote an entry only after seeing it, and write the date.

## 0. The goal: deriving conditionals

Forever hides values so addons can't BRANCH on them (`if hidden then ...` throws). Every technique
here is one of five ways to still get a decision. Classify a new find by which one it is:

| Way | Lua gets a usable `if`? | Examples (sections below) |
|---|---|---|
| **A. A readable side channel**: a related value the game leaves plain | yes | aura instance-ID lists (`#ids`), your own cast events, threat values, cooldown `isActive`, `C_Secrets.Should...` predicates, frame identity, Loss of Control `priority` |
| **B. The event itself**: THAT something happened, even with a hidden payload | yes ("something changed") | enemy `UNIT_SPELLCAST_*` (KICK alert), `UNIT_AURA`, nameplate added/removed (stealth check) |
| **C. Geometry and time**: combine yes/no answers with what you know (your position, the clock) | yes | range ladder, locator (trilateration), flip timing |
| **D. The engine decides, Lua never knows**: the condition only drives a visual | no, the screen does | `SetAlphaFromBoolean`, color from booleans/curves, engine aura containers, nested-container AND tints, **geometry gates** (NOT, time-left, stacks: below) |
| **E. Ask before reading**: is this going to be hidden here? | yes (switch strategy) | `C_Secrets.Should...BeSecret`: the 27 predicates are listed below the table |

**Way E, the full kit** (**declared**, `SecretPredicateAPIDocumentation.lua`, build 70245): `C_Secrets.`
`HasSecretRestrictions`, `ShouldAurasBeSecret`, `ShouldSpellAuraBeSecret`, `GetSpellAuraSecrecy`,
`ShouldUnitAuraIndexBeSecret`, `ShouldUnitAuraInstanceBeSecret`, `ShouldUnitAuraSlotBeSecret`,
`ShouldCooldownsBeSecret`, `ShouldSpellCooldownBeSecret`, `GetSpellCooldownSecrecy`,
`ShouldActionCooldownBeSecret`, `ShouldSpellBookItemCooldownBeSecret`, `GetSpellCastSecrecy`,
`ShouldUnitSpellCastBeSecret`, `ShouldUnitSpellCastingBeSecret`, `GetPowerTypeSecrecy`,
`ShouldUnitPowerBeSecret`, `ShouldUnitPowerMaxBeSecret`, `ShouldUnitHealthMaxBeSecret`,
`ShouldUnitStatsBeSecret`, `ShouldUnitThreatStateBeSecret`, `ShouldUnitThreatValuesBeSecret`,
`ShouldUnitIdentityBeSecret`, `ShouldUnitComparisonBeSecret`, `CanCompareUnitTokens` (false = APIs
needing comparable tokens FAIL), `ShouldTotemSlotBeSecret`, `ShouldTotemSpellBeSecret`. Example:
before `UnitIsUnit(unit, "player")`, `CanCompareUnitTokens` + `ShouldUnitComparisonBeSecret` →
treat as false when either says no (flyPlateBuffsFixed, `core/units.lua`).
Only four take no argument (`HasSecretRestrictions`, `ShouldAurasBeSecret`, `ShouldCooldownsBeSecret`,
`ShouldUnitStatsBeSecret`); the other 23 declare required ones (a unit, a spell, an aura index or
instance, a slot, a power type; build 71346, 2026-12-13). A snapshot that loops over `C_Secrets` and
calls each function empty records nothing worth keeping: pass each its documented arguments, and leave
out the two that need an aura instance or slot unless you already hold one (what an empty call does is
not measured).

Notes: D is the sanctioned path Blizzard built for hidden values and the most future-proof. A-C rely on
what the game currently leaves readable; Blizzard has tightened such gaps between builds, so keep
each with its date and re-check after patches (`/wow-addon-dev:patch-diff`, Mage Kit's probes).
Reading an engine widget back (its size, visibility) to recover a hidden value is blocked by design
in most places (aura buttons deny tainted access while auras are secret; containers forbid layout
scripts): don't build on it by default. A workspace's `CLAUDE.md` may approve exceptions by name
(a helper or a read-back, display only): use those exactly as named there, and nowhere else.
PvP: the PvP entries in this skill say what the client does in battlegrounds and world PvP, not
whether to build on it; what is in scope in PvP follows the workspace's `CLAUDE.md`.

## 1. Reading what the game hides

### Aura filters instead of names or indexes
- **Problem**: in combat (battlegrounds, dungeons) auras are secret. `C_UnitAuras.GetAuraDataBySpellName`
  returns **nil** then (it's flagged `RequiresNonSecretAura`): "missing" and "hidden" look the same.
  Measured: 1230/1230 nil reads on group members in a battleground fight, 82/82 on yourself
  (2026-10-07). Target auras **by index threw** 52/52 in a battleground. → **broken** for combat.
- **Technique**: `C_UnitAuras.GetUnitAuraInstanceIDs(unit, filter)` lists matching auras and carries
  **no** "secret when restricted" flag (`UnitAuraDocumentation.lua`). Let the FILTER do the
  identification (`AuraUtil.AuraFilters`):
  | Filter | Gives | Mage Kit use |
  |---|---|---|
  | `HARMFUL\|RAID` | debuffs **you** can dispel (a mage: curses) | Curses window, CURSED, Still cursed |
  | `HELPFUL\|RAID` | buffs you could give; an empty list = surely missing | Arcane Intellect "Missing" in combat |
  | `HELPFUL\|PLAYER\|RAID` | your own buffs on someone | exact AI timers |
  | `HARMFUL\|PLAYER\|CROWD_CONTROL` | **your** CC (Polymorph) | purple sheep badge, SHEEP ENDED |
  | `HARMFUL\|CROWD_CONTROL` | anyone's CC | orange "CC: don't break it" badge |
  | `HELPFUL\|BIG_DEFENSIVE` | Divine Shield, Ice Block, BoP... | gold DEF badge |
- **Status**: **declared** for all six (the in-game checklist: `MageKit/docs/test-checklist.md` B6,
  B7, B10, C1-C9, D7). Unknown: whether a restricted read returns `{}` (which would make "empty =
  missing" lie) or throws. Pause the reading 3 s after a refusal (calls can THROW).
- Files: `Curses.lua`, `Buffs.lua` (NoGivableBuff), `BuffWindow.lua` (ExactTime), `PlateAuras.lua`.
- **All the tokens** (`AuraUtil.AuraFilters`, **declared**): also `RAID_PLAYER_DISPELLABLE` (someone in
  your group can dispel), `DISPELLABLE` (anyone can), `RAID_IN_COMBAT`, `IMPORTANT`,
  `EXTERNAL_DEFENSIVE`, `CANCELABLE`, `INCLUDE_NAME_PLATE_ONLY`; a leading **`!` negates**
  (`HELPFUL|EXTERNAL_DEFENSIVE|!BIG_DEFENSIVE`). Tokens AND together, never OR: one group per
  category, made disjoint with `!`. Caveats (**reported**, MiniAuras, `references/miniauras.md`):
  flag tokens misbehave on OUT-OF-RANGE units; `PLAYER` can't attribute casters on group members
  outside your visible world (gate on `UnitIsVisible`); disarms carry no flag at all.
- **Test ONE aura against any filter**: `C_UnitAuras.IsAuraFilteredOutByInstanceID(unit,
  auraInstanceID, filter)` returns a plain boolean, no secrecy flag in the docs → **declared**
  (`references/enhanceqol.md`): classify each instance ID from `GetUnitAuraInstanceIDs` (mine?
  dispellable? CC?) instead of only counting lists. **But** TellMeWhen reports that while auras are
  secret every read by index, slot or **instance ID errors**, and `UNIT_AURA`'s payload is all secret;
  only reads by identifier survive (`GetUnitAuraBySpellID`, `GetAuraDataBySpellName`: data for
  never-secret spells, nothing for others) → measure this and `GetUnitAuraInstanceIDs` in combat
  before relying on either (`references/tellmewhen.md`; Mage Kit test 14). **Priestly measured it**
  (70009, 2026-09-25, player / target / party1, three runs): in combat every index read THROWS for
  every unit, and by-name lookups silently return nil → **reported (measured by another author)**;
  buff state in combat must come from a cache learned out of combat (`references/priestly-magely.md`).
  **Two refinements** (BazUI, `references/bazui.md`): the aura reads REFUSE (a restriction violation
  **`pcall` does not catch**), so ask `C_Secrets.ShouldUnitAuraIndexBeSecret(unit, i, filter)` per
  index BEFORE reading; and the docs say never-/always-secret flags on individual spells take
  priority over restrictions (**declared**), so some auras stay readable in a fight: gate per aura,
  not on `ShouldAurasBeSecret` alone.
- **Engine containers have an identity rule**: their `includeSpellIDs` / `excludeSpellIDs` are
  ignored for debuffs on friendly units and buffs on enemies (unless the spell is never-secret), and
  a group with `includeSpellIDs` then shows NOTHING. Dispel-type filters (`includeDispelTypes`) still
  work there → **declared** (`Blizzard_AuraContainerUtil.lua:51-86`; `references/plater.md`).

### Engine-drawn timers (work on secret numbers)
- **Problem**: durations and cooldowns are secret in combat; Lua can't do `expiration - GetTime()`.
- **Technique**: get a **duration object** and hand it to a widget; the engine counts:
  - auras: `C_UnitAuras.GetAuraDuration(unit, auraInstanceID)`;
  - spells: `C_Spell.GetSpellCooldownDuration(spellID)` → **measured** (range icons' swipe, 2026-10-07);
  - casts: `UnitCastingDuration(unit)` / `UnitChannelDuration(unit)` (unit type
    `UnitTokenPvPRestrictedForAddOns`: fails on players in PvP) → **declared** (KICK interrupt bar);
  - widgets: `Cooldown:SetCooldownFromDurationObject(d, clearIfZero)` (clearIfZero only for a new
    aura, as `Blizzard_CustomAuraButton.lua`); `StatusBar:SetTimerDuration(d, 0, direction)`
    (0 Immediate; direction 0 elapsed, 1 remaining); a **text that counts down itself**:
    `b = C_DurationUtil.CreateDurationTextBinding(); b:SetToDefaults(); b:SetFontString(fs);
    b:SetDuration(d); b:SetEnabled(true)` (skip it when `d:IsZero()`).
- Status: cooldown objects **measured**; aura durations, cast durations, text bindings **declared**.
- **An engine timer that raises an edge**: an invisible `Cooldown` frame (alpha 0, shown) fed
  `C_Spell.GetSpellCooldownDuration(spell, true)` (true = ignore GCD) fires `OnCooldownDone` when the
  hidden cooldown ends: "spell ready" as an event, nothing read → **reported** (EnhanceQoL's
  Cooldown Pulse).
- **Aura buttons are a full display kit**: icon, timer as swipe/text/bar, stacks as text/bar,
  dispel-type color/text, spell name, **caster name**, a region shown only in the pandemic window,
  and YOUR animation groups played on aura shown / pandemic enter-active-leave → **declared**
  (`Blizzard_CustomAuraButton.lua`; table in `references/enhanceqol.md`).

### Visibility and color from a secret boolean
- `region:SetAlphaFromBoolean(secretBool, alphaIfTrue, alphaIfFalse)`: **measured** (range icons
  greying out of range inside a battleground, 2026-10-07). Same trick: the TARGETING YOU mark
  (`UnitIsUnit(nameplateN.."target", "player")` is secret ~85% of the time in a battleground).
- **Geometry gates** (EverAuras, `references/everauras.md`, **reported**, several dated by its author):
  the engine sizes frames from secrets; anchor CLIPS to those edges and the clip becomes the logic.
  **NOT**: an aura group with one button is 1 px wide while the aura is absent, W+1 while present: a
  clip from its right edge shows "missing". **Time left < X**: an invisible duration bar (K px/s)
  inside the button, a clip from its fill edge to a fixed point. **Stacks ≥ N**: a stack bar
  (`SetApplicationBar`, range 0..N) and a clip to its fill edge. **Packing**: a chain of 1 px
  containers. Rules: everything anchored to a container carries its layout-script ban; regions
  anchored to a shown aura button refuse `SetPoint`/`SetSize` (secret anchoring) and re-parenting:
  build once, move only with animations; use linear curves with a 0.0001 edge, not Step.
- **Text and speech from secrets**: build the format string from plain pieces, then ONE
  `string.format`/`SetFormattedText` with the secret values (never concatenate the result); a
  secret text's `GetStringWidth/Height` are secret and `SetSize` rejects them (size from known
  numbers); `C_VoiceChat.SpeakText` accepts secret text → a secret spell name can be SPOKEN →
  **declared** + **reported** (Northern Sky, `references/northernsky.md`).
- **Health thresholds, never read**: `UnitHealthPercent(unit, true, curve)` returns the curve's
  value at the unit's health % (secret) → `SetAlpha`: a step at 20 % = an execute mark; not on
  players in PvP → **declared** + **reported** (BetterBlizzPlates, `references/betterblizzplates.md`).
- **AND of two secret booleans**: `SetAlphaFromBoolean` accepts a SECRET alpha, so
  `shown = C_CurveUtil.EvaluateColorValueFromBoolean(condA, 0, 1)` then
  `frame:SetAlphaFromBoolean(condB, shown, 0)` shows only when both hold → **reported**
  (TargetedSpells, `references/targetedspells.md`). `secretwrap(v)` makes a plain value secret so
  one path serves both.
- **A color with secret parts draws BLACK, silently**: setters accept it (`GetClassColor` of a secret
  class, for instance) but render black with no error → **reported** (BazUI, `references/bazui.md`).
  Colors reaching a widget must be plain numbers, or come from `EvaluateColorValueFromBoolean` /
  color curves evaluated by Blizzard functions.
- Any color, gradients: `C_CurveUtil.EvaluateColorFromBoolean`, color curves (`CreateColorCurve`,
  `AddPoint`) → **candidate**. But **`curve:Evaluate(secret)` from addon code ERRORS**, even out of
  combat (DoesItDie, 2026-09-24, **reported broken**): secrets reach a curve only through Blizzard
  functions that take it (`UnitHealthPercent`, `EvaluateRemainingDuration`, `GetAuraDispelTypeColor`).
- **A ≥ B with two secrets**: a long StatusBar (max = B, value = A) in a small clip: whatever rides the
  fill's end shows only at 100 % → **reported** (DoesItDie's kill icon, `references/doesitdie.md`).
- Number curves on a duration object: a 2-point curve (0 → 1, 0.001 → 0) makes
  `duration:EvaluateRemainingDuration(curve)` "1 when ready, else 0" for `SetAlpha` / `SetDesaturation`
  → **reported** (Cooldown Manager Centered, `references/cooldown-manager-centered.md`).
- Sounds the engine plays on an aura event: `C_UnitAuras.AddAuraSound(Enum.UnitAuraSoundTrigger.Added
  / ApplicationsIncreased / Removed, { unitToken, spellID, soundFileID, throttleSeconds })`; register
  out of combat while auras aren't secret → **declared** + **reported**.

### Fields Blizzard declares never secret (way A, from the docs)
The generated docs mark `NeverSecret = true` on 965 fields (2026-10-10, build 70245); most are chat
metadata. The gameplay ones, **declared** (to measure):
| API | Never-secret fields |
|---|---|
| `C_Spell.GetSpellCooldown` (secret when cooldowns are restricted) | `isActive`, `isEnabled`, `isOnGCD` (trust `isOnGCD` only in `SPELL_UPDATE_COOLDOWN`) |
| `C_Spell.GetSpellCharges` | `isActive`, `maxCharges` |
| spell loss of control | `isActive`, `shouldReplaceNormalCooldown` |
| `C_LossOfControl` data | `displayType`, `priority` |
| `UnitCastingInfo` / `UnitChannelInfo` | `castBarID`, `delayTimeMs`, `isTradeskill`, `isEmpowered`, `numEmpowerStages` |
| **`C_PvP.GetScoreInfo`** (battleground scoreboard) | `name`, `className`, `classToken`, `faction`, `raceName`, and since build 70425 `gender`, `honorLevel` |
| `C_DamageMeter` sources | `classFilename`, `classification`, `isLocalPlayer`, `deathRecapID` (`specIconID` was on this list until build 70707, which made it `SecretValue` in both meter structures) |
| duration / curve objects | `HasSecretValues()`: ask an object whether it holds secrets |
Re-list after a patch: `scripts/api-study.js diff` names every field that gained or lost a tag
between two builds (`grep -c "NeverSecret = true"` over `Blizzard_APIDocumentationGenerated` only
counts them).

### Names and identity
- Names are **"First Surname"** (`GetUnitName(unit, true)`); `UnitName` gives the first name only, and
  several players share one. Key lists by the full name, show the first. `/targetexact <full name>`
  targets a stranger → **measured** (Enemies nearby click-to-target, 2026-10-08).
- Open world: enemy players' class and faction **readable** (Ratchet, 2026-10-08); battleground: class
  secret 21/21, names secret on nameplates in combat → **measured**.
- **Conflict to re-measure**: the docs give `UnitName` its own predicate, secret "except in PvP when the
  queried unit is a player" (and on Forever `GetUnitName` = `UnitName` + surname); `UnitFullName`,
  `UnitGUID` stay strict → **declared**, and BattleGroundEnemiesFixed relies on it. Our 14/14 above
  says otherwise: probe `UnitName(nameplateN)` itself (`references/battlegroundenemies.md`).
- **The scoreboard is a readable roster**: `C_PvP.GetScoreInfo` rows keep `name`, `classToken`,
  `className`, `raceName`, `faction` NeverSecret during a match → **declared**. Never call
  `SetBattlefieldScoreFaction` needlessly from addon code (taints Blizzard's rebuild).
- PvP realm territory: Ratchet is in Horde territory: Alliance there are flagged, a Horde player
  isn't; `UnitCanAttack(enemy, "player")` false then (they can't attack you), `UnitCanAttack("player",
  enemy)` true → **measured** 2026-10-08. Re-read it often: either side can flag.

### Trainers
- `GetTrainerServiceInfo(i)` returns **name, status, icon, required level, rank text** (Forever's
  `Blizzard_TrainerUI/Mainline`). The 2nd value is the status, not the rank (cost us a broken
  catalog: **measured** 2026-10-07). `GetTrainerServiceIcon` doesn't exist. File: `Training.lua`.

## 2. Distance without a distance API

- **Broken**: `UnitPosition(unit)` (nil on others), `UnitDistanceSquared` (no answer on a mob, a
  stranger, an enemy player), `C_SwingTimer.IsTargetWithinSwingRange` (nil for a mage) → **measured**
  2026-10-08. **But** it takes a swing type (MainHand / OffHand / **Ranged**) and is nil when no
  weapon fits that type: re-probe Ranged with a wand (30 yd) and MainHand with a staff (melee), plus
  the event form `EnableRangeCheck` + `PLAYER_SWING_RANGE_UPDATE` → **candidate**
  (`references/weaponswingtimer.md`).
- **Range ladder**: yes/no checks with known reach, short to long. LibRangeCheck-3.0 v38's
  Era/Forever item list (bundled with Platynator) answers on Forever, **every rung**. Switch points
  from the target's CENTER (listed range + 3, hitboxes): 8 (item 8149), 10 (interact 3; 2 and 5
  flip with it), 13 (17626), 18 (4559), 23 (1191, Fire Blast), 28 (interact 4, 13289), 33 (835,
  Frostbolt), 38 (18904), 43 (4945), 48 (221316) → **measured**. Show players edge to edge (−3).
  Items are PROTECTED in combat against a unit you can't attack: gate them. Retail's 6-9 yd items
  don't exist on Forever. File: `RangeLadder.lua`; doc: `MageKit/docs/range-measurement.md`.
- **Locator (trilateration)**: the instant a check flips, the target's center is exactly that
  distance away; with your own position (`UnitPosition("player")`, outdoors, tenths of a yard),
  each flip is a circle; two or three cross at the target. Check every frame against the live
  answers (a disagreement > 0.6 yd = it moved: drop it). Mirror solutions on a straight line: show a
  distance only while both agree → **measured**: read 7.0 exactly at the 10 yd flip, 4.3 in melee
  (2026-10-08). Not in instances (no position). File: `Locator.lua`.
- **Melee range from threat**: pull thresholds are 110 % in melee, 130 % at range, so
  `rawPercent / scaledPercent > 1.2` from `UnitDetailedThreatSituation(unit, "target")` = that unit is
  out of the mob's melee range → **reported** (ThreatClassic2, `references/threatclassic2.md`).
- **Facing**: `GetPlayerFacing()` has no secret flag; its sense and offset in position coordinates
  are learned from running (direction moved vs faced) → **declared** (Blink planning,
  `BlinkPlan.lua`).
- Nameplates reach `nameplateMaxDistance` (60 on this player's client), and disappear when the
  camera turns away from them (reported 2026-10-08).

## 3. Enemy awareness

- **Stealth**: an enemy's nameplate vanishing while CLOSE (a range check, well inside the plate
  distance), ALIVE, and WELL INSIDE THE SCREEN on its last frame (not the outer 10%: the camera) =
  Stealth/Vanish/Prowl/Shadowmeld. Several plates at once, your death, a loading screen, plates
  switched off: ignore → **partly** (a rogue got the STEALTH tag in Ratchet; false alarms untested).
  Enemy cast spell IDs are secret in battlegrounds; the plate check doesn't need them. File:
  `Enemies.lua`.
- **Offscreen Nameplates** (`nameplateShowOffscreen`) is a player option on Forever
  (`Blizzard_SettingsDefinitions_Frame/Nameplates.lua:525`): if it keeps plates at the screen edge,
  plates stop vanishing when the camera turns → **declared**, to measure (`references/plater.md`).
- **Is this cast aimed at ME?** `PlayerIsSpellTarget(unit)` → secret boolean for
  `SetAlphaFromBoolean`; "has a target at all" = `UnitSpellTargetName(unit) ~= nil` (a secret is never
  nil); `C_Spell.IsSpellImportant(id)` flags must-kick casts; pair start/stop by the never-secret
  cast ID; `RegisterUnitEvent` takes at most 4 units → **declared** (`references/targetedspells.md`).
- Stealth, a second opinion (`references/wanteddeadordead.md`, **reported**): the game reports no
  Stealth/Vanish cast at all; the plate goes, and the TARGET too if they were your target, while a
  camera turn or a wall drops only the plate. So "plate and target gone together, within ~28 yd,
  alive, seen acting in the last 30 s, not 3+ plates at once, no cast bar just ended" is their test.
  `PLAYER_PVP_FLAG_CHANGED` (build 70170+, **declared**) fires when your flag changes; lifetime
  honorable kills of anyone = achievement comparison statistic 588 (probed 70205).
- Casts: `UNIT_SPELLCAST_*` fire for target and nameplates in a battleground, spell ID secret,
  `UnitCastingInfo` secret while casting → "someone casts" is knowable → **measured** (KICK alert).
- Threat score from readable things only (targeting you, vanished nearby, can stealth, level,
  distance, can attack you, comebacks): `EnemyThreat.lua` (pure, tested).

## 4. Secure buttons and taint

- `SecureActionButtonTemplate`, `type = "macro"`, `macrotext` set **out of combat**; rows keep
  their unit in combat (paint only). Protected frames may still be shown in
  `PLAYER_REGEN_DISABLED`. `CLICK <Button>:LeftButton` key bindings work → **measured**
  (Buff next, 2026-10-04).
- A string from the network never goes into `macrotext` unsanitized (a newline adds a command).
- **Secure snippets work on current builds; ours is still to probe.** Broken on 69893 and 70009
  (`loadstring_untainted` missing: no `SecureHandler*`, no state drivers; Priestly). Working since:
  a probe on 70338 (Pagle, `references/dec-2026-sweep.md`), a measurement on 70425 in
  `wow-forever-api` (`taint-and-protected-frames.md`, stepping a secure button in combat), and GSE,
  ConsolePort and the Necrosis port ship them for Forever (`references/study-2026-12-10.md`). Inside
  a snippet use `newtable()`, not `{}`. Plain `SecureActionButtonTemplate` attributes work on every
  build → **reported**. CVars an addon writes didn't survive a full client exit (69977): `/reload`
  proves breakage, never persistence.
- **Before lockdown, officially**: `ADDON_RESTRICTION_STATE_CHANGED (type, state)` with state
  `Activating` (1) fires while a restriction is about to be enforced; enforcement waits for the end
  of that dispatch. Types: 0 Combat, 1 Encounter, 2 ChallengeMode, 3 PvPMatch, 4 Map, 5 Chat (addon
  messages). `C_RestrictedActions.IsAddOnRestrictionActive(type)` asks at any time;
  `CheckAllowProtectedFunctions(frame, true)` asks silently whether a protected frame can be touched
  now → **declared** (`RestrictedActions*Documentation.lua`).
- Blizzard's debug tools from addon code: `securecall(FrameStackTooltip_Toggle, ...)`,
  `securecall(EventTrace.SetShown, EventTrace, true)` after loading them → **declared**.
- `ColorPickerFrame:SetupColorPickerAndShow` works for addons → **measured**. Wand `/cast !Shoot`:
  Forever ignores the `!`, a 2nd press stops the wand → **measured**.

## 5. Frontier (candidates: Mage Kit's Debug > Probing for secrets)

| System | Could give | Probe asks |
|---|---|---|
| `CreateFrame("UnitPositionFrame")` + `AddUnit(token, ...)` | an **engine-drawn radar**: positions the engine knows, addons never get | can an addon create one? does it take enemy nameplate tokens? |
| `C_CombatAudioAlert.SpeakText(text, category, overlap)` | spoken callouts | does it speak (needs the game's combat audio alerts on)? |
| `C_LossOfControl.GetActiveLossOfControlDataCountByUnit/ByUnit/Duration` | CC on ANY unit, with a duration object | readable on a target? in PvP? |
| `C_DamageMeter` | per-fight damage: secret in combat (declared), tables walkable, per-spell data copyable after (EnhanceQoL) | a mana coach (damage per mana per rank) |
| `C_Secrets.Should...BeSecret` / `Get...Secrecy` | know BEFORE reading if it'll be hidden | the map of what's hidden where |
| `C_CurveUtil` color curves | engine colors from secret numbers | does Evaluate work tainted? |
| `C_AssistedCombat.GetNextCastSpell` | Blizzard's rotation hint | available on Forever? (Blizzard's `AssistedCombatManager.lua` loads only on `mainline`: expect nothing) |

Run the probe out of combat, in combat, and near enemy players; move each line to its section with
its status and date.

## 6. Learned from EllesmereUI

EllesmereUI (Ellesmere, v9.4, "all rights reserved") is the most complete Forever UI suite and its
comments explain a lot. `references/forevercoreskill.md` summarizes them **in our own words** with the
file of each; read the original there. The headlines:
- **Engine aura containers** (`CreateFrame("AuraContainer")`): the engine draws auras from FILTERS,
  secret or not, in instances too: the way to show auras where Lua can't read them.
- **Conditional visuals with no reading**: nested containers make a tint appear only while every
  listed debuff is present (AND logic, engine-side).
- **Secret sinks and never-secret signals**: which setters take secrets, which values never turn secret.
- **Threat is readable on Forever**; UnitIsUnit under identity restriction; the 12.1 script watchdog.
- 10.1.1 was read in depth in December 2026: section 16.

## 7. Learned from other installed addons

`references/addon-lessons.md`: installed addons read and license-checked 2026-10-10, summarized in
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

`references/cooldown-manager.md`: the four viewers, why hook them (Blizzard's untainted items see
secrets and raise engine edges: available, charge gained, aura applied/removed, pandemic, on
cooldown, even with no alert set), and the ten rules (post-hook per frame at acquire, never write
onto Blizzard frames, pooled frames move, read state from the item, tiny hook bodies, the player's
layout is theirs...).

`references/cooldown-manager-centered.md`: what Cooldown Manager Centered v5.7.8 (its Forever build,
"all rights reserved", own-words notes) teaches. Headlines:
- **Eleven rules for engine aura containers**: style the button ONLY inside `initializeFrame`; a
  child texture inherits the button's secret visibility (a free conditional visual); anchoring a
  protected aura protects your frame; no creation in combat; target containers need a nudge on
  target change.
- Edges from hooks: buff active/inactive, pandemic, ready flash, proc glow, action key presses.
- Frame identity → `cooldownID` → static info stays readable while the live spell ID is secret.
- Per-file `[AllowLoadGameType camelot]` tags let one .toc serve Retail and Forever.

## 9. Learned from Plater (and Blizzard's aura container code)

`references/plater.md`: Plater Nameplates (master 2026-10-10, `## Interface-Camelot: 16001`, "all
rights reserved", own-words notes), plus Blizzard's own container code it led to. Headlines:
- **Pre-create containers out of combat and lend them** to plates (`SetParent`), disabled when idle.
- **OR logic engine-side**: two groups, the main one excluding what the include group shows.
- The full candidate-filter list, sort methods, the processing policy, and `AddDispelTypeTexture`
  (a border the engine colors by dispel type).
- Detect features, not versions: `C_XMLUtil.GetTemplateInfo("CustomAuraContainerTemplate")`.
- `C_CurveUtil.EvaluateColorValueFromBoolean` per color channel; secret "is target/focus" → false.

## 10. Learned from Enhance QoL

`references/enhanceqol.md`: Enhance QoL 13.9.0's Forever-only build ("all rights reserved", own-words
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

`references/targetedspells.md` (GPL-3.0: ideas, not code): enemy casts on nameplates and whom they
target, entirely on secret values: `PlayerIsSpellTarget`, nil-test of `UnitSpellTargetName`,
`IsSpellImportant`, nested `SetAlphaFromBoolean` as AND, cast-ID pairing, 4-unit event shards, and
`nameplateShowOffscreen` (off-camera casts have no duration without it).

## 12. Learned from MiniAuras

`references/miniauras.md` ("all rights reserved", own words): the full filter-token vocabulary with
`!` negation and MiniAuras' rules for it; four unit states with no event that change filter
results (poll them); kicked-vs-ended from the interrupter GUID's nil-ness, with the kicker's name
and class from the secret GUID; a dev probe that scans every spell ID for the game's CC / Important
flags. It DISAGREES with Forever's source on what an unusable `includeSpellIDs` does: probe it.

## 13. Learned from the open-license addons

- `references/decursive.md` (GPL, ideas only): **a unit's square colored by its worst dispellable
  debuff, engine-side**: one container per unit, one `"HARMFUL"` slot per cure priority with
  `includeDispelTypes`, a white texture through `AddDispelTypeTexture` (style PreserveAsset, a
  `customDispelColorMap` / step color curve). Plus: never say "nothing to cure" while auras are
  secret; a secret image via a `|T...|t` text escape; aura sounds need exact public spell IDs.
- `references/grid2.md` (zlib): color a timer by remaining time with a color curve on the duration
  object; an alpha set from a secret makes every child's alpha secret (breaks glow libraries).
- `references/threatclassic2.md` (MIT): threat on `"target"` readable, `targettarget` secret; the
  melee-range ratio; encounter-name filters when unit names are secret.
- `references/battlegroundenemies.md` (GPL): the scoreboard roster, `UnitName`'s PvP exemption
  (conflicts with our measurement), `UnitIsEnemy` secret → `UnitFactionGroup` / `UnitIsFriend`, no DR
  in battlegrounds; Capping's timers from area POIs, widgets and system chat.
- `references/whatstraining.md` (MIT): Forever trainer prices (Honored 10 %, Friendly full, tomes
  full), `C_Reputation.GetFactionDataByID`, joining the spellbook through `EventRegistry` callbacks,
  `hooksecurefunc` misbehaving with `taintLog` on.
- `references/betterblizzplates.md` (all rights reserved; + AdvancedInterfaceOptions): health
  thresholds via `UnitHealthPercent` + curve; plate scale follows the CAMERA distance; tracing who
  set a CVar (`debugstack` can be secret).
- `references/weaponswingtimer.md` (GPL): `C_SwingTimer` (`PLAYER_SWING`, range by swing type and
  its event), enemy swing cadence from `UNIT_COMBAT` on yourself.
- `references/betterblizzplates.md` also covers BetterBlizzFrames: Blizzard's target / focus frames
  use aura containers on Forever (`SetMaxBuffs`, `SetMaxDebuffs`), hook arguments can be secret,
  function attributes set by addons run tainted (use `"togglemenu"`).
- `references/northernsky.md` (all rights reserved): secret numbers in one format call, secret text
  sizes, speaking secret text.
- `references/everauras.md` (GPL-2.0: ideas only, unless Context goes GPL-compatible): **a
  WeakAuras for Forever that works in combat** — the closest thing to Context — with geometry gates,
  learned aura IDs, DoT durations from descriptions, plain `IsSpellInRange` in combat, secret power
  even out of combat, and a probe addon (ForeverDevInfo) worth mirroring in Mage Kit.
- `references/foreverauras.md` (GPL-2.0, reusable in Context): a second WeakAuras for Forever with
  the same gates, plus Total Duration gates, centred rows from half-size "shadow" containers,
  stand-ins in mixed groups, and a CC BY 4.0 spell-rank source (talentsforever.com).
- `references/kethodoc.md` (MIT): dumping the live client's API, events and CVars; **CVars that
  force addon restrictions** (`addonCombatRestrictionsForced`, `addonPvPMatchRestrictionsForced`...):
  if players can set them, BG / instance secrecy can be tested anywhere → **candidate**.
- `references/spellactivationoverlay.md` (MIT): proc alerts as engine aura slots built from your
  OWN XML template (`templateNames`), chosen per spell by `C_Secrets.GetSpellAuraSecrecy`.
- `references/doesitdie.md` (MIT): an author's verified table of hidden vs readable values (target
  health secret even out of combat, combo points secret, `UNIT_COMBAT` amounts readable on its
  build, but secret since 70755: see `references/dec-2026-sweep.md`),
  StatusBar comparisons, `curve:Evaluate(secret)` erroring; plus TrufiGCD and tullaRange.
- `references/tellmewhen.md` (GPL-3.0: ideas only): the "restricted mode" aura model (no
  enumeration in combat, only lookups by identifier; caches stale when combat ends without
  `UNIT_AURA`), the access stamp that blocks EVERY call on aura buttons, recycling groups / slots by
  index, rule-formatted secret timers, a secrecy panel telling users what works in combat; Forever
  has no `UNIT_HEALTH_FREQUENT`.
- `references/priestly-magely.md` (MIT): two buff managers with probes and dated measurements:
  **auras are unreadable in combat for every unit** (index reads throw, by-name returns nil),
  Fortitude 3600 s, secure snippets broken, addon CVars not persisted, talents unreadable.
- `references/buffwarden.md` (MIT): a missing-buff helper: never ask while auras are secret ("unknown", never "missing"), weapon enchants readable mid-fight, OWN talents readable through `C_Traits`, `UnitInRange` secret (let the click decide range).
- `references/usefulplates.md` (GPL-3.0: ideas only): "next swing" abilities lie about range (Heroic
  Strike true at 30 yd); hunter range ladder with items; absorbs secret → StatusBar overlay; combo
  points live on the target; the client loads a `_Mainline.toc` on Forever when both exist.
- `references/wanteddeadordead.md` (MIT): world PvP enemy awareness compared with Mage Kit's: a
  stricter stealth test, `UNIT_TARGET` rescans, the PvP flag event, honorable kills via statistic
  588, Battle.net sharing across factions, secure rows kept in combat with alpha-only health bars.
- Unbuffed, in `references/buffwarden.md` (MIT): `GetUnitAuraBySpellID` keeps answering in combat
  for Blizzard's whitelisted long-term raid buffs; ID proves presence only (ranks), name decides
  absence; three-value answers, nil never drawn as missing.
- `references/bazui.md` (GPL-2.0-or-later, reusable in Context): secrets forbid comparing, arithmetic
  AND truth tests (secret booleans can't go in an `if`); secret colors draw black; aura reads refuse
  and `pcall` can't catch it; ask per aura index; interruptible is secret on every unit but you and
  your pet (color by `SetVertexColorFromBoolean`, decide only whether YOU can kick).
- `references/warlock-addons.md` (MIT / Apache-2.0 / GPL-2.0+, read 2026-12-10): the Forever
  Warlock addons: DoTs by engine aura slots with `includeSpellIDs`, or remembered from your casts
  with the aura instance-ID list as a side channel; Nightfall from Shadow Bolt's `castTime` reading 0;
  shard deletion on the next hardware event; the pet spellbook only while the demon is out.
- More in `references/addon-lessons.md`: your layer from creature GUIDs (RareNet; **broken since
  71037**, GUIDs are obfuscated: use `UnitPhaseReason`, see `references/dec-2026-sweep.md`), **mana regen facts** (FullManaForever: continuous regen,
  `GetPowerRegen` secret in combat, own casts and costs readable), Manners (`[@unit]` macro
  conditionals don't resolve on Forever; Forever-only spell ranks 1299xxx).
- Small finds in `references/addon-lessons.md`: **LibEditMode** (Edit Mode integration for our
  frames, embeddable unmodified: Context's drag-and-drop groups), Mechanic (dev tooling: API stubs
  generated from the docs for offline tests), KSmartDebuff, Metails, ForeverRing, Datamine, DBM-PvP,
  flyPlateBuffsFixed.
- Not summarized here: Threat Plates (its source `.toc` has no Forever line), HealBot and OPie (no
  public source). Reading any other third-party addon, and how its license or AI-use notice is
  handled, follows the workspace's `CLAUDE.md`; notes that reach this skill stay in our own words.

## 14. December 2026 sweep (501 more Forever repos, builds 70338 to 71346)

Read `references/dec-2026-sweep.md` for: corrections to the entries above (secure snippets, GUID
layer detection, `UNIT_COMBAT` amounts, an empty aura list meaning "unknown", Arcane Intellect
lasting 3600 s), more ways to read hidden values (combat-log message colours, frame-order
attribution, spell cost revealing procs, tooltip line counts), GCD spell 29515 and `isOnGCD`,
`IsNamePlateUnitBehindCamera`, talents by tree position, the calls now forbidden, and the open
contradictions still to probe. All of it is **reported** until seen in game. API changes between
those builds are in the `wow-forever-api` skill (`references/api-changes-70338-71346.md`).

## 15. Study run 2026-12-10 (the big addons: JustAC, Questie, ConsolePort, GSE, the boss mods)

Read `references/study-2026-12-10.md` for: spell **1283885** as a global-cooldown reference that is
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

- `references/ellesmereui-secrets.md`: the 10.1.1 rules of engine aura containers (the creation
  window, "mine" is the `PLAYER` filter token and not the candidate field, the identity gate, lending
  to nameplates, the group header that creates a container per member); **two stack gates with no
  Lua comparison** (the game counts through a rule formatter and a mask; or a one-unit status bar
  fed from Lua, which also gives "health below X" and "time left below X"); channel bars that
  stick; power max secret on units you don't control; **no pandemic window on Forever**; threat
  secret on nameplate tokens; the contradictions still to measure.
- `references/ellesmereui-taint.md`: the rules for touching Blizzard frames, each with its
  incident: hooks inside secure pipelines only schedule, ScrollBox first layout, menu callbacks,
  read-back taint, widget trees, chat edit boxes and `FCF_` functions, bag buttons made in combat;
  **Edit Mode's `...Base` methods**; the click gate on secure unit buttons and the `useOnKeyDown`
  attribute; the write window at combat start; **chat is secret in dungeon and raid maps**.
- `references/ellesmereui-framework.md`: the keyed combat queue, the CPU budget against the script
  watchdog, who the profiler bills, saved data / profiles / import / migrations, its layout editor's
  position model, how its action bar paging and key routing work, calls it makes with no click, and
  **its public APIs for other addons** (skin, movers, options page, and
  `GetCDMIconsForSpell` to know its Cooldown Manager already shows a spell).

Corrections this brought to earlier sections: the identity gate is at
`Blizzard_AuraContainerUtil.lua:52-104` on 71346 (section 1 says 51-86); stack counts are plain in
the open world and hidden in instances (section 6 said secret everywhere); "threat is readable"
holds through `"target"`, not on nameplate tokens (section 6); nameplate range may be capped at 45,
not 60 (section 2); the Cooldown Manager's pandemic edge never fires on Forever (section 8).

## 17. Measured in game by us, 2026-12-11 (build 71346, open world)

Read `references/measured-2026-12-11.md` before writing a guard, a probe or a headless test. It
holds our own measurements (one character, solo, in and out of combat; no instance yet):

- **Curve and duration objects are userdata**, not tables: `type(x) == "table"` refuses every real
  one and the feature silently never shows. Test stubs must be userdata too (`newproxy`).
- **A truth test on a secret boolean raises**; on a secret number it passed. Never test a possibly
  hidden value: return the value with a plain yes/no and test the yes/no. No headless test catches
  the mistake; read the source for it.
- `secretwrap(v)` is callable by addon code: a probe can make a real secret out of combat.
- `UnitHealth` is secret out of combat too; what else is hidden or plain in a fight.
- **Every read-back is sealed** (status bar value and fill geometry, font string text and widths,
  alpha, desaturation): the routes closed on Retail are closed here.
- Seen working: `SetAlpha` from a secret, the health curve into an alpha, an aura container slot in
  a fight, the one-unit status bar gate of section 16 on hidden whole numbers, and "under N seconds
  left" drawn by `duration:EvaluateRemainingDuration(curve)` into an alpha.

This moves to **measured** (open world): the gate of section 16, the 1283885 reference of section
15, and "aura lists raise in a fight". A plain `1 / 0` did not raise, against the note in
`references/ellesmereui-framework.md` ("no division without a check").

## 18. Character, gear, talents, professions and achievements (read in the source, 2026-12-11)

Read `references/character-and-progress-apis.md` before writing anything that shows who the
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

Read `references/study-2026-12-11.md` before building a menu, a level colour, a unit tooltip, a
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
  `references/character-and-progress-apis.md` (declared).
