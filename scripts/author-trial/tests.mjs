import { resolve } from 'node:path';
export const both = ['scripts/dev-columns-air.test.mjs'];
export const tests = [resolve('scripts/author-trial/repo.mjs'), ...both,
  'src/{element,ops,canvas,geometry}/**/*.test.mjs', 'src/chrome/{mail,block-palette,viewport,metric,surface,said}*.test.mjs',
  'test/*.test.mjs',
  'scripts/dev-{ready-columns,columns,columns-check,live-layout,image-parity,photo-size,photo-six,preview-dock-states,reflow-320}.test.mjs',
  'scripts/dev-{palette-basics,palette-said,block-palette-order,viewport,viewport-phone,article-mode,mail-*}.test.mjs'];
export const words = false;
