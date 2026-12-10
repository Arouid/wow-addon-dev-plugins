# What the Forever Warlock addons teach (read for WarlockKit, 2026-12-10)

Read on 2026-12-10 for Finess's Warlock addon. Shallow clones of each repo's default branch, all
`## Interface: 16001` (Warlock Upkeep also targets other clients). Notes are in our own words, with
file references. **Status: reported** (the authors' claims and code, not seen by us in game yet).

| Addon (CurseForge downloads, 2026-12-10) | Repo | License | Reuse |
|---|---|---|---|
| Warlock HUD (72.8K) | `data-lock/warlock_hud` | Apache-2.0 | code with notice |
| Warlock Tools Forever (33.9K) | `Dyres-Addons/WarlockToolsForever` | MIT | code with notice |
| Necrosis OG (8.6K) | `reckhou/Necrosis-OG` | GPL-2.0-or-later | Context only; ideas for others |
| Lockeye (7.2K) | `CakeRepository/Lockeye` | MIT | code with notice |
| Soul Shards Forever | `msromike/SoulShardForever` | MIT | code with notice |
| Grimoire, Warlock Upkeep, MeioShards, MeioPets, ShardBar, DoesItDie | on GitHub (2026-12-10) | MIT | code with notice |

Not read (no source, "All Rights Reserved"): Warlock Kit by Shuklock (77.5K, the most downloaded,
**same name as ours**), Foreverything Warlock (27.6K), Shard Grid, Warlock Click Tools. Warlock
All-in-One (17.7K) says MIT but links no source; it credits code from Warlock HUD and DoesItDie.
The AGENTS.md files of Warlock HUD and WTF are contributor guides, not refusals.

## Techniques

- **DoTs in combat: engine aura slots per spell** (way D). Warlock HUD's multi-target rows add one
  slot per DoT to an engine aura container: `container:AddAuraSlot(name, "HARMFUL|PLAYER",
  { candidateFilters = { includeSpellIDs = { [id]=true, ... } }, initializeFrame = fn })`, with a
  `CooldownFrameTemplate` inside for the countdown (`MultiTarget/Warlock_Hud_MultiTargetAuras.lua`).
  Same family as Mage Kit's `AuraSlots.lua`. Cost: the window turns protected, so it can't be
  shown, moved or resized in combat (their README, confirmed by a client trace).
- **DoTs in combat: remember your own casts** (ways A and C). Lockeye (`Modules/Dots.lua`) starts a
  timer on the enemy you cast at, from your cast event and the rank's duration (spell data, or what it
  measured earlier out of combat). When the game still returns the *list* of your aura instance IDs
  (`C_UnitAuras.GetUnitAuraInstanceIDs`, filter `HARMFUL|PLAYER`), a DoT whose ID leaves the list
  ended, and a cast whose ID never appears was resisted. When IDs are reissued on retarget, it
  re-matches them by the game's name sort order, which stays readable. Checks each ID with
  `C_Secrets.ShouldUnitAuraInstanceBeSecret` before reading it.
- **Nightfall without reading the buff** (way A). Lockeye (`Modules/Nightfall.lua`): Shadow Trance
  makes `C_Spell.GetSpellInfo(Shadow Bolt).castTime` read 0, and that value stays readable in combat.
  Same trick should work for any "next X is instant" proc.
- **Shard deletion needs a hardware event, one delete per event.** Every addon does
  ClearCursor → `C_Container.PickupContainerItem` (or `SplitContainerItem(bag, slot, 1)` for a
  stack) → check `GetCursorInfo()` is the shard (item 6265) → `DeleteCursorItem()` → ClearCursor.
  WTF (`Core.lua` ~580) runs it on the player's *next* input: a keyboard frame with
  `SetPropagateKeyboardInput(true)` and `OnKeyDown`, plus `WorldFrame:HookScript("OnMouseDown")`.
  Conflict: SSF (`Modules/Trimmer.lua`) says a delete works in combat on the live server; WTF saw
  `ADDON_ACTION_BLOCKED` from DeleteCursorItem in a dungeon and waits out combat and the Combat,
  Encounter, ChallengeMode and PvPMatch restrictions (`C_RestrictedActions.IsAddOnRestrictionActive`,
  `Enum.AddOnRestrictionType`). SSF also refuses a second delete while any shard is still locked.
- **Secure stone buttons act on release.** WTF (`Stones.lua` ~826): `SecureActionButtonTemplate`,
  `RegisterForClicks("AnyUp", "AnyDown")`, `SetAttribute("useOnKeyDown", false)`, so `/click`
  and the ActionButtonUseKeyDown CVar both work.
- **Demon abilities are only in the pet spellbook while that demon is out.** Lockeye
  (`Modules/Demons.lua`) records each demon's abilities and ranks on summon (`C_SpellBook`, the pet
  bank, after a short delay since the book fills late), then marks grimoires at the vendor
  Known / Upgrade / New.
- **Predicted DoT damage** (Warlock HUD, Warlock All-in-One, Dyre's Debuff Tracker): remaining ticks
  from spell descriptions, drawn as a segment on the health bar; the skull compares secret health
  with a StatusBar (see `doesitdie.md`).
- **Summon queue**: chat triggers in party, raid and whisper, the entry kept until the summon is
  accepted (Warlock HUD `Summons/`, Necrosis OG, Foreverything, Warlock Kit).

## What they all have (crowded) and what nobody does (open)

All of the top five: shard count and cap, Healthstone/Soulstone buttons and trade, target DoT
timers, Nightfall alert, summon queue, demon-armor reminder. Most: multi-target DoTs, Fear/Banish
timers, channel ticks, grimoire helper.
Nobody, as of 2026-12-10: world-PvP for Warlocks (enemy players nearby, who targets you, Felhunter
Spell Lock on enemy casts, Fear/Death Coil range from an exact-distance locator), a trainer page with
costs per level, and a keybind map tied to the kit. Mage Kit already has these for mages.
