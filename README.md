<p align="center"><img src=".claude-plugin/icon.png" width="96" alt="Ruminator's bull"></p>

# Ruminator

A Claude Code plugin that makes Claude work like a lazy senior developer who
knows your whole repo. It writes the smallest change that fully solves the
task, and it keeps a map of your code and docs that builds itself, so Claude
checks what a change touches before it makes it.

You install it once. After that you never run a setup, file or graph
command: it works by itself in every session, and you run a review or an
audit when you want one.

Built on [ponytail](https://github.com/dietrichgebert/ponytail) (the lazy
senior dev mode, review and audit) and
[graphify](https://github.com/Graphify-Labs/graphify) (the knowledge graph).
Not affiliated with or endorsed by either.

## What it does by itself

- **Writes less code.** The smallest complete change: no options, layers or
  "for later" code nobody asked for. Every reply ends with what Claude
  skipped or didn't check, and any risk you should know.
- **Knows the repo.** A knowledge graph of the code and docs lives in
  `.abomasus/` and stays current as files change, whoever changed them.
  Before changing a function, Claude asks the graph what calls it.
- **Reads code for free, docs once.** Code goes into the graph without any
  model. Docs, PDFs, mockups and diagrams are read once by the docs model
  and shared with the team through git, so nobody pays to read the same doc
  twice.
- **Keeps to the requirements.** In a repo with requirement docs, Claude
  asks before coding behaviour no requirement covers, and proposes the
  requirement with the next free ID.
- **Sets up the repo, once.** The first session in an existing repo asks
  whether to make it a Ruminator repo (see `/ruminator:convert` below). A
  project folder that is not a git repo yet is asked, once, whether to run
  `git init` there; nothing is committed without your yes.
- **Shows a quiet band** above the prompt: the mode, buttons for the
  commands, and a little 8-bit bull that chews its cud while Claude works.
  Minimize, in the `⋯` menu, makes it one line until you press Expand.
  Until the repo is a Ruminator repo, the band shows only Convert. A
  problem shows as one line; press it to read it in full.

## Install

You need [Claude Code](https://claude.com/claude-code),
[Node.js](https://nodejs.org) and [uv](https://docs.astral.sh/uv/) (the
graph is fetched through `uvx` the first time, so that session needs
internet). git, too: the graph only runs inside a git repo, and Ruminator
offers `git init` in a project folder without one.

At the prompt of a Claude Code session:

```
/plugin install ruminator --marketplace akivanno/ruminator
```

Answer `y` to add the marketplace, then pick a scope (user: every
project). From a shell, the same is
`claude plugin install ruminator --marketplace akivanno/ruminator`. In the
desktop app: click + next to the prompt box, then Plugins, Add marketplace
with `akivanno/ruminator`, then add Ruminator.

That's all. Open any git repo and start working.

Claude Code leaves auto-update off for marketplaces outside Anthropic's.
To get new Ruminator versions by themselves, turn it on once: `/plugin`,
Marketplaces, ruminator, auto-update. A repo set up with `/ruminator:team`
turns it on for everyone who opens it.

If you used ponytail, a personal graphify skill, or a graphify section in
`~/.claude/CLAUDE.md`, Ruminator says so once: it replaces them, so you can
remove them. It never removes anything itself.

## Modes

Switch with `/ruminator lite`, `/ruminator full`, `/ruminator ultra` or
`/ruminator off`, or press a mode in the band.

| Mode | What Claude does |
|---|---|
| lite | Builds what you asked, and names the smaller option. |
| full | The smallest complete change. The default. |
| ultra | Also pushes back on parts of a request the need doesn't justify. |
| off | Normal Claude Code. "stop ruminator" works too. |

## Commands

| Command | What it does |
|---|---|
| `/ruminator:review` | Reviews your changes, a branch or a commit: bugs, risks, missing tests, code that shouldn't exist. Works on any branch without checking it out. |
| `/ruminator:audit` | The same for the whole repo, ranked. |
| `/ruminator:requirements` | Which requirements are built and tested, which are missing or contradicted, and which are badly written. |
| `/ruminator:capture` | Adds, changes or drops requirements from a sentence, notes, an issue or a file; drafts them from the code; organizes or gathers them. |
| `/ruminator:debt` | Lists every `shortcut:` comment: what was simplified, its limit, when to revisit it. |
| `/ruminator:tour` | A 10-minute tour of the repo for someone new. |
| `/ruminator:convert` | Makes the repo a Ruminator repo in one commit (below). |
| `/ruminator:team` | Has Claude Code ask every teammate once to install Ruminator. |
| `/ruminator:help` | How to use Ruminator, and what it is doing in this repo right now. |

Reviews, audits, reports and the tour change nothing in your repo.

## Requirements in the repo

Requirements live as plain files in the repo, under `docs/requirements/`:
one file for a small project, one per feature for a bigger one. Each is one
testable sentence with an ID (`R12`). Ruminator finds the next free ID
across every branch and the whole history, so two people never take the
same one.

## Making a repo a Ruminator repo

The first session in an existing repo asks one question. On a yes (or when
you run `/ruminator:convert`), Ruminator:

1. gathers the requirement docs it finds into `docs/requirements/` with
   `git mv`, keeping their history and IDs; with none, it drafts them from
   the code, marked as drafts for you to confirm;
2. explains how team install works and asks (`/ruminator:team`);
3. commits all of it in one commit, on a new `ruminator-setup` branch when
   you are on the default branch. Your own uncommitted work stays out of it.

It never pushes. A repo whose setup is committed is never asked again, on
any machine.

## Teams

No accounts, tokens, CI or host APIs: only git. One person runs
`/ruminator:team` (or says yes during convert). It adds two entries to the
repo's `.claude/settings.json`; when a teammate pulls and opens the repo,
Claude Code asks them once to install Ruminator.

Commit these, and the whole team shares one graph's worth of reading:

| Path | What it is |
|---|---|
| `.abomasus/readings/` | Doc readings, so each doc is read once for the team. |
| `.graphifyrc` | Reads HTML as code, for free. |
| `.graphifyignore` | What a model reads: no licenses, changelogs or test inputs; images only in design and doc folders. |
| `docs/requirements/` | The requirements. |
| `.claude/settings.json` | Team install. |

The rest of `.abomasus/` stays on each machine; Ruminator sets up
`.gitignore` for that.

## Settings

In Claude Code's plugin settings:

| Setting | Values |
|---|---|
| `docsModel` | `claude` (default): docs are read by Claude Haiku on your own Claude plan. `ollama`: read by a local model. `off`: docs aren't read; code still is. |
| `ollamaModel` | The local model for `ollama`, already pulled. Default `qwen2.5-coder:7b`. |

**What it costs:** code costs nothing. With `claude`, the first read of a
small repo's docs is a few thousand tokens on your plan; after that only new
or changed docs are read, and docs a teammate already read cost nothing.
Nothing is sent anywhere else, and Ruminator never asks for or stores a
token or key.

## Customizing the bull

The bull is plain text in
[`hooks/band/sprite.ts`](hooks/band/sprite.ts): a color per letter, a
`still` frame and any number of `chew` frames, up to 32×16 pixels. Draw a
new one in [`tools/bull-editor.html`](tools/bull-editor.html) (open it in a
browser) and paste its output over that file.

## License

Apache-2.0, see [LICENSE](LICENSE). Ruminator includes and modifies
ponytail (MIT) and builds on graphify (Apache-2.0); see [NOTICE](NOTICE)
and [LICENSES/](LICENSES/).
