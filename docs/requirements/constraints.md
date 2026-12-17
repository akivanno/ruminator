# Constraints

Rules that hold for the whole plugin.

- R9 Fails safe: no graph, no `uv`, broken graphify → ponytail still works.
- R10 Windows first: needs Node and `uv`.
- R11 Replaces what is installed today: the ponytail plugin, the personal graphify skill (`~/.claude/skills/graphify`) and the graphify section of `~/.claude/CLAUDE.md`. Ruminator detects any of them at session start and says once which to remove; it never deletes them itself.
- R12 Licensing (checked 2026-12-15): ponytail is MIT (© 2026 DietrichGebert); graphify is Apache-2.0 with a NOTICE (© 2026 Safi Shamsi and contributors) and older parts under MIT (LICENSE-MIT). Ship `LICENSES/ponytail-MIT.txt`, `LICENSES/graphify-Apache-2.0.txt`, `LICENSES/graphify-MIT.txt`, and graphify's NOTICE text in Ruminator's NOTICE. Every file copied from graphify and changed gets a one-line "modified by Ruminator" note; JSON files (hooks.json, plugin.json), which cannot hold comments, are named in NOTICE instead. The graphify Python package is fetched from PyPI by `uvx` at runtime, not shipped. Do not use "graphify" or "ponytail" as Ruminator's brand (Apache §6 grants no trademark rights); "built on ponytail and graphify" is fine.
- R13 Upstream versions pinned; updates are deliberate.
- R14 Tested languages: JS/TS (incl. .tsx), Python, C#. Others may work, not promised.
- R20 Claude Code only: one `.claude-plugin/` manifest; no Codex/Cursor/Copilot/Gemini/OpenCode files.
- R21 Ruminator itself is Apache-2.0: `LICENSE` (Apache-2.0 text), `"license": "Apache-2.0"` in plugin.json, and a NOTICE that names Ruminator first, then carries graphify's NOTICE text and credits ponytail (MIT).
