# Always-on mode

The lazy-senior mode that runs in every session, and the skills it ships.

- R1 Always-on mode: SessionStart / SubagentStart / UserPromptSubmit hooks, levels lite/full/ultra. Switch with `/ruminator lite|full|ultra|off` (skill `ruminator:ruminator`); turn off with "stop ruminator" or "normal mode". State lives in `~/.claude/ruminator-modes/` and `~/.config/ruminator/`, separate from ponytail's.
- R2 `/ruminator:audit` (main) and `/ruminator:review`.
- R56 `/ruminator:help` shows one card: what runs by itself, the four modes, every command with one line on what it does, the settings, and a live block for the current repo (mode, graph state and age, docs model, requirement docs and next free ID, shortcut count, whether the repo has Ruminator for the team), read by `ruminator-graph.js --status` when the card opens. Changes nothing. (v0.2)
- R57 A band above the prompt (a hooks module in the plugin): the bull, the four modes (`off`, `lite`, `full`, `ultra`, the current one marked; a press runs `/ruminator <mode>`), one button per command (Review, Audit, Requirements, Capture, Debt, Tour, Help), and a `⋯` menu that shows "✓ Installed for team" when the repo's `.claude/settings.json` enables Ruminator, or an "Install for team" button that runs `/ruminator:team` (R30). The graph's state shows only while it is refreshing or reading docs, or after a failure. Collapsed or short of room, it is one line: the mode and the graph's state. Other plugins' bands draw below it. (v0.2)
- R58 The band's bull is 8-bit pixel art, 16 by 8 pixels: half blocks in the terminal, an SVG in the desktop app, VS Code and the mobile apps. It chews its cud while Claude is working, two frames about three times a second, and rests with its mouth shut otherwise. (v0.2)
