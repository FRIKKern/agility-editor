import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import check, { sourceColours } from '../scripts/checks/no-colour.mjs';

function run(files) {
  const dir = mkdtempSync(join(tmpdir(), 'no-colour-'));
  try {
    for (const [p, text] of Object.entries(files)) {
      mkdirSync(join(dir, p, '..'), { recursive: true });
      writeFileSync(join(dir, p), text);
    }
    return sourceColours(dir).failures;
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

test('a property name that contains a colour word is not a colour', () => {
  assert.deepEqual(run({ 'src/chrome/layout.css': '.a { white-space: nowrap; }\n' }), []);
});

test('an apostrophe in a comment does not hide a later named colour', () => {
  const failures = run({ 'src/canvas/a.mjs': "// can't\nexport const t = 'red';\n" });
  assert.match(failures.join(), /a named colour \(red\)/);
});

test('a colour word in a comment alone is not flagged', () => {
  assert.deepEqual(run({ 'src/canvas/a.mjs': '// the red outline is a token now\nexport const t = 1;\n' }), []);
});

test('a quote in a regex leaves real strings visible to the named-colour check', () => {
  const probe = 'src/canvas/regex.mjs';
  const source = "const pattern = /[<>\"red]/;\nconst rate = 4 / 2;\n";
  assert.deepEqual(run({ [probe]: source }), []);
  assert.deepEqual(run({ [probe]: source + "const tone = 'crimson';\n" }), [
    `${probe}: a named colour (crimson)`,
  ]);
  assert.deepEqual(run({ [probe]: source + 'const tone = `x ${"crimson"}`;\n' }), [
    `${probe}: a named colour (crimson)`,
  ]);
});

test('the check refuses another renderer root and also reports the inline style in its source', () => {
  const root = fileURLToPath(new URL('../scripts/checks/no-colour/plant/', import.meta.url));
  const { failures } = check.run(root);
  assert.ok(failures.some(reason => reason.includes('renderer root differs')));
  assert.ok(failures.includes('src/canvas/inline.mjs:1: a hex colour'));
});
