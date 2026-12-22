// The text-owner cases, each a test of its own, in a real Chrome. scripts/text-owner.mjs runs this file and counts.
import assert from 'node:assert/strict';
import { appendFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { freePort } from '../test-support/chrome-env.mjs';
import { author, Refused } from '../test-support/text-owner-author.mjs';
import { dealt, titleOf } from '../test-support/text-owner-cases.mjs';
import { paperEditorFile } from '../test-support/paper-editor.mjs';
import { startTestChrome } from './lib/chrome.mjs';

/** @typedef {import('../test-support/text-owner-cases.mjs').Case} Case */
/** One line for the case: printed, and kept in TEXT_OWNER_OUT. @param {import('node:test').TestContext} t
 * @param {object} row */
function report(t, row) {
  const line = JSON.stringify(row), out = process.env.TEXT_OWNER_OUT;
  t.diagnostic(`TEXT-OWNER ${line}`);
  if (!out) return;
  mkdirSync(out, { recursive: true });
  appendFileSync(join(out, 'lines.jsonl'), `${line}\n`);
}

/** @param {number} port @param {Case} each @param {AbortSignal} signal */
async function found(port, each, signal) {
  /** @type {import('../test-support/text-owner-author.mjs').Author | undefined} */ let a;
  try {
    a = await author(port, each.at, each.start);
    signal.throwIfAborted();
    return await each.run(a);
  } catch (error) {
    if (error instanceof Refused) return { why: [error.message] };
    // The case never got to its question. It is never a known fault.
    return { why: [`stopped: ${String(error?.message ?? error).split('\n')[0]}`] };
  } finally { await a?.close(); }
}

// Agility's own page serves the shared editor when this names its file (lib/paper-editor.mjs).
if (process.env.TEXT_OWNER_BOX === 'rich') process.env.AGILITY_PAPER_EDITOR = await paperEditorFile();
const parts = dealt(4);
assert.ok(parts.length, 'there are cases to run');
describe('who owns the words', { concurrency: parts.length }, () => {
  for (const [i, part] of parts.entries()) test(`part ${i + 1}`, { timeout: 840000 }, async (t) => {
    const port = await freePort();
    assert.ok(await startTestChrome(t, port), 'the test owns Chrome');
    for (const each of part) await t.test(titleOf(each), { timeout: 120000 }, async (s) => {
      const { why, ...saw } = await found(port, each, s.signal), passed = !why.length;
      report(s, { case: each.name, at: each.at, passed, why, ...!passed && { saw } });
      assert.ok(passed, why.join(', '));
    });
  });
});
