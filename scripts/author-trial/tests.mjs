import { resolve } from 'node:path';
const T = (name) => `scripts/dev-${name}.test.mjs`;
export const tests = [resolve('scripts/author-trial/repo.mjs'), 'test/ready-columns.test.mjs', 'test/keep-the-look.test.mjs', 'test/column-limit.test.mjs',
  ...['ready-columns', 'columns-check', 'image-parity', 'palette-basics', 'palette-said', 'block-palette-order', 'panel-add'].map(T)];
export const words = false;
