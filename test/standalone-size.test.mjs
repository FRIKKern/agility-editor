import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

test('standalone files fit their budgets', () => {
  for (const file of ['index.html', 'package.json', 'scripts/dev.mjs', 'scripts/dev.test.mjs',
    'scripts/lib/barkui-serve.mjs', 'src/element/standalone.js', 'src/chrome/standalone-shell.js',
    'src/chrome/standalone-shell.test.mjs']) {
    const source = readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
    const lines = source.replace(/\n$/, '').split('\n');
    assert.ok(Buffer.byteLength(source) <= 12288 && lines.length <= 300, `${file} exceeds its size budget`);
    lines.forEach((line, i) => assert.ok([...line].length <= 120, `${file}:${i + 1} exceeds 120 characters`));
  }
});
