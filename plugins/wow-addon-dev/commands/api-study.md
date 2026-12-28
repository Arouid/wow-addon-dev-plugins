---
description: "A long run with three agent passes: run it only when asked, and pass --top or --slice to keep it small. Studies the client's API surface one slice at a time: the wow-researcher (api-study mode) picks tagged entries from the ledger (docs/research/apis.tsv), the adversarial-researcher looks for what the engine can draw from hidden values, then the wow-researcher checks every claim against the source, writes read-only probes and proposes skill edits. --status shows the ledger only; --index refreshes it only."
argument-hint: "[--slice <family|new>] [--top <n>] [--system <name>] [--api <name> ...] [--unknown] [--status] [--index] [--diff [--from <build>] [--to <build>]] [--history] [subject]"
---

# Study the API surface, with the adversarial researcher

From the workspace folder (the one with `addons.json`). `S` below is
`node "${CLAUDE_PLUGIN_ROOT}/scripts/api-study.js"`.

1. If `$ARGUMENTS` contains `--status`, run `S status`, `S slices` and `S plan --top 20`, relay the
   three, and stop. If it contains `--index`, run `S index` (after updating the UI source clone, as
   in the agent's step 1), relay what the build added, changed or removed, and stop.

   If it contains `--diff`, run `S diff --fetch` with the `--from` and `--to` it names (build
   numbers, commits or folders; without them, from the build the ledger was last indexed on, or
   the build before, to the head of the branch) and relay the report in its order: **[1]** the
   measured facts whose entry changed (each one is a probe to run again before anything is built
   on it), **[2]** the changed entries the addons call, with their lines, **[3]** every secrecy or
   restriction tag that moved, then the rest in one or two sentences. Then stop. If it contains
   `--history`, run `S history --fetch` (it carries `docs/research/apis-history.tsv` on from the
   newest build it holds), relay its three lines, and stop.

   The two read builds from the workspace's clone by default: from git commits, found by the
   build in Gethe's commit subject (`1.60.1 (71346)`), so the clone stays on its checkout. A
   blobless clone fetches the files a commit needs in one request. `--uisource <clone>` names
   another clone; `--trees <folder>` reads one extracted tree per build (`<folder>/71346/Interface/...`)
   instead of git. `--json` gives `diff`'s report as data. `history --rebuild` writes the file from
   the oldest build again; `--since <build>` and `--builds a,b,c` choose the builds.

2. Otherwise you are the conductor of a three-step run. Each agent gets a brief that names the
   workspace folder, the plugin folder (`${CLAUDE_PLUGIN_ROOT}`) and the report's path once there
   is one. Every `wow-researcher` brief says **api-study mode** (the agent then reads
   `<plugin>/research/api-study.md`). Pass the `model` override for this session's model (the agent's own default, Sonnet, is
   sized for lookups; studies ran on the session's model before 0.5.59). If this session doesn't offer the
   `wow-addon-dev:wow-researcher` or `wow-addon-dev:adversarial-researcher` agent types (an older copy
   of the plugin is installed), start a general-purpose agent instead and give it the body of
   `<plugin>/agents/<name>.md` (plus `<plugin>/research/api-study.md` for the researcher) as the
   first part of its brief.

   a. **Survey.** Start `wow-researcher` in api-study mode for pass 1 with what `$ARGUMENTS` asks: `--slice`, `--top`,
      `--system`, every `--api`, `--unknown`, and any words left as the subject ("the damage meter",
      "colours a widget takes from a hidden value"). It returns the path of the run's report, whose
      last section is the brief.

   b. **Adversarial pass.** Start `adversarial-researcher` yourself, without asking the person: the
      hand-off is the rule. Give it the report's path and the run's heading (`## Run HH:MM UTC`),
      tell it the brief is that run's "Brief for the adversarial researcher", and ask it to append
      its findings at the end of that run's section under `### Adversarial pass` (its table first),
      with every probe's code in the report itself (a scratch file outside the workspace is gone
      when the session ends), and to log each idea in `docs/research/workaround-log.md` as it
      always does. A brief that spans several unrelated systems can go to several researchers at
      once, each appending its own `### Adversarial pass: <system>` subsection.

      A run of about 20 entries took three agents about 40 minutes in its first trial (2026-12-12);
      ask for a smaller `--top` when time matters.

   c. **Verify.** Start `wow-researcher` in api-study mode again for pass 2 with the report's path. It checks every
      idea against the source, sorts them, writes the probes, marks the ledger and finishes the
      report.

3. Give the person:
   - the report's path and summary;
   - the candidates (display only, declared, ready to build guarded);
   - leak, boundary and PvP items as the workspace's `CLAUDE.md` says: where it allows display
     features built on runtime leak or boundary findings, or in PvP, inside its hard limits, they
     are candidates like the others, each with a kind check on every read, a fallback for when a
     later build hides the value again, and a bug report note; an exception it approves by name is
     used as named;
   - each borderline item `CLAUDE.md` leaves open (every leak, boundary and PvP item, where it says
     nothing about them) as a decision of theirs, one by one, never as a recommendation to build;
   - the probes to run in game, in order, with what each answer changes;
   - the proposed skill edits counted by file.

   Offer to apply the edits on a branch of the plugin repository or to put the probes into the
   workspace's probe addon; don't do either unasked. Nothing is **measured** until the person has
   run the probe in game.

4. The run leaves `docs/research/apis.tsv`, `docs/research/knowledge.md`,
   `docs/research/workaround-log.md` and the report changed in the workspace: say so, so they get
   committed together. `show` and `plan` print an entry's line from `docs/research/apis-history.tsv`
   when it exists: when it appeared, and every build that moved one of its tags.
