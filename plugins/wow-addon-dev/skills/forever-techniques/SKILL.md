---
name: forever-techniques
description: "Use before designing a WoW: Forever feature that shows something the client hides, when an old technique fails on a secret value, and before calling a display impossible. Ways to build on Forever 1.60.1, each with its proof and evidence tag: aura filters, engine-drawn timers and colors, distance, enemy awareness, secure buttons, Cooldown Manager hooks. Dated study notes sit in references/."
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

Build 70245 unless said. Mage Kit's files are the working examples (`MageKit/<file>`). Sections 0
to 5 are the core. Sections 6 to 20 are dated study notes: they live in
`references/study-notes.md` under the same numbers, and the index at the end of this file says
which one to open.
Promote an entry only after seeing it, and write the date.

## Measured in game first (2026-12-11, build 71346, open world)

What we measured ourselves outranks everything read in a source or another addon. This was
section 17.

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
  work there → **declared** (`Blizzard_AuraContainerUtil.lua:52-104` on build 71346; `references/plater.md`).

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
- Nameplates reach `nameplateMaxDistance` (60 on this player's client, reported 2026-10-08; the
  December 2026 read of EllesmereUI 10.1.1 suggests a cap of 45 instead: **unverified**, measure it
  before relying on either), and disappear when the camera turns away from them.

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
- **A weapon oil or stone in one click**: `SecureActionButtonTemplate` with `type = "item"`,
  `item = "item:<id>"` and `target-slot = 16` (main hand) or `17` (off hand), set out of combat.
  When the item's spell asks for an item target, Blizzard's click handler calls
  `UseInventoryItem(slot)`, so no target cursor is left for the player → **declared**
  (`Blizzard_FrameXML/SecureTemplates.lua:768-777`, build 71619); a public Forever food-bar addon
  ships it (QuickFoodBar 0.5.2, MIT) → **reported**. With two weapons, use two buttons or ask.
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

## 6 to 20. Study notes (open on demand)

Each row is a section of `references/study-notes.md`, which gives the summary and names the file
with the detail. Open the row the task calls for, not the whole file.

| Section | Read it when | Detail in `references/` |
|---|---|---|
| 6. EllesmereUI's source comments | engine aura containers, AND-logic tints, secret sinks | `forevercoreskill.md` |
| 7. Other installed addons | a pattern another installed addon already solved | `addon-lessons.md` |
| 8. Hooking Blizzard's Cooldown Manager | reading or decorating the four viewers | `cooldown-manager.md`, `cooldown-manager-centered.md` |
| 9. Plater and the aura container code | nameplate auras, the identity gate | `plater.md` |
| 10. Enhance QoL | damage meter tables, quality-of-life hooks | `enhanceqol.md` |
| 11. TargetedSpells | who casts at you | `targetedspells.md` |
| 12. MiniAuras | compact aura displays | `miniauras.md` |
| 13. The open-license addons | one file per addon read: the section lists them | one per addon |
| 14. December 2026 sweep | what 501 more Forever repos do, builds 70338 to 71346 | `dec-2026-sweep.md` |
| 15. Study run 2026-12-10 | the big addons: JustAC, Questie, ConsolePort, GSE, boss mods | `study-2026-12-10.md` |
| 16. EllesmereUI 10.1.1 in depth | secrets, taint, framework, its public APIs | `ellesmereui-secrets.md`, `ellesmereui-taint.md`, `ellesmereui-framework.md` |
| 17. Measured in game by us | now at the top of this file | `measured-2026-12-11.md` |
| 18. Character, gear, talents, professions, achievements | anything that shows who the character is | `character-and-progress-apis.md` |
| 19. Study runs of 2026-12-11 | the runs after the first measurements | `study-2026-12-11.md` |
| 20. Built in a shared library, 2026-12-12 | what was built from section 18 | `character-and-progress-apis.md` |

A correction replaces the line it corrects, in the section that holds it. Don't append it elsewhere.
