// Ported from fluid-editor@7ad69c00e85dc80323fa14896e551b712e2c337e app/src/editor.js
// Adapted: updateMove's held block, and the Layers list's row, whose copy follows the pointer and flies home while
// the others slide. There the block itself is moved. Here a picture of it is, over the whole page, since the block's
// own box is measured to find the place under the pointer: it stays, dashed, where the block was. An app may have to
// approve the drop, and until it does the picture stays where it was let go. Only what is seen: nothing here is stored.
// On purpose it follows the hand further than Fluid does. Fluid stops the block at its grid. Measured there at 1440 px,
// one shape: the hand 330 px down, the block 316 (its grid grows downwards), 330 px up, the block 39, and 250 px to
// the right, the block 107. A grid that is an article ends right under its last words, so here the hand lost the block
// on every short page. Where it lands goes by the pointer alone (article-flow.js), not by this picture.
import { dragAxis } from '../core/gesture/drag-axis.js';
import { glides, paceOf, SOFT } from './feel.js';
import { isCalm } from './motion.js';
import { PAPER } from './prose.js';
import { openPlace } from './soft-room.js';
import { whenAnswered } from './when-answered.js';

/** @typedef {{ left: number, top: number, right: number, bottom: number }} Edges */
/** The air on the sheet round the words, in px. `BESIDE`: how much of a level line is seen beside it, `RIM`: and how
 * near the window's edge that may come. `PAST`: how much of an upright line is seen above it and below. */
const SIDE = 16, ABOVE = 12, BESIDE = 24, RIM = 4, PAST = 12;
const SHEET = `light-dark(var(--agility-ground, ${PAPER}), var(--ui-muted-hover, var(--ui-muted)))`;
const ON_TOP = '2147483647', UNDER = '2147483646';
const LAYER = { position: 'fixed', left: '0', top: '0', height: '0', minHeight: '0', margin: '0', padding: '0',
  border: '0', display: 'block', background: 'none', overflow: 'visible', zIndex: ON_TOP, pointerEvents: 'none',
  willChange: 'transform' };

const contentOf = (/** @type {Element} */ node) => /** @type {HTMLElement | null} */ (node.firstElementChild);
const idOf = (/** @type {HTMLElement} */ node) => node.dataset.blockId ?? '';
const isWords = (/** @type {Element} */ content) => /^(p|h\d|ul|ol|blockquote)$/.test(content.localName);
/** @param {HTMLElement} canvas */
const blocksOf = (canvas) => /** @type {HTMLElement[]} */ ([...canvas.querySelectorAll('[data-slot="agility-block"]')]);
/** @param {Element | null} node @returns {Edges | undefined} */
const boxOf = (node) => node?.getBoundingClientRect();

/** The sheet of paper that carried words lie on, so that they aren't read together with what is under them. In the dark
 * a shadow isn't seen, so there the sheet is a little lighter than the page. In forced colours only its edge is left.
 * @param {Element} words @param {Edges} at where they are @param {Edges} box their block @param {HTMLElement} [node] */
function sheetFor(words, at, box, node) {
  const sheet = words.ownerDocument.createElement('div');
  sheet.setAttribute('aria-hidden', 'true');
  Object.assign(sheet.style, { position: 'absolute', boxSizing: 'border-box', pointerEvents: 'none',
    left: `${at.left - box.left - (node?.clientLeft ?? 0) - SIDE}px`, width: `${at.right - at.left + 2 * SIDE}px`,
    top: `${at.top - box.top - (node?.clientTop ?? 0) - ABOVE}px`, height: `${at.bottom - at.top + 2 * ABOVE}px`,
    background: SHEET,
    borderRadius: '6px', border: '1px solid var(--ui-border)', boxShadow: '0 4px 14px -4px var(--ui-ring)' });
  return glides(words.ownerDocument) ? softSheet(sheet) : sheet;
}

/** The same paper further up from the page: a soft shade far under it, a close one at its edge, and hardly a line.
 * @param {HTMLElement} sheet */
function softSheet(sheet) {
  const paper = sheet.ownerDocument.createElement('div'), far = sheet.ownerDocument.createElement('div');
  const whole = 'position:absolute;border-radius:10px;';
  far.style.cssText = `${whole}inset:14px 10px 0;opacity:.3;`
    + 'box-shadow:0 14px 34px 0 light-dark(var(--ui-ring-border),transparent)';
  paper.style.cssText = `${whole}inset:0;background:${SHEET};`
    + 'box-shadow:0 0 0 1px var(--ui-ring),0 2px 5px 0 var(--ui-ring)';
  Object.assign(sheet.style, { background: 'none', border: '0', boxShadow: 'none', borderRadius: '10px' });
  sheet.append(far, paper);
  return sheet;
}

/** What comes only when the block has landed: first the flight, `gone`, and then, while the paper goes, back to what it
 * is on the page. @param {Keyframe} gone @param {number} landed how much of the whole time the flight takes */
const comesAfter = (gone, landed) => [{ ...gone }, { ...gone, offset: landed }];

/** While a block flies, the line that lies over all blocks waits too (chosen-frame.js, ../chrome/soft.css).
 * @param {HTMLElement} canvas @param {Animation[]} flights */
function waitForLanding(canvas, flights) {
  const mine = canvas.dataset.flying = String(Number(canvas.dataset.flying ?? 0) + 1);
  Promise.allSettled(flights.map((flight) => flight?.finished)).then(() => {
    if (canvas.dataset.flying === mine) delete canvas.dataset.flying;
  });
}

/** The blocks go from where they were seen to where they are now. All are read before any is moved, so the page is
 * laid out once. @param {HTMLElement} canvas @param {Map<string, Edges>} was @param {Set<string>} held
 * @param {{ land: number, makeRoom: number, ease: string, sheetGoes: number, sheetWaits: number }} [pace] */
export function slide(canvas, was, held, pace = paceOf(canvas.ownerDocument)) {
  const { innerHeight = 0 } = canvas.ownerDocument.defaultView ?? {}, soft = glides(canvas.ownerDocument);
  if (isCalm(canvas.ownerDocument)) return;
  const moves = blocksOf(canvas).flatMap((node) => {
    const from = was.get(idOf(node)), content = contentOf(node), to = boxOf(content);
    const box = boxOf(node);
    if (!from || !to || !box || !content.animate) return [];
    const x = from.left - to.left, y = from.top - to.top;
    const seen = [from, to].some(({ top, bottom }) => bottom > 0 && top < innerHeight);
    return seen && Math.hypot(x, y) >= 1 ? [{ node, content, box, to, x, y, carried: held.has(idOf(node)) }] : [];
  });
  // The words lie on their paper till they have landed, or they would be read together with those they fly over.
  const whole = pace.sheetWaits + pace.sheetGoes, landed = pace.sheetWaits / whole;
  /** @type {Animation[]} */ const flights = [];
  for (const { node, content, box, to, x, y, carried } of moves) {
    const how = { duration: carried ? pace.land : pace.makeRoom, easing: pace.ease };
    const fly = [{ transform: `translate(${x}px, ${y}px)` }, { transform: 'none' }];
    content.animate(fly, how);
    // A block's box is as opaque as the page, and stands where the block will be: it would hide words that glide by.
    // The frame round the chosen one and its handles come when it has landed.
    const over = { zIndex: 2147483645 }, bare = { backgroundColor: 'transparent', borderColor: 'transparent' };
    const parts = carried ? [...node.querySelectorAll('[data-resize]')] : [];
    if (soft && carried) {
      // The keyboard's line is an outline, and it waits as well.
      const gone = { ...bare, outlineColor: 'transparent', boxShadow: 'none' };
      flights.push(node.animate([over, over], whole));
      node.animate(comesAfter(gone, landed), whole);
      for (const part of parts) part.animate(comesAfter({ opacity: 0 }, landed), whole);
    } else {
      const clear = carried ? { ...over, ...bare } : { backgroundColor: 'transparent' };
      node.animate([clear, clear], how);
      for (const part of parts) part.animate([{ opacity: 0 }, { opacity: 0 }], how);
    }
    if (!carried) continue;
    if (!soft && !isWords(content)) continue;
    if (soft) {
      // The open place stays till the block is in it.
      const { place, left, top } = openPlace(canvas.ownerDocument, box, to);
      Object.assign(place.style, { zIndex: '-1', left: `${left - node.clientLeft}px`, top: `${top - node.clientTop}px` });
      node.append(place);
      place.animate([{ opacity: 1 }, { opacity: 0 }], { ...how, fill: 'forwards' }).onfinish = () => place.remove();
    }
    const sheet = sheetFor(content, to, box, node);
    sheet.style.zIndex = '-1';
    node.append(sheet);
    sheet.animate(fly, how);
    const goes = { duration: pace.sheetGoes, delay: pace.sheetWaits, fill: /** @type {const} */ ('forwards') };
    sheet.animate([{ opacity: 1 }, { opacity: 0 }], goes).onfinish = () => sheet.remove();
  }
  if (flights.length) waitForLanding(canvas, flights);
}

/** Where each block is seen. @param {HTMLElement} canvas @returns {Map<string, Edges>} */
export const seen = (canvas) => new Map(blocksOf(canvas).flatMap((node) => {
  const box = boxOf(contentOf(node));
  return box ? [[idOf(node), box]] : [];
}));

/** A picture of `node` where it is seen, in `layer`. @param {HTMLElement} layer @param {HTMLElement} node */
function picture(layer, node) {
  const box = node.getBoundingClientRect(), base = layer.getBoundingClientRect();
  const copy = /** @type {HTMLElement} */ (node.cloneNode(true));
  // What is written and not yet in the page isn't cloned.
  const texts = node.querySelectorAll('textarea, input');
  copy.querySelectorAll('textarea, input').forEach((text, i) => {
    /** @type {HTMLInputElement} */ (text).value = /** @type {HTMLInputElement} */ (texts[i]).value;
  });
  copy.removeAttribute('data-selected');
  copy.setAttribute('aria-selected', 'false');
  // A place as wide as the block's own: its measures in per cent go by that.
  const place = node.ownerDocument.createElement('div');
  Object.assign(place.style, { position: 'absolute', left: `${box.left - base.left}px`,
    top: `${box.top - base.top}px`, width: `${box.width}px` });
  Object.assign(copy.style, { boxSizing: 'border-box', margin: '0', gridArea: 'auto', background: 'none',
    height: `${box.height}px` });
  // An article gives its own blocks their column, and the words under a picture their type (../chrome/layout.css).
  const { article } = layer.dataset;
  if (article !== undefined) place.dataset.article = article;
  const words = contentOf(node);
  const soft = glides(node.ownerDocument);
  if (words && (soft || isWords(words))) {
    const sheet = sheetFor(words, words.getBoundingClientRect(), box);
    place.append(sheet);
    // The words don't move as they are taken: the paper comes in under them.
    if (soft) sheet.animate?.([{ opacity: 0 }, { opacity: 1 }], { duration: SOFT.lift, easing: SOFT.liftEase });
  }
  // The hand has it: neither its handle nor those of its size.
  for (const part of copy.querySelectorAll('[data-grip], [data-resize]')) part.remove();
  place.append(copy);
  layer.append(place);
  return copy;
}

/** Takes `nodes` in the hand. @param {HTMLElement} canvas @param {HTMLElement[]} nodes @param {boolean} copy they stay
 * where they are, and what is let go is new @param {boolean} [bare] the others make room (soft-room.js), and an open
 * place stands where the dashed line would */
export function holdBlocks(canvas, nodes, copy, bare = false) {
  const win = canvas.ownerDocument.defaultView, grid = canvas.getBoundingClientRect(), held = new Set(nodes.map(idOf));
  const start = win?.scrollY ?? 0, scrolled = () => (win?.scrollY ?? 0) - start;
  // Drawn as the canvas is, with its type and its measures, and nothing else of it.
  const layer = /** @type {HTMLElement} */ (canvas.cloneNode(false));
  for (const name of ['id', 'role', 'tabindex', 'aria-label', 'aria-description']) layer.removeAttribute(name);
  layer.setAttribute('aria-hidden', 'true');
  layer.inert = true;
  layer.dataset.held = '';
  Object.assign(layer.style, LAYER, { width: `${grid.width}px` });
  canvas.after(layer);
  const copies = nodes.map((node) => picture(layer, node));
  const parts = nodes.flatMap((node) => {
    const content = contentOf(node), at = boxOf(content), own = boxOf(node);
    return content && at && own ? [{ at, own, words: isWords(content) }] : [];
  });
  // Between these a level line comes out on both sides of what is in the hand.
  const beside = { left: Math.max(RIM, Math.min(...parts.map(({ at }) => at.left)) - SIDE - BESIDE),
    right: Math.min((win?.innerWidth ?? Infinity) - RIM,
      Math.max(...parts.map(({ at }) => at.right)) + SIDE + BESIDE) };
  // For a line over a picture in the hand, or over the page (landing-line.js). It stands on the page, and scrolls with
  // it.
  const above = canvas.ownerDocument.createElement('div');
  above.setAttribute('aria-hidden', 'true');
  above.dataset.above = '';
  Object.assign(above.style, { position: 'absolute', height: '0', width: '0', pointerEvents: 'none',
    zIndex: ON_TOP });
  layer.after(above);
  const old = nodes.map(({ style }) => ({ outline: style.outline, opacity: style.opacity }));
  const show = (/** @type {boolean} */ on) => nodes.forEach((node, i) => {
    Object.assign(node.style, on ? old[i] : { outline: bare ? '0' : '1px dashed var(--ui-ring-border)', opacity: '1' });
    if (copy) return;
    for (const part of /** @type {Iterable<HTMLElement>} */ (node.children)) {
      part.style.visibility = on ? '' : 'hidden';
    }
  });
  show(false);
  /** @type {(() => void) | undefined} */ let stopWaiting;
  /** @type {{ end: () => void } | undefined} */ let room;

  function release() {
    stopWaiting?.();
    stopWaiting = undefined;
    room?.end();
    room = undefined;
    layer.remove();
    above.remove();
    show(true);
  }

  /** From where they were seen to where they are. @param {Map<string, Edges>} was */
  function land(was) {
    const carried = copies.map((each) => boxOf(contentOf(each)));
    release();
    if (!copy) nodes.forEach((node, i) => { if (carried[i]) was.set(idOf(node), carried[i]); });
    else {
      // The ones that were taken never left. The new ones come from the hand, in the same order.
      held.clear();
      const fresh = blocksOf(canvas).filter((node) => !was.has(idOf(node)));
      fresh.forEach((node, i) => { if (carried[i]) { was.set(idOf(node), carried[i]); held.add(idOf(node)); } });
    }
    slide(canvas, was, held);
  }

  return {
    above,
    /** The room the others have made. It is there till the drop is drawn. @param {{ end: () => void }} made */
    keep(made) { room = made; },
    pictures: parts.some(({ words }) => !words),
    /** How far a level line must reach, unless only pictures are in the hand: then it lies over them. */
    beside: parts.some(({ words }) => words) ? beside : undefined,
    /** How much longer than its block an upright line is, up and down, to come out of the sheet. */
    past: parts.map(({ at, own, words }) => [at.top - own.top, own.bottom - at.bottom]
      .map((air) => words ? Math.max(0, ABOVE + PAST - air) : 0)),
    /** Puts what is in `above` under what is in the hand, or over it. @param {boolean} under */
    lay(under) { above.style.zIndex = under ? UNDER : ON_TOP; },
    /** @param {number} dx @param {number} dy how far the pointer has come in the window @param {boolean} shift */
    follow(dx, dy, shift) {
      const down = scrolled(), axis = dragAxis(dx, dy + down, shift);
      const x = axis === 'cols' ? 0 : dx;
      const y = axis === 'rows' ? 0 : dy + down;
      // On whole pixels of the screen, so the words stay sharp in the hand.
      const dots = win?.devicePixelRatio || 1, whole = (/** @type {number} */ at) => Math.round(at * dots) / dots;
      layer.style.transform = `translate(${whole(x)}px, ${whole(y - down)}px)`;
    },
    /** They are let go. `store` stores the drop; without it they fly home.
     * @param {() => void} [store] @param {() => boolean} [waits] whether an app has the drop, and hasn't answered */
    letGo(store, waits) {
      const was = seen(canvas);
      store?.();
      stopWaiting = whenAnswered(canvas, nodes[0], store && waits, () => land(was));
    },
    release,
  };
}
