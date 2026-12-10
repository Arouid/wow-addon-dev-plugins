# December 2026 sweep: 663 more Forever repos

On 2026-12-10, a GitHub code search on `.toc` files (`16001`, `Interface-Camelot`, `Interface-Forever`)
found 501 Forever repos missing from the October list (`WoWAddons-workspace/docs/forever-github-repos.tsv`).
All were read except three, whose licenses forbid reusing their systems: Zore's Scrolling Battle Text,
AeonUI/MuscaUI, and Bleakfiber. That left 339 licensed repos and 162 with no license. Finess allowed
reuse of the unlicensed ones on 2026-12-10 (see CLAUDE.md). Everything below is written in our own
words, and each entry is checked against the Forever UI source at build 71346.

Status words follow SKILL.md. "author" = the other addon's author measured it in game.

## Corrections to SKILL.md

| Our entry | What changed | Status | Source (license) |
|---|---|---|---|
| Secure snippets are broken (69893/70009) | Pagle's probe ran a `SecureHandlerWrapScript` snippet from a key press on **70338** (2026-10-11): the snippet ran and changed a binding. Wise ships SecureHandler code on Forever. | author; **re-probe** | timemir/pagle-addon `probes/qol/results/2026-10-11-build70338-report.md` B12 (GPL-3.0); claytonkimber/Wise `AGENTS.md` (MIT) |
| Your layer from creature GUIDs (RareNet) | Blizzard obfuscates the server and spawn IDs (and later the realm ID) in creature GUIDs, so the trick is gone. `UnitPhaseReason(partyN) == Enum.PhaseReason.Sharding` marks a party member on another layer (secret when identity is restricted). | notes + reported | Wowhead 2026-11-21; WuberAddon/wuber `docs/FIELD-NOTES-WOW-FOREVER.md` §12.7, 13.4 (GPL-3.0) |
| `UNIT_COMBAT` amounts readable (DoesItDie table) | `amount` is `SecretValue` since 70755. Measured secret in combat (70790); BattleText saw 0 readable amounts on its own hits. Action, flag and school stay plain. | declared + author | UnitDocumentation.lua:4178; BlakeDevGroup/QuestTargetHelper `Docs/ProbeFindings.md` (MIT) |
| Empty aura list = missing? (open question) | In combat, the player's aura scan can come back **empty** instead of secret. Treat empty as unknown while `ShouldAurasBeSecret()` is true. | reported | vattiss/wowkit Glowing Bars (MIT), via corporategoth/rotationmaster `docs/restricted-clients.md` |
| Mage Kit `AI_DURATION = 1800` | Arcane Intellect is **3600 s** (3600.001 measured), as are Kings, Wisdom and Mark of the Wild. Hunter and warlock pets refuse class buffs by design. | author (70338) | pagle `qol` report B7; Spotnick2/priestly `docs/FOREVER-PROBE.md` |
| `CheckInteractDistance` keeps answering in combat | Reported blocked in combat ("reserved for the Blizzard UI") on 2026-11-26. Re-measure; meanwhile gate it. | reported | rubertsmann/wowaddoncollection guildgames (no license) |

## Reading hidden values

- **Combat Log lines as a side channel.** You can register `COMBAT_LOG_MESSAGE(message, r, g, b, order)`.
  Since 70205 the message is a K-string, but **r, g and b are plain**. If you write a per-event colour
  palette into the saved Combat Log filter at logout, the colour tells you the event kind: swing, tick,
  heal, kill or miss. Skip lines with `order == Oldest` (replays). The lines only flow while the filter
  is enabled. `C_CombatLog.SetFilteredEventsEnabled(true)` is allowed from addons. **Never** call
  `ApplyFilterSettings`: it's blocked and breaks Blizzard's processor until reload. → author, 2026-11-18
  (severd8/battletextforever `DEVNOTES.md`, MIT).
- **Hit attribution by frame order.** `UNIT_COMBAT` fires for every unit token. Queue a frame's events
  (your cast, line events, hits) and resolve them at frame end:
  - one cast in a frame names its hits;
  - a tick's line follows its hit;
  - a swing's hit comes 0.2-1.5 s after `PLAYER_SWING`.

  → author (same source).
- **Procs through spell cost.** `C_Spell.GetSpellPowerCost` stays readable in combat, and a free-spell
  proc drops the cost to 0. Check it on player `UNIT_AURA`: the event fires even though its payload is
  secret. For a mage this catches Clearcasting. → author, 2026-10-09 (JoeyMckenzie/Stormhide
  `docs/api-research.md`, MIT).
- **Aura presence through a hidden tooltip.** Call `GameTooltip:SetUnitAura(unit, i, filter)` on a
  private tooltip; `NumLines() > 0` means an aura sits at that index, even while `GetAuraDataByIndex`
  throws. The name line may be secret. → reported, shipped (wow-forever-data-science/PadKeys
  `PadKeys_Auras/Auras.lua`, MIT).
- **Item cooldowns in combat.** A bag item's numbers are secret and it has no duration object, but an
  action slot holding the item gives one: `C_ActionBar.GetActionCooldownDuration` /
  `GetActionChargeDuration`. → reported (PadKeys `CLAUDE.md`).
- **Text that hides at 0.** `C_StringUtil.WrapString(C_StringUtil.TruncateWhenZero(secret), before,
  after)` gives a blank line for 0. Both accept secrets from tainted code. → declared + shipped
  (BattleText).
- **Curves take secrets only through Blizzard.** `LuaCurveObject:Evaluate` and the colour curve's
  `Evaluate` are `AllowedWhenUntainted`, which confirms DoesItDie's "Evaluate(secret) errors". →
  declared (LuaCurveObjectAPIDocumentation.lua:47).
- **Health curves.** Pass `usePredicted = false` to `UnitHealthPercent`, or an incoming heal pushes it
  past 100 %. `UnitHealthMissing` is `SecretReturns` too. → reported (PadKeys) + declared.
- **"Is anything on me?"** `UnitThreatSituation("player")` with no mob answers for every mob you're on,
  with no enemy token needed. It read as plain in Fathom's runs. → declared (UnitDocumentation.lua:3244)
  + author (Iceberg-Engineering/wow_addons `docs/fathom/DESIGN.md`, MIT).
- **In a dungeon, out of combat**, an unpulled elite's GUID, name, creature type, health and tooltip
  are secret, but level, classification, `UnitCanAttack`, dead and tap-denied stay plain. → author,
  2026-12-08 (rubertsmann guildgames, no license).
- **`secret == nil`** gives false without throwing, and `issecretvalue(nil)` answers. A secret used as
  a table key makes every lookup in that table secret. → author (Fathom, 2026-11-24) + reported
  (matejkadlec/forever-addons, rights reserved).
- Aura data can turn secret at a boss pull **before** `InCombatLockdown()`, and in a battleground
  `GetAuraDataByIndex` errored out of combat. Gate reads on `C_Secrets.ShouldAurasBeSecret()`. →
  author (korallis/KstyleUI `AGENTS.md`, rights reserved; Stormhide 2026-10-05).

## Cooldowns, GCD and engine widgets (Stormhide, MIT, measured 2026-10-10 unless noted)

- **The GCD spell on Forever is 29515**; 61304 returns nothing (Fathom confirms). Its duration is
  secret in combat: spell 1283885 is never secret (`references/study-2026-12-10.md`). `isOnGCD` in
  combat can be:
  - `true`: only the GCD covers the spell;
  - `false`: the spell's own cooldown;
  - `nil`: an off-GCD spell.

  So `isActive and isOnGCD ~= true` means a real cooldown.
- `SPELL_UPDATE_COOLDOWN`'s first argument is the spell ID. It arrives 0.1-0.17 s **before**
  `UNIT_SPELLCAST_SENT`, the earliest "what am I casting" edge. You can measure the GCD length in combat
  by polling 29515's `isActive` every frame.
- `PLAYER_IN_COMBAT_CHANGED` fires in the same frame as `PLAYER_REGEN_DISABLED`;
  `ShouldCooldownsBeSecret()` is already true there while `InCombatLockdown()` is still false.
- **Radial rings:** `StatusBar:SetRenderMode(Enum.StatusBarRenderMode.Radial)` +
  `SetTimerDuration(C_Spell.GetSpellCooldownDuration(id, true), …)` works in combat. `IsZero()` on a
  duration is secret in combat.
- **Stack gates without clips** (measured 2026-10-19):
  - `auraButton:SetApplicationBar(bar, {minApplications = m, maxApplications = n})` shows the bar only
    from m stacks;
  - one container per orb places orbs anywhere;
  - `SetApplicationCount(fs, {formatter})` with a numeric-rule formatter maps each count to its own
    text.
- Limits: a widget or animation target outside the aura button's tree is rejected, and no animation
  fires on a stack change or refresh.
- `UnitCastingDuration` is plain enough in combat to feed `SetTimerDuration` (Fathom, 2026-11-25).

## Enemy awareness and position

- **`C_NamePlateManager.IsNamePlateUnitBehindCamera(plate)`** returns a plain boolean. For Mage Kit's
  stealth test, a plate that vanishes while it was NOT behind the camera is a much stronger stealth
  signal than the screen-margin guess. → declared (NamePlateManagerDocumentation.lua:30) + shipped
  (Konlet/Where `Core/Tracker.lua`, no license).
- **Ghosts are invisible to enemies**, so an enemy seen dead and then alive has resurrected. →
  reported (drptbl/corpsecamp, MIT).
- `C_PvP.GetZonePVPInfo()` replaces the missing global `GetZonePVPInfo`. → author 70338 (pagle) +
  declared.
- `GetUnitSpeed` is secret in combat; `UnitPosition("player")` stays plain outdoors, in combat too. →
  author, 2026-11-28 (rubertsmann, no license).
- **Distance to a map point:** `C_InGameNavigation.GetDistance` measures to the super-tracked waypoint,
  so set a user waypoint first. Since 71309 it returns nothing where your position is restricted.
- Your own spec comes from `C_Traits`: the active `CamelotCombat` config's nodes cluster into three
  `posX` bands in classic tab order (Mage: Arcane, Fire, Frost). → author, one Mage (Tgaarden/Gaar.WowAddons
  `docs/forever-client-findings.md`, no license).

## Taint, frames and forbidden calls

- **Forbidden even from a click:** `C_TradeInfo.SetTradeMoney`, `C_Club.SendCharacterInvitation`,
  `C_GuildInfo.Invite`, `AcceptProposal` (by every route), `BuyTrainerService`, and an addon's own
  `ReloadUI` (a secure `/reload` macro works). `CompleteLFGRoleCheck(true)` is allowed. → author (Wuber,
  oxedtv/OxedHub, KstyleUI, notes).
- `SendChatMessage` from code is blocked; whisper through a secure macro click as `/w First-Surname`.
  `C_ChatInfo.PerformEmote(token, name)` works from a timer. → author (Wuber).
- **Updates add restrictions silently.** Combat-log registration started raising the popup at login on
  70959. Play once with the taint log on after every client update. → author (Wuber).
- **Never** `RegisterGameMenuEscHandler` (it taints every Esc handler); use `UISpecialFrames`. Open
  Blizzard windows by `/click`-ing their own button from a secure button. → reported (PadKeys).
- **Never hook `OnShow`/`OnHide` on an engine aura slot or its button**: the client refuses, and it
  stopped a whole module. Anchoring to a frame with the `UntrustedLayoutScriptExecution` aspect is
  refused. → author (KstyleUI, rights reserved).
- Opening the talent frame from addon code taints the action bars' `snappedToFrame`, and a pet-bar
  update in combat then blocks `SetPointBase`. → author, once (Huijting/MidnightHelper, MIT).
- `C_TradeSkillUI.CraftRecipe` is blocked from `OnUpdate` but works from a key or click (12/12). →
  author, 71139 (matejkadlec, rights reserved).
- Edit Mode frames replace `SetScale`, so call the widget's own through its metatable. `GetMouseFocus`
  is gone; use `GetMouseFoci()`. Edge getters can return nothing, not nil, so `tonumber(f:GetLeft())`
  throws. → reported + declared.
- Class IDs aren't contiguous (1-5, 7-9, 11; `GetNumClasses()` = 9). Retail's `Blizzard_Deprecated*`
  shims don't load, so bare `GetSpecialization`, `GetItemInfo` and similar are nil. → author 70009
  (Wise).

## Comms

- Group cooldowns are shared by the addon's own users. A message blocked in an encounter is queued and
  sent later, with the time left corrected. For non-users, the post-fight damage meter reveals Lay on
  Hands and Tranquility. → reported (42ndDesign/ForeverCDs, MIT).
- `/who` can run from code without a window: `C_FriendList.SetWhoToUi(true)`, then
  `SendWho('"First Surname"', …)` (it is `HasRestrictions`). Loading the vanilla-style Group Finder
  makes every `WHO_LIST_UPDATE` pop its window. → declared (WhoList.lua:257).
- `SendAddonMessage` returns the full `Enum.SendAddonMessageResult`, including `AddOnMessageLockdown`
  (11) and `TargetOffline` (12). Chat filters skip any event with a secret argument. → declared.

## Contradictions still open

- Does a new `.lua` load on `/reload`? We measured yes (2026-09); Wuber and matejkadlec say it needs a
  restart on November builds. Re-measure.
- Professions: Camelot overrides `GetDefaultShowUnlearned()` to false
  (`Blizzard_ProfessionsTemplates/Camelot/Blizzard_Professions.lua:16`), against our September reading.
