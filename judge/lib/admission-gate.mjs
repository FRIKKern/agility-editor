import { types } from 'node:util';
import { validateSection } from '../../src/model/place.js';
import { applyBlockPatch } from '../../src/ops/patch-block.js';
import { applyOp, OpRefused } from '../../src/ops/place.js';

/** @typedef {import('../../src/model/types.js').Finding} Finding */
/** @typedef {import('../../src/model/types.js').Section} Section */
/** @typedef {{ admitted: false, reasons: Finding[] }} Refused */

const MAX_OPS = 64;
const MAX_BLOCKS = 256;
const MAX_DEPTH = 32;
const MAX_VALUES = 20_000;
const MAX_TEXT = 1_000_000;
const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const EXTERNAL_MARKERS = new RegExp([
  'y' + 'ui_', 's' + 'qs-', 'square' + 'space', 'data-' + 'rte-preserve', '\\.fe-' + 'block-', '@ui' + '-sdk/',
].join('|'), 'i');
const UNSAFE_TEXT = /<[a-z!?/]|\bjavascript\s*:|\bon[a-z][\w:-]*\s*=/i;
const EVENT_KEY = /^on[a-z][\w:-]*$/i;
const OP_FIELDS = new Map([
  ['place', ['frame', 'id', 'area', 'z', 'derived']],
  ['relate', ['relation', 'at']],
  ['unrelate', ['index']],
  ['pin-frame', ['frame', 'pin', 'places']],
  ['patch-block', ['id', 'set']],
]);
const COMMON_FIELDS = ['op', 'section', 'ifRev'];

const hasText = (value) => typeof value === 'string' && value.trim().length > 0;
const record = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

class AdmissionRefused extends Error {
  /** @param {Finding[]} reasons */
  constructor(reasons) {
    super(reasons[0].message);
    this.reasons = reasons;
  }
}

/** @returns {never} */
function refuse(code, path, message) {
  throw new AdmissionRefused([{ code, path, message }]);
}

/** @param {Finding[]} findings @param {string} path */
function atPath(findings, path) {
  return findings.map((finding) => ({ ...finding, path: finding.path ? `${path}.${finding.path}` : path }));
}

/** @param {unknown} error @param {string} path @returns {Refused} */
function rejected(error, path) {
  if (error instanceof AdmissionRefused) return { admitted: false, reasons: error.reasons };
  if (error instanceof OpRefused) {
    const reasons = error.findings.length ? atPath(error.findings, path)
      : [{ code: error.code, path, message: error.message }];
    return { admitted: false, reasons };
  }
  return { admitted: false, reasons: [{ code: 'invalid-data', path, message: 'could not validate the data' }] };
}

/** Inspect descriptors before reading input and return detached JSON data.
 * @param {unknown} input @param {string} root
 */
function copyData(input, root) {
  const ancestors = new Set();
  let values = 0;
  let characters = 0;

  function checkText(text, path) {
    characters += text.length;
    if (characters > MAX_TEXT) refuse('data-limit', path, 'text exceeds the admission limit');
    const clean = text.replace(/[\0\t\r\n]/g, '');
    if (UNSAFE_TEXT.test(text) || UNSAFE_TEXT.test(clean))
      refuse('unsafe-content', path, 'markup, event handlers and script URLs are forbidden');
    if (EXTERNAL_MARKERS.test(clean)) refuse('external-marker', path, 'forbidden external marker');
  }

  /** @param {unknown} value @param {string} path @param {number} depth @returns {any} */
  function copy(value, path, depth) {
    if (++values > MAX_VALUES || depth > MAX_DEPTH) refuse('data-limit', path, 'data exceeds the admission limit');
    if (typeof value === 'string') { checkText(value, path); return value; }
    if (value === null || typeof value === 'boolean' || Number.isFinite(value)) return value;
    if (types.isProxy(value)) refuse('proxy', path, 'expected data without proxies');
    if (typeof value !== 'object' || ancestors.has(value)) refuse('data', path, 'expected acyclic JSON data');

    const list = Array.isArray(value);
    const proto = Object.getPrototypeOf(value);
    if (list ? proto !== Array.prototype : proto !== Object.prototype && proto !== null)
      refuse('data', path, 'expected a plain object or array');
    if (list && value.length > MAX_VALUES - values) refuse('data-limit', path, 'array exceeds the admission limit');
    const keys = Reflect.ownKeys(value);
    if (list && keys.length !== value.length + 1) refuse('data', path, 'expected a dense array');
    if (keys.length > MAX_VALUES - values + Number(list)) refuse('data-limit', path, 'too many properties');

    ancestors.add(value);
    const result = list ? [] : {};
    for (const key of list ? Array.from({ length: value.length }, (_, index) => String(index)) : keys) {
      if (typeof key !== 'string' || UNSAFE_KEYS.has(key)) refuse('data-key', path, 'expected safe string keys');
      if (key.length > 256) refuse('data-limit', path, 'property name exceeds the admission limit');
      checkText(key, path);
      const at = `${path}.${key}`;
      const slot = Object.getOwnPropertyDescriptor(value, key);
      if (!slot?.enumerable || !Object.hasOwn(slot, 'value'))
        refuse('data-property', at, 'expected an enumerable data property');
      const field = key.toLowerCase();
      if (EVENT_KEY.test(key)) refuse('unsafe-content', at, 'event handlers are forbidden');
      if (field === 'publish' || (field === 'op' && /^publish$/i.test(asText(slot.value))))
        refuse('publish', at, 'publishing is not an admission operation');
      if (/^accepted_?by$/.test(field) || (field === 'status' && /^accepted$/i.test(asText(slot.value))))
        refuse('human-override', at, 'proof acceptance must come through the human publish review');
      result[key] = copy(slot.value, at, depth + 1);
    }
    ancestors.delete(value);
    return result;
  }

  return copy(input, root, 0);
}

const asText = (value) => typeof value === 'string' ? value.trim() : '';

/** @param {any} section @param {string} path @param {boolean} [composition] @returns {Section} */
function checkSection(section, path, composition = false) {
  if (!record(section) || !hasText(section.id)) refuse('section', path, 'expected a section with an id');
  if (!Array.isArray(section.blocks)) refuse('blocks', `${path}.blocks`, 'expected an array of blocks');
  if (composition && (section.blocks.length < 1 || section.blocks.length > MAX_BLOCKS))
    refuse('block-count', `${path}.blocks`, `a composition needs 1 to ${MAX_BLOCKS} blocks`);
  const ids = new Set();
  for (const [index, block] of section.blocks.entries()) {
    if (!record(block) || !hasText(block.type) || !hasText(block.id) || UNSAFE_KEYS.has(block.id) || ids.has(block.id))
      refuse('block', `${path}.blocks.${index}`, 'each block needs a type and a unique, safe id');
    ids.add(block.id);
  }
  const findings = validateSection(section);
  if (findings.length) throw new AdmissionRefused(atPath(findings, path));
  return section;
}

/** @param {Section} section @param {any} op @param {string} path */
function replay(section, op, path) {
  const fields = record(op) && OP_FIELDS.get(op.op);
  if (!fields) refuse('op', path, 'expected an arrangement or patch-block operation');
  for (const key of Object.keys(op)) {
    if (!COMMON_FIELDS.includes(key) && !fields.includes(key))
      refuse('op-field', `${path}.${key}`, 'unexpected operation field');
  }
  for (const key of ['section', 'ifRev']) {
    if (Object.hasOwn(op, key) && !hasText(op[key])) refuse('op-field', `${path}.${key}`, 'expected a nonempty string');
  }
  if (op.op === 'patch-block') return applyBlockPatch(section, op).section;
  if ((op.op === 'place' || op.op === 'pin-frame') &&
      (!hasText(op.frame) || !Object.hasOwn(section.layout.frames, op.frame)))
    refuse('frame', `${path}.frame`, 'expected a frame belonging to this section');
  if (op.op === 'place' && (op.area === null || UNSAFE_KEYS.has(op.id)))
    refuse('place', path, 'place needs an area and a safe block id');
  if (op.op === 'relate' && Object.hasOwn(op, 'at') && !Number.isInteger(op.at))
    refuse('index', `${path}.at`, 'expected a relation index');
  if (op.op === 'pin-frame' && op.places !== undefined && (op.pin === null) !== (op.places === null))
    refuse('pin', `${path}.places`, 'pinning needs places and unpinning removes them');
  return applyOp(section, op).section;
}

/**
 * Preview a batch atomically. The caller supplies the actor type from its authenticated session.
 * @param {unknown} section @param {unknown} proposal
 * @returns {Refused | { admitted: true, section: Section, opsApplied: number }}
 */
export function admitProposal(section, proposal) {
  let path = 'proposal';
  try {
    const draft = copyData(proposal, path);
    if (!record(draft) || !['agent', 'human'].includes(draft.actorType))
      refuse('actor', 'proposal.actorType', 'expected an agent or human actor');
    const { actorType, docId, ops } = draft;
    if (!hasText(docId) || /\s|[\x00-\x1f\x7f]/.test(docId))
      refuse('doc-id', 'proposal.docId', 'expected a document id');
    if (actorType === 'agent' && (!/^drafts\..+$/.test(docId) || /publish/i.test(docId)))
      refuse('draft-only', 'proposal.docId', 'agents may edit draft documents only');
    if (!Array.isArray(ops) || ops.length < 1 || ops.length > MAX_OPS)
      refuse('op-count', 'proposal.ops', `a proposal needs 1 to ${MAX_OPS} operations`);

    path = 'section';
    let next = checkSection(copyData(section, path), path);
    for (const [index, op] of ops.entries()) {
      path = `proposal.ops.${index}`;
      next = checkSection(replay(next, op, path), path);
    }
    return { admitted: true, section: next, opsApplied: ops.length };
  } catch (error) {
    return rejected(error, path);
  }
}

/** @param {unknown} composition @returns {Refused | { admitted: true, composition: any }} */
export function admitComposition(composition) {
  try {
    const data = copyData(composition, 'composition');
    if (!record(data) || !hasText(data.name)) refuse('name', 'composition.name', 'expected a composition name');
    if (!hasText(data.version) && !(Number.isSafeInteger(data.version) && data.version > 0))
      refuse('version', 'composition.version', 'expected a version string or positive integer');
    checkSection(data.section, 'composition.section', true);
    return { admitted: true, composition: data };
  } catch (error) {
    return rejected(error, 'composition.section');
  }
}
