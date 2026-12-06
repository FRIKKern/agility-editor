# 0007 UI SDK is the contract agents read and drive

Status: accepted, 2026-12-06 (owner direction). Recorded as seam 5 in `docs/SEAMS.md`, a draft until the lead signs the
seams.

**Decision.** Agility's whole chrome is UI SDK elements through BarkUI (BarkUI's decisions 0001 and 0005; ours 0002).
Their stable `ui-*` names, UI SDK's `data-slot` part names (BarkUI wraps native controls as slots:
`<ui-button><button data-slot="button">`), the state attributes UI SDK sets (`data-disabled`,
`data-pending`, `data-checked`, `data-selected`, `data-open`, `data-pressed` and the rest) and their real accessible
roles and names are the contract. Agents read and drive the editor through that contract. An agent finds a control by
role and name, operates it with real input, and checks it by its state attributes: no screenshots, no guessing.
Journeys and the judge address chrome the same way, as role plus `ui-*` name plus state, so none of them depends on
CSS or DOM shape.

**Content is the smaller half.** Page content is edited through the same `@barkpark/core` and `bp` that Barkdown's
agents use, on the document-ops route. Each edit is a PortableDoc op on the draft, fenced on `_rev`. It is one
attributed step with a revision-checked Undo, as in Barkdown's D28. Offering a refused Undo as a fenced restore is
our addition. There is no agent API of our own. Agents never publish; that needs a publish-free token scope or the
server-side wall before M1 (seam 5, dependencies).

**Why.** UI SDK already names every part and every state, for its own look and for assistive technology. Using
those names as the agent's handles means one surface serves people, screen readers, tests and agents. A separate
agent API, or tests keyed on classes, would drift from what a person actually sees and operates.

**Held by.** The `chrome-elements` check: interactive chrome markup must be a BarkUI `ui-*` part, any native control
in it must be a UI SDK slot inside one, and each part needs an accessible name. A bare `<div onclick>` fails it, and
real BarkUI markup passes. Also M1's done-when: an agent drives the frame switch and reads
the Publish button's state through the contract alone, and its content edit appears as one undoable step.
