import { test } from 'node:test';
import assert from 'node:assert/strict';
import { code } from '../scripts/lib/js-code.mjs';
import layers from '../scripts/checks/layers.mjs';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('a blanked block comment keeps its line breaks, so line numbers stay true', () => {
  const text = 'a;\n/* one\ntwo\nthree */\nb;\n';
  assert.equal(code(text).split('\n').length, text.split('\n').length);
  assert.equal(code(text).split('\n')[4], 'b;');
});

test('a spaced literal dynamic import is not flagged, a loose one is, on its true line', () => {
  const dir = mkdtempSync(join(tmpdir(), 'layers-'));
  try {
    mkdirSync(join(dir, 'src/core'), { recursive: true });
    writeFileSync(join(dir, 'src/core/a.mjs'),
      "/* a\nlong\ncomment */\nexport const ok = () => import( '../model/b.mjs' );\n" +
      "export const bad = (x) => import(x);\n");
    const failures = layers.run(dir).failures;
    assert.deepEqual(failures, ['src/core/a.mjs:5: a dynamic import whose module is not a string literal']);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
