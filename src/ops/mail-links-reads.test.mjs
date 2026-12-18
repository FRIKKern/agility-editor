import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { anchorFallback as fallback, anchorTargets as targetsOf, mailPageTopSectionId as topOf, pageAddress,
  rowAnchor as anchorOf } from './mail-links.js';

// Runtime input goes through the boundary even when it fails the declared types.
const anchorTargets = (/** @type {unknown} */ nodes) => targetsOf(/** @type {any} */ (nodes));
const mailPageTopSectionId = (/** @type {unknown} */ nodes, /** @type {any} */ id) =>
  topOf(/** @type {any} */ (nodes), id);
const rowAnchor = (/** @type {unknown} */ c, /** @type {unknown} */ row) =>
  anchorOf(/** @type {any} */ (c), /** @type {any} */ (row));
const anchorFallback = (/** @type {unknown} */ href, /** @type {string} */ label, /** @type {unknown} */ row) =>
  fallback(href, label, /** @type {any} */ (row));

/** Runs `run` with `key` set on `proto` as data, and takes it off again whatever happens.
 * @param {object} proto @param {PropertyKey} key @param {unknown} value @param {() => void} run */
function polluted(proto, key, value, run) {
  const had = Object.getOwnPropertyDescriptor(proto, key);
  Object.defineProperty(proto, key, { value, configurable: true, writable: true, enumerable: false });
  try {
    run();
  } finally {
    delete proto[/** @type {keyof object} */ (key)];
    if (had) Object.defineProperty(proto, key, had);
  }
}

/** @param {object} target */
const throwing = (target) => new Proxy(target, {
  get() { throw new Error('trap'); }, ownKeys() { throw new Error('trap'); }, has() { throw new Error('trap'); },
  getOwnPropertyDescriptor() { throw new Error('trap'); }, getPrototypeOf() { throw new Error('trap'); },
});
const revoked = (/** @type {object} */ target) => {
  const { proxy, revoke } = Proxy.revocable(target, {});
  revoke();
  return proxy;
};
const node = (/** @type {unknown} */ anchor) => ({ content: { anchor } });
/** @param {unknown[]} notes */
const row = (notes, targets = new Map([['a', 2], ['b', 1]])) =>
  ({ targets, note: (/** @type {unknown} */ r) => notes.push(r) });

test('valid nodes and rows give the same anchors, targets, fallbacks and addresses as before', () => {
  const nodes = [node('a'), node({ slug: 'a' }), node('b'), { content: {} }, null, node('bad slug')];
  assert.deepEqual([...anchorTargets(nodes)], [['a', 2], ['b', 1]]);
  assert.equal(mailPageTopSectionId(nodes, 'b'), undefined);
  assert.equal(mailPageTopSectionId(nodes, 's'), 's');
  /** @type {unknown[]} */ const notes = [];
  assert.equal(rowAnchor({ anchor: 'b' }, row(notes)), ' id="b"');
  assert.equal(rowAnchor({ anchor: { slug: 'a' } }, row(notes)), '');
  assert.equal(rowAnchor({ anchor: 'a' }, {}), ' id="a"');
  assert.equal(anchorFallback('#b', 'B', row(notes)), false);
  assert.equal(anchorFallback('#a', 'A', row(notes)), true);
  assert.equal(anchorFallback('#c', 'C', row(notes)), true);
  assert.equal(anchorFallback('#c', 'C', {}), false);
  assert.deepEqual(notes, [{ kind: 'duplicate-anchor', slug: 'a' },
    { kind: 'ambiguous-anchor', href: '#a', label: 'A' }, { kind: 'broken-anchor', href: '#c', label: 'C' }]);
  assert.equal(pageAddress('/x', 'https://site.test/a/'), 'https://site.test/x');
  assert.equal(pageAddress('/x', 'http://site.test/'), '');
});

test('anchors, slugs, content and list entries are own data, never from a prototype', () => {
  polluted(Object.prototype, 'anchor', 'top', () => {
    assert.equal(mailPageTopSectionId([{ content: {} }], 'top'), 'top', 'an inherited anchor is none');
    assert.equal(anchorTargets([{ content: {} }]).size, 0);
  });
  polluted(Object.prototype, 'slug', 'a', () => assert.equal(anchorTargets([node({})]).size, 0));
  polluted(Object.prototype, 'content', { anchor: 'a' }, () => assert.equal(anchorTargets([{}]).size, 0));
  polluted(Array.prototype, '0', node('a'), () => {
    assert.equal(anchorTargets([, node('b')]).get('a'), undefined, 'a hole is no node');
    assert.equal(mailPageTopSectionId([, node('b')], 'a'), 'a');
  });
  polluted(Object.prototype, 'targets', new Map([['a', 2]]), () => {
    assert.equal(rowAnchor({ anchor: 'a' }, {}), ' id="a"', 'inherited targets are none');
    assert.equal(anchorFallback('#a', 'A', {}), false);
  });
});

test('a getter is never run: it holds no anchor, slug, content, targets or note', () => {
  let ran = 0;
  const trap = (/** @type {string} */ key, /** @type {object} */ target = {}) =>
    Object.defineProperty(target, key, { get() { ran += 1; throw new Error('getter'); }, enumerable: true });
  assert.equal(anchorTargets([trap('content'), { content: trap('anchor') }, node(trap('slug'))]).size, 0);
  assert.equal(mailPageTopSectionId([{ content: trap('anchor') }], 's'), 's');
  assert.equal(rowAnchor({ anchor: 'a' }, trap('targets')), ' id="a"');
  assert.equal(rowAnchor({ anchor: 'a' }, trap('note', { targets: new Map([['a', 2]]) })), '');
  assert.equal(anchorFallback('#a', 'A', trap('targets')), false);
  assert.equal(ran, 0);
});

test('hostile and revoked proxies are no nodes, content or row, and never throw', () => {
  for (const bad of [throwing([node('a')]), revoked([node('a')]), throwing({}), 7]) {
    assert.equal(anchorTargets(bad).size, 0);
    assert.equal(mailPageTopSectionId(bad, 's'), 's');
  }
  assert.equal(anchorTargets([throwing(node('a')), { content: revoked({ anchor: 'a' }) }, node(throwing({}))]).size, 0);
  assert.equal(rowAnchor(throwing({ anchor: 'a' }), {}), '');
  assert.equal(rowAnchor(revoked({ anchor: 'a' }), {}), '');
  for (const bad of [throwing(row([])), revoked(row([])), { targets: throwing(new Map()) },
    { targets: { get: () => 2 } }]) {
    assert.equal(rowAnchor({ anchor: 'a' }, bad), ' id="a"');
    assert.equal(anchorFallback('#a', 'A', bad), false);
  }
});

test('each object and key is described once per call, even when nodes, content and anchors are shared', () => {
  /** @type {Map<object, Map<PropertyKey, number>>} */ const reads = new Map();
  const counted = (/** @type {object} */ target) => {
    const proxy = new Proxy(target, Object.fromEntries(['get', 'has', 'getOwnPropertyDescriptor'].map((trap) =>
      [trap, (/** @type {any} */ t, /** @type {PropertyKey} */ key, /** @type {any} */ receiver) => {
        const keys = reads.get(proxy) ?? new Map();
        reads.set(proxy, keys.set(key, (keys.get(key) ?? 0) + 1));
        return /** @type {any} */ (Reflect)[trap](t, key, receiver);
      }])));
    return proxy;
  };
  const most = () => Math.max(...[...reads.values()].flatMap((keys) => [...keys.values()]));
  const anchor = counted({ slug: 'a' }), content = counted({ anchor }), shared = counted({ content });
  const nodes = counted([shared, shared, counted({ content }), counted({ content: anchor })]);
  assert.deepEqual([...anchorTargets(nodes)], [['a', 3]]);
  assert.equal(most(), 1, 'anchorTargets');
  reads.clear();
  assert.equal(mailPageTopSectionId(nodes, 'z'), 'z');
  assert.equal(most(), 1, 'mailPageTopSectionId');
  reads.clear();
  /** @type {unknown[]} */ const notes = [];
  const r = counted(row(notes));
  assert.equal(rowAnchor(content, r), '');
  assert.equal(most(), 1, 'rowAnchor');
  reads.clear();
  assert.equal(anchorFallback('#a', 'A', r), true);
  assert.equal(most(), 1, 'anchorFallback');
  assert.equal(notes.length, 2);
});

test('built-ins replaced after load are not used, and a note runs with the row as this', () => {
  const saved = { get: Map.prototype.get, set: Map.prototype.set, toWellFormed: String.prototype.toWellFormed,
    exec: RegExp.prototype.exec };
  /** @type {unknown[]} */ const notes = [];
  let self;
  const r = { targets: new Map([['a', 2]]), note(/** @type {unknown} */ reason) { self = this; notes.push(reason); } };
  let out;
  try {
    Map.prototype.get = () => { throw new Error('get'); };
    Map.prototype.set = () => { throw new Error('set'); };
    String.prototype.toWellFormed = () => 'planted';
    RegExp.prototype.exec = () => null;
    out = { targets: anchorTargets([node('a'), node('a')]), fell: anchorFallback('#a', 'A', r),
      address: pageAddress('/x', 'https://site.test/') };
  } finally {
    Object.assign(Map.prototype, { get: saved.get, set: saved.set });
    String.prototype.toWellFormed = saved.toWellFormed;
    RegExp.prototype.exec = saved.exec;
  }
  assert.deepEqual([...out.targets], [['a', 2]]);
  assert.equal(out.fell, true);
  assert.equal(out.address, 'https://site.test/x');
  assert.equal(self, r);
  assert.deepEqual(notes, [{ kind: 'ambiguous-anchor', href: '#a', label: 'A' }]);
});

/** A list proxy that says its own length is `length`. @param {unknown[]} target @param {unknown} length */
const claims = (target, length) => new Proxy(target, { getOwnPropertyDescriptor: (t, key) => key === 'length'
  ? { value: length, writable: true, enumerable: false, configurable: false }
  : Reflect.getOwnPropertyDescriptor(t, key) });

test('a list proxy whose length is no whole number of at least 0 is no list', () => {
  for (const length of [1.5, -1]) {
    assert.equal(anchorTargets(claims([node('a'), node('a')], length)).size, 0, `length ${length}`);
    assert.equal(mailPageTopSectionId(claims([node('s'), node('s')], length), 's'), 's');
  }
});

test('a list proxy whose length is Infinity or past 2 ** 32 - 1 is no list, and the call ends', () => {
  // Infinity and 2 ** 53 would loop for ever in this process, so a child runs them with a time limit.
  const url = JSON.stringify(import.meta.resolve('./mail-links.js'));
  const script = `import { anchorTargets, mailPageTopSectionId } from ${url};
const claims = ${claims.toString()};
console.log(JSON.stringify([Infinity, 2 ** 53].flatMap((n) =>
  [anchorTargets(claims([], n)).size, mailPageTopSectionId(claims([], n), 's')])));`;
  const run = spawnSync(process.execPath, ['--input-type=module', '-e', script], { encoding: 'utf8', timeout: 10000 });
  assert.equal(run.status, 0, run.stderr || `no end: ${run.signal}`);
  assert.deepEqual(JSON.parse(run.stdout), [0, 's', 0, 's']);
});

test('an inherited get on Object.prototype does not break the targets a row holds', () => {
  /** @type {unknown[]} */ const notes = [];
  /** @type {unknown[]} */ let out = [];
  polluted(Object.prototype, 'get', () => 1, () => {
    try {
      out = [rowAnchor({ anchor: 'a' }, row(notes)), anchorFallback('#a', 'A', row(notes))];
    } catch (error) {
      out = [error];
    }
  });
  assert.deepEqual(out, ['', true]);
  assert.deepEqual(notes,
    [{ kind: 'duplicate-anchor', slug: 'a' }, { kind: 'ambiguous-anchor', href: '#a', label: 'A' }]);
});

test('a revoked note is no note, and never throws', () => {
  const note = revoked(() => {});
  assert.equal(rowAnchor({ anchor: 'a' }, { targets: new Map([['a', 2]]), note }), '');
  assert.equal(anchorFallback('#a', 'A', { targets: new Map([['a', 2]]), note }), true);
});

test('a count that is no number is no count, and never throws', () => {
  /** @type {unknown[]} */ const notes = [];
  for (const count of [revoked({}), '2', { valueOf: () => 2 }]) {
    const targets = new Map([['a', count]]);
    assert.equal(rowAnchor({ anchor: 'a' }, row(notes, targets)), ' id="a"');
    assert.equal(anchorFallback('#a', 'A', row(notes, targets)), true);
  }
  assert.deepEqual(notes, Array(3).fill({ kind: 'broken-anchor', href: '#a', label: 'A' }));
});
