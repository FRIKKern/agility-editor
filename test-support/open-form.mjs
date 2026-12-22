// Agility's own page in a real Chrome with the "Edit paragraph" form: its words, its address and its selection.
// For scripts/dev-box-keeps-words.test.mjs and dev-box-way-out.test.mjs.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { findChrome, startTestChrome } from '../scripts/lib/chrome.mjs';
import { freePort } from './chrome-env.mjs';
import { author } from './text-owner-author.mjs';

const DIR = process.env.AGILITY_EVIDENCE_DIR;
export const skip = !findChrome();
export const FORM = '[aria-label="Edit paragraph"][role=group]', EDITOR = `document.querySelector('bp-agility')`;
export const WORDS = `document.querySelector('${FORM} textarea')`, LINK = `document.querySelector('${FORM} input')`;

/** @param {import('node:test').TestContext} t @param {object} [start] */
export async function open(t, start) {
  const port = await freePort();
  assert.ok(await startTestChrome(t, port), 'the test owns Chrome');
  const a = await author(port, 'page', start);
  t.after(() => a.close());
  const shot = async (/** @type {string} */ name) => {
    if (!DIR) return;
    await mkdir(DIR, { recursive: true });
    const { data } = await a.send('Page.captureScreenshot', { format: 'png' });
    await writeFile(join(DIR, `${name}.png`), Buffer.from(data, 'base64'));
  };
  const select = (/** @type {number} */ from, /** @type {number} */ to) =>
    a.evaluate(`${WORDS}.setSelectionRange(${from}, ${to})`);
  const at = () => a.evaluate(`(() => { const box = ${WORDS};
    return [box?.selectionStart, box?.selectionEnd, document.activeElement === box]; })()`);
  const runs = async () => (await a.server.stored()).blocks[1].content?.blocks[0].content;
  return { ...a, shot, select, at, runs };
}
/** @typedef {Awaited<ReturnType<typeof open>>} FormPage */
