# EllesmereUI 10.1.1: framework patterns (saved data, layout, performance, its public APIs)

Source: EllesmereUI 10.1.1 by Ellesmere (`EllesmereGaming/EllesmereUI`, commit `2032e38`, read
2026-12-11). Its license reserves all rights: OUR summaries, with the file to read for the
author's own account. **reported** = the author's field note, **code only** = the code does it,
**declared** = present in Blizzard's Forever source at 1.60.1.71346. Nothing seen in game by us.

## Deferring and budgeting work

| Pattern | Summary | Where |
|---|---|---|
| **Keyed combat queue** | `Defer(key, fn)`: one entry per key (it keeps its first place in line and the latest function), drained in order when combat ends, each function under `xpcall`, a function may defer again. The combat-end event is registered only while something waits. The repository's lint bans every other use of the combat-end event for deferral; a frame that registers both combat events is tracking state and passes. | `EllesmereUI.lua`, `AGENTS.md` |
| **CPU budget against the script watchdog** | The 12.1 engine kills a script execution that runs too long. Passes that scale with data run as steps under about 8 ms a slice and continue from a zero-delay timer; the first slice is deferred too; a failing step does not stop the chain. "Script ran too long" can be caught with `pcall`, so a resumable job retries next frame. A raid-instance login can have a lower limit (**reported**). | `EllesmereUI.lua` |
| **Who pays** | The profiler bills a handler to the addon whose code created the frame, and a hook to the addon whose code created the closure (**reported**, the author's probe 2026-07-26). Create event frames, drivers and hook bodies in your own file's main chunk, not inside a callback another addon dispatches. | `EllesmereUI_Lite.lua` |
| **Zero cost unless enabled** | An acceptance rule of the project: a feature that is off registers no event, hooks nothing, runs no ticker; everything is built on first enable. New settings default off. | `.github/CONTRIBUTING.md` |
| **Cheap aura events** | Unit events registered per pair of units; the `UNIT_AURA` payload is inspected before any re-read (an added spell you track, a removed instance you recorded); work is merged into one pass on the next frame; a full re-read on `ADDON_RESTRICTION_STATE_CHANGED`. Scans recover one unit per frame. | `EUI_AuraBuffReminders_Auras.lua` |
| **Change guards** | Every write to an engine-owned widget is skipped when the value is unchanged (an unguarded re-queue once produced an error storm). | AuraKit |
| **No division without a check** | Forever's Lua raises an error on division by zero where retail returns NaN quietly. (Not confirmed by us: a plain `1 / 0` and a `1 % 0` were quiet on build 71346 on 2026-12-11, `measured-2026-12-11.md`. The check still keeps an infinite size out of a layout.) | `EllesmereUI_PixelPerfect.lua` |
| **Events that may not exist** | Guard a registration with `C_EventUtils.IsEventValid` (**declared**). | `EllesmereUI_Visibility.lua` |

## Loading and combat windows

- Enabling runs immediately at `PLAYER_LOGIN`, inside the loading-screen window where protected
  calls are still allowed even after a reload in combat; secure setup (state drivers, protected
  CVars, positions) is done synchronously there. A timer started there fires after lockdown is
  back. Addons loaded later wait one frame.
- A reload in combat never fires the combat-start event: ask `InCombatLockdown()` at load.
- In the combat-start handler, protected writes are still legal until the handler returns
  (**reported**).
- **Reload rule on Forever** (**reported**, build 70425): addon code may reload only inside a click
  or key press, and the reload call must come first in that handler; work to be saved runs after
  it. Code that runs from an event asks through a confirm popup whose click reloads.
- At logout the client answers some reads wrongly: save state earlier.

## Saved data, profiles, import

- **One account-wide saved variable.** Each module's data sits under the profile, per module.
  Defaults are stripped at logout from a COPY, never from the live tables.
- **Character roster** keyed by GUID. A Forever GUID can change: an entry of the same name is
  adopted when class matches and level is not lower (**reported**).
- **Profiles are account-wide**; only a per-spec assignment switches them. Forever has one spec per
  class in its tables, mapped to retail spec IDs so saved data stays keyed by spec. A spec switch in
  combat waits for combat end.
- **Profile switch**: applied live through a budgeted refresh of each module; what cannot be
  applied live asks for a reload.
- **Export string**: a prefix, a length-prefixed serializer, deflate, a print-safe encoding; it
  carries a format version, a client stamp and a screen stamp. Never executed as code. Import
  decodes in a coroutine, merges onto a copy of the current profile, strips private keys on export
  AND on import, and repoints the live databases at the new data BEFORE the reload: otherwise the
  logout save writes the old data back. No checksum and no size limit: for a format of your own
  add both. The native `C_EncodingUtil` (CBOR, compression, base64) is **declared** on Forever.
- **Migrations**: each has an ID and a scope (account, profile, character), runs under `pcall`, is
  marked done only on success, and the marks live inside the saved data. A fresh install marks the
  account-wide ones done without running them. They run before any module initializes.
- **Leftover data**: once the main variable exists, old per-module variables are never read again
  (a data-loss guard), and a database created too early is repointed when the saved data loads.
- **Uninstall recorder**: every CVar write goes through one setter that records the old value,
  with Edit Mode changes, bindings and chat fonts, so an uninstall can restore the game's settings.

## Its own layout editor ("Unlock Mode") and scale

- Positions are stored as an offset of the element's CENTER from the screen's centre, in the
  root frame's units; the anchor point is chosen only when applying (from the grow direction), so
  a stored spot survives scale and resolution changes.
- Anchoring one element to another is NOT a live anchor: the absolute spot is computed and
  followers are re-placed from size-changed and set-point post-hooks (throttled, a half-pixel
  no-op guard, one settling pass). Width and height matching work the same way.
- A protected frame moved in combat is parked in a keyed set and placed when combat ends.
- The editor is lazy: nothing of it exists until it is first opened.
- Pixel-perfect scale: only the root frame's scale is set (deferred in combat), never the
  `uiScale` CVar. Undocked chat windows crept at each login until Blizzard's own restore formula was
  re-run after the first frame (**reported**, 2026-07-28).
- Visibility of secure frames uses attribute or state drivers on both clients. A condition Lua
  decides but that can flip in combat is written with a `[nocombat]` guard before `hide`, never a
  bare `hide`, which would stay stuck until combat ends.

## Action bars: paging and keys (how the model works)

- Bars 1 to 10 are its own buttons (action button template plus secure action button, an explicit
  `action` attribute); stance and pet bars reuse Blizzard's buttons.
- Bar 1 always pages through a state driver; the others only when the player sets custom paging.
  The page snippet rewrites each button's `action` to index + (page - 1) x 12, and for bar 1 also
  the page attribute of Blizzard's main bar so native keys fire what the icon shows.
- Condition order in a custom paging string: override / vehicle / possess, modifier keys, manual
  page, class forms, a Forever stance fallback, target kind, default.
- **Manual paging is the game's**: the Next / Previous Action Bar commands. The suite re-routes
  whatever keys sit on them to its own page macro (override click bindings on hidden secure
  buttons), so they work in combat. A page reached that way stays until paged back. An option
  skips pages that visible bars use.
- Keys bind to native commands by default; a custom-paged bar 1 switches between native and click
  routing inside its secure page snippet, in combat.
- `GetPetActionInfo` gives a pet action's autocast state and range; `isOnGCD` from the cooldown
  call can arrive nil (**reported**): test `== false`.
- **Macro upkeep** (its Macro Factory): account macros with a name prefix; the 255-character cap is
  checked as lines are added; `EditMacro` runs only when the body differs and waits for combat end;
  rewrites happen on bag and level events with only items owned and usable at the player's level;
  spell names come from IDs after a load request, and the write is skipped while a name is missing.
  `/cast Name` casts the top rank on Forever: lower ranks are pinned through hidden per-rank secure
  buttons reached with `/click`.

## What addon code does with no click

All **code only** unless said, from its QoL and bag modules:

| Call | From | Note |
|---|---|---|
| `C_MerchantFrame.SellAllJunkItems`, or selling one item every 0.08 s | merchant events | retried with back-off: the server rate-limits |
| `RepairAllItems` | merchant event | |
| `LootSlot`, staggered | loot event | |
| `C_GossipInfo.SelectOptionByIndex` | gossip event | |
| `C_Container.UseContainerItem` | event | cancels a cast in progress |
| `AcceptResurrect` | resurrect event | |
| `CancelUnitBuff` | event, out of combat | |
| `LoggingCombat` | zone events | |
| companion pet: `C_PetJournal.SummonPetByGUID` | event | its header says refused only in combat |
| bag sort: paired `C_Container.PickupContainerItem` | bag events | only slot pairs where both ends are unlocked (`C_Item.IsLocked`); waits on bag and lock events, 0.15 s settle, gives up after 5 s |
| `C_LFGList.Search` | **a click** | one call per click |
| `CancelScene` | **a key press** | `StopCinematic` needs none (**reported**) |
| pet trainer purchases | **protected** | class trainer purchases loop from one click (**reported**) |

None of these is confirmed in game by us.

## Its public APIs for other addons

Both are documented in the repository (`PLUGINS_API.md`, plugin API version 10; `SKINNING_API.md`,
skin API version 4) and promised to be additive: existing functions keep their signatures. Declare the suite as an optional dependency
and test for each function before calling it.

- **Skin**: `EllesmereUI.RegisterSkin(name, fn)`. The callback receives a table of primitives
  (window shell, panel, button, edit box, checkbox, dropdown, scroll bar, tab, close button, item
  button, font, bar fill) and getters (style, accent color, panel color, font, a looks-changed
  callback). It runs once at login (or at once when registered later), only while the user has
  third-party skinning on, isolated from other skins' errors. Primitives are idempotent.
- **Movers**: build elements with `MakeUnlockElement` and hand the list to
  `RegisterUnlockElements(list, folder)`; your `savePos` stores and places, `loadPos` returns what
  you stored. Snapping and anchoring against the suite's own elements then work.
  `NotifyElementResized` after your own resizes; `RegisterUnlockModeListener` to show hidden frames
  during a session.
- **Options**: `RegisterPlugin(id, spec)` adds a sidebar section with one to twenty pages built by
  your functions; `OpenPlugin(id)` opens it (not in combat).
- **Look**: `GetFontPath`, `GetFontOutlineFlag`, `GetAccentColor`, an accent-changed registration.
- **Cooldown Manager**: `GetCDMIconsForSpell(spellID [, out])` returns the icons currently showing
  a spell on any of its bars (base and override matched, not ranks; hidden icons left out; no bar
  named). Icons are read-only: draw on a child frame of your own, keep state in your own table,
  look the icons up again instead of keeping them. It exists only while that module is loaded.
- **Which modules are on**: no API. Use `C_AddOns.IsAddOnLoaded` and test for module-only functions.
- Its docs forbid hooking its functions or reading its underscore-prefixed fields.

How its Cooldown Manager works matters for anyone drawing next to it: on Forever it does not draw
its own icons. It re-anchors Blizzard's pooled Cooldown Manager item frames onto its bars (in
combat too, parked off-screen at alpha 0 when unassigned, never re-parented) and its "tracking
bars" copy the values and timer text of Blizzard's Tracked Bars items every tick. Which spells
appear is decided in Blizzard's Cooldown Manager settings; it never writes the player's layout
data (it does force two viewer settings through Edit Mode at login and asks for a reload).
Blizzard's Forever Cooldown Manager lists a spell once, at the highest known rank, so match ranks
by spell name and icon, not by ID.
