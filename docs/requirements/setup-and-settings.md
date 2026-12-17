# Setup and settings

What happens after install, and the settings a user can change.

- R16 `docsModel`: `claude` (default, your Pro/Max plan via `claude -p`, run with `GRAPHIFY_CLAUDE_CLI_MODEL=haiku` and trimmed as in R55) | `ollama` (local) | `off`.
- R17 `ollamaModel`: default `qwen2.5-coder:7b`. Passed as `OLLAMA_MODEL`, plus `OLLAMA_API_KEY=local` to silence graphify's warning. Ollama address comes from graphify's existing `OLLAMA_HOST`. The model must already be pulled; if not, R18 applies.
- R18 Unknown value → treated as `off`, said once. Chosen model unavailable (Ollama not running, `claude` not found) → doc step skipped, said once; code graph still updates.
- R22 After `/plugin install`, the user never runs a graph, file or setup command. Defaults work with no settings touched. First session downloads graphify through `uvx` in the background (needs internet once).
- R23 Self-healing: a stale lock, half-written or corrupt graph is rebuilt automatically; each failure is reported once per session, never repeated every prompt.
- R28 Hooks read settings from `CLAUDE_PLUGIN_OPTION_DOCSMODEL` / `CLAUDE_PLUGIN_OPTION_OLLAMAMODEL`. These are unset until the user changes a setting, so the script applies the defaults itself. Never put `${user_config.*}` in a shell-form hook command: Claude Code refuses to run it.

## Open questions
- Ollama: which local model actually works on this machine (likely a non-reasoning model that fits fully in VRAM). Until one is proven, `claude` stays the default.
