import { deepEqual, equal } from 'node:assert/strict';
import { test } from 'node:test';
import { listRows, paneList } from './tui-list.js';
const hostile = () => new Proxy({}, {
  get() { throw new Error('trap'); }, getOwnPropertyDescriptor() { throw new Error('trap'); },
  ownKeys() { throw new Error('trap'); }, has() { throw new Error('trap'); },
});
const revoked = () => { const r = Proxy.revocable([], {}); r.revoke(); return r.proxy; };

test('a hostile or revoked proxy is no data and throws nothing', () => {
  for (const bad of [hostile(), revoked()]) {
    deepEqual(listRows(/** @type {any} */ (bad), 40), []);
    deepEqual(listRows(/** @type {any} */ ({ items: bad }), 40), []);
    deepEqual(listRows(/** @type {any} */ ({ items: [bad, { text: 'A', lists: bad }] }), 40), ['• A']);
    equal(paneList(/** @type {any} */ (bad)), undefined);
    equal(paneList({ block: bad }), undefined);
  }
});

test('a list nested inside itself is drawn once, never recursing without end', () => {
  /** @type {any} */ const list = { items: [{ text: 'Loop' }] };
  list.items[0].lists = [list];
  deepEqual(listRows(list, 40), ['• Loop']);
});
