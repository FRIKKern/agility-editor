// No third-party material: no recorded editor ids, no captured site markup or class names, no hosts of the site
// Fluid Editor was recorded on. Every file and file name is read, plants included (they build forbidden text at run
// time), except binaries. The patterns are assembled here so this file
// does not match itself.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { files } from '../lib/files.mjs';

const j = (...p) => p.join('');
/** @type {[RegExp, string][]} */
export const PATTERNS = [
  [new RegExp(j('y', 'ui_', '\\d')), 'a recorded editor id'],
  [new RegExp(j('\\b', 's', 'qs-')), 'a captured class name'],
  [new RegExp(j('square', 'space', '[\\w.-]*\\.(com|net)'), 'i'), 'a recorded site or image host'],
  [new RegExp(j('data-', 'rte-', 'preserve')), 'captured editor markup'],
  [new RegExp(j('\\.fe-', 'block-')), 'captured section CSS'],
];
const BINARY = /\.(png|jpe?g|gif|webp|ico|woff2?|ttf|otf|pdf|zip|tgz|gz)$/i;
export const thirdParty = (text) => PATTERNS.filter(([re]) => re.test(text)).map(([, what]) => what);

export default {
  name: 'no-third-party',
  budgetMs: 10000,
  plantExpect: [/a recorded editor id/, /a captured class name/, /in the file name/, /plant\/inner\.html/, /utf16\.txt/, /an image host|image host/],
  run(root) {
    const failures = [];
    let inputs = 0;
    for (const f of files(root, { plants: true })) {
      for (const [re, what] of PATTERNS) if (re.test(f)) failures.push(`${f}: ${what} in the file name`);
      if (BINARY.test(f)) continue;
      inputs++;
      // latin1 with NULs dropped reads UTF-8 and UTF-16 text alike for these ASCII patterns
      const text = readFileSync(join(root, f)).toString('latin1').replace(/\0/g, '');
      for (const [re, what] of PATTERNS) if (re.test(text)) failures.push(`${f}: ${what} (${re.source})`);
    }
    return { inputs, failures };
  },
};
