// An image whose address the web page refuses shows a placeholder on Web, so the Proof counts it as a problem on Web:
// never "Clean on Web" while one is listed. The note says so in a sentence of its own, with Show to the image's
// Image URL field, and a fixed address takes it out of the note and the count.
import { deepEqual, equal } from 'node:assert/strict';
import { test } from 'node:test';
import { refusedImagesIn } from '../model/refused-image.js';
import { createSurfaceParity } from './surface-parity-checks.js';
import { proofNoteText } from './surface-parity-words.js';

const REFUSED = 'Image “A trail map” has an address the web page can’t use. Readers won’t see the picture.';
const UNNAMED = 'An image has an address the web page can’t use. Readers won’t see the picture.';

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
