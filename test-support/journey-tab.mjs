// One Chrome tab on a dev server for a keyboard journey (scripts/dev-keyboard-journey.test.mjs), and the evidence
// screenshot it saves when AGILITY_EVIDENCE_DIR is set. Chrome, the tab and the server close in teardown, on a failure
// too.
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { openTab, freePort } from '../src/element/chrome-harness.mjs';
import { startDevServer } from '../scripts/dev.mjs';
import { startTestChrome, stopOwnedChrome } from '../scripts/lib/chrome.mjs';
import { PAINT } from '../scripts/lib/keyboard-journey.mjs';

/** `mouse`: Chrome says it has one, where it otherwise says it has none, as a phone does.
 * @param {import('node:test').TestContext} t @param {{ mouse?: boolean }} [opts] */
export async function journeyTab(t, { mouse } = {}) {
  const port = await freePort();
  const server = await startDevServer(0);
  let pid, tab;
  t.after(async () => {
    try { await tab?.close(); } finally {
      try { await stopOwnedChrome(port, pid); } finally { await server.close(); }
    }
  });
  pid = await startTestChrome(t, port, { mouse });
  tab = await openTab(port);
  return { ...tab, server, port };
}

/** Saves the window as `<name>.png` in AGILITY_EVIDENCE_DIR, once painted; without it, nothing.
 * @param {{ send: (method: string, params?: object) => Promise<any>, evaluate: (code: string) => Promise<any> }} tab
 * @param {string} name */
export async function saveEvidence({ send, evaluate }, name) {
  const dir = process.env.AGILITY_EVIDENCE_DIR;
  if (!dir) return;
  await mkdir(dir, { recursive: true });
  await evaluate(PAINT);
  const { data } = await send('Page.captureScreenshot', { format: 'png' });
  await writeFile(join(dir, `${name}.png`), Buffer.from(data, 'base64'));
}
