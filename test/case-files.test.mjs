import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { runCaseFiles } from '../scripts/lib/case-files.mjs';

async function cases(files, fn) {
  const dir = mkdtempSync(join(tmpdir(), 'cases-'));
  try {
    mkdirSync(join(dir, 's'));
    for (const [n, body] of Object.entries(files)) writeFileSync(join(dir, 's', n), body);
    return await fn(pathToFileURL(dir + '/'));
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

test('case files run in name order and get the helpers', () => cases({
  'b.mjs': 'export default (h) => h.seen.push("b");',
  'a.mjs': 'export default (h) => h.seen.push("a");',
  'note.txt': 'not a case',
}, async (base) => {
  const h = { seen: [] };
  assert.equal(await runCaseFiles('s', h, base), 2);
  assert.deepEqual(h.seen, ['a', 'b']);
}));

test('a case file without a default function stops the suite', () =>
  cases({ 'a.mjs': 'export const x = 1;' }, async (base) => {
    await assert.rejects(runCaseFiles('s', {}, base), /default export is not a function/);
  }));

test('a missing suite runs nothing', async () => {
  assert.equal(await runCaseFiles('no-such-suite', {}), 0);
});
