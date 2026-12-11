# EllesmereUI 10.1.1: drawing from secret values

Source: EllesmereUI 10.1.1 by Ellesmere (`EllesmereGaming/EllesmereUI`, commit `2032e38`, read
2026-12-11). Its license reserves all rights, so nothing here is copied: each entry is OUR summary
of an idea, with the file to read for the author's own explanation. It updates
`forevercoreskill.md` (our notes on 9.4). Status per the catalog: **reported** = the author's field
note, **code only** = the code does it with no field note, **declared** = present in Blizzard's
Forever source at 1.60.1.71346. None of it has been seen in game by us.

EllesmereUI ships one codebase for retail 12.x and Forever and gates the differences on a client
flag: each entry says when it is retail only.

## Engine aura containers, the 10.1.1 rules

| Rule | Summary | Where |
|---|---|---|
| The creation window | A slot button can be set up only inside `initializeFrame`: the engine runs it through a secure call and restricts access right after. Icon, timer, count, application bar, dispel texture and your own child regions all go there. An error inside it kills the slot and the engine's batch: wrap the body in `pcall` and report the first error a frame later. | `EllesmereUI_AuraKit.lua` |
| "Mine" is a filter token | `HARMFUL\|PLAYER` (or `HELPFUL\|PLAYER`) means cast by you. The candidate field `isFromPlayerOrPlayerPet` is true for ANY player's aura (**reported**, stated in two modules). For "is this aura mine" in Lua, compare `sourceUnit` when it is readable. | `EUI_UnitFrames_AuraContainers.lua`, `EUI_AuraBuffReminders_Auras.lua` |
| The identity gate | On a unit you can assist, spell-ID candidate filters are ignored for debuffs, and a group with `includeSpellIDs` shows nothing (**declared**, `Blizzard_AuraContainerUtil.lua:52-104` at 71346). Cutscenes and vehicles silently switch such filters off: set them again after. | same |
| Filter tokens beat candidate fields on enemies | In instanced PvP a "stealable" candidate showed nothing while the `DISPELLABLE` token worked (**reported**). Blizzard's "important on a nameplate" rule can be rebuilt as `HARMFUL\|PLAYER\|INCLUDE_NAME_PLATE_ONLY\|!CROWD_CONTROL` plus the candidate that marks auras for the personal plate. | `EUI_Nameplates_AuraContainers.lua` |
| Ranks | On Forever its spell lists name every rank ID of a spell. Whether `includeSpellIDs` needs every rank is our inference, not a stated fact. | nameplate debuff presets |
| Lending | Pre-build a holder with its containers; to lend, parent the holder to the plate and bind once (`SetUnit`, then update all auras). To take it back, only hide the holder: while hidden, a container does no event or aura work, so there is nothing to unbind. Never re-parent a container into another holder (a hard error in the field). Groups are never removed, only capped at 0. | `EUI_Nameplates_AuraContainers.lua` |
| Who may anchor | Only frames made from `DisableUntrustedLayoutScriptsTemplate` may anchor to a container. Nothing outside may anchor to an engine button: glows and texts are children of the button. | same |
| Combat | The suite disagrees with itself: AuraKit and the nameplates say creating a container in combat is legal since build 68914 (a test pass dated 2026-07-23, client not named); the Cooldown Manager files call it illegal and build only out of combat. **Create out of combat, lend in combat** until measured. The parent of an anchored engine container gets a blocked action on `SetSize`, `SetPoint`, `Show`, `Hide` in combat: change its alpha and replay the change after. | AuraKit, `EllesmereUICdmTbbDecimals.lua` |
| No show / hide scripts on engine buttons | A script hooked on an engine button's show or hide makes the engine's own secret `SetShown` throw (**reported**, 2026-08-14). "Buff missing" can't be built that way. | raid frames aura file |
| Group headers | The secure group header creates one aura container per member frame when it carries the attribute `auraContainerTemplate` (**declared**, `SecureGroupHeaders.lua:111-112`): the only way to get a container for a member who joins in combat. | `EUI_RaidFrames_AuraContainers.lua` |
| Swipe off, numbers on | `SetDrawSwipe(false)` on the button's cooldown hides the swipe and keeps the countdown. | AuraKit |
| Timer text bands | A numeric rule formatter with breakpoints (tenths, seconds, minutes, hours, days; its bands change at 90 s, 5401 s and 129601 s) on the duration text, update interval 0.05 s for tenths. Never read back. | AuraKit, `EllesmereUICdmTbbDecimals.lua` |
| Shown animation | A comment says Forever lacks `AddAuraShownAnimation`; the 71346 source declares it (`Blizzard_CustomAuraButton.lua:327`). Test for the method on a live button. | AuraKit |
| Restriction probe | "Are auras restricted now" = `C_Secrets.ShouldAurasBeSecret()` first, then a `pcall`ed read by index; only the "restricted" answer is cached for the frame; entering takes effect at once, leaving waits for the lift. (BazUI reports that `pcall` does NOT catch this refusal: unmeasured by us.) | AuraKit |

## Gates: a secret number decides what is visible, Lua never knows

### The game counts (stack gate that works in instances)

1. A one-slot container on the unit with `includeSpellIDs` for the aura.
2. In the slot's creation window, make an invisible font string (large font, alpha 0, no wrap)
   and register it as the button's application count with a numeric rule formatter. The
   formatter's breakpoints print ONE narrow character below the range, a LONG run of wide
   characters inside it, and one narrow character again above it. The engine writes the formatted
   count on every update, and an empty text when the aura is gone.
3. A mask texture (plain white, clamp-to-black wrap, NEAREST filter) is anchored by two corners so
   its right edge is the text's right edge. Closed, the mask ends left of the area to gate; open,
   it runs past it.
4. Add the mask to every texture that should follow the condition.

A comparison becomes a half-open range: `>= n` is [n, inf), `> n` is [n+1, inf), `< n` is [0, n),
`<= n` is [0, n+1), `== n` is [n, n+1).

Traps the author recorded (**reported**, one dated 2026-12-03):
- two corner anchors, not a corner and an edge middle (the mask then takes the texture's own height);
- NEAREST filtering, or the stretched white fades over a wide band at the edges;
- let the mask overshoot a few units top and bottom (text snaps to whole pixels);
- the mask lives under the slot button, which refuses every call while auras are restricted, the
  call that adds or removes that mask on your texture included: bind it ahead, re-bind at the lift;
- build, change and release gates only out of combat;
- one gate can serve the whole screen: stretch a proxy over `UIParent` and scale it so the open
  text runs past the screen, then nothing has to follow the buttons.

Where: `EUI_CDM_BarGlowStackGate.lua`, `EUI_CDM_StackGlowTwin.lua`, `EllesmereUICdmTbbDecimals.lua`.
APIs **declared** at 71346: `C_StringUtil.CreateNumericRuleFormatter`, the formatter's
`SetBreakpoints`, the button's `SetApplicationCount`, `Texture:AddMaskTexture`.

### Lua feeds the number (stacks, health, time left)

A status bar with range (edge - 1, edge): empty below the edge, full at or above it. A mask the
size of the gated area rides the fill texture's edge: for a lower bound the mask's RIGHT side is
anchored to the fill's right, so the mask sits on the area only when the bar is full; for an upper
bound its LEFT side is, so it is pushed off when the bar fills. "Equal" is two gates with both
masks on the texture. Feed it with `SetValue(secret)`.

The same gate takes any secret number Lua can hold:
- a stack count from a Blizzard item;
- `UnitHealthPercent(unit, false, stepCurve)` for "health below X" or "above X";
- `duration:EvaluateRemainingDuration(stepCurve)` for "time left below X".

Where: `EllesmereUICdmBarGlows.lua`, `EllesmereUICdmBarGlowConditions.lua`, `EUI_CDM_HookTrinkets.lua`.
Status: **code only**.

If you build the EverAuras form instead (an application bar 0..N and a clip): an application bar
the game hides redraws its PREVIOUS state when shown again (**reported**, 2026-12-03). Keep its
minimum at 0.

### Smaller ones

| Idea | Summary | Where |
|---|---|---|
| Alpha from a count | `SetAlpha(secretCount)`: alpha is clamped, so 0 stacks hides and 1 or more shows. | Cooldown Manager hooks |
| Time left, no gate | A step curve through `EvaluateRemainingDuration` straight into `SetDesaturation` or a swipe's alpha. | `EUI_CDM_HookTrinkets.lua` |
| Text that hides at zero | An undrawn 0..1 status bar is fed the raw value; a clip frame is anchored to its fill; the text sits inside the clip. | `EUI_UnitFrames_Builders.lua` |
| Threshold colors on a bar | One overlay bar per threshold, each laid exactly on the main bar's fill texture with range (N-1, N), each parented to the one before so the highest crossed draws last. | `EUI_CDM_BuffBarFrames.lua` |
| Charges as a length | A hidden count bar (0..max) plus a one-charge-wide progress bar anchored to its fill edge and run by a duration; a clip up to the progress bar's edge. A sum drawn with no arithmetic. | `EllesmereUICdmBuffBars.lua` |
| Kick-ready mark on a cast bar | Two status bars whose anchors cross: the mark shows only where the cast outlasts the kick's cooldown. | `EUI_Nameplates_Cast.lua` |
| Kick ready, as a color | The kick's cooldown duration object, its zero test, then `EvaluateColorValueFromBoolean` per channel. | `EllesmereUI_Kick.lua` |

## Text, color, alpha

- Percent text: `UnitHealthPercent` with the scale-to-100 curve constant, then one format call.
- Class color under identity restriction: `C_ClassColor.GetClassColor` on the secret class, or a
  fold of `UnitIsUnit` over the roster through `EvaluateColorValueFromBoolean`.
- **`SetAlphaFromBoolean` on a TEXTURE** drew nothing while `GetAlpha` read back the true branch
  (**reported**, measured 2026-08-12 on "Midnight"). EllesmereUI calls it on frames only. Mage Kit
  measured a texture working on Forever (2026-10-07): a contradiction to re-measure. Hosting the
  texture in a small frame is safe either way.
- A frame whose alpha came from a secret makes its children's `GetAlpha` secret too.
- Never write a `unit` field on a secure unit button: the ping mixin reads it and fails on the
  secret GUID (**reported**, 2026-08-20).
- `UnitEffectiveLevel` reads -1 on Forever for units ten or more levels above you while
  `UnitLevel` still has the level (**reported**).

## Cast bars and channels

- Bars run on `UnitCastingDuration` / `UnitChannelDuration` into `SetTimerDuration`. Start and end
  times, latency and pushback are worked out for the player only.
- **A channel bar that sticks or never shows**: the channel-stop event carries no usable cast ID,
  so re-read `UnitChannelInfo` on the next frame and stop only if it is empty; when the channel-start
  event fires while `UnitChannelInfo` is still empty, retry on the next frame. Redraw tick marks
  after a rebuild mid-channel (**reported**: they vanished when a haste buff arrived).
- Under restriction `UnitCastingInfo` can return a stale secret result for a cast that just
  stopped: let the stop events end the bar.
- Ticks = channel length over tick interval, no tick at the start. On Forever the channel text is
  the generic "Channeling": show the spell name.
- `type(UnitCastingInfo(unit))` errors when nothing is cast: wrap the call in parentheses.
- A finished bar timer keeps drawing its finished state; `SetValue(0)` then reads back 0
  (**reported**, 2026-08-08).

## Health, power, range, threat, meters

- **Power max is secret on Forever for every unit you don't control**, even when it is 0.
- Low health with no comparison: a step curve through `UnitHealthPercent` into `SetAlpha` (the
  result is always secret for health).
- Mana after the current cast: a reverse-fill bar on the mana fill's leading edge, max =
  `UnitPowerMax`, value = the running cast's cost from `C_Spell.GetSpellPowerCost`.
- Five-second rule and regen ticks: a 5 s sweep after any of your casts with a mana cost, then 2 s
  sweeps while `UNIT_POWER_UPDATE` for mana keeps arriving; one duration object and one animation
  group, no per-frame Lua, no mana read.
- Range: `IsItemInRange` is protected against non-attackable units in combat and in protected
  instances; `C_Spell.IsSpellInRange` is the fallback. Action slots have an event-driven check:
  `C_ActionBar.EnableActionRangeCheck` then `ACTION_RANGE_CHECK_UPDATE(slot, inRange, checksRange)`
  (**declared**), with no initial state, so sweep once after enabling. Group frames: `UnitInRange`
  (secret) on `UNIT_IN_RANGE_UPDATE` into `SetAlphaFromBoolean`; a dead member is tested with the
  class's resurrection spell.
- Threat: percent and status from `UnitDetailedThreatSituation` are secret on NAMEPLATE tokens and
  plain through `"target"`; `UnitThreatSituation` on plate tokens is compared plainly. This narrows
  "threat is readable on Forever".
- Combo points on Forever belong to the target: `GetComboPoints("player", "target")` and
  `COMBO_TARGET_CHANGED`, not `UnitPower`.
- Wand: `PLAYER_SWING` with the ranged type plus the auto-repeat start and stop events. A Forever
  beta note says Shoot needs 0.5 s standing still: "stop moving by" = next shot - 0.5 s - latency.
  Blizzard's own swing timer flips the same range-check flag: set it again on target change.
- Damage meter: `C_DamageMeter` returns sources already sorted, so each row takes
  `SetMinMaxValues(0, firstRowTotal)` and `SetValue(total)` with secrets and nothing is sorted in
  Lua. Values stay secret for a moment after `PLAYER_REGEN_ENABLED` (**reported**): read them on
  `ADDON_RESTRICTION_STATE_CHANGED` for the combat type.
- Missing raid buffs: read a buff family only when `C_Secrets.ShouldSpellAuraBeSecret` is plain
  false for every rank; answers are has / lacks / **unknown** (secret, error, offline, out of sight,
  names not loaded), and unknown is never drawn as missing.
- No pandemic window on Forever: Blizzard opens one only when
  `C_UnitAuras.GetRefreshCarryOverDuration` is above 0 (`CooldownViewer.lua:526-540` at 71346), and
  a vanilla refresh carries nothing over. EllesmereUI switches every pandemic path off there.
- On Forever the `nameplateMaxDistance` CVar tops out at 45, and asking for more makes plates
  appear from closer, not farther (**reported**).
- Stack counts: newer code treats them as plain in the open world and hidden in instances, which
  revises the 9.4 note ("secret even in the open world").

## Contradictions to measure

| Topic | EllesmereUI | Elsewhere in this skill |
|---|---|---|
| `pcall` around a restricted aura read | relied on | BazUI: not catchable |
| Container creation in combat | legal (two modules) / illegal (one) | Cooldown Manager Centered: no creation in combat |
| `SetAlphaFromBoolean` on a texture | draws nothing | Mage Kit: measured working |
| `[@unit]` macro conditionals | its Forever macro editor offers `@mouseover`, `@focus`, `@pettarget` | Manners: they don't resolve |
| Global cooldown reference | spell 29515 | spell 1283885 (keep) |
| Item cooldowns in combat | compared plainly; no secret flag at 71346 | PadKeys: secret |
| Chat sends from code | PARTY from an event, WHISPER from a ticker | Wuber: blocked |
