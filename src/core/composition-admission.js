// Declarative compositions (M6): plain data, an id, a title and members (a block without an id, and its box on the
// wide grid). Admission copies it without running its code, holds it to the catalogue's rules and seam 1, and
// returns the catalogue's shape, frozen, which instantiateTemplate takes like a built-in.

import { copyData, isDataRecord } from '../model/intent.js';
import { validateSection } from '../model/place.js';
import { blockFindings, deepFreeze, TOKEN, TYPES } from './block-findings.js';

/** @import { Area, Finding, Section } from '../model/types.js' */
/** @typedef {Record<string, any> & { type: string }} MemberBlock */
/** @typedef {{ key: string, block: MemberBlock, wide: Area }} Member */
/** @typedef {{ rows: number, cols: number }} Size */
/** @typedef {{ id: string, title: string, group: 'basics' | 'layouts', defaultSize: { wide: Size, compact: Size },
 *   keepTogether: true, priority: 'normal' | 'high' }} Metadata */
/** @typedef {{ metadata: Metadata, members: Member[], stems: string[], areas: { wide: Area[], compact: Area[] } }}
 *   Composition */
/** @typedef {{ ok: true, composition: Composition }
 *   | { ok: false, reason: 'invalid-composition', findings: Finding[] }} Admission */

const WIDE_COLS = 24;
const COMPACT_COLS = 8;
const MAX_MEMBERS = 12;
const MAX_ROWS = 24;
const FIELDS = ['id', 'title', 'priority', 'group', 'members'];
const MEMBER_FIELDS = ['key', 'block', 'wide'];
const PIN = { by: 'composition', reason: 'Admission lays the members out as they land.' };

/** @type {WeakSet<object>} */
const admitted = new WeakSet();

/** Each Refused made here. A caught value is looked up, never asked what it is: instanceof on a revoked proxy
 * throws. @type {WeakSet<object>} */
const REFUSED = new WeakSet();

class Refused extends Error {
  /** @param {Finding[]} findings */
  constructor(findings) {
    super(findings[0].message);
    this.findings = findings;
    REFUSED.add(this);
  }
}

/** @param {unknown} error @returns {error is Refused} */
const isRefused = (error) => REFUSED.has(/** @type {object} */ (error));

/** @param {string} code @param {string} path @param {string} message @returns {never} */
function refuse(code, path, message) {
  throw new Refused([{ code, path, message }]);
}

/** @param {unknown} value @returns {value is Record<string, any>} */
const isRecord = (value) => !Array.isArray(value) && isDataRecord(value);

/** @param {unknown} area @returns {area is Area} */
function isArea(area) {
  if (!Array.isArray(area) || area.length !== 4 || !area.every((n) => Number.isSafeInteger(n) && n >= 1)) return false;
  return area[0] < area[2] && area[1] < area[3];
}

/** The copy's fields in the order the author wrote them; copyData sorts keys, and a block's order is kept.
 * @param {Record<string, unknown>} copy @param {unknown} raw */
function inAuthorOrder(copy, raw) {
  /** @type {string[]} */ let order;
  try { order = Object.keys(/** @type {object} */ (raw)); } catch { order = []; }
  order = order.filter((key) => Object.hasOwn(copy, key));
  return Object.fromEntries([...new Set([...order, ...Object.keys(copy)])].map((key) => [key, copy[key]]));
}

/** @param {unknown} raw @param {string} key */
function rawField(raw, key) {
  try { return /** @type {any} */ (raw)[key]; } catch { return undefined; }
}

/** @param {unknown} member @param {unknown} raw @param {string} at @param {Set<string>} keys @returns {Member} */
function checkMember(member, raw, at, keys) {
  if (!isRecord(member)) refuse('member', at, 'a member is { key, block, wide }');
  for (const field of Object.keys(member))
    if (!MEMBER_FIELDS.includes(field)) refuse('field', `${at}.${field}`, `${field} is not a member field`);
  const { key, block, wide } = member;
  if (typeof key !== 'string' || !TOKEN.test(key)) refuse('key', `${at}.key`, 'key is a lowercase token');
  if (keys.has(key)) refuse('key-duplicate', `${at}.key`, `${key} names another member`);
  keys.add(key);
  if (!isRecord(block) || !TYPES.includes(block.type))
    refuse('block-type', `${at}.block.type`, `type is one of ${TYPES.join(', ')}`);
  if (Object.hasOwn(block, 'id')) refuse('block-id', `${at}.block.id`, 'ids are minted when the composition lands');
  if (Object.hasOwn(block, 'binding'))
    refuse('block-binding', `${at}.block.binding`, 'a composition cannot bind document fields');
  if (!isArea(wide)) refuse('area', `${at}.wide`, 'wide is 4 whole numbers [rowStart, colStart, rowEnd, colEnd]');
  if (wide[3] > WIDE_COLS + 1) refuse('area-width', `${at}.wide`, `colEnd ${wide[3]} is past line ${WIDE_COLS + 1}`);
  if (wide[2] > MAX_ROWS + 1) refuse('area-rows', `${at}.wide`, `rowEnd ${wide[2]} is past line ${MAX_ROWS + 1}`);
  const ordered = /** @type {MemberBlock} */ (inAuthorOrder(block, rawField(raw, 'block')));
  return { key, block: ordered, wide };
}

/** Boxes start on line 1 both ways, never overlap, and a box across rows has a row only it covers.
 * @param {Member[]} members */
function checkArrangement(members) {
  const boxes = members.map(({ wide }) => wide);
  if (Math.min(...boxes.map((a) => a[0])) !== 1 || Math.min(...boxes.map((a) => a[1])) !== 1)
    refuse('origin', 'composition.members', 'the boxes start on row line 1 and column line 1');
  boxes.forEach(([r0, c0, r1, c1], index) => {
    const at = `composition.members.${index}.wide`;
    const others = boxes.filter((_, other) => other !== index);
    if (boxes.slice(0, index).some(([s0, d0, s1, d1]) => r0 < s1 && s0 < r1 && c0 < d1 && d0 < c1))
      refuse('overlap', at, 'the box overlaps an earlier member');
    const spare = Array.from({ length: r1 - r0 }, (_, step) => r0 + step)
      .some((row) => others.every(([s0, , s1]) => row < s0 || s1 <= row));
    if (r1 - r0 > 1 && !spare) refuse('spare-row', at, 'a box across rows needs one row only it covers');
  });
}

/** The section the composition adds, pinned in both frames as the boxes land. @param {Composition} plan
 * @returns {Section} */
function probe({ members, stems, areas }) {
  /** @param {Area[]} list */
  const places = (list) =>
    Object.fromEntries(stems.map((id, index) => [id, { area: /** @type {Area} */ ([...list[index]]) }]));
  return {
    type: 'section', id: 'composition',
    // A JSON copy (the members are JSON data by now) keeps the author's order and this realm's arrays, which the
    // field rule asks of a list; a structuredClone from another realm (the embed packager's sandbox) would not.
    blocks: members.map(({ block }, index) => ({ ...JSON.parse(JSON.stringify(block)), id: stems[index] })),
    layout: {
      mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' }, relations: [],
      frames: {
        wide: { cols: WIDE_COLS, ref: true, pin: { ...PIN }, places: places(areas.wide) },
        compact: { cols: COMPACT_COLS, pin: { ...PIN }, places: places(areas.compact) },
      },
    },
  };
}

/** @param {any} data @param {unknown} raw @param {Set<string>} taken @returns {Composition} */
function build(data, raw, taken) {
  if (!isRecord(data)) refuse('composition', 'composition', 'a composition is an object');
  for (const field of Object.keys(data))
    if (!FIELDS.includes(field)) refuse('field', `composition.${field}`, `${field} is not a composition field`);
  const { id, title, priority = 'normal', group = 'layouts', members } = data;
  if (typeof id !== 'string' || !TOKEN.test(id)) refuse('id', 'composition.id', 'id is a lowercase token');
  if (taken.has(id)) refuse('id-taken', 'composition.id', `${id} is already a composition`);
  if (typeof title !== 'string' || !title.trim() || title.trim() !== title)
    refuse('title', 'composition.title', 'title is words without surrounding space');
  if (priority !== 'normal' && priority !== 'high') refuse('priority', 'composition.priority', 'normal or high');
  if (group !== 'basics' && group !== 'layouts') refuse('group', 'composition.group', 'basics or layouts');
  if (!Array.isArray(members) || members.length < 1 || members.length > MAX_MEMBERS)
    refuse('members', 'composition.members', `a composition has 1 to ${MAX_MEMBERS} members`);
  const keys = new Set();
  const rawMembers = rawField(raw, 'members');
  const list = members.map((member, index) =>
    checkMember(member, rawField(rawMembers, String(index)), `composition.members.${index}`, keys));
  checkArrangement(list);

  // Compact stacks the members in reading order, each as tall as in wide, across all 8 columns.
  let row = 1;
  const compact = list.map(({ wide: [top, , bottom] }) => /** @type {Area} */ ([row, 1, row += bottom - top, 9]));
  const defaultSize = {
    wide: {
      rows: Math.max(...list.map(({ wide }) => wide[2])) - 1,
      cols: Math.max(...list.map(({ wide }) => wide[3])) - 1,
    },
    compact: { rows: row - 1, cols: COMPACT_COLS },
  };
  /** @type {Composition} */
  const plan = {
    metadata: { id, title, group, defaultSize, keepTogether: true, priority },
    members: list,
    stems: list.map(({ key }) => `${id}-${key}`),
    areas: { wide: list.map(({ wide }) => wide), compact },
  };
  const section = probe(plan);
  const faults = validateSection(section).map((f) => ({ ...f, path: `composition.section.${f.path}` }));
  if (faults.length) throw new Refused(faults);
  const words = list.flatMap((_, index) => blockFindings(section, index, `composition.members.${index}.block`));
  if (words.length) throw new Refused(words);
  return plan;
}

/**
 * Admit a declarative composition, or say every reason it is refused. Nothing in the input runs: an accessor, a
 * proxy that throws, a class instance, a cycle or a sparse list is refused as data. `taken` lists the ids in use.
 * Every composition, a built-in too, is held to every rule; no option or other door skips one. Null options read as
 * none; options or a `taken` that throw when read refuse the composition, never throw.
 * @param {unknown} input @param {{ taken?: Iterable<string> } | null} [options] @returns {Admission}
 */
export function admitComposition(input, options) {
  try {
    const { taken = [] } = options ?? {};
    const data = copyData(input, 'composition', (path, message) => refuse('data', path, message));
    const composition = deepFreeze(build(data, input, new Set(taken)));
    admitted.add(composition);
    return { ok: true, composition };
  } catch (error) {
    const findings = isRefused(error) ? error.findings
      : [{ code: 'data', path: 'composition', message: 'expected plain JSON data' }];
    return { ok: false, reason: 'invalid-composition', findings };
  }
}

/** Only admission's own output passes: a look-alike object is not a composition. @param {unknown} value
 * @returns {value is Composition} */
export const isAdmittedComposition = (value) => typeof value === 'object' && value !== null && admitted.has(value);
