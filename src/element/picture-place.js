// Where a dropped picture goes. It is worked out once, as the step that puts it in: the line under a held file is drawn
// from that step, so it stands where the picture lands. In an article with columns the picture gets the edges of the
// column it is dropped in. Anywhere else it goes in as + Block puts a block in.
import { measureGrid } from '../canvas/grid-measure.js';
import { insertionOps } from '../chrome/palette-insertion.js';
import { instantiateTemplate, templateGroupAt } from '../core/block-templates.js';
import { articleColumn, writesOn } from '../model/article.js';
import { frameAt } from '../model/place.js';

/** @typedef {import('../model/types.js').Section} Section */
/** @typedef {[number, number, number, number]} Area */
/** @typedef {{ id: string, label: string, page: Section, ops: any[] }} Step */

/** The place right below block `after` in its own column, one row high, and the places of what then has to go down.
 * No row is opened across the other columns. They share the rows, though: where one goes on below the picture's row,
 * what stands there comes further down if the picture is the higher one.
 * @param {Record<string, { area: readonly number[] }>} places @param {string} after
 * @returns {{ area: Area, moved: [string, Area][] }} */
function inColumn(places, after) {
  const [, left, end, right] = places[after].area;
  const boxes = Object.entries(places).map(([id, { area }]) => ({ id, area }))
    .sort((a, b) => a.area[0] - b.area[0]);
  let row = end;
  // One that crosses the break in this column stays whole.
  for (const { area: [top, x, bottom, y] } of boxes) {
    if (top < row && row < bottom && x < right && left < y) row = bottom;
  }
  /** What came or went down: where it stood, and where it stands. @type {{ was: number[] | null, now: Area }[]} */
  const down = [{ was: null, now: [row, left, row + 1, right] }];
  /** @type {[string, Area][]} */ const moved = [];
  for (const { id, area } of boxes) {
    const [top, x, bottom, y] = area;
    if (top < row) continue;
    const by = Math.max(0, ...down.filter(({ now }) => x < now[3] && now[1] < y).map(({ was, now }) =>
      // Two that lay over each other still do.
      was && top < was[2] ? now[0] - was[0] : now[2] - top));
    if (!by) continue;
    /** @type {Area} */ const now = [top + by, x, bottom + by, y];
    down.push({ was: [...area], now });
    moved.push([id, now]);
  }
  return { area: down[0].now, moved };
}

/** The page with a new picture below block `after`, and the one step that makes it so.
 * @param {Section} section @param {string} frame the one the author sees @param {string} after @param {string} [src] */
export function pictureStep(section, frame, after, src = '') {
  const made = instantiateTemplate('image',
    /** @type {any} */ ({ section, doc: {}, schema: { type: 'page', fields: [] } }),
    { frame: frame === 'compact' ? 'compact' : 'wide' });
  const [id] = made.blockIds, { state, label } = made;
  const blocks = state.section.blocks.map((block) => block.id === id ? { ...block, src } : block);
  const page = /** @type {Section} */ ({ ...state.section, blocks });
  const index = section.blocks.findIndex((block) => block.id === after);
  const wide = frameAt(section, 'wide')?.places ?? {};
  // The parts of a layout stay together: a picture goes below all of it.
  const column = index >= 0 && Object.hasOwn(wide, after) && !articleColumn(section) && writesOn(section, after)
    && templateGroupAt(section.blocks, index).length < 2;
  if (!column) {
    return { id, label, page, ops: insertionOps(/** @type {any} */ (section), { ...made, state: { ...state,
      section: page } }, after) };
  }
  /** @type {any[]} */ const ops = [{ op: 'insert-after', afterId: after, block: blocks.find((one) => one.id === id) }];
  // A frame without places of its own follows the order, and goes on doing so.
  for (const [name, { places }] of Object.entries(section.layout.frames)) {
    if (!places || !Object.hasOwn(places, after)) continue;
    const { area, moved } = inColumn(places, after);
    for (const [other, to] of moved) ops.push({ op: 'place', frame: name, id: other, area: to });
    ops.push({ op: 'place', frame: name, id, area });
  }
  return { id, label, page, ops };
}

/** Where the picture's upper edge will be on the canvas, in the window's px; null where the frame has no places.
 * @param {HTMLElement} canvas @param {Section} section @param {string} frame @param {Step} step */
function landingLine(canvas, section, frame, { id, ops }) {
  const place = ops.find((op) => op.op === 'place' && op.frame === frame && op.id === id);
  const measured = place && measureGrid(canvas);
  if (!measured) return null;
  const [row, from, , to] = place.area, { colStart, colEnd } = measured.grid;
  const start = -measured.point(/** @type {any} */ ({ clientX: 0, clientY: 0 })).x;
  // Below everything that ends above its row: a row is as high as the highest in it.
  const saved = frameAt(section, frame)?.places ?? ops.find((op) => op.frame === frame && op.derived)?.derived ?? {};
  const above = [...canvas.querySelectorAll('[data-slot=agility-block]')].filter((node) => {
    const area = saved[node.getAttribute('data-block-id') ?? '']?.area;
    return area && area[2] <= row;
  });
  if (!above.length) return null;
  return { left: start + colStart[from - 1], right: start + colEnd[to - 2], bottom: Math.max(...above.map((node) =>
    node.getBoundingClientRect().bottom)) };
}

/** The line for each block a file is held over. A file held still asks several times a second, so each step is worked
 * out once, until the page changes or the file is gone.
 * @param {import('./bp-agility.js').BpAgility} editor @param {() => HTMLElement | null} canvas */
export function landingLines(editor, canvas) {
  /** @type {Map<string, Step>} */ const steps = new Map();
  editor.addEventListener('bp-agility:ops', () => steps.clear());
  return {
    clear: () => steps.clear(),
    /** @param {string} id */
    at(id) {
      const on = canvas(), { section } = editor, frame = on?.dataset.frame ?? editor.frame, key = `${frame} ${id}`;
      if (!on || !section) return null;
      try {
        const step = steps.get(key) ?? pictureStep(section, frame, id);
        steps.set(key, step);
        return landingLine(on, section, frame, step);
      } catch { return null; } // one that can't be planned is answered as it is dropped
    },
  };
}
