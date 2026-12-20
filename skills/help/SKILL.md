---
name: help
description: >
  How to use Ruminator, on one card: what runs by itself, the modes, the
  commands, the settings, and what Ruminator is doing in this repo right now.
  One-shot, changes nothing. Use for "ruminator help", "how do I use
  ruminator", "what can ruminator do", /ruminator:help.
allowed-tools: Bash(node "${CLAUDE_PLUGIN_ROOT}/hooks/ruminator-graph.js" --status)
---

Show the card below as it is, with the status block filled in from the
command's output. Nothing else before or after it, except an answer if the
user asked a question along with the command. Change nothing.

## This repo now

!`node "${CLAUDE_PLUGIN_ROOT}/hooks/ruminator-graph.js" --status`

## Ruminator

A lazy senior developer in every session: the smallest change that fully
solves the task, and a map of your code and docs that builds itself in
`.abomasus/`. You never run a file or setup command.

**By itself, every session**
- Writes the least code that works, and ends each reply with what it skipped
  and any risk.
- Keeps the graph current: code is read for free, docs once by the docs
  model. Claude asks the graph for callers before changing code.
- Repos with requirements: asks before coding behaviour no requirement
  covers, and before committing something new.
- First session in a repo: asks once whether to make it a Ruminator repo
  (`/ruminator:convert`). A project folder outside git: asks once whether
  to run `git init`.

**Modes**: `/ruminator lite`, `full` (default), `ultra`, `off`

| Mode | What Claude does |
|---|---|
| lite | Builds what you asked, and names the smaller option. |
| full | The smallest complete change. |
| ultra | Also pushes back on parts of the request the need does not justify. |
| off | Normal Claude Code. "stop ruminator" works too. |

**Commands**

| Command | What it does |
|---|---|
| `/ruminator:review` | Reviews your changes, a branch or a commit: bugs, risks, missing tests. |
| `/ruminator:audit` | The same for the whole repo, ranked. |
| `/ruminator:requirements` | Which requirements are built and tested, and which are unclear. |
| `/ruminator:capture` | Adds, changes or organizes requirements; drafts them from the code. |
| `/ruminator:debt` | Lists the shortcuts left in the code and when to revisit each. |
| `/ruminator:tour` | A 10-minute tour of the repo for someone new. |
| `/ruminator:convert` | Makes this a Ruminator repo: requirements in `docs/requirements/`, the team, one commit. |
| `/ruminator:team` | Has Claude Code ask every teammate once to install Ruminator. |
| `/ruminator:help` | This card. |

**Settings** (plugin settings in Claude Code): `docsModel` is `claude`
(default, your plan), `ollama` (local) or `off`; `ollamaModel` is the
local model. Commit `.abomasus/readings/`, `.graphifyrc` and
`.graphifyignore`: teammates then reuse your doc readings for free.
