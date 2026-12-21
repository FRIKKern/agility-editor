// The draft checks and op dispatch behind session.js, on copies session-read.js made. Every built-in the session uses
// on its own lists, sets and strings is taken at load, so a page that replaces one later changes no answer.

import { isRecord, validateBindings } from '../model/binding.js';
import { validateSection } from '../model/place.js';
import { applyBindingOp } from '../ops/binding.js';
import { applyInsertAfter } from '../ops/insert-after.js';
import { applyOp, OpRefused } from '../ops/place.js';
import { applyRemoveBlock } from '../ops/remove-block.js';
import { applyTurnInto } from '../ops/turn-into.js';
import { put } from './session-read.js';

/** @typedef {import('../model/types.js').Section} Section */
/** @typedef {import('../model/binding.js').DocSchema} DocSchema */
/** @typedef {import('./session.js').Draft} Draft */
/** @typedef {import('./session.js').UserOp} UserOp */
/** @typedef {import('./session.js').Step} Step */

const GLOBAL = globalThis, apply = GLOBAL.Reflect.apply, construct = GLOBAL.Reflect.construct;
const isArray = GLOBAL.Array.isArray, trim = GLOBAL.String.prototype.trim, ErrorCtor = GLOBAL.Error;
const SavedSet = GLOBAL.Set, setHas = SavedSet.prototype.has, setAdd = SavedSet.prototype.add;

/** A fresh Set with the saved constructor. */
export const newSet = () => /** @type {Set<unknown>} */ (construct(SavedSet, []));
/** @param {Set<unknown>} set @param {unknown} value */
export const has = (set, value) => apply(setHas, set, [value]);
/** @param {Set<unknown>} set @param {unknown} value */
export const add = (set, value) => { apply(setAdd, set, [value]); };

/** @param {unknown} value @returns {value is string} */
export const named = (value) => typeof value === 'string' && apply(trim, value, []) !== '';

/** @param {unknown} value @returns {value is { id: string, type: string }} */
const namedBlock = (value) => isRecord(value) && named(value.id) && named(value.type);

/** @param {Section} section @param {Draft} doc @param {DocSchema} schema */
export function checkSection(section, doc, schema) {
  const blocks = isRecord(section) && named(section.id) && isArray(section.blocks) ? section.blocks : null;
  if (blocks === null) throw new OpRefused('section', 'a section needs an id and a list of named blocks');
  const ids = newSet();
  for (let i = 0; i < blocks.length; i++) {
    if (!namedBlock(blocks[i])) throw new OpRefused('section', 'a section needs an id and a list of named blocks');
  }
  for (let i = 0; i < blocks.length; i++) {
    if (has(ids, blocks[i].id)) throw new OpRefused('block', 'block ids must be unique within a section');
    add(ids, blocks[i].id);
  }
  /** @type {import('../model/types.js').Finding[]} */ const findings = [];
  const lists = [validateSection(section), validateBindings(section, doc, schema)];
  for (let k = 0; k < 2; k++) for (let i = 0; i < lists[k].length; i++) put(findings, findings.length, lists[k][i]);
  if (findings.length) throw new OpRefused(findings[0].code, findings[0].message, findings);
}

/** @param {Draft} doc @param {DocSchema} schema */
export function checkDraft(doc, schema) {
  if (!isRecord(doc) || !named(doc._rev) || !isArray(doc.sections)) {
    throw new OpRefused('draft', 'a draft needs a revision and a list of sections');
  }
  const ids = newSet(), sections = doc.sections;
  for (let i = 0; i < sections.length; i++) {
    checkSection(sections[i], doc, schema);
    if (has(ids, sections[i].id)) throw new OpRefused('section', 'section ids must be unique in a draft');
    add(ids, sections[i].id);
  }
}

/** Whether `section` holds the block `op` names by id. @param {Section} section @param {UserOp} op */
function holds(section, op) {
  const id = /** @type {{ id?: unknown }} */ (op).id, blocks = section.blocks;
  for (let i = 0; i < blocks.length; i++) if (blocks[i].id === id) return true;
  return false;
}

// The op fields the verbs write into a refusal, with the code each refusal has. A copied record has no prototype, so a
// template would throw on one: such a field is refused here, with its verb's code, before any verb runs.
const WRITTEN = /** @type {Record<string, string>} */ (
  { __proto__: null, place: 'frame', 'pin-frame': 'frame', unrelate: 'index', relate: 'at' });
/** @param {unknown} value */
const loud = (value) => value !== null && typeof value === 'object';

/** @param {Draft} doc @param {DocSchema} schema @param {UserOp} op */
export function applyToDraft(doc, schema, op) {
  if (!op || typeof op !== 'object' || isArray(op)) throw new OpRefused('op', 'a user op is an object');
  const key = typeof op.op === 'string' ? WRITTEN[op.op] : undefined;
  if (loud(op.section)) throw new OpRefused('section', 'that op field is not plain text');
  if (key !== undefined && loud(/** @type {Record<string, unknown>} */ (op)[key]))
    throw new OpRefused(key === 'at' ? 'index' : key, 'that op field is not plain text');
  const sections = doc.sections;
  let before = null, count = 0;
  for (let i = 0; i < sections.length; i++) {
    const section = sections[i];
    const match = op.section === undefined
      ? op.op !== 'set-section-variant' && op.op !== 'set-site-styles' && op.op !== 'set-compact-order'
        && holds(section, op)
      : section.id === op.section;
    if (match) { before = section; count++; }
  }
  if (count !== 1 || before === null) throw new OpRefused('section', 'the op must identify exactly one section');
  let section;
  switch (op.op) {
    case 'set-section-variant': case 'set-site-styles': case 'place': case 'pin-frame': case 'relate':
    case 'set-compact-order': case 'unrelate': section = applyOp(before, op).section; break;
    case 'insert-after': section = applyInsertAfter(before, op).section; break;
    // The session keeps whole drafts for undo, so a remove may take a block's places and close its rows.
    case 'remove-block': section = applyRemoveBlock(before, op, true).section; break;
    case 'bind-field':
    case 'unbind-field': section = applyBindingOp({ section: before, doc, schema }, op).state.section; break;
    case 'turn-into': section = applyTurnInto(before, op).section; break;
    default: throw new OpRefused('op', 'unknown session op');
  }
  /** @type {Section[]} */ const list = [];
  for (let i = 0; i < sections.length; i++) put(list, i, sections[i] === before ? section : sections[i]);
  const next = { __proto__: null, ...doc, sections: list };
  checkSection(section, next, schema);
  return next;
}

/** @param {unknown} error @param {'invalid-op' | 'invalid-edit' | 'invalid-trace'} reason */
export function refusal(error, reason) {
  if (error instanceof OpRefused) {
    return { ok: false, reason, code: error.code, findings: error.findings };
  }
  if (error instanceof ErrorCtor && error.name === 'DataCloneError') return { ok: false, reason };
  throw error;
}

/** @param {Step[]} steps */
export function rows(steps) {
  /** @type {object[]} */ const out = [];
  for (let i = steps.length - 1; i >= 0; i--) {
    const { before, after, attribution } = steps[i];
    put(out, out.length, { __proto__: null, prevRev: before._rev, rev: after._rev, ...attribution });
  }
  return out;
}
