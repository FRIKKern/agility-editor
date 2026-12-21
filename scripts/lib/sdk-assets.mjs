// Node adapter for a no-build host. Serve the same BarkUI parts as the standalone editor.
import { relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { injectBarkui, loadBarkuiAssets, PARTS, resolveAsset } from './barkui-serve.mjs';

export function editorAssets() {
  const root = resolve(import.meta.dirname, '../..');
  const assets = loadBarkuiAssets(root, PARTS);
  const source = assets.mounts.get('/src/');
  assets.mounts.delete('/src/');
  assets.mounts.set('/editor/', source);
  const url = spec => '/editor/' + relative(source, fileURLToPath(import.meta.resolve(spec))).split(sep).join('/');
  for (const spec of ['@agility/editor', '@agility/editor/element', '@agility/editor/barkpark',
    '@agility/editor/rich-text', '@agility/editor/fields', '@agility/editor/layout', '@agility/editor/css']) {
    assets.importMap.imports[spec] = url(spec);
  }
  assets.css.push(url('@agility/editor/css'));
  return {
    html: template => injectBarkui(template, assets),
    read: path => path === '/favicon.svg' ? null : resolveAsset(assets, path),
  };
}
