---
name: debt
description: >
  List every `shortcut:` comment (and older `ponytail:` ones) as a debt
  ledger: what was simplified, its limit, and when to revisit it. One-shot
  report, changes nothing. Use for "debt", "what did we defer", "list the
  shortcuts", "shortcut ledger", /ruminator:debt.
---

Every deliberate shortcut is marked with a comment that names its limit and
when to upgrade: `shortcut: <the limit>, <when to upgrade>` (older code may
say `ponytail:`). This collects them into one ledger, so a deferral cannot
quietly become permanent.

## Scan

One search with the Grep tool, content mode with line numbers, over the
whole repo. It skips what `.gitignore` ignores; also skip `.abomasus/`:

`(#|//|/\*|--|;|<!--|\*)\s*(shortcut|ponytail):`

The comment prefix keeps prose that only mentions the convention out of the
ledger. The user names their own marker word (`/ruminator:debt TODO`): search
for that word after the same prefixes instead. Skip hits that are not a
deferral, such as a note about a keyboard shortcut.

## Output

One row per marker, grouped by file, files in path order:

`<file>:<line>: <what was simplified>. Limit: <the limit named>. Revisit: <the trigger>.`

Take the limit and the trigger straight from the comment, and the "what" from
the line of code under it. A marker that names no trigger gets `no trigger`:
those are the ones that quietly rot.

End with `<N> shortcuts in <F> files, <M> with no trigger.` Nothing found:
`No shortcut debt.`

The user asks who added them or how old they are: add the author and date
per row from `git blame -L <line>,<line> --porcelain <file>`.

## Boundaries

Reads and reports only. The user asks to keep the ledger: write it to a file
they name (`DEBT.md` if they name none), on a yes.
