// jsdom moves nothing by itself. Here what flies on the page has a clock that stands until the test moves it, and the
// browser's own curve, so a test can stop anywhere on the way and read what is seen there
// (test/landing-one-motion.test.mjs).
import { view } from './held-saves.mjs';

/** How far CSS's `ease`, cubic-bezier(.25, .1, .25, 1), has come at the share `t` of its time. @param {number} t */
export function ease(t) {
  if (t <= 0 || t >= 1) return Math.max(0, Math.min(1, t));
  const at = (/** @type {number} */ a, /** @type {number} */ b, /** @type {number} */ s) =>
    3 * (1 - s) ** 2 * s * a + 3 * (1 - s) * s * s * b + s ** 3;
  let low = 0, high = 1;
  for (let i = 0; i < 50; i++) {
    const s = (low + high) / 2;
    if (at(0.25, 0.25, s) < t) low = s; else high = s;
  }
  return at(0.1, 1, low);
}

/** From now on, over what a page's own stand-ins say of where things are. */
export function startClock() {
  const own = view.HTMLElement.prototype, any = view.Element.prototype, { animate } = own;
  const { getBoundingClientRect } = any;
  let now = 0;
  /** @type {any[]} */ let runs = [], /** @type {any[]} */ broken = [];
  const over = (/** @type {any} */ run) => now >= run.start + run.delay + run.duration;
  own.animate = /** @type {any} */ (function fly(/** @type {any[]} */ keys, /** @type {any} */ how) {
    const last = keys.at(-1);
    // What is worked out below holds only for what ends at its place, and for a shadow that goes.
    if ('transform' in last && last.transform !== 'none') throw new Error(`Ends beside its place: ${last.transform}`);
    if ('boxShadow' in last && last.boxShadow !== 'none') throw new Error(`Keeps a shadow: ${last.boxShadow}`);
    const { duration, delay = 0, easing = 'linear', fill = 'none' } = how;
    if (!['ease', 'linear'].includes(easing)) throw new Error(`No such curve here: ${easing}`);
    const run = { on: this, keys, start: now, duration, delay, easing, fill, told: false,
      onfinish: /** @type {(() => void) | null} */ (null), oncancel: /** @type {(() => void) | null} */ (null),
      get startTime() { return run.start; }, set startTime(ms) { run.start = ms; },
      cancel() {
        if (runs.includes(run)) broken.push(run);
        runs = runs.filter((each) => each !== run);
      } };
    runs.push(run);
    return run;
  });
  /** The last one that gives `on` its `name` now, and how far that has come.
   * @param {any} on @param {string} name @returns {{ keys: any[], part: number } | undefined} */
  const given = (on, name) => runs.filter((run) => run.on === on && run.keys.some((key) => name in key))
    .flatMap((run) => {
      const t = (now - run.start - run.delay) / run.duration;
      if (t < 0 || (t >= 1 && run.fill !== 'forwards')) return [];
      return [{ keys: run.keys, part: run.easing === 'ease' ? ease(t) : Math.min(1, t) }];
    }).at(-1);
  /** How many px it is seen beside its place. @param {any} on @returns {[number, number]} */
  function offset(on) {
    const { keys, part } = given(on, 'transform') ?? { keys: [{}], part: 1 };
    const [, x, y] = /^translate\((.+)px, (.+)px\)$/.exec(keys[0].transform ?? '') ?? [];
    return [Number(x ?? 0) * (1 - part), Number(y ?? 0) * (1 - part)];
  }
  any.getBoundingClientRect = /** @type {any} */ (function rect() {
    const { left, top, width, height } = getBoundingClientRect.call(this);
    let [x, y] = [left, top];
    for (let at = this; at; at = at.parentElement) {
      const [dx, dy] = offset(at);
      x += dx;
      y += dy;
    }
    return { left: x, top: y, width, height, right: x + width, bottom: y + height };
  });
  return {
    offset,
    opacity(/** @type {any} */ on) {
      const { keys, part } = given(on, 'opacity') ?? { keys: [{ opacity: Number(on.style.opacity || 1) }], part: 0 };
      return keys[0].opacity + (keys.at(-1).opacity - keys[0].opacity) * part;
    },
    /** Whether what is under it is seen through it. */
    clear: (/** @type {any} */ on) => given(on, 'backgroundColor')?.keys[0].backgroundColor === 'transparent',
    /** How much of its own shadow it has. */
    shadow: (/** @type {any} */ on) => 1 - (given(on, 'boxShadow')?.part ?? 0),
    /** How long each that moves or changes `on` takes, in ms. */
    lasts: (/** @type {any} */ on) => runs.filter((run) => run.on === on).map((run) => run.delay + run.duration),
    /** How many on the page are not over yet. */
    flying: () => runs.filter((run) => run.on.isConnected && !over(run)).length,
    /** Something else breaks off what moves or changes `on`. */
    breakOff: (/** @type {any} */ on) => runs.filter((run) => run.on === on).forEach((run) => run.cancel()),
    /** The frame at `ms`: those that are broken off or over by then tell of it first, as in a browser, and then it is
     * drawn. */
    to(/** @type {number} */ ms) {
      now = ms;
      for (const run of broken.splice(0)) run.oncancel?.();
      const end = (/** @type {any} */ run) => run.start + run.delay + run.duration;
      for (const run of runs.filter((each) => over(each) && !each.told).sort((a, b) => end(a) - end(b))) {
        if (!runs.includes(run)) continue;
        run.told = true;
        run.onfinish?.();
      }
    },
    stop() {
      Object.assign(own, { animate });
      any.getBoundingClientRect = getBoundingClientRect;
    },
  };
}
/** @typedef {ReturnType<typeof startClock>} Clock */

/** What is seen of a block, and of the paper under its words. @param {Clock} clock @param {any} node */
export function look(clock, node) {
  const papers = [...node.children].filter((part) => part.style.zIndex === '-1');
  return { offset: clock.offset(node.firstElementChild), clear: clock.clear(node),
    handles: [...node.querySelectorAll('[data-resize]')].map(clock.opacity),
    papers: papers.map((paper) => ({ offset: clock.offset(paper), opacity: clock.opacity(paper),
      shadow: clock.shadow(paper) })) };
}
