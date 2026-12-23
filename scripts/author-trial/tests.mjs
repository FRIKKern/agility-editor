// The three files that were red in the full run, and the repo's own types and checks.
import { resolve } from 'node:path';
export const both = [];
export const tests = [resolve('scripts/author-trial/repo.mjs'), 'scripts/dev-safe-moves.test.mjs',
  'scripts/dev-long-words.test.mjs', 'scripts/dev-live-reader.test.mjs'];
export const words = false;
