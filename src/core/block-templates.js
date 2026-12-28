// Block templates against a caller's state, blocks, places and options, beside page code that may replace an Array,
// Object, Set, Math, Number or RegExp member: each call reads its caller's objects once, as own data, through one
// reader (block-templates-read.js) and works on that reader's copies with built-ins taken at load, so no getter or
// trap runs twice, no prototype fills a gap, and a refusal carries the call's code.
import { BREAKPOINT_WIDTHS, selectFrame } from '../geometry/breakpoints.js';
import { frameAt, frameNames, isPinned, validateSection } from '../model/place.js';
import { isHeading } from '../model/reader-words.js';
import { OpRefused } from '../ops/place.js';
import { COMPOSITIONS, FORM_PROMPT } from './block-template-catalog.js';
import { mint, mintGroup, reservedNames } from './block-template-ids.js';
import { isAdmittedComposition } from './composition-admission.js';
import { add, edgeOf, has, includes, isTrack, MAX_TRACKS, newSet, planFrame, typeError }
  from './block-templates-slots.js';
import { append, apply, clone, exec, hasOwn, isArray, isFinite, keysOf, max, min, own, put, round, run, trunc }
  from './block-templates-read.js';

/** @import { Area, Block, Frame, Place, Section } from '../model/types.js' */
/** @typedef {import('../ops/binding.js').BindingState<Section>} TemplateState */
/** @typedef {'wide' | 'compact'} TemplateFrame */
/** @typedef {{ rows: number, cols: number }} Size */
/** @typedef {{ frame?: TemplateFrame, width?: number, row?: number, col?: number, maxRows?: number }} Options */
/** @typedef {import('./block-templates-read.js').Reader} Reader */

const MIN_WIDTH = BREAKPOINT_WIDTHS[0];
const MAX_WIDTH = BREAKPOINT_WIDTHS[BREAKPOINT_WIDTHS.length - 1];
const GROUP_ID = /^(.+)(-[1-9]\d*)$/;

const CATALOG = Object.freeze(COMPOSITIONS.map(({ metadata }) => metadata));

/** The built-in composition `test` picks, if any. @param {(template: typeof COMPOSITIONS[number]) => boolean} test */
function composition(test) {
  for (let i = 0; i < COMPOSITIONS.length; i++) if (test(COMPOSITIONS[i])) return COMPOSITIONS[i];
  return undefined;
}

/** Canonical preset metadata in picker order. Sizes are row and column track counts. */
export function listBlockTemplates() {
  return CATALOG;
}

/** IDs of the contiguous template members around the selected block, in saved order.
 * @param {Block[]} blocks @param {number} index
 */
export function templateGroupAt(blocks, index) {
  return run('template-state', (r) => {
    if (r.size(blocks, 0) < 0) throw typeError('a template group is read from a list of blocks');
    /** @param {number} at */
    const idAt = (at) => {
      const block = r.item(blocks, at, 0);
      if (block === null || block === undefined) throw typeError('the index names no block');
      return r.field(block, 'id', 1);
    };
    if (typeof index !== 'number') throw typeError('the index names no block');
    const id = idAt(index), match = typeof id === 'string' ? apply(exec, GROUP_ID, [id]) : null;
    const template = match && composition(({ stems }) => includes(stems, match[1]));
    if (!template || template.stems.length === 1) return /** @type {string[]} */ ([id]);
    const members = newSet();
    for (let i = 0; i < template.stems.length; i++) add(members, template.stems[i] + match[2]);
    const length = r.size(blocks, 0);
    let start = index, end = index + 1;
    while (start > 0 && has(members, idAt(start - 1))) start--;
    while (end < length && has(members, idAt(end))) end++;
    /** @type {string[]} */ const ids = [];
    for (let i = start; i < end; i++) append(ids, idAt(i));
    return ids;
  });
}

/**
 * The level a lone Heading takes where + Block puts it: 1 when no level-1 heading sits above that point, else a
 * sibling of the nearest heading above, never skipping; below the page's one level-1 title that is level 2. Nesting
 * deeper is the author's choice, in Level. Layout templates keep their own rule.
 * @param {readonly Block[]} blocks @param {number} end the index of the block the heading follows
 */
export function outlineLevel(blocks, end) {
  return run('template-state', (r) => {
    const length = r.size(blocks, 0);
    if (length < 0) throw typeError('an outline is read from a list of blocks');
    // As slice(0, end + 1) counts, but an object's valueOf never runs.
    const at = typeof end === 'object' || typeof end === 'function' ? NaN : trunc(end + 1);
    const stop = at !== at ? 0 : at < 0 ? max(length + at, 0) : min(at, length);
    let top = false, last = 0;
    for (let i = 0; i < stop; i++) {
      const block = /** @type {Block} */ (r.copy(r.item(blocks, i, 0), 1));
      if (!isHeading(block)) continue;
      const level = own(block, 'level');
      last = min(6, max(1, round(typeof level === 'number' ? level : 2)));
      if (last === 1) top = true;
    }
    return top ? max(2, last) : 1;
  });
}

/**
 * The page's left edge: the leftmost column any placed box starts at, 1 with none. A new group starts there, so it
 * never sits left of the page's own content nor indents past a block the author pulled further left (the column
 * most boxes share would). Unplaced blocks' full-width fallback rows are not places and do not count.
 * @param {Record<string, Place>} places
 */
export function leftEdge(places) {
  return run('template-state', (r) => {
    const list = r.values(places, 0);
    if (list === null) throw typeError('a left edge is read from a record of places');
    /** @type {unknown[]} */ const tracks = [];
    for (let i = 0; i < list.length; i++) {
      if (list[i] === null || list[i] === undefined) throw typeError('a place is no record');
      const area = r.field(list[i], 'area', 1);
      if (area === null || area === undefined) throw typeError('a place has no area');
      const track = r.size(area, 2) < 0 ? r.field(area, '1', 2) : r.item(area, 1, 2);
      append(tracks, track !== null && (typeof track === 'object' || typeof track === 'function') ? NaN : track);
    }
    return edgeOf(tracks);
  });
}

/** The section and frames a template needs from the reader's copy of the state, or a refusal.
 * @param {unknown} state @returns {{ section: Section, frames: Record<string, Frame> }} */
function readState(state) {
  const section = /** @type {Section} */ (own(state, 'section')), blocks = own(section, 'blocks');
  const values = own(state, 'doc'), fields = own(own(state, 'schema'), 'fields');
  let valid = apply(isArray, undefined, [blocks]) && values !== null && typeof values === 'object'
    && !apply(isArray, undefined, [values]) && apply(isArray, undefined, [fields]);
  const list = /** @type {unknown[]} */ (blocks);
  for (let i = 0; valid && i < list.length; i++) {
    const id = own(list[i], 'id');
    valid = typeof id === 'string' && id !== '';
  }
  if (!valid || validateSection(section).length)
    throw new OpRefused('template-state', 'the template needs a valid place section and document fields');
  return { section, frames: /** @type {Record<string, Frame>} */ (own(own(section, 'layout'), 'frames')) };
}

/**
 * Plans one local history gesture against a BindingState. Commit its state together and record its inverse once.
 * Apply only to the snapshot planned against. A refusal throws OpRefused before returning a plan.
 * Explicit coordinates are 1-based in the addressed frame; other pinned frames get the first available slot.
 * Widths follow the supported breakpoint range. With neither frame nor width use the reference.
 * A third-party composition comes as admitBlockTemplate's result (block-template-catalog.js), never as its id.
 * The state and options are read once, as own data; the inverse is the caller's own state.
 * @param {string | import('./composition-admission.js').Composition} templateId @param {TemplateState} doc
 * @param {Options} [opts]
 */
export function instantiateTemplate(templateId, doc, opts = {}) {
  const template = isAdmittedComposition(templateId) ? templateId
    : composition(({ metadata }) => metadata.id === templateId);
  if (!template) throw new OpRefused('template', 'unknown block template');
  return run('template-bounds', (r) => plan(r, template, doc, opts));
}

/** @param {Reader} r @param {typeof COMPOSITIONS[number]} template @param {TemplateState} doc @param {unknown} opts */
function plan(r, template, doc, opts) {
  if (!r.isRecord(opts, 0)) throw new OpRefused('template-bounds', 'template options must be an object');
  const width = r.field(opts, 'width', 0), given = r.field(opts, 'maxRows', 0);
  const maxRows = given === undefined ? MAX_TRACKS : given, row = r.field(opts, 'row', 0);
  const col = r.field(opts, 'col', 0);
  if ((width !== undefined && (!apply(isFinite, undefined, [width])
    || /** @type {number} */ (width) < MIN_WIDTH || /** @type {number} */ (width) > MAX_WIDTH))
    || !isTrack(maxRows)) {
    throw new OpRefused('template-bounds', 'the viewport or row limit is outside the supported bounds');
  }
  r.as('template-state');
  const copy = r.copy(doc, 0), { section, frames } = readState(copy);
  const frameKeys = keysOf(frames);
  let refName;
  for (let i = 0; refName === undefined && i < frameKeys.length; i++)
    if (own(frames[frameKeys[i]], 'ref') === true) refName = frameKeys[i];
  const inferred = width === undefined ? refName : selectFrame(/** @type {number} */ (width));
  r.as('template-bounds');
  const named = r.field(opts, 'frame', 0), frame = named === undefined ? inferred : named;
  if ((frame !== 'wide' && frame !== 'compact') || !frameAt(section, frame)) {
    throw new OpRefused('frame', 'the template needs a frame in this section');
  }

  const { metadata, members, stems, areas } = template;
  const names = reservedNames(/** @type {TemplateState} */ (copy));
  const blockIds = mintGroup(names, stems);
  const state = /** @type {TemplateState} */ (clone(copy));
  const order = frameNames(section);
  for (let n = 0; n < order.length; n++) {
    const name = order[n], original = /** @type {Frame} */ (frameAt(section, name));
    if (name !== frame && !isPinned(original)) continue;
    const options = name === frame ? { __proto__: null, row, col, maxRows } : { __proto__: null, maxRows };
    const { slot, places } = planFrame(section, original, frames[refName], metadata.defaultSize[name],
      /** @type {Options} */ (options));
    const top = slot[0], left = slot[1], boxes = areas[name];
    for (let i = 0; i < boxes.length; i++) {
      const box = boxes[i];
      put(places, blockIds[i], { area: [top + (box[0] - 1), left + (box[1] - 1), top + (box[2] - 1),
        left + (box[3] - 1)] });
    }
    // A wide-only section's compact frame is stored here; the insert's place ops pin it (palette-insertion.js).
    const stored = state.section.layout.frames;
    if (!apply(hasOwn, undefined, [stored, name])) put(stored, name, clone(original));
    put(stored[name], 'places', clone(places));
  }
  // A level-1 title is the page's first heading only on a page with none yet; below one it takes level 2.
  let below = false;
  for (let i = 0; !below && i < section.blocks.length; i++) below = isHeading(section.blocks[i]);
  for (let i = 0; i < members.length; i++) {
    /** @type {Block} */ const next = { ...clone(members[i].block), id: blockIds[i] };
    if (below && own(next, 'level') === 1) put(next, 'level', 2);
    if (own(next, 'type') === 'form') {
      put(next, 'questions', [{ id: mint(names, `${next.id}-response`), type: 'text', prompt: FORM_PROMPT }]);
    }
    append(state.section.blocks, next);
  }
  return { label: `Inserted ${metadata.title}`, state, inverse: doc, blockIds, frame };
}
