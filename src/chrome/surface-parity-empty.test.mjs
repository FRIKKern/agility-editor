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

test('a page whose blocks readers miss lists only what they miss', () => {
  const page = { id: 'story', type: 'section', blocks: [{ id: 'title', type: 'heading', binding: { field: 'name' } }] };
  const { email } = createSurfaceParity(page, [{ name: 'name', title: 'Trip name' }])(80);
  deepEqual(email.differences.map(({ message }) => message), ['Trip name has no value yet. Readers won’t see it.']);
});
