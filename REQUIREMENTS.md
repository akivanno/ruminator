# Ruminator — requirements (draft)

One Claude Code plugin: ponytail's always-on lazy-senior mode plus its audit/review,
fed by graphify's knowledge graph, which builds itself. The user runs no graphify commands.

## From ponytail
- R1 Always-on mode: SessionStart / SubagentStart / UserPromptSubmit hooks, levels lite/full/ultra. Switch with `/ruminator lite|full|ultra|off` (skill `ruminator:ruminator`); turn off with "stop ruminator" or "normal mode". State lives in `~/.claude/ruminator-modes/` and `~/.config/ruminator/`, separate from ponytail's.
- R2 `/ruminator:audit` (main) and `/ruminator:review`.

## From graphify, automatic
- R24 Graphify is a pinned dependency, not a fork: `uvx --from graphifyy[sql,mcp,ollama]==0.9.130` (the `ollama` extra is required for the Ollama backend) run by Ruminator's own scripts. Revisit only if a requirement here cannot be met by graphify's settings.
- R25 Graph folder is `.abomasus/` in the project root: Ruminator sets `GRAPHIFY_OUT=.abomasus` and `GRAPHIFY_NO_AUTO_REFRESH=1` for every graphify run, hook and the MCP server (without the second, graphify rewrites `~/.claude/skills/graphify` on every run).
- R3a Session start, background: `graphify update .` — code + Markdown structure, free, no LLM. Mid-session the graph is checked before use (R3f); there is no edit hook and no dirty flag.
- R3b Docs: `graphify extract .` with the model from the setting below, incremental (only new or changed docs reach the model). At session start always (so a doc read that failed or was stopped is retried); mid-session in the background only when HEAD or a doc-type file changed since the last read. A code edit never starts a doc read.
- R3c Loop guard: the extract process gets `RUMINATOR_CHILD=1`; graphify's `claude -p` children inherit it and every Ruminator hook exits at once when it is set.
- R3d One worker per repo at a time (lock in `.abomasus/.ruminator.lock`, taken over if its owner died or overran). Wall-clock caps: 10 min for the code refresh, 20 min for docs; the whole process tree is killed at the cap. graphify's `--token-budget` only sizes each batch, so the time cap is what bounds a run's cost; one line to Claude when a refresh's outcome is news: the first in a session, a new or changed failure, and the recovery after one; another clean refresh stays quiet (no line after every edit).
- R3f Check before use: before every graphify MCP tool call (PreToolUse) and before audit, review and requirements (R26), Ruminator compares a fingerprint of the repo — HEAD, plus every changed or untracked file from `git status` with its save time and size, `.abomasus/` left out — with the one the code graph was last built from. If they differ, the code graph is refreshed first (free; up to 20 s before a tool call, then it continues in the background), so the answer matches the files on disk whoever changed them: Claude, an editor, a stash, a checkout, a pull or a rebase. Nothing changed: no graphify run, nothing said. Claude is told only when the graph cannot be current: a doc read holds it and files changed since, a refresh failed, or it is still being built.
- R3g Doc readings are kept per repo, not per checkout: after every doc read, new cache entries are copied to `<git common dir>/ruminator/semantic/` (the git folder all worktrees share), and copied back before the next read. graphify deletes cached readings of docs that are not on the current branch; this copy keeps them, so switching branches and back, or opening a new worktree, never pays to read the same doc content twice. Never pruned (a `shortcut:` comment marks the limit).
- R3e Video is out of scope.
- R29 A graph is only built inside a git repo (the folder `git rev-parse --show-toplevel` names); a session opened in a home or downloads folder never indexes it.
- R4 PreToolUse nudges toward the graph + graphify MCP server, on Bash, PowerShell, Grep, Read and Glob (shell commands only when they read or search files).
- R27 Nudges point Claude to the MCP tools (`query_graph`, `get_neighbors`, `god_nodes`, `shortest_path`, `affected`), not the `graphify` CLI: in Claude's Bash `graphify` is either missing or lacks `GRAPHIFY_OUT`, so CLI advice would look in the wrong folder. Ruminator wraps `hook-guard` and rewrites its text.
- R5 Restate the graph after compaction.
- R19 Before the first graph build in a git repo, append `.abomasus/` to the repo's `.gitignore` (create it if missing) unless git already ignores it (`git check-ignore`). If files under `.abomasus/` are already tracked, the team commits the graph on purpose: leave `.gitignore` alone and say so once. Not a git repo: do nothing.

## Team (v0.2) — plug and play
Just git: no CI, no host API (GitHub, GitLab, Bitbucket, a bare server all work), no secrets, no tokens. Teammates do nothing beyond Claude Code's own one-time "install this plugin?" prompt. One person per repo runs one command once.
- R30 `/ruminator:team`, run once per repo by one person: writes `.claude/settings.json` (Ruminator's marketplace, plugin enabled, the team's `docsModel`) on a new branch and shows the diff, then asks once before pushing the first shared graph (R31). The person commits and merges the settings change; Ruminator never pushes code branches.
- R31 Shared graph, built by whoever is first: the shared graph lives on its own branch `ruminator-graph`: one commit, no history, never merged, so the graph never lands in the main code. Its existence on the remote is the team's opt-in. After a refresh, a laptop's worker pushes its graph there only when all hold: HEAD equals the remote default branch, no uncommitted changes to tracked files, and its source commit is newer than the one recorded on `ruminator-graph`. Uses `git push --force-with-lease`, so two teammates racing cannot overwrite a newer graph; the loser just keeps its local graph. Push runs in the background with the user's normal git access and `GIT_TERMINAL_PROMPT=0`: if it would need a password prompt or is refused, it is skipped and reported once.
- R32 On each laptop, at session start: if `origin/ruminator-graph` is newer than the local graph, fetch it (`git fetch --depth 1`), unpack it into `.abomasus/` minus machine-specific files (the download adds to the doc cache and the R3g store, never replaces them, so a feature branch's own doc readings survive), then refresh only what changed locally: code for free; docs only if git says they changed since the graph's commit. No such branch: today's local behaviour.
- R33 Review any branch without checking it out: `/ruminator:review <branch>` diffs it against the default branch (`git diff origin/main...origin/<branch>`) and uses the shared graph for callers and the areas it touches. No comment is posted on the PR (that needs a host API); the user pastes the report if they want.
- R34 No secrets anywhere. Doc reading is billed to the plan of the teammate whose laptop reads them first; everyone else downloads the result.
- R35 `/ruminator:debt`: ponytail's debt-ledger skill, renamed. Lists every `shortcut:` (and older `ponytail:`) comment with file, line and its stated limit. Read-only, no setup.
- R36 `/ruminator:tour`: onboarding for a new teammate, readable in about 10 minutes. Refreshes the graph first (like R26), then from `graph_stats`, `god_nodes`, the graph's communities and the doc nodes: what the repo does, its main areas and what each is for, the entry points, the 5 most connected parts (where a mistake reaches the most code), where to start for common changes, and a one-line summary of the shortcut debt (R35). Read-only, plain English like audit.

## Zero manual steps
- R22 After `/plugin install`, the user never runs a graph, file or setup command. Defaults work with no settings touched. First session downloads graphify through `uvx` in the background (needs internet once).
- R23 Self-healing: a stale lock, half-written or corrupt graph is rebuilt automatically; each failure is reported once per session, never repeated every prompt.
- R26 `/ruminator:audit` and `/ruminator:review` refresh the code graph first (free) and wait for it (up to 90 s, then the refresh continues in the background), so an occasional audit never reads a stale graph. If docs are being read in the background, they use what is ready and say so.

## Setting (editable in the plugin's settings)
- R16 `docsModel`: `claude` (default, your Pro/Max plan via `claude -p`, run with `GRAPHIFY_CLAUDE_CLI_MODEL=haiku`) | `ollama` (local) | `off`.
- R17 `ollamaModel`: default `qwen2.5-coder:7b`. Passed as `OLLAMA_MODEL`, plus `OLLAMA_API_KEY=local` to silence graphify's warning. Ollama address comes from graphify's existing `OLLAMA_HOST`. The model must already be pulled; if not, R18 applies.
- R28 Hooks read settings from `CLAUDE_PLUGIN_OPTION_DOCSMODEL` / `CLAUDE_PLUGIN_OPTION_OLLAMAMODEL`. These are unset until the user changes a setting, so the script applies the defaults itself. Never put `${user_config.*}` in a shell-form hook command: Claude Code refuses to run it.
- R18 Unknown value → treated as `off`, said once. Chosen model unavailable (Ollama not running, `claude` not found) → doc step skipped, said once; code graph still updates.

## The combination
- R6 Audit: most-connected parts decide where to go deep; callers check for disagreeing callers; report lists unread parts of the graph.
- R7 Review: callers and tests of each changed function come from the graph. With nothing named: uncommitted changes; if none and on a feature branch, the whole branch since it left the default branch; otherwise the last commit. It says which in its first line. A branch that is not checked out is reviewed in place with `git diff`, without switching to it.
- R8 Ponytail's "Before you write" asks the graph first when one exists.
- R15 Callers are cross-checked with text search (graph matches by name, misses DI / duck typing / dynamic calls). The skills do this with Claude's Grep tool: graphify's own rg cross-check is skipped when ripgrep is not on PATH (it is not on this machine).

## Requirements in the repo (v0.1)
Requirements live in files in the repo. Everything is read from the files when it runs: no stored index, nothing to go stale.
- R37 Requirement docs are found without setup: by name (`REQUIREMENTS*`, `SPEC*`, `PRD*`, `docs/requirements/`, `adr/`, `adrs/`) or by content (at least 3 lines starting with an ID such as `R12`, `R3a`, `REQ-12`, `FR-3`, `US-4`). Docs without IDs are still read, but every link from them is a guess; Ruminator offers once to number them and edits the doc only on a yes.
- R38 `/ruminator:requirements`: coverage report. Refreshes the code graph first (R26). Each requirement gets one status: implemented and tested, implemented without a test, partly implemented, not found, or contradicted by the code. Each link says whether it is sure (the ID appears in code, a test name or comment, or a commit message) or a guess (matched by meaning through the graph and reading). Also lists code no requirement asks for. Plain English, like audit; read-only.
- R39 Review checks requirements when the repo has requirement docs: which requirements the change touches (sure: IDs in the diff, the touched tests or the commit messages; likely: by meaning), and findings when the change breaks one or implements only part of it.
- R40 ID habit, in always-on mode: when Claude works on a numbered requirement, it puts the ID in the test name or a comment on the test (following the repo's test style) and in the commit message, e.g. "Follow branch switches (R3f)". Never invents IDs; no ID comments sprinkled through production code.
- Later: coverage summary in audit, drift checks both ways, quality check of the requirements themselves.

## Constraints
- R9 Fails safe: no graph, no `uv`, broken graphify → ponytail still works.
- R10 Windows first: needs Node and `uv`.
- R11 Replaces what is installed today: the ponytail plugin, the personal graphify skill (`~/.claude/skills/graphify`) and the graphify section of `~/.claude/CLAUDE.md`. Ruminator detects any of them at session start and says once which to remove; it never deletes them itself.
- R21 Ruminator itself is Apache-2.0: `LICENSE` (Apache-2.0 text), `"license": "Apache-2.0"` in plugin.json, and a NOTICE that names Ruminator first, then carries graphify's NOTICE text and credits ponytail (MIT).
- R12 Licensing (checked 2026-12-15): ponytail is MIT (© 2026 DietrichGebert); graphify is Apache-2.0 with a NOTICE (© 2026 Safi Shamsi and contributors) and older parts under MIT (LICENSE-MIT). Ship `LICENSES/ponytail-MIT.txt`, `LICENSES/graphify-Apache-2.0.txt`, `LICENSES/graphify-MIT.txt`, and graphify's NOTICE text in Ruminator's NOTICE. Every file copied from graphify and changed gets a one-line "modified by Ruminator" note; JSON files (hooks.json, plugin.json), which cannot hold comments, are named in NOTICE instead. The graphify Python package is fetched from PyPI by `uvx` at runtime, not shipped. Do not use "graphify" or "ponytail" as Ruminator's brand (Apache §6 grants no trademark rights); "built on ponytail and graphify" is fine.
- R13 Upstream versions pinned; updates are deliberate.
- R20 Claude Code only: one `.claude-plugin/` manifest; no Codex/Cursor/Copilot/Gemini/OpenCode files.
- R14 Tested languages: JS/TS (incl. .tsx), Python, C#. Others may work, not promised.

## Dropped
ponytail gain/help/task-to-pr (debt returns in v0.2, R35), benchmarks, other-editor ports, status line badge (and its setup nudge in the SessionStart hook), task board / webhook band (`claude-band.json`, `hooks/band/`, all `userConfig` fields); graphify's 836-line skill, HTML/Obsidian exports.

## Verified (2026-12-15, graphify 0.9.130, Claude Code 2.1.347, Windows 11)
Sample repo: JS, TS, TSX, Python, C#, one .md, one .txt.
- First build from nothing: `graphify update .` made `.abomasus/` in ~5 s (11 s including first `uvx` download). Calls, imports, C# interface dispatch and Markdown→code links all present. Big-repo timing still unmeasured.
- `GRAPHIFY_OUT=.abomasus` honored by update, extract, hook-guard (search, read, compact) and the MCP server. No `graphify-out/` appeared. Without the variable, hook-guard stays silent, so it must always be set.
- `extract --backend claude-cli` works headless: 2 docs in 21 s, ~49k input tokens for one chunk, billed to the plan. graphify's own prompt is only ~1k tokens; the rest is the overhead of each `claude -p` session (Claude Code's system prompt, tools, CLAUDE.md, other plugins' start-up context), paid once per chunk of up to ~15 files.
- `extract --backend ollama` needs the `ollama` extra. With it, the only suitable local model installed (`qwen3.5-rana`, 9B reasoning model, only ~4 of 6.8 GB fit in VRAM, 19.5k context) did not finish one 3-line doc in 25+ min; stopped. The prompt is small (~1k tokens + the doc), so the likely cause is the reasoning model split between GPU and CPU. The default `qwen2.5-coder:7b` is not installed here.
- Switching backend reuses the cache: unchanged docs are not re-read; only changed docs go to the new model.
- Step 3 build (2026-12-15): first session on a fresh copy of the sample repo added `.abomasus/` to `.gitignore`, the detached worker outlived the session and finished in 35 s (34 nodes, code + docs). The first doc read cost ~106k Haiku input tokens of plan usage for this 8-file repo. A refresh with nothing changed takes ~4 s and no tokens. A damaged graph.json is deleted and rebuilt, with one full doc re-read (graphify's `update --force` skips a damaged file).
- Step 4 build (2026-12-15): `hooks/ruminator-guard.js` wraps `graphify hook-guard` and rewrites its text for the MCP tools. A hinted call costs ~0.6 s; Bash commands that do not read or search files, folders without a graph, and agents past graphify's 5-hint cap cost ~0.1 s (node only, no graphify). In a real session Claude saw the Ruminator hint on Grep and called `mcp__plugin_ruminator_graphify__get_neighbors` successfully.
- Step 5 build (2026-12-16): audit and review start with `node "${CLAUDE_PLUGIN_ROOT}/hooks/ruminator-graph.js" --sync`, run automatically when the skill loads (skill `!` command, approved for that one exact command only via `allowed-tools`). It refreshes the code graph and waits up to 90 s, never for doc reading, and prints one line on the graph's state. In real sessions on the sample repo, the audit used `graph_stats` and `god_nodes`, the review used `affected`, and both confirmed callers with Grep; the review read 2 files instead of the whole repo.
- Branches (2026-12-16): on a fresh clone, a commit on a new branch (rename `apply_tax` → `add_tax`) was noticed on the next prompt and the graph had `add_tax` 9 s later; the prompt hook stayed under a second. A second git worktree of the same repo read 0 docs (21 s first build instead of 52 s). The first worktree did re-read both docs, because the main checkout's files had been written with LF and git checks them out with CRLF here: same line-ending issue as below, only between a checkout and hand-made files. Review on a clean feature branch reviewed the whole branch against `master` and said so.
- Check before use (2026-12-16, replaces the edit hook, dirty flag and prompt-time branch check above): driving the real hook on the sample repo — nothing changed: 0.2 s, silent; an editor save adding a function: in the graph before the tool ran; `git stash`: gone; `git checkout master`: master's code; back plus `stash pop`: both again (2.5–8 s each, partly waiting on the background doc worker). In a real `claude -p` session a function saved seconds before was found by `get_node`. With a doc read holding the lock and files changed since, the PreToolUse line reached Claude and it repeated the warning; the next check after the read caught up silently.
- Settings: a saved value reaches hooks as `CLAUDE_PLUGIN_OPTION_DOCSMODEL`; `${user_config.*}` in shell-form commands is rejected.

## To verify for v0.2 (team)
- Line endings: graphify hashes raw file bytes, so a Windows checkout (CRLF) misses a doc cache built on a Mac or Linux (LF). R32's "docs only if git says they changed" is meant to avoid re-reading; confirm it works.
- `.abomasus/` holds machine paths (`.graphify_root`, `.graphify_build_state.json`): confirm they can be dropped or rewritten after download.
- `.claude/settings.json` with `extraKnownMarketplaces` + `enabledPlugins` prompts teammates to install, and how often.
- A laptop can push `ruminator-graph` under typical branch protection (rules on `*` would block it), and `--force-with-lease` handles two teammates pushing at once.
- A background push never hangs on a credential prompt (SSH keys with a passphrase, Git Credential Manager pop-ups on Windows).
- The line-ending check also covers the shared graph built on one teammate's Windows laptop and used on another's Mac.

## Still open
- Big-repo build time for the code graph and for a first doc extract.
- Ollama: which local model actually works on this machine (likely a non-reasoning model that fits fully in VRAM). Until one is proven, `claude` stays the default.
- Whether the per-chunk `claude -p` overhead (~48k tokens) can be cut, e.g. by giving graphify's child sessions fewer plugins and no CLAUDE.md.
