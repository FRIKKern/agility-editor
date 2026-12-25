# 0017 Check page keeps its full ink

Status: accepted, 2026-12-24 (lead decision). Supersedes 0015 for one button: Check page in the header of Agility's own
page. The rest of 0015 stands.

**Decision.** Check page has the same ink on and off, at 7:1 or more, also during an ordinary "Saving…". 0015 lets a
button that is off be muted to 4.5:1 there. In forced colours what is off is still grey, Check page too.

**Why.** When 0015 was written Check page was the filled button, and a filled button keeps 7:1. Now nothing is filled
before the check has passed, so Check page is a word like the others, and 0015 would mute it. 0015 mutes what is off so
that nothing blinks at a save: Undo with nothing to undo is off before, during and after it. Check page is on, goes off
for the short time each save takes, and comes on again. Muted, it would turn grey and black at every save, which is the
very blink 0015 is there to prevent.

**Consequences.** Nobody sees that Check page is off. A screen reader is told, as before. A press while it is off does
nothing, and nothing says so: row 56 in [FAULTS](../FAULTS.md). Publish request, Undo and Redo are muted as 0015 says.

**Held by.** `scripts/lib/m3-paint.mjs` leaves Check page out of what may stand at 4.5:1, and
`scripts/lib/m3-conflict.mjs` plants a weaker ink on it while it saves, which must be found.
