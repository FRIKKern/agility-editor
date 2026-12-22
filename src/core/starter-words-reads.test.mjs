import { deepEqual, equal } from 'node:assert/strict';
import { test } from 'node:test';
import { starterNotes, starterText, starterWords } from './starter-words.js';

const HEADING = { id: 'h', type: 'heading', heading: 'Write a heading' };
const POINTS = ['first', 'second', 'third'].map((nth) => `Write the ${nth} point.`);
const HEADING_NOTE = 'Heading “Write a heading” still says its starter words.';
/** @param {unknown} blocks */
const alone = (blocks) => starterNotes(blocks).map((note) => note.alone);
/** @param {unknown} value @returns {Record<string, unknown>} */
const loose = (value) => /** @type {Record<string, unknown>} */ (value);

/** A proxy over `target` that counts each trap by key under `tag`. @param {object} target
 * @param {Map<string, number>} reads @param {string} tag */
function counted(target, reads, tag) {
  /** @param {string} name @param {PropertyKey} key */
  const tick = (name, key) => reads.set(`${tag} ${name}:${String(key)}`,
    (reads.get(`${tag} ${name}:${String(key)}`) ?? 0) + 1);
  return new Proxy(target, {
    get(t, key, r) { tick('get', key); return Reflect.get(t, key, r); },
    getOwnPropertyDescriptor(t, key) { tick('describe', key); return Reflect.getOwnPropertyDescriptor(t, key); },
    ownKeys(t) { tick('keys', ''); return Reflect.ownKeys(t); },
    has(t, key) { tick('has', key); return Reflect.has(t, key); },
  });
}

test('each block, list and note is described once per call, and nothing is got', () => {
  /** @type {Map<string, number>} */ const reads = new Map();
  const block = counted({ ...HEADING }, reads, 'block');
  const notes = starterNotes(counted([block], reads, 'blocks'));
  deepEqual(notes.map((note) => note.alone), [HEADING_NOTE]);
  /** @type {Map<string, number>} */ const once = new Map();
  deepEqual([...starterWords(counted({ ...HEADING }, once, 'block'))], ['Write a heading']);
  /** @type {Map<string, number>} */ const told = new Map();
  const text = starterText(/** @type {never} */ (counted([counted({ ...notes[0] }, told, 'note')], told, 'notes')));
  equal(text, `${HEADING_NOTE} Write your own before you publish.`);
  for (const map of [reads, once, told]) {
    for (const [key, count] of map) {
      equal(key.includes(' get:') || key.includes(' has:'), false, `${key} is got`);
      equal(count, 1, `${key} once`);
    }
  }
  equal(reads.get('block describe:heading'), 1);
  equal(told.get('note describe:alone'), 1);
});

test('a key or setter on Object.prototype or Array.prototype supplies and catches nothing', () => {
  const proto = loose(Object.prototype), arrays = loose(Array.prototype);
  let set = 0;
  const setter = { set() { set += 1; }, configurable: true };
  /** @type {Map<number, unknown>} */ const out = new Map();
  try {
    proto.href = 'https://example.com/';
    proto.heading = 'Write a heading';
    proto.words = true;
    arrays[0] = HEADING;
    arrays.length = 3;
    for (const key of ['1', 'fix', 'fieldIndex', 'blockId']) Object.defineProperty(arrays, key, setter);
    out.set(0, alone([{ id: 'a', type: 'action', label: 'Book a table', text: 'Book a table' }]));
    out.set(1, alone([, { id: 'p', type: 'heading', heading: 'Plan your visit' }]));
    out.set(2, [...starterWords({ id: 'q', type: 'heading', text: 'Plan your visit' })]);
    out.set(3, starterText(/** @type {never} */ ([, { alone: 'One.', item: 'One', words: true }])));
  } finally {
    for (const key of ['href', 'heading', 'words']) delete proto[key];
    for (const key of ['0', '1', 'fix', 'fieldIndex', 'blockId']) delete arrays[key];
    arrays.length = 0;
  }
  equal(Array.prototype.length, 0);
  equal(Object.prototype.hasOwnProperty.call(Object.prototype, 'href'), false);
  deepEqual([...out.values()], [[], [], [], 'One. Write your own before you publish.']);
  equal(set, 0);
});

test('a lying length, a throwing trap or a revoked proxy hides nothing and throws nothing', () => {
  const lying = new Proxy([HEADING], { get: (t, key, r) => (key === 'length' ? 0 : Reflect.get(t, key, r)) });
  deepEqual(alone(lying), [HEADING_NOTE]);
  const { proxy, revoke } = Proxy.revocable({}, {});
  revoke();
  const throwing = new Proxy({}, { ownKeys() { throw new Error('trap'); } });
  deepEqual(alone([proxy, throwing, HEADING]), [HEADING_NOTE]);
  deepEqual([...starterWords(throwing)], []);
  equal(starterText(/** @type {never} */ (proxy)), '');
  equal(starterText(/** @type {never} */ (throwing)), '');
  const trailing = [HEADING, ,];
  equal(trailing.length, 2);
  deepEqual(alone(trailing), [HEADING_NOTE]);
});

test('an id, a type or a note with no prototype converts nothing and keeps the other blocks', () => {
  const bare = Object.create(null);
  const notes = starterNotes([{ ...HEADING, id: bare }, { id: 't', type: bare, heading: 'Write a heading' }, HEADING]);
  deepEqual(notes.map((note) => [note.blockId, note.alone]), [['', HEADING_NOTE], ['h', HEADING_NOTE]]);
  equal(starterText(/** @type {never} */ ([{ alone: bare, item: bare, words: true }])),
    ' Write your own before you publish.');
});

test('replaced built-ins change no note, word or text', () => {
  const action = { id: 'a', type: 'action', label: 'Book a table', href: 'https://example.com' };
  const notes = starterNotes([HEADING, action]), words = [...starterWords(HEADING)], many = notes.concat(notes, notes);
  const ready = starterText(/** @type {never} */ ([1, 2, 3, 4].map((n) => ({ alone: `${n}.`, item: '“Ready?”',
    words: true }))));
  const saved = { URL: globalThis.URL };
  /** @type {[object, string, unknown][]} */ const members = [
    [Array.prototype, 'flat', Array.prototype.flat], [Array.prototype, 'flatMap', Array.prototype.flatMap],
    [Array.prototype, 'filter', Array.prototype.filter], [Array.prototype, 'map', Array.prototype.map],
    [Array.prototype, 'join', Array.prototype.join], [Array.prototype, 'every', Array.prototype.every],
    [Array.prototype, 'push', Array.prototype.push], [Array.prototype, 'includes', Array.prototype.includes],
    [String.prototype, 'trim', String.prototype.trim], [Set.prototype, 'has', Set.prototype.has],
    [Set.prototype, 'add', Set.prototype.add], [Map.prototype, 'get', Map.prototype.get],
    [RegExp.prototype, 'test', RegExp.prototype.test], [Array, 'isArray', Array.isArray],
    [Reflect, 'ownKeys', Reflect.ownKeys], [Object, 'keys', Object.keys], [globalThis, 'String', String],
    [globalThis, 'Boolean', Boolean], [globalThis, 'Number', Number]];
  /** @type {unknown[]} */ let after = [];
  try {
    for (const [owner, key] of members) loose(owner)[key] = () => { throw new Error(`live ${key}`); };
    loose(globalThis).URL = function () { throw new Error('live URL'); };
    after = [starterNotes([HEADING, action]), Array.from(starterWords(HEADING)), starterText(many)];
  } finally {
    for (const [owner, key, value] of members) loose(owner)[key] = value;
    loose(globalThis).URL = saved.URL;
  }
  deepEqual(after[0], notes);
  deepEqual(after[1], words);
  equal(after[2], starterText(many));
  equal(notes.length, 2);
  equal(notes[1].alone, 'Action “Book a table” still links to example.com.');
  equal(ready, '4 blocks still have their starter words: “Ready?”, “Ready?”, “Ready?”, “Ready?” '
    + 'Write your own before you publish.');
});

test('a nested binding is copied once: its mode getter never runs and an inherited mode changes nothing', () => {
  const plain = { id: 'b', type: 'action', label: 'Book', href: 'https://example.com/', binding: { field: 'cta' } };
  const before = starterNotes([plain], {});
  let ran = 0;
  const binding = { field: 'cta', get mode() { ran += 1; return 'link'; } };
  const proto = loose(Object.prototype);
  /** @type {unknown[]} */ let after = [];
  try {
    proto.mode = 'value';
    after = [starterNotes([{ ...plain, binding }], {}), starterNotes([plain], {}), [...starterWords(plain, {})]];
  } finally {
    delete proto.mode;
  }
  equal(ran, 0);
  deepEqual(after, [before, before, [...starterWords(plain, {})]]);
});

test('the same proxy twice in a list, or as a block and its doc, is described once per call', () => {
  /** @type {Map<string, number>} */ const reads = new Map();
  const block = counted({ ...HEADING }, reads, 'block');
  deepEqual(alone([block, block]), [HEADING_NOTE, HEADING_NOTE]);
  /** @type {Map<string, number>} */ const both = new Map();
  const shared = counted({ ...HEADING }, both, 'block');
  deepEqual(starterNotes([shared], shared, [shared]).map((note) => note.alone), [HEADING_NOTE]);
  for (const map of [reads, both]) {
    for (const [key, count] of map) {
      equal(key.includes(' get:'), false, `${key} is got`);
      equal(count, 1, `${key} once`);
    }
  }
  equal(reads.get('block describe:heading'), 1);
});

test('a list block\'s items are described once and named with no live built-in', () => {
  const LIST_NOTE = 'List “Write the first point” still says its starter words.';
  /** @type {Map<string, number>} */ const reads = new Map();
  const items = counted(POINTS, reads, 'items');
  deepEqual(alone([{ id: 'l', type: 'list', items }]), [LIST_NOTE]);
  for (const [key, count] of reads) {
    equal(key.includes(' get:'), false, `${key} is got`);
    equal(count, 1, `${key} once`);
  }
  equal(reads.get('items describe:length'), 1);
  const list = { id: 'l', type: 'list', items: POINTS };
  /** @type {[object, PropertyKey, unknown][]} */ const members = [
    [Number, 'isSafeInteger', Number.isSafeInteger], [Number, 'isFinite', Number.isFinite],
    [Reflect, 'ownKeys', Reflect.ownKeys], [Reflect, 'apply', Reflect.apply],
    [Object, 'getOwnPropertyDescriptor', Object.getOwnPropertyDescriptor], [Object, 'hasOwn', Object.hasOwn],
    [Object, 'defineProperty', Object.defineProperty], [Object, 'create', Object.create],
    [Object, 'assign', Object.assign], [String.prototype, 'replace', String.prototype.replace],
    [String.prototype, 'trim', String.prototype.trim], [RegExp.prototype, 'exec', RegExp.prototype.exec],
    [RegExp.prototype, Symbol.replace, RegExp.prototype[Symbol.replace]], [globalThis, 'Number', Number],
    [globalThis, 'Object', Object], [globalThis, 'Reflect', Reflect], [globalThis, 'Set', Set]];
  /** @type {unknown} */ let after;
  try {
    for (const [owner, key] of members) loose(owner)[/** @type {string} */ (key)] = () => { throw new Error('live'); };
    after = starterNotes([list]);
  } finally {
    for (const [owner, key, value] of members) loose(owner)[/** @type {string} */ (key)] = value;
  }
  deepEqual(after, starterNotes([list]));
  equal(starterNotes([list])[0].alone, LIST_NOTE);
});

test('a list whose own length is past 2^32 - 1 is unreadable and throws nothing', () => {
  /** @param {unknown[]} target */
  const huge = (target) => new Proxy(target, {
    getOwnPropertyDescriptor(t, key) {
      const entry = Reflect.getOwnPropertyDescriptor(t, key);
      return key === 'length' ? { ...entry, value: 2 ** 40 } : entry;
    },
  });
  deepEqual(alone([{ id: 'l', type: 'list', items: huge(['Write the first point.']) }, HEADING]), [HEADING_NOTE]);
  equal(starterText(/** @type {never} */ (huge([{ alone: 'One.', item: 'One', words: true }]))), '');
  deepEqual(alone([{ id: 'l', type: 'list', items: ['Write the first point.'] }]),
    ['List “Write the first point” still says its starter words.']);
});

test('15,000 levels or past 2^18 objects and keys stop the read, and no call throws', () => {
  /** @type {any} */ let deep = {}, nest = [];
  for (let i = 0; i < 15000; i++) [deep, nest] = [{ deep }, [nest]];
  const wide = Array(1 << 18).fill(HEADING);
  for (const value of [deep, nest, [deep, nest], wide, [{ alone: 'One.', deep }]]) {
    equal(Array.isArray(starterNotes(value, deep, nest)), true);
    equal(starterWords(value, deep, nest) instanceof Set, true);
    equal(typeof starterText(value), 'string');
  }
  deepEqual(alone([{ ...HEADING, deep }, { ...HEADING, nest }]), [HEADING_NOTE, HEADING_NOTE]);
  deepEqual([...starterWords({ ...HEADING, deep }, deep, nest)], ['Write a heading']);
  equal(starterText(/** @type {never} */ ([{ alone: 'One.', deep }])), 'One. Write your own before you publish.');
  deepEqual([alone(wide), starterText(/** @type {never} */ (wide))], [[], '']);
});
