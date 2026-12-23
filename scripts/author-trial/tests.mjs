import { resolve } from 'node:path';
export const both = ['scripts/dev-columns-air.test.mjs'];
export const tests = [resolve('scripts/author-trial/repo.mjs'), ...both,
  'src/{element,canvas,geometry}/**/*.test.mjs', 'src/chrome/{block-palette,viewport,metric,surface,said}*.test.mjs',
  'scripts/dev-{ready-columns,columns,columns-check,live-layout,image-parity}.test.mjs'];
export const words = false;
