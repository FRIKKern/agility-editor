# 0010 The editor honours the system colour setting

Status: accepted, 2026-12-09 (owner direction: light and dark on every surface).

**Decision.** The editor page and `/live` follow the reader's system colour setting, live: switching the OS
appearance recolours them without a reload. The page root carries `data-color-scheme="system"` and
`<meta name="color-scheme" content="light dark">`; `<bp-agility>` keeps its `scheme` default, `system`. Every colour
comes from BarkUI's token pairs (`light-dark()` in its token sheet), so following the setting needs no colour value
of our own and no layout CSS. The published live page (`scripts/lib/live-page.mjs`) does the same: what an author
builds is Web, and Web follows its reader.

**The light pin was scaffolding.** `data-color-scheme="light"` on the editor page and `/live`, `scheme="light"` on
the element, and the light scheme set on the copy the proof measures came in with the M1 runnable-editor bootstrap
without a reason. They are removed. A host that wants a fixed scheme still sets `scheme="light"` or `"dark"` (seam 4);
the contract does not change.

**The Email body stays light.** Recipients first see an email light, whatever their own setting, so the Email
preview draws the message body with BarkUI's light tokens in either scheme; the panel around it follows the system
setting like the rest of the chrome. A preview of how dark-mode mail clients recolour a message belongs to the Email
preview work, not here.

**Held by.** `scripts/dev-color-scheme.test.mjs`: in headless Chrome it switches the emulated `prefers-color-scheme`
under one page load and checks that the root and element say `system`, that editor chrome and `/live` colours change,
that the Email body keeps its light colours, and that text, muted text and the focus ring keep at least 4.5:1 on the
ground in light and dark.
