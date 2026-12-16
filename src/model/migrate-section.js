// A stored section, read in either spelling it is stored in today, and returned as seam 1 v1 (docs/SEAMS.md).
//
// Two spellings exist, both inside PortableDoc pages of `version: 1`:
// - "portabledoc-1": as Barkpark stores and syncs it (goldens/*/0N-barkpark-*.json). Grid tokens are bare spacing
//   names ("md", "sm") and an empty relation list may be left out.
// - "seam-1": this editor's spelling. Grid tokens are token names ("token:row.m") and relations is a list.
// A section has no version field of its own; the seam is additive-only, so anything newer than v1 (a frame or
// relation outside the v1 vocabulary, an unknown token) is refused with seam 1's finding, never guessed at or dropped.

import { copyData, isDataRecord } from './intent.js';
import { validateSection } from './place.js';

/** @typedef {import('./types.js').Section} Section */
/** @typedef {import('./types.js').Finding} Finding */
/** @typedef {'portabledoc-1' | 'seam-1'} StoredSpelling */

export const CURRENT_SPELLING = 'seam-1';

// Barkpark's own equivalence (its place renderer reads token:gap.s/token:row.s as "sm", token:*.l as "lg",
// token:gap.none as "none" and token:*.m as "md"). Any other bare name is refused, not read as the "md" default.
const BARE = {
  row: new Map([['sm', 'token:row.s'], ['md', 'token:row.m'], ['lg', 'token:row.l']]),
  gap: new Map([['none', 'token:gap.none'], ['sm', 'token:gap.s'], ['md', 'token:gap.m'], ['lg', 'token:gap.l']]),
};

/** A stored section that cannot be read as seam 1 v1. `findings` holds every seam 1 finding, when there are some. */
export class StoredSectionError extends TypeError {
  /** @param {string} code @param {string} path @param {string} message @param {Finding[]} [findings] */
  constructor(code, path, message, findings = []) {
    super(`${path}: ${message}`);
    this.name = 'StoredSectionError';
    this.code = code;
    this.path = path;
    this.findings = findings;
  }
}

/** @param {string} path @param {string} message @returns {never} */
function corrupt(path, message) {
  throw new StoredSectionError('stored-data', path, message);
}

/**
 * Read a stored section as seam 1 v1. The input is never changed and never trusted: it is copied as plain JSON
 * data first, without running accessors, so a cycle, a getter, a hidden property or a non-JSON value is refused.
 * Ids, block order (the reading order), places, focal points, pins, relations and unknown keys are kept as they are.
 * Reading the result again returns it unchanged, with no steps.
 * @param {unknown} stored
 * @returns {{ section: Section, from: StoredSpelling, steps: string[] }}
 * @throws {StoredSectionError}
 */
export function migrateSection(stored) {
  let section;
  try {
    section = copyData(stored, 'section', corrupt);
  } catch (error) {
    // A proxy trap that throws, or nesting too deep to copy, is unreadable data too.
    if (error instanceof StoredSectionError) throw error;
    throw new StoredSectionError('stored-data', 'section', 'cannot be read as JSON data');
  }
  if (!isDataRecord(section)) throw new StoredSectionError('section', 'section', 'a stored section is an object');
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
  const findings = validateSection(section);
  if (findings.length) {
    const [first] = findings;
    throw new StoredSectionError(first.code, first.path ? `section.${first.path}` : 'section', first.message, findings);
  }
  return { section: /** @type {Section} */ (section), from: steps.length ? 'portabledoc-1' : CURRENT_SPELLING, steps };
}

/**
 * What the editor loads (element/controller.js): the stored section read as seam 1, `null` for no section, or the
 * refusal's message. It never throws for stored data; anything else thrown is a bug and is not hidden.
 * @param {unknown} stored
 * @returns {{ section: Section | null, fault?: undefined } | { section?: undefined, fault: string }}
 */
export function readStoredSection(stored) {
  if (stored == null) return { section: null };
  try {
    return { section: migrateSection(stored).section };
  } catch (error) {
    if (error instanceof StoredSectionError) return { fault: error.message };
    throw error;
  }
}
