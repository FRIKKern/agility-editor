// catalogHtml reads a catalog block, its parts and its options as own data, each object described once per call:
// no getter runs, no polluted prototype supplies a word, part or setter call, a revoked or throwing proxy draws ''
// without a raw TypeError, and replacing a built-in after load changes nothing it draws.
import { deepEqual, equal, notEqual, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { SITE_CSS } from './page-css.js';
import { catalogHtml } from './page-render-catalog.js';

/** @typedef {Record<string, unknown>} Data */
const say = (/** @type {string} */ text) => `[${text}]`;
/** @param {Data} block @param {string[]} at */
const child = (block, at) => `<c ${at[at.length - 1]} ${String(block.type)}>`;
const opts = () => ({ mark: 'data-block="b"', escape: say, at: ['s', 'b'], child });
/** @param {unknown} block @param {unknown} [options] */
const draw = (block, options = opts()) => catalogHtml(/** @type {never} */ (block), /** @type {never} */ (options));
const OL = 'data-slot="agility-steps" style="margin: 0; padding-inline-start: 1.5em;"';

/** Plants `value` at `key` on `target`, returning the undo. @param {object} target @param {PropertyKey} key
 * @param {PropertyDescriptor} entry */
function plant(target, key, entry) {
  Object.defineProperty(target, key, { ...entry, configurable: true });
  return () => Reflect.deleteProperty(target, key);
}

test('keys polluted onto Object.prototype or Array.prototype supply no words, parts, setter call or attrs', () => {
  /** @type {(() => boolean)[]} */ const undo = [];
  let setterRuns = 0;
  /** @type {Data[]} */ const handed = [];
  const keep = (/** @type {Data} */ block, /** @type {string[]} */ at) => {
    Reflect.defineProperty(handed, handed.length, { value: block, enumerable: true });
    return `<c ${at[at.length - 1]}>`;
  };
  let out = /** @type {string[]} */ ([]);
  try {
    for (const key of ['text', 'content', 'title', 'label', 'summary', 'caption', 'src', 'alt', 'attrs'])
      undo[undo.length] = plant(Object.prototype, key, { value: 'planted', writable: true });
    for (const key of ['items', 'steps', 'tabs', 'blocks', 'children'])
      undo[undo.length] = plant(Object.prototype, key, { value: [{ type: 'paragraph', text: 'planted part' }] });
    undo[undo.length] = plant(Object.prototype, 'type', { value: 'eyebrow' });
    undo[undo.length] = plant(Array.prototype, '0', { value: { type: 'paragraph', title: 'hole' } });
    undo[undo.length] = plant(Array.prototype, '1', { get: () => undefined, set: () => { setterRuns += 1; } });
    out = [draw({ type: 'eyebrow' }), draw({ type: 'steps', steps: [{ title: 'one' }] }),
      draw({ type: 'toc', items: [{ text: 'a', level: 1 }, { text: 'b', level: 2 }, { text: 'c', level: 3 }] }),
      draw({}), draw({ type: 'steps', steps: [, { title: 'b' }] }), // eslint-disable-line no-sparse-arrays
      draw({ type: 'gallery', items: ['https://img.example/a.png'] }, { ...opts(), child: keep })];
  } finally {
    for (const back of undo) back();
  }
  equal(out[0], '', 'an inherited text is no eyebrow');
  equal(out[1], `<ol data-block="b" ${OL}><li><p dir="auto"><strong>[one]</strong></p></li></ol>`);
  ok(out[2].includes('[c]'), out[2]);
  equal(setterRuns, 0, 'no Array.prototype setter ran');
  equal(out[3], '', 'an inherited type draws nothing');
  equal(out[4], '', 'a list with a hole is no list, so Array.prototype fills none');
  equal(handed.length, 1);
  equal(Object.getPrototypeOf(handed[0]), null, 'the figure handed on has no prototype');
  equal('attrs' in handed[0], false);
  deepEqual({ ...handed[0] }, { src: 'https://img.example/a.png', type: 'figure' });
});

/** A proxy over `target` counting each trap by key into its own map in `all`. @param {object} target
 * @param {Map<string, number>[]} all */
function counted(target, all) {
  const reads = new Map();
  all[all.length] = reads;
  /** @param {string} name @param {PropertyKey} [key] */
  const tick = (name, key) => {
    const at = key === undefined ? name : `${name}:${String(key)}`;
    reads.set(at, (reads.get(at) ?? 0) + 1);
  };
  return new Proxy(target, {
    get(t, key, r) { tick('get', key); return Reflect.get(t, key, r); },
    has(t, key) { tick('has', key); return Reflect.has(t, key); },
    ownKeys(t) { tick('ownKeys'); return Reflect.ownKeys(t); },
    getOwnPropertyDescriptor(t, key) { tick('describe', key); return Reflect.getOwnPropertyDescriptor(t, key); },
    getPrototypeOf(t) { tick('proto'); return Reflect.getPrototypeOf(t); },
  });
}

test('the block, each part, each list and the options are described once, met twice or not, and never got', () => {
  /** @type {Map<string, number>[]} */ const all = [];
  const step = counted({ title: 'one', blocks: counted([{ type: 'paragraph' }], all) }, all);
  const block = counted({ type: 'steps', steps: counted([step, step], all) }, all);
  const options = counted({ ...opts(), at: counted(['s', 'b'], all) }, all);
  const html = draw(block, options);
  equal(html, `<ol data-block="b" ${OL}>` + '<li><p dir="auto"><strong>[one]</strong></p><c 0.0 paragraph></li>'
    + '<li><p dir="auto"><strong>[one]</strong></p><c 1.0 paragraph></li></ol>');
  equal(all.length, 6);
  for (const reads of all) {
    equal(reads.get('ownKeys'), 1, 'one key list per object');
    for (const [key, n] of reads) {
      ok(!/^(get|has|proto)/.test(key), `${key} ran`);
      equal(n, 1, `${key} read ${n} times`);
    }
  }
  for (const [i, key] of [[0, 'describe:length'], [1, 'describe:blocks'], [3, 'describe:steps'],
    [4, 'describe:1'], [5, 'describe:escape']]) ok(all[/** @type {number} */ (i)].has(String(key)), `${i} ${key}`);
});

test('a getter on the block, a part or the options never runs and supplies nothing', () => {
  let runs = 0;
  const block = { type: 'eyebrow', get text() { runs += 1; return 'got'; }, content: 'own' };
  const html = draw(block);
  ok(html.startsWith('<p data-block="b" data-slot="agility-eyebrow" dir="auto" style="margin: 0; font-size: 0.875em; '
    + 'font-weight: 600; letter-spacing: 0.08em; text-transform: uppercase;'));
  ok(html.endsWith('">[own]</p>'));
  const step = { get title() { runs += 1; return 'got'; } };
  equal(draw({ type: 'steps', steps: [step, { title: 'plain' }] }),
    `<ol data-block="b" ${OL}><li><p dir="auto"><strong>[plain]</strong></p></li></ol>`);
  equal(draw({ type: 'eyebrow', text: 'x' }, { ...opts(), get escape() { runs += 1; return say; } }), '');
  equal(runs, 0);
});

test('a revoked or throwing proxy, a lying length or a throwing escaper draws \'\' and never throws', () => {
  const revoked = Proxy.revocable({}, {});
  revoked.revoke();
  const thrower = new Proxy({}, { ownKeys() { throw new Error('trap'); } });
  const lying = new Proxy([{ title: 'a' }, { title: 'b' }], {
    getOwnPropertyDescriptor: (t, key) => key === 'length'
      ? { value: 3, writable: true, enumerable: false, configurable: false } : Reflect.getOwnPropertyDescriptor(t, key),
  });
  const steps = (/** @type {unknown} */ list) => draw({ type: 'steps', steps: list });
  /** @type {string[]} */ const out = [];
  for (const run of [() => draw(revoked.proxy), () => draw(thrower), () => draw({ type: 'eyebrow', text: 'x' },
    revoked.proxy), () => draw({ type: 'eyebrow', text: 'x' }, { ...opts(), at: revoked.proxy }),
  () => steps(revoked.proxy), () => steps(thrower), () => steps(lying), () => steps([revoked.proxy, thrower]),
  () => draw({ type: 'eyebrow', text: revoked.proxy }), () => draw({ type: 'gallery', items: [revoked.proxy] })]) {
    out[out.length] = run();
  }
  deepEqual(out, ['', '', '', '', '', '', '', '', '', '']);
  let touched = 0;
  const error = new Proxy({}, { get() { touched += 1; }, getPrototypeOf() { touched += 1; return null; } });
  const failing = () => { throw error; };
  equal(draw({ type: 'eyebrow', text: 'x' }, { ...opts(), escape: failing }), '');
  equal(draw({ type: 'eyebrow', text: 'x' }, { ...opts(), escape: () => 7 }), '', 'an escaper must return text');
  equal(touched, 0, 'the thrown error is left alone');
  const one = draw({ type: 'expandable', summary: 'S', blocks: [{ type: 'a' }, { type: 'b' }] },
    { ...opts(), child: (/** @type {Data} */ block) => { if (block.type === 'a') throw error; return 'B'; } });
  ok(one.endsWith('[S]</summary>B</details>'), one);
  equal(touched, 0);
});

test('built-ins replaced after load change nothing drawn', () => {
  const blocks = [
    { type: 'toc', title: '  The   list ', items: [{ text: 'A\n b', level: 1, anchor: ' a b ' },
      { text: 'C', level: 2, anchor: 'c' }, { text: 'D', level: 1 }] },
    { type: 'tabs', tabs: [{ label: 'One', blocks: [{ type: 'paragraph' }] }, { title: 'Two' }] },
    { type: 'gallery', caption: 'G', layout: 'masonry', items: ['https://img.example/a.png', { alt: 'b' }] },
    { type: 'pullquote', content: [{ type: 'text', value: 'Q' }] },
    { type: 'steps', steps: [{ title: 'S', children: [{ type: 'paragraph' }] }] },
  ];
  const options = () => ({ ...opts(), at: ['s/x', 'b\n\ud800'] });
  const before = blocks.map((block) => draw(block, options()));
  for (const html of before) notEqual(html, '');
  ok(before[1].includes('name="[agility-tabs-s\\u{2f}x/b\\u{a}\\u{d800}]"'), before[1]);
  ok(before[0].includes('<a href="[#a%20b]">[A b]</a>'), before[0]);
  /** @type {[object, string][]} */
  const targets = [[Array.prototype, 'map'], [Array.prototype, 'filter'], [Array.prototype, 'flatMap'],
    [Array.prototype, 'join'], [Array.prototype, 'push'], [Array.prototype, 'pop'], [Array.prototype, 'includes'],
    [Array.prototype, 'find'], [String.prototype, 'replace'], [String.prototype, 'trim'],
    [String.prototype, 'repeat'], [String.prototype, 'slice'], [String.prototype, 'codePointAt'],
    [RegExp.prototype, 'exec'], [Number.prototype, 'toString'], [Map.prototype, 'get'], [Map.prototype, 'set'],
    [Array, 'isArray'], [Object, 'hasOwn'], [Object, 'keys'], [Object, 'create'], [Object, 'defineProperty'],
    [Object, 'getOwnPropertyDescriptor'], [Reflect, 'apply'], [Reflect, 'ownKeys'], [Reflect, 'construct'],
    [Reflect, 'getOwnPropertyDescriptor'], [Reflect, 'defineProperty'], [Number, 'isInteger'],
    [Number, 'isSafeInteger'], [Math, 'min'], [Math, 'max'], [globalThis, 'encodeURIComponent']];
  /** @type {(PropertyDescriptor | undefined)[]} */ const saved = targets.map(([on, key]) =>
    Object.getOwnPropertyDescriptor(on, key));
  const boom = () => { throw new Error('replaced built-in ran'); };
  const define = Object.defineProperty, remove = Reflect.deleteProperty;
  /** @type {string[]} */ const after = [];
  try {
    for (const [on, key] of targets) define(on, key, { value: boom, configurable: true, writable: true });
    for (let i = 0; i < blocks.length; i++) after[i] = draw(blocks[i], options());
  } finally {
    for (let i = 0; i < targets.length; i++) {
      const entry = saved[i], [on, key] = targets[i];
      if (entry) define(on, key, entry);
      else remove(on, key);
    }
  }
  deepEqual(after, before);
});

test('catalog eyebrows inherit the page ink, including nested ones', () => {
  ok(draw({ type: 'eyebrow', text: 'News' }).includes('data-slot="agility-eyebrow"'));
  ok(SITE_CSS.includes('[data-agility-page] [data-slot=agility-eyebrow] { color: inherit !important; }'));
});
