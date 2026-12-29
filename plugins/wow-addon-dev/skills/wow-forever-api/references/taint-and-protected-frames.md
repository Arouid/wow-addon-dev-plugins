# Taint, protected frames and menus

## What changed on Forever

On Era, taint gave at worst `ADDON_ACTION_BLOCKED`, with blame that drifted from one addon to
another. On Forever (Midnight layer), it makes **Blizzard's own code crash** as soon as it reads a
secret value, and the blame **names** the addon. Seen 2026-09-18, entering Edit Mode:
`CompactUnitFrame.lua:699: attempt to compare local 'oldR' (a secret number value, while execution
tainted by '<YourAddon>')`. Taint can finally be diagnosed.

## Never write into the UI panel system

**Forever, 2026-09-18.** `SetUIPanelAttribute(frame, ...)` from addon code: `RegisterUIPanel` fills
`UIPanelWindows`, the call goes down to `frame:SetAttributeNoHandler()` in addon context, the
frame's SECURE attributes get tainted, and the `FramePositionDelegate:SetAttribute(...)` dispatch
then runs the whole secure chain tainted (stack: game menu → `ShowUIPanel` → `EnterEditMode` →
`RefreshPartyFrames` → `CompactUnitFrame_UpdateHealthColor`). Refuse it, even for a cosmetic gain.

What is **safe**, checked in the source (Era 2026-07-17, again in the 1.60.1 source):
- `ShowUIPanel` launders taint by design ("Dispatch to secure code", `SetForbidden()` delegate).
- `UIPanelWindows` is never iterated, only read by key: `UIPanelWindows[name] = nil` only taints
  that one frame's path.
- `tinsert(UISpecialFrames, ...)`: the table is iterated, but by `CloseSpecialWindows`, which
  Blizzard calls under `securecall`. It's the way meant for addons.

**The rule of thumb**: writing into a Blizzard table isn't what's dangerous; writing where the
consumer is **not** protected by `securecall` is. Check the consumer.

## Parenting your frame to a Blizzard panel makes it protected, for good

**Forever, 2026-09-19.** `SetParent(ProfessionsFrame)` is enough, and `IsProtected()` stays true
even after moving it back to `UIParent`. In combat everything is then refused, measured one call
at a time in `taint.log`: `SetWidth`, `SetPoint`, `ClearAllPoints`, `SetParent`, `SetToplevel`,
`SetFrameStrata`, `Show`, `Hide`, `EnableMouse`, `Raise`, `SetPropagateKeyboardInput`. **Only
`SetAlpha` goes through.**

- The right guard is the state, not the flavor: `frame:IsProtected() and InCombatLockdown()`.
- *Writing* to the host panel (`host:SetWidth`) taints it, even out of combat.
- The one setup with no taint at all: a column **anchored next to** the host (parent `UIParent`,
  nothing written to the host).
- Workarounds written for a FLOATING window (hiding it in combat, `SetToplevel`, forced strata)
  turn harmful once the frame is attached: review them, don't carry them over. Seen 2026-09-18:
  action bars and unit frames gone when entering combat with a profession window open.

## Secure frames in combat (general rules)

Measured on Era (July 2026). On Forever only `Hide`, `EnableMouse` and the other calls listed above
are confirmed (attached frame); the rest wasn't re-checked.
- a frame from a secure template is protected; `IsProtected()` returns `(inherited, explicit)`,
  and protection flows from parent to child;
- **hiding an ANCESTOR of a shown secure button** is refused in combat, and so is `EnableMouse` on
  that ancestor;
- **dragging that ancestor is refused too** (Forever 1.60.1, 2026-10-06, `taint.log`): a movable
  panel holding secure buttons, left on screen in combat, logged `StartMoving`, then
  `StopMovingOrSizing`, `ClearAllPoints` and `SetPoint` as blocked. With `StartMoving` hooked
  straight as the script (`SetScript("OnDragStart", f.StartMoving)`), BugGrabber names it
  `UNKNOWN()`, so look in `Logs/taint.log` for the real call. Guard `OnDragStart` / `OnDragStop`
  with `InCombatLockdown()`, and finish a drag caught by the pull on `PLAYER_REGEN_ENABLED`.
  That guard was checked by the player on 2026-10-09 (build 70291): in combat the panel no longer
  moves and nothing is blocked or logged as an error, and a drag started just before the pull
  drops into place once combat ends;
- pattern: remember the wanted state, call nothing in combat, replay it on
  `PLAYER_REGEN_ENABLED`; tuck it away (`SetAlpha(0)`) on `PLAYER_REGEN_DISABLED`, when changes
  still go through;
- **`InCombatLockdown()` is still `false` inside a `PLAYER_REGEN_DISABLED` handler** and turns
  `true` one frame later (measured on Forever build 71346, 2026-12-11). A "wait for the end of the
  fight" helper that asks `InCombatLockdown()` from that handler runs its work at once, in the
  fight: queue it a frame later, or decide from the event itself rather than from the state;
- Escape key: never put a protected frame in `UISpecialFrames`; put an **invisible, unprotected
  proxy** there instead.

## Stepping a secure button through a list in combat

Your own code can't change a secure button's attributes in combat, so a "next target" key would cast
on the same unit forever. A **restricted snippet** wrapped around the button's `OnClick`
(`SecureHandlerWrapScript(button, "OnClick", header, preBody)`, with `header` from
`SecureHandlerBaseTemplate`) runs inside the game's protected environment and **can**: before
combat, store the list as attributes on the button (`"u1"`, `"m1"`… a unit token and a macro text
each, plus a count and a position); in the pre-click snippet, advance the position and
`self:SetAttribute("macrotext", ...)`. The click then casts the new macro.

Measured on 2026-10-16 (Forever 1.60.1.70425) in a battleground, in combat, by a buff addon: spaced
presses of one key buffed a **different** raid member each time, through `/cast [@raidN,help,nodead]
<spell>` rewritten by the snippet. Nothing was blocked and BugGrabber stayed empty for the match.

Read in Blizzard's source the same day (`Blizzard_RestrictedAddOnEnvironment`,
`SecureTemplates.lua`), not measured:
- the snippet gets `self, button, down` (`Wrapped_Click`) and **returning `false` cancels the
  click**: that's how to stop at the end of the list;
- the button acts on the press or the release according to its `useOnKeyDown` attribute, else the
  CVar `ActionButtonUseKeyDown` (`SecureActionButton_ShouldUseOnKeyDown`). A `CLICK` binding with
  `runOnUp` sends both, so set `useOnKeyDown` from the CVar out of combat and advance only when
  `down` matches it, or one press moves two steps;
- **the snippet can't know whether the spell landed.** `GetTime` isn't in the restricted
  environment, and a handle to an unprotected frame raises "Invalid frame handle" in combat
  (`GetHandleFrame`), so your code can't pass it a "success" flag either. A press during the global
  cooldown still advances and skips someone; note what was hit in a `PostClick` hook (read the
  position attribute) and let your normal code catch up after combat;
- available there: `UnitExists`, `UnitIsDead`, `UnitIsGhost`, `SecureCmdOptionParse` (so
  `"[combat] 1"` keeps the snippet out of your way outside combat).

Remove any `RegisterAttributeDriver(button, "type", "[combat] nil; ...")` you used to make the key
inert in combat, or the button has no action left for the snippet to drive.

## Draw order: there, complete, well placed... and invisible

`ProfessionsFrame` sits at frame level 1, but its `BookPage` at level 100. A column placed at
"parent + 5" is buried under an opaque background. Measure the highest level among the children
and sit above it. On the world map, Blizzard's pins start at level **2000** (see
`ui-rendering-and-assets.md`).

## The two proven causes of blocked action bars

Symptom (Forever, September 2026): `ADDON_ACTION_BLOCKED` in combat on `MainActionBar` /
`MultiBarBottomLeft/Right` (`SetFrameStrata`, `SetPointBase`, `SetShown`), blamed on the addon, not
one line of the addon in the stack. The secondary stacks (StanceBar, EditMode) cascade from the
first.
1. **`UIDropDownMenu_*`** writes shared globals (`UIDROPDOWNMENU_MENU_LEVEL`), proven at
   `taintLog` level 2. Fix: your own selector.
2. **`HelpPlate.Show()`** writes the module's `currentHelpInfo` upvalue, which stays in your name
   after `Hide`; `ProfessionsBookFrameMixin:OnHide` calls `HelpPlate.Hide()` then
   `MultiActionBar_HideAllGrids` (the blocked line). Proven with a test addon on 2026-09-19
   (control without the addon: 0 blocks; the test addon calling `HelpPlate`: the same blocks, now
   blamed on the test addon). Fix: draw your own help overlay, never call `HelpPlate.*`.

Also off limits: grabbing the keyboard (`EnableKeyboard` + `SetPropagateKeyboardInput`) on your
windows. It blocked the player's movement.

## Menus

- **A Menu-system dropdown made by an addon opens fine with the taint log off.** Forever
  1.60.1 build 71346, 2026-12-12, `taintLog` 0, open world, out of combat: a `DropdownButton`
  on `WowStyle1DropdownTemplate`, filled with `SetupMenu` + `CreateRadio` from a `/run` line,
  opened its menu on the first click, the radio line checked, no error. **This corrects the
  earlier entry**: on 2026-09-27 the same gesture (a test addon, in a city, out of combat)
  ended in "Fatal Error", assertion `((t)->tt_) == 5` in `ldebug.c`, with a stack all in
  Blizzard's code (`OpenMenu` → `AcquireMenu`, `proxy.ownerRegion = ...` on a frame with
  `SetPrivateReference`). That session's `taintLog` level wasn't written down; the author of
  another Forever addon (ClassicUA, which has used this dropdown in its options since
  2026-09-25) reports that the crash comes from `taintLog 2` plus opening such a menu. So:
  Blizzard's dropdown is usable; turn the taint log off before opening one (level 2 is
  untried on 71346). `MenuUtil.CreateContextMenu` goes through the same `OpenMenu` path
  (untried since). Under the gamepad interface, menus opened from addon code are reported to
  taint or fail by two other addons (2026-11).
- **`Menu.ModifyMenu(tag, fn)`**, which adds lines to a menu that Blizzard opens: the
  callbacks run under `securecallfunction` **when you register before the menu is first
  built** (at file load). On a tag Blizzard has already built once, `ModifyMenu` calls `fn`
  at once from your own code and, when the menu's owner is a dropdown button, calls its
  `SignalUpdate()` from your code too (`Blizzard_Menu/Menu.lua:2751-2786`, build 71346,
  declared). To change a menu late, post-hook `Menu.PopulateDescription` and act on
  `description.tag` (reported by ClassicUA). Reported broken on a unit the client keeps
  secret (in a dungeon, Blizzard's own size arithmetic errors on every right-click) and
  frozen under the gamepad interface (Social Diary, 2026-11): ask `issecretvalue` of the
  context's name before adding lines. Tags: `MENU_UNIT_PLAYER`, `_TARGET`, `_PARTY`,
  `_RAID_PLAYER`, `MENU_UNIT_FRIEND`, `_FRIEND_OFFLINE`; `Menu.PrintOpenMenuTags()` lists them.
  Blizzard's guide ships with the UI source:
  `Interface/AddOns/Blizzard_Menu/11_0_0_MenuImplementationGuide.lua`.
- The two menu systems (old `UIDropDownMenu`, new `Menu`) are **walled off** from each other
  ("shims have not been provided"): taint in one doesn't reach the other.
- The `UnitPopupButtons` table is gone (current Era and Forever): a guard that tests it silences
  the whole right-click menu.

## Toasts: the game's own stack is open to addons

- **An addon can show its toasts in the game's toast stack without a blocked action.** Forever
  1.60.1 (build 70338), 2026-10-11, test addon, our other addons disabled, one subsystem
  registered out of combat: `AlertFrame:AddQueuedAlertFrameSubSystem("MyToastTemplate", setUp, 2, 6)`,
  then `system:AddAlert(...)`, which calls `setUp(frame, ...)`. In one session, toasts fired in
  combat (from a `C_Timer` ticker and from a slash command) while action bars, bags, spellbook and
  profession window were used: 0 `ADDON_ACTION_BLOCKED` or `FORBIDDEN`, 0 Lua error. In another, a
  Blizzard toast passed after ours, out of combat (a recipe learned at a trainer,
  `NEW_RECIPE_LEARNED`): 0 blocks, 0 Lua error. Control session, nothing registered: 0 blocks. Not
  tried: registering in combat (do it at login), a Blizzard toast after ours in combat. Later that
  day, in a real addon, a toast fired by a slash command during a fight was on screen (screenshot,
  a mob hitting the player), and two toasts shown together sat one above the other.
- **A toast in combat is only as good as what feeds it.** An addon that toasts a result it reads
  from the player's auras gets nothing in combat: a sweep over `GetAuraDataByIndex` throws there,
  and `GetPlayerAuraBySpellID` returns `nil` without an error (`secret-values-and-lockdowns.md`,
  "A CALL can throw" and the section after it). The way out: keep the event and decide at
  `PLAYER_REGEN_ENABLED`, checking the aura's start (`expirationTime - duration`) against the time
  of the event. Seen working on 2026-10-11: a buff gained in combat was read and counted right after
  combat ended. That run checked the count, not a toast arriving at that moment.
- That's the bottom stack, where achievements and loot show. From the source (`AlertFrames.lua`), it
  queues (`maxAlerts` shown, `maxQueue` waiting) and anchors every subsystem's toasts one above the
  other, so several addons' toasts and Blizzard's shouldn't overlap; only one addon subsystem was
  registered in the test.
- **The template is checked by the system, not by the parser.** It must inherit
  `AlertFrameTemplate` (a `ContainedAlertFrame`: right-click closes it, hovering pauses it) and carry
  the animation groups the system plays: `animIn`, and `waitAndAnimOut` with a child `animOut`
  whose `OnFinished` hides the frame (`AlertFrame_PlayOutAnimation` reads
  `frame.waitAndAnimOut.animOut`). Copy `NewRecipeLearnedAlertFrameTemplate` from
  `Blizzard_FrameXML/Mainline/AlertFrameSystems.xml` and change the layers.
- `ChatAlertFrame:AddAutoAnchoredSubSystem(yourFrame)`, the stack above the chat (Battle.net and
  Delves toasts), passed the same combat test the same day; a Blizzard toast after ours wasn't tried
  there. From the source, it places one frame per subsystem and doesn't queue: a new toast replaces
  the one shown.
- Not for routine notices: `RaidWarningUtil.AddMessage(text, colorInfo, duration)` is the raid
  warning text in the middle of the screen. `RaidNotice_AddMessage` only exists when the CVar
  `loadDeprecationFallbacks` is on (`Blizzard_DeprecatedRaidWarning`, build 70338).

## Nameplates: read through them, never cast through them

Measured on Forever, build 70205, 2026-10-04, with a probe addon (one paladin, Ironforge and a
dungeon, out of combat). Re-check with the same gestures after a patch.

- **Friendly player nameplates are FORBIDDEN inside an instance.** In a dungeon, all four group
  members' plates came as `FORBIDDEN_NAME_PLATE_UNIT_ADDED`, and `C_NamePlate.GetNamePlateForUnit`
  returned `nil` for them. Outdoors (Ironforge, about 20 players) they arrive as normal
  `NAME_PLATE_UNIT_ADDED` plates, none forbidden. The friendly plates setting is the CVar
  `nameplateShowFriendlyPlayers`.
- **The unit API still works on a nameplate token, even a forbidden one**, out of combat:
  `UnitName`, `C_Spell.IsSpellInRange(spell, "nameplateN")`, and both
  `C_UnitAuras.GetAuraDataBySpellName` and `GetUnitAuraBySpellID`. In the dungeon, the four players
  seen (most likely the group; membership and the restriction state weren't recorded) had their
  names come back plain through their forbidden plates' tokens. That narrows, without settling,
  the `Map` lockdown in `secret-values-and-lockdowns.md`. Their
  unit argument is typed `UnitTokenRestrictedForAddOns` in the generated docs, which define that
  type nowhere; it accepted `nameplateN`. So plates are a good way to SEE the players around you
  and read their buffs.
- **A spell cast on a nameplate token is ignored, without a sound.** A `SecureActionButton` with
  `type="spell"` and `unit="nameplate1"`, clicked dozens of times while `UnitExists` was true:
  no `UNIT_SPELLCAST_SENT`, no UI error, no `ADDON_ACTION_BLOCKED`. A typed `/cast [@nameplate3]
  <spell>` did nothing either (reported by the player; only the button test logged that the token
  existed at click time). The same button cast normally on `target` and on `player`.
- **What works: a macro button that targets by full name.** `type="macro"` with this `macrotext`
  cast on three strangers in a row, one click each:

  ```
  /cleartarget
  /targetexact First Surname
  /cast [@target,exists,help,nodead] <spell>
  ```

  The name is `GetUnitName(unit, true)`: first name and surname with a SPACE (see
  `chat-channels-and-communities.md`). `First-Surname` targets nobody, and before the guard was
  added the spell went out on the previous target. Keep `/cleartarget` and `[exists,help,nodead]`:
  if the name targets nobody, nothing is cast. Two costs come with it: the click takes over the
  player's target, and `/targetlasttarget` does NOT reliably give the previous one back (after a
  few clicks it pointed at a player buffed earlier).
- **For a member of your party, the group token works, and leaves your target alone**
  (2026-10-05, Forever 1.60.1, reported by the player). The same kind of macro button, with
  `/cast [@party1,help,nodead] <spell>`, buffed the party member and the caster kept their target.
  So use `partyN` / `raidN` for your own group (what raid frames do) and keep the by-name macro for
  strangers only. A `raidN` token in combat works too: see "Stepping a secure button through a
  list in combat" above (2026-10-16, a battleground raid). A secure snippet
  can't check that the token still points at the player you displayed: the restricted environment
  has `UnitExists` but neither `UnitName` nor `UnitGUID` (`RestrictedEnvironment.lua`), so a roster
  change during combat can shift `raid3` to someone else.
- **Targeting a player by name in a conditional didn't work** (2026-10-05, reported, not settled): a
  typed `/cast [@First Surname] <spell>` on a player standing in front of the caster cast nothing.
  Whether that player was in the group wasn't noted, and `[@name]` is only meant to resolve group
  members, so this says nothing yet about the surname's space.
- **A key for such a button works** (2026-10-04, same build, reported by the player): a
  `Bindings.xml` entry with no body, `<Binding name="CLICK MyButton:LeftButton" header="MYADDON"
  category="BINDING_HEADER_MYADDON" runOnUp="true"/>`, shows up in the game's key bindings (label
  from the global `BINDING_NAME_CLICK MyButton:LeftButton`), and each press clicks the hidden
  secure button. The button was registered with `RegisterForClicks("AnyUp", "AnyDown")`, so it
  acts once whatever `ActionButtonUseKeyDown` says. Blizzard's own `Bindings.xml` files declare no
  `CLICK` binding, so this was the first check of it on Forever.
- **Your addon can open the Keybindings page on its own section** (2026-10-09, Forever 1.60.1
  build 70291, checked by the player): out of combat,
  `Settings.OpenToCategory(Settings.KEYBINDINGS_CATEGORY_ID, BINDING_HEADER_MYADDON)` opened
  Options > Keybindings already scrolled to the addon's section. The second argument is the
  section's display name: Blizzard names it from the global given in `category=` (`_G[cat]`) and
  `ScrollToElementByName` compares that name (`Blizzard_SettingsDefinitions_Frame/Keybindings.lua`,
  `Blizzard_SettingsList.lua`). `Settings.KEYBINDINGS_CATEGORY_ID` only exists once the settings
  registrants have run, after `VARIABLES_LOADED` and `PLAYER_ENTERING_WORLD` (`SettingsRegistrar`),
  so read it when the player clicks, and nil-guard it. To show the current key next to your own UI:
  `GetBindingKey("CLICK MyButton:LeftButton")`, then `GetBindingText(key, 1)` for the short form
  Blizzard's action buttons use. A key changed on that page reached the addon's display without a
  `/reload`, through `UPDATE_BINDINGS`. Whether the section opened expanded or collapsed wasn't
  noted. Sending players to Blizzard's page means Blizzard shows what a key was bound to before;
  a home-made key capture with `SetBinding` would silently take the key from another action.
- **No keybinding row on your own settings page**: building one with
  `CreateKeybindingEntryInitializer` from addon code taints the settings list, after which the
  Keybindings page can't change a key in combat → **reported** (2026-12, QuickFoodBar 0.5.2 citing
  LFGForever). A button row that opens `Settings.KEYBINDINGS_CATEGORY_ID`, as above, avoids it.
  Note that `Settings.OpenToCategory` goes through `C_SettingsUtil.OpenSettingsPanel`, declared
  `HasRestrictions` and `SecretArguments = "AllowedWhenUntainted"` on 71619
  (`SettingsUtilDocumentation.lua:15-18`): the out-of-combat open measured above (70291) is not yet
  re-checked on 71619 → **unverified** there.
- **Who cast a buff on someone else: `sourceUnit`, never `isFromPlayerOrPlayerPet`.** Measured
  2026-10-04 (same build), counting the buffs read through nameplate tokens during one minute in
  front of the Ironforge bank. With `isFromPlayerOrPlayerPet` as a fallback when `sourceUnit` was
  nil, 2197 reads out of 2197 came out as "mine". With `sourceUnit` alone (nil means "not me"):
  1967 mine, 151 by other players, 0 unreadable, out of combat. So `sourceUnit` is nil for a buff
  cast by a player you have no unit token for, and `isFromPlayerOrPlayerPet` is true for it: it
  means "cast by a player", not "cast by you". Do what Blizzard's `AuraUtil.lua` does:
  `(aura.sourceUnit ~= nil) and UnitIsUnit("player", aura.sourceUnit)`.

## Creating a frame inside an open Blizzard window, with the gamepad interface

Declared in the UI source (Forever build 71427, read 2026-12-15; the same code on 71346): the
gamepad's Smart Navigation post-hooks `CreateFrame`
(`Blizzard_GamepadSmartNavigation/SmartNavigation.lua:255-265`), and for every frame created with a
parent it refreshes the button groups of the Blizzard window that parent belongs to
(`UpdateParent`, `:1799-1804`). A post-hook runs in the caller's execution, so an addon that creates
a frame with a parent inside an open Blizzard window does that refresh tainted, and the window's
navigation state is then written by addon code. Reported effect, not yet seen in game: the gamepad
action bar's interact target gets blocked afterwards (study note, 2026-12-12, build 71346). Only
the parent handed to `CreateFrame` is seen by the hook: create the frame on `UIParent` and anchor
it to the window with `SetPoint` instead of passing the window as its parent.

## A game option changed mid-session can leave a tainted copy in Blizzard's cache

Declared in the UI source (Forever build 71427, read 2026-12-15): `CVAR_UPDATE` is a synchronous
event (`ConsoleDocumentation.lua:174-177`), so it runs inside the `SetCVar` call that fired it,
in the caller's execution. Blizzard's `CVarCallbackRegistry` keeps a cache of the options its code
marks cachable (76 calls of `SetCVarCachable` in that build, most in the gamepad and the group
finder). Its `GetCVarValue` stores a value only when `issecure()` is true
(`Blizzard_SharedXMLBase/CvarUtil.lua:146-157`), but its `CVAR_UPDATE` handler stores the new
value with no such test (`:132-143`). An addon's `SetCVar` on a cachable option therefore writes
that cache from tainted code, and every Blizzard read of the cache stays tainted until the next
`CVAR_UPDATE` for that option. Reported by a published addon's notes (2026-12-14); seen the other
way once: after a mid-session change of the auto-loot option, the gamepad action bar's copy stayed
secure (measured 2026-12-12, build 71346), so it depends on the option and on who reads it. Change
game options at `PLAYER_LOGOUT` (they apply at the next login or `/reload`), or only those no
Blizzard code marks cachable.

## Method when something gets blocked

Read `taint.log` (group the stacks by their bottom), read Blizzard's source on the lines just
BEFORE the blocked one, then **prove it** with a minimal test addon (one gesture per session,
your addon disabled) before touching your code. A day of blind fixes was lost once already.

**`taint.log` starts over every time the UI loads**, on `/reload` as on login (Forever 1.60.1,
2026-10-11: the file began at the second of the last `/reload`, then again at the next login, and
the session tested in between was gone). Read or copy it before you reload, and log out rather than
reload at the end of a test.
