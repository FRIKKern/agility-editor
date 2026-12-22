import { resolve } from 'node:path';
const T = (name) => `scripts/dev-${name}.test.mjs`;
export const both = [resolve('scripts/author-trial/compare.mjs')];
export const tests = [resolve('scripts/author-trial/repo.mjs'), ...both,
  'src/**/mail*.test.mjs', 'test/*mail*.test.mjs', 'scripts/dev-mail*.test.mjs', 'src/chrome/surface-parity-checks.test.mjs',
  'src/chrome/metric-strip.test.mjs', 'test/column-limit.test.mjs', 'test/ready-columns.test.mjs',
  ...['ready-columns', 'columns', 'live-layout', 'image-parity'].map(T)];
export const words = false;
