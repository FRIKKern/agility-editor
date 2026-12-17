import { fieldPath } from '../model/binding.js';
import { copyData, isDataRecord } from '../model/intent.js';
import { ownItems, ownLength, ownList, ownRecord } from '../model/own-data.js';
import { sameOwnData } from './own-equal.js';
import { HistoryError } from './stack.js';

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
// Registries made here: a forged or proxied one is refused, so no trap or getter of it runs.
const REGISTRIES = new WeakSet();
// Bound now: a later patch of Map.prototype.get, a proxy or a duck-typed `get` never picks the journal.
const mapGet = Function.prototype.call.bind(Map.prototype.get);

/** `get()`, or `fallback` if it throws: what a trap throws never passes. @template T @param {() => T} get
 * @param {T} fallback */
function attempt(get, fallback) {
  try {
    return get();
  } catch {
    return fallback;
  }
}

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
  const registry = Object.freeze({ bookmarks: Object.freeze(ordered) });
  REGISTRIES.add(registry);
  return registry;
}

/** The bookmarks of a registry this module made. @param {unknown} registry @returns {readonly Bookmark[]} */
function bookmarksOf(registry) {
  if (!REGISTRIES.has(/** @type {object} */ (registry))) throw new HistoryError('expected a bookmark registry');
  return /** @type {Registry} */ (registry).bookmarks;
}

/** Start an empty registry. Checkpoint journals are supplied when adding a bookmark. @returns {Registry} */
export function createBookmarkRegistry() {
  return registryOf([]);
}

/** Copy the caller's bookmark as JSON data. A value no trap lets be read is refused like any other bad data, never
 * thrown past here as what the copy threw. @param {unknown} input */
function copyBookmark(input) {
  /** @type {unknown} */ let refusal;
  try {
    return copyData(input, 'bookmark', (at, message) => { throw (refusal = new HistoryError(`${at}: ${message}`)); });
  } catch (error) {
    throw refusal && error === refusal ? refusal : new HistoryError('bookmark: cannot be read as JSON data');
  }
}

/** @param {Registry} registry @param {unknown} name */
function findBookmark(registry, name) {
  const slug = slugOf(name);
  const bookmark = bookmarksOf(registry).find((entry) => entry.slug === slug);
  if (!bookmark) throw new HistoryError(`unknown bookmark slug ${slug}`);
  return bookmark;
}

/** @param {Registry} registry @param {string} slug */
function requireAvailable(registry, slug) {
  if (bookmarksOf(registry).some((entry) => entry.slug === slug)) {
    throw new HistoryError(`duplicate bookmark slug ${slug}`);
  }
}

/** A pin is read from its copy's own data and its journal from own data only: a key the caller left out never comes
 * from Object.prototype, and a getter or a proxy trap in the journal never runs or throws past here. The journal is
 * read once: its entries must be dense, and the active candidate comes from that same snapshot.
 * @param {unknown} pin @param {Revision} revision @param {unknown} checkpoints @returns {Pin} */
function capturePin(pin, revision, checkpoints) {
  if (!isDataRecord(pin)) throw new HistoryError('expected a surface pin');
  const { checkpointId, stage2Id, bindings = {}, surface: kind } = ownRecord(pin);
  const surface = surfaceOf(kind);
  if (!surface) throw new HistoryError('unknown Tier-1 surface');
  const journal = named(checkpointId) ? attempt(() => mapGet(checkpoints, checkpointId), undefined) : undefined;
  const { head, checkpoint, entries, active } = ownRecord(journal);
  const scope = ownRecord(head), length = ownLength(entries), items = ownItems(entries);
  // A hole, a key at or past the length, or a later answer from a proxy is never read as an entry.
  const list = length >= 0 && items.length === length && items.every(([index], at) => index === at)
    ? items.map(([, entry]) => ownRecord(entry)) : null;
  if (!list || scope.sourceRev !== revision.id || surfaceOf(scope.surface) !== surface ||
    !attempt(() => isDataRecord(checkpoint), false) || !Object.keys(ownRecord(checkpoint)).length) {
    throw new HistoryError(`missing Stage 1 checkpoint for ${surface} at revision ${revision.id}`);
  }
  const iterations = list.filter((entry) => entry.kind === 'iteration');
  if (stage2Id !== undefined && stage2Id !== null && (!named(stage2Id) ||
    !iterations.some((entry) => entry.id === stage2Id))) {
    throw new HistoryError(`unknown Stage 2 candidate for ${surface} at checkpoint ${checkpointId}`);
  }
  if (!isDataRecord(bindings) || Object.keys(bindings).some((field) => !fieldPath(field))) {
    throw new HistoryError('bindings need a record keyed by safe field paths');
  }
  const current = Number.isSafeInteger(active) && active >= 0 && active < length ? list[active] : null;
  const candidateId = stage2Id !== undefined ? stage2Id : current?.kind === 'iteration' ? current.id : null;
  if (candidateId !== null && !named(candidateId)) {
    throw new HistoryError(`unknown Stage 2 candidate for ${surface} at checkpoint ${checkpointId}`);
  }
  return { surface, candidates: { stage1Id: checkpointId, stage2Id: candidateId }, bindings };
}

/**
 * Pin one or more surfaces for a source revision. The caller supplies its revision sequence and a map of
 * Stage 1 checkpoint IDs to taste journals. A pin uses the journal's active candidate by default. Pass null
 * for Stage 1 or a recorded iteration ID to compare that candidate. Bindings are JSON data keyed by field path.
 * @param {Registry} registry @param {BookmarkInput} input @param {ReadonlyMap<string, Journal>} checkpoints
 */
export function addBookmark(registry, input, checkpoints) {
  const stored = bookmarksOf(registry);
  const data = copyBookmark(input);
  if (!isDataRecord(data)) throw new HistoryError('expected a bookmark');
  const { slug: name, revision: at, pins } = ownRecord(data);
  const slug = slugOf(name);
  requireAvailable(registry, slug);
  const { id, sequence } = ownRecord(at);
  if (!isDataRecord(at) || !named(id) || !Number.isSafeInteger(sequence) || sequence < 0) {
    throw new HistoryError('a bookmark needs a revision ID and a nonnegative sequence');
  }
  const revision = { id, sequence };
  if (stored.some((entry) => entry.revision.id === id && entry.revision.sequence !== sequence)) {
    throw new HistoryError('conflicting sequence for bookmark revision');
  }
  const { length, items } = ownList(pins);
  if (length < 1 || items.length !== length) {
    throw new HistoryError('a bookmark needs at least one surface pin');
  }

  const bySurface = new Map();
  for (const item of items) {
    const pin = capturePin(item, revision, checkpoints);
    if (bySurface.has(pin.surface)) throw new HistoryError(`duplicate pin for ${pin.surface}`);
    bySurface.set(pin.surface, pin);
  }
  const bookmark = { slug, revision,
    pins: SURFACES.filter((surface) => bySurface.has(surface)).map((surface) => bySurface.get(surface)) };
  freezeData(bookmark);
  return registryOf([...stored, bookmark]);
}

/** @param {Registry} registry @param {string} name @param {string} nextName */
export function renameBookmark(registry, name, nextName) {
  const current = findBookmark(registry, name);
  const slug = slugOf(nextName);
  if (current.slug === slug) return registry;
  requireAvailable(registry, slug);
  const renamed = Object.freeze({ ...current, slug });
  return registryOf(bookmarksOf(registry).map((entry) => entry === current ? renamed : entry));
}

/** @param {Registry} registry @param {string} name */
export function removeBookmark(registry, name) {
  const current = findBookmark(registry, name);
  return registryOf(bookmarksOf(registry).filter((entry) => entry !== current));
}

/** Read the immutable bookmarks in slug order. @param {Registry} registry */
export function listBookmarks(registry) {
  return bookmarksOf(registry);
}

/** @param {Bindings} before @param {Bindings} after */
function bindingChanges(before, after) {
  const from = Object.keys(before).sort();
  const to = Object.keys(after).sort();
  return {
    added: to.filter((field) => !Object.hasOwn(before, field)),
    removed: from.filter((field) => !Object.hasOwn(after, field)),
    changed: from.filter((field) => Object.hasOwn(after, field) &&
      !sameOwnData(before[field], after[field])),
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
  const ids = bookmarksOf(registry).flatMap((entry) => entry.pins.map((pin) => pin.candidates.stage1Id));
  return Object.freeze([...new Set(ids)].sort());
}
