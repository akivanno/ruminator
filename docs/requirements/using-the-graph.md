# Using the graph

How Claude, audit and review use the graph.

- R4 PreToolUse nudges toward the graph + graphify MCP server, on Bash, PowerShell, Grep, Read and Glob (shell commands only when they read or search files).
- R5 Restate the graph after compaction.
- R6 Audit: most-connected parts decide where to go deep; callers check for disagreeing callers; report lists unread parts of the graph.
- R7 Review: callers and tests of each changed function come from the graph. With nothing named: uncommitted changes; if none and on a feature branch, the whole branch since it left the default branch; otherwise the last commit. It says which in its first line. A branch that is not checked out is reviewed in place with `git diff`, without switching to it.
- R8 Ponytail's "Before you write" asks the graph first when one exists.
- R15 Callers are cross-checked with text search (graph matches by name, misses DI / duck typing / dynamic calls). The skills do this with Claude's Grep tool: graphify's own rg cross-check is skipped when ripgrep is not on PATH (it is not on this machine).
- R26 `/ruminator:audit` and `/ruminator:review` refresh the code graph first (free) and wait for it (up to 90 s, then the refresh continues in the background), so an occasional audit never reads a stale graph. If docs are being read in the background, they use what is ready and say so.
- R27 Nudges point Claude to the MCP tools (`query_graph`, `get_neighbors`, `god_nodes`, `shortest_path`, `affected`), not the `graphify` CLI: in Claude's Bash `graphify` is either missing or lacks `GRAPHIFY_OUT`, so CLI advice would look in the wrong folder. Ruminator wraps `hook-guard` and rewrites its text.
