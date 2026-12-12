# Character, gear, talents, professions and achievements on Forever (build 1.60.1.71346)

Read in Blizzard's UI source of build 71346 on 2026-12-11 (the generated docs, and the code the
Forever client loads), for a "character sheet" feature: who the character is, its stats, what it
wears, its talents, professions and achievements. About 120 functions and events were looked up.

Status of everything here: **declared** (read in the source), not seen in game, unless a line says
measured. A missing doc entry proves nothing; a function Blizzard's loaded code calls exists.
"Measured 2026-12-10" means two runs on build 71346, one character, open world: out of combat,
and, where a line says "in a fight", a solo fight. A dungeon and a battleground are still
unmeasured for everything on this page.

The rule that shapes the whole feature: a value you could not get is never a zero. Keep four cases
apart for every field: the client **withheld** it (secret), the function is **missing** on this
client, the call **raised**, or the client answered and its answer was **nothing** (no guild, no
rested experience, data not loaded yet). Show a mark for each, not `0` and not an empty string.

## What surprises someone coming from Classic or Retail

- **Your own stats can be secret.** `UnitStat`, `UnitArmor`, `UnitAttackPower`,
  `UnitRangedAttackPower`, `GetSpellBonusDamage`, `GetSpellBonusHealing`, the crit, dodge, parry and
  block chances, `GetCombatRating`, `GetManaRegen`, `UnitSpellHaste` and `UnitDefenseSkill` carry
  `SecretWhenUnitStatsRestricted`. That predicate has no unit condition: being the player doesn't
  exempt you. Measured secret for the player's own character in a battleground (build 70425).
  Measured 2026-12-10: out of combat in the open world `C_Secrets.ShouldUnitStatsBeSecret()` is
  false and every one of these reads is plain. **In a fight it is true and they are secret**, a
  solo fight against one mob in the open world included: the five primary stats, armor, defense,
  dodge, parry, block, attack and ranged attack power, spell power, healing, the three crit
  chances, spell haste and both mana regen values all came back secret. So a character sheet has
  no numbers of its own for most of a play session unless it plans for this.
  `C_Secrets.ShouldUnitStatsBeSecret()` is the plain yes/no. Blizzard's own
  character panel compares and subtracts these values because it runs untainted: never copy that
  code into an addon. `UnitResistance` carries the identity predicate instead, so by the docs it
  stays plain for a player where the stats don't (measured in that fight: plain, and so were
  `UnitHealthMax` and `UnitPowerMax` of the player, the power type and `GetAverageItemLevel`).
- **Showing a stat the client hides.** Two things that need no hidden value in Lua:
  - Keep the last plain number. Read while `ShouldUnitStatsBeSecret()` is false, on the stat
    events (below), and once more when a fight is announced; keep the numbers in memory and show
    them marked as "last readable", never as current. Don't save them as the character's stats.
  - Let the engine draw the live one. `FontString:SetFormattedText` and `SetText` are declared to
    take a secret from addon code (`SecretArguments = "AllowedWhenTainted"`; the text then carries
    the Text aspect, and its getters hand back secrets). Pass the value straight from the read to
    the call, guarded: only the `text` argument of `SetFormattedText` is declared. Seen
    2026-12-11 in a solo fight in the open world (one screenshot of a character window): 27 secret
    stats passed to ONE `SetFormattedText` call as `%d`, `%+d` and `%.1f` arguments were drawn as
    numbers. Measured the same night: out of combat a font string took a secret made with
    `secretwrap` as a `%.1f` and as a `%d` argument, and during a solo fight it took each of the
    21 secret stats on its own and all 21 in one call (a probe run twice, in two fights). Keep
    the guard and a fallback all the same, since Blizzard can close it in a hotfix.
    Do no Lua work on the value (no sum, comparison, colour or sort), anchor nothing to that
    text, read nothing back. Layout: a live number with its remembered twin beside it is long;
    plan three values to a row, since the text's width can't be measured once it holds a secret.
    Seen 2026-12-12 in a solo fight (one screenshot): three stats or three schools to a row, each
    with its twin, fit a 420-pixel column with nothing cut in the middle of a value.
- **Talents are a trait tree.** `GetNumTalentTabs`, `GetTalentTabInfo`, `GetNumTalents`,
  `GetTalentInfo`, `UnitCharacterPoints` and `GetActiveTalentGroup` are in no file of the build
  (measured 2026-12-10: nil in game, and so is the bare `GetSpecialization`). The route below was
  measured the same day: config, tree, three tabs and a count for each all came back plain.
  - The config: `C_ClassTalents.GetActiveConfigID()`, and when that is nil,
    `C_SpecializationInfo.GetCombatConfigIDForSpecGroup(C_SpecializationInfo.GetActiveSpecGroup())`.
    It can be nil right at login.
  - The tree: `C_Traits.GetConfigInfo(config).treeIDs[1]`. `GetConfigInfo` may return nothing at
    all. The config's type is `Enum.TraitConfigType.CamelotCombat`, not `Combat`: a filter on
    `Combat` finds nothing.
  - The three tabs: `C_Traits.GetGroupDisplayInfoByTreeID(tree)` (group ID, name, icon, in order).
  - Points per tab: `C_Traits.GetGroupCurrencyInfo(config, groupIDs)`, `currencyInfos[1].spent`.
    Match rows by `traitNodeGroupID`, never by position; a tab with no row has 0 points. Two calls
    instead of walking every node.
  - A class has one specialization ID, so "the spec" is the tab with the most points. Dual spec is
    unlocked when `GetNumSpecGroups() > 1`. Unspent points:
    `C_ClassTalents.HasUnspentTalentPoints()` (a boolean, then two counts).
  - Four functions of `C_ClassTalents` that switch a loadout or a specialization carry
    `HasRestrictions`: never call them.
- **The third value of `GetProfessions()` is First Aid** (first, second, First Aid, Fishing,
  Cooking). Measured 2026-12-10: seven values come back, the last two nil, and the third is skill
  line 129 (First Aid), then 356 (Fishing) and 185 (Cooking). Retail code reads Archaeology in
  that place. Name no position: walk every value with
  `select("#", ...)`, skip the nils, and take the name from `GetProfessionInfo(index)` (name, icon,
  rank, maximum, number of spells, spell offset, skill line, rank modifier...).
- `C_TradeSkillUI.GetProfessionInfoBySkillLineID` **can answer level 0 and maximum 0** for a
  profession the character has; Blizzard's own profession book then takes the rank from
  `GetProfessionInfo`. Never show that function's level on its own. Measured 2026-12-10: it
  answered 0/0 for all five professions of a character with no profession window open, an hour
  later the same five agreed with `GetProfessionInfo`, and at the start of the next session it
  was 0/0 again. It is empty early in a session; what fills it in is not known.
- Skills (weapon skills, Defense, languages) live in `C_SkillInfo.GetNumSkillLines()` and
  `C_SkillInfo.GetSkillLineInfo(index)`, which returns a table (`rank`, `maxRank`, `modifier`,
  `isHeader`, `isCollapsed`, `skillLineCategoryID`, `parentSkillLineID`). The Classic
  `GetNumSkillLines` / `GetSkillLineInfo` globals are not in the source (measured 2026-12-10: nil
  in game). Don't unfold a header from
  an addon: it changes the player's own Skills tab.
- **Achievements are "Legacy challenges".** The achievement functions exist, but the window is
  replaced by the Legacy system.
  - Yours means `completed and wasEarnedByMe`, returns 4 and 13 of
    `GetAchievementInfo(category, index)`: a challenge another character of the account completed
    counts as not done. Retail code writes `completed or wasEarnedByMe`, which is wrong here.
  - The points Forever shows are a trait currency of the Legacy tree
    (`C_Traits.GetConfigIDByTreeID(Constants.LegacyConsts.LEGACY_TREE_PROFESSIONS_ID)`, then
    `C_Traits.GetTreeCurrencyInfo(config, tree, false)[1]`: `quantity`, `spent`, `maxQuantity`). The
    Legacy level is `C_MajorFactions.GetCurrentRenownLevel(
    Constants.LegacyConsts.LEGACY_REWARD_TRACK_FACTION_ID)`; 0 means the system is still locked.
  - Count by walking `GetCategoryList()`, `GetCategoryNumAchievements(category)` and
    `GetAchievementInfo(category, index)`, a slice a frame (measured 2026-12-10: 29 categories
    and 111 challenges, read in 22 ms in all on a fast PC). `GetTotalAchievementPoints` and
    `GetNumCompletedAchievements` feed a summary Forever switches off: nothing in the source says
    they hold this character's numbers.
  - None of this needs the load-on-demand windows: don't load them to read.

## Shapes that changed

- `UnitName(unit)` returns the first name and the **surname** (the docs still call it a server).
- `GetRealmName()` and `GetNormalizedRealmName()` return an empty string since build 71037
  (measured 2026-11-24, and again on 71346 on 2026-12-10). An empty string is truthy:
  `GetRealmName() or "?"` lets it through. Key a character by `UnitGUID("player")`.
- `UnitArmor(unit)`: four results, base, effective, real, bonus (Classic had five).
- `UnitResistance(unit, damageClass)` takes `Enum.Damageclass` (physical 0, holy 1, fire 2, nature
  3, frost 4, shadow 5, arcane 6) and returns base, real, effective, bonus: the third is the one
  shown. Blizzard's panel lists no holy resistance.
- `GetSpellBonusDamage(school)`: index 2 (holy) to 7 (arcane). `GetSpellCritChance()` takes no
  school on this client.
- `UnitDefenseSkill(unit)` returns base and modifier; `UnitDefense` is gone.
- `UnitSex` returns the old numbers (2 male, 3 female); `C_PlayerInfo.GetSex` returns `Enum.UnitSex`
  (male 0, female 1). Don't mix them.
- `GetInventoryItemDurability(slot)` takes the slot alone, no unit. The `GetInventoryItem*` family,
  `GetAverageItemLevel`, `GetGuildInfo`, `GetProfessions`, `GetProfessionInfo` and the achievement
  globals are not in the generated docs and have no `C_` twin; Blizzard's loaded code calls them.
  Guard each with `type(_G[name]) == "function"`.
- Inventory slots run 0 (ammo) to 19 (tabard), ranged is 18. `GetInventoryItemID("player", slot)`
  returning nil is an empty slot.
- **An item ID alone is not an item.** Measured 2026-12-10: the empty ammo slot (slot 0) of a
  character that uses no ammo answers `GetInventoryItemID` with **0**, not nil, and has no link
  and no icon. Count an ID of 0 or less as empty; an ID above 0 with no name yet is an item still
  loading. Don't ask the client whether the slot is in use: on a Warlock
  `C_PaperDollInfo.AmmoNeeded()` answered true while `UnitUsesAmmo("player")` answered false
  (Blizzard's own panel asks both, at different moments), and
  `C_PaperDollInfo.IsRangedSlotShown()` answered true.
- `GetAverageItemLevel()` hands back three values (measured 2026-12-10).
- `C_Item.GetItemInfo` returns nothing while the item's data isn't loaded:
  `C_Item.RequestLoadItemDataByID(id)`, then `ITEM_DATA_LOAD_RESULT(itemID, success)`.
- The bare `GetInventorySlotInfo`, `GetWeaponEnchantInfo`, `IsPlayerSpell` and `IsSpellKnown` are
  Lua shims that exist only while the CVar `loadDeprecationFallbacks` is on. Call
  `C_PaperDollInfo.GetInventorySlotInfo`, `C_Item.GetWeaponEnchantInfo(Enum.WeaponSlot.X)`,
  `C_SpellBook.IsSpellKnown` and `C_SpellBook.IsSpellInSpellBook`. Measured 2026-12-10 on one
  client: the CVar was 1 and `GetInventorySlotInfo` and `IsPlayerSpell` were there, while the bare
  `GetItemInfo` was nil. A shim that is there today says nothing about another player's client.
- `LEARNED_SPELL_IN_TAB` is not in the docs of this build (and registering an unknown event
  raises); `LEARNED_SPELL_IN_SKILL_LINE` is.
- `RequestTimePlayed()` prints into the chat window: never call it on your own.
- `GetXPExhaustion()` returns nil with no rested experience; `UnitXPMax` can be 0 at the level cap.

## Equipment sets, weapon oils and stones, talent picks, the spell book

Read in the UI source of build 71346 on 2026-12-12. **Measured** the same day (open world, solo):
all four reads answered out of combat, and a column built from them was drawn in a fight. Not
seen yet: a weapon oil or stone on the weapon, an equipment set saved. None of these reads
carries `HasRestrictions` or a secret tag; test each value all the same.

- **Equipment sets**: `C_EquipmentSet.GetNumEquipmentSets`, `GetEquipmentSetIDs`,
  `GetEquipmentSetInfo(id)` (nine values: name, icon, ID, worn, item counts...), as the character
  panel calls them (`Camelot/PaperDollFrame.lua`). `C_EquipmentSet.CanUseEquipmentSets` is
  declared but no Blizzard file calls it, so whether the manager is on for this game type is
  unknown. Don't call `GetItemLocations` (reported to crash the client) nor anything that saves,
  equips or deletes a set. `EQUIPMENT_SETS_CHANGED` says when to read again.
- **Temporary weapon enchants** (oils, sharpening stones, poisons): `C_Item.GetWeaponEnchantInfo`
  hands back a table, read the way the buff frame reads it (time left in milliseconds,
  `Blizzard_BuffFrame/BuffFrame.lua:766-775`); `C_PaperDollInfo.GetTemporaryEnchantmentInfo(slot)`
  is the other route (the aura container and the deprecated shim use it). A permanent enchant
  (`Enum.ItemEnchantType` 1) is not a temporary one. No API gives a temporary enchant's name; the
  only route is the weapon's tooltip. `WEAPON_ENCHANT_CHANGED` says when to read again.
- **Talent picks**: walk the tree's nodes (`C_Traits.GetTreeNodes`, `GetNodeInfo`, then
  `GetEntryInfo` and `GetDefinitionInfo` for a name) from the same config ID as the tab totals.
  A pick's rank is `activeRank`: `currentRank` also counts points only staged in Blizzard's
  talent window (`Blizzard_TalentButtonSpend.lua:63`, `:86`). A node's tab is the first of its
  `groupIDs` that is one of the three tabs. Read only: no trait call that commits or resets.
  `TRAIT_NODE_CHANGED` says when to read again.
- **The spell book's layout**: `C_SpellBook.GetNumSpellBookSkillLines`,
  `GetSpellBookSkillLineInfo(index)` (count only the lines whose `shouldHide` is false, as the
  book does), `GetSpellBookItemType(index, bank)` to tell spells from future spells, and
  `HasPetSpells` for the pet's book. `SPELLS_CHANGED` says when to read again.

## Reading the source

- **A folder name doesn't say what the client loads.** The Forever character panel loads its stat
  code from `Vanilla\PaperDollFrameStats.lua` and `Cata\PaperDollFrameStats.lua` as well as its own
  file: the `.toc` line (`AllowLoadGameType camelot`) decides, so read the `.toc` before trusting
  or dismissing a file.
- A list a guarded reader scrubbed can have **holes** where an entry was hidden: `ipairs` stops at
  the first one and the count comes out short without an error. Walk it by sorted numeric keys.

## Events for a character sheet

`PLAYER_EQUIPMENT_CHANGED(slot)`, `UPDATE_INVENTORY_DURABILITY`, `BAG_UPDATE_DELAYED`,
`PLAYER_MONEY`, `PLAYER_LEVEL_UP`, `PLAYER_XP_UPDATE`, `SKILL_LINES_CHANGED`,
`TRAIT_CONFIG_UPDATED(configID)`, `TRAIT_CONFIG_LIST_UPDATED`, `ACHIEVEMENT_EARNED`,
`ITEM_DATA_LOAD_RESULT`. Ask `C_EventUtils.IsEventValid(name)` first. Not `CHAT_MSG_SKILL`: its
text can be secret. `ITEM_DATA_LOAD_RESULT` fires for every addon's item loads: throttle.

For the stats (all in the docs of this build, none restricted; measured 2026-12-11: two short
solo fights fired one and two stat events, a fight with procs and buffs is unmeasured, so
throttle): `UNIT_STATS`, `UNIT_ATTACK_POWER`, `UNIT_RANGED_ATTACK_POWER`,
`UNIT_RESISTANCES`, `UNIT_DEFENSE`, `UNIT_SPELL_HASTE`, `UNIT_MAXHEALTH`, `UNIT_MAXPOWER` (unit
events), `COMBAT_RATING_UPDATE`, `SPELL_POWER_CHANGED`, `PLAYER_DAMAGE_DONE_MODS`. While
`ShouldUnitStatsBeSecret()` is true a read on any of them comes back hidden: skip it.

The start of a fight is announced twice: `PLAYER_REGEN_DISABLED`, and
`ADDON_RESTRICTION_STATE_CHANGED(type, state)`, declared to fire before a restriction is enforced
(state "Activating"). Measured 2026-12-11 in two solo fights in the open world, the same both
times:
`PLAYER_REGEN_DISABLED` came first, then the restriction event (combat, Activating); at both,
`C_Secrets.ShouldUnitStatsBeSecret()` was still false and the stats read plain, so either is the
moment for a last plain read. No event came for the "Active" state. At the end the "Inactive"
event came before `PLAYER_REGEN_ENABLED`, and the stats read plain from that event on. Inside a
`PLAYER_REGEN_DISABLED` handler `InCombatLockdown()` is still false: code that says "run now
unless in combat" runs at once there, so queue it a frame later if it must wait for the end of
the fight.

## Still to measure in game

The four loadout reads above in a fight read one by one (whether any is hidden there), with a
weapon oil on and an equipment set saved; how
often the stat events fire in a fight with procs and buffs, and whether a number drawn live
then differs from the remembered one; the same reads in a dungeon and a battleground (in a solo
fight in the open world identity, gear, talents, professions, skills and Legacy read exactly as
out of combat); whether the completed count of `GetCategoryNumAchievements` is the account's or
the character's; whether `GetCategoryList` holds only Legacy challenges; whether a folded skill
header drops its lines from the count.
