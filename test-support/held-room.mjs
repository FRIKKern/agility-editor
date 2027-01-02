// The article of held-article.mjs, where the page after a drop, drawn out of sight, can be read too. Each block is
// where its style puts it. Nothing moves by a clock: what glides is written down, and is there when the test says so.
import { article, open, quiet, sleep, view } from './held-article.mjs';
import { liesOver, partOf, valueOf } from './what-is-seen.mjs';

export { article, quiet, sleep, view };
const TOP = 100, COLUMN = 30, WIDE = 480;
/** The air of the sheet round what lies on it. */
const SIDE = 16, ABOVE = 12;
/** Of each block: the air over its words and under them. */
export const AIR = 8;
const box = (/** @type {number} */ left, /** @type {number} */ top, /** @type {number} */ width,
  /** @type {number} */ height) => ({ left, top, width, height, right: left + width, bottom: top + height });
const movedBy = (/** @type {any} */ { style }) => (/translate\(([-\d.]+)px, ([-\d.]+)px\)/.exec(style.transform)
  ?? [0, 0, 0]).slice(1).map(Number);

/** @param {import('node:test').TestContext} t @param {number} count @param {Parameters<typeof open>[2] &
 *   { tall?: Record<string, number>, calm?: boolean, sees?: number[] }} [how] `tall`: how much higher a block is on the
 * page than out of sight, as with words in it that aren't stored. `sees`: from where to where, from left to right, the
 * page is seen in an editor it is wider than */
export function openRoom(t, count, how = {}) {
  const low = [...how.high ?? Array(count).fill(80)], high = low.map((each, i) => each + (how.tall?.[`b${i}`] ?? 0));
  const page = open(t, count, { ...how, high });
  const { editor, canvas, bands } = page, before = view.Element.prototype.getBoundingClientRect;
  const lowIn = (/** @type {string} */ id) => low[Number(id.slice(1))];
  view.Element.prototype.getBoundingClientRect = /** @type {any} */ (function rect() {
    const own = this.closest('[data-block-id]'), on = own?.parentElement;
    const words = (/** @type {any} */ at) => own === this ? at : box(at.left, at.top + AIR, at.width,
      at.height - 2 * AIR);
    if (!this.isConnected) return box(0, 0, 0, 0);
    if (this === editor && how.sees) return box(how.sees[0], 0, how.sees[1] - how.sees[0], 5000);
    if (canvas.contains(this) && own) {
      const at = before.call(own), ways = [movedBy(own), flown(own)];
      if (own.firstElementChild === this) ways.push(flown(this));
      const [x, y] = [0, 1].map((i) => ways.reduce((sum, way) => sum + way[i], 0));
      return words(box(at.left + x, at.top + y, at.width, at.height));
    }
    if (this.closest('[data-past]')) {
      if (!own) return box(0, 0, 720, 0);
      const [x, y] = movedBy(on), at = bands().find((/** @type {any} */ { id }) => id === own.dataset.blockId);
      return words(box(parseFloat(on.style.left) + x, parseFloat(on.style.top) + y, WIDE, at?.high ?? 0));
    }
    if (this.closest('[data-held]')) return own ? words(before.call(own)) : before.call(this);
    // The page after a drop, out of sight: only the places in it change.
    const stage = this.closest('[data-slot=agility-canvas]');
    if (!stage || stage === canvas) return before.call(this);
    if (!own) return box(0, 0, 24 * COLUMN, 1000);
    const row = (/** @type {any} */ node) => Number(node.dataset.area.split(',')[0]);
    const top = [...stage.children].filter((each) => row(each) < row(own))
      .reduce((sum, each) => sum + lowIn(each.dataset.blockId), 0);
    return words(box((Number(own.dataset.area.split(',')[1]) - 1) * COLUMN, top, WIDE, lowIn(own.dataset.blockId)));
  });
  /** @type {any[]} */ const running = [];
  /** How far from its place what a block shows is seen, once the test has let some time go. @param {any} node */
  const flown = (node) => running.filter((one) => one.node === node && one.currentTime && one.keys[0].transform)
    .reduce((sum, one) => movedBy({ style: one.keys[0] }).map((each, i) => sum[i] + each * (1 - partOf(one))), [0, 0]);
  view.HTMLElement.prototype.animate = /** @type {any} */ (function animate(/** @type {any} */ keys,
    /** @type {any} */ given) {
    const how = typeof given === 'number' ? { duration: given } : given;
    const one = { node: this, id: this.closest('[data-block-id]')?.dataset.blockId, keys, how, currentTime: 0,
      effect: { getComputedTiming: () => ({ progress: partOf(one) }) }, onfinish() {}, oncancel() {}, cancel() {
        if (!running.includes(one)) return;
        running.splice(running.indexOf(one), 1);
        one.oncancel();
      } };
    running.push(one);
    return one;
  });
  const { matchMedia } = view;
  view.matchMedia = /** @type {any} */ ((/** @type {string} */ asked) => ({ matches: !!how.calm
    && asked.includes('reduced-motion'), addEventListener() {}, removeEventListener() {} }));
  /** @type {(() => void)[]} */ const sized = [], { ResizeObserver: Observer } = /** @type {any} */ (view);
  /** @type {any} */ (view).ResizeObserver = class {
    constructor(/** @type {() => void} */ tell) { this.tell = tell; }
    observe(/** @type {any} */ node) { if (node === canvas) sized.push(this.tell); }
    unobserve() {}
    disconnect() { if (sized.includes(this.tell)) sized.splice(sized.indexOf(this.tell), 1); }
  };
  t.after(() => {
    view.matchMedia = matchMedia;
    /** @type {any} */ (view).ResizeObserver = Observer;
  });
  const wordsOf = (/** @type {any} */ node) => node.querySelector('textarea')?.value
    ?? node.firstElementChild.textContent;
  const place = () => canvas.querySelector('[data-slot=agility-place]');
  const value = (/** @type {any} */ node, /** @type {string} */ name) => valueOf(running, node, name);
  const SHEET = '[aria-hidden=true]:not([data-resize], [data-grip], [data-slot])';
  /** The paper under `block`, in `from`: where each sheet of it is from the block's corner, how much of it is seen, and
   * whether what the block shows is over it. @param {any} block @param {any} from @param {any} root */
  const papers = (block, from, root) => [...from.querySelectorAll(SHEET)].filter((each) => each.style.left)
    .map((sheet) => {
      const at = { left: 0, top: 0, seen: Number(value(sheet, 'opacity') ?? 1),
        under: liesOver(root, block.firstElementChild, sheet, (node) => value(node, 'zIndex')) };
      for (let each = sheet; each !== from; each = each.parentElement) {
        at.left += parseFloat(each.style.left) || 0;
        at.top += parseFloat(each.style.top) || 0;
      }
      return at;
    });
  return { ...page, running,
    /** A block gets another height by itself, as where the window is made smaller. @param {number} i
     * @param {number} by */
    grow(i, by) {
      high[i] += by;
      low[i] += by;
      for (const tell of [...sized]) tell();
    },
    /** All that glides is there. */
    async rest() {
      for (const one of running.splice(0)) { one.currentTime = 1000; one.onfinish(); }
      await quiet();
    },
    /** So much time goes, in ms, and what glides has come so much further. @param {number} ms */
    pass(ms) { for (const one of running) one.currentTime += ms; },
    /** The paper that `id` lies on in the hand, or on its way over it. @param {string} id @param {string} [where] */
    inHand(id, where = 'held') {
      const layer = editor.querySelector(`[data-${where}]`), copy = layer.querySelector(`[data-block-id=${id}]`);
      return papers(copy, copy.parentElement, layer);
    },
    /** What is seen of `id` on the page right now: its paper, its frame ('own' when nothing has it away), the line
     * where it was taken, and how much of its handles. @param {string} id */
    looks(id) {
      const node = page.node(id), own = (/** @type {string} */ name) => value(node, name) ?? 'own';
      return { paper: papers(node, node, canvas), frame: own('borderColor'), line: own('outlineColor'),
        handles: [...node.querySelectorAll('[data-resize]')].map((each) => value(each, 'opacity') ?? 1) };
    },
    /** The words of each block on the canvas, by its id. */
    words: () => [...canvas.querySelectorAll('[data-slot=agility-block]')].map((node) =>
      [node.dataset.blockId, wordsOf(node)]),
    /** The sheet in the hand. */
    card() {
      const all = [...editor.querySelectorAll('[data-held] [data-block-id]')]
        .map((node) => node.firstElementChild.getBoundingClientRect());
      return { top: Math.min(...all.map((at) => at.top)) - ABOVE,
        bottom: Math.max(...all.map((at) => at.bottom)) + ABOVE, left: Math.min(...all.map((at) => at.left)) - SIDE,
        right: Math.max(...all.map((at) => at.right)) + SIDE };
    },
    /** How much is seen, in px, of the sides of the frame where `id` lands: of its left one and of its right one. Only
     * in what the editor shows of the page, and not where what is in the hand lies over it. @param {string} id */
    framed(id) {
      const copy = editor.querySelector(`[data-held] [data-block-id=${id}]`), [from, to] = how.sees ?? [0, 24 * COLUMN];
      const { left, right } = copy.firstElementChild.getBoundingClientRect(), air = this.inHand(id).length && SIDE + 1;
      const px = (/** @type {any} */ node, /** @type {string} */ name) => parseFloat(node.style[name]) || 0;
      const all = [...editor.querySelectorAll('[data-slot=agility-ghost], [data-ahead]')].filter(({ style }) =>
        style.visibility !== 'hidden' && style.border.startsWith('3px'));
      const dots = (/** @type {(node: any) => number} */ start) => [0, 1, 2].filter((i) => all.some((node) => {
        const x = start(node) + i, over = node.dataset.ahead !== undefined;
        return x >= from && x < to && (over || x < left - air || x >= right + air);
      })).length;
      return [dots((node) => px(node, 'left')), dots((node) => px(node, 'left') + px(node, 'width') - 3)];
    },
    /** The words of the others, and which of them have a picture over the hand. @param {string[]} held */
    others: (held) => [...canvas.querySelectorAll('[data-slot=agility-block]')].filter((node) =>
      !held.includes(node.dataset.blockId)).map((node) => ({ id: node.dataset.blockId,
      ...node.firstElementChild.getBoundingClientRect(), seen: node.style.opacity !== '0',
      over: !!editor.querySelector(`[data-past] [data-block-id="${node.dataset.blockId}"]`) })),
    /** Where the place is on the page, once it is seen. */
    place() {
      const at = place(), waits = running.some((one) => one.node === at);
      if (!at || waits) return null;
      const top = parseFloat(at.style.top) + movedBy(at)[1] + TOP - view.scrollY;
      return { top, bottom: top + parseFloat(at.style.height) };
    },
    /** What a drag has put on the page and not taken away. */
    left() {
      const out = [...editor.querySelectorAll('[data-held], [data-above], [data-past], [data-slot=agility-place],'
        + '[data-slot=agility-ghost], [data-slot=agility-block] > [aria-hidden=true]:not([data-resize], [data-grip])')]
        .map((node) => Object.keys(node.dataset).join() || node.localName);
      for (const node of canvas.querySelectorAll('[data-slot=agility-block]')) {
        const { transform, opacity, outline, background, borderColor, boxShadow } = node.style;
        const styles = { transform, opacity, outline, background, borderColor, boxShadow,
          hidden: node.firstElementChild.style.visibility };
        for (const [name, value] of Object.entries(styles)) if (value) out.push(`${node.dataset.blockId} ${name}`);
      }
      return out;
    } };
}
