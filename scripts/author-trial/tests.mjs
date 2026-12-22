import { resolve } from 'node:path';
const T = (name) => `scripts/dev-${name}.test.mjs`;
export const tests = [resolve('scripts/author-trial/repo.mjs'), 'test/ready-columns.test.mjs', 'test/block-palette-popover.test.mjs',
  ...['ready-columns', 'columns', 'live-layout', 'left-edge', 'article-order', 'move-a-part', 'image-parity', 'mail-row', 'mail-preview',
    'large-text-frame', 'wide-choice', 'palette-basics', 'replace-sample-words', 'starter-note'].map(T)];
export const words = false;
