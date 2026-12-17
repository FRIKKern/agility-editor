import { copyData, isDataRecord } from '../model/intent.js';
import { isList } from '../model/own-data.js';

/** @typedef {Readonly<Record<string, unknown>>} DataRecord */
/** @typedef {'use-stage-2' | 'refine-stage-2' | 'rollback-to-stage-1'} Decision */
/** @typedef {Readonly<{ sourceRev: string, surface: string, version: number }>} Head */
/** @typedef {Readonly<{ kind: 'iteration', id: string, candidate: DataRecord,
 *   translation: DataRecord, comparison: DataRecord, decision: Decision }>} Iteration */
/** @typedef {Readonly<{ kind: 'rollback' } | { kind: 'restore', id: string }>} Navigation */
/** @typedef {Readonly<{ head: Head, checkpoint: DataRecord, entries: readonly (Iteration | Navigation)[],
 *   active: number | null }>} Journal */

export class TasteJournalError extends Error {
  /** @param {string} code @param {string} message */
  constructor(code, message) {
    super(message);
    this.name = 'TasteJournalError';
    this.code = code;
  }
}

/** No refusal yet: never equal to anything a trap throws, undefined included. */
const NONE = Symbol('no refusal');

/** @param {unknown} value @returns {value is string} */
const named = (value) => typeof value === 'string' && value.length > 0 && value.trim() === value;

/** @param {unknown} value */
function freezeData(value) {
  if (value !== null && typeof value === 'object') {
    for (const child of Object.values(value)) freezeData(child);
    Object.freeze(value);
  }
}

/** An own data property; none for a prototype's, an accessor, or a proxy whose trap throws.
 * @param {unknown} record @param {string} key */
function own(record, key) {
  try {
    const entry = record !== null && typeof record === 'object' ? Object.getOwnPropertyDescriptor(record, key) : null;
    return entry && Object.hasOwn(entry, 'value') ? entry.value : undefined;
  } catch {
    return undefined;
  }
}

/** A frozen copy of a nonempty data record. A value that cannot be read, such as a revoked proxy, is refused as data:
 * what a trap threw is never passed on or asked what it is.
 * @param {unknown} value @param {string} name @returns {DataRecord} */
function snapshot(value, name) {
  /** @type {unknown} */ let refusal = NONE;
  const refuse = (/** @type {string} */ message) => { throw (refusal = new TasteJournalError('data', message)); };
  try {
    const empty = `${name} needs a nonempty data record`;
    if (!isDataRecord(value)) refuse(empty);
    // Counted on the copy: a proxy may report keys once and none the next time.
    const data = copyData(value, name, (path, message) => refuse(`${path} ${message}`));
    if (!Object.keys(data).length) refuse(empty);
    freezeData(data);
    return data;
  } catch (error) {
    if (error === refusal) throw error;
    throw new TasteJournalError('data', `${name} cannot be read as data`);
  }
}

/**
 * Start a journal for one target projection of one source revision. The caller supplies the verified Stage 1 IR.
 * Create a fresh journal when the source revision or projection changes. Options are read from their own data.
 * @param {{ sourceRev: string, surface: string, checkpoint: unknown }} options @returns {Journal}
 */
export function createTasteJournal(options) {
  const [sourceRev, surface, checkpoint] = ['sourceRev', 'surface', 'checkpoint'].map((key) => own(options, key));
  if (!named(sourceRev) || !named(surface)) {
    throw new TasteJournalError('scope', 'a checkpoint needs a source revision and target surface');
  }
  return Object.freeze({ head: Object.freeze({ sourceRev, surface, version: 0 }),
    checkpoint: snapshot(checkpoint, 'checkpoint'), entries: Object.freeze([]), active: null });
}

/** @param {Journal} journal @param {Iteration | Navigation} entry @param {number | null} active @returns {Journal} */
function append(journal, entry, active) {
  const entries = Object.freeze([...journal.entries, Object.freeze(entry)]);
  const head = Object.freeze({ ...journal.head, version: entries.length });
  return Object.freeze({ head, checkpoint: journal.checkpoint, entries, active });
}

/** @param {Journal} journal @param {string} id */
function findIteration(journal, id) {
  return journal.entries.findIndex((entry) => entry.kind === 'iteration' && entry.id === id);
}

/** The verdict and decision come from the records' own data, never from Object.prototype.
 * @param {DataRecord} translation @param {DataRecord} comparison @returns {Decision} */
function decide(translation, comparison) {
  const ok = own(translation, 'ok'), violations = own(translation, 'violations');
  const decision = own(comparison, 'decision');
  if (!Array.isArray(violations) || ok !== (violations.length === 0)) {
    throw new TasteJournalError('review', 'expected a translation verdict with its violations');
  }
  if (decision !== 'use-stage-2' && decision !== 'refine-stage-2' && decision !== 'rollback-to-stage-1') {
    throw new TasteJournalError('review', 'expected a visual comparison decision');
  }
  return ok ? decision : 'rollback-to-stage-1';
}

/**
 * Record one reviewed Stage 2 candidate alongside its translation verdict and visual comparison. Capture
 * `basedOn` as `journal.head` before review begins. Submit the result against the latest journal value.
 * The head is a local identity token, so a pending review cannot follow a different branch or checkpoint.
 * A passing candidate becomes active. A refinement keeps the current projection. A regression selects Stage 1.
 * The review is read from its own data: one that cannot be read is stale.
 * @param {Journal} journal
 * @param {{ basedOn: Head, id: string, candidate: unknown, translation: unknown, comparison: unknown }} review
 * @returns {Journal}
 */
export function recordTasteIteration(journal, review) {
  const [basedOn, id, candidate, translation, comparison] = ['basedOn', 'id', 'candidate', 'translation', 'comparison']
    .map((key) => own(review, key));
  if (basedOn !== journal.head) throw new TasteJournalError('stale', 'the review belongs to a different journal head');
  if (!named(id) || findIteration(journal, id) !== -1) {
    throw new TasteJournalError('iteration', 'a taste iteration needs a unique id');
  }
  const checked = snapshot(translation, 'translation');
  const compared = snapshot(comparison, 'comparison');
  const decision = decide(checked, compared);
  let active = journal.active;
  if (decision === 'use-stage-2') active = journal.entries.length;
  if (decision === 'rollback-to-stage-1') active = null;
  return append(journal, { kind: 'iteration', id, candidate: snapshot(candidate, 'candidate'),
    translation: checked, comparison: compared, decision }, active);
}

/** Return to the original Stage 1 snapshot. Repeated rollback at Stage 1 leaves the journal as it is.
 * @param {Journal} journal @returns {Journal}
 */
export function rollbackTaste(journal) {
  return journal.active === null ? journal : append(journal, { kind: 'rollback' }, null);
}

/** Activate a previously approved iteration from this checkpoint.
 * @param {Journal} journal @param {string} id @returns {Journal}
 */
export function restoreTasteIteration(journal, id) {
  const index = findIteration(journal, id);
  const entry = own(journal.entries, String(index));
  if (own(entry, 'kind') !== 'iteration' || own(entry, 'decision') !== 'use-stage-2') {
    throw new TasteJournalError('iteration', 'restore needs an approved iteration from this checkpoint');
  }
  return journal.active === index ? journal : append(journal, { kind: 'restore', id }, index);
}

/** The active, immutable IR and the stage it came from. The journal is read from its own data: `active` counts only
 * as a safe integer below the entries list's own `length`, and names an own entry. @param {Journal} journal */
export function currentTaste(journal) {
  const entries = own(journal, 'entries'), active = own(journal, 'active');
  const length = isList(entries) ? own(entries, 'length') : 0;
  const entry = Number.isSafeInteger(active) && active >= 0 && active < length ? own(entries, String(active)) : null;
  if (own(entry, 'kind') === 'iteration') {
    return { stage: 2, id: own(entry, 'id'), ir: own(entry, 'candidate') };
  }
  return { stage: 1, id: null, ir: own(journal, 'checkpoint') };
}
