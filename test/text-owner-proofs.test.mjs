// The proofs that the text-owner cases can fail (scripts/text-owner-proof.mjs) change a line of the editor in a
// browser, and are run by hand. Here, without one: each line they change is in the code, once, and each case they name
// is there, and what is left is still code: a page that can't be read shows nothing about its case.
import assert from 'node:assert/strict';
import { globSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { JOBS } from '../scripts/ci-list.mjs';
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

test('each proof leaves code that can be read', () => {
  const broken = proofs.flatMap(({ names: [name], broken: how }) => {
    const { files: lines = [] } = /** @type {{ files?: [string, string, string][] }} */ (how);
    return [...new Set(lines.map(([file]) => file))].flatMap((file) => {
      const path = files.find((each) => basename(each) === file);
      const code = lines.filter(([other]) => other === file).reduce((text, [, find, put]) =>
        text.replace(find, () => put), readFileSync(join(root, path), 'utf8'));
      const { diagnostics } = ts.transpileModule(code, { fileName: file, reportDiagnostics: true,
        compilerOptions: { allowJs: true, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ESNext } });
      return diagnostics.map(({ messageText: why }) =>
        `${name}: ${file}: ${ts.flattenDiagnosticMessageText(why, ' ')}`);
    });
  });
  assert.deepEqual(broken, []);
});

test('each proof names a case that is there', () => {
  const all = casesOf({}).map(titleOf);
  assert.deepEqual(proofs.flatMap(({ names }) => names).filter((name) => !all.includes(name)), []);
});

test('the jobs in CI run each case once between them', () => {
  const parts = JOBS.flatMap(({ run }) => run.match(/text-owner\.mjs --known --part (\S+)$/)?.[1] ?? []);
  assert.ok(parts.length, 'no job fails');
  assert.deepEqual(parts.flatMap((part) => casesOf({ TEXT_OWNER_PART: part }).map(titleOf)).sort(),
    casesOf({}).map(titleOf).sort());
  for (const part of ['3/2', '0/2', '2', 'x'])
    assert.throws(() => casesOf({ TEXT_OWNER_PART: part }), /Say which part/);
});
