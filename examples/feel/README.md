# Two ways to move and write

A proof of concept on `8d569c3a`, to choose from. It is not to be merged as it is.

```
node examples/feel/serve.mjs            # both ways on one page, http://127.0.0.1:4180/
node examples/feel/film.mjs --out DIR   # stills, clips, frame times, and DIR/index.html with the two side by side
node examples/feel/clip.mjs DIR         # the clips and index.html again, from saved frames: needs ffmpeg and no browser
```

`film.mjs` takes `--width 1440|390`, `--way now|soft`, `--pass times,stills,film`, `--gesture text,undo,picture,mind,write`
and `--limit 150`, and adds to what is in DIR. There is one clip for each gesture. In both ways it begins on the same
frame and is as long. A round that isn't over in time is stopped, says where it was, and lets the next one run.

**Now** is main's own code: `?feel=now`. **Soft** is `?feel=soft`, and is what the page opens with. Everything new asks
`src/canvas/feel.js` first, so none of it runs in Now, in an app that embeds the editor, or, for the movement, when
the author has asked for less motion.

## The same five gestures, in numbers

Read in the code, not timed. Fluid Editor at `fdf899a2`, paths under `app/src/`.

| | Fluid Editor | Agility now | Soft |
|---|---|---|---|
| **Lift** | More than 10 px, and the move after that (`editor.js:1845`). The block itself, unchanged and at full strength. The grid comes in over 100 ms ease-in (`editor-frame.css:16`). | 4 px (`pointer.js:26`). A picture of the block on a sheet with a line and a shadow, all of it in one frame (`held-blocks.js:42`), and a dashed box where it was (`:146`). | 4 px. The words stay as they are, and the paper comes in under them over 100 ms ease-in. |
| **Follow** | 1 : 1, but stopped at the grid's edges. The block takes the width it will get (`editor.js:2388`). | 1 : 1, on whole pixels, and never stopped (`held-blocks.js:194`). | As now. |
| **Neighbours** | They stand still. The place the block will get is drawn at full size all the way, and the grid grows and shrinks with it (`updateMove`, `editor.js:2268`). | They stand still. A 3 px line (`landing-line.js:13`). They move only once the block is let go, 200 ms ease (`motion.js:4`). | They make room while the block is carried, 200 ms ease-out. The place it will get stands open at full size. |
| **Let go** | 0 ms: drawn in its place at once (`editor.js:1905`). | Flies 250 ms ease, then the sheet fades for 120 ms: 370 ms (`motion.js:3-5`). | Flies 200 ms ease-out. Then the sheet fades for 100 ms, and the frame comes with that. Nothing else moves. |
| **Undo** | Drawn at once, then a line round what changed fades for 600 ms ease-out (`undo-reveal.js:5`, `editor-frame.css:245`). | Drawn at once. Nothing shows what changed. | The block flies back, 250 ms ease, and the others slide. When the sheet has gone, Fluid's line fades round it, close to the frame. |

What the hand notices most, and so what Soft changes:

1. **The page answers too late.** In Fluid the result is there before you let go. In Agility everything happens after.
2. **The block turns into something else as it is taken**, in one frame.
3. **Undo jumps.** A block is suddenly somewhere else, and nothing says which one.

And the top row: Undo and Redo stand first and are always there. A phone has one row and not two, so nothing goes away
while a text is written. Nothing in the row is measured while the page scrolls.

## Where it comes from

- **From Fluid Editor** (Apache-2.0, the same owner): the numbers in `SOFT` in `src/canvas/feel.js`, each with its line; the
  fading line after Undo in `src/canvas/soft-undo.js`; the closed hand in `src/chrome/soft.css`. Written anew here, not copied.
- **Not from Fluid Editor:** the blocks that make room, and the block that flies back. Fluid does neither: there blocks lie
  on a free grid and may overlap. An article has no free cells, so making room is how the same thing is said there.
  Agility already slid its blocks after a drop, and this uses the same places, worked out by the same code.
- The article and the picture are made up. `picture.mjs` draws the picture.

## Rough, or untried

- Filmed once, at 1440 px (`0b1a3a1e`). What has changed since then was tried in a simulated page only: the landing, the
  page after a drop that is now drawn during the press, and the clips.
- At 390 px Soft has never been seen in a browser.
- Not tried: a finger, several blocks at once, a dark page, right-to-left, 200 % text, a slow save, a page of 100 blocks.
- A move by key (Alt and an arrow) still jumps, and so does a block set beside another.
- A picture that gets its size while a block is carried can leave the open place a little off.
- `scripts/check.mjs` will complain: a few files are over their size.
