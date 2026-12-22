// + Block, Undo, Redo and Check page stay at the top of the window while the author writes further down. An article of
// 1,400 words cost 56,000 px of scrolling, nearly all of it back up to + Block and down again.
// The controls are the page's own, held in place (position: fixed) once their place in the page has scrolled away:
// nothing is copied or moved in the document, so names, Tab order, focus and listeners are as before. An empty box as
// large keeps each one's place, so the page never shifts. Behind them lies one strip, with the page's state in words
// where there is room for it. The strip never lies over the inspector column (1660 px and wider).
// index.html and layout.css are at their byte budgets, so the styles are inline, as header-room.js does it.

/** The gap between two controls, and over and under the tallest one, in px at any text size: the strip stays low. */
const GAP = 8, EDGE = 7;
/** A focus ring with some ground round it: what is brought in under the strip keeps this clear. */
const RING = 8;
/** The strip takes at most this share of the window's height; a window shorter than that keeps it away. */
const SHARE = 1 / 5;
/** The least room worth starting the state's words in, in rem. */
const WORDS = 9;
const PAD = 'scroll-padding-block-start';
const HELD = ['position', 'left', 'top', 'z-index', 'margin'];

/** The room pinned tools take at the window's top, their ring's ground included; 0 where they are never pinned.
 * @param {Document} doc */
export const pinnedRoom = (doc) => parseFloat(doc.documentElement?.style?.getPropertyValue(PAD) ?? '') || 0;

/** One control and the empty box that keeps its place. @param {HTMLElement} node @param {HTMLElement} [row] */
function tool(node, row) {
  const gap = node.ownerDocument.createElement('span');
  gap.dataset.slot = 'agility-pinned-gap';
  gap.setAttribute('aria-hidden', 'true');
  /** @type {(() => void) | undefined} */ let undo;
  const free = () => { undo?.(); undo = undefined; };
  return {
    node, free, wide: 0, high: 0,
    /** Its place in the page, pinned or not. */
    place: () => (undo ? gap : node).getBoundingClientRect(),
    measure() { ({ width: this.wide, height: this.high } = node.getBoundingClientRect()); },
    /** @param {number} left @param {number} top */
    pin(left, top) {
      if (!undo) {
        const kept = HELD.map((key) => [key, node.style.getPropertyValue(key)]), position = row?.style.position;
        gap.style.cssText = `flex: none; display: inline-block; width: ${this.wide}px; height: ${this.high}px`;
        node.after(gap);
        // The editor's bar is sticky sideways, which would stack it, with Width and all, as one over the strip.
        if (row) row.style.position = 'static';
        undo = () => {
          for (const [key, value] of kept) node.style.setProperty(key, value);
          if (row) row.style.position = position ?? '';
          gap.remove();
        };
      }
      Object.assign(node.style, { position: 'fixed', left: `${left}px`, top: `${top}px`, zIndex: '3', margin: '0' });
    },
  };
}

/**
 * Which controls fit in one row, most needed first, and how far in from the edges they start. + Block always leads;
 * Check page gives way first, then Undo and Redo.
 * @param {number} width @param {number[]} sizes the controls' widths, + Block first
 */
export function fitTools(width, sizes) {
  for (let count = sizes.length; count; count--) {
    const row = sizes.slice(0, count).reduce((sum, size) => sum + size + GAP, -GAP);
    for (const edge of [16, 8]) if (row + 2 * edge <= width) return { count, edge };
  }
  return { count: 0, edge: 0 };
}

/**
 * Mount after the header and the editor's bar are laid out.
 * @param {{ doc: Document, editor: HTMLElement, inspector?: Element | null }} ctx
 */
export function mountPinnedTools({ doc, editor, inspector }) {
  const win = doc.defaultView;
  const find = (/** @type {string} */ selector) => /** @type {HTMLElement | null} */ (doc.querySelector(selector));
  const add = find('[data-slot=agility-block-popover] ui-popover-trigger > button');
  const edit = /** @type {HTMLElement | null} */ (editor.querySelector('[data-slot=agility-bar] > ui-toolbar'));
  const check = find('#check > button'), said = doc.getElementById('proof-state');
  if (!win?.requestAnimationFrame || !win.ResizeObserver || !add || !edit || !check) return;
  const tools = [tool(add), tool(edit, /** @type {HTMLElement} */ (edit.parentElement)), tool(check)];
  const strip = doc.createElement('div'), state = doc.createElement('span');
  strip.dataset.slot = 'agility-pinned-bar';
  // The state is read where it stands, in Proof; here it is for the eye only.
  strip.setAttribute('aria-hidden', 'true');
  strip.hidden = true;
  strip.style.cssText = 'position: fixed; top: 0; z-index: 2; display: flex; align-items: center;'
    + ' justify-content: flex-end; box-sizing: border-box; font-size: 0.875rem; white-space: nowrap;'
    + ' background: var(--ui-background); border-bottom: 1px solid var(--ui-input)';
  strip.append(state);
  doc.body.append(strip);

  let high = 0, count = 0, edge = 0;
  const place = () => {
    const [first, history, last] = tools;
    // Once + Block has left the window, the strip takes over; before that the header is still there to use.
    const shown = high > 0 && first.place().bottom < EDGE;
    strip.hidden = !shown;
    if (!shown) { for (const each of tools) each.free(); return; }
    const { left } = editor.getBoundingClientRect(), width = editor.clientWidth;
    const top = (/** @type {{ high: number }} */ { high: own }) => (high - 1 - own) / 2;
    first.pin(left + edge, top(first));
    // Undo and Redo join as the editor's bar reaches the strip: until then they are in view where they stand.
    if (count > 1 && history.place().top < high) history.pin(left + edge + first.wide + GAP, top(history));
    else history.free();
    if (count > 2) last.pin(left + width - edge - last.wide, top(last));
    else last.free();
    const used = 2 * edge + tools.reduce((sum, { wide }) => sum + wide + GAP, 0);
    const rem = parseFloat(win.getComputedStyle(doc.documentElement).fontSize) || 16;
    state.hidden = count < 3 || width - used < WORDS * rem;
    Object.assign(strip.style, { left: `${left}px`, width: `${width}px`, height: `${high}px`,
      paddingInlineEnd: `${edge + last.wide + 2 * GAP}px` });
  };
  const fit = () => {
    for (const each of tools) { each.free(); each.measure(); }
    ({ count, edge } = tools[0].wide ? fitTools(editor.clientWidth, tools.map(({ wide }) => wide))
      : { count: 0, edge: 0 });
    const tall = Math.ceil(Math.max(0, ...tools.slice(0, count).map((each) => each.high))) + 2 * EDGE + 1;
    high = count && tall <= win.innerHeight * SHARE ? tall : 0;
    // The browser keeps this clear when it brings a caret, a focused control or a block in.
    doc.documentElement.style.setProperty(PAD, high ? `${high + RING}px` : '');
    place();
  };
  let queued = 0, all = false;
  const queue = (/** @type {boolean} */ measure) => {
    all ||= measure;
    queued ||= win.requestAnimationFrame(() => {
      queued = 0;
      if (all) fit(); else place();
      all = false;
    });
  };
  win.addEventListener('scroll', () => queue(false), { passive: true });
  win.addEventListener('resize', () => queue(true));
  const sizes = new win.ResizeObserver(() => queue(true));
  for (const node of [editor, find('.top')]) if (node) sizes.observe(node);
  const say = () => { state.textContent = said?.textContent ?? ''; };
  if (said) new win.MutationObserver(say).observe(said, { childList: true, characterData: true, subtree: true });
  say();
  keepClear(doc, win, editor, inspector, () => (strip.hidden ? undefined : strip.getBoundingClientRect()));
  fit();
}

/**
 * Focus that arrives by a key or from the page itself (a new block, one moved up) without a scroll of the browser's
 * own is brought out from under the strip, once per arrival: never after the author's own scroll, and never on a press,
 * where the author already sees what they pressed. Nothing moves when it would end under the inspector sheet instead.
 * @param {Document} doc @param {Window & typeof globalThis} win @param {HTMLElement} editor
 * @param {Element | null | undefined} inspector @param {() => DOMRect | undefined} cover the strip, while it shows
 */
function keepClear(doc, win, editor, inspector, cover) {
  let pressed = false;
  /** @type {unknown} */ let last;
  for (const type of ['pointerdown', 'pointerup', 'pointercancel']) {
    win.addEventListener(type, () => { pressed = type === 'pointerdown'; }, true);
  }
  const clear = () => {
    const over = cover(), target = doc.activeElement;
    if (!over || !target?.closest('main') || target.closest('ui-popover-content')) return;
    const { top, bottom, left } = target.getBoundingClientRect(), from = over.bottom + RING;
    if (top >= from || bottom <= 0 || left >= over.right) return;
    const sheet = inspector && !inspector.contains(target) && win.getComputedStyle(inspector).bottom !== 'auto'
      ? inspector.getBoundingClientRect().top : Infinity;
    if (bottom - top + from <= Math.min(win.innerHeight, sheet)) {
      win.scrollBy({ top: Math.floor(top - from), behavior: 'instant' });
    }
  };
  // Two frames: the page's own moves run in the first, and the strip takes its place in it.
  const queue = () => win.requestAnimationFrame(() => win.requestAnimationFrame(clear));
  doc.addEventListener('focusin', ({ target }) => {
    const node = /** @type {HTMLElement} */ (target), at = node.dataset?.blockId ?? node;
    const again = at === last;
    last = at;
    if (!pressed && !again) queue();
  });
  editor.addEventListener('bp-agility:ops', queue);
}
