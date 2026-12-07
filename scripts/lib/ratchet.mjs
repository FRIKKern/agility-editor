// Reads ratchet.json (a lead-only file) and lists the code files a ratchet check covers.
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { files } from './files.mjs';

export function ratchet(root) {
  const f = join(root, 'ratchet.json');
  return existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : null;
}

/** Code files (.js, .mjs) under the given top-level folders, plants excluded. */
export function codeFiles(root, scope) {
  return files(root).filter((p) => scope.includes(p.split('/')[0]) && /\.m?js$/.test(p));
}

export const LAYERS = ['model', 'ops', 'history', 'geometry', 'core', 'canvas', 'chrome', 'element', 'tui'];
export const PURE = new Set(['model', 'ops', 'history', 'geometry', 'core']);
/** The layer of a path under src/, or null. */
export const layerOf = (p) => {
  if (!p.startsWith('src/')) return null;
  const layer = p.split('/')[1];
  return LAYERS.includes(layer) ? layer : '?';
};

/** A src/-only check reads nothing only while src/ does not exist; an existing but empty src/ is a failure. */
export function srcEmpty(root, list) {
  return !list.length && existsSync(join(root, 'src')) ? ['src/ exists but holds nothing this check reads'] : [];
}
