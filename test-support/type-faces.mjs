// Resolve the actual font files, without installing fonts or relying on OS substitutions. The explicit roots
// accept unpacked font packages. Static families select bold at 600 and 700. SF uses two optical instances.
// No downloaded font, font data or OS-specific browser result is shipped with a page.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { equal, ok } from 'node:assert/strict';
import { fontFile } from './type-font.mjs';

const linux = {
  'DejaVu Sans': 'dejavu/DejaVuSans',
  'Liberation Sans': 'liberation2/LiberationSans',
  'Liberation Serif': 'liberation2/LiberationSerif',
  'Noto Sans': 'noto/NotoSans',
  'Noto Serif': 'noto/NotoSerif',
};
const mac = ['Arial', 'Helvetica', 'Verdana', 'SF'];
const staticStyle = ['regular', 'semibold', 'bold', 'italic', 'eyebrow'];
const weights = [400, 600, 700, 400, 600];

function linuxPath(root, name, index) {
  const suffix = name === 'DejaVu Sans' ? ['', '-Bold', '-Oblique'] : ['-Regular', '-Bold', '-Italic'];
  const path = join(root, linux[name] + suffix[index] + '.ttf');
  return existsSync(path) ? path : path.replace('/liberation2/', '/liberation/');
}

function macPath(root, name, index) {
  if (name === 'Helvetica') return join(root, 'Helvetica.ttc');
  if (name === 'SF') return join(root, index === 2 ? 'SFNSItalic.ttf' : 'SFNS.ttf');
  return join(root, 'Supplemental', name + ['', ' Bold', ' Italic'][index] + '.ttf');
}

/** @param {string} linuxRoot @param {string} macRoot */
export function* faces(linuxRoot, macRoot) {
  ok(linuxRoot || macRoot, 'supply a TrueType or system fonts directory');
  const families = [...(linuxRoot ? Object.keys(linux) : []), ...(macRoot ? mac : [])];
  for (const name of families) {
    for (const optical of name === 'SF' ? [17, 28] : [0]) {
      for (const [i, style] of staticStyle.entries()) {
        const index = [0, 1, 1, 2, 1][i];
        const path = Object.hasOwn(linux, name) ? linuxPath(linuxRoot, name, index) : macPath(macRoot, name, index);
        const location = optical ? [...(index === 2 ? [] : [0]), optical === 17 ? -1 : 0, 0, (weights[i] - 400) / 600]
          : [];
        const font = fontFile(path, name === 'Helvetica' ? index : 0, location);
        equal(font.em, name.startsWith('Noto') ? 1000 : 2048);
        yield { name, style, optical, font };
      }
    }
  }
}

// A fixed reference stack for absent characters, independent of the platform running the test.
// LastResort has a format 13 cmap covering even new assignments. No guessed or skipped advances.
export function fallbacks(linuxRoot, macRoot) {
  return [
    linuxPath(linuxRoot, 'DejaVu Sans', 0),
    ...['Sans', 'SansSymbols', 'SansSymbols2', 'SansMath', 'Music', 'SansDeseret', 'SansDevanagari']
      .map(name => join(linuxRoot, 'noto/Noto' + name + '-Regular.ttf')),
    ...['Apple Symbols.ttf', 'Supplemental/Arial Unicode.ttf', 'Apple Color Emoji.ttc', 'LastResort.otf']
      .map(name => join(macRoot, name)),
  ].map(path => fontFile(path));
}
