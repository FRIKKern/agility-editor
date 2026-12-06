# 0007 Agents edit Agility through the Barkpark SDK Barkdown's agents use

Status: accepted, 2026-12-06 (owner direction). Frozen as seam 5 in `docs/SEAMS.md`.

**Decision.** Agents reach Agility only through Barkpark's own clients: the `bp` CLI library, `@barkpark/core` and
the PortableDoc MCP tools. These are the same library and tools Barkdown's agents already use. A page is a
Barkpark document of type `page`, edited on `drafts.<id>`. Every edit is a PortableDoc op sent as a document op
fenced on `_rev` (`applyDocOp`, `bp doc op`). The verbs Agility adds (`place`, `relate`, `unrelate`, `pin-frame`,
`turn-into`) are added to Barkpark's `Patch`, so every client gets them. There is no Agility-specific agent API:
no route, no MCP tool and no element method of our own.

**One step, guarded.** As in Barkdown (its D28), an agent edit applies directly and is one attributed step: one op
batch, one revision, one entry in the canvas history labelled with the agent. Its Undo is revision-checked. It
applies only while the draft is still at the revision the agent wrote. Otherwise it is refused, and the step is
offered as a restore of the earlier revision after showing a diff. Agents never publish; the wall needs a named
human (decision 0004's gate, seam 3).

**Why.** An agent that can edit a Paper in Barkdown can edit a page here without learning anything new. One door
means one set of permissions, one revision fence and one history for people and agents alike. A second agent API
would drift from the first and double the places a write could slip past the fence.

**Held by.** M1's done-when: an agent edits the hero through `@barkpark/core`, and the edit appears in the open
canvas as one undoable step. A guard check (M1) refuses any agent-facing route, MCP tool or element method defined
in this repository.
