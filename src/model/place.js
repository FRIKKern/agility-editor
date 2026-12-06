// A section's `place` layout as docs/SEAMS.md seam 1 (v1) states it, checked as data: validateSection returns the
// Validate findings, nothing is dropped or repaired. Also whether a frame is pinned, and the section's reading order.

/** @typedef {import('./types.js').Section} Section */
/** @typedef {import('./types.js').Frame} Frame */
/** @typedef {import('./types.js').Finding} Finding */

const TOKEN = /^token:[a-z0-9][\w.-]*$/i;
const RELS = ['lead', 'align'];
const EDGES = ['top', 'bottom', 'left', 'right'];

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isInt = (v) => Number.isInteger(v);

/**
 * A frame with places is pinned and always wins; one with no places is derived (seam 1, rule 3).
 * @param {Frame} frame
 */
export function isPinned(frame) {
  return isObject(frame) && isObject(frame.places);
}

/**
 * The section's block ids in block order, which is the reading order on every surface (seam 1, rule 8).
 * @param {Section} section
 * @returns {string[]}
 */
export function readingOrder(section) {
  return (Array.isArray(section?.blocks) ? section.blocks : []).map((b) => b?.id);
}

/**
 * Why an area breaks rule 1 against a frame of `cols` columns, or null when it holds.
 * @param {unknown} area
 * @param {number} cols
 */
function areaProblem(area, cols) {
  if (!Array.isArray(area) || area.length !== 4) return 'is not [rowStart, colStart, rowEnd, colEnd]';
  if (!area.every((n) => isInt(n) && n >= 1)) return 'holds a line that is not an integer of at least 1';
  const [r0, c0, r1, c1] = area;
  if (r0 >= r1) return `ends on row line ${r1}, not after its start ${r0}`;
  if (c0 >= c1) return `ends on column line ${c1}, not after its start ${c0}`;
  if (isInt(cols) && cols >= 1 && c1 > cols + 1) return `ends on column line ${c1}, past the last line ${cols + 1}`;
  return null;
}

/**
 * Every way the section's place layout breaks seam 1. A section with no layout, or another mode, has none here.
 * @param {Section} section
 * @returns {Finding[]}
 */
export function validateSection(section) {
  /** @type {Finding[]} */
  const out = [];
  const add = (code, path, message) => out.push({ code, path, message });
  const layout = section?.layout;
  if (!isObject(layout) || layout.mode !== 'place') return out;
  const children = new Set(readingOrder(section));

  const grid = isObject(layout.grid) ? layout.grid : {};
  for (const key of ['row', 'gap']) {
    const v = grid[key];
    if (typeof v !== 'string' || !TOKEN.test(v))
      add('grid-token', `layout.grid.${key}`, `${JSON.stringify(v)} is not a token name such as token:${key}.m`);
  }

  const frames = isObject(layout.frames) ? layout.frames : {};
  const refs = Object.keys(frames).filter((name) => frames[name]?.ref === true);
  if (refs.length !== 1) {
    const which = refs.length ? ` (${refs.join(', ')})` : '';
    add('ref', 'layout.frames', `exactly one frame has ref: true, here ${refs.length}${which}`);
  }

  for (const [name, frame] of Object.entries(frames)) {
    const at = `layout.frames.${name}`;
    if (!isObject(frame)) { add('frame', at, 'is not a frame'); continue; }
    if (!isInt(frame.cols) || frame.cols < 1) add('cols', `${at}.cols`, 'is not a whole number of columns');
    if (frame.places === undefined) continue;
    if (!isObject(frame.places)) { add('places', `${at}.places`, 'is not a map of block id to place'); continue; }
    for (const [id, place] of Object.entries(frame.places)) {
      const p = `${at}.places.${id}`;
      if (!children.has(id)) add('place-not-child', p, `${id} is not a child of the section`);
      if (!isObject(place)) { add('place', p, 'is not a place'); continue; }
      const why = areaProblem(place.area, frame.cols);
      if (why) add('area', `${p}.area`, why);
      const f = place.focal;
      if (f !== undefined && !(Array.isArray(f) && f.length === 2
        && f.every((v) => typeof v === 'number' && v >= 0 && v <= 1)))
        add('focal', `${p}.focal`, 'is not [x, y] with each value in 0..1');
    }
  }

  const relations = Array.isArray(layout.relations) ? layout.relations : [];
  if (layout.relations !== undefined && !Array.isArray(layout.relations))
    add('relations', 'layout.relations', 'is not a list');
  relations.forEach((r, i) => {
    const at = `layout.relations.${i}`;
    if (!isObject(r) || !RELS.includes(r.rel)) {
      add('relation-rel', `${at}.rel`, `${JSON.stringify(r?.rel)} is not one of ${RELS.join(', ')}`);
    } else if (r.rel === 'lead') {
      if (typeof r.block !== 'string' || !r.block) add('relation-lead', `${at}.block`, 'lead names one block');
    } else {
      const ids = Array.isArray(r.blocks) ? new Set(r.blocks.filter((b) => typeof b === 'string' && b)) : new Set();
      if (ids.size < 2) add('relation-align', `${at}.blocks`, 'align names 2 or more blocks');
      if (!EDGES.includes(r.edge))
        add('relation-align', `${at}.edge`, `${JSON.stringify(r.edge)} is not one of ${EDGES.join(', ')}`);
    }
  });
  return out;
}
