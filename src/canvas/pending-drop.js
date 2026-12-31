// Only the grid changes while a drop waits. Its reading order, focus and open text belong to the confirmed page.
import { runSteps } from '../ops/run-steps.js';
import { frameChosen } from './chosen-frame.js';
import { pageShown } from './composing.js';
import { letPageStand } from './drop-in-sight.js';
import { endFlights, flightOf } from './flights.js';
import { renderCanvas } from './grid.js';
import { isCalm } from './motion.js';
import { paintPlaces } from './moved-space.js';
import { canvasBlocks } from './roving.js';

const EDGE = '1px dashed var(--ui-border)';
/** @typedef {import('../model/types.js').Section} Section */

/** @param {HTMLElement} canvas @param {HTMLElement[]} nodes @param {Set<string>} held
 * @param {Section} base @param {any[]} plan @param {typeof import('./held-blocks.js').seen} seen
 * @param {typeof import('./held-blocks.js').slide} slide */
export function pendingDrop(canvas, nodes, held, base, plan, seen, slide) {
  const frame = canvas.dataset.frame, page = pageShown(canvas);
  // A redraw can move an open text before the answer, and the answer can move it again.
  let answered = letPageStand(canvas);
  const writing = () => { answered ??= letPageStand(canvas); };
  if (!answered) canvas.addEventListener('focusin', writing);
  let waiting = true, painted = false, marked = false;
  const same = () => page === pageShown(canvas) && frame === canvas.dataset.frame && nodes[0].isConnected;
  const cards = () => canvasBlocks(canvas).filter(node => held.has(node.dataset.blockId));
  const timer = setTimeout(() => {
    if (!painted || !same()) return;
    marked = true;
    for (const node of cards()) node.style.outline = EDGE;
  }, 300);
  function place(/** @type {Section} */ section) {
    paintPlaces(canvas, section, frame);
    frameChosen(canvas);
  }
  return {
    paint() {
      if (!waiting || !same()) return;
      const next = runSteps(base, plan);
      if (next.blocks.length > base.blocks.length) {
        const stage = /** @type {HTMLElement} */ (canvas.cloneNode(false));
        const { fields, values } = /** @type {any} */ (canvas.parentElement);
        renderCanvas(stage, next, frame, { selected: [], lifted: null, fitContent: true, fields, values });
        const ids = new Set(plan.filter(op => op.op === 'insert-after').map(op => op.block.id));
        for (const copy of canvasBlocks(stage)) if (ids.has(copy.dataset.blockId)) {
          copy.inert = true; copy.setAttribute('aria-hidden', 'true'); canvas.append(copy);
        }
      }
      place(next); painted = true;
    },
    end(failed) {
      waiting = false;
      clearTimeout(timer);
      canvas.removeEventListener('focusin', writing);
      (answered ?? letPageStand(canvas))?.();
      if (!painted || !same()) return;
      const was = failed && seen(canvas);
      // The answer may redraw every block during the flight. Keep the clock each started on.
      const on = new Map(canvasBlocks(canvas).map(n => [n.dataset.blockId, flightOf(n)?.resume()]));
      for (const node of cards()) {
        if (marked) node.style.outline = '';
        if (failed && node.inert) node.remove();
      }
      if (failed) { endFlights(canvas); place(base); }
      return () => {
        if (page !== pageShown(canvas) || frame !== canvas.dataset.frame) return;
        if (was) slide(canvas, was, held);
        else for (const node of canvasBlocks(canvas)) if (!flightOf(node)) on.get(node.dataset.blockId)?.(node);
        if (!was && marked && !isCalm(canvas.ownerDocument)) for (const node of cards())
          node.animate?.([{ outline: EDGE }, { outline: '1px dashed transparent' }], { duration: 100 });
      };
    },
  };
}
