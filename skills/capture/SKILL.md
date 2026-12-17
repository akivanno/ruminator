---
name: capture
description: >
  Add, change or drop requirements in the repo's requirement docs, the way a
  careful analyst would: next free ID, one testable sentence, no duplicates,
  conflicts asked about. Also turns pasted notes, an issue or a file into
  requirements, and drafts a first requirements doc from the code when the
  repo has none, and reorganizes a messy requirements doc without changing a
  word or an ID. Use for "add a requirement", "change R12", "drop R7", "turn
  these notes into requirements", "start a requirements doc", "organize the
  requirements", /ruminator:capture. Writes only what the user approves.
allowed-tools: Bash(node "${CLAUDE_PLUGIN_ROOT}/hooks/ruminator-graph.js" --requirements)
---

Keep the repo's requirements true and useful, like the analyst who signs
them off. A requirement says what the software must do, in one sentence a
test or a person can check. The user approves every word before it is
written.

## 0. Where requirements live

!`node "${CLAUDE_PLUGIN_ROOT}/hooks/ruminator-graph.js" --requirements`

Read those docs in full before proposing anything. An ID used twice is a
mistake to raise with the user. The next free ID above was
never used, on any branch: take it, then count up. Never reuse or renumber an
ID, even one that was deleted.

## 1. What the user wants

- **Add:** a sentence from the user ("exports must be CSV").
- **From notes:** pasted text, an issue, an email, meeting notes, or a file
  the user names. Pull out what the software must do. Leave out tasks, dates,
  opinions and decisions already made; a decision with its reason belongs in
  an ADR, if the repo keeps them, so say so.
- **Change:** behaviour a requirement already describes is changing ("tax is
  now 25%"). Edit that requirement in place and keep its ID. Never add a
  second requirement for the same behaviour.
- **Drop:** a requirement no longer wanted. Move it to the doc's dropped
  section (create `## Dropped` at the end if there is none) with one line on
  why. Never delete it: the ID stays taken.
- **Start a doc:** the repo has no requirement docs. Go to step 5.
- **Organize:** the doc is hard to find things in. Go to step 4.

## 2. Write each requirement well

For every new or changed line:
- **One thing.** Independent behaviours become separate requirements.
- **Testable.** No vague words (fast, easy, robust, user-friendly, as
  needed). A missing number (how fast, how many, how long) is a question to
  the user, never a guess.
- **Must, not should.** Say "must" unless the user means a wish, and then
  say so.
- **Not a duplicate.** Already covered: say which ID, add nothing.
- **No conflict.** Rules out an existing requirement: quote it and ask which
  wins. Never write both.
- **The doc's own style and layout (step 4):** the form most of its lines
  use, the same ID scheme, the area section that fits the topic, in ID order.
  A doc without IDs: write in its style without an ID, and offer once to
  number the doc.
- **Details under the line.** Conditions, examples, limits and the reason
  go in indented bullets under the requirement, never in its sentence.

## 3. Show, then write

Show every proposed line numbered, so the user can say "add 1 and 3":

1. **New R49:** Exports must be CSV files with a header row.
2. **Change R12:** "Tax is 20%." becomes "Tax is 25% on every invoice."
3. **Covered by R7**, nothing to add.
4. **Question:** "fast" export: within how many seconds, for how many rows?

Write nothing until the user picks. Then edit only the picked lines, and
answer with what changed: ID, doc and one line each. Work on a picked
requirement then follows the ID habit: the ID goes in the test name and the
commit message.

## 4. Keep it organized

The layout every write keeps, and the one "organize" moves a doc to:
- A title, then one line on what the doc covers. A contents list of the
  sections when the doc holds more than about 40 requirements.
- **Sections by area** of the product (billing, setup, reports), in the
  order a reader meets them. Not by date or version: when the doc tracks
  versions, the version goes at the end of the line, as `(v0.2)`.
- **Inside a section, IDs in ascending order**, sub-IDs (`R3a`) right after
  their parent. A new requirement goes at the end of its area's section; a
  new area gets a new section in the right place.
- **One requirement per list item**, in one form for the whole doc: the
  form most lines already use.
- **What is not a requirement goes at the end**, in this order:
  `## Open questions`, `## Dropped` (each with its reason), `## Notes`
  (verification results, measurements, decisions). Notes over about 40 lines
  move to their own file next to the doc, linked from `## Notes`.

To organize a doc:
1. Show the new outline: each section with the IDs it will hold, and what
   moves where, including everything that is not a requirement.
2. List separately, numbered, any requirement you would split into a
   sentence plus detail bullets, with the exact new text. These change
   lines, so each needs its own yes.
3. Move nothing else: no wording, no ID, no requirement added or dropped.
   Write only on a yes.
4. After writing, run
   `node "${CLAUDE_PLUGIN_ROOT}/hooks/ruminator-graph.js" --requirements`
   again: the ID check must show the same count and checksum as in step 0,
   and nothing newly used twice. Then say
   so: "N requirements in M sections; no wording or ID changed." A different
   checksum means an ID was lost, doubled or changed: fix it before anything
   else.

## 5. Start a requirements doc

The repo has no requirement docs and the user wants one:
- Read the README, the entry points (routes, CLI commands, jobs, screens),
  the tests and the graph's communities (`mcp__plugin_ruminator_graphify__*`,
  if present).
- Draft what the software must do as it works today: user-visible behaviour,
  limits, rules, not how the code is built. Use step 4's layout, number from
  R1.
  At most 30 lines; name what you left out.
- Show the draft in full, headed: "Drafted by Ruminator from the code on
  <date>: each line describes what the code does now. Confirm or edit."
  Write `REQUIREMENTS.md` only on a yes, with that header kept.
- After writing, offer `/ruminator:requirements` to link each line to its
  code and tests.
