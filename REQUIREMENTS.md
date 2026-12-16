# Ruminator — requirements (draft)

One Claude Code plugin: ponytail's always-on lazy-senior mode plus its audit/review,
fed by graphify's knowledge graph, which builds itself. The user runs no graphify commands.

## From ponytail
- R1 Always-on mode: SessionStart / SubagentStart / UserPromptSubmit hooks, levels lite/full/ultra. Switch with `/ruminator lite|full|ultra|off` (skill `ruminator:ruminator`); turn off with "stop ruminator" or "normal mode". State lives in `~/.claude/ruminator-modes/` and `~/.config/ruminator/`, separate from ponytail's.
- R2 `/ruminator:audit` (main) and `/ruminator:review`.

## From graphify, automatic
- R24 Graphify is a pinned dependency, not a fork: `uvx --from graphifyy[sql,mcp,ollama]==0.9.130` (the `ollama` extra is required for the Ollama backend) run by Ruminator's own scripts. Revisit only if a requirement here cannot be met by graphify's settings.
- R25 Graph folder is `.abomasus/` in the project root: Ruminator sets `GRAPHIFY_OUT=.abomasus` and `GRAPHIFY_NO_AUTO_REFRESH=1` for every graphify run, hook and the MCP server (without the second, graphify rewrites `~/.claude/skills/graphify` on every run).
- R3a Session start, background: `graphify update .` — code + Markdown structure, free, no LLM. Also after every Edit/Write/MultiEdit/NotebookEdit inside the repo (PostToolUse marks `.abomasus/.ruminator-dirty`; the worker repeats, up to 3 passes, while new edits arrive) and when graphify's hint reports the graph stale.
- R3b Session start, background, only if docs/PDFs/images changed: `graphify extract .` with the model from the setting below.
- R3c Loop guard: the extract process gets `RUMINATOR_CHILD=1`; graphify's `claude -p` children inherit it and every Ruminator hook exits at once when it is set.
- R3d One worker per repo at a time (lock in `.abomasus/.ruminator.lock`, taken over if its owner died or overran). Wall-clock caps: 10 min for the code refresh, 20 min for docs; the whole process tree is killed at the cap. graphify's `--token-budget` only sizes each batch, so the time cap is what bounds a run's cost; one line to Claude when a new graph is ready.
- R3e Video is out of scope.
- R29 A graph is only built inside a git repo (the folder `git rev-parse --show-toplevel` names); a session opened in a home or downloads folder never indexes it.
- R4 PreToolUse nudges toward the graph + graphify MCP server, on Bash, PowerShell, Grep, Read and Glob (shell commands only when they read or search files).
- R27 Nudges point Claude to the MCP tools (`query_graph`, `get_neighbors`, `god_nodes`, `shortest_path`, `affected`), not the `graphify` CLI: in Claude's Bash `graphify` is either missing or lacks `GRAPHIFY_OUT`, so CLI advice would look in the wrong folder. Ruminator wraps `hook-guard` and rewrites its text.
- R5 Restate the graph after compaction.
- R19 Before the first graph build in a git repo, append `.abomasus/` to the repo's `.gitignore` (create it if missing) unless git already ignores it (`git check-ignore`). If files under `.abomasus/` are already tracked, the team commits the graph on purpose: leave `.gitignore` alone and say so once. Not a git repo: do nothing.

## Zero manual steps
- R22 After `/plugin install`, the user never runs a graph, file or setup command. Defaults work with no settings touched. First session downloads graphify through `uvx` in the background (needs internet once).
- R23 Self-healing: a stale lock, half-written or corrupt graph is rebuilt automatically; each failure is reported once per session, never repeated every prompt.
- R26 `/ruminator:audit` and `/ruminator:review` refresh the code graph first (free) and wait for it, so an occasional audit never reads a stale graph. If docs are being read in the background, they use what is ready and say so.

## Setting (editable in the plugin's settings)
- R16 `docsModel`: `claude` (default, your Pro/Max plan via `claude -p`, run with `GRAPHIFY_CLAUDE_CLI_MODEL=haiku`) | `ollama` (local) | `off`.
- R17 `ollamaModel`: default `qwen2.5-coder:7b`. Passed as `OLLAMA_MODEL`, plus `OLLAMA_API_KEY=local` to silence graphify's warning. Ollama address comes from graphify's existing `OLLAMA_HOST`. The model must already be pulled; if not, R18 applies.
- R28 Hooks read settings from `CLAUDE_PLUGIN_OPTION_DOCSMODEL` / `CLAUDE_PLUGIN_OPTION_OLLAMAMODEL`. These are unset until the user changes a setting, so the script applies the defaults itself. Never put `${user_config.*}` in a shell-form hook command: Claude Code refuses to run it.
- R18 Unknown value → treated as `off`, said once. Chosen model unavailable (Ollama not running, `claude` not found) → doc step skipped, said once; code graph still updates.

## The combination
- R6 Audit: most-connected parts decide where to go deep; callers check for disagreeing callers; report lists unread parts of the graph.
- R7 Review: callers and tests of each changed function come from the graph.
- R8 Ponytail's "Before you write" asks the graph first when one exists.
- R15 Callers are cross-checked with text search (graph matches by name, misses DI / duck typing / dynamic calls). The skills do this with Claude's Grep tool: graphify's own rg cross-check is skipped when ripgrep is not on PATH (it is not on this machine).

## Constraints
- R9 Fails safe: no graph, no `uv`, broken graphify → ponytail still works.
- R10 Windows first: needs Node and `uv`.
- R11 Replaces what is installed today: the ponytail plugin, the personal graphify skill (`~/.claude/skills/graphify`) and the graphify section of `~/.claude/CLAUDE.md`. Ruminator detects any of them at session start and says once which to remove; it never deletes them itself.
- R21 Ruminator itself is Apache-2.0: `LICENSE` (Apache-2.0 text), `"license": "Apache-2.0"` in plugin.json, and a NOTICE that names Ruminator first, then carries graphify's NOTICE text and credits ponytail (MIT).
- R12 Licensing (checked 2026-12-15): ponytail is MIT (© 2026 DietrichGebert); graphify is Apache-2.0 with a NOTICE (© 2026 Safi Shamsi and contributors) and older parts under MIT (LICENSE-MIT). Ship `LICENSES/ponytail-MIT.txt`, `LICENSES/graphify-Apache-2.0.txt`, `LICENSES/graphify-MIT.txt`, and graphify's NOTICE text in Ruminator's NOTICE. Every file copied from graphify and changed (hooks.json, adapted skill/always-on text) gets a one-line "modified by Ruminator" note. The graphify Python package is fetched from PyPI by `uvx` at runtime, not shipped. Do not use "graphify" or "ponytail" as Ruminator's brand (Apache §6 grants no trademark rights); "built on ponytail and graphify" is fine.
- R13 Upstream versions pinned; updates are deliberate.
- R20 Claude Code only: one `.claude-plugin/` manifest; no Codex/Cursor/Copilot/Gemini/OpenCode files.
- R14 Tested languages: JS/TS (incl. .tsx), Python, C#. Others may work, not promised.

## Dropped
ponytail debt/gain/help/task-to-pr, benchmarks, other-editor ports, status line badge (and its setup nudge in the SessionStart hook), task board / webhook band (`claude-band.json`, `hooks/band/`, all `userConfig` fields); graphify's 836-line skill, HTML/Obsidian exports.

## Verified (2026-12-15, graphify 0.9.130, Claude Code 2.1.347, Windows 11)
Sample repo: JS, TS, TSX, Python, C#, one .md, one .txt.
- First build from nothing: `graphify update .` made `.abomasus/` in ~5 s (11 s including first `uvx` download). Calls, imports, C# interface dispatch and Markdown→code links all present. Big-repo timing still unmeasured.
- `GRAPHIFY_OUT=.abomasus` honored by update, extract, hook-guard (search, read, compact) and the MCP server. No `graphify-out/` appeared. Without the variable, hook-guard stays silent, so it must always be set.
- `extract --backend claude-cli` works headless: 2 docs in 21 s, ~49k input tokens for one chunk, billed to the plan. graphify's own prompt is only ~1k tokens; the rest is the overhead of each `claude -p` session (Claude Code's system prompt, tools, CLAUDE.md, other plugins' start-up context), paid once per chunk of up to ~15 files.
- `extract --backend ollama` needs the `ollama` extra. With it, the only suitable local model installed (`qwen3.5-rana`, 9B reasoning model, only ~4 of 6.8 GB fit in VRAM, 19.5k context) did not finish one 3-line doc in 25+ min; stopped. The prompt is small (~1k tokens + the doc), so the likely cause is the reasoning model split between GPU and CPU. The default `qwen2.5-coder:7b` is not installed here.
- Switching backend reuses the cache: unchanged docs are not re-read; only changed docs go to the new model.
- Step 3 build (2026-12-15): first session on a fresh copy of the sample repo added `.abomasus/` to `.gitignore`, the detached worker outlived the session and finished in 35 s (34 nodes, code + docs). The first doc read cost ~106k Haiku input tokens of plan usage for this 8-file repo. A refresh with nothing changed takes ~4 s and no tokens. A damaged graph.json is deleted and rebuilt, with one full doc re-read (graphify's `update --force` skips a damaged file).
- Step 4 build (2026-12-15): `hooks/ruminator-guard.js` wraps `graphify hook-guard` and rewrites its text for the MCP tools. A hinted call costs ~0.6 s; Bash commands that do not read or search files, folders without a graph, and agents past graphify's 5-hint cap cost ~0.1 s (node only, no graphify). In a real session Claude saw the Ruminator hint on Grep and called `mcp__plugin_ruminator_graphify__get_neighbors` successfully.
- Settings: a saved value reaches hooks as `CLAUDE_PLUGIN_OPTION_DOCSMODEL`; `${user_config.*}` in shell-form commands is rejected.

## Still open
- Big-repo build time for the code graph and for a first doc extract.
- Ollama: which local model actually works on this machine (likely a non-reasoning model that fits fully in VRAM). Until one is proven, `claude` stays the default.
- Whether the per-chunk `claude -p` overhead (~48k tokens) can be cut, e.g. by giving graphify's child sessions fewer plugins and no CLAUDE.md.
