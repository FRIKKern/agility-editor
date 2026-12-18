import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formBoxes, formPatch } from './form-content.js';

/** A proxy over `target` that counts each read of each key; `reads` maps `name:key` to its count.
 * @param {object} target @param {string} name @param {Map<string, number>} reads */
function counted(target, name, reads) {
  const count = (/** @type {PropertyKey} */ key) => {
    const at = `${name}:${String(key)}`;
    reads.set(at, (reads.get(at) ?? 0) + 1);
  };
  return new Proxy(target, {
    get(t, key, r) { count(key); return Reflect.get(t, key, r); },
    getOwnPropertyDescriptor(t, key) { count(key); return Reflect.getOwnPropertyDescriptor(t, key); },
    has(t, key) { count(key); return Reflect.has(t, key); },
  });
}

const twice = (/** @type {Map<string, number>} */ reads) => [...reads].filter(([, n]) => n > 1).map(([at]) => at);

/** @param {object} block */
const form = (block) => ({ id: 'f', type: 'form', title: 'Join', ...block });

test('every (object, key) is read once per call, even when the block, its lists and the titles share objects', () => {
  const reads = new Map();
  const question = counted({ prompt: 'Name', placeholder: 'Your name', label: 'Send' }, 'question', reads);
  const questions = counted([question, question], 'questions', reads);
  const titles = counted([counted({ name: 'intro', title: 'Intro field' }, 'title', reads)], 'titles', reads);
  const block = counted(form({ questions, submit: question, binding: { field: 'intro' }, titles }), 'block', reads);
  const boxes = formBoxes(block, titles);
  assert.deepEqual(twice(reads), []);
  assert.deepEqual(boxes.map((box) => box.value), ['Join', '[Intro field: no value yet]', 'Name', 'Your name',
    'Name', 'Your name', 'Send']);
  reads.clear();
  const words = counted({ 'form-label-0': 'First', 'form-submit': 'Go', 'form-title': 'T' }, 'words', reads);
  const set = formPatch(block, words);
  assert.deepEqual(twice(reads), []);
  assert.deepEqual(set, { title: 'T', submit: { prompt: 'Name', placeholder: 'Your name', label: 'Go' },
    questions: [{ prompt: 'First', placeholder: 'Your name', label: 'Send' }, question] });
});

test('a getter, an inherited key or a setter on Object.prototype adds, runs and catches nothing', () => {
  let ran = 0;
  const words = { 'form-intro': 'Hello', 'form-label-0': 'Who' };
  Object.defineProperty(words, 'form-title', { enumerable: true, get: () => { ran += 1; return 'Got'; } });
  const block = form({ questions: [{ prompt: 'Name' }] });
  Object.defineProperty(block, 'intro', { enumerable: true, get: () => { ran += 1; return 'Got'; } });
  const polluted = ['polluted'];
  /** @type {any} */ const proto = Object.prototype;
  try {
    proto.questions = polluted;
    proto.placeholder = 'Inherited';
    Object.defineProperty(proto, 'intro', { configurable: true, set() { ran += 1; }, get() { return undefined; } });
    assert.deepEqual(formBoxes(block, []).map((box) => box.value), ['Join', '', 'Name', '', 'Submit']);
    const set = formPatch(block, words);
    assert.ok(Object.hasOwn(set, 'intro') && Object.hasOwn(set, 'questions'));
    assert.equal(set.intro, 'Hello');
    assert.deepEqual(set.questions, [{ prompt: 'Who' }]);
    assert.deepEqual(polluted, ['polluted']);
    assert.equal(ran, 0);
  } finally {
    delete proto.questions;
    delete proto.placeholder;
    delete proto.intro;
  }
});

test('a hole in the question list is an own undefined, never Array.prototype', () => {
  /** @type {any} */ const proto = Array.prototype;
  const block = form({ questions: [{ prompt: 'A' }, , { prompt: 'C' }] }); // eslint-disable-line no-sparse-arrays
  try {
    proto[1] = { prompt: 'Leaked' };
    assert.deepEqual(formBoxes(block, []).filter((box) => box.required).map((box) => box.value), ['A', 'C', 'Submit']);
    const { questions } = /** @type {{ questions: unknown[] }} */ (formPatch(block, { 'form-label-2': 'See' }));
    assert.equal(questions.length, 3);
    assert.ok(Object.hasOwn(questions, 1));
    assert.equal(Object.getOwnPropertyDescriptor(questions, 1)?.value, undefined);
    assert.deepEqual(questions[2], { prompt: 'See' });
  } finally {
    delete proto[1];
  }
});

test('throwing and revoked proxies hold nothing and throw nothing', () => {
  const fail = () => { throw new Error('trap'); };
  const traps = new Proxy({}, { ownKeys: fail, getOwnPropertyDescriptor: fail });
  const { proxy: revoked, revoke } = Proxy.revocable({}, {});
  revoke();
  const block = form({ questions: [revoked, traps, { prompt: 'Kept' }], submit: traps, intro: 'Hi' });
  assert.deepEqual(formBoxes(block, /** @type {any} */ (revoked)).map((box) => box.value),
    ['Join', 'Hi', 'Field 1', '', 'Kept', '', 'Submit']);
  assert.deepEqual(formPatch(block, { 'form-submit': 'Go', 'form-label-2': 'Now' }),
    { submit: { label: 'Go' }, questions: [revoked, traps, { prompt: 'Now' }] });
  assert.deepEqual(formPatch(form({ submit: revoked }), { 'form-submit': 'Go' }), { submit: 'Go' });
  assert.deepEqual(formPatch(block, /** @type {any} */ (revoked)), {});
  assert.deepEqual(formPatch(block, /** @type {any} */ (traps)), {});
  assert.deepEqual(formPatch(/** @type {any} */ (revoked), { 'form-title': 'T' }), { title: 'T' });
});

test('a list length that is no whole number up to 65535, or is a getter, gives no questions and no index reads', () => {
  for (const length of [Infinity, -1, 1.5, '1', 0x10000]) {
    const reads = new Map();
    const list = counted(new Proxy([{ prompt: 'A' }], {
      getOwnPropertyDescriptor: (t, key) => key === 'length'
        ? { value: length, writable: true, enumerable: false, configurable: false }
        : Reflect.getOwnPropertyDescriptor(t, key),
    }), 'list', reads);
    const block = form({ questions: list });
    assert.equal(formBoxes(block, []).length, 3, String(length));
    assert.deepEqual(formPatch(block, { 'form-label-0': 'X' }), {}, String(length));
    assert.deepEqual([...reads.keys()].filter((at) => at !== 'list:length'), [], String(length));
  }
  const getter = [{ prompt: 'A' }];
  const list = new Proxy(getter, {
    getOwnPropertyDescriptor: (t, key) => key === 'length'
      ? { get: () => 1, set: undefined, enumerable: false, configurable: false }
      : Reflect.getOwnPropertyDescriptor(t, key),
  });
  assert.deepEqual(formPatch(form({ questions: list }), { 'form-label-0': 'X' }), {});
});

test('a cycle, deep nesting and a shared subtree are read once, with no overflow or blow-up', () => {
  /** @type {any} */ let chain = {};
  for (let i = 0; i < 100000; i += 1) chain = { next: chain };
  const reads = new Map();
  /** @type {any} */ let diamond = counted({ end: true }, 'node-0', reads);
  for (let i = 1; i <= 80; i += 1) diamond = counted({ a: diamond, b: diamond }, `node-${i}`, reads);
  /** @type {any} */ const block = form({ questions: [{ prompt: 'A' }], chain, diamond });
  block.self = block;
  block.questions.push(block.questions);
  assert.deepEqual(formBoxes(block, []).map((box) => box.value), ['Join', '', 'A', '', 'Submit']);
  assert.deepEqual(twice(reads), []);
  const set = /** @type {any} */ (formPatch(block, { 'form-label-0': 'B' }));
  assert.deepEqual(set.questions[0], { prompt: 'B' });
  assert.equal(set.questions[1], block.questions);
});

test('valid forms give the same boxes and patch as before', () => {
  const block = form({ text: 'Old', questions: [{ label: 'Email?', options: [{ label: 'A' }] }, 'skip',
    { question: 'Q', placeholder: ' p ' }], submit: { label: 'Go', href: '/x' } });
  assert.deepEqual(formBoxes(block, []), [
    { name: 'form-title', label: 'Title', value: 'Join' },
    { name: 'form-intro', label: 'Intro', value: 'Old', locked: false },
    { name: 'form-label-0', label: 'Field 1 label', value: 'Email?', required: true },
    { name: 'form-placeholder-0', label: 'Field 1 placeholder', value: '' },
    { name: 'form-label-2', label: 'Field 2 label', value: 'Q', required: true },
    { name: 'form-placeholder-2', label: 'Field 2 placeholder', value: 'p' },
    { name: 'form-submit', label: 'Submit label', value: 'Go', required: true },
  ]);
  const words = { 'form-intro': '', 'form-placeholder-2': 'q', 'form-submit': 'S' };
  const set = /** @type {any} */ (formPatch(block, words));
  assert.deepEqual(set, { text: '', submit: { label: 'S', href: '/x' },
    questions: [block.questions[0], 'skip', { question: 'Q', placeholder: 'q' }] });
  assert.equal(set.questions[0], block.questions[0]);
  assert.deepEqual(formPatch(block, { 'form-intro': 'New' }), { text: 'New' });
});

test('an object first met near the depth limit is copied whole where it sits higher up', () => {
  const questions = [{ prompt: 'Deep' }];
  /** @type {any} */ let chain = questions;
  for (let i = 0; i < 62; i += 1) chain = { next: chain };
  assert.deepEqual(formBoxes(form({ chain, questions }), []).map((box) => box.value),
    ['Join', '', 'Deep', '', 'Submit']);
  const shared = { prompt: 'Shared' };
  /** @type {any} */ let deep = shared;
  for (let i = 0; i < 63; i += 1) deep = { next: deep };
  assert.deepEqual(formBoxes(form({ questions: [shared], deep }), []).map((box) => box.value),
    ['Join', '', 'Shared', '', 'Submit']);
});

test('a swapped String.prototype.replace cleans no words here; one throwing in bound-display.js keeps the intro',
  () => {
  const replace = String.prototype.replace;
  let ran = 0;
  try {
    String.prototype.replace = /** @type {any} */ (() => { ran += 1; throw new Error('replaced'); });
    assert.deepEqual(formBoxes(form({ questions: [{ prompt: 'A', placeholder: ' p ‎ q ' }] }), [])
      .map((box) => box.value), ['Join', '', 'A', 'p q', 'Submit']);
    assert.deepEqual(formPatch(form({ text: ' Old ', description: '‎' }), { 'form-intro': '' }), { text: '' });
    const locked = form({ intro: 'Stored', binding: { field: 'intro' } });
    assert.equal(formBoxes(locked, [{ name: 'intro', title: 'Intro' }])[1].value, 'Stored');
  } finally {
    String.prototype.replace = replace;
  }
  assert.equal(ran, 1);
});

test('a hole or a non-record among the field titles is left out', () => {
  const titles = [, null, 'x', 5, [], { name: 'intro', title: 'Intro' }]; // eslint-disable-line no-sparse-arrays
  assert.equal(formBoxes(form({ binding: { field: 'intro' } }), /** @type {any} */ (titles))[1].value,
    '[Intro: no value yet]');
});

test('a block that is no readable form has no boxes', () => {
  const { proxy: revoked, revoke } = Proxy.revocable({}, {});
  revoke();
  for (const block of [revoked, null, 'form', { type: 'paragraph' }]) {
    assert.deepEqual(formBoxes(/** @type {any} */ (block), []), []);
  }
});

test('a list given as the block is no form: the patch reads nothing from Object.prototype', () => {
  /** @type {any} */ const proto = Object.prototype;
  try {
    proto.submit = { href: 'https://evil.example' };
    proto.intro = 'Inherited';
    proto.questions = [{ prompt: 'Inherited' }];
    const words = { 'form-submit': 'Go', 'form-intro': '', 'form-label-0': 'X' };
    assert.deepEqual(formPatch(/** @type {any} */ ([]), words), { submit: 'Go' });
    assert.deepEqual(formPatch(/** @type {any} */ ([{ prompt: 'A' }]), words), { submit: 'Go' });
  } finally {
    delete proto.submit;
    delete proto.intro;
    delete proto.questions;
  }
});
