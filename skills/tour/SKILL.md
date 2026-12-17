---
name: tour
description: >
  Onboarding tour of a repo for a new teammate, readable in about 10
  minutes: what it does, its main areas, where it starts, the parts where a
  mistake reaches the most code, and where to begin common changes. Built
  from the knowledge graph. One-shot, changes nothing. Use for "tour",
  "onboard me", "explain this repo", "I'm new here", "where do I start",
  /ruminator:tour.
allowed-tools: Bash(node "${CLAUDE_PLUGIN_ROOT}/hooks/ruminator-graph.js" --sync)
---

Show a new teammate around the repo like the colleague who knows it best and
has 10 minutes. Explain what matters and where to look; skip what they can
find alone. Plain English: short sentences, everyday words, a technical term
explained the first time it appears.

## 0. Graph

!`node "${CLAUDE_PLUGIN_ROOT}/hooks/ruminator-graph.js" --sync`

When the line above says the code is current:
- Read `.abomasus/GRAPH_REPORT.md`: size, the most connected parts ("god
  nodes"), the communities (groups of code that work together, numbered by
  size) and surprising links. Ignore its freshness lines and its advice to
  run `graphify`: Ruminator keeps the graph current.
- `mcp__plugin_ruminator_graphify__get_community` on the largest
  communities, `get_neighbors` and `affected` on what you name, to check
  what each area is for and what calls an entry point.
- Docs are in the graph as doc nodes once read; Read the README and any
  architecture doc yourself as well.
No graph, or it is still being built: tour from the README, the folder
layout, the entry points and the tests, and say in one line that the graph
was not used.

Read the code behind every claim you make about an area or an entry point.
The graph matches calls by name: confirm "this is called from X" with the
Grep tool before saying it.

## 1. What to cover

1. **What it does**: two or three sentences, for someone who has never seen
   it: who uses it and for what.
2. **Main areas**: one line each, at most 8, largest first: name, folder,
   what it is for. Name them as the team would, not by the graph's labels.
3. **Where it starts**: the entry points (main, CLI commands, routes, jobs,
   hooks, exported API), each with its file.
4. **Handle with care**: the 5 most connected parts, each with its file and
   one line on why a change there reaches far (what depends on it).
5. **Where to start for common changes**: 3 to 5 changes this repo will
   likely see (judge from its areas, its README and recent commits:
   `git log --oneline -30`), each with the files to open first and the test
   to run.
6. **How to run and test**: the commands, from the README, package files or
   CI config. Do not run them.
7. **Requirements and debt**, one line each, only if present: where the
   requirement docs are (Ruminator's session-start line names them), and the
   shortcut debt: one Grep for
   `(#|//|/\*|--|;|<!--|\*)\s*(shortcut|ponytail):` (skip `.abomasus/`), as
   "N shortcuts, M with no trigger; `/ruminator:debt` lists them".

## 2. Output

Headings as above, short lines, file paths as links. The whole tour reads in
about 10 minutes: under about 700 words. End with `Not covered:` in one
line, naming the areas you did not read.

Changes nothing. Offer once, at the end, to save it as `docs/TOUR.md`,
written only on a yes.
