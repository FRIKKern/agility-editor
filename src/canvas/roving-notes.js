// The hidden notes roving.js describes each block with: read, or made, with every built-in taken at load, and every
// change to the page planned, not made, so the caller makes them only once all its reads are done.
import { field, invoke, isObject, items, later, member, put, sized } from './roving-read.js';

const apply = Reflect.apply, SavedWeakMap = WeakMap;
const mapGet = WeakMap.prototype.get, mapSet = WeakMap.prototype.set;
const SLOT = 'agility-block-positions';

const notes = new SavedWeakMap();
let lastId = 0;

/** @typedef {{ node: unknown, id: unknown, text: unknown, write: { fn: unknown, data: boolean } }} Note */

/** Reads and makes the hidden notes beside the canvas that describe its blocks, one per block, outside the blocks
 * so a block's own words stay its own; every change to the page is added to `writes`, none made. Each member is
 * looked up once per node in a call. @param {HTMLElement} canvas @param {unknown} doc @param {number} count
 * @param {import('./roving-read.js').Plan} writes @returns {Note[] | null} */
export function planNotes(canvas, doc, count, writes) {
  const make = member(doc, 'createElement');
  const create = (/** @type {string} */ tag) => {
    const node = typeof make === 'function' ? apply(make, doc, [tag]) : undefined;
    return isObject(node) ? node : null;
  };
  const kept = apply(mapGet, notes, [canvas]), box = kept || create('div');
  if (!box) return null;
  const boxSet = member(box, 'setAttribute'), boxAppend = member(box, 'append');
  const moved = member(box, 'parentNode') !== member(canvas, 'parentNode');
  const parent = moved ? member(canvas, 'parentElement') : undefined;
  const parentAppend = isObject(parent) ? member(parent, 'append') : undefined;
  const kids = kept ? items(member(box, 'childNodes')) : sized(0);
  if (!kids) return null;
  const out = sized(count), removes = sized(kids.length);
  for (let i = kids.length - 1; i >= count; i--) put(removes, i, member(kids[i], 'remove'));
  /** @type {{ node: object, set: unknown, id: string }[]} */ const fresh = /** @type {never} */ (sized(0));
  for (let i = 0; i < count; i++) {
    let node = i < kids.length ? kids[i] : null, id;
    if (node) id = invoke(node, 'getAttribute', ['id']);
    else {
      node = create('span');
      if (!node) return null;
      id = `${SLOT}-${++lastId}`;
      put(fresh, fresh.length, { __proto__: null, node, set: member(node, 'setAttribute'), id });
    }
    const words = field(node, 'textContent');
    put(out, i, { __proto__: null, node, id, text: words.value, write: words });
  }
  if (!kept) {
    later(writes, boxSet, box, ['data-slot', SLOT]);
    later(writes, boxSet, box, ['hidden', '']);
    later(writes, mapSet, notes, [canvas, box]);
  }
  later(writes, parentAppend, parent, [box]);
  for (let i = kids.length - 1; i >= count; i--) later(writes, removes[i], kids[i], []);
  for (let i = 0; i < fresh.length; i++) {
    later(writes, fresh[i].set, fresh[i].node, ['id', fresh[i].id]);
    later(writes, boxAppend, box, [fresh[i].node]);
  }
  return /** @type {Note[]} */ (out);
}
