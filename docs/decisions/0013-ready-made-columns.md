# 0013: Two and three equal columns, ready-made, never narrower than 200 px

- Status: accepted by the lead and the creative direction, 2026-12-22.
- Date: 2026-12-22
- Builds on 0012. No new kind of block, no new step, and nothing new is stored.

## Problem

An author who wanted three things beside each other had to pull and drag nine blocks into place. Two choices in + Block
had columns in their names and gave rows, since in an article every part got a row of its own.

## Decision

- **+ Block has "Side by side", right after Basics:** "Two columns" and "Three columns". Each column has a place for a
  picture, a heading and a text. The first heading opens for typing. One Undo takes all of it back.
- **Where they stand:** two fill the text's width. Three go one grid column past it on each side, so all are equal and
  have 314 px each on a 1440 px page. "Split feature" and "Metric strip" follow the same rule. The title stays.
- **At most three beside each other, and equal ones never narrower than 200 px.** A page with a row of three shows its
  phone layout below 984 px, in the middle and at most 600 px wide, instead of below 768 px. The number is worked out
  from the places, the gap and the page's own padding each time (`src/geometry/column-limit.js`). The editor, all
  readers and Check page ask there. Three that the author made uneven go over there too, and stay as they were made
  from there up. A page with only rows of four is left as it is, and one with a row of three too follows the three.
  Numbers are read at a glance, so a row of only numbers needs 120 px each, and a "Metric strip" stays beside each
  other wherever Wide shows.
- **Air:** a row gets one gap more above and below, 32 px in all (`src/geometry/row-air.js`). Where its columns stand
  one below the other, each gets 48 px above it and so does what comes after the last, and a picture stands at most
  16 px above its own heading: otherwise it looks as if it belongs to the text above it. Numbers keep the
  page's gap between them and get 32 px round them all. A column that is only a picture stays by the words before it,
  or by those after it when it comes first.
- **The email** has 536 px for a row. Two columns get 256 px each. Three would get 163, so they come one below the
  other, but numbers stay beside each other. The row starts at the text's own edge, and columns start level. There are
  48 px over each column and after the last, and 12 from a picture to its own heading. Beside a column that is only a
  picture the 48 stand over the row instead, so the picture is by its words on a phone too. It needs no media query.
  Two pictures right after each other get 12 px between them, as two callouts do, unless the first has a caption.
- **What opens for typing stays open.** Where the page then fits another layout, that waits until the author is done.
- **A column may be longer than the others.** What stands right below the last one and keeps inside its edges is part of
  it, on every surface: a second paragraph stays with the first. What comes after the row comes after it all.
- **After a row of columns,** new blocks start at the text's own edge again.

| Page | Two columns | Three columns |
| --- | --- | --- |
| 1440 px | 432 px | 314 px |
| 1024 px | 293 px | 210 px |
| 984 px | 280 px | 200 px |
| 768 px | 208 px | below each other, 600 px |
| 390 px | below each other, 326 px | below each other, 326 px |
| Email, wide | 256 px | below each other, 536 px |
| Email, 375 px phone | below each other, 256 px | below each other, 311 px |

## What follows

- A row of four or more to read in an email also gets 48 px over each and after the last.
- An email with three things to read side by side now shows them below each other. The preview says so among its
  differences.
- Two columns in an email also need 200 px each. Where one is much narrower than the other, they stack.
- Moving a block inside a row, and putting blocks beside each other by hand, are work of their own.
