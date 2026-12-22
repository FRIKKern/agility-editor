// The words a keyboard lift, move or drop says: a polite status after the canvas, there (empty) from the first
// selection sync so screen readers hear its first words, and shown fixed at the bottom of the window while it has
// words, so a sighted keyboard user reads the same wherever the canvas has scrolled (the standalone editor scrolls
// sideways, so a sticky note would only stick inside the editor's own box). Each time it speaks it reads the top
// edge of any fixed or sticky box of the host's that it would cover, such as the standalone inspector's bottom sheet,
// and finds a spot that hides neither the focused element, a control outside the canvas, nor the canvas's words
// (see place). It empties
// when the selection changes or the section is replaced, or when focus goes on to something outside the canvas.
// Presses pass through it.
import { VISUALLY_HIDDEN } from '../chrome/visually-hidden.js';

const SHOWN = 'position:fixed;inset-inline:16px;bottom:16px;z-index:3;margin:0 auto;max-inline-size:40rem;'
  + 'padding:calc(var(--agility-unit, 0.25rem)*2) calc(var(--agility-unit, 0.25rem)*3);'
  + 'border:1px solid var(--ui-ring-border);background-color:var(--ui-background);'
  + 'color:var(--ui-foreground);font-size:0.875rem;pointer-events:none';
const EMPTY = `position:absolute;${VISUALLY_HIDDEN}`;
const GAP = 16;
/** Where the page says how saving goes, between the bar and the canvas (../chrome/save-place.js). An app has none. */
const savePlace = (/** @type {HTMLElement} */ canvas) => [...canvas.parentElement?.children ?? []]
  .find((el) => el.getAttribute('data-slot') === 'agility-save-place');
const CONTROLS = 'a[href], button, input, select, textarea, summary, [tabindex]:not([tabindex="-1"]), [role=button]';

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

/** The boxes of the canvas's shown words, outside the focused element (a text box is the focus, not words).
 * @param {HTMLElement} canvas @param {Element | null} focus */
function wordsOf(canvas, focus) {
  const doc = canvas.ownerDocument, walk = doc.createTreeWalker(canvas, 4), boxes = [];
  for (let t = walk.nextNode(); t; t = walk.nextNode()) {
    const box = t.parentElement?.getBoundingClientRect();
    // A visually hidden name is clipped to a pixel: nothing there to read.
    if (!t.nodeValue?.trim() || focus?.contains(t) || !box || box.width <= 1 || box.height <= 1) continue;
    const range = doc.createRange();
    range.selectNodeContents(t);
    boxes.push(...[...range.getClientRects?.() ?? []].filter((r) => r.width && r.height));
  }
  return boxes;
}

/** Places a shown note where it hides neither the focused element, a control outside the canvas, nor the canvas's
 * words: above a host's sheet (or the window's bottom), then just above the focused element, just below it, at the
 * window's top, or else in a gap between lines of words, lowest first. If no spot is clear, the first that hides no
 * control or focus, then the first that leaves the focus in view (WCAG 2.4.11). If none does (a tall open box at
 * 200 % text on a phone), it lies over the host's sheet: its controls are past the focus, and leaving the box for
 * them takes the words away. It never hides what the page says of saving: with no other room, it is said and not
 * shown, until there is. @param {HTMLElement} note @param {HTMLElement} canvas */
function place(note, canvas) {
  const doc = note.ownerDocument, win = doc.defaultView;
  // A page with no layout (a test's mock document) has nothing to cover.
  if (!win?.getComputedStyle || typeof note.getBoundingClientRect !== 'function') return;
  // Start from the bottom each time, so a sheet the note now sits above is found again.
  note.style.cssText = SHOWN;
  const { left, right, height: h } = note.getBoundingClientRect();
  const floor = Math.min(coverTop(note), win.innerHeight) - GAP;
  const focus = doc.activeElement && doc.activeElement !== doc.body ? doc.activeElement : null;
  const f = focus?.getBoundingClientRect?.();
  const words = wordsOf(canvas, focus);
  const gaps = words.flatMap((r) => [r.bottom + GAP / 2, r.top - GAP / 2 - h]).sort((a, b) => b - a);
  const spots = [floor - h, f ? f.top - GAP - h : -1, f ? f.bottom + GAP : -1, GAP, ...gaps]
    .filter((top) => top >= GAP && top + h <= floor + 0.5);
  const controls = [...doc.querySelectorAll(CONTROLS)]
    // The canvas's blocks and the boxes that hold the canvas (the editor, the page) are not what the words may hide.
    .filter((c) => c !== focus && !canvas.contains(c) && !c.contains(canvas)).map((c) => c.getBoundingClientRect())
    .filter((r) => r.width && r.height);
  const region = savePlace(canvas), saving = region ? [...wordsOf(/** @type {HTMLElement} */ (region), null),
    ...[...region.querySelectorAll('button')].map((b) => b.getBoundingClientRect()).filter((r) => r.width)] : [];
  controls.push(...saving);
  const box = (/** @type {number} */ top) => /** @type {DOMRect} */ ({ left, right, top, bottom: top + h });
  const clearOfSaving = (/** @type {number} */ top) => !saving.some((r) => meets(box(top), r));
  const clearOfFocus = (/** @type {number} */ top) => (!f || !meets(box(top), f)) && clearOfSaving(top);
  const clearOfControls = (/** @type {number} */ top) => clearOfFocus(top) && !controls.some((r) => meets(box(top), r));
  // A large edit hint may fit over the sheet only if we give up some of the bottom margin.
  const editing = focus?.localName === 'textarea';
  const spare = win.innerHeight - (floor + GAP) - h;
  const margin = editing ? Math.min(GAP, Math.max(0, spare)) : GAP;
  const sheet = [win.innerHeight - margin - h].filter((top) => top > floor - h && top >= GAP && clearOfFocus(top));
  // An edit error can fill every remaining gap. The hint ends on blur, so it can use the sheet
  // below the box before it hides the error. Other notes must keep the sheet controls clear.
  const below = editing && sheet[0] >= floor + GAP ? sheet[0] : undefined;
  const best = spots.find((top) => clearOfControls(top) && !words.some((r) => meets(box(top), r)))
    ?? below ?? spots.find(clearOfControls) ?? spots.find(clearOfFocus) ?? sheet[0] ?? spots[0];
  if (!clearOfSaving(best ?? win.innerHeight - GAP - h)) note.style.cssText = EMPTY;
  else if (best !== undefined) Object.assign(note.style, { top: `${best}px`, bottom: 'auto' });
}

/** @type {WeakMap<HTMLElement, { note: HTMLElement, ids: string, section?: object | null, frame?: string }>} */
const notes = new WeakMap();
/** @type {WeakMap<HTMLElement, { again: () => void, sized?: ResizeObserver }>} */
const watching = new WeakMap();

/** While the note has words, a scroll or resize places it again: the page can move the focus under it. So does the
 * page's height changing, which moves the focus with no scroll: a line above the canvas goes once a save lands, and a
 * block moved down a row then sits where the note was. @param {HTMLElement} note @param {HTMLElement | null} canvas */
function watch(note, canvas) {
  const win = note.ownerDocument.defaultView, held = watching.get(note);
  if (!win?.addEventListener) return;
  if (canvas && !held) {
    const again = () => { if (note.textContent) place(note, canvas); };
    const sized = win.ResizeObserver ? new win.ResizeObserver(again) : undefined;
    sized?.observe(note.ownerDocument.documentElement);
    // "Saving…" comes and goes without changing the page's height.
    for (const line of savePlace(canvas)?.querySelectorAll('[role=status]') ?? []) sized?.observe(line);
    // An inline error changes the paragraph even if its grid row stays the same height.
    const box = note.ownerDocument.activeElement;
    if (box?.localName === 'textarea' && canvas.contains(box) && box.parentElement) sized?.observe(box.parentElement);
    watching.set(note, { again, sized });
    win.addEventListener('scroll', again, { capture: true, passive: true });
    win.addEventListener('resize', again);
  } else if (!canvas && held) {
    watching.delete(note);
    held.sized?.disconnect();
    win.removeEventListener('scroll', held.again, { capture: true });
    win.removeEventListener('resize', held.again);
  }
}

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

/** @param {HTMLElement} note @param {string} text @param {HTMLElement | null} [canvas] @param {boolean} [quiet] */
function show(note, text, canvas = null, quiet = false) {
  note.textContent = text;
  note.style.cssText = text && !quiet ? SHOWN : EMPTY;
  if (text && canvas && !quiet) place(note, canvas);
  watch(note, text && !quiet ? canvas : null);
}

/** Says `text` beside `canvas`, polite and visible, or `quiet`: said, not shown. Advice that holds only for one layout
 * comes with the `section` it was worked out from.
 * @param {HTMLElement | null} canvas @param {string} text @param {boolean} [quiet] */
export function sayKey(canvas, text, quiet = false, /** @type {object | null} */ section = null) {
  if (!canvas?.parentNode) return;
  const entry = Object.assign(noteOf(canvas), { section, frame: canvas.dataset.frame });
  show(entry.note, text, canvas, quiet);
}

/** Puts the note in place and empties it once the selected ids change, or the layout that a note was written for.
 * @param {HTMLElement} canvas @param {string[]} selected @param {object | null} [section] the one shown now */
export function syncKeyNote(canvas, selected, section = null) {
  if (!canvas.parentNode) return;
  const entry = noteOf(canvas), ids = selected.join('\0'), text = entry.note.textContent;
  const moved = entry.section && (section !== entry.section || canvas.dataset.frame !== entry.frame);
  if (text && (ids !== entry.ids || moved)) show(entry.note, '');
  // A render can move the focused block under the words; they find their spot again.
  else if (entry.note.textContent) place(entry.note, canvas);
  entry.ids = ids;
}
