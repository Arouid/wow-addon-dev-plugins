---
description: "After a game patch: what changed in Blizzard's UI code for the client your addons target, and where your addons use it. Compares the last build you reviewed with the latest one Gethe published, puts what touches your code first (globals set, functions removed or changed, documented API changes), then what to read. --mark records the build as reviewed once read. --watch-branch <other> compares the live branch's API docs with any other branch (ptr, ptr2...) to see secrecy and argument tags coming upstream."
argument-hint: "[--branch live|forever|classic_era|...] [--mark] [--next] [--watch-branch ptr|ptr2|...] [--from <rev> --to <rev>]"
allowed-tools: Bash(node:*)
---

# What the patch changed, and where it touches your addons

Run, from the workspace folder:

```
node "${CLAUDE_PLUGIN_ROOT}/scripts/patch-diff.js" $ARGUMENTS
```

1. If it stops (exit code 1 with one message), relay it. The usual ones: no clone of Blizzard's UI
   source yet (the message gives the `git clone` command; offer to run it), several clients among
   the active addons (ask which one, then pass `--branch`), no Lua 5.1 (the message says where to
   get Elune).

2. Otherwise read the report and lead with section **[1] TOUCHES YOUR CODE**: for each symbol,
   what changed at Blizzard (removed, changed, a global's new value) and the lines of the addons
   that use it. Open Blizzard's changed file in the clone (`Documentation/wow-ui-source-<branch>`)
   when the report alone doesn't say whether the addon breaks, and say plainly which lines need a
   change and which are fine. A global set comes first even when "added": a new value for a name
   the addon reads is the classic silent break.

3. Then **[2] READ FIRST** (API docs, `.toc` load lists, project constants, Blizzard addons your
   code names) and **[4] WEAK CLUES** (same method name, your call): summarize, don't paste.
   Section **[3] DOCUMENTED API** names what moved inside a changed entry: a tag gained or lost
   (`+SecretWhenLossOfControlRestricted`), a tag's new value, and in a changed argument, return,
   payload or field list the member and its tag (`Fields: specIconID NeverSecret -> SecretValue`).
   Predicates (the conditions those tags name) are listed as added, removed or changed. Lead with
   any secrecy change on something the addons read: what was plain may now come back hidden. For
   a tag-level report crossed with the API ledger's measured facts, see `/wow-addon-dev:api-study
   --diff`.

4. Say what the report can't see: Gethe mirrors the UI code only. Data, assets and server behavior
   changes are checked in game. If the game says a newer build than the report's "to" version,
   Gethe hasn't published it yet: run it again later.

5. `--next` previews the patch that hasn't shipped: live against the test-realm branch of the same
   client (`forever_ptr`, `ptr`, ...). When that branch isn't ahead, it says so and stops: there is
   nothing to preview. A preview is not a review: it marks nothing, test builds change before
   release, and the real patch still gets its own run. When it starts with a `[WARN]` that the test
   branch mirrors another product than a test realm of the live one, relay that first: that branch
   previews nothing, whatever build it carries. It is the case of `forever_ptr`, switched to
   Forever's old beta product (`wow_classic_beta`) on 2026-12-03; for Forever, watch `forever`
   itself instead.

6. `--watch-branch <other>` (`ptr`, `ptr2`, `live`, `beta`...) compares the live branch with any
   other branch Gethe mirrors, from the generated API docs only: two clients' UI code differs
   everywhere, so the code report would be noise. It marks nothing and goes with neither `--mark`,
   `--next`, `--from` nor `--to`. Lead with **[1] USED BY YOUR ADDONS**: each documented name your
   code uses that the other branch changed (`[TAGS]` when a secrecy or argument tag moved) or
   doesn't document, with the lines. Then **[2]**, the secrecy and argument-tag changes on names
   both branches document (`*` marks yours), and **[3]**, the tag names and values the other
   branch uses that yours has nowhere yet: that is where an upstream tightening shows first (for
   Forever against Retail's `ptr2`: `SecretReturnTags=Quantity`, `AllowedWhenTaintedIfTagged`,
   new `HasRestrictions` on Cooldown Manager calls). Say what each one could mean for the addons
   if it reaches their client, as a reason to check, never as a measurement: the other branch is
   another client, and the live one may never take the change.

7. Don't run `--mark` on your own. Once the user has gone through the report, offer it: it moves the
   clone forward and records this build as reviewed, so the next run starts from here.
