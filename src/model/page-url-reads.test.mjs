import assert from 'node:assert/strict';
import { test } from 'node:test';
import { actionUrlIssue, canParseHttp, isContactUrl, safeActionUrl, safeContactUrl, safePageUrl } from './page-url.js';

const OriginalURL = URL, OriginalReferenceError = ReferenceError;
const ARRAY_LENGTH = Object.getOwnPropertyDescriptor(Array.prototype, 'length');

/** A data field with no prototype, so a planted Object.prototype.get cannot make it an accessor.
 * @param {unknown} value @returns {PropertyDescriptor} */
const field = (value) => /** @type {PropertyDescriptor} */ (
  { __proto__: null, value, writable: true, configurable: true });

/** The error `read` throws, or undefined. @param {() => unknown} read */
function thrown(read) {
  try {
    read();
  } catch (error) {
    return error;
  }
}

/** Every answer the rules give for `href`, in one list. @param {unknown} href */
const answers = (href) => [safePageUrl(href), safePageUrl(href, true), safeActionUrl(href), safeContactUrl(href),
  isContactUrl(href), actionUrlIssue(href), canParseHttp(/** @type {string} */ (href))];

/**
 * Runs `read` with `key` of `owner` defined as `entry`, and always puts the original back, Array.prototype's length
 * too. The original is saved before the planting, and the planting happens inside the try. Nothing is asserted while
 * the plant stands: assert itself leans on the members a plant replaces.
 * @param {object} owner @param {PropertyKey} key @param {PropertyDescriptor} entry @param {() => unknown} read
 */
function planted(owner, key, entry, read) {
  const before = Object.getOwnPropertyDescriptor(owner, key);
  try {
    Object.defineProperty(owner, key, entry);
    return read();
  } finally {
    if (before) Object.defineProperty(owner, key, before);
    else delete owner[key];
    Object.defineProperty(Array.prototype, 'length', ARRAY_LENGTH);
  }
}

test('a replaced RegExp test or exec lets no hostile link through and refuses no safe one', () => {
  const links = ['javascript:alert(1)', 'data:image/svg+xml;base64,PHN2Zz4=', '//example.test/a', '/guide', 'tel:112'];
  const expected = links.map(answers);
  const always = () => true;
  const tested = planted(RegExp.prototype, 'test', field(always), () => links.map(answers));
  const exec = planted(RegExp.prototype, 'exec', field(() => ['planted']), () => links.map(answers));
  const never = planted(RegExp.prototype, 'exec', field(() => null), () => links.map(answers));
  assert.deepEqual(tested, expected);
  assert.deepEqual(exec, expected);
  assert.deepEqual(never, expected);
  assert.deepEqual(expected[0].slice(0, 6), ['', '', '', '', false, 'invalid']);
  assert.deepEqual(expected[3], ['/guide', '/guide', '/guide', '', false, '', false]);
  assert.equal(RegExp.prototype.test === always, false);
});

test('a replaced String trim changes no page URL and no issue', () => {
  const values = ['javascript:alert(1)', ' /a.png ', '   ', 'https://example.test/a'];
  const expected = values.map(answers);
  const results = planted(String.prototype, 'trim', field(function () { return '#planted'; }),
    () => values.map(answers));
  assert.deepEqual(results, expected);
  assert.deepEqual([expected[1][0], expected[2][5]], ['/a.png', 'missing']);
});

test('a replaced URL or URL.canParse decides nothing; URL removed or hidden later only makes canParseHttp stricter',
  () => {
    const values = ['https://[', 'http://1.2.3.4', 'https://example.test/a', 'mailto:team@example.test'];
    const expected = values.map(answers);
    const yes = planted(OriginalURL, 'canParse', field(() => true), () => values.map(answers));
    const no = planted(OriginalURL, 'canParse', field(() => false), () => values.map(answers));
    class Planted { static canParse() { return true; } }
    const swapped = planted(globalThis, 'URL', field(Planted), () => values.map(answers));
    assert.deepEqual(yes, expected);
    assert.deepEqual(no, expected);
    assert.deepEqual(swapped, expected);
    assert.deepEqual([expected[0][2], expected[1][6], expected[3][2]], ['', true, 'mailto:team@example.test']);
    let runs = 0;
    const getter = { __proto__: null, get: () => (runs++, Planted), configurable: true };
    const hidden = planted(globalThis, 'URL', /** @type {PropertyDescriptor} */ (getter),
      () => [canParseHttp('https://example.test/'), canParseHttp('http://1.2.3.4'), safeActionUrl('https://[')]);
    assert.deepEqual(hidden, [true, false, '']);
    assert.equal(runs, 0, 'no getter on the global runs');
    const gone = planted(globalThis, 'URL', field(undefined), () => [canParseHttp('https://['), safePageUrl('/a')]);
    assert.deepEqual(gone, [false, '/a']);
    assert.equal(globalThis.URL, OriginalURL);
  });

test('a value that is not a string is no link: no toString, valueOf or proxy trap runs, and nothing throws', () => {
  let runs = 0;
  const shaped = { toString: () => (runs++, 'https://example.test/'), valueOf: () => (runs++, '#top') };
  const trap = () => { runs++; throw new Error('trap'); };
  const traps = { get: trap, getOwnPropertyDescriptor: trap, ownKeys: trap, getPrototypeOf: trap, has: trap };
  const proxy = new Proxy(shaped, traps);
  const { proxy: revoked, revoke } = Proxy.revocable(shaped, traps);
  revoke();
  const values = [shaped, proxy, revoked, new String('/a'), ['https://example.test/'], 42, null, undefined];
  const results = values.map((value) => {
    const error = thrown(() => answers(value));
    return error ?? answers(value);
  });
  for (const result of results) assert.deepEqual(result, ['', '', '', '', false, 'missing', false]);
  assert.equal(runs, 0);
  const image = new Proxy({}, traps);
  assert.equal(safePageUrl('/a.png', /** @type {any} */ (image)), '/a.png', 'image is read for truth alone');
  assert.equal(runs, 0);
});

test('loaded where URL is missing, the rules throw the ReferenceError taken at load and canParseHttp falls back',
  async () => {
    /** @type {any} */ let rules;
    const before = Object.getOwnPropertyDescriptor(globalThis, 'URL');
    try {
      Object.defineProperty(globalThis, 'URL', field(undefined));
      // @ts-expect-error: the query gives a second instance of the module, which tsc does not resolve.
      rules = await import('./page-url.js?without-url');
    } finally {
      Object.defineProperty(globalThis, 'URL', before);
      Object.defineProperty(Array.prototype, 'length', ARRAY_LENGTH);
    }
    class Planted extends Error {}
    const error = planted(globalThis, 'ReferenceError', field(Planted), () => thrown(() => rules.safePageUrl('/a')));
    assert.ok(error instanceof OriginalReferenceError && !(error instanceof Planted));
    assert.equal(error.message, 'URL is not defined');
    const http = [rules.canParseHttp('https://example.test/'), rules.canParseHttp('http://1.2.3.4')];
    assert.deepEqual(http, [true, false]);
    assert.deepEqual([rules.safeActionUrl('/guide'), rules.safeContactUrl('tel:112')], ['/guide', 'tel:112']);
    assert.equal(globalThis.ReferenceError, OriginalReferenceError);
  });
