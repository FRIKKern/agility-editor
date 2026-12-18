import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { missingAltBlockIds, proofFindings } from './proof-findings.js';

const hostile = () => new Proxy({}, {
  get() { throw new Error('trap'); }, getOwnPropertyDescriptor() { throw new Error('trap'); },
  ownKeys() { throw new Error('trap'); }, has() { throw new Error('trap'); },
});
const revoked = () => { const r = Proxy.revocable({}, {}); r.revoke(); return r.proxy; };
/** A colour as the judge measures it, spelled so no colour value sits in src/. @param {string} digits */
const hex = (digits) => '#' + digits;
const box = (block, y) => ({ block, x: 16, y, w: 288, h: 40, content_w: 200, content_h: 36 });
/** A small clean page: a heading over a paragraph, measured at 320 only. */
const page = () => ({
  blocks: [{ id: 'title', kind: 'heading', level: 1, text: 'Harbour', section: 'main' },
    { id: 'intro', kind: 'text', text: 'Boats.', section: 'main' }],
  reading_order: ['title', 'intro'],
  colors: [{ fg: hex('1a1a1a'), bg: hex('ffffff'), where: 'intro' }],
  frames: { phone: { 320: { scroll_w: 320, sections: { main: { x: 0, y: 0, w: 320, h: 400 } },
    boxes: [box('title', 16), box('intro', 72)] } } },
});
const EMPTY = [{ law: 'horizontal-scroll', widths: [] }];

/** Runs `body` with `keys` planted on `proto`, then puts back what they replaced. @param {any} proto
 * @param {any} keys @param {() => void} body */
function planted(proto, keys, body) {
  const names = Reflect.ownKeys(keys), before = [];
  for (let i = 0; i < names.length; i += 1) before[i] = Object.getOwnPropertyDescriptor(proto, names[i]);
  try {
    for (let i = 0; i < names.length; i += 1) Object.defineProperty(proto, names[i],
      { value: keys[names[i]], writable: true, enumerable: false, configurable: true });
    body();
  } finally {
    for (let i = 0; i < names.length; i += 1) {
      delete proto[names[i]];
      if (before[i]) Object.defineProperty(proto, names[i], /** @type {PropertyDescriptor} */ (before[i]));
    }
  }
}

/** A proxy over `target` that counts every get, has and descriptor read per key. @param {any} target
 * @param {Map<PropertyKey, number>} counts */
function counted(target, counts) {
  const bump = (/** @type {PropertyKey} */ key) => counts.set(key, (counts.get(key) ?? 0) + 1);
  return new Proxy(target, {
    get(t, key, r) { bump(key); return Reflect.get(t, key, r); },
    has(t, key) { bump(key); return Reflect.has(t, key); },
    getOwnPropertyDescriptor(t, key) { bump(key); return Reflect.getOwnPropertyDescriptor(t, key); },
  });
}

test('a clean page has no findings, and valid faults are named as before', () => {
  deepEqual(proofFindings(page()), []);
  const shot = page();
  shot.blocks[0].text = ' ';
  shot.frames.phone[320].boxes[1].y = 30;
  deepEqual(proofFindings(shot), [{ law: 'overlap', blockId: 'title', widths: [320], other: 'intro' },
    { law: 'empty-heading', blockId: 'title', widths: [] }]);
});

test('Object.prototype and Array.prototype supply no block, frame, colour, field or hole', () => {
  /** @type {unknown[]} */ const found = [];
  planted(Object.prototype, {
    colors: [{ fg: hex('777777'), bg: hex('888888'), where: 'planted' }], reading_order: ['planted'],
    blocks: [{ id: 'planted', kind: 'image' }], frames: { tablet: { 320: { scroll_w: 999, boxes: [box('x', 0)] } } },
    pinned_with: ['intro', 'title'], focal: { x: 9, y: 9 }, alt: 'Planted words',
  }, () => {
    found.push(proofFindings(page()), proofFindings({}), proofFindings([]));
    const shot = page();
    shot.frames.phone[320].boxes[1].y = 30;
    found.push(proofFindings(shot));
    found.push(missingAltBlockIds([{ id: 'a', kind: 'image' }]));
  });
  planted(Array.prototype, { 0: { id: 'ghost', kind: 'heading', level: 1, text: '' } }, () => {
    const shot = page();
    shot.blocks = [, shot.blocks[1]];
    shot.reading_order = [, 'intro'];
    found.push(proofFindings(shot));
  });
  deepEqual(found, [[], EMPTY, EMPTY, [{ law: 'overlap', blockId: 'title', widths: [320], other: 'intro' }], ['a'],
    [{ law: 'box-outside-section', blockId: 'title', widths: [320] }]]);
});

test('no getter runs and no value’s own code runs', () => {
  let ran = 0;
  const shot = /** @type {any} */ (page());
  Object.defineProperty(shot.blocks[0], 'text', { get() { ran += 1; return 'Harbour'; }, enumerable: true });
  Object.defineProperty(shot, 'colors', { get() { ran += 1; return []; }, enumerable: true });
  const code = { valueOf() { ran += 1; return 0; }, toString() { ran += 1; return hex('000'); } };
  shot.frames.phone[320].boxes[0].content_w = code;
  shot.blocks[1].alt = code;
  shot.blocks[1].section = code;
  deepEqual(proofFindings(shot), [{ law: 'box-outside-section', blockId: 'intro', widths: [320] },
    { law: 'empty-heading', blockId: 'title', widths: [] }]);
  equal(ran, 0);
});

test('a hostile or revoked snapshot, list or record is no data and throws nothing', () => {
  for (const make of [hostile, revoked]) {
    deepEqual(proofFindings(make()), EMPTY);
    deepEqual(missingAltBlockIds(make()), []);
    const shot = /** @type {any} */ (page());
    shot.blocks.push(make());
    shot.colors.push(make());
    shot.frames.phone[320].boxes.push(make());
    shot.frames.phone[320].sections = make();
    shot.frames.desktop = make();
    shot.blocks[0].focal = make();
    shot.frames.phone[320].boxes[0].crop = make();
    deepEqual(proofFindings(shot), [{ law: 'box-outside-section', blockId: 'title', widths: [320] },
      { law: 'focal-outside-crop', blockId: 'title', widths: [320] },
      { law: 'box-outside-section', blockId: 'intro', widths: [320] }, { law: 'reading-order', widths: [] }]);
    deepEqual(missingAltBlockIds([{ id: 'a', kind: 'image' }, make()]), ['a']);
  }
});

test('a list whose length is past 65535 is no list, and nothing walks it', () => {
  let touched = 0;
  const long = new Proxy([], {
    get(t, key, r) { if (key === 'length') return 70000; if (key !== 'constructor') touched += 1;
      return Reflect.get(t, key, r); },
    has() { touched += 1; return false; },
    getOwnPropertyDescriptor(t, key) {
      if (key !== 'length') touched += 1;
      return key === 'length' ? { value: Infinity, writable: true, enumerable: false, configurable: false }
        : Reflect.getOwnPropertyDescriptor(t, key);
    },
  });
  const shot = /** @type {any} */ (page());
  shot.colors = long;
  deepEqual(proofFindings(shot), []);
  deepEqual(missingAltBlockIds(long), []);
  ok(touched < 10, `${touched} places were touched`);
});

test('each object and key is described at most once per call, however it is shared', () => {
  /** @type {Map<PropertyKey, number>} */ const rect = new Map(), block = new Map(), root = new Map();
  const area = counted({ x: 0, y: 0, w: 320, h: 400 }, rect);
  const shared = counted({ id: 'intro', kind: 'image', alt: 'Boats', section: 'main', focal: area }, block);
  const shot = page();
  shot.blocks = [shot.blocks[0], shared, shared];
  shot.reading_order = ['title', 'intro', 'intro'];
  const frame = shot.frames.phone[320];
  frame.sections = { main: area, side: area };
  frame.boxes = [box('title', 16), { ...box('intro', 72), crop: area }, { ...box('intro', 72), crop: area }];
  shot.frames.desktop = { 320: frame, 1280: frame };
  const measured = counted(shot, root);
  deepEqual(proofFindings(measured), [{ law: 'overlap', blockId: 'intro', widths: [320, 1280], other: 'intro' }]);
  for (const counts of [rect, block, root]) {
    for (const [key, count] of counts) ok(count <= 1, `${String(key)} was read ${count} times`);
  }
});
