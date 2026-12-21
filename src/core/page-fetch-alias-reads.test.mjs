// page-fetch.js reads each object once per call, even when one proxy is handed as two arguments (settings and params,
// settings and options), and writes query params as URLSearchParams.set would: names alike once written (a lone
// surrogate is U+FFFD) keep the first place and the last value. Synthetic settings and ids only; no network.
import assert from 'node:assert/strict';
import test from 'node:test';
import { configFindings, fetchPage, pageIds, pageQueryUrl, queryUrl, siteConfig } from './page-fetch.js';

const ENV = { AGILITY_API_URL: ' https://barkpark.example/api/ ', AGILITY_DATASET: 'production',
  AGILITY_READ_TOKEN: ' t0k ', AGILITY_PAGE_IDS: ' home, about ,,home, ' };
const CONFIG = { apiUrl: 'https://barkpark.example/api/', dataset: 'production', apiVersion: '2025-02-19',
  perspective: 'published' };

test('a proxy is read once per call, aliased or not, and never through get, has or another trap', async () => {
  let calls = [];
  const watched = (target) => new Proxy(target, {
    get(t, key) { calls.push(`get ${String(key)}`); return t[key]; },
    has(t, key) { calls.push(`has ${String(key)}`); return key in t; },
    getOwnPropertyDescriptor(t, key) {
      calls.push(`describe ${String(key)}`);
      return Reflect.getOwnPropertyDescriptor(t, key);
    },
    ownKeys(t) { calls.push('ownKeys'); return Reflect.ownKeys(t); },
  });
  /** What `read` returns for a fresh proxy over `target`, and the traps it ran, sorted. */
  const traps = (target, read) => {
    calls = [];
    const got = read(watched(target));
    return { got, calls: [...calls].sort() };
  };
  /** One ownKeys and one describe per own key, sorted as `traps` sorts them. */
  const once = (target) => ['ownKeys', ...Object.keys(target).map((key) => `describe ${key}`)].sort();
  const alias = { ...CONFIG, id: 'home' };
  const cases = [
    [ENV, (env) => siteConfig(env), siteConfig({ ...ENV })],
    [ENV, (env) => pageIds(env), ['home', 'about']],
    [CONFIG, (config) => configFindings(config, 'home'), []],
    [alias, (both) => queryUrl(both, 'q', both), queryUrl(CONFIG, 'q', { ...alias })],
  ];
  for (const [target, read, want] of cases) {
    const seen = traps(target, read);
    assert.deepEqual(seen.got, want);
    assert.deepEqual(seen.calls, once(target), 'each key described once, no get or has trap');
  }
  const fetched = [];
  const answer = async (url) => (fetched.push(url), { ok: true, json: async () => ({ result: 1 }) });
  const options = { ...CONFIG, fetch: answer };
  const page = traps(options, (both) => fetchPage(both, 'home', both));
  assert.deepEqual(page.calls, once(options), 'settings and options that are one proxy are read once');
  assert.deepEqual(await page.got, { status: 200, page: 1, findings: [] });
  assert.deepEqual(fetched, [pageQueryUrl(CONFIG, 'home')]);
});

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
