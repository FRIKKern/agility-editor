// In Chrome, with real keys and presses, on a phone's and a desk's width, light and dark: Paper after Barkpark has
// refused a save because the page changed elsewhere. The message is in sight, nothing more is sent, and Reopen is the
// way on once nothing of the author's is unsaved.
import { deepEqual, equal, match, ok } from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { freePort } from '../test-support/chrome-env.mjs';
import { author, CTRL, ONE, TITLE, TWO } from '../test-support/text-owner-author.mjs';
import { findChrome, startTestChrome } from './lib/chrome.mjs';

const THEIRS = 'From another tab';
const STATUS = `document.querySelector('#status')`;

for (const width of [390, 1440]) for (const scheme of ['light', 'dark'])
  test(`Paper stops once the page changed elsewhere, at ${width} px, ${scheme}`, {
    skip: !findChrome(), timeout: 120000,
  }, async (t) => {
    const port = await freePort();
    ok(await startTestChrome(t, port));
    const a = await author(port, 'app', { width });
    t.after(() => a.close());
    await a.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] });
    /** Whether the whole message can be seen, wherever the page is scrolled, and nothing makes the page wider. */
    const seen = async (/** @type {string} */ step) => {
      const dir = process.env.AGILITY_EVIDENCE_DIR;
      if (dir) {
        await mkdir(dir, { recursive: true });
        const { data } = await a.send('Page.captureScreenshot', { format: 'jpeg', quality: 75 });
        await writeFile(join(dir, `paper-elsewhere-${step}-${width}-${scheme}.jpg`), Buffer.from(data, 'base64'));
      }
      return a.evaluate(`(() => { const r = ${STATUS}.getBoundingClientRect();
        return [r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth,
          document.documentElement.scrollWidth <= innerWidth]; })()`);
    };
    const write = async (/** @type {string} */ words) => {
      await a.open('p1');
      await a.type(words);
      await a.press('Escape');
      await a.rest();
    };
    await a.server.elsewhere((/** @type {any} */ section) => { section.blocks[0].heading = THEIRS; });
    await write(' Mine.');
    match(await a.said(), /Not saved\. .*\nThis page changed elsewhere.* Copy your words/);
    const sent = a.server.saves;
    await write(' More.');
    await a.pressOn(`document.querySelector('#save')`);
    await a.rest();
    equal(a.server.saves, sent, 'nothing more is sent');
    equal(await a.evaluate(`document.activeElement === ${STATUS}`), true, 'Save goes to the message');
    deepEqual([await seen('refused'), await a.warns()], [[true, true], true]);

    await a.choose('p2');
    for (let i = 0; i < 2; i += 1) await a.press('z', CTRL);
    await a.rest();
    equal(await a.said(), 'Barkpark draft · This page changed elsewhere. Press Reopen to get the newer version.');
    deepEqual([await a.words(), await a.warns(), a.server.saves], [[TITLE, ONE, TWO], false, sent]);
    await a.pressOn(`document.querySelector('#reopen')`);
    await a.rest();
    deepEqual([await a.words(), await a.said()], [[THEIRS, ONE, TWO], 'Barkpark draft · Reopened']);
    deepEqual(await seen('reopened'), [true, true]);
  });
