// What happened round a press, for the message of a check that saw nothing come of it. `pressInView` knows only that
// the press went down on the control. A control takes a press on `click`, and the browser sends that to what was under
// the pointer both down and up: if the page moved in between, the click went elsewhere. So this says where each part
// of the press landed, whether the control told of a new value, and where things stood each time something moved.
import { pressInView } from './chrome-env.mjs';

// Runs in the page. It only listens and measures.
function follow(selector) {
  const page = /** @type {any} */ (window), from = performance.now(), stop = new AbortController();
  page.pressTrace?.stop();
  /** @type {string[]} */ let lines = [];
  const tag = (node) => (node?.outerHTML ? `${node.outerHTML.split('>')[0].slice(0, 120)}>` : 'the page');
  const at = (/** @type {string} */ part) => {
    const r = document.querySelector(part)?.getBoundingClientRect();
    return r ? `${r.x.toFixed(1)},${r.y.toFixed(1)} ${r.width.toFixed(1)}x${r.height.toFixed(1)}` : 'none';
  };
  const stands = () => `control ${at(selector)}; top row ${at('.top')}; preview ${at('#tui-preview')} scrolled ${
    document.querySelector('#tui-preview')?.scrollTop}; page scrolled ${scrollY}; said "${
    document.querySelector('[data-slot=agility-said-line]')?.textContent.trim().slice(0, 80)}"`;
  let last = '';
  const note = (/** @type {string} */ what) => {
    last = stands();
    if (lines.length < 60) lines.push(`${(performance.now() - from).toFixed(1)} ms ${what}: ${last}`);
  };
  const types = ['pointerdown', 'pointerup', 'pointercancel', 'click', 'valuechange', 'focusin', 'scroll'];
  for (const type of types) addEventListener(type, (event) => {
    // Of what was before the press, the end is enough.
    if (type === 'pointerdown') lines = lines.slice(-6);
    const { target, detail } = /** @type {any} */ (event);
    note(`${type} on ${tag(target)}${type === 'valuechange' ? ` to ${detail?.value}` : ''}`);
  }, { capture: true, passive: true, signal: stop.signal });
  const look = () => {
    if (stop.signal.aborted) return;
    if (stands() !== last) note('moved');
    requestAnimationFrame(look);
  };
  page.pressTrace = { stop: () => stop.abort(), said: () => [`The last press, on ${selector} at ${innerWidth} px:`,
    ...lines, `now ${tag(document.querySelector(selector))}`].join('\n') };
  note('before');
  requestAnimationFrame(look);
}

/** `pick` presses once, as `pressInView`, and follows the press until the next one. `trace` says what it saw.
 * @param {Parameters<typeof pressInView>[0]} tab */
export function tracedPress(tab) {
  return {
    pick: async (/** @type {string} */ selector, /** @type {'nearest' | 'center'} */ block = 'nearest') => {
      await tab.evaluate(`(${follow})(${JSON.stringify(selector)})`);
      await pressInView(tab, selector, block);
    },
    /** @returns {Promise<string>} */
    trace: () => tab.evaluate(`window.pressTrace?.said() ?? 'No press on this page yet.'`)
      .catch((error) => `No trace: ${error.message}`),
  };
}
