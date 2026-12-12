// The standalone shell's first frame takes the width bar's rule: Wide only from 48em in the editor's own text, so an
// author at 200 % text sees Compact from the first paint, not Wide until the bar re-picks it.
import assert from 'node:assert/strict';
import test from 'node:test';
import { standaloneFixture as fixture } from '../../test-support/standalone-shell.mjs';
import { bootStandalone } from './standalone-shell.js';

for (const [width, text, frame] of /** @type {const} */ ([
  [767, 16, 'compact'], [768, 16, 'wide'], [1440, 16, 'wide'],
  [768, 32, 'compact'], [1440, 32, 'compact'], [1536, 32, 'wide'],
])) {
  test(`a ${width} px window at ${text} px text starts in ${frame}`, async (t) => {
    const { doc, editor } = fixture(t);
    // The browser's own media query answers by px alone: 768 px and wider match at any text size.
    Object.assign(doc.defaultView, {
      innerWidth: width,
      matchMedia: (/** @type {string} */ query) => ({ matches: query.includes('768px') && width >= 768 }),
      getComputedStyle: () => ({ fontSize: `${text}px` }),
    });
    await bootStandalone(editor);
    assert.equal(/** @type {{ frame?: string }} */ (/** @type {unknown} */ (editor)).frame, frame);
  });
}
