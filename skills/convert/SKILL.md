---
name: convert
description: >
  Make an existing repo a Ruminator repo in one go: gather its requirement
  docs into docs/requirements/ (or draft them from the code when it has
  none), explain and offer enabling Ruminator for the team, and commit the
  setup in one commit. Use for "convert this repo", "make this a ruminator
  repo", /ruminator:convert, and when Ruminator's first-session question
  gets a yes.
allowed-tools: Bash(node "${CLAUDE_PLUGIN_ROOT}/hooks/ruminator-graph.js" --convert), Bash(node "${CLAUDE_PLUGIN_ROOT}/hooks/ruminator-graph.js" --requirements)
---

Where this repo stands:

!`node "${CLAUDE_PLUGIN_ROOT}/hooks/ruminator-graph.js" --convert`

The user already said yes, to the first-session question or by running this
command: do every part without asking again, except where a part itself
needs an answer (an ID clash, the team). Keep the user's own work out of it.

## 1. Plan

**Already a Ruminator repo:** say so in one line, name any part still
missing (no `docs/requirements/`, the team not enabled), offer
`/ruminator:capture` or `/ruminator:team` for it, and stop.

**No commits yet:** say Ruminator converts a repo once it has a first
commit, and stop.

Otherwise tell the user in at most five lines what will change: the
requirements step that applies (gather or draft), the team question, and the
commit with the branch it goes on. Then start.

## 2. Requirements

Read `${CLAUDE_PLUGIN_ROOT}/skills/capture/SKILL.md` and follow it:
- **Requirement docs outside `docs/requirements/`, or not organized:** its
  gather steps (step 4, "Gather"). Show the plan, then write without asking
  again. Still ask about an ID used twice for different things. Leave out any
  doc with uncommitted changes and name it.
- **Already in `docs/requirements/` and organized:** nothing to do; say so.
- **No requirement docs:** its step 5, "Start a requirements doc". Write the
  draft without asking, its "Drafted by Ruminator from the code" header kept
  in each file, so the user confirms the lines later.
- After writing, run the ID check:
  `node "${CLAUDE_PLUGIN_ROOT}/hooks/ruminator-graph.js" --requirements`.

## 3. Team

Read `${CLAUDE_PLUGIN_ROOT}/skills/team/SKILL.md` and follow its steps:
explain how it works, ask, enable on a yes. When it is not available, say
why in one line and go on. Don't commit there.

## 4. Commit

- On the default branch (the status above names it): first
  `git switch -c ruminator-setup`. On any other branch, commit there.
- Commit only Ruminator's paths, named explicitly, never `git add -A`:
  `.gitignore`, `.graphifyrc`, `.graphifyignore`, `.abomasus/readings/`,
  `docs/requirements/`, both sides of every doc gather moved or removed,
  files whose links you updated, and `.claude/settings.json` when the team
  was enabled. Use `git commit -m "<message>" -- <those paths>`, so changes
  the user had staged stay out of it.
- Message: `Make this a Ruminator repo`, then one line per part done.
- Never push.

## 5. Report

Five lines at most: what changed, the branch and commit, what was skipped
and why, and the next step (merge the branch; confirm the drafted
requirements; teammates pull to be asked to install). Then go back to the
user's request, if there was one.
