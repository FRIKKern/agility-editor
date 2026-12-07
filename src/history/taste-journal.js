import { copyData, isDataRecord } from '../model/intent.js';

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

/** @param {unknown} value @returns {value is string} */
const named = (value) => typeof value === 'string' && value.length > 0 && value.trim() === value;

/** @param {unknown} value */
function freezeData(value) {
  if (value !== null && typeof value === 'object') {
    for (const child of Object.values(value)) freezeData(child);
    Object.freeze(value);
  }
}

/** @param {unknown} value @param {string} name @returns {DataRecord} */
function snapshot(value, name) {
  if (!isDataRecord(value) || !Object.keys(value).length) {
    throw new TasteJournalError('data', `${name} needs a nonempty data record`);
  }
  const data = copyData(value, name, (path, message) => {
    throw new TasteJournalError('data', `${path} ${message}`);
  });
  freezeData(data);
  return data;
}

/**
 * Start a journal for one target projection of one source revision. The caller supplies the verified Stage 1 IR.
 * Create a fresh journal when the source revision or projection changes.
 * @param {{ sourceRev: string, surface: string, checkpoint: unknown }} options @returns {Journal}
 */
export function createTasteJournal({ sourceRev, surface, checkpoint }) {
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

/** @param {DataRecord} translation @param {DataRecord} comparison @returns {Decision} */
function decide({ ok, violations }, { decision }) {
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
 * @param {Journal} journal
 * @param {{ basedOn: Head, id: string, candidate: unknown, translation: unknown, comparison: unknown }} review
 * @returns {Journal}
 */
export function recordTasteIteration(journal, { basedOn, id, candidate, translation, comparison }) {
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
  const entry = journal.entries[index];
  if (entry?.kind !== 'iteration' || entry.decision !== 'use-stage-2') {
    throw new TasteJournalError('iteration', 'restore needs an approved iteration from this checkpoint');
  }
  return journal.active === index ? journal : append(journal, { kind: 'restore', id }, index);
}

/** The active, immutable IR and the stage it came from. @param {Journal} journal */
export function currentTaste({ checkpoint, entries, active }) {
  const entry = active === null ? undefined : entries[active];
  if (entry?.kind === 'iteration') {
    return { stage: 2, id: entry.id, ir: entry.candidate };
  }
  return { stage: 1, id: null, ir: checkpoint };
}
