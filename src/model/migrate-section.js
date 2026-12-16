// A stored section, read in either spelling it is stored in today, and returned as seam 1 v1 (docs/SEAMS.md).
//
// Two spellings exist, both inside PortableDoc pages of `version: 1`:
// - "portabledoc-1": as Barkpark stores and syncs it (goldens/*/0N-barkpark-*.json). Grid tokens are bare spacing
//   names ("md", "sm") and an empty relation list may be left out.
// - "seam-1": this editor's spelling. Grid tokens are token names ("token:row.m") and relations is a list.
// A section has no version field of its own; the seam is additive-only, so anything newer than v1 (a frame or
// relation outside the v1 vocabulary, a token v1 does not draw) is refused with a finding, never guessed at or dropped.

import { isDataRecord } from './intent.js';
import { validateSection } from './place.js';

/** @typedef {import('./types.js').Section} Section */
/** @typedef {import('./types.js').Finding} Finding */
/** @typedef {'portabledoc-1' | 'seam-1'} StoredSpelling */

/** @type {StoredSpelling} */
export const CURRENT_SPELLING = 'seam-1';

// Barkpark's own equivalence (its place renderer reads token:gap.s/token:row.s as "sm", token:*.l as "lg",
// token:gap.none as "none" and token:*.m as "md"). Any other bare name is refused, not read as the "md" default.
const BARE = {
  row: new Map([['sm', 'token:row.s'], ['md', 'token:row.m'], ['lg', 'token:row.l']]),
  gap: new Map([['none', 'token:gap.none'], ['sm', 'token:gap.s'], ['md', 'token:gap.m'], ['lg', 'token:gap.l']]),
};

// The v1 grid tokens: the ones the editor and Barkpark's renderer both draw. Any other token name, or a row token
// given as a gap, is refused rather than drawn as some default.
const TOKENS = { row: new Set(BARE.row.values()), gap: new Set(BARE.gap.values()) };
// Keys that name an object's prototype machinery are never stored data.
const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

/** A stored section that cannot be read as seam 1 v1. `findings` holds every finding, paths relative to the section;
 * the first one names the error. */
export class StoredSectionError extends TypeError {
  /** @param {Finding[]} findings */
  constructor(findings) {
    const [{ code, path }] = findings;
    const at = path ? `section.${path}` : 'section';
    super(`${at}: ${findings[0].message}`);
    this.name = 'StoredSectionError';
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
const RAISED = new WeakMap();

/** @param {Finding[]} findings @returns {never} */
function refuse(findings) {
  const error = new StoredSectionError(findings);
  RAISED.set(error, error.message);
  throw error;
}

/** One read, never throwing: its result, or its refusal with that refusal's message as raised.
 * @param {unknown} stored
 * @returns {{ read: ReturnType<typeof migrate>, error?: undefined, message?: undefined }
 *   | { read?: undefined, error: StoredSectionError, message: string }} */
function attempt(stored) {
  try {
    return { read: migrate(stored) };
  } catch (error) {
    const message = RAISED.get(/** @type {object} */ (error));
    if (message !== undefined && RAISED.delete(/** @type {object} */ (error))) {
      return { error: /** @type {StoredSectionError} */ (error), message };
    }
    // Unreadable in a way no check above names: still a refusal, never an exception past the reader.
    const fresh = new StoredSectionError([finding('section', '', 'cannot be read as a seam 1 section')]);
    return { error: fresh, message: fresh.message };
  }
}

/** @param {string} code @param {string} path @param {string} message @returns {Finding} */
const finding = (code, path, message) => ({ code, path, message });

/** @param {string} path @param {string} message @returns {never} */
function corrupt(path, message) {
  refuse([finding('stored-data', path.replace(/^section\.?/, ''), message)]);
}

/**
 * Copy stored JSON data as model/intent.js copyData does, with the same refusals, but in the input's own key order:
 * the standalone shell compares saved and loaded sections as JSON text, so a reordered copy reads as an edit.
 * Own enumerable data properties only, so no getter runs; entries are defined, never assigned, so a "__proto__"
 * key stays a key.
 * @param {unknown} value @param {string} path @param {Set<unknown>} [ancestors] @returns {any}
 */
function copyStored(value, path, ancestors = new Set()) {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return value === 0 ? 0 : value;
  const list = Array.isArray(value);
  const plain = list ? Object.getPrototypeOf(value) === Array.prototype : isDataRecord(value);
  if (!plain || ancestors.has(value)) corrupt(path, 'expected acyclic JSON data');
  const object = /** @type {object} */ (value);
  const keys = Reflect.ownKeys(object);
  if (keys.some((key) => typeof key !== 'string')) corrupt(path, 'expected string keys');
  if (list && keys.length !== /** @type {unknown[]} */ (value).length + 1) corrupt(path, 'expected a dense list');
  const names = list ? Array.from({ length: /** @type {unknown[]} */ (value).length }, (_, index) => String(index))
    : /** @type {string[]} */ (keys);
  ancestors.add(value);
  const entries = names.map((key) => {
    const entry = Object.getOwnPropertyDescriptor(object, key);
    if (!entry?.enumerable || !Object.hasOwn(entry, 'value')) corrupt(path, 'expected enumerable data properties');
    return [key, copyStored(entry.value, `${path}.${key}`, ancestors)];
  });
  ancestors.delete(value);
  return list ? entries.map(([, item]) => item) : Object.fromEntries(entries);
}

// A place is keyed by its block's id, and a block id may be any string (test/m3-derived-default.test.mjs keeps a block
// called "__proto__"), so a places key that is a child's id is the one position where such a key is data.
const PATH = ['layout', 'frames', '*', 'places'];

/** Every own key, at any depth, that names prototype machinery, except a child's id as a places key.
 * @param {Record<string, unknown>} section @returns {Finding[]} */
function unsafeKeys(section) {
  const ids = new Set(Array.isArray(section.blocks)
    ? section.blocks.filter(isDataRecord).map((block) => block.id).filter((id) => typeof id === 'string') : []);
  /** @type {Finding[]} */ const out = [];
  /** @type {[unknown, string, number][]} */ const pending = [[section, '', 0]];
  while (pending.length) {
    const [value, path, depth] = /** @type {[unknown, string, number]} */ (pending.pop());
    if (value === null || typeof value !== 'object') continue;
    for (const [key, entry] of Object.entries(value)) {
      const at = path ? `${path}.${key}` : key;
      const onPath = depth >= 0 && depth < PATH.length && (PATH[depth] === '*' || PATH[depth] === key);
      const placeKey = depth === PATH.length && ids.has(key);
      if (UNSAFE_KEYS.has(key) && !placeKey) out.push(finding('unsafe-key', at, `${key} is not allowed as a key`));
      else pending.push([entry, at, onPath || placeKey ? depth + 1 : -1]);
    }
  }
  return out.sort((x, y) => (x.path < y.path ? -1 : 1));
}

/** Seam 1 reads blocks by id; each must be a record with a string id and type. @param {unknown} blocks */
function blockFindings(blocks) {
  if (!Array.isArray(blocks)) return [finding('blocks', 'blocks', 'blocks is a list')];
  return blocks.flatMap((block, index) => isDataRecord(block) && typeof block.id === 'string' && block.id !== ''
    && typeof block.type === 'string' && block.type !== '' ? []
    : [finding('block', `blocks.${index}`, 'a block is an object with a string id and type')]);
}

/** Token names seam 1's syntax accepts but v1 does not draw. @param {unknown} layout @param {Finding[]} found */
function tokenFindings(layout, found) {
  const grid = isDataRecord(layout) && isDataRecord(layout.grid) ? layout.grid : {};
  return /** @type {const} */ (['row', 'gap']).flatMap((key) => {
    const token = grid[key], path = `layout.grid.${key}`;
    if (typeof token !== 'string' || TOKENS[key].has(token) || found.some((f) => f.path === path)) return [];
    return [finding('grid-token', path, `${token} is not a v1 ${key} token (${[...TOKENS[key]].join(', ')})`)];
  });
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
  const { read, error } = attempt(stored);
  if (error) throw error;
  return read;
}

/** @param {unknown} stored @returns {{ section: Section, from: StoredSpelling, steps: string[] }} */
function migrate(stored) {
  let section;
  try {
    section = copyStored(stored, 'section');
  } catch (error) {
    // A proxy trap that throws, or nesting too deep to copy, is unreadable data too.
    if (RAISED.has(/** @type {object} */ (error))) throw error;
    refuse([finding('stored-data', '', 'cannot be read as JSON data')]);
  }
  if (!isDataRecord(section)) refuse([finding('section', '', 'a stored section is an object')]);
  const unreadable = [...unsafeKeys(section), ...blockFindings(section.blocks)];
  if (unreadable.length) refuse(unreadable);
  /** @type {string[]} */ const steps = [];
  const { layout } = section;
  if (isDataRecord(layout) && layout.mode === 'place') {
    const { grid } = layout;
    if (isDataRecord(grid)) {
      for (const key of /** @type {const} */ (['row', 'gap'])) {
        const token = typeof grid[key] === 'string' ? BARE[key].get(grid[key]) : undefined;
        if (!token) continue;
        steps.push(`layout.grid.${key}: ${grid[key]} -> ${token}`);
        grid[key] = token;
      }
    }
    if (!Object.hasOwn(layout, 'relations')) {
      steps.push('layout.relations: left out -> []');
      layout.relations = [];
    }
  }
  const seam = validateSection(section);
  const findings = [...seam, ...tokenFindings(layout, seam)];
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
  const { read, message } = attempt(stored);
  return read ? { section: read.section } : { fault: /** @type {string} */ (message) };
}
