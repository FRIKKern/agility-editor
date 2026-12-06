# 0007 UI SDK is the contract agents read and drive

Status: accepted, 2026-12-06 (owner direction). Frozen as seam 5 in `docs/SEAMS.md`.

**Decision.** Agility's whole chrome is UI SDK elements through BarkUI (BarkUI's decisions 0001 and 0005; ours 0002).
Their stable `ui-*` names, UI SDK's `data-slot` part names, the state attributes UI SDK sets (`data-disabled`,
`data-pending`, `data-checked`, `data-selected`, `data-open`, `data-pressed` and the rest) and their real accessible
roles and names are the contract. Agents read and drive the editor through that contract. An agent finds a control by
role and name, operates it with real input, and checks it by its state attributes: no screenshots, no guessing.
Journeys and the judge address chrome the same way, as role plus `ui-*` name plus state, so none of them depends on
CSS or DOM shape.

**Content is the smaller half.** Page content is edited through Barkpark's own SDK and CLI, the same library
Barkdown's agents use (`@barkpark/core`, `bp`). Each edit is a PortableDoc op on the draft, fenced on `_rev`, and is
one attributed step with Barkdown's revision-checked Undo. There is no agent API of our own, and agents never publish.

**Why.** UI SDK already names every part and every state, for its own look and for assistive technology. Using
those names as the agent's handles means one surface serves people, screen readers, tests and agents. A separate
agent API, or tests keyed on classes, would drift from what a person actually sees and operates.

**Held by.** The `chrome-elements` check: interactive markup in `src/` must be a BarkUI `ui-*` element with an
accessible name, and a bare `<div onclick>` fails it. Also M1's done-when: an agent drives the frame switch and reads
the Publish button's state through the contract alone, and its content edit appears as one undoable step.
