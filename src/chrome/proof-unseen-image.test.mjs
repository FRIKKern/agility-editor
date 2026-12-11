// An image readers won't see though the web page accepts its address is a problem on Web once Check page has loaded
// it: one that doesn't load, and one on http://, which a secure page blocks and the probe never requests. The Proof
// counts it with the refused ones, in page order, with Show to its Image URL field; the next save takes it away.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { imageProblem } from '../model/refused-image.js';
import { imageLoads, unseenImages } from './image-probe.js';
import { CLEAN, SURFACES_EVENT, surfacesHeadline } from './proof-headline.js';
import { mountSurfaceParity } from './surface-parity.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');

const FAILED = 'Image “A trail map” didn’t load. Readers will see a broken image with its description.';
const HTTP = 'Image “A river” has an http:// address, which secure pages block. Readers may see a broken image with '
  + 'its description.';
const REFUSED = 'Image “A peak” has an address the web page can’t use. Readers won’t see the picture.';

/**
 * A window whose images load, fail or never finish as `outcome` says for each address. It records each address it
 * was asked to load. @param {(src: string) => 'load' | 'error' | 'hang'} outcome
 */
function probeView(outcome) {
  /** @type {string[]} */ const requested = [];
  class Image {
    /** @type {(() => void) | null} */ onload = null;
    /** @type {(() => void) | null} */ onerror = null;
    set src(/** @type {string} */ value) {
      requested.push(value);
      const result = outcome(value);
      if (result !== 'hang') setTimeout(() => (result === 'load' ? this.onload : this.onerror)?.(), 1);
    }
  }
  return { requested, view: /** @type {any} */ ({ Image, setTimeout, clearTimeout }) };
}

const OUTCOMES = /** @type {Record<string, 'load' | 'error' | 'hang'>} */ ({
  '/media/missing.png': 'error', '/media/map.png': 'load', '/media/slow.png': 'hang',
});
const outcome = (/** @type {string} */ src) => OUTCOMES[src] ?? 'error';

/** @param {string} map the trail map's address @param {Record<string, unknown>[]} [more] */
const page = (map, more = []) => ({ id: 's', type: 'section', blocks: [
  { id: 'h', type: 'heading', heading: 'Trail', level: 1 },
  { id: 'map', type: 'figure', src: map, alt: 'A trail map' },
  ...more,
] });
const river = { id: 'river', type: 'figure', src: 'http://media.example.test/river.png', alt: 'A river' };
const peak = { id: 'peak', type: 'figure', src: 'javascript:alert(1)', alt: 'A peak' };

test('an image that fails to load, or is on http://, is one readers won\'t see; the probe requests no other address',
  async () => {
    const { requested, view } = probeView(outcome);
    const blocks = [river, peak,
      { id: 'slow', type: 'image', content: { src: '/media/slow.png' } },
      { id: 'bound', type: 'figure', binding: { field: 'hero' } },
      { type: 'figure', src: '/media/missing.png' }];
    deepEqual(await unseenImages(view, page('/media/missing.png', blocks), [], 20), [
      { blockId: 'map', message: FAILED, fix: 'src' },
      { blockId: 'river', message: HTTP, fix: 'src' },
    ], 'one still loading at the wait is not counted, nor one without an id');
    deepEqual(requested, ['/media/missing.png', '/media/slow.png'],
      'never the http:// address, the refused one, a bound field with no value or an image without an id');
    deepEqual(await unseenImages(view, page('/media/map.png'), []), [], 'a picture that loads');
    deepEqual(await unseenImages(view, page('https://example.test/missing.png'), []),
      [{ blockId: 'map', message: FAILED, fix: 'src' }]);
    deepEqual(await unseenImages(view, null, []), [], 'never rejects');
    deepEqual(await unseenImages(/** @type {any} */ ({}), page('/media/map.png'), []), [], 'never rejects');
    equal(await imageLoads(view, '/media/slow.png', 5), undefined, 'still loading after the wait');
    equal(await imageLoads(view, '/media/map.png'), true);
    equal(await imageLoads(view, '/media/missing.png'), false);
  });

test('the Proof counts an image Check page couldn\'t load with the refused ones, in page order, with Show, until the '
  + 'next save', async () => {
  const { document } = new JSDOM(`<!doctype html><div data-slot="agility-surface-bar">
    <ui-segmented-control aria-label="Preview surface"></ui-segmented-control></div>
    ${['mail-preview', 'tui-preview'].map((id) =>
    `<section id="${id}" hidden><h2>${id}</h2><p role="status"></p></section>`).join('')}`).window;
  const region = (/** @type {string} */ id) => ({ region: /** @type {HTMLElement} */ (document.getElementById(id)) });
  const note = document.createElement('div');
  document.body.append(note);
  /** @type {any[]} */ const told = [];
  note.addEventListener(SURFACES_EVENT, (/** @type {any} */ { detail }) => told.push(detail));
  /** @type {any[]} */ const shown = [];
  const parity = mountSurfaceParity(/** @type {HTMLElement} */ (document.querySelector('div')),
    { email: region('mail-preview'), tui: region('tui-preview') }, () => {}, note,
    (id, onBack, fix) => shown.push({ id, fix }));
  const { view } = probeView(outcome);
  const probe = (/** @type {unknown} */ section, /** @type {any} */ fields) => unseenImages(view, section, fields);
  /** The note's lines about images; the surface lines follow them. */
  const lines = () => [...note.querySelectorAll('p')].map((line) => line.firstChild?.textContent ?? '')
    .filter((line) => line.startsWith('Image'));

  parity.sync(page('/media/missing.png', [peak, river]), []);
  await parity.settled();
  deepEqual(lines(), [REFUSED], 'before Check page, only the refused address');
  await parity.checkImages(probe);
  deepEqual(lines(), [FAILED, REFUSED, HTTP], 'each in a sentence of its own, in page order');
  deepEqual(told.at(-1).refused.map(({ blockId }) => blockId), ['map', 'peak', 'river']);
  const headline = surfacesHeadline(CLEAN, told.at(-1));
  ok(headline.startsWith('3 problems on Web · '), headline);
  equal(document.querySelector('[data-surface=web]')?.textContent, '3 problems on Web', 'the summary agrees');
  const show = /** @type {HTMLElement} */ (note.querySelector('p ui-button [data-slot=button]'));
  equal(show.getAttribute('aria-label'), 'Show A trail map on the Web canvas');
  show.click();
  deepEqual(shown, [{ id: 'map', fix: 'src' }], 'Show leads to the Image URL field');

  // A save during the probe makes its result stale: it never reaches the newer page.
  let finish = () => {};
  const late = parity.checkImages(() => new Promise((done) => {
    finish = () => done([{ blockId: 'map', message: FAILED, fix: 'src' }]);
  }));
  parity.sync(page('/media/map.png'), []);
  finish();
  await late;
  deepEqual(lines(), [], 'the fixed page lists nothing');
  await parity.checkImages(probe);
  deepEqual(lines(), [], 'and the next Check page finds nothing');
  deepEqual(told.at(-1).refused, []);
  ok(!surfacesHeadline(CLEAN, told.at(-1)).includes('problem'), surfacesHeadline(CLEAN, told.at(-1)));
});

test('the Proof says what readers see of an image that doesn\'t load: a broken image with its description, or with '
  + 'no description an empty space', () => {
  const said = (/** @type {Record<string, unknown>} */ image, /** @type {'failed' | 'http'} */ why) =>
    imageProblem({ id: 'map', type: 'figure', src: '/media/missing.png', ...image }, why)[0]?.message;
  equal(said({ alt: 'A trail map' }, 'failed'), FAILED);
  equal(said({ label: 'Trail map', alt: '' }, 'failed'),
    'Image “Trail map” didn’t load. Readers will see an empty space.');
  equal(said({ label: 'Trail map', alt: '  ' }, 'http'), 'Image “Trail map” has an http:// address, which secure '
    + 'pages block. Readers may see an empty space.');
  equal(said({}, 'failed'), 'An image didn’t load. Readers will see an empty space.');
});
