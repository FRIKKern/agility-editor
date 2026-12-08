import { types } from 'node:util';
import { isDataRecord } from '../model/intent.js';
import { validateSection } from '../model/place.js';

export const CURRENT_SCHEMA_VERSION = 1;

/** @typedef {import('../model/types.js').Section & { schemaVersion: 1 }} StoredSection */
/** @typedef {{ value: unknown, target: object, key: string, path: string } | { leave: object }} CopyTask */

/** Copy stored data from descriptors so accessors and proxy traps never run.
 * @param {unknown} input
 * @returns {unknown}
 */
function copyStoredData(input) {
  const root = { section: undefined };
  const copies = new WeakMap();
  const ancestors = new WeakSet();
  /** @type {CopyTask[]} */
  const pending = [{ value: input, target: root, key: 'section', path: 'section' }];

  while (pending.length) {
    const task = pending.pop();
    if ('leave' in task) {
      ancestors.delete(task.leave);
      continue;
    }
    const { value, target, key, path } = task;
    let copy = value;
    if (value !== null && typeof value === 'object') {
      if (types.isProxy(value)) throw new TypeError(`${path}: proxies are invalid stored data`);
      if (ancestors.has(value)) throw new TypeError(`${path}: expected acyclic stored data`);
      copy = copies.get(value);
      if (!copy) {
        const list = Array.isArray(value);
        if (!(list ? Object.getPrototypeOf(value) === Array.prototype : isDataRecord(value))) {
          throw new TypeError(`${path}: expected a plain record or list`);
        }
        copy = list ? [] : {};
        copies.set(value, copy);
        ancestors.add(value);
        pending.push({ leave: value });
        const keys = Reflect.ownKeys(value);
        if (list && keys.pop() !== 'length') throw new TypeError(`${path}: expected a dense list`);
        if (list && keys.length !== value.length) throw new TypeError(`${path}: expected a dense list`);
        for (let index = keys.length - 1; index >= 0; index--) {
          const name = keys[index];
          if (typeof name !== 'string' || (list && name !== String(index))) {
            throw new TypeError(`${path}: expected ${list ? 'a dense list' : 'string keys'}`);
          }
          const at = `${path}.${name}`;
          const entry = Object.getOwnPropertyDescriptor(value, name);
          if (!entry.enumerable || !Object.hasOwn(entry, 'value')) {
            throw new TypeError(`${at}: expected an enumerable data property`);
          }
          pending.push({ value: entry.value, target: /** @type {object} */ (copy), key: name, path: at });
        }
      }
    } else if (value !== undefined && value !== null && typeof value !== 'string' &&
      typeof value !== 'boolean' && !Number.isFinite(value)) {
      throw new TypeError(`${path}: expected stored data`);
    }
    Object.defineProperty(target, key, { value: copy, enumerable: true, writable: true, configurable: true });
  }
  return root.section;
}

/** @param {unknown} value */
function upgradeLayout(value) {
  if (!isDataRecord(value)) return value;
  let { grid = {}, relations = [], frames } = value;
  if (isDataRecord(grid)) {
    const { row = 'token:row.m', gap = 'token:gap.m' } = grid;
    grid = { ...grid, row, gap };
  }
  if (isDataRecord(frames) && isDataRecord(frames.wide) && frames.wide.ref === undefined &&
    !Object.values(frames).some(frame => isDataRecord(frame) && frame.ref === true)) {
    // In v0 a wide frame could be the reference without an explicit marker.
    frames = { ...frames, wide: { ...frames.wide, ref: true } };
  }
  return { ...value, grid, relations, frames };
}

/** Upgrade a stored section and validate it against Seam 1.
 * @param {unknown} rawSection
 * @returns {{ section: StoredSection, fromVersion: 0 | 1, toVersion: 1, steps: string[] }}
 */
export function migrateSection(rawSection) {
  const data = copyStoredData(rawSection);
  if (!isDataRecord(data)) throw new TypeError('section: expected a plain record');
  const { schemaVersion: fromVersion = 0 } = data;
  if (fromVersion !== 0 && fromVersion !== CURRENT_SCHEMA_VERSION) {
    throw new TypeError('section.schemaVersion: unsupported version');
  }

  const section = fromVersion === 0
    ? { ...data, layout: upgradeLayout(data.layout), schemaVersion: CURRENT_SCHEMA_VERSION }
    : data;
  if (Array.isArray(data.blocks) && data.blocks.some(block => !isDataRecord(block) || typeof block.id !== 'string')) {
    throw new TypeError('section.blocks: expected block records with string ids');
  }
  const [fault] = validateSection(section);
  if (fault) throw new TypeError(`${fault.path || 'section'}: ${fault.message}`);

  return {
    section: /** @type {StoredSection} */ (section),
    fromVersion,
    toVersion: CURRENT_SCHEMA_VERSION,
    steps: fromVersion === 0 ? ['0 → 1'] : [],
  };
}
