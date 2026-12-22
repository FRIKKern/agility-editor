import { resolve } from 'node:path';
const T = (name) => `scripts/dev-${name}.test.mjs`;
export const tests = [...['flaky', 'repo'].map((name) => resolve(`scripts/author-trial/${name}.mjs`)), 'test/calm-bar.test.mjs',
  ...['reload-at-top', 'keep-place', 'keep-place-gone', 'mail-frame-tab', 'viewport-phone'].map(T)];
export const words = false;
