---
name: requirements
description: >
  Requirements coverage report: for every requirement in the repo's requirement
  docs, is it implemented, tested, partly done, missing or contradicted by the
  code, which code no requirement asks for, and which requirements are badly
  written. Each link says if it is sure or a guess. Report first, then offers
  to write the missing tests. Use for "which requirements are done",
  "requirements coverage", "trace the requirements", "what is missing from the
  spec", "are our requirements any good", /ruminator:requirements.
allowed-tools: Bash(node "${CLAUDE_PLUGIN_ROOT}/hooks/ruminator-graph.js" --sync)
---

Check the code against the repo's own requirements, like the senior developer
who must sign off that the spec is met. This is a report the user asked for,
so give it in full.

## 0. Graph

!`node "${CLAUDE_PLUGIN_ROOT}/hooks/ruminator-graph.js" --sync`

When the line above says the code is current, use the graphify MCP tools
(`mcp__plugin_ruminator_graphify__*`) to find code by meaning: `query_graph`
with the requirement's words, then `get_neighbors` and `affected` on what it
finds. With no graph, use Grep and Read.

## 1. Find the requirements

- Check what the user names: a file, a section, or some IDs. Nothing named:
  every requirement doc in the repo.
- No requirement docs at all: say so in one line and offer
  `/ruminator:capture` to draft one from the code. Stop there.
- Requirement docs: files named `REQUIREMENTS*`, `SPEC*`, `PRD*`, anything in
  `docs/requirements/`, `adr/` or `adrs/`, and any doc with at least 3 lines
  that start with an ID such as `R12`, `R3a`, `REQ-12`, `FR-3`, `US-4`.
  Skip generated and vendored folders.
- One requirement per ID. Keep its exact text; a requirement can have several
  conditions, and each one counts.
- No IDs in a doc: treat each "must", "shall" or user story as a requirement,
  name it by doc and line, and say once at the end that numbering them would
  make the links exact. Offer to number them; never edit the doc unasked.
- Notes marked as later, dropped, out of scope or still open are not
  requirements to check. List them only in the summary count.

## 2. Link each requirement to code and tests

- **Sure link:** the ID appears in code, a test name, a comment on a test, or
  a commit message. Find them with Grep for each ID as a whole word, and with
  `git log --oneline --grep` for commits. An ID like `R1` must not match `R12`.
- **Guess:** matched by meaning: the graph's `query_graph`, then reading the
  code it finds. Read the code before calling a requirement implemented; a
  matching name is not enough.
- A test counts only if it would fail when the requirement breaks.

## 3. Status

Give each requirement one status:
- **Done:** implemented, and a test checks it.
- **No test:** implemented, nothing fails if it breaks.
- **Partly:** some conditions are met, others are not. Name the missing one.
- **Missing:** no code does it.
- **Contradicted:** the code does something the requirement rules out. This
  is the most important status: give the concrete case.
- **Can't tell:** needs running, a real environment or a person to judge
  (timing, looks, a manual step). Say what would settle it.

Every status other than Done needs a concrete reason: the file and line, or
what you searched for and did not find.

## 4. Quality of the requirements

Check every requirement's own text, whatever its status:
- **Can't be tested:** nothing decides pass or fail. Vague words such as fast,
  easy, simple, robust, user-friendly, as needed, appropriate, etc.; a number
  that is missing (how fast, how many, how long).
- **Several things:** independent behaviours in one requirement. Split it, so
  each part can be done and tested on its own.
- **Unclear:** "should" or "may" where "must" is meant, a term the docs never
  define, or two readings that lead to different code.
- **Duplicate or conflicting:** two requirements that say the same, or that
  cannot both hold. Name both IDs.

Then the doc as a whole, one line under `Requirement quality:` when it is hard
to find things in: sections by date or version instead of area, IDs out of
order, requirements mixed with notes or results, requirements spread over
several places outside `docs/requirements/`, or one doc over about 40
requirements across several features. Offer `/ruminator:capture` to
organize or gather them.

Each problem needs the words that cause it and a rewrite: one sentence a test
can check, keeping the requirement's intent. When the intent itself is
unclear, ask the question instead of guessing a rewrite.

## 5. Output

Very simple English: short sentences, everyday words. The reader may never
have seen this code.

Start with `Requirements checked:` one line: which docs, how many
requirements, how many sure links and how many guesses.

Then the requirements that need work, most important first, numbered so the
user can say "fix 2 and 5":
1. Contradicted, 2. Missing, 3. Partly, 4. No test, 5. Can't tell.
Each one:

2. **R12: refunds reverse the tax** (Missing)
   - **Requirement:** a refund gives back the tax charged on the original order.
   - **Found:** no refund code. `py/billing.py` only charges. Searched for
     `R12`, "refund", "reverse".
   - **Fix:** the smallest change that meets it, or "decide first: …" when the
     requirement is unclear.

Then `Requirement quality:` the badly written ones, worst first (conflicts,
then can't be tested, several things, unclear), at most 10, numbered on from
the list above:

7. **R9: the graph refreshes quickly** (Can't be tested)
   - **Problem:** "quickly" sets no limit.
   - **Rewrite:** "R9 A graph question waits at most 20 s for a refresh."

Then a compact table of the Done requirements: ID, where (`file:line`), test,
and `sure` or `guess`.

Then `Not asked for:` code with no requirement behind it, at most 10 items,
largest first, one line each. Leave out glue (setup, config, helpers that
serve a requirement). Not a finding by itself: the user decides.

End with:
- `Verdict:` one line: how much of the spec is met, and what to fix first.
- `Make links sure:` when most links are guesses, one line: put the ID in the
  test name or the commit message when working on a requirement.
- `Not checked:` what you could not read or could not judge.

Nothing to fix: `Requirements checked:`, then `All met.` and the Done table.

The report changes no code and no docs.

## 6. Offer the missing tests

When some requirements are No test, or Done only through guesses, end with
one question: write the missing tests? Write nothing unless the user says yes.
On a yes:
- One test per requirement, in the repo's own test style and folder, with the
  ID in the test name (or a comment on it, when names cannot hold it).
- Each test must fail if the requirement breaks: check the behaviour, not that
  the code exists.
- Run them. A failing test means the requirement is not met: report it with
  the failure, and never weaken the test to make it pass.
- Offer to apply quality rewrites the same way: on a yes, edit only the
  requirements the user picked, with the `ruminator:capture` skill's rules.
