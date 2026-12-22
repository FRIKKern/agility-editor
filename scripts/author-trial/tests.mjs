import { resolve } from 'node:path';
const T = (name) => `scripts/dev-${name}.test.mjs`;
export const tests = [...['repo', 'handle'].map((name) => resolve(`scripts/author-trial/${name}.mjs`)),
  ...['m3-a11y-rsvp', 'm3-a11y-starter', 'm3-a11y-lamp', 'm3-a11y-newsletter'].map(T)];
export const words = false;
