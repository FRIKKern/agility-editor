# 0015 A tool that is off is muted, on Agility's own page

Status: accepted, 2026-12-23. A narrow exception to A11Y-1 (`feel/laws.json`), which stands for everything else.

**Decision.** On Agility's own page, a button that is switched off may have text at 4.5:1 or more, where A11Y-1 asks
7:1. It has BarkUI's muted ink: 5.4:1 in light, and 6.95:1 in dark, just under. This holds for the buttons in the
header, the bar and the panel, and for nothing else: a filled button, a menu, a dialog, every message, the line of help
and "Page not checked yet" keep 7:1.

**Not when something is wrong.** After a save that failed or was refused, as when the page has changed somewhere else,
what is off has the full ink and keeps 7:1 for as long as the page says so. There the author has to read what is locked.

**An ordinary "Saving…" changes nothing.** What is off stays muted, at 4.5:1 or more. A tool that turned black for a
moment at each save would blink. This holds for a retry too: while it is on its way, what is off is muted.

**Why.** The words of a tool that can't be used are not needed to go on. In full black, Undo with nothing to undo looks
as if it works.

**Held by.** `scripts/lib/m3-paint.mjs` asks 4.5:1 of those buttons and 7:1 of all other text. The words in
those places have no frame, and every other button must have an edge of 3:1. `scripts/lib/m3-conflict.mjs` asks 4.5:1
of what is off while it saves, and 7:1 after a failed save and in a conflict. An app that embeds the editor doesn't get
the look, and nothing changes there.
