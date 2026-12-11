# EllesmereUI 10.1.1: living next to Blizzard's frames without taint

Source: EllesmereUI 10.1.1 by Ellesmere (`EllesmereGaming/EllesmereUI`, commit `2032e38`, read
2026-12-11), mostly its Blizzard skin, action bar, chat and bag modules. Its license reserves all
rights: these are OUR summaries of its rules, with the file to read for the author's own account.
Severity: **incident** = the author recorded an error or a blocked action; **caution** = the
author's stated rule; **code** = what the code does, no note. API facts marked **declared** were
checked in Blizzard's Forever source at 1.60.1.71346. None of it has been seen in game by us.

## The method in one paragraph

Fade, don't hide: art is removed by alpha 0, never `Hide` or `SetParent`; backdrops and borders are
child frames or textures of its own; every bit of per-frame state lives in weak-keyed side tables,
never as a field on a Blizzard frame; Blizzard's re-layouts are followed with post-hooks
(`hooksecurefunc`, `HookScript`), never by replacing a function, a method or a mixin entry; a skin
is idempotent and is applied lazily (when the Blizzard addon loads, or at the window's first show).
At 71346 `SetAlpha`, `SetTexture` and the color and font setters are not protected calls, while
`SetPoint`, `SetSize`, `SetParent`, `Show`, `Hide`, `SetShown`, `SetScale`, strata, level and
`EnableMouse` are on a protected frame in combat.

## Rules that carry an incident

| Rule | What happened | Where |
|---|---|---|
| **A hook that can fire inside a secure pipeline only schedules.** Do the work on the next frame. | A tooltip backdrop skin run synchronously from a post-hook tainted the cast bar's stack. Same for menu opens and for relayouts started from `SetDesaturated` hooks on Cooldown Manager items. | tooltip skin, `EUI_CDM_Bars.lua` |
| **Never cause a ScrollBox's first layout from a load pass.** Skin at the window's first `OnShow`; style rows through `ScrollUtil.AddInitializedFrameCallback`. | Geometry written before the first layout leaves the ScrollBox's update lock poisoned: every later update taints itself, and the taint log shows nothing. Forever's trainer window is a ScrollBox list. | window packs |
| **Never `AddMenuAcquiredCallback` on a menu description.** Post-hook the menu manager's `OpenMenu` / `OpenContextMenu` and the two menu style mixins' `Generate`, and only queue. | The callback runs bare in the pipeline that builds the menu's click handlers: a right-click Whisper then carried a secret name into chat and Blizzard's edit box refused text every frame. While a menu is open its frame also refuses `CreateTexture` / `CreateFontString`: recolor what exists or draw on a child of your own. | tooltip skin |
| **Don't write what Blizzard reads back while it builds rows.** Read, keep your own copy. | A width written on the guild roster was read back in the pass that creates rows: the rows were tainted for the session (protected guild actions blocked). | window packs |
| **Nothing inside a UIWidget container.** Lay a cover of your own over it. | A write anywhere in the tree came back later as "attempt to compare a secret number" from Blizzard's layout. Alpha on its textures is fine. | HUD skin |
| **No `HookScript` on a secure frame whose show or hide runs inside a protected action.** Hook the list's refresh method instead. | Show / hide hooks on a guild roster column fired inside the secure refresh started by a protected guild call: action forbidden. Same family: no script hooks on managed containers, on secure unit buttons, or under the character frame's panes. | window packs, character sheet |
| **Never hook the sizers of a UI-panel-managed window.** | Addon code in the panel manager's path: toggling the panel died silently. | window packs |
| **`pcall` every hook body.** | A hook runs inside Blizzard's call: a throw surfaces as an error in their update, and in the Cooldown Manager it stops the loop over the remaining items. | several |
| **Stock action bars: re-parent to a hidden frame or alpha 0, never `Hide()`.** | `Hide` (and Edit Mode's `HideBase`) reach the protected `SetShownBase` from addon code; the next combat transition is a blocked action. | `EUI_ActionBars_Disposal.lua` |
| **Never register an event on Blizzard's shared action-button event frame.** | An addon registration taints every dispatch of that event; one Forever episode tainted the gamepad bars for the session. | same |
| **Forever: never call the pet bar's `Update` when there is no pet bar.** Paint the slots yourself. | It taints Edit Mode's stacking pass. | action bars |
| **A chat edit box takes no `HookScript`.** Use the `EventRegistry` callbacks `ChatFrame.OnEditBox...` (pre-send included). | The hook taints the box's chat-type attribute; every send is then a tainted call and is swallowed during chat lockdown: messages typed in a rated battleground vanished. Text an addon plants in the box taints that one send. | chat module |
| **Never hook `FCF_...` chat functions**, even with a deferred body; never anchor to the first chat frame; never replace a chat frame's `AddMessage` (post-hook it). | A tainted lock field killed the tab menu and the temporary whisper window; a replaced `AddMessage` tainted the whisper path, which handles a secret sender name. | chat module |
| **Don't print to chat in combat from a feature that runs there.** | It taints chat history. | Forever Essentials map travel |
| **Build bag item buttons out of combat.** | A container item button created in combat is tainted and using the item is then forbidden. Writing keys onto the button in a pre-click taints it too. | bags |
| **Never call the objective tracker's `Update`**, set the super-tracked quest, or hide a point-of-interest button. | Testers' taint logs (2026-07-18). | quest tracker |
| **Protected windows don't take a plain `SetPoint`.** Move them from a restricted snippet (a secure handler frame, a frame reference, `Execute`), out of combat. | Moving one with plain calls produced "attempt to compare a secret number". **Code only** on Forever: nothing says it was seen working there. | inspect sheet, QoL shifter |
| **Check a Blizzard addon's `.toc` for `UseSecureEnvironment`** before touching its frames. | Every frame it creates is forbidden; a skin silently did nothing. At 71346 the aura container addon is one of them. | window packs |
| **Tooltips**: never pass a forbidden owner (a nameplate aura button) to `SetOwner`; `pcall` a re-`Show`; don't `Hide` a tooltip to suppress it in combat. | Each raised a forbidden-access or secret-data error. It suppresses by re-parenting the tooltip to a hidden frame of its own and back. | tooltip files |
| **Cooldown Manager**: don't call the settings frame's category or display-mode setters. | They taint its frame pool. | `EUI_CDM_Bars.lua` |
| **Alternate power bars**: turn their events off, don't move them. | Moving them raised "auras cannot be accessed when secret while tainted" (build 68824). | unit frames |

## Rules stated as cautions

- **Fields**: none on Blizzard frames. A frame can be reclassified forbidden under you on a zone
  change, and a write onto a forbidden frame raises. Toasts whose click leads to a secure path
  (a whisper toast, the shard transfer toast) get no field at all.
- **Reading is mostly free**: reading a protected frame's position does not taint; writing does.
  But `GetWidth`, `GetPoint`, text heights, strata and even "is protected" can come back secret:
  test with `type()` first, then `issecretvalue`, then compare. Hard-code sizes you set.
- **Forbidden aspects**: `IsForbidden()` reports explicit marking only. A frame can inherit a
  forbidden layout aspect from what it is anchored to: the only legal probe is a `pcall`ed
  `GetWidth` plus a secret test. `HasAnyForbiddenAspects`, `HasAccessConstraints` and
  `CanBeAccessedInContext` are **declared** at 71346. On a truly forbidden frame `IsForbidden` is
  the only safe call, and `pcall` must wrap the field lookup too.
- **Don't click for the player**: never click a Blizzard button or switch its tabs from code; seat
  your own label over the real button so the player's click stays untainted.
- **Hooks on plain widget methods** of one frame or texture (`SetTexture`, `SetAlpha`, `SetPoint`,
  a status bar's color) are treated as safe.
- **Mixin hooks**: hooking a mixin table catches only frames that copy the mixin later; frames
  that already exist need a hook per instance at acquire.
- **Item buttons**: `SetItemButtonQuality` exists as a method and as a global; hook the one
  Blizzard calls for that frame type or the hook silently does nothing. A texture with a mask
  refuses a texture-coordinate crop.
- **Telling Blizzard's children from another addon's**: `issecurevariable` on the global name or on
  the parent's key.
- **Elements of your own that others anchor to**: alpha 0 and mouse off instead of `Hide`, so the
  rectangle stays valid; leave the mouse alone on a protected frame in combat.

## Edit Mode (it exists on Forever)

- Edit Mode replaces `SetPoint`, `ClearAllPoints`, `SetScale`, `Hide` and `SetShown` on every
  system frame and keeps the originals as `SetPointBase`, `ClearAllPointsBase`, `SetScaleBase`,
  `HideBase`, `SetShownBase` (**declared**, `EditModeSystemTemplates.lua:1-37`). Calling the
  replacements from addon code marks Edit Mode's anchor sweep as written by an addon. EllesmereUI
  calls the `...Base` method whenever it exists (**code only**).
- When Edit Mode re-places a frame you hold a spot for: post-hook `ApplySystemAnchor` and re-apply
  from the next frame, parked if in combat. Replacing it tainted the bar and its buttons
  (**incident**).
- Layouts are written only through `C_EditMode.GetLayouts` / `SaveLayouts`: the whole set, with
  the preset layouts placed first because the active index counts them; never while Edit Mode is
  open or in combat. Writing a system's fields directly taints.
- Every reaction to an Edit Mode event is deferred a frame.
- On Forever Edit Mode puts the player cast bar back on every level-up (re-hide it the same
  frame), and each bar end cap is its own Edit Mode system.
- A Blizzard frame that keeps being re-anchored but is not protected: post-hook its anchor setters
  to mark it dirty, re-place it once on the next update, and refuse frames that are protected,
  forbidden or anchoring-restricted (`IsAnchoringRestricted` is **declared**).

## Secure buttons

- **The click gate on unit buttons** (**declared**, `SecureTemplates.lua:841-885`): on Forever
  `SecureUnitButton_OnClick` asks the click-binding system first and drops `target`, `menu` and
  `togglemenu` when the player's click bindings unbound that mouse button. EllesmereUI's way round
  it: a hidden, named secure action button child of type `togglemenu` that takes its unit from the
  parent, and a macro on the parent's right button that clicks it (`EllesmereUI_Kick.lua`).
- **A mouse click counts as a key press** on an addon's secure action button (**declared**). With
  "cast on key down" on and the button registered for both up and down, an item fires on
  mouse-down and a drag fires it too. EllesmereUI wraps `OnClick` so a click under the mouse acts
  on the up phase only. Simpler when the button never needs key-down: the button attribute
  `useOnKeyDown` overrides the CVar for that button (**declared**, `SecureTemplates.lua:793-812`),
  so `false` makes it act on release whatever the player's setting. Related: a secure button acts
  only on the phase that setting names, so a key-bound button registers both phases.
- `type = "macro"` reads the `macro` attribute before `macrotext`: clear the other when a slot
  switches.
- **Combat start is still a write window** (**reported**): in the `PLAYER_REGEN_DISABLED` handler
  `InCombatLockdown()` is already true, but binding and attribute writes stay legal until the
  handler returns.
- **A reload in combat**: protected calls still work inside `PLAYER_LOGIN`; a timer started there
  fires after lockdown is back. `PLAYER_REGEN_DISABLED` never fires after such a reload: ask
  `InCombatLockdown()` at load.
- Setting attributes from insecure code in combat is blocked: a palette that must pick an entry in
  combat does it inside a secure snippet (its ring menu reads the mouse position there).
- Forever's secure environment is in use by shipped Forever-only code (a classic spellbook with
  show / hide handlers, wrapped clicks, frame references and a secure escape binding): **code
  only**, strong evidence that restricted snippets work there.
- A group header's `nameList` hides anyone not listed, in combat too; ending the list with the
  placeholder name of unloaded members keeps them visible.

## Chat is secret more often than combat

At 71346 every player chat event and the system message event are flagged secret during "chat
messaging lockdown" (**declared**, 101 fields): text, sender names, GUID. Line ID and channel
fields are never secret. The lockdown covers dungeon and raid maps with no combat needed.
`CHAT_MSG_ADDON` and loot messages are not flagged. Blizzard skips every message filter when an
argument is secret, so triggers belong on a plain event frame, and a secret line means "unknown".
Ask `C_ChatInfo.InChatMessagingLockdown()` before sending from code.

## Forever facts met on the way (reported unless said)

- A fifth bag slot (container 5) that takes any bag, soul bags included; bag family from the
  second return of `GetContainerNumFreeSlots`.
- `C_EquipmentSet.GetItemLocations` crashes the client for some sets: use `GetItemIDs`.
- `CancelScene()` needs a hardware event; `StopCinematic()` does not.
- Pet trainer purchases are protected for addons; buying class trainer services in a loop from one
  click works.
- Passing the active talent config's own ID as the saved loadout ID to the commit call broke the
  save while the points stayed spent.
- Forever's Lua raises an error on division by zero where retail returns NaN.
- CPU is billed to the addon whose code created the frame or the hook closure (the author's probe,
  2026-07-26): create them in your own main chunk.
