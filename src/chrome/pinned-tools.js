// + Block, Undo, Redo and Check page stay at the top of the window while the author writes further down. An article of
// 1,400 words cost 56,000 px of scrolling, nearly all of it back up to + Block and down again.
// The controls are the page's own, held in place (position: fixed) once their place in the page has scrolled away:
// nothing is copied or moved in the document, so names, Tab order, focus and listeners are as before. An empty box as
// large keeps each one's place, so the page never shifts. Behind them lies one strip, with the page's state in words
// where there is room for it. The strip never lies over the inspector column (1660 px and wider).
// No message moves a control: each stands at its own px, and the words get a box of a fixed size, cut with an
// ellipsis. Nor does a message above the canvas ("Saving…") bring the strip or take it away: that goes by the
// editor's own bar, which the browser keeps where it is in the window while the lines above it come and go.
// The strip leaves with the article, as a bar that sticks inside the editor would: once the canvas has scrolled off the
// window's top, what stands there is the result of a check, the answer to Publish request or a panel, which the page
// or the author went to on purpose, and nothing lies over it.
// Width's tools take the window's top on a phone, where there isn't height for both: the strip gives way while they are
// open.
// index.html and layout.css are at their byte budgets, so the styles are inline, as header-room.js does it.

import { keepClear, setRoom, trackPress } from './pinned-room.js';

/** The gap between two controls, and over and under the tallest one, in px at any text size: the strip stays low. */
const GAP = 8, EDGE = 7;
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
const HELD = ['position', 'left', 'top', 'z-index', 'margin'];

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
 * Holds the tools from the next frame, so the order the page's panels mount in doesn't matter.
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
    + ' background: var(--ui-background); border-bottom: 1px solid var(--ui-border)';
  state.style.cssText = 'min-width: 0; overflow: hidden; text-overflow: ellipsis';
  strip.append(state);
  doc.body.append(strip);

  let high = 0, count = 0, edge = 0, wide = -1, rem = 16;
  const press = trackPress(win);
  const [first, history, last] = tools;
  const top = (/** @type {{ high: number }} */ each) => (high - 1 - each.high) / 2;
  const place = () => {
    // The strip takes over as the editor's bar reaches it. Before that, Undo and Redo are in view where they stand.
    const open = /** @type {HTMLElement | null} */ (editor.querySelector(WIDTH));
    const room = high && open?.style.position !== 'fixed' ? high : 0;
    const shown = room > 0 && history.place().top < top(history) + (strip.hidden ? 0 : SLACK)
      && editor.getBoundingClientRect().bottom > high;
    strip.hidden = !shown;
    setRoom(doc, shown ? high : 0);
    const offset = shown ? UNDER : under;
    if (palette && palette.getAttribute('side-offset') !== offset) palette.setAttribute('side-offset', offset);
    if (!shown) { for (const each of tools) each.free(); return; }
    const { left } = editor.getBoundingClientRect(), width = editor.clientWidth;
    first.pin(left + edge, top(first));
    if (count > 1) history.pin(left + edge + first.wide + GAP, top(history));
    if (count > 2) last.pin(left + width - edge - last.wide, top(last));
    const from = edge + first.wide + history.wide + 3 * GAP, to = edge + last.wide + 2 * GAP;
    state.hidden = count < 3 || width - from - to < WORDS * rem;
    Object.assign(strip.style, { left: `${left}px`, width: `${width}px`, height: `${high}px`,
      paddingInline: state.hidden ? '0' : `${from}px ${to}px` });
  };
  const fit = () => {
    wide = editor.clientWidth;
    rem = parseFloat(win.getComputedStyle(doc.documentElement).fontSize) || 16;
    for (const each of tools) { each.free(); each.measure(); }
    ({ count, edge } = tools[0].wide ? fitTools(wide, tools.map(({ wide }) => wide))
      : { count: 0, edge: 0 });
    const tall = Math.ceil(Math.max(0, ...tools.slice(0, count).map((each) => each.high))) + 2 * EDGE + 1;
    high = count && tall <= win.innerHeight * SHARE ? tall : 0;
    place();
  };
  const held = () => tools.some(({ node }) => node.contains(press.target));
  let queued = 0, all = false;
  const queue = (/** @type {boolean} */ measure) => {
    all ||= measure;
    queued ||= win.requestAnimationFrame(() => {
      queued = 0;
      // A control under a press stays where it was pressed until it is let go.
      if (held()) return;
      if (all) fit(); else place();
      all = false;
    });
  };
  press.onEnd(() => queue(false));
  // At once, and before the key note, which finds its place again on the same scroll. A panel's own scroll moves
  // nothing here.
  win.addEventListener('scroll', ({ target }) => { if (target === doc && !held()) place(); },
    { capture: true, passive: true });
  win.addEventListener('resize', () => queue(true));
  // A line more while someone writes only asks where the strip belongs; a new width, or a control of another size (its
  // font came in), measures again.
  const sizes = new win.ResizeObserver((entries) => {
    queue(editor.clientWidth !== wide || entries.some(({ target }) => tools.some(({ node }) => node === target)));
  });
  for (const node of [editor, editor.closest('main'), ...tools.map((each) => each.node)]) if (node) sizes.observe(node);
  // Width's tools opened or folded.
  new win.MutationObserver(() => queue(false)).observe(editor.querySelector('[data-slot=agility-bar]') ?? editor,
    { subtree: true, attributeFilter: ['hidden'] });
  const say = () => { state.textContent = said?.textContent ?? ''; };
  if (said) new win.MutationObserver(say).observe(said, { childList: true, characterData: true, subtree: true });
  say();
  keepClear(doc, win, editor, inspector, press, (target) => {
    if (!held()) place();
    return tools.some(({ node }) => node.contains(target)) ? 0 : strip.getBoundingClientRect().right;
  });
  // In the next frame, once every panel has mounted: the viewport tools style the editor's bar after the header, and a
  // page opened or loaded again far down holds the tools at once.
  queue(true);
}
