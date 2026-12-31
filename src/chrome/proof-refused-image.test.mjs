// An image whose address the web page refuses shows a placeholder on Web, so the Proof counts it as a problem on Web:
// never "Clean on Web" while one is listed. The note says so in a sentence of its own, with Show to the image's
// Image URL field, and a fixed address takes it out of the note and the count.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { refusedImagesIn } from '../model/refused-image.js';
import { CLEAN, CLEAN_WITH_GAPS, SURFACES_EVENT, surfacesHeadline } from './proof-headline.js';
import { mountSurfaceParity } from './surface-parity.js';
import { createSurfaceParity } from './surface-parity-checks.js';
import { proofNoteText } from './surface-parity-words.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');

const REFUSED = 'Image “A trail map” has an address the web page can’t use. Readers won’t see the picture.';
const UNNAMED = 'An image has an address the web page can’t use. Readers won’t see the picture.';
const matches = { state: 'matches', differences: [] };

/** @param {string} src */
const page = (src) => ({ id: 's', type: 'section', blocks: [
  { id: 'h', type: 'heading', heading: 'Trail', level: 1 },
  { id: 'map', type: 'figure', src, alt: 'A trail map' },
] });

test('an image address the web page refuses is a problem on Web, with the Image URL field that fixes it', () => {
  for (const src of ['javascript:alert(1)', 'data:image/svg+xml;base64,PHN2Zz4=', '//cdn.example/x.png', 'map.png']) {
    deepEqual(refusedImagesIn(page(src).blocks), [{ blockId: 'map', message: REFUSED, fix: 'src' }], src);
  }
  deepEqual(refusedImagesIn([{ id: 'i', type: 'image', content: { src: 'javascript:void 0' } }]),
    [{ blockId: 'i', message: UNNAMED, fix: 'src' }], 'an image with no name, its address in an older slot');
  for (const src of ['https://example.test/map.png', '/media/map.png', 'data:image/png;base64,AAAA', '', '  ']) {
    deepEqual(refusedImagesIn(page(src).blocks), [], `${JSON.stringify(src)} is shown or is a reader gap`);
  }
  deepEqual(refusedImagesIn([null, 'x', { type: 'figure', src: 'javascript:x' }]), [], 'never throws; needs an id');
  deepEqual(refusedImagesIn([{ id: 'map', type: 'figure', src: 'map.png', alt: 'A trail map.' }]),
    [{ blockId: 'map', message: REFUSED, fix: 'src' }], 'a name ending a sentence leaves its stop out of the quotes');

  const parity = createSurfaceParity(page('javascript:alert(1)'))(80);
  deepEqual(parity.refusedImages, [{ blockId: 'map', message: REFUSED, fix: 'src' }]);
  equal(proofNoteText(parity, 80).split('\n')[0], REFUSED, 'the note says it in a sentence of its own');
  deepEqual(createSurfaceParity(page('https://example.test/map.png'))(80).refusedImages, []);
});

test('the headline counts each refused image as a problem on Web, with the dead links', () => {
  const refused = [{ blockId: 'map', message: REFUSED, fix: 'src' }];
  const both = { email: matches, tui: matches };
  equal(surfacesHeadline(CLEAN, { ...both, refused }), '1 problem on Web · Clean on Email and Terminal');
  equal(surfacesHeadline(CLEAN_WITH_GAPS, { ...both, refused, deadLinks: ['Action “Top” links to #gone.'] }),
    '2 problems on Web, with gaps · Clean on Email and Terminal');
  equal(surfacesHeadline(CLEAN, { email: matches, tui: matches, refused: [] }), 'Clean on Web, Email and Terminal');
});

test('the Proof note gives a refused image Show, which leads to its Image URL field and back to that Show',
  async () => {
    const { document } = new JSDOM(`<!doctype html><div data-slot="agility-surface-bar">
      <ui-segmented-control aria-label="Preview surface"></ui-segmented-control></div>
      ${['mail-preview', 'tui-preview'].map((id) =>
      `<section id="${id}" hidden><h2>${id}</h2><p role="status"></p></section>`).join('')}
      <div id="proof-status" tabindex="0"></div>`).window;
    const region = (/** @type {string} */ id) => ({ region: /** @type {HTMLElement} */ (document.getElementById(id)) });
    const note = document.createElement('div');
    document.body.append(note);
    /** @type {any[]} */ const told = [];
    note.addEventListener(SURFACES_EVENT, (/** @type {any} */ { detail }) => told.push(detail));
    /** @type {any[]} */ const shown = [];
    const parity = mountSurfaceParity(/** @type {HTMLElement} */ (document.querySelector('div')),
      { email: region('mail-preview'), tui: region('tui-preview') }, () => {}, note,
      (id, onBack, fix) => shown.push({ id, onBack, fix }));

    parity.sync(page('javascript:alert(1)'), []);
    await parity.settled();
    const line = note.querySelector('p');
    equal(line?.firstChild?.textContent, REFUSED);
    const show = /** @type {HTMLElement} */ (line?.querySelector('ui-button [data-slot=button]'));
    equal(show?.textContent, 'Show A trail map');
    equal(show.getAttribute('aria-label'), 'Show A trail map on the Web canvas');
    deepEqual(told.at(-1).refused, [{ blockId: 'map', message: REFUSED, fix: 'src' }]);
    ok(surfacesHeadline(CLEAN, told.at(-1)).startsWith('1 problem on Web · '), surfacesHeadline(CLEAN, told.at(-1)));

    show.click();
    deepEqual(shown.map(({ id, fix }) => [id, fix]), [['map', 'src']], 'Show leads to the Image URL field');
    show.tabIndex = 0; // BarkUI makes it a Tab stop in the browser
    shown[0].onBack();
    equal(document.activeElement, show, 'Back to Proof returns to that Show');

    parity.sync(page('https://example.test/map.png'), []);
    await parity.settled();
    equal(note.querySelector('ui-button'), null, 'a fixed address leaves no Show');
    ok(!note.textContent?.includes(REFUSED));
    deepEqual(told.at(-1).refused, []);
    ok(!surfacesHeadline(CLEAN, told.at(-1)).includes('problem'), surfacesHeadline(CLEAN, told.at(-1)));
    shown[0].onBack();
    equal(document.activeElement?.id, 'proof-status', 'its Show gone, Back to Proof lands on the Proof');
  });
