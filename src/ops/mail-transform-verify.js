// Whether a mail candidate, as the call's reader copied it, is the table its section makes. Every member of either
// side is read as its own (mail-context's `field`), so a key only a prototype holds never stands in for one the
// candidate dropped, and lists and maps are walked by index on built-ins taken at load.
import { blockName } from '../model/block-name.js';
import { isDataRecord } from '../model/intent.js';
import { field } from './mail-context.js';
import { append } from './mail-transform-budget.js';

/** @import { Finding } from '../model/types.js' */
/** @typedef {import('./mail-transform-node.js').MailNode} MailNode */
/** @typedef {import('./mail-transform-node.js').Chunk} Chunk */
/** @typedef {ReturnType<typeof import('./mail-context.js').bindingContext>} Context */

const apply = Reflect.apply, construct = Reflect.construct, keysOf = Object.keys, hasOwn = Object.hasOwn;
const isArray = Array.isArray, SavedMap = Map;
const mapGet = SavedMap.prototype.get, mapHas = SavedMap.prototype.has, mapSet = SavedMap.prototype.set;
const mapDelete = SavedMap.prototype.delete;
const TABLE_KEYS = ['id', 'type', 'frame', 'columns', 'bands', 'responsive', 'sectionData', 'ledger'];
const NODE_KEYS = ['type', 'sourceType', 'content', 'intent', 'boundFields', 'fallback', 'runs'];

/** @param {unknown} value @returns {value is unknown[]} */
const isList = (value) => apply(isArray, undefined, [value]);

/** @param {unknown} a @param {unknown} b @returns {boolean} */
function equalData(a, b) {
  if (a === b) return true;
  if (isList(a) && isList(b)) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (!equalData(a[i], b[i])) return false;
    return true;
  }
  if (!isDataRecord(a) || !isDataRecord(b)) return false;
  const keys = apply(keysOf, undefined, [a]);
  if (keys.length !== apply(keysOf, undefined, [b]).length) return false;
  for (let i = 0; i < keys.length; i++) {
    if (!apply(hasOwn, undefined, [b, keys[i]]) || !equalData(field(a, keys[i]), field(b, keys[i]))) return false;
  }
  return true;
}

/** Each node of each chunk, in order. @param {unknown[]} chunks @returns {unknown[]} */
function nodesOf(chunks) {
  /** @type {unknown[]} */ const nodes = [];
  for (let i = 0; i < chunks.length; i++) {
    const list = field(chunks[i], 'nodes');
    for (let j = 0; isList(list) && j < list.length; j++) append(nodes, list[j]);
  }
  return nodes;
}

/** @param {unknown[]} chunks */
function chunkOrder(chunks) {
  /** @type {unknown[]} */ const order = [];
  for (let i = 0; i < chunks.length; i++) {
    const list = field(chunks[i], 'nodes');
    /** @type {unknown[]} */ const ids = [];
    for (let j = 0; isList(list) && j < list.length; j++) append(ids, field(list[j], 'id'));
    append(order, [field(chunks[i], 'readingGroup'), field(chunks[i], 'keepTogether'), ids]);
  }
  return order;
}

/** The candidate's integrity findings against the table its section makes. @param {unknown} actual
 * @param {{ chunks: Chunk[] } & Record<string, unknown>} expected @param {Context} state */
export function verifyMail(actual, expected, state) {
  /** @type {Finding[]} */ const findings = [];
  /** @param {string} code @param {string} path @param {string} message */
  const add = (code, path, message) => append(findings, { code, path, message });
  for (let i = 0; i < TABLE_KEYS.length; i++) {
    const key = TABLE_KEYS[i];
    if (!equalData(field(actual, key), field(expected, key))) add('mail-contract', key, 'changed mail table data');
  }
  const chunks = /** @type {unknown[]} */ (field(actual, 'chunks'));
  let shaped = isList(chunks);
  for (let i = 0; shaped && i < chunks.length; i++) {
    const chunk = chunks[i], list = /** @type {unknown[]} */ (field(chunk, 'nodes'));
    shaped = isDataRecord(chunk) && isList(list);
    for (let j = 0; shaped && j < list.length; j++) shaped = isDataRecord(list[j]);
  }
  if (!shaped) {
    add('mail-chunks', 'chunks', 'expected chunks of mail nodes');
    return { ok: false, findings };
  }
  const list = chunks;
  if (!equalData(chunkOrder(list), chunkOrder(expected.chunks))) {
    add('mail-order', 'chunks', 'changed block order or keepTogether boundaries');
  }
  const wanted = construct(SavedMap, []), want = nodesOf(expected.chunks);
  for (let i = 0; i < want.length; i++) apply(mapSet, wanted, [field(want[i], 'id'), want[i]]);
  /** @param {MailNode} node */
  const name = (node) => blockName({ ...field(node, 'content'), type: field(node, 'sourceType') }, state.doc,
    field(state.schema, 'fields'));
  const given = nodesOf(list);
  for (let index = 0; index < given.length; index++) {
    const node = given[index], id = field(node, 'id');
    const source = apply(mapHas, wanted, [id]) ? apply(mapGet, wanted, [id]) : undefined;
    const path = `mail.nodes[${index}]`;
    if (!source) {
      add('mail-block-extra', path, 'unexpected or duplicate block');
      continue;
    }
    apply(mapDelete, wanted, [id]);
    for (let k = 0; k < NODE_KEYS.length; k++) {
      if (!equalData(field(source, NODE_KEYS[k]), field(node, NODE_KEYS[k]))) {
        add('mail-block-changed', `${path}.${NODE_KEYS[k]}`, `changed “${name(source)}”`);
      }
    }
  }
  for (let i = 0; i < want.length; i++) {
    const id = field(want[i], 'id');
    if (apply(mapHas, wanted, [id]) && apply(mapGet, wanted, [id]) === want[i]) {
      add('mail-block-missing', 'chunks', `missing “${name(/** @type {MailNode} */ (want[i]))}”`);
    }
  }
  return { ok: findings.length === 0, findings };
}
