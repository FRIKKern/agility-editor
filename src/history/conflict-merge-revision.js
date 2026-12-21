// One revision of a block, read for conflict-merge.js through the call's one reader into a detached JSON copy, and
// checked there: its revision, actor and checkpoint names, an identified block with a safe binding, a doc record and
// a surface map whose email aliases agree. Everything after the copy works on it with built-ins taken at load.
import { fieldPath } from '../model/binding.js';
import { normalizeSurfaceId } from '../model/surface-id.js';
import { jsonReader } from './conflict-merge-read.js';
import { append, equal, has, isRecordCopy, keysOf, named, own, put, refuse, stringSet }
  from './conflict-merge-parts.js';

/** @typedef {Record<string, unknown>} Data */
/** @typedef {{ block: Data, doc: Data, surfaces: Data }} Payload */
/** @typedef {Payload & { rev: string, actor: string, checkpointId: string, prevRev?: string | null }} Revision */
/** @typedef {(value: unknown, path: string) => unknown} Copy */

/** A copy for one call: one reader for all it reads, refused past the reader's budget. @returns {Copy} */
export function copier() {
  const reader = jsonReader(refuse);
  return (value, path) => {
    const read = reader.copy(value, path);
    return read.ok ? read.value : refuse(path, 'expected JSON data within the read budget');
  };
}

/** @param {unknown} value @param {string} path @returns {Data} */
function surfaceMap(value, path) {
  if (value === undefined) return {};
  if (!isRecordCopy(value)) refuse(path, 'expected a surface map');
  const surfaces = stringSet(), keys = keysOf(value);
  /** @type {string[]} */ const order = [];
  for (let i = 0; i < keys.length; i++) {
    const entry = own(value, keys[i]), id = normalizeSurfaceId(keys[i]);
    if (has(surfaces, id) && !equal(own(surfaces, id), entry)) refuse(path, 'email aliases disagree');
    if (!has(surfaces, id)) append(order, id);
    put(surfaces, id, entry);
  }
  /** @type {Data} */ const out = {};
  for (let i = 0; i < order.length; i++) put(out, order[i], own(surfaces, order[i]));
  return out;
}

/** @param {Copy} copy @param {unknown} value @param {string} path @returns {Revision} */
export function revision(copy, value, path) {
  // The reader rejects custom prototypes and accessor, hidden, cyclic or non-JSON data before merging.
  const data = copy(value, path);
  if (!isRecordCopy(data)) refuse(path, 'expected a revision record');
  const rev = own(data, 'rev'), actor = own(data, 'actor'), checkpointId = own(data, 'checkpointId');
  const prevRev = own(data, 'prevRev'), block = own(data, 'block'), doc = own(data, 'doc');
  if (!named(rev) || !named(actor) || !named(checkpointId) || (prevRev != null && !named(prevRev)))
    refuse(path, 'expected a revision, actor and Stage 1 checkpoint id');
  if (!isRecordCopy(block) || !named(own(block, 'id')) || !named(own(block, 'type')) || !isRecordCopy(doc))
    refuse(path, 'expected an identified Universal Block and a doc field record');
  const binding = own(block, 'binding');
  if (binding !== undefined && (!isRecordCopy(binding) || !fieldPath(own(binding, 'field'))))
    refuse(`${path}.block.binding`, 'expected a binding with a safe field path');
  const surfaces = surfaceMap(own(data, 'surfaces'), `${path}.surfaces`);
  return { rev, actor, checkpointId, block, doc, surfaces,
    prevRev: /** @type {string | null | undefined} */ (prevRev) };
}
