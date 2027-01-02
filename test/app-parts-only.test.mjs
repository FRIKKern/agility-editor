// What an app imports from the package never brings along a part that only Agility's own page starts: an app would get
// keys and boxes it didn't ask for. Followed from each of the package's entry points, file by file, also through
// import(). What the own page starts is read from its own list, so a part added there is held from the same day.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { posix } from 'node:path';
import { test } from 'node:test';
import ts from 'typescript';

const OWN_PAGE = 'src/element/standalone.js';
/** What the own page starts and an app has too. Anything else it imports is its own. */
const SHARED = ['src/chrome/bar-keys.js', 'src/chrome/binding-mount.js', 'src/chrome/viewport-mount.js',
  'src/element/bp-agility.js'];

const read = (/** @type {string} */ path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const { name, exports, files } = JSON.parse(read('package.json'));
const isCode = (/** @type {string | undefined} */ path) => /\.m?js$/.test(path ?? '');
const ENTRIES = /** @type {string[]} */ (Object.values(exports)).filter(isCode).map((path) => posix.normalize(path));

/** The files of ours that `file` imports. @param {string} file */
const importsOf = (file) => ts.preProcessFile(read(file), true, true).importedFiles.map(({ fileName: from }) =>
  /^\.{1,2}\//.test(from) ? posix.join(posix.dirname(file), from)
    : from === name || from.startsWith(`${name}/`) ? posix.normalize(exports[from.replace(name, '.')]) : '')
  .filter(isCode);

/** Every file `entry` brings along, and the way to it. @param {string} entry */
function reached(entry) {
  const ways = new Map([[entry, entry]]);
  for (const [file, way] of ways) for (const next of importsOf(file)) {
    if (!ways.has(next)) ways.set(next, `${way} > ${next}`);
  }
  return ways;
}

test('no entry point of the package brings along a part of Agility’s own page', () => {
  const started = importsOf(OWN_PAGE), kept = files.filter((/** @type {string} */ path) => /^![^*]+$/.test(path))
    .map((/** @type {string} */ path) => path.slice(1));
  const own = new Set([OWN_PAGE, ...kept, ...started.filter((file) => !SHARED.includes(file))]);
  ok(own.size > 2, `the own page starts nothing of its own: ${[...own]}`);
  ok(ENTRIES.length > 5, `entry points: ${ENTRIES}`);
  const all = new Map(ENTRIES.flatMap((entry) => [...reached(entry)]));
  ok(all.size > ENTRIES.length * 5, `too few imports were followed: ${all.size}`);
  deepEqual([...all].filter(([file]) => own.has(file)).map(([, way]) => way), []);
  deepEqual(SHARED.filter((file) => !all.has(file) || !started.includes(file)), [], 'no longer shared');
});

test('an import() is followed too', () => {
  const sdk = posix.normalize(exports['.']), element = posix.normalize(exports['./element']);
  ok(/await import\('\.\/bp-agility\.js'\)/.test(read(sdk)), 'the editor is loaded with import()');
  equal(reached(sdk).has(element), true);
});
