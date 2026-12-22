// The page in a real Chrome for what it says of saving, and what that moves. For scripts/dev-save-words-still.test.mjs
// and dev-save-words-press.test.mjs.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { findChrome, startTestChrome } from '../scripts/lib/chrome.mjs';
import { freePort } from './chrome-env.mjs';
import { author } from './text-owner-author.mjs';

const DIR = process.env.AGILITY_EVIDENCE_DIR;
export const options = { skip: !findChrome(), timeout: 120000 };
/** A refusal of an ordinary length. */
export const REASON = 'The second paragraph is longer than this page allows. Make it shorter, or split it in two.';
/** More than the bar keeps room for, at any width. */
export const LONG = Array(6).fill(REASON).join(' ');

/** @param {import('node:test').TestContext} t @param {number} [width] @param {number} [px] the browser's text size
 * @param {string} [scheme] light or dark */
export async function open(t, width = 1440, px = 16, scheme = 'light') {
  const port = await freePort();
  assert.ok(await startTestChrome(t, port), 'the test owns Chrome');
  const a = await author(port, 'page', { width });
  t.after(() => a.close());
  await a.send('Page.setFontSizes', { fontSizes: { standard: px, fixed: Math.round(px * 0.8) } });
  await a.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] });
  await a.reload();
  const shot = async (/** @type {string} */ name) => {
    if (!DIR) return;
    await mkdir(DIR, { recursive: true });
    const { data } = await a.send('Page.captureScreenshot', { format: 'png' });
    await writeFile(join(DIR, `${name}-${width}${px > 16 ? '-200' : ''}-${scheme}.png`), Buffer.from(data, 'base64'));
  };
  const write = async (/** @type {string} */ words) => {
    await a.open('p1');
    await a.type(words);
    await a.press('Escape');
  };
  const top = () => a.evaluate(`${a.block('p2')}.getBoundingClientRect().top`);
  const spot = () => a.evaluate(`(() => { const r = ${a.block('p2')}.getBoundingClientRect();
    return { x: r.left + 5, y: r.top + 5 }; })()`);
  /** A pointer event on the second paragraph, as the browser sends it. @param {[string, number][]} events */
  const pointers = (events) => a.evaluate(`for (const [type, pointerId] of ${JSON.stringify(events)})
    ${a.block('p2')}.dispatchEvent(new PointerEvent(type, { pointerId, bubbles: true, composed: true }))`);
  return { ...a, shot, write, top, spot, pointers };
}
/** @typedef {Awaited<ReturnType<typeof open>>} SavePage */
