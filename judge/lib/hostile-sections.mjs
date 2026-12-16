// Stored sections the editor must refuse whole: newer than v1, corrupt blocks, grid tokens v1 does not draw,
// prototype keys and data that is not JSON. Each is built from a real golden section, so the one fault named is
// the only reason to refuse it. A refusal is a finding, never an exception past the reader.
import { harness } from './golden-migration.mjs';

/** A golden section with one key spliced into the JSON text of `path` (so "__proto__" stays a key).
 * @param {any} section @param {string[]} path @param {string} key @param {unknown} value */
function inject(section, path, key, value) {
  const copy = structuredClone(section);
  const host = path.reduce((at, k) => at[k], copy);
  host['\u0000mark'] = 0;
  return JSON.parse(JSON.stringify(copy).replace('"\\u0000mark":0', `${JSON.stringify(key)}:${JSON.stringify(value)}`));
}

/** @param {any} section @param {(s: any) => void} change */
const edit = (section, change) => { const s = structuredClone(section); change(s); return s; };

/** @param {number} depth */
function deep(depth) {
  /** @type {any} */ let v = 1;
  for (let i = 0; i < depth; i++) v = { v };
  return v;
}

/** Each hostile payload: its name, the path its refusal must name, and how to make it from a golden section.
 * @type {{ name: string, where: RegExp, make: (s: any) => unknown }[]} */
export const HOSTILE = [
  // Newer than v1: a frame, relation, mode or token v1 does not have.
  { name: 'future frame "mail"', where: /layout\.frames\.mail/, make: (s) => edit(s, (x) => {
    x.layout.frames.mail = { cols: 1 };
  }) },
  { name: 'future relation', where: /layout\.relations/, make: (s) => edit(s, (x) => {
    x.layout.relations = [...(x.layout.relations ?? []), { rel: 'orbit', blocks: [x.blocks[0].id] }];
  }) },
  { name: 'future layout mode', where: /layout/, make: (s) => edit(s, (x) => { x.layout.mode = 'place-2'; }) },
  { name: 'future row token', where: /layout\.grid\.row/, make: (s) => edit(s, (x) => {
    x.layout.grid.row = 'token:row.xl';
  }) },
  // Grid tokens v1 does not draw, in either spelling.
  { name: 'unknown bare row', where: /layout\.grid\.row/, make: (s) => edit(s, (x) => { x.layout.grid.row = 'xl'; }) },
  { name: 'unknown bare gap', where: /layout\.grid\.gap/, make: (s) => edit(s, (x) => { x.layout.grid.gap = 'xs'; }) },
  { name: 'row token as gap', where: /layout\.grid\.gap/, make: (s) => edit(s, (x) => {
    x.layout.grid.gap = 'token:row.m';
  }) },
  { name: 'numeric row', where: /layout\.grid\.row/, make: (s) => edit(s, (x) => { x.layout.grid.row = 12; }) },
  // Corrupt blocks.
  { name: 'blocks: {}', where: /section\.blocks/, make: (s) => edit(s, (x) => { x.blocks = {}; }) },
  { name: 'blocks: [null]', where: /section\.blocks\.0/, make: (s) => edit(s, (x) => { x.blocks = [null]; }) },
  { name: 'block with no type', where: /section\.blocks\.0/, make: (s) => edit(s, (x) => {
    delete x.blocks[0].type;
  }) },
  { name: 'block with empty id', where: /section\.blocks\.0/, make: (s) => edit(s, (x) => { x.blocks[0].id = ''; }) },
  { name: 'blocks left out', where: /section\.blocks/, make: (s) => edit(s, (x) => { delete x.blocks; }) },
  { name: 'sparse blocks', where: /section\.blocks/, make: (s) => edit(s, (x) => { x.blocks.length += 1; }) },
  // Prototype keys, at the top, in the grid, in a block and as a place that is no child's id.
  { name: '__proto__ on the section', where: /__proto__/, make: (s) => inject(s, [], '__proto__', { polluted: 1 }) },
  { name: '__proto__ in the grid', where: /layout\.grid\.__proto__/, make: (s) => inject(s, ['layout', 'grid'],
    '__proto__', { polluted: 1 }) },
  { name: 'constructor in a block', where: /blocks\.0\.constructor/, make: (s) => inject(s, ['blocks', '0'],
    'constructor', { prototype: { polluted: 1 } }) },
  { name: '__proto__ as a place', where: /places\.__proto__/, make: (s) => inject(s,
    ['layout', 'frames', Object.keys(s.layout.frames).find((f) => s.layout.frames[f].places), 'places'], '__proto__',
    { area: [1, 1, 2, 2] }) },
  { name: 'prototype in frames', where: /frames\.prototype/, make: (s) => inject(s, ['layout', 'frames'],
    'prototype', { cols: 4 }) },
  // Not JSON data.
  { name: 'cycle', where: /section\.blocks\.0\.self/, make: (s) => edit(s, (x) => { x.blocks[0].self = x; }) },
  { name: 'getter that throws', where: /section/, make: (s) => edit(s, (x) => {
    Object.defineProperty(x.layout, 'grid', { enumerable: true, get() { throw new Error('getter ran'); } });
  }) },
  { name: 'proxy that throws', where: /section/, make: (s) => edit(s, (x) => {
    x.layout = new Proxy(x.layout, { ownKeys() { throw new Error('trap ran'); } });
  }) },
  { name: 'NaN', where: /section\.layout\.grid/, make: (s) => edit(s, (x) => { x.layout.grid.extra = NaN; }) },
  { name: 'a function', where: /section\.blocks\.0/, make: (s) => edit(s, (x) => { x.blocks[0].run = () => 1; }) },
  { name: 'a symbol key', where: /section/, make: (s) => edit(s, (x) => { x[Symbol('k')] = 1; }) },
  { name: 'a Date', where: /section/, make: (s) => edit(s, (x) => { x.blocks[0].at = new Date(0); }) },
  { name: 'nesting 100000 deep', where: /section/, make: (s) => edit(s, (x) => { x.blocks[0].deep = deep(100000); }) },
  { name: 'a string', where: /section/, make: () => 'section' },
  { name: 'a number', where: /section/, make: () => 42 },
  { name: 'a list', where: /section/, make: () => [] },
];

/**
 * Refuse every hostile payload built from each section, three ways: migrateSection throws only StoredSectionError,
 * readStoredSection returns a fault, and setSection emits invalid-section and keeps the loaded section.
 * @param {any} src createController, migrateSection, readStoredSection, StoredSectionError
 * @param {{ at: string, section: any }[]} sections
 */
export function auditHostile(src, sections) {
  /** @type {string[]} */ const failures = [];
  let payloads = 0;
  for (const { at, section } of sections) {
    for (const { name, where, make } of HOSTILE) {
      payloads++;
      const fail = (/** @type {string} */ why) => failures.push(`${at} (${name}): ${why}`);
      // Three fresh copies, made before the editor sees any: a fault in making one is the judge's, not the editor's.
      const [one, two, three] = [make(section), make(section), make(section)];
      try {
        src.migrateSection(one);
        fail('migrateSection read it');
      } catch (error) {
        if (!(error instanceof src.StoredSectionError)) fail(`migrateSection threw ${error?.name}: ${error?.message}`);
        else if (!error.findings?.length) fail('a refusal with no findings');
      }
      try {
        const read = src.readStoredSection(two);
        if (typeof read.fault !== 'string' || read.section !== undefined) fail('readStoredSection read it');
        else if (!where.test(read.fault)) fail(`the refusal names the wrong place: ${read.fault}`);
      } catch (error) {
        fail(`readStoredSection threw ${error?.name}: ${error?.message}`);
      }
      try {
        const { ctrl, events, renders } = harness(src);
        ctrl.setSection(structuredClone(section));
        const kept = JSON.stringify(ctrl.section), drawn = renders();
        ctrl.setSection(three);
        const errors = events.filter((e) => e.name === 'error').map((e) => e.detail?.code);
        if (errors.join() !== 'invalid-section') fail(`setSection emitted ${JSON.stringify(errors)}`);
        if (JSON.stringify(ctrl.section) !== kept) fail('setSection dropped the loaded section');
        if (renders() !== drawn) fail('setSection drew the refused section');
      } catch (error) {
        fail(`setSection threw ${error?.name}: ${error?.message}`);
      }
    }
  }
  if (Object.hasOwn(Object.prototype, 'polluted') || /** @type {any} */ ({}).polluted !== undefined) {
    failures.push('Object.prototype was polluted');
  }
  return { payloads, failures };
}
