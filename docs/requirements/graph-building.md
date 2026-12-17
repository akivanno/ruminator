# Building the graph

How the code graph is built and kept current, with no commands to run.

- R3a Session start, background: `graphify update .` — code + Markdown structure, free, no LLM. Mid-session the graph is checked before use (R3f); there is no edit hook and no dirty flag.
- R3b Docs: `graphify extract .` with the model from the `docsModel` setting (R16), incremental (only new or changed docs reach the model). At session start always (so a doc read that failed or was stopped is retried); mid-session in the background only when HEAD or a doc-type file changed since the last read. A code edit never starts a doc read.
- R3c Loop guard: the extract process gets `RUMINATOR_CHILD=1`; graphify's `claude -p` children inherit it and every Ruminator hook exits at once when it is set.
- R3d One worker per repo at a time (lock in `.abomasus/.ruminator.lock`, taken over if its owner died or overran). Wall-clock caps: 10 min for the code refresh, 20 min for docs; the whole process tree is killed at the cap. graphify's `--token-budget` only sizes each batch, so the time cap is what bounds a run's cost; one line to Claude when a refresh's outcome is news: the first in a session, a new or changed failure, and the recovery after one; another clean refresh stays quiet (no line after every edit).
- R3e Video is out of scope.
- R3f Check before use: before every graphify MCP tool call (PreToolUse) and before audit, review and requirements (R26), Ruminator compares a fingerprint of the repo — HEAD, plus every changed or untracked file from `git status` with its save time and size, `.abomasus/` left out — with the one the code graph was last built from. If they differ, the code graph is refreshed first (free; up to 20 s before a tool call, then it continues in the background), so the answer matches the files on disk whoever changed them: Claude, an editor, a stash, a checkout, a pull or a rebase. Nothing changed: no graphify run, nothing said. Claude is told only when the graph cannot be current: a doc read holds it and files changed since, a refresh failed, or it is still being built.
- R19 Before the first graph build in a git repo, append `.abomasus/` to the repo's `.gitignore` (create it if missing) unless git already ignores it (`git check-ignore`). If files under `.abomasus/` are already tracked, the team commits the graph on purpose: leave `.gitignore` alone and say so once. Not a git repo: do nothing.
- R24 Graphify is a pinned dependency, not a fork: `uvx --from graphifyy[sql,mcp,ollama]==0.9.130` (the `ollama` extra is required for the Ollama backend) run by Ruminator's own scripts. Revisit only if a requirement here cannot be met by graphify's settings.
- R25 Graph folder is `.abomasus/` in the project root: Ruminator sets `GRAPHIFY_OUT=.abomasus` and `GRAPHIFY_NO_AUTO_REFRESH=1` for every graphify run, hook and the MCP server (without the second, graphify rewrites `~/.claude/skills/graphify` on every run).
- R29 A graph is only built inside a git repo (the folder `git rev-parse --show-toplevel` names); a session opened in a home or downloads folder never indexes it.

## Open questions
- Big-repo build time for the code graph and for a first doc extract. A first doc read of a docs-heavy repo has no cap other than 20 minutes; measure it before deciding whether to ask the user first.
