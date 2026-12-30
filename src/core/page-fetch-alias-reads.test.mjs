// page-fetch.js reads each object once per call, even when one proxy is handed as two arguments (settings and params,
// settings and options), and writes query params as URLSearchParams.set would: names alike once written (a lone
// surrogate is U+FFFD) keep the first place and the last value. Synthetic settings and ids only; no network.
import assert from 'node:assert/strict';
import test from 'node:test';
import { queryUrl } from './page-fetch.js';
const CONFIG = { apiUrl: 'https://barkpark.example/api/', dataset: 'production', apiVersion: '2025-02-19',
  perspective: 'published' };

test('param names alike once written keep the first place and the last value, as URLSearchParams.set does', () => {
  const params = { '\uD800': 'lone', x: 'between', '�': 'replacement', '\uDC00': 'last' };
  const want = new URLSearchParams();
  want.set('query', 'q');
  for (const [name, value] of Object.entries(params)) want.set(`$${name}`, JSON.stringify(value));
  want.set('perspective', 'published');
  const url = queryUrl(CONFIG, 'q', params);
  assert.equal(url.slice(url.indexOf('?') + 1), want.toString());
  assert.deepEqual([...new URL(url).searchParams.keys()], ['query', '$�', '$x', 'perspective']);
});
