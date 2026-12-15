import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { lint } from '../scripts/checks/chrome-elements.mjs';

test('Willow host follows the standalone size and BarkUI budgets', () => {
  const source = readFileSync(new URL('../willow.html', import.meta.url), 'utf8');
  assert.deepEqual(lint(source, 'willow.html'), []);
  assert.ok(Buffer.byteLength(source) <= 12288);
  const lines = source.trimEnd().split('\n');
  assert.ok(lines.length <= 300);
  lines.forEach((line, i) => assert.ok([...line].length <= 120, 'willow.html line ' + (i + 1)));
  const classic = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.match(classic, /<body>[\s\S]*<bp-agility [\s\S]*<script type="module"/);
  assert.equal(source.split('<!-- standalone -->').length, 2);
});
