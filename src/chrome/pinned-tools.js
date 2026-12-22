// + Block, Undo, Redo and Check page stay at the top of the window while the author writes further down. An article of
// 1,400 words cost 56,000 px of scrolling, nearly all of it back up to + Block and down again.
// The controls are the page's own, held in place (position: fixed) once their place in the page has scrolled away:
// nothing is copied or moved in the document, so names, Tab order, focus and listeners are as before. An empty box as
// large keeps each one's place, so the page never shifts. Behind them lies one strip, with the page's state in words
// where there is room for it. The strip never lies over the inspector column (1660 px and wider).
// No message moves a control: each stands at its own px, and the words get a box of a fixed size, cut with an
// ellipsis. Nor does a message above the canvas ("Saving…") bring the strip or take it away: that goes by the
// editor's own bar, which the browser keeps where it is in the window while the lines above it come and go.
// Width's tools take the window's top on a phone, where there isn't height for both: the strip gives way while they are
// open.
// index.html and layout.css are at their byte budgets, so the styles are inline, as header-room.js does it.

/** The gap between two controls, and over and under the tallest one, in px at any text size: the strip stays low. */
const GAP = 8, EDGE = 7;
/** A focus ring with some ground round it: what is brought in under the strip keeps this clear. */
const RING = 8;
/** The strip takes at most this share of the window's height; a window shorter than that keeps it away. */
const SHARE = 1 / 5;
/** How far down the editor's bar must come before the strip lets go, so a px of rounding never does it. */
const SLACK = 8;
/** The least room worth starting the state's words in, in rem. */
const WORDS = 9;
/** Width's open tools; they lie fixed over the canvas where the window is small (viewport-bar.js). */
const WIDTH = '[data-slot=agility-viewport-tools]:not([hidden])';
/** How far under + Block its palette opens while it is held: clear of the strip's lower edge. */
const UNDER = '18';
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
        gap.style.cssText = `flex: none; display: inline-block; vertical-align: top; width: ${this.wide}px;`
          + ` height: ${this.high}px`;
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
  const palette = find('[data-slot=agility-block-popover] ui-popover-content');
  const under = palette?.getAttribute('side-offset') ?? '0';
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
  state.style.cssText = 'min-width: 0; overflow: hidden; text-overflow: ellipsis';
  strip.append(state);
  doc.body.append(strip);

  let high = 0, count = 0, edge = 0, pressed = false;
  const [first, history, last] = tools;
  const top = (/** @type {{ high: number }} */ each) => (high - 1 - each.high) / 2;
  const place = () => {
    // The strip takes over as the editor's bar reaches it. Before that, Undo and Redo are in view where they stand.
    const open = /** @type {HTMLElement | null} */ (editor.querySelector(WIDTH));
    const room = high && open?.style.position !== 'fixed' ? high : 0;
    // The browser keeps this clear when it brings a caret, a focused control or a block in.
    const pad = room ? `${room + RING}px` : '', root = doc.documentElement.style;
    if (root.getPropertyValue(PAD) !== pad) root.setProperty(PAD, pad);
    const shown = room > 0 && history.place().top < top(history) + (strip.hidden ? 0 : SLACK);
    strip.hidden = !shown;
    const offset = shown ? UNDER : under;
    if (palette && palette.getAttribute('side-offset') !== offset) palette.setAttribute('side-offset', offset);
    if (!shown) { for (const each of tools) each.free(); return; }
    const { left } = editor.getBoundingClientRect(), width = editor.clientWidth;
    first.pin(left + edge, top(first));
    if (count > 1) history.pin(left + edge + first.wide + GAP, top(history));
    if (count > 2) last.pin(left + width - edge - last.wide, top(last));
    const from = edge + first.wide + history.wide + 3 * GAP, to = edge + last.wide + 2 * GAP;
    const rem = parseFloat(win.getComputedStyle(doc.documentElement).fontSize) || 16;
    state.hidden = count < 3 || width - from - to < WORDS * rem;
    Object.assign(strip.style, { left: `${left}px`, width: `${width}px`, height: `${high}px`,
      paddingInline: state.hidden ? '0' : `${from}px ${to}px` });
  };
  const fit = () => {
    for (const each of tools) { each.free(); each.measure(); }
    ({ count, edge } = tools[0].wide ? fitTools(editor.clientWidth, tools.map(({ wide }) => wide))
      : { count: 0, edge: 0 });
    const tall = Math.ceil(Math.max(0, ...tools.slice(0, count).map((each) => each.high))) + 2 * EDGE + 1;
    high = count && tall <= win.innerHeight * SHARE ? tall : 0;
    place();
  };
  let queued = 0, all = false;
  const queue = (/** @type {boolean} */ measure) => {
    all ||= measure;
    queued ||= win.requestAnimationFrame(() => {
      queued = 0;
      // A control under a press stays where it was pressed until it is let go.
      if (pressed) return;
      if (all) fit(); else place();
      all = false;
    });
  };
  doc.addEventListener('pointerdown', ({ target }) => {
    pressed = tools.some(({ node }) => node.contains(/** @type {Node} */ (target)));
  }, true);
  for (const type of ['pointerup', 'pointercancel']) {
    doc.addEventListener(type, () => { if (pressed) { pressed = false; queue(false); } }, true);
  }
  win.addEventListener('scroll', () => queue(false), { passive: true });
  win.addEventListener('resize', () => queue(true));
  const sizes = new win.ResizeObserver(() => queue(true));
  for (const node of [editor, find('.top')]) if (node) sizes.observe(node);
  // Width's tools opened or folded.
  new win.MutationObserver(() => queue(false)).observe(editor.querySelector('[data-slot=agility-bar]') ?? editor,
    { subtree: true, attributeFilter: ['hidden'] });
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
