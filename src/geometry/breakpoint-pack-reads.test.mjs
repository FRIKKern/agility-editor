// A section, a viewport and packed frames are read as own data once per call: no prototype supplies a key, no
// accessor runs, a get trap never supplies a list length, a hostile or revoked proxy is refused as data with this
// module's own error, and no page-replaceable member this module calls runs.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createM1Page } from '../model/m1-page.js';
import { packBreakpoints } from './breakpoint-pack.js';

test('a block called length keeps its place', () => {
  const page = createM1Page();
  const renamed = JSON.parse(JSON.stringify(page).replaceAll('"p1"', '"length"'));
  const want = JSON.parse(JSON.stringify(packBreakpoints(page)).replaceAll('"p1"', '"length"'));
  assert.deepEqual(packBreakpoints(renamed), want);
});
