// The words a keyboard lift, move or drop says: a polite status after the canvas, there (empty) from the first
// selection sync so screen readers hear its first words, and shown fixed at the bottom of the window while it has
// words, so a sighted keyboard user reads the same wherever the canvas has scrolled (the standalone editor scrolls
// sideways, so a sticky note would only stick inside the editor's own box). Each time it speaks it reads the top
// edge of any fixed or sticky box of the host's that it would cover, such as the standalone inspector's bottom sheet,
// and sits above it, so it hides none of that sheet's controls. If it would still cover the focused element, it goes
// to the window's top instead (WCAG 2.4.11). It empties when the selection changes or the section is replaced, or
// when focus goes on to something outside the canvas. Presses pass through it.
import { VISUALLY_HIDDEN } from '../chrome/visually-hidden.js';

const SHOWN = 'position:fixed;inset-inline:16px;bottom:16px;z-index:3;margin:0 auto;max-inline-size:40rem;'
  + 'padding:calc(var(--agility-unit, 0.25rem)*2) calc(var(--agility-unit, 0.25rem)*3);'
  + 'border:1px solid var(--ui-ring-border);background-color:var(--ui-background);'
  + 'color:var(--ui-foreground);font-size:0.875rem;pointer-events:none';
const EMPTY = `position:absolute;${VISUALLY_HIDDEN}`;
const GAP = 16;

/** @param {DOMRect} a @param {DOMRect} b */
const meets = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

/** The top edge of the highest fixed or sticky box outside the editor under the note, or Infinity.
 * @param {HTMLElement} note */
function coverTop(note) {
  const doc = note.ownerDocument, win = doc.defaultView, r = note.getBoundingClientRect();
  let top = Infinity;
  for (const y of [r.top + 1, r.bottom - 1]) {
    for (const x of [r.left + 1, (r.left + r.right) / 2, r.right - 1]) {
      for (const hit of doc.elementsFromPoint?.(x, y) ?? []) {
        // The note's own ancestors (the editor, the page) hold it; anything else that stays put covers.
        for (let el = /** @type {Element | null} */ (hit); el && !el.contains(note); el = el.parentElement) {
          const { position } = win.getComputedStyle(el);
          if (position !== 'fixed' && position !== 'sticky') continue;
          top = Math.min(top, el.getBoundingClientRect().top);
          break;
        }
      }
    }
  }
  return top;
}

/** Lifts a shown note above a host's sheet, or to the window's top when that does not fit or would hide the focus.
 * @param {HTMLElement} note */
function place(note) {
  const doc = note.ownerDocument, win = doc.defaultView;
  // A page with no layout (a test's mock document) has nothing to cover.
  if (!win?.getComputedStyle || typeof note.getBoundingClientRect !== 'function') return;
  const sheet = coverTop(note), lift = win.innerHeight - sheet + GAP;
  if (sheet < Infinity) note.style.bottom = `${lift}px`;
  const focus = doc.activeElement, fits = lift + note.offsetHeight <= win.innerHeight - GAP;
  if ((sheet < Infinity && !fits) || (focus && focus !== doc.body && focus.getBoundingClientRect
    && meets(note.getBoundingClientRect(), focus.getBoundingClientRect()))) {
    Object.assign(note.style, { bottom: 'auto', top: `${GAP}px` });
  }
}

/** @type {WeakMap<HTMLElement, { note: HTMLElement, ids: string }>} */
const notes = new WeakMap();

/** @param {HTMLElement} canvas */
function noteOf(canvas) {
  let entry = notes.get(canvas);
  if (!entry) {
    const note = canvas.ownerDocument.createElement('p');
    note.dataset.slot = 'agility-key-note';
    note.setAttribute('role', 'status');
    note.style.cssText = EMPTY;
    entry = { note, ids: '' };
    notes.set(canvas, entry);
    canvas.addEventListener('focusout', (ev) => {
      const next = /** @type {FocusEvent} */ (ev).relatedTarget;
      // A re-render blurs to nowhere; only focus that lands outside the canvas ends what the note says.
      if (next && !canvas.contains(/** @type {Node} */ (next)) && note.textContent) show(note, '');
    });
  }
  if (entry.note.parentNode !== canvas.parentNode) canvas.parentElement?.append(entry.note);
  return entry;
}

/** @param {HTMLElement} note @param {string} text */
function show(note, text) {
  note.textContent = text;
  note.style.cssText = text ? SHOWN : EMPTY;
  if (text) place(note);
}

/** Says `text` beside `canvas`, polite and visible. @param {HTMLElement | null} canvas @param {string} text */
export function sayKey(canvas, text) {
  if (canvas?.parentNode) show(noteOf(canvas).note, text);
}

/** Puts the note in place and empties it once the selected ids change. @param {HTMLElement} canvas
 * @param {string[]} selected */
export function syncKeyNote(canvas, selected) {
  if (!canvas.parentNode) return;
  const entry = noteOf(canvas), ids = selected.join('\0');
  if (ids !== entry.ids && entry.note.textContent) show(entry.note, '');
  entry.ids = ids;
}
