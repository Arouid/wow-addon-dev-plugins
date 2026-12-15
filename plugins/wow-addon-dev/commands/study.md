---
description: "Study the client's API and its top addons' code, and propose skill updates: refreshes Blizzard's UI source, updates the ledger of addon repositories (GitHub + CurseForge), reads the best unread or updated ones (licenses and AI-use notices handled as the workspace's CLAUDE.md says, with the license recorded for credit), and writes a dated report with proposed edits to wow-forever-api and forever-techniques, always in our own words with no copied code or text. Builds on docs/research/knowledge.md. --status shows the ledger only."
argument-hint: "[--top <n>] [--repo <owner/name> ...] [--discover] [--status] [subject to focus on]"
---

# Study the API and the top addons

From the workspace folder (the one with `addons.json`).

1. If `$ARGUMENTS` contains `--status`, only run
   `node "${CLAUDE_PLUGIN_ROOT}/scripts/study.js" status` and the same with `plan --top 15`, relay
   both, and stop.

2. Otherwise hand the work to the `wow-addon-dev:addon-researcher` agent (Agent tool), passing it:
   - the workspace folder and the plugin folder (`${CLAUDE_PLUGIN_ROOT}`);
   - `--top`, every `--repo`, and `--discover` (run discovery even if the last one is recent) from
     `$ARGUMENTS`;
   - any words left in `$ARGUMENTS` as the subject to focus on (for example "aura reads in combat");
   - whether you have browser tools it can use for CurseForge (if the agent can't use them, open
     CurseForge yourself first and pass the top addons with their downloads and GitHub links).

3. When it returns, give the person: the report's path, its summary, and the proposed skill edits
   counted by file. Offer to apply the edits on a branch of the plugin repository; don't apply them
   unasked. Findings with status **reported** or **declared** stay that until someone sees them in
   game.

4. If the report lists **gaps for the adversarial researcher** (places that end on "can't, the value
   is secret"), list them in your answer. A research run doesn't escalate on its own: start the
   `adversarial-researcher` agent on a gap only when the person asks for it, or when the gap blocks
   a feature someone is building or is about to cut. Then give it the report's path and add what it
   finds to your answer. Its ideas are logged in `docs/research/workaround-log.md` with a status;
   none counts as true before a probe measured it.

5. The run leaves the ledger (`docs/research/repos.tsv`), the knowledge file and the report changed
   in the workspace: say so, so they get committed with the workspace.
