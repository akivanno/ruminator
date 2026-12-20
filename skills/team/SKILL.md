---
name: team
description: >
  Enable Ruminator for everyone who works on this repo: explains how it
  works, asks, then writes the repo's .claude/settings.json so Claude Code
  asks each teammate once to install Ruminator. Just git: no accounts,
  tokens or CI. Use for "install ruminator for the team", "ruminator team",
  the band's "Install for team" button, /ruminator:team.
allowed-tools: Bash(node "${CLAUDE_PLUGIN_ROOT}/hooks/ruminator-graph.js" --team), Bash(node "${CLAUDE_PLUGIN_ROOT}/hooks/ruminator-graph.js" --team-enable), Bash(git diff -- .claude/settings.json)
---

Where this repo stands:

!`node "${CLAUDE_PLUGIN_ROOT}/hooks/ruminator-graph.js" --team`

1. **Already installed:** say so in one line and stop.
2. **Not available:** say why in one line, as the line above gives it, and
   what fixes it: install Ruminator from its marketplace (`/plugin`), then
   run `/ruminator:team` again. Stop.
3. **Ready:** explain how it works, in plain words, in at most seven short
   bullets:
   - Ruminator adds two entries to `.claude/settings.json` in this repo:
     where Ruminator comes from (its marketplace) and that it is on. Show
     them as the line above gives them.
   - The file is committed like any other. When a teammate pulls it and
     opens the repo in Claude Code, Claude Code asks them once whether to
     install Ruminator. That yes is all they do.
   - No accounts, tokens, secrets or CI; it works with any git host.
   - New Ruminator versions arrive by themselves: the entry turns on
     auto-update for Ruminator's marketplace (off by default for
     marketplaces outside Anthropic's). They load in the next session.
   - Each teammate keeps their own mode and settings, and can still turn
     Ruminator off for themselves.
   - Doc readings are shared through git (`.abomasus/readings/`): each doc
     is read once for the whole team, on the plan of whoever reads it first.
   - To undo: remove the two entries.
4. Ask one question: enable Ruminator for the team?
5. **On yes:** run
   `node "${CLAUDE_PLUGIN_ROOT}/hooks/ruminator-graph.js" --team-enable`,
   then show `git diff -- .claude/settings.json`. When `/ruminator:convert`
   sent you here, go back to it: it commits. Otherwise offer to commit the
   file (on a new branch when on the default branch); never push.
   **On no:** say `/ruminator:team` does it later. Change nothing.
