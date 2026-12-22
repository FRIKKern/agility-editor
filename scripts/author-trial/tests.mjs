import { resolve } from 'node:path';
const T = (name) => `scripts/dev-${name}.test.mjs`, U = (name) => `test/${name}.test.mjs`;
export const tests = [resolve('scripts/author-trial/repo.mjs'), T('ready-columns'), T('columns-check'), T('columns'), T('block-palette-order'), T('keep-the-look'), T('live-layout'), T('quote-look'), T('empty-image'),
  ...['ready-columns', 'column-limit', 'keep-the-look', 'article-mode', 'article-parity', 'article-edits', 'article-frames', 'reader-article',
    'canvas-fit', 'block-palette-popover', 'starter-palette', 'mail-ordinary-unchanged', 'note-sentences'].map(U),
  ...['chrome/block-palette', 'chrome/block-palette-groups', 'chrome/block-palette-keys', 'chrome/block-palette-words', 'chrome/palette-insertion',
    'chrome/palette-mount', 'chrome/mail-article', 'chrome/mail-start-page', 'chrome/metric-strip', 'chrome/starter-note', 'chrome/surface-parity-checks',
    'chrome/tui-columns', 'core/block-templates', 'core/block-template-catalog', 'core/composition-admission', 'core/starter-words',
    'element/writing-palette', 'element/palette-mount', 'element/edit-hint', 'ops/mail-columns', 'ops/mail-columns-reads', 'ops/mail-omissions',
    'ops/mail-list'].map((name) => `src/${name}.test.mjs`)];
export const words = false;
