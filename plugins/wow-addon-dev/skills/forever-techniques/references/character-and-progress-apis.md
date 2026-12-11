# Character, gear, talents, professions and achievements on Forever (build 1.60.1.71346)

Read in Blizzard's UI source of build 71346 on 2026-12-11 (the generated docs, and the code the
Forever client loads), for a "character sheet" feature: who the character is, its stats, what it
wears, its talents, professions and achievements. About 120 functions and events were looked up.

Status of everything here: **declared** (read in the source), not seen in game, unless a line says
measured. A missing doc entry proves nothing; a function Blizzard's loaded code calls exists.

The rule that shapes the whole feature: a value you could not get is never a zero. Keep four cases
apart for every field: the client **withheld** it (secret), the function is **missing** on this
client, the call **raised**, or the client answered and its answer was **nothing** (no guild, no
rested experience, data not loaded yet). Show a mark for each, not `0` and not an empty string.

## What surprises someone coming from Classic or Retail

- **Your own stats can be secret.** `UnitStat`, `UnitArmor`, `UnitAttackPower`,
  `UnitRangedAttackPower`, `GetSpellBonusDamage`, `GetSpellBonusHealing`, the crit, dodge, parry and
  block chances, `GetCombatRating`, `GetManaRegen`, `UnitSpellHaste` and `UnitDefenseSkill` carry
  `SecretWhenUnitStatsRestricted`. That predicate has no unit condition: being the player doesn't
  exempt you. Measured secret for the player's own character in a battleground (build 70425); the
  open world is unmeasured. `C_Secrets.ShouldUnitStatsBeSecret()` is the plain yes/no. Blizzard's own
  character panel compares and subtracts these values because it runs untainted: never copy that
  code into an addon. `UnitResistance` carries the identity predicate instead, so by the docs it
  stays plain for a player where the stats don't.
- **Talents are a trait tree.** `GetNumTalentTabs`, `GetTalentTabInfo`, `GetNumTalents`,
  `GetTalentInfo`, `UnitCharacterPoints` and `GetActiveTalentGroup` are in no file of the build.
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
  Cooking). Retail code reads Archaeology in that place. Name no position: walk every value with
  `select("#", ...)`, skip the nils, and take the name from `GetProfessionInfo(index)` (name, icon,
  rank, maximum, number of spells, spell offset, skill line, rank modifier...).
- `C_TradeSkillUI.GetProfessionInfoBySkillLineID` **can answer level 0 and maximum 0** for a
  profession the character has; Blizzard's own profession book then takes the rank from
  `GetProfessionInfo`. Never show that function's level on its own.
- Skills (weapon skills, Defense, languages) live in `C_SkillInfo.GetNumSkillLines()` and
  `C_SkillInfo.GetSkillLineInfo(index)`, which returns a table (`rank`, `maxRank`, `modifier`,
  `isHeader`, `isCollapsed`, `skillLineCategoryID`, `parentSkillLineID`). The Classic
  `GetNumSkillLines` / `GetSkillLineInfo` globals are not in the source. Don't unfold a header from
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
    `GetAchievementInfo(category, index)`, a slice a frame. `GetTotalAchievementPoints` and
    `GetNumCompletedAchievements` feed a summary Forever switches off: nothing in the source says
    they hold this character's numbers.
  - None of this needs the load-on-demand windows: don't load them to read.

## Shapes that changed

- `UnitName(unit)` returns the first name and the **surname** (the docs still call it a server).
- `GetRealmName()` and `GetNormalizedRealmName()` return an empty string since build 71037
  (measured 2026-11-24). An empty string is truthy: `GetRealmName() or "?"` lets it through. Key a
  character by `UnitGUID("player")`.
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
- `C_Item.GetItemInfo` returns nothing while the item's data isn't loaded:
  `C_Item.RequestLoadItemDataByID(id)`, then `ITEM_DATA_LOAD_RESULT(itemID, success)`.
- The bare `GetInventorySlotInfo`, `GetWeaponEnchantInfo`, `IsPlayerSpell` and `IsSpellKnown` are
  Lua shims that exist only while the CVar `loadDeprecationFallbacks` is on. Call
  `C_PaperDollInfo.GetInventorySlotInfo`, `C_Item.GetWeaponEnchantInfo(Enum.WeaponSlot.X)`,
  `C_SpellBook.IsSpellKnown` and `C_SpellBook.IsSpellInSpellBook`.
- `LEARNED_SPELL_IN_TAB` is not in the docs of this build (and registering an unknown event
  raises); `LEARNED_SPELL_IN_SKILL_LINE` is.
- `RequestTimePlayed()` prints into the chat window: never call it on your own.
- `GetXPExhaustion()` returns nil with no rested experience; `UnitXPMax` can be 0 at the level cap.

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

## Still to measure in game

Which identity and stat reads stay plain in a fight, a dungeon and a battleground; how many values
`GetAverageItemLevel` returns; whether the completed count of `GetCategoryNumAchievements` is the
account's or the character's; whether `GetCategoryList` holds only Legacy challenges; whether a
folded skill header drops its lines from the count; whether the 0/0 answer happens with no window
open.
