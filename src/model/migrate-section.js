// A stored section, read in either spelling it is stored in today, and returned as seam 1 v1 (docs/SEAMS.md).
//
// Two spellings exist, both inside PortableDoc pages of `version: 1`:
// - "portabledoc-1": as Barkpark stores and syncs it (goldens/*/0N-barkpark-*.json). Grid tokens are bare spacing
//   names ("md", "sm") and an empty relation list may be left out.
// - "seam-1": this editor's spelling. Grid tokens are token names ("token:row.m") and relations is a list.
// A section has no version field of its own; the seam is additive-only, so anything newer than v1 (a frame or
// relation outside the v1 vocabulary, a token v1 does not draw) is refused with a finding, never guessed at or dropped.
// The caller's data is read once, as own data, by migrate-section-read.js; this file reads only that copy, by its own
// keys, with built-ins taken at load, so nothing Object.prototype or Array.prototype holds is ever a value here.

import {
  append, call, copyStored, isList, isRecordCopy, keysOf, memo, own, owns, put, record, relative, sortBy,
} from './migrate-section-read.js';
import { validateSection } from './place.js';

/** @typedef {import('./types.js').Section} Section */
/** @typedef {import('./types.js').Finding} Finding */
/** @typedef {'portabledoc-1' | 'seam-1'} StoredSpelling */

/** @type {StoredSpelling} */
export const CURRENT_SPELLING = 'seam-1';

const SavedWeakMap = globalThis.WeakMap, SavedTypeError = globalThis.TypeError;
const wmGet = SavedWeakMap.prototype.get, wmSet = SavedWeakMap.prototype.set, wmDelete = SavedWeakMap.prototype.delete;

/** A record with no prototype of each pair. @param {[string, string][]} pairs */
function lookupOf(pairs) {
  const out = record();
  for (let i = 0; i < pairs.length; i++) put(out, pairs[i][0], pairs[i][1]);
  return out;
}

// Barkpark's own equivalence (its place renderer reads token:gap.s/token:row.s as "sm", token:*.l as "lg",
// token:gap.none as "none" and token:*.m as "md"). Any other bare name is refused, not read as the "md" default.
const BARE = lookupOf([]);
put(BARE, 'row', lookupOf([['sm', 'token:row.s'], ['md', 'token:row.m'], ['lg', 'token:row.l']]));
put(BARE, 'gap', lookupOf([['none', 'token:gap.none'], ['sm', 'token:gap.s'], ['md', 'token:gap.m'],
  ['lg', 'token:gap.l']]));

// The v1 grid tokens: the ones the editor and Barkpark's renderer both draw. Any other token name, or a row token
// given as a gap, is refused rather than drawn as some default. NAMES lists each kind's, in BARE's order.
const TOKENS = record(), NAMES = record(), KINDS = /** @type {const} */ (['row', 'gap']);
for (let k = 0; k < KINDS.length; k++) {
  const key = KINDS[k], bare = own(BARE, key), names = keysOf(bare), tokens = record();
  let list = '';
  for (let i = 0; i < names.length; i++) {
    const token = /** @type {string} */ (own(bare, names[i]));
    put(tokens, token, true);
    list += `${i ? ', ' : ''}${token}`;
  }
  put(TOKENS, key, tokens);
  put(NAMES, key, list);
}
// Keys that name an object's prototype machinery are never stored data.
const UNSAFE_KEYS = lookupOf([['__proto__', '1'], ['constructor', '1'], ['prototype', '1']]);

/** A stored section that cannot be read as seam 1 v1. `findings` holds every finding, paths relative to the section;
 * the first one names the error. */
export class StoredSectionError extends SavedTypeError {
  // Class fields are defined, never assigned, so a setter planted on Object.prototype never takes them.
  name = 'StoredSectionError';
  /** @type {string} */ code;
  /** @type {string} */ path;
  /** @type {Finding[]} */ findings;
  /** @param {Finding[]} findings */
  constructor(findings) {
    const first = findings[0], code = first.code, path = first.path;
    const at = path ? `section.${path}` : 'section';
    super(`${at}: ${first.message}`);
    this.code = code;
    this.path = at;
    this.findings = findings;
  }
}

// The refusals this reader raised and that have not left it yet, each with its message as raised. A caught value is
// told apart by identity, never by instanceof or a property read: a proxy trap can throw anything, a revoked proxy
// makes instanceof throw, and a forged prototype passes it. A refusal is taken out as it leaves the read that raised
// it, so one a caller caught, changed and threw again from a trap in a later read is unreadable data like any other.
/** @type {WeakMap<object, string>} */
const RAISED = new SavedWeakMap();

/** @param {Finding[]} findings @returns {never} */
function refuse(findings) {
  const error = new StoredSectionError(findings);
  call(wmSet, RAISED, [error, error.message]);
  throw error;
}

/** One read, never throwing: its result, or its refusal with that refusal's message as raised. Every key is its
 * own, so a destructuring reader never reaches Object.prototype.
 * @param {unknown} stored
 * @returns {{ read: ReturnType<typeof migrate>, error: undefined, message: undefined }
 *   | { read: undefined, error: StoredSectionError, message: string }} */
function attempt(stored) {
  try {
    return { read: migrate(stored), error: undefined, message: undefined };
  } catch (error) {
    const message = call(wmGet, RAISED, [error]);
    if (message !== undefined && call(wmDelete, RAISED, [error])) {
      return { read: undefined, error: /** @type {StoredSectionError} */ (error), message };
    }
    // Unreadable in a way no check above names: still a refusal, never an exception past the reader.
    const fresh = new StoredSectionError([finding('section', '', 'cannot be read as a seam 1 section')]);
    return { read: undefined, error: fresh, message: fresh.message };
  }
}

/** @param {string} code @param {string} path @param {string} message @returns {Finding} */
const finding = (code, path, message) => ({ code, path, message });

/** @param {string} path @param {string} message @returns {never} */
function corrupt(path, message) {
  return refuse([finding('stored-data', relative(path), message)]);
}

// A place is keyed by its block's id, and a block id may be any string (test/m3-derived-default.test.mjs keeps a block
// called "__proto__"), so a places key that is a child's id is the one position where such a key is data.
const PATH = ['layout', 'frames', '*', 'places'];

/** Every own key, at any depth, that names prototype machinery, except a child's id as a places key.
 * @param {Record<string, unknown>} section @returns {Finding[]} */
function unsafeKeys(section) {
  const ids = record(), blocks = own(section, 'blocks');
  if (isList(blocks)) {
    for (let i = 0; i < blocks.length; i++) {
      const id = isRecordCopy(own(blocks, i)) ? own(own(blocks, i), 'id') : undefined;
      if (typeof id === 'string') put(ids, id, true);
    }
  }
  /** @type {Finding[]} */ const out = [];
  // The root's path is undefined, not '', so an empty key keeps its segment.
  /** @type {[unknown, string | undefined, number][]} */ const pending = [[section, undefined, 0]];
  let top = 1;
  while (top > 0) {
    const next = own(pending, --top), value = next[0], path = next[1], depth = next[2];
    if (value === null || typeof value !== 'object') continue;
    const keys = keysOf(value);
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i], at = path === undefined ? key : `${path}.${key}`;
      const onPath = depth >= 0 && depth < PATH.length && (PATH[depth] === '*' || PATH[depth] === key);
      const placeKey = depth === PATH.length && owns(ids, key);
      if (owns(UNSAFE_KEYS, key) && !placeKey) append(out, finding('unsafe-key', at, `${key} is not allowed as a key`));
      else put(pending, top++, [own(value, key), at, onPath || placeKey ? depth + 1 : -1]);
    }
  }
  return sortBy(out, (x, y) => (x.path < y.path ? -1 : 1));
}

/** Seam 1 reads blocks by id; each must be a record with a string id and type. @param {unknown} blocks */
function blockFindings(blocks) {
  if (!isList(blocks)) return [finding('blocks', 'blocks', 'blocks is a list')];
  /** @type {Finding[]} */ const out = [];
  for (let i = 0; i < blocks.length; i++) {
    const block = own(blocks, i), id = own(block, 'id'), type = own(block, 'type');
    if (!isRecordCopy(block) || typeof id !== 'string' || id === '' || typeof type !== 'string' || type === '')
      append(out, finding('block', `blocks.${i}`, 'a block is an object with a string id and type'));
  }
  return out;
}

/** Token names seam 1's syntax accepts but v1 does not draw. @param {unknown} layout @param {Finding[]} found
 * @param {Finding[]} out */
function tokenFindings(layout, found, out) {
  const grid = isRecordCopy(layout) && isRecordCopy(own(layout, 'grid')) ? own(layout, 'grid') : undefined;
  for (let k = 0; k < KINDS.length; k++) {
    const key = KINDS[k], token = own(grid, key), path = `layout.grid.${key}`;
    if (typeof token !== 'string' || owns(own(TOKENS, key), token)) continue;
    let named = false;
    for (let i = 0; i < found.length; i++) if (own(own(found, i), 'path') === path) named = true;
    if (!named) append(out, finding('grid-token', path, `${token} is not a v1 ${key} token (${own(NAMES, key)})`));
  }
}

/**
 * Read a stored section as seam 1 v1. The input is never changed and never trusted: it is copied as plain JSON
 * data first, without running accessors, so a cycle, a getter, a hidden property, a non-JSON value or a prototype
 * key is refused. Ids, block order (the reading order), places, focal points, pins, relations and unknown keys are
 * kept as they are. Reading the result again returns it unchanged, with no steps. It throws only StoredSectionError.
 * @param {unknown} stored
 * @returns {{ section: Section, from: StoredSpelling, steps: string[] }}
 * @throws {StoredSectionError}
 */
export function migrateSection(stored) {
  const outcome = attempt(stored);
  if (outcome.error) throw outcome.error;
  return /** @type {ReturnType<typeof migrate>} */ (outcome.read);
}

/** @param {unknown} stored @returns {{ section: Section, from: StoredSpelling, steps: string[] }} */
function migrate(stored) {
  let section;
  try {
    section = copyStored(stored, 'section', memo(), corrupt);
  } catch (error) {
    // A proxy trap that throws, or nesting too deep to copy, is unreadable data too.
    if (call(wmGet, RAISED, [error]) !== undefined) throw error;
    refuse([finding('stored-data', '', 'cannot be read as JSON data')]);
  }
  if (!isRecordCopy(section)) refuse([finding('section', '', 'a stored section is an object')]);
  const unreadable = unsafeKeys(section), blocks = blockFindings(own(section, 'blocks'));
  for (let i = 0; i < blocks.length; i++) append(unreadable, blocks[i]);
  if (unreadable.length) refuse(unreadable);
  /** @type {string[]} */ const steps = [];
  const layout = own(section, 'layout');
  if (isRecordCopy(layout) && own(layout, 'mode') === 'place') {
    const grid = own(layout, 'grid');
    if (isRecordCopy(grid)) {
      for (let k = 0; k < KINDS.length; k++) {
        const key = KINDS[k], bare = own(grid, key), table = own(BARE, key);
        const token = typeof bare === 'string' && owns(table, bare) ? own(table, bare) : undefined;
        if (!token) continue;
        append(steps, `layout.grid.${key}: ${bare} -> ${token}`);
        put(grid, key, token);
      }
    }
    if (!owns(layout, 'relations')) {
      append(steps, 'layout.relations: left out -> []');
      put(layout, 'relations', []);
    }
  }
  const seam = validateSection(section);
  /** @type {Finding[]} */ const findings = [];
  for (let i = 0; i < seam.length; i++) append(findings, own(seam, i));
  tokenFindings(layout, seam, findings);
  if (findings.length) refuse(findings);
  return { section: /** @type {Section} */ (section), from: steps.length ? 'portabledoc-1' : CURRENT_SPELLING, steps };
}

/**
 * What the editor loads (element/controller.js): the stored section read as seam 1, `null` for no section, or the
 * refusal's message. It never throws.
 * @param {unknown} stored
 * @returns {{ section: Section | null, fault?: undefined } | { section?: undefined, fault: string }}
 */
export function readStoredSection(stored) {
  if (stored == null) return { section: null };
  const outcome = attempt(stored);
  return outcome.read ? { section: outcome.read.section } : { fault: /** @type {string} */ (outcome.message) };
}
