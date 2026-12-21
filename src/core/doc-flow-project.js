// The flow projections and the plan of one flow edit, run on copies a doc-flow-read.js reader made of the caller's
// data. Every read goes through `own`; every result is a record or list of our own until doc-flow.js hands it out.
import { validateSection } from '../model/place.js';
import { OpRefused } from '../ops/place.js';
/** @typedef {import('../model/types.js').Section} Section */
/** A flow as copied: a record of our own whose blocks are a list of blocks with unique ids.
 * @typedef {Record<string, unknown> & { blocks: unknown[] }} FlowData */

import { dup, has, isList, isRecord, keysOf, list, merged, num, own, push, put, record } from './doc-flow-data.js';

/** @param {unknown} block */
export const hasId = (block) => {
  const id = own(block, 'id');
  return typeof id === 'string' && id.length > 0;
};

/** Whether `blocks` is a list of blocks with unique ids. @param {unknown} blocks @returns {blocks is unknown[]} */
export function uniqueBlocks(blocks) {
  if (!isList(blocks)) return false;
  const seen = record();
  for (let i = 0; i < blocks.length; i++) {
    if (!hasId(blocks[i]) || has(seen, own(blocks[i], 'id'))) return false;
    put(seen, /** @type {string} */ (own(blocks[i], 'id')), true);
  }
  return true;
}

/** Refuses a flow that is not a record with a list of blocks with unique ids. @param {unknown} flow
 * @returns {asserts flow is FlowData} */
export function checkFlow(flow) {
  if (!isRecord(flow) || !uniqueBlocks(own(flow, 'blocks'))) {
    throw new OpRefused('flow', 'a flow needs a list of blocks with unique ids');
  }
}

/** @param {unknown[]} blocks @param {unknown} cols @param {unknown} places */
export function stackPlaces(blocks, cols, places) {
  let row = 1;
  const result = record();
  for (let i = 0; i < blocks.length; i++) {
    const id = /** @type {string} */ (own(blocks[i], 'id'));
    const area = own(own(places, id), 'area');
    const end = row + (area ? num(own(area, 2)) - num(own(area, 0)) : 1);
    put(result, id, { __proto__: null, area: [row, 1, end, num(cols) + 1] });
    row = end;
  }
  return result;
}

/**
 * Open a copied section in flow. Full-width rows keep each block's minimum height in the selected frame.
 * @param {unknown} doc @param {unknown} frame
 */
export function toFlow(doc, frame) {
  const input = own(doc, 'blocks');
  if (!uniqueBlocks(input)) throw new OpRefused('id', 'flow needs a list of blocks with unique ids');
  const findings = validateSection(/** @type {Section} */ (doc));
  if (findings.length) throw new OpRefused('section', findings[0].message, findings);
  const source = doc;
  const blocks = /** @type {unknown[]} */ (dup(input));
  const frames = own(own(source, 'layout'), 'frames');
  const names = keysOf(frames);
  let ref;
  for (let i = 0; i < names.length && ref === undefined; i++) if (own(own(frames, names[i]), 'ref')) ref = names[i];
  const active = frame ?? ref;
  const selected = typeof active === 'string' ? own(frames, active) : undefined;
  if (!selected) throw new OpRefused('frame', 'the requested frame is absent');
  const cols = own(selected, 'cols');
  const places = stackPlaces(blocks, cols, own(selected, 'places') ?? own(own(frames, ref), 'places'));
  return { __proto__: null, source, frame: active, cols, blocks, places };
}

/** @param {unknown} frame @param {FlowData} flow */
function reflowFrame(frame, flow) {
  const result = record(), blocks = flow.blocks;
  for (let i = 0; i < blocks.length; i++) {
    const id = own(blocks[i], 'id');
    const prior = own(own(frame, 'places'), id), was = own(prior, 'area');
    const area = own(own(own(flow, 'places'), id), 'area');
    const place = isRecord(prior) ? merged(prior) : record();
    put(place, 'area', [own(area, 0), own(was, 1) ?? 1, own(area, 2), own(was, 3) ?? own(area, 3)]);
    put(result, /** @type {string} */ (id), place);
  }
  return result;
}

/** @param {unknown} relation @param {Record<string, unknown>} ids */
function keepRelation(relation, ids) {
  if (!isRecord(relation)) return false;
  if (own(relation, 'rel') === 'lead') return has(ids, own(relation, 'block'));
  const blocks = own(relation, 'blocks'), left = list();
  if (isList(blocks)) for (let i = 0; i < blocks.length; i++) if (has(ids, blocks[i])) push(left, blocks[i]);
  put(relation, 'blocks', left);
  return left.length >= 2;
}

/**
 * Restore a copied section from a copied flow. With the same block order the original placements survive.
 * @param {FlowData} flow @param {unknown} baseDoc @param {unknown} reflow
 */
export function toCanvas(flow, baseDoc, reflow) {
  const base = own(baseDoc, 'blocks');
  if (!isRecord(baseDoc) || !isList(base) || own(baseDoc, 'id') !== own(own(flow, 'source'), 'id')) {
    throw new OpRefused('section', 'flow belongs to a different section');
  }
  const name = own(flow, 'frame');
  const frame = typeof name === 'string' ? own(own(own(baseDoc, 'layout'), 'frames'), name) : undefined;
  if (!isRecord(frame) || own(frame, 'cols') !== own(flow, 'cols')) {
    throw new OpRefused('frame', 'the canvas frame changed while flow was open');
  }
  const next = /** @type {Record<string, unknown>} */ (dup(baseDoc)), blocks = flow.blocks;
  put(next, 'blocks', dup(blocks));
  const ids = record();
  for (let i = 0; i < blocks.length; i++) put(ids, /** @type {string} */ (own(blocks[i], 'id')), true);
  let orderChanged = base.length !== blocks.length;
  for (let i = 0; i < base.length && !orderChanged; i++) orderChanged = own(base[i], 'id') !== own(blocks[i], 'id');
  const layout = own(next, 'layout'), frames = own(layout, 'frames'), target = own(frames, name);
  if (orderChanged || reflow) put(/** @type {object} */ (target), 'places', reflowFrame(target, flow));
  if (!orderChanged) return next;
  const names = keysOf(frames);
  for (let i = 0; i < names.length; i++) {
    const places = /** @type {Record<string, unknown>} */ (own(own(frames, names[i]), 'places')), keys = keysOf(places);
    for (let k = 0; k < keys.length; k++) if (!has(ids, keys[k])) delete places[keys[k]];
  }
  const relations = own(layout, 'relations');
  if (isList(relations)) {
    const kept = list();
    for (let i = 0; i < relations.length; i++) if (keepRelation(relations[i], ids)) push(kept, relations[i]);
    put(/** @type {object} */ (layout), 'relations', kept);
  }
  return next;
}

/** @param {unknown} section */
const editOf = (section) => ({ __proto__: null, blocks: own(section, 'blocks'), layout: own(section, 'layout') });

/** Flow edits leave the input intact and return one local op for the history stack. @param {FlowData} flow
 * @param {unknown} cursor @param {unknown[]} [blocks] */
export function plan(flow, cursor, blocks = flow.blocks) {
  const ops = list();
  if (blocks === flow.blocks) return { __proto__: null, state: flow, cursor, ops };
  const state = /** @type {FlowData} */ (merged(flow));
  put(state, 'blocks', blocks);
  put(state, 'places', stackPlaces(blocks, own(flow, 'cols'), own(flow, 'places')));
  const source = own(flow, 'source');
  const before = editOf(toCanvas(flow, source, false)), after = editOf(toCanvas(state, source, false));
  push(ops, { __proto__: null, op: 'edit-doc-flow', section: own(source, 'id'), before, after });
  return { __proto__: null, state, cursor, ops };
}
