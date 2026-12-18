# Setup and settings

What happens after install, and the settings a user can change.

- R16 `docsModel`: `claude` (default, your Pro/Max plan via `claude -p`, run with `GRAPHIFY_CLAUDE_CLI_MODEL=haiku` and trimmed as in R55) | `ollama` (local) | `off`.
- R17 `ollamaModel`: default `qwen2.5-coder:7b`. Passed as `OLLAMA_MODEL`, plus `OLLAMA_API_KEY=local` to silence graphify's warning. Ollama address comes from graphify's existing `OLLAMA_HOST`. The model must already be pulled; if not, R18 applies.
- R18 Unknown value → treated as `off`, said once. Chosen model unavailable (Ollama not running, `claude` not found) → doc step skipped, said once; code graph still updates.
- R22 After `/plugin install`, the user never runs a graph, file or setup command. Defaults work with no settings touched. First session downloads graphify through `uvx` in the background (needs internet once).
- R23 Self-healing: a stale lock, half-written or corrupt graph is rebuilt automatically; each failure is reported once per session, never repeated every prompt.
- R61 The first session in an existing repo (at least one commit, mode not `off`, Ruminator's setup not yet committed) asks once, before Claude works on the request, whether to make it a Ruminator repo; asked once per repo and machine whatever the answer. A yes, or `/ruminator:convert` any time, does it all with no more questions than the parts need: requirement docs gathered into `docs/requirements/` (R54) or, when there are none, drafted from the code and marked as drafts. Before deciding there are none, convert opens every doc in `docs/` and the top folder whose title could hold required behaviour (the check sees only names, titles and ID lines), and gathers requirements without IDs, numbered with the next free IDs in their own words, from feature docs, specs and status pages that state rules; the team step (R30), explained and asked; then one commit, "Make this a Ruminator repo", of only Ruminator's paths (the user's own changes stay out), on a new `ruminator-setup` branch when on the default branch. Never pushed. A repo whose setup is committed is a Ruminator repo, so a teammate's fresh clone is not asked. (v0.2)
- R28 Hooks read settings from `CLAUDE_PLUGIN_OPTION_DOCSMODEL` / `CLAUDE_PLUGIN_OPTION_OLLAMAMODEL`. These are unset until the user changes a setting, so the script applies the defaults itself. Never put `${user_config.*}` in a shell-form hook command: Claude Code refuses to run it.

## Open questions
- Ollama: which local model actually works on this machine (likely a non-reasoning model that fits fully in VRAM). Until one is proven, `claude` stays the default.
