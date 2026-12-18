import { equal } from 'node:assert/strict';
import { test } from 'node:test';
import { DRAFT_IMAGE_TOO_LARGE as IMAGE, DRAFT_SIZE_HELP as PAGE, draftPayload, draftTooLarge, tooLargeWords as words }
  from './draft-size.js';

/** Send runtime input through the boundary even when it fails the declared types. @param {unknown} a
 * @param {unknown} b */
const tooLargeWords = (a, b) => words(/** @type {any} */ (a), /** @type {any} */ (b));

const PNG = 'data:image/png;base64,iVBORw0KGgo=';
const page = (/** @type {unknown[]} */ blocks) => ({ type: 'section', id: 's1', blocks });

/** Runs `run` with `key` set on `proto`, and puts back what was there whatever happens.
 * @param {object} proto @param {PropertyKey} key @param {PropertyDescriptor} entry @param {() => void} run */
function planted(proto, key, entry, run) {
  const before = Object.getOwnPropertyDescriptor(proto, key);
  const arrayLength = Object.getOwnPropertyDescriptor(Array.prototype, 'length');
  Object.defineProperty(proto, key, { configurable: true, ...entry });
  try {
    run();
  } finally {
    if (before) Object.defineProperty(proto, key, before);
    else delete proto[key];
    Object.defineProperty(Array.prototype, 'length', /** @type {PropertyDescriptor} */ (arrayLength));
  }
  equal(Array.prototype.length, 0);
}

const revoked = () => {
  const { proxy, revoke } = Proxy.revocable({}, {});
  revoke();
  return proxy;
};
const throwing = (/** @type {object} */ target) => new Proxy(target, {
  get() { throw new Error('trap'); }, ownKeys() { throw new Error('trap'); },
  getOwnPropertyDescriptor() { throw new Error('trap'); }, has() { throw new Error('trap'); },
});

test('a block’s src counts only as its own enumerable data, never a getter, a hidden key or Object.prototype', () => {
  planted(Object.prototype, 'src', { value: PNG, writable: true }, () => {
    equal(tooLargeWords(page([{ id: 'p1', type: 'paragraph' }]), page([])), PAGE);
  });
  equal(tooLargeWords(page([{ id: 'f1', get src() { return PNG; } }]), page([])), PAGE);
  equal(tooLargeWords(page([Object.defineProperty({ id: 'f1' }, 'src', { value: PNG })]), page([])), PAGE);
  // An inherited id does not make a new image look like the one saved before.
  planted(Object.prototype, 'id', { value: 'f1', writable: true }, () => {
    equal(tooLargeWords(page([{ src: PNG }]), page([{ id: 'f1', src: PNG }])), IMAGE);
  });
});

test('a section’s blocks are its own: a hole never reads Array.prototype, an inherited blocks list is none', () => {
  planted(Array.prototype, 0, { value: { id: 'f1', src: PNG }, writable: true }, () => {
    equal(tooLargeWords(page([, { id: 'p1' }]), page([])), PAGE);
    // The page saved before, with a hole, still names the image it held.
    equal(tooLargeWords(page([{ id: 'f1', src: PNG }]), page([, { id: 'f1', src: PNG }])), PAGE);
  });
  planted(Object.prototype, 'blocks', { value: [{ id: 'f1', src: PNG }], writable: true }, () => {
    equal(tooLargeWords({ type: 'section' }, page([])), PAGE);
  });
});

test('a replaced Array, Map or RegExp method cannot hide a new image or make a kept one new', () => {
  const next = page([{ id: 'f1', src: PNG }]), kept = page([{ id: 'f1', src: PNG }]);
  /** @type {[object, string, () => unknown, unknown, string][]} */
  const cases = [[Array.prototype, 'some', () => false, page([]), IMAGE],
    [Array.prototype, 'map', () => [], kept, PAGE], [RegExp.prototype, 'test', () => false, page([]), IMAGE],
    [Map.prototype, 'get', () => PNG, page([]), IMAGE]];
  for (let i = 0; i < cases.length; i++) {
    const [proto, key, value, before, expected] = cases[i];
    let got = '';
    planted(proto, key, { value, writable: true }, () => { got = tooLargeWords(next, before); });
    equal(got, expected, key);
  }
});

test('a proxy that throws, a revoked proxy or no page before holds nothing and throws nothing', () => {
  const next = page([{ id: 'f1', src: PNG }]);
  equal(tooLargeWords(throwing({}), page([])), PAGE);
  equal(tooLargeWords(revoked(), page([])), PAGE);
  equal(tooLargeWords(page([throwing({}), { id: 'f1', src: PNG }]), page([])), IMAGE);
  equal(tooLargeWords(page(throwing([])), page([])), PAGE);
  equal(tooLargeWords(next, throwing({})), IMAGE);
  equal(tooLargeWords(next, null), IMAGE);
  equal(tooLargeWords(page([null, 7, { id: 'f1', src: PNG }]), page([null, { id: 'f1', src: PNG }])), PAGE);
});

test('a block in both pages is read once, so a proxy that changes its src cannot fake a new image', () => {
  let reads = 0;
  const block = new Proxy({ id: 'f1', src: PNG }, {
    get(target, key) { return key === 'src' && reads++ > 0 ? `${PNG}x` : Reflect.get(target, key); },
    getOwnPropertyDescriptor(target, key) {
      const entry = Reflect.getOwnPropertyDescriptor(target, key);
      if (key === 'src' && entry && reads++ > 0) entry.value = `${PNG}x`;
      return entry;
    },
  });
  equal(tooLargeWords(page([block]), page([block])), PAGE);
});

test('a big page stays too big when TextEncoder or a typed array’s length is replaced', () => {
  const big = 'x'.repeat(1024 * 1024 + 1);
  planted(TextEncoder.prototype, 'encode', { value: () => new Uint8Array(0), writable: true }, () => {
    equal(draftTooLarge(big), true);
  });
  const typed = Object.getPrototypeOf(Uint8Array.prototype);
  planted(typed, 'length', { get: () => 0 }, () => equal(draftTooLarge(big), true));
  equal(draftTooLarge('x'), false);
});

test('a replaced JSON.stringify cannot make a big page’s body look small', () => {
  const text = 'x'.repeat(1024 * 1024);
  const section = { type: 'section', id: 's1', blocks: [{ id: 'p1', type: 'paragraph', text }] };
  let payload = '';
  planted(JSON, 'stringify', { value: () => '{}', writable: true }, () => {
    payload = draftPayload(section, [], 'r1', undefined);
  });
  equal(payload.length > 1024 * 1024, true);
  equal(draftTooLarge(payload), true);
  equal(JSON.parse(payload).rev, 'r1');
});
