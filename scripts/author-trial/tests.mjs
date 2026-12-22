import { resolve } from 'node:path';
const T = (name) => `scripts/dev-${name}.test.mjs`;
export const tests = [...['repo', 'thin'].map((name) => resolve(`scripts/author-trial/${name}.mjs`)),
  'test/view-menu.test.mjs', ...['chosen-handles', 'chosen-hold', 'width-tools-text', 'large-text', 'narrow-insets', 'view-still',
  'viewport-phone', 'publish-pair', 'note-sentences', 'm3-a11y-rsvp', 'm3-a11y-starter', 'starter-note', 'mail-preview',
  'm3-a11y-lamp', 'm3-a11y-newsletter'].map(T)];
export const words = false;
