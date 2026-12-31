// loadSitePath and renderPageShape read their options as data, each once: null options, a getter, a key only
// Object.prototype or Array.prototype holds, or a proxy that throws or is revoked reads as unset, so a path is still
// answered and a polluted prototype never shows a draft page or moves a section between landmarks.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createM1Page } from '../model/m1-page.js';
import { readingOrder } from '../model/place.js';
import { renderPageShape } from './page-render.js';
import { loadSitePath, previewsDrafts } from './site-render.js';

/** @returns {any} a section of one paragraph across a 4-column frame */
const section = (id) => ({ type: 'section', id, blocks: [{ type: 'paragraph', id: `${id}-text`, text: `${id} words` }],
  layout: { mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' }, relations: [],
    frames: { wide: { cols: 4, ref: true, places: { [`${id}-text`]: { area: [1, 1, 2, 5] } } } } } });
/** @returns {any} */
const site = () => ({ type: 'site', id: 'site', baseUrl: 'https://example.test',
  globalSections: { header: section('top'), footer: section('bottom') },
  pages: [{ id: 'home', path: '/', title: 'Home', sections: [section('home')] },
    { id: 'soon', path: '/soon', title: 'Soon', draft: true, sections: [section('soon')] }] });
const page = () => {
  const one = createM1Page();
  return { id: 'home', draft: false, rev: 'r1', updatedAt: null, sections: [one], fields: [],
    readingOrder: readingOrder(one) };
};
const trap = () => { throw new Error('trap'); };
/** @param {object} target */
const hostile = (target) => new Proxy(target, { get: trap, has: trap, ownKeys: trap,
  getOwnPropertyDescriptor: trap, getPrototypeOf: trap });
/** @param {object} target */
const revoked = (target) => {
  const { proxy, revoke } = Proxy.revocable(target, {});
  revoke();
  return proxy;
};
/** Runs `run` with `key` set on `proto`, and takes it off again whatever happens.
 * @param {object} proto @param {PropertyKey} key @param {unknown} value @param {() => Promise<void> | void} run */
async function polluted(proto, key, value, run) {
  Object.defineProperty(proto, key, { value, configurable: true, writable: true });
  try {
    await run();
  } finally {
    delete /** @type {any} */ (proto)[key];
  }
}
const landmarks = (/** @type {string} */ html) => [...html.matchAll(/<(header|main|footer)[ >]/g)]
  .map(([, tag]) => tag);

test('loadSitePath answers a path when its options are null, hostile or revoked, as with no options', async () => {
  const plain = JSON.stringify(await loadSitePath(site(), '/'));
  assert.equal(JSON.parse(plain).status, 200);
  for (const [name, options] of /** @type {[string, unknown][]} */ ([['null', null], ['a throwing proxy',
    hostile({})], ['a revoked proxy', revoked({})], ['a number', 7]])) {
    assert.equal(JSON.stringify(await loadSitePath(site(), '/', /** @type {any} */ (options))), plain, name);
  }
});

test('loadSitePath runs no getter of its options, and still honours data options', async () => {
  let ran = 0;
  const options = {};
  for (const key of ['config', 'fetch', 'drafts', 'frame', 'mount'])
    Object.defineProperty(options, key, { enumerable: true,
      get: () => { ran++; return key === 'drafts' || undefined; } });
  assert.equal((await loadSitePath(site(), '/soon', options)).status, 404, 'a drafts getter shows no draft');
  assert.equal(ran, 0);
  assert.equal((await loadSitePath(site(), '/soon', { drafts: true })).status, 200);
  const compact = await loadSitePath(site(), '/', { frame: 'compact' });
  assert.equal(compact.css?.includes('@container'), false, 'one frame asked for: drawn at every width');
  assert.equal((await loadSitePath(site(), '/site/', { mount: '/site' })).status, 200);
});

test('a polluted Object.prototype shows no draft page and picks no frame', async () => {
  const both = (await loadSitePath(site(), '/')).css;
  assert.equal(both?.includes('@container'), true);
  await polluted(Object.prototype, 'drafts', true, async () => {
    assert.equal((await loadSitePath(site(), '/soon')).status, 404);
    assert.equal((await loadSitePath(site(), '/soon', {})).status, 404);
  });
  await polluted(Object.prototype, 'perspective', 'drafts', async () => {
    assert.equal(previewsDrafts({}), false);
    assert.equal((await loadSitePath(site(), '/soon', { config: /** @type {any} */ ({ apiUrl: '' }) })).status, 404);
  });
  assert.equal(previewsDrafts({ perspective: 'drafts' }), true, 'an own perspective is still honoured');
  await polluted(Object.prototype, 'frame', 'compact', async () => {
    assert.equal((await loadSitePath(site(), '/')).css, both);
  });
});

test('renderPageShape draws every section in the main when slots are hostile, revoked or a getter', () => {
  const plain = JSON.stringify(renderPageShape(page()));
  assert.equal(JSON.parse(plain).status, 200);
  for (const [name, slots] of /** @type {[string, unknown][]} */ ([['a throwing proxy', hostile(['footer'])],
    ['a revoked proxy', revoked(['footer'])],
    ['a proxy whose descriptors throw', new Proxy(['footer'], { getOwnPropertyDescriptor: trap })]])) {
    assert.equal(JSON.stringify(renderPageShape(page(), { slots })), plain, name);
  }
  let reads = 0;
  const getter = Object.defineProperty([], 0, { enumerable: true, get: () => { reads++; return 'footer'; } });
  assert.equal(JSON.stringify(renderPageShape(page(), { slots: getter })), plain);
  assert.equal(reads, 0, 'no getter of the slots runs');
});

test('renderPageShape reads each slot once from the list itself, never from Array.prototype', async () => {
  let reads = 0;
  const slots = new Proxy(['footer'], { getOwnPropertyDescriptor: (target, key) => {
    if (key === '0') reads++;
    return Reflect.getOwnPropertyDescriptor(target, key);
  } });
  const drawn = renderPageShape(page(), { slots });
  assert.deepEqual(landmarks('html' in drawn ? drawn.html : ''), ['main', 'footer']);
  assert.equal(reads, 1);
  await polluted(Array.prototype, 0, 'header', () => {
    const hole = renderPageShape(page(), { slots: [] });
    assert.deepEqual(landmarks('html' in hole ? hole.html : ''), ['main']);
  });
  const header = renderPageShape(page(), { slots: ['header'] });
  assert.deepEqual(landmarks('html' in header ? header.html : ''), ['header', 'main']);
});

test('loadSitePath reads the config once, so routing and fetching see one perspective', async () => {
  const one = createM1Page();
  const stored = { id: 'later', draft: true, rev: 'r1', updatedAt: null, sections: [one], fields: [],
    readingOrder: readingOrder(one) };
  const remote = { ...site(), pages: [{ id: 'later', path: '/later', title: 'Later', draft: true }] };
  let reads = 0;
  /** @type {(string | null)[]} */
  const asked = [];
  // The first read of perspective says drafts, every later one published: a split would route as a preview and
  // fetch the published page.
  const config = new Proxy({ apiUrl: 'https://barkpark.example', dataset: 'site', apiVersion: '2025-02-19',
    perspective: 'drafts' }, { getOwnPropertyDescriptor: (target, key) => {
    const slot = Reflect.getOwnPropertyDescriptor(target, key);
    if (key !== 'perspective' || !slot) return slot;
    reads++;
    return { ...slot, value: reads === 1 ? 'drafts' : 'published' };
  } });
  const fetch = async (/** @type {string} */ href) => {
    asked.push(new URL(href).searchParams.get('perspective'));
    return { ok: true, status: 200, json: async () => ({ result: stored }) };
  };
  const drawn = await loadSitePath(remote, '/later', { config, fetch });
  assert.equal(drawn.status, 200);
  assert.equal(reads, 1, 'perspective read once');
  assert.deepEqual(asked, ['drafts'], 'fetched with the perspective that routed the draft page');
});
