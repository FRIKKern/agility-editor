// The plant: a recorded editor id in a file type the check might skip, and a captured class name in an image file,
// both written at run time so the repo never holds them.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
export default (dir) => {
  writeFileSync(join(dir, 'block.cjs'), `module.exports = ${JSON.stringify({ id: ['y', 'ui_3_17_2_1_17937051_437'].join('') })};\n`);
  writeFileSync(join(dir, 'mark.svg'), `<svg class="${['s', 'qs-block'].join('')}"></svg>\n`);
};
