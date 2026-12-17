// A binding is read from the block's own data, each part once, and a hostile or revoked proxy anywhere in the block,
// the binding, the doc or the schema reads as absent data: a finding or the block's own value, never a throw.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  bindingFinding, isRecord, projectBlock, projectSectionWithDoc, resolveBlockValue, validateBindings,
} from './binding.js';

/** @type {import('./binding.js').DocSchema} */
const schema = { type: 'page', fields: [{ name: 'hero.title', type: 'string', title: 'Heading' }] };
const doc = { hero: { title: 'Live' } };
/** @param {unknown} binding @returns {any} */
const heading = (binding) => ({ type: 'heading', id: 'h', heading: 'Local', binding });
/** @param {any} block @param {Record<string, unknown>} [values] */
const codes = (block, values = doc) => validateBindings({ blocks: [block] }, values, schema).map(({ code }) => code);
/** @returns {any} */
const revoked = () => {
  const { proxy, revoke } = Proxy.revocable({}, {});
  revoke();
  return proxy;
};
/** @returns {any} */
const throwing = () => new Proxy({}, { getOwnPropertyDescriptor() { throw new Error('trap'); },
  get() { throw new Error('trap'); }, has() { throw new Error('trap'); } });

/** Runs `check` with `target[key]` set to `value`, and always removes it again.
 * @param {string} key @param {unknown} value @param {() => void} check @param {object} [target] */
function polluted(key, value, check, target = Object.prototype) {
  Object.defineProperty(target, key, { value, configurable: true, writable: true });
  try { check(); } finally { delete (/** @type {any} */ (target))[key]; }
  assert.equal(Object.hasOwn(target, key), false);
}

test('an inherited field never binds an empty binding', () => polluted('field', 'hero.title', () => {
  assert.deepEqual(codes(heading({})), ['binding-path']);
  assert.equal(bindingFinding(heading({}), schema, 'b')?.code, 'binding-path');
  assert.equal(resolveBlockValue(heading({}), doc), 'Local');
  assert.equal(projectBlock(heading({}), doc).heading, 'Local');
}));

test('an inherited mode never refuses a binding that fits', () => polluted('mode', 'invalid', () => {
  assert.deepEqual(codes(heading({ field: 'hero.title' })), []);
  const figure = { type: 'figure', id: 'f', src: '/own.png', binding: { field: 'x' } };
  assert.equal(resolveBlockValue(figure, {}), '/own.png');
}));

test('an inherited fallback is neither checked nor shown', () => {
  polluted('fallback', 5, () => assert.deepEqual(codes(heading({ field: 'hero.title' })), []));
  polluted('fallback', 'Polluted', () => {
    assert.equal(resolveBlockValue(heading({ field: 'hero.title' }), {}), 'Local');
    assert.equal(projectBlock(heading({ field: 'hero.title' }), {}).heading, 'Local');
  });
});

const bound = { field: 'hero.title' };
test('an inherited binding never binds a block that has none', () => polluted('binding', bound, () => {
  const block = { type: 'heading', id: 'h', heading: 'Local' };
  assert.deepEqual(codes(block, { hero: { title: 1 } }), []);
  assert.equal(resolveBlockValue(block, doc), 'Local');
  assert.equal(projectBlock(block, doc), block);
}));

test('the standalone value comes from the block itself, never from Object.prototype', () => {
  const own = (/** @type {string} */ type) => resolveBlockValue({ type, id: 'b', content: 'Own' }, {});
  polluted('heading', 'Polluted', () => assert.equal(own('heading'), 'Own'));
  polluted('text', 'Polluted', () => assert.equal(own('text'), 'Own'));
});

test('a field that changes between reads is read once, and an accessor field is no field', () => {
  let reads = 0;
  const binding = { get field() { return reads++ < 2 ? 'hero.title' : 'missing'; } };
  assert.deepEqual(codes(heading(binding)), ['binding-path']);
  assert.equal(resolveBlockValue(heading(binding), doc), 'Local');
  assert.equal(reads, 0);
  const getter = { get mode() { throw new Error('getter was called'); }, field: 'hero.title' };
  assert.deepEqual(codes(heading(getter)), []);
});

test('a revoked or throwing binding is a path finding, and the block keeps its own value', () => {
  for (const binding of [revoked(), throwing()]) {
    assert.deepEqual(codes(heading(binding)), ['binding-path']);
    assert.equal(resolveBlockValue(heading(binding), doc), 'Local');
    assert.equal(projectBlock(heading(binding), doc).heading, 'Local');
  }
  for (const block of [revoked(), throwing()]) {
    assert.doesNotThrow(() => resolveBlockValue(block, doc));
    assert.equal(projectBlock(block, doc), block);
  }
});

test('a revoked or throwing doc value reads as absent', () => {
  for (const hero of [revoked(), throwing()]) {
    assert.deepEqual(codes(heading({ field: 'hero.title' }), { hero }), []);
    assert.equal(resolveBlockValue(heading({ field: 'hero.title' }), { hero }), 'Local');
  }
});

test('an unreadable schema has no fields', () => {
  for (const fields of [revoked(), throwing(), [revoked()]]) {
    const unreadable = { type: 'page', fields: /** @type {any} */ (fields) };
    const finding = bindingFinding(heading({ field: 'hero.title' }), unreadable, 'b');
    assert.equal(finding?.code, 'binding-field');
  }
});

test('a hole in the schema fields is no field, even when Array.prototype fills it', () => {
  const entry = { name: 'hero.title', type: 'string', title: 'Heading' };
  polluted('0', entry, () => {
    const sparse = { type: 'page', fields: new Array(1) };
    assert.equal(bindingFinding(heading({ field: 'hero.title' }), sparse, 'b')?.code, 'binding-field');
  }, Array.prototype);
});

test('a portable doc whose blocks cannot be read has the wrong type, and never throws', () => {
  const rich = { type: 'page', fields: [{ name: 'body', type: /** @type {const} */ ('portableDoc'), title: 'Body' }] };
  const block = { type: 'text', id: 't', binding: { field: 'body' } };
  for (const blocks of [revoked(), throwing()]) {
    const findings = validateBindings({ blocks: [block] }, { body: { blocks } }, rich);
    assert.deepEqual(findings.map(({ code }) => code), ['binding-value']);
  }
});

test('an inherited finding, path or type never reaches a block without a binding', () => {
  const block = { type: 'heading', id: 'h', heading: 'Local' };
  polluted('finding', { code: 'polluted', path: '', message: 'polluted' }, () => {
    assert.equal(bindingFinding(block, schema, 'b'), undefined);
    assert.deepEqual(codes(block), []);
  });
  polluted('parts', ['hero', 'title'], () => polluted('type', 'number', () => assert.deepEqual(codes(block), [])));
});

test('projection reads binding and type once, runs no getter, and leaves out what it cannot copy', () => {
  /** @type {Map<string | symbol, number>} */ const reads = new Map();
  let getters = 0;
  const plain = { type: 'image', id: 'i', src: '/old.png', binding: { field: 'cover' },
    get extra() { getters += 1; return 1; } };
  const block = new Proxy(plain, {
    getOwnPropertyDescriptor(target, key) {
      reads.set(key, (reads.get(key) ?? 0) + 1);
      return Reflect.getOwnPropertyDescriptor(target, key);
    },
    get() { throw new Error('read through get'); },
  });
  const cover = { src: '/new.png', alt: 'Leaf', caption: revoked(), credit: new Proxy({ who: 'Ann' }, {}) };
  const projected = projectBlock(/** @type {any} */ (block), { cover });
  assert.deepEqual([projected.src, projected.alt, projected.id], ['/new.png', 'Leaf', 'i']);
  assert.deepEqual(projected.content, { src: '/new.png', alt: 'Leaf', credit: { who: 'Ann' } });
  assert.deepEqual([getters, reads.get('binding'), reads.get('type')], [0, 1, 1]);
  assert.equal(Object.hasOwn(projected, 'extra'), false);
});

test('isRecord and the section readers never throw on a revoked or throwing section', () => {
  assert.equal(isRecord(revoked()), false);
  for (const bad of [revoked(), throwing()]) {
    assert.deepEqual(validateBindings(bad, doc, schema), []);
    assert.deepEqual(validateBindings({ blocks: bad }, doc, schema), []);
    assert.equal(projectSectionWithDoc(bad, doc), bad);
    const section = { blocks: bad };
    assert.equal(projectSectionWithDoc(section, doc), section);
  }
});
