# 0012: The article look follows the saved choice, also with blocks side by side

- Status: accepted by the lead and the creative direction, 2026-12-22.
- Date: 2026-12-22
- Changes one part of #933 and #937. The rest of both stands.

## What was decided before

`layout.article` is the author's saved choice of an article: a serif typeface, one reading column, a shared left edge
and one gap between blocks (#933). #937 gave both layouts one reading order, and let the article rest while two wide
boxes stand side by side. One question, `articleColumn`, answered for both the look and the order.

## Problem

An author who put two blocks side by side changed the whole page without a word. The title, the text and the button
got another typeface, another left edge and wider gaps. The email kept the article's typeface, so it no longer matched.

## Decision

Two questions, each with one answer in `src/model/article.js`:

- **The look, `articleLook`:** the saved choice alone. The editor, the live page, a site page, the published page and
  Check page's own copy of the page all follow it. Older pages too: a page with the choice and with blocks side by side
  gets its article look back the next time it is drawn.
- **The order, `articleColumn`:** as before. It rests while two wide boxes stand side by side. Moves, dragging, keys,
  Enter and new blocks follow it, and change in work of their own.

The title stays where it is when columns are made. A block beside another starts at its own left edge.

## What follows

- Making a column changes the blocks in it and no other. One Undo brings the page back.
- An ordinary article is drawn exactly as before, and so is every page without the choice.
- Rows on a page with columns are now as low as in an article. Dragging there must find a row from the rows as they are
  drawn, not from one height for all.
