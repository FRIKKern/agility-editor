import { fieldPath } from '../model/binding.js';
import { copyData, isDataRecord } from '../model/intent.js';
import { HistoryError } from './stack.js';
import { currentTaste } from './taste-journal.js';

/** @typedef {import('./surface-replay.js').Surface} Surface */
/** @typedef {ReturnType<typeof import('./taste-journal.js').createTasteJournal>} Journal */
/** @typedef {Readonly<{ id: string, sequence: number }>} Revision */
/** @typedef {Readonly<Record<string, unknown>>} Bindings */
/** @typedef {{ surface: Surface | 'mail', checkpointId: string, stage2Id?: string | null,
 *   bindings?: Bindings }} PinInput */
/** @typedef {{ slug: string, revision: Revision, pins: readonly PinInput[] }} BookmarkInput */
/** @typedef {Readonly<{ stage1Id: string, stage2Id: string | null }>} Candidates */
/** @typedef {Readonly<{ surface: Surface, candidates: Candidates, bindings: Bindings }>} Pin */
/** @typedef {Readonly<{ slug: string, revision: Revision, pins: readonly Pin[] }>} Bookmark */
/** @typedef {Readonly<{ bookmarks: readonly Bookmark[] }>} Registry */

const SURFACES = /** @type {const} */ (['web', 'email', 'tui']);

/** @param {unknown} value @returns {value is string} */
const named = (value) => typeof value === 'string' && value.length > 0 && value.trim() === value;

/** @param {unknown} value */
function slugOf(value) {
  const slug = typeof value === 'string' ? value.trim() : '';
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) throw new HistoryError('a bookmark needs a lowercase slug');
  return slug;
}

/** @param {unknown} value */
const surfaceOf = (value) => value === 'mail' ? 'email' : SURFACES.find((surface) => surface === value);

/** @param {unknown} value */
function freezeData(value) {
  if (value !== null && typeof value === 'object') {
    for (const child of Object.values(value)) freezeData(child);
    Object.freeze(value);
  }
}

/** @param {readonly Bookmark[]} bookmarks @returns {Registry} */
function registryOf(bookmarks) {
  const ordered = bookmarks.toSorted((a, b) => a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0);
  return Object.freeze({ bookmarks: Object.freeze(ordered) });
}

/** Start an empty registry. Checkpoint journals are supplied when adding a bookmark. @returns {Registry} */
export function createBookmarkRegistry() {
  return registryOf([]);
}

/** @param {Registry} registry @param {unknown} name */
function findBookmark(registry, name) {
  const slug = slugOf(name);
  const bookmark = registry.bookmarks.find((entry) => entry.slug === slug);
  if (!bookmark) throw new HistoryError(`unknown bookmark slug ${slug}`);
  return bookmark;
}

/** @param {Registry} registry @param {string} slug */
function requireAvailable(registry, slug) {
  if (registry.bookmarks.some((entry) => entry.slug === slug)) {
    throw new HistoryError(`duplicate bookmark slug ${slug}`);
  }
}

/** @param {PinInput} pin @param {Revision} revision @param {ReadonlyMap<string, Journal>} checkpoints
 * @returns {Pin} */
function capturePin(pin, revision, checkpoints) {
  if (!isDataRecord(pin)) throw new HistoryError('expected a surface pin');
  const { checkpointId, stage2Id, bindings = {} } = pin;
  const surface = surfaceOf(pin.surface);
  if (!surface) throw new HistoryError('unknown Tier-1 surface');
  const journal = named(checkpointId) ? checkpoints?.get(checkpointId) : undefined;
  if (journal?.head?.sourceRev !== revision.id || surfaceOf(journal.head.surface) !== surface ||
    !isDataRecord(journal.checkpoint) || !Object.keys(journal.checkpoint).length) {
    throw new HistoryError(`missing Stage 1 checkpoint for ${surface} at revision ${revision.id}`);
  }
  if (stage2Id !== undefined && stage2Id !== null && (!named(stage2Id) ||
    !journal.entries.some((entry) => entry.kind === 'iteration' && entry.id === stage2Id))) {
    throw new HistoryError(`unknown Stage 2 candidate for ${surface} at checkpoint ${checkpointId}`);
  }
  if (!isDataRecord(bindings) || Object.keys(bindings).some((field) => !fieldPath(field))) {
    throw new HistoryError('bindings need a record keyed by safe field paths');
  }
  const candidateId = stage2Id === undefined ? currentTaste(journal).id : stage2Id;
  return { surface, candidates: { stage1Id: checkpointId, stage2Id: candidateId }, bindings };
}

/**
 * Pin one or more surfaces for a source revision. The caller supplies its revision sequence and a map of
 * Stage 1 checkpoint IDs to taste journals. A pin uses the journal's active candidate by default. Pass null
 * for Stage 1 or a recorded iteration ID to compare that candidate. Bindings are JSON data keyed by field path.
 * @param {Registry} registry @param {BookmarkInput} input @param {ReadonlyMap<string, Journal>} checkpoints
 */
export function addBookmark(registry, input, checkpoints) {
  /** @type {BookmarkInput} */
  const data = copyData(input, 'bookmark', (at, message) => { throw new HistoryError(`${at}: ${message}`); });
  if (!isDataRecord(data)) throw new HistoryError('expected a bookmark');
  const slug = slugOf(data.slug);
  requireAvailable(registry, slug);
  const { revision, pins } = data;
  if (!isDataRecord(revision) || !named(revision.id) || !Number.isSafeInteger(revision.sequence) ||
    revision.sequence < 0) throw new HistoryError('a bookmark needs a revision ID and a nonnegative sequence');
  if (registry.bookmarks.some((entry) => entry.revision.id === revision.id &&
    entry.revision.sequence !== revision.sequence)) {
    throw new HistoryError('conflicting sequence for bookmark revision');
  }
  if (!Array.isArray(pins) || !pins.length) throw new HistoryError('a bookmark needs at least one surface pin');

  const bySurface = new Map();
  for (const input of pins) {
    const pin = capturePin(input, revision, checkpoints);
    if (bySurface.has(pin.surface)) throw new HistoryError(`duplicate pin for ${pin.surface}`);
    bySurface.set(pin.surface, pin);
  }
  const bookmark = { slug, revision: { id: revision.id, sequence: revision.sequence },
    pins: SURFACES.filter((surface) => bySurface.has(surface)).map((surface) => bySurface.get(surface)) };
  freezeData(bookmark);
  return registryOf([...registry.bookmarks, bookmark]);
}

/** @param {Registry} registry @param {string} name @param {string} nextName */
export function renameBookmark(registry, name, nextName) {
  const current = findBookmark(registry, name);
  const slug = slugOf(nextName);
  if (current.slug === slug) return registry;
  requireAvailable(registry, slug);
  const renamed = Object.freeze({ ...current, slug });
  return registryOf(registry.bookmarks.map((entry) => entry === current ? renamed : entry));
}

/** @param {Registry} registry @param {string} name */
export function removeBookmark(registry, name) {
  const current = findBookmark(registry, name);
  return registryOf(registry.bookmarks.filter((entry) => entry !== current));
}

/** Read the immutable bookmarks in slug order. @param {Registry} registry */
export function listBookmarks(registry) {
  return registry.bookmarks;
}

/** @param {Bindings} before @param {Bindings} after */
function bindingChanges(before, after) {
  const from = Object.keys(before).sort();
  const to = Object.keys(after).sort();
  return {
    added: to.filter((field) => !Object.hasOwn(before, field)),
    removed: from.filter((field) => !Object.hasOwn(after, field)),
    changed: from.filter((field) => Object.hasOwn(after, field) &&
      JSON.stringify(before[field]) !== JSON.stringify(after[field])),
  };
}

/** Compare pins in Tier-1 surface order, with field paths sorted and a signed revision sequence delta.
 * @param {Registry} registry @param {string} fromName @param {string} toName */
export function compareBookmarks(registry, fromName, toName) {
  const before = findBookmark(registry, fromName);
  const after = findBookmark(registry, toName);
  /** @type {{ added: Surface[], removed: Surface[], retained: Surface[] }} */
  const coverage = { added: [], removed: [], retained: [] };
  const surfaces = SURFACES.flatMap((surface) => {
    const from = before.pins.find((pin) => pin.surface === surface);
    const to = after.pins.find((pin) => pin.surface === surface);
    if (!from && !to) return [];
    const membership = !from ? 'added' : !to ? 'removed' : 'retained';
    coverage[membership].push(surface);
    return [{ surface, from: from?.candidates ?? null, to: to?.candidates ?? null,
      bindings: bindingChanges(from?.bindings ?? {}, to?.bindings ?? {}) }];
  });
  const delta = after.revision.sequence - before.revision.sequence;
  const comparison = { from: before.slug, to: after.slug, coverage, surfaces,
    revision: { from: before.revision, to: after.revision, delta } };
  freezeData(comparison);
  return comparison;
}

/** Checkpoint IDs to retain during pruning, including the anchors of Stage 2 pins. @param {Registry} registry */
export function protectedCheckpointIds(registry) {
  const ids = registry.bookmarks.flatMap((entry) => entry.pins.map((pin) => pin.candidates.stage1Id));
  return Object.freeze([...new Set(ids)].sort());
}
