import { resolve } from 'node:path';
const T = (name) => `scripts/dev-${name}.test.mjs`;
export const tests = [resolve('scripts/author-trial/repo.mjs'), 'test/column-limit.test.mjs', 'test/ready-columns.test.mjs', 'test/canvas-fit.test.mjs',
  ...['image-parity', 'ready-columns', 'columns', 'columns-check', 'live-layout', 'photo-size', 'photo-six', 'preview-dock-states', 'reflow-320'].map(T)];
export const words = false;
