// The clipboard reads what it is handed once, as own data, on built-ins taken at load: no Object.prototype or
// Array.prototype key, swapped built-in, proxy that answers twice, revoked proxy or chain of shared lists changes a
// copy or a paste, or escapes as anything but the clipboard's own refusal.
import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizePaste, serializeClipboard } from './clipboard.js';

/** @type {import('./clipboard.js').ClipboardBlock} */
const title = { id: 'title', type: 'heading', heading: 'Stored title',
  binding: { field: 'page.title', mode: 'text', fallback: 'Fallback title' } };
const note = { id: 'note', type: 'paragraph', content: { nodes: [{ id: 'mark', text: 'Body' }] } };
const wire = serializeClipboard([title, note]);
/** @type {import('../model/binding.js').DocSchema} */
const schema = { type: 'page', fields: [{ name: 'page.title', type: 'string', title: 'Title' }] };
const OWN = /^Invalid Agility clipboard: /;

/** Runs `run`, giving back what it returned or threw. @param {() => unknown} run */
function outcome(run) {
  try {
    return run();
  } catch (error) {
    return error;
  }
}

test('keys planted on Object.prototype are never read as options, bindings or envelope parts', () => {
  const keys = ['schema', 'fieldMap', 'web', 'existingIds', 'kind', 'mode', 'fallback', 'blocks', 'binding'];
  /** @type {string[]} */ const reads = [];
  /** @type {unknown} */ let found;
  try {
    for (const key of keys) {
      Object.defineProperty(Object.prototype, key, { configurable: true, get() { reads.push(key); } });
    }
    Object.defineProperty(Object.prototype, 'detachMissing', { configurable: true, value: true });
    found = outcome(() => normalizePaste(wire, {}).blocks.map((block) => block.id));
  } finally {
    for (const key of [...keys, 'detachMissing']) Reflect.deleteProperty(Object.prototype, key);
  }
  for (const key of [...keys, 'detachMissing']) assert.equal(Object.hasOwn(Object.prototype, key), false);
  assert.deepEqual(reads, []);
  assert.deepEqual(found, ['paste-1', 'paste-2']);
});

test('revoked and throwing proxies are refused as the clipboard’s own TypeError', () => {
  const revocable = Proxy.revocable({}, {});
  revocable.revoke();
  const trap = new Error('trap ran');
  const throwing = new Proxy({}, { ownKeys() { throw trap; } });
  const cases = [
    () => serializeClipboard([{ ...note, content: revocable.proxy }]),
    () => serializeClipboard([{ ...note, content: throwing }]),
    () => normalizePaste(wire, /** @type {never} */ (revocable.proxy)),
    () => normalizePaste(wire, { web: { cols: 4, areas: throwing } }),
    () => normalizePaste(wire, { schema: /** @type {never} */ ({ fields: revocable.proxy }) }),
    () => normalizePaste(wire, /** @type {never} */ (null)),
  ];
  for (const run of cases) {
    const error = outcome(run);
    assert.notEqual(error, trap);
    assert.ok(error instanceof TypeError && OWN.test(error.message), String(error));
  }
});
