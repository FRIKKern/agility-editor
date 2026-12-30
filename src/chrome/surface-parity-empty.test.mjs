// A page with no blocks is compared with neither Email nor Terminal. The docked preview says so and how to start
// (preview-region.js), so Differences from Web never shows the renderer's own refusal of an empty section.
import { deepEqual } from 'node:assert/strict';
import { test } from 'node:test';
import { createSurfaceParity } from './surface-parity-checks.js';

test('an empty page is compared with neither Email nor Terminal, and shows no renderer words', () => {
  const { email, tui } = createSurfaceParity({ id: 'story', type: 'section', blocks: [] })(80);
  deepEqual({ email, tui }, {
    email: { state: 'unchecked', differences: [] }, tui: { state: 'unchecked', differences: [] },
  });
});
