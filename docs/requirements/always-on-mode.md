# Always-on mode

The lazy-senior mode that runs in every session, and the skills it ships.

- R1 Always-on mode: SessionStart / SubagentStart / UserPromptSubmit hooks, levels lite/full/ultra. Switch with `/ruminator lite|full|ultra|off` (skill `ruminator:ruminator`); turn off with "stop ruminator" or "normal mode". State lives in `~/.claude/ruminator-modes/` and `~/.config/ruminator/`, separate from ponytail's.
- R2 `/ruminator:audit` (main) and `/ruminator:review`.
