// Agility's own page saves to its own server, never to Barkpark. The shell can take a Barkpark handle (`draftStore`),
// but nothing that ships gives it one. Before that changes, two faults of that page must be fixed, as a page from Barkpark
// would meet both: Undo steps kept through a reload are matched by the page's number alone, so they can belong to
// another page, and letters typed while a save is on its way can be lost. scripts/two-pages*.mjs on the branch
// open-published-two-pages shows them.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const read = (/** @type {string} */ path) => readFileSync(new URL(path, root), 'utf8');

test('nothing that ships connects Agility’s own page to Barkpark', () => {
  const files = ['src', 'scripts', 'examples', 'starters'].flatMap((folder) =>
    readdirSync(new URL(folder, root), { recursive: true }).map((path) => `${folder}/${path}`))
    .filter((path) => /\.(?:m?js|html|astro|tsx?|jsx)$/.test(path) && !/node_modules|\.test\.|\/plant\//.test(path));
  assert.ok(files.length > 300, `the search reads the code (${files.length} files)`);
  const naming = [...files, 'index.html'].filter((path) => read(path).includes('draftStore'));
  assert.deepEqual(naming, ['src/chrome/standalone-shell.js'], 'only the shell knows of `draftStore`');
  assert.doesNotMatch(read(naming[0]), /draftStore\s*=[^=>]/, 'and it only reads it');
  const runs = read(naming[0]).replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
  assert.doesNotMatch(runs, /barkpark-(?:draft|write|first-save)|barkparkDraft/, 'and it makes no handle itself');
  for (const path of ['index.html', 'src/element/standalone.js']) {
    assert.doesNotMatch(read(path), /barkpark-(?:draft|write|first-save)/, `${path} loads no Barkpark handle`);
  }
});
