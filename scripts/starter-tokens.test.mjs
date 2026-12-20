// Keep the static reader palette in step with the installed BarkUI release. The M4.3 framework builds check
// the actual Next and Astro documents, including inline references, light and dark contrast and their plants.
import { equal } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { output, starterTokens } from './starter-tokens.mjs';

test('both website starters share the pinned neutral reader tokens', () => {
  equal(readFileSync(output, 'utf8'), starterTokens());
});
