// The plant, written at run time so the repo never holds recorded material: a recorded id in a .cjs file, a captured
// class in an .svg file, a recorded id in a file name, a captured class inside another check's plant folder, a
// recorded id saved as UTF-16, and an image host of the studied site.
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
const id = ['y', 'ui_3_17_2_1_17937051_437'].join(''), cls = ['s', 'qs-block'].join('');
export default (dir) => {
  writeFileSync(join(dir, 'block.cjs'), `module.exports = ${JSON.stringify({ id })};\n`);
  writeFileSync(join(dir, 'mark.svg'), `<svg class="${cls}"></svg>\n`);
  writeFileSync(join(dir, `${id}.txt`), 'a name only\n');
  mkdirSync(join(dir, 'scripts/checks/other/plant'), { recursive: true });
  writeFileSync(join(dir, 'scripts/checks/other/plant/inner.html'), `<div class="${cls}"></div>\n`);
  writeFileSync(join(dir, 'utf16.txt'), Buffer.from('﻿' + id, 'utf16le'));
  writeFileSync(join(dir, 'img.md'), `![x](https://images.${['square', 'space-cdn'].join('')}.com/a.png)\n`);
};
