# Every way a press in the open text starts, moves and ends

Read from the code on `main` (487a64b90). With the switch off `dragAcross()` returns before it listens to anything, so
each row is as on `main`. "CI" says which rows `drag.mjs` presses in a browser; the others are read, not run.

| The press | On `main`, and with the switch off | With `?drag-across` | CI |
|---|---|---|---|
| Click in drawn words | The text opens, the caret where the button went down (`one-click.js`) | the same | on, off |
| Click in the open text | The browser moves its caret | the same | on, off |
| Double click in the open text | The browser marks the word; its drag goes by words, in the box only | the same | on, off |
| Shift, Alt, Ctrl or Cmd and a press | The browser's own | the same | no |
| Right button, touch, pen | The browser's own | the same | no |
| Drag inside one line or one paragraph | The browser marks letters | the same | on, off |
| Drag out over other texts | The browser goes on marking in its own box | The editor marks from the press to the pointer | on, off |
| Out, and back into the box | The browser's marking, as if it never left | the same: the editor lets go | on |
| Button up in the box | The browser's marking stays, the box has the focus | the same | on, off |
| Button up over other texts, or outside | The same as above; the box stays open | The editor's marking stays, the box stays open, also where the page never hears of it | on |
| The page scrolls, the button down | The browser marks on as it sees fit | The marking goes on to what comes under the pointer | on, by script |
| Words without a key: pasted from a menu, spoken | Take the place of what is marked in the box | Nothing is changed | no |
| `pointercancel` while down | The browser's marking stays | The editor lets go | no |
| Escape, a drag standing | The words are kept and the text closes | Gives the caret back; the next Escape closes | on |
| A letter or Backspace, a drag standing | Takes the place of what is marked in the box | Does nothing | Backspace, on |
| Tab, or a key with Ctrl or Cmd | The browser's or the page's own | The editor lets go, then the same | no |
| Another block is pressed | The text is finished, the other is chosen | The editor lets go, then the same | no |
| The window is left | The text stays open | the same, and the marking stays | no |
| A new paragraph without a block yet | The browser's own | the same: not in the trial | no |

Not built: copy, cut, or writing over what is marked; scrolling at the window's edge; a mark on the picture itself; the
exact letter in a list or a paragraph with formatted words (all of it is taken).
