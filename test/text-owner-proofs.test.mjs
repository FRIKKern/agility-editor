// The proofs that the text-owner cases can fail (scripts/text-owner-proof.mjs) change a line of the editor in a
// browser, and are run by hand. Here, without one: each line they change is in the code, once, and each case they name
// is there.
import assert from 'node:assert/strict';
import { globSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { BREAKS } from '../test-support/text-owner-breaks.mjs';
import { casesOf, titleOf } from '../test-support/text-owner-cases.mjs';
import { FIELDS } from '../test-support/text-owner-fields.mjs';
import { NINE } from '../test-support/text-owner-nine.mjs';
import { SIX } from '../test-support/text-owner-six.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const files = globSync('{src,examples}/**/*.js', { cwd: root, exclude: (name) => name === 'node_modules' });
const proofs = [...[...BREAKS, ...FIELDS].map(([name, broken]) => ({ names: [name], broken })),
  ...[...NINE, ...SIX].map(([, , names, broken]) => ({ names, broken }))];

test('each proof changes a line that is in the code', () => {
  const lines = proofs.flatMap(({ broken }) =>
    /** @type {{ files?: [string, string, string][] }} */ (broken).files ?? []);
  assert.ok(lines.length > 60, `${lines.length} lines`);
  const wrong = lines.filter(([file, find]) => files.filter((path) => basename(path) === file)
    .map((path) => readFileSync(join(root, path), 'utf8').split(find).length - 1).join() !== '1');
  assert.deepEqual(wrong.map(([file, find]) => `${file}: ${find}`), []);
});

test('each proof names a case that is there', () => {
  const all = casesOf({}).map(titleOf);
  assert.deepEqual(proofs.flatMap(({ names }) => names).filter((name) => !all.includes(name)), []);
});
