# Team

Just git: no CI, no host API (GitHub, GitLab, Bitbucket, a bare server all work), no secrets, no tokens. Teammates do nothing beyond Claude Code's own one-time "install this plugin?" prompt. One person per repo runs one command once.

- R30 `/ruminator:team`, run once per repo by one person (or as part of R61): explains how it works and asks, then merges into the repo's `.claude/settings.json` the marketplace this Ruminator was installed from (`extraKnownMarketplaces`) and `enabledPlugins["ruminator@<marketplace>"]`, keeping everything else in the file and never overwriting one that is not JSON, and shows the diff. Only a marketplace teammates can reach (GitHub, git, URL): Ruminator loaded from a folder or a local marketplace says why it cannot. Committed on a new branch when on the default branch; never pushed. (v0.2)
- R33 Review any branch without checking it out: `/ruminator:review <branch>` diffs it against the default branch (`git diff origin/main...origin/<branch>`) and uses the graph for callers and the areas it touches. No comment is posted on the PR (that needs a host API); the user pastes the report if they want. (v0.2)
- R34 No secrets anywhere. Doc reading is billed to the plan of the teammate whose laptop reads a doc first; everyone else gets the reading through git (R31). (v0.2)
- R35 `/ruminator:debt`: ponytail's debt-ledger skill, renamed. Lists every `shortcut:` (and older `ponytail:`) comment with file, line, its stated limit and its trigger, and tags a marker with no trigger. Read-only, no setup; written to a file only when the user asks. (v0.2)
- R36 `/ruminator:tour`: onboarding for a new teammate, readable in about 10 minutes (under about 700 words). Refreshes the graph first (like R26), then from graphify's `GRAPH_REPORT.md` (size, god nodes, communities), the MCP tools and the docs, checking every claim against the code: what the repo does, its main areas and what each is for, the entry points, the 5 most connected parts (where a mistake reaches the most code), where to start for common changes, and a one-line summary of the shortcut debt (R35). Read-only, plain English like audit. (v0.2)

## Open questions
- To verify (team, v0.2): `.claude/settings.json` with `extraKnownMarketplaces` + `enabledPlugins` prompts teammates to install, and how often; needs Ruminator installed from a real marketplace.
- Can the team's `docsModel` be set in the repo's settings? Until known, each teammate keeps their own.
