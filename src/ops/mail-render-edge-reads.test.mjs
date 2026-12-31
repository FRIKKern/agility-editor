import assert from 'node:assert/strict';
import test from 'node:test';
import { renderMailHtml } from './mail-render.js';

const define = Object.defineProperty;
/** The renderer as a caller with arbitrary data may call it. */
const render = /** @type {(nodes: unknown, opts?: unknown) => string} */ (renderMailHtml);
const UNREADABLE = { code: 'mail-unreadable', message: 'mail nodes and options must be plain readable data' };
const quote = () => ({ id: 'said', type: 'quote', content: { text: 'Said once', attribution: 'Ada' } });
const action = (href = '/next') => ({ id: 'next', type: 'button', sourceType: 'action',
  content: { href, label: 'Read more' } });

/** Runs `body` with a getter planted at `key` on `target`, counting its runs, then removes it.
 * @param {object} target @param {PropertyKey} key @param {() => void} body */
function watched(target, key, body) {
  const seen = { runs: 0 };
  define(target, key, { get() { seen.runs++; return undefined; }, configurable: true });
  try {
    body();
  } finally {
    Reflect.deleteProperty(target, key);
  }
  return seen.runs;
}

test('a first-row quote or callout never reads the row before it', () => {
  const runs = watched(Array.prototype, -1, () => {
    assert.match(render([quote(), { id: 'p', type: 'paragraph', content: { text: 'After' } }]), /Said once/);
    assert.match(render([{ id: 'c', type: 'callout', content: { title: 'Note', text: 'First' } }]), /First/);
  });
  assert.equal(runs, 0);
});

test('a section id that is no string names no section and never throws a stray TypeError', () => {
  /** @param {unknown} opts */
  const outcome = (opts) => {
    try {
      return render([action('#top')], opts);
    } catch (error) {
      assert.ok(error instanceof TypeError);
      return `refused ${/** @type {{ code?: unknown }} */ (error).code}`;
    }
  };
  const clean = outcome(undefined);
  assert.equal(clean, 'refused broken-anchor');
  for (const sectionId of [{ id: 'top' }, ['top'], 7, Symbol('top')]) assert.equal(outcome({ sectionId }), clean);
  const fallbacks = [];
  render([action('#top')], { sectionId: 'top', fallbacks });
  assert.equal(fallbacks.length, 1);
  assert.equal(/** @type {{ kind?: string }} */ (fallbacks[0]).kind, 'page-top-link');
});

test('a callable fallbacks sink is refused before a trap fires', () => {
  let traps = 0;
  const count = () => { traps++; return undefined; };
  const sink = new Proxy(function sink() {}, { get: count, getOwnPropertyDescriptor: count, apply: count,
    has: () => { traps++; return false; }, ownKeys: () => { traps++; return ['prototype']; } });
  assert.throws(() => render([action()], { fallbacks: sink }), UNREADABLE);
  assert.throws(() => render([action()], { fallbacks() {} }), UNREADABLE);
  assert.equal(traps, 0);
});

test('an inherited error field never runs while the refusal is built', () => {
  const broken = [{ id: 'h', type: 'heading', content: { level: 12, heading: 'Too deep' } }];
  let error;
  const runs = watched(Object.prototype, 'finding', () => {
    assert.throws(() => render(broken), (thrown) => { error = thrown; return true; });
  });
  assert.equal(runs, 0);
  assert.equal(Object.hasOwn(/** @type {object} */ (error), 'finding'), true);
  assert.equal(/** @type {{ code?: unknown }} */ (error).code, 'mail-heading');
  const spec = { entries: 'nope' };
  const later = watched(Object.prototype, 'finding', () => {
    assert.throws(() => render([action()], { expectedSpec: spec }), (thrown) => {
      error = thrown;
      return true;
    });
  });
  assert.equal(later, 0);
  assert.equal(Object.hasOwn(/** @type {object} */ (error), 'finding'), false);
});
