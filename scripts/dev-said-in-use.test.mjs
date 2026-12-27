// In Chrome, with real presses and a server that answers late or says no: the bar's place for words. What is in use is
// never covered, what is covered can't be reached, and nothing that stands is buried for good.
import { deepEqual, equal, match, ok } from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { query, until } from '../test-support/look-tab.mjs';
import { freePort } from '../test-support/chrome-env.mjs';
import { NO_TRIES } from '../test-support/own-tries.mjs';
import { ALT, author } from '../test-support/text-owner-author.mjs';
import { findChrome, startTestChrome } from './lib/chrome.mjs';

const article = [{ id: 'h1', type: 'heading', level: 1, heading: 'Lamp notes' },
  ...[1, 2, 3, 4].map(i => ({ id: 'p' + i, type: 'paragraph', text: `The lamp stands here, ${i}.` }))];
const RETRY = query('#retry-save button'), LOAD = query('#load-newer button'), UNDO = query('#undo-reset button');
const ERROR = query('#draft-error'), PAGE = query('#reset-status'), NOTE = query('[data-slot=agility-key-note]');
const toFix = { text: 'The second paragraph is too long.', blocks: [{ id: 'p2', name: 'Paragraph' }] };

for (const width of [1440, 390]) {
  const the = (/** @type {string} */ name, /** @type {(a: any) => Promise<void>} */ run) =>
    test(`${name}, at ${width} px`, { timeout: 90000, skip: !findChrome() }, async t => {
      const port = await freePort();
      ok(await startTestChrome(t, port));
      const a = await author(port, 'page', { width, blocks: article });
      t.after(() => a.close());
      /** Whether it is drawn, and a press would reach it. */
      const seen = (/** @type {string} */ find) => a.evaluate(`(() => { const node = ${find};
        const r = node?.getBoundingClientRect(); if (!r || r.width < 9) return false;
        return node.contains(document.elementFromPoint(r.left + 8, r.top + Math.min(r.height / 2, 10))); })()`);
      const text = (/** @type {string} */ find) => a.evaluate(`${find}.textContent`);
      const write = async (/** @type {string} */ id) => {
        await a.open(id);
        await a.type(' More');
        await a.press('Escape');
        await a.rest();
      };
      const elsewhere = () => a.server.elsewhere((/** @type {any} */ section) => {
        section.blocks[0].heading = 'From another tab';
      });
      const shot = async (/** @type {string} */ step) => {
        const dir = process.env.AGILITY_EVIDENCE_DIR;
        if (!dir) return;
        await mkdir(dir, { recursive: true });
        const { data } = await a.send('Page.captureScreenshot', { format: 'jpeg', quality: 75 });
        await writeFile(join(dir, `said-${step}-${width}.jpg`), Buffer.from(data, 'base64'));
      };
      await run({ ...a, seen, text, write, elsewhere, shot });
    });

  the('Retry save keeps its place and the focus until the save has its answer', async a => {
    await a.write('p1');
    await a.elsewhere();
    await a.reload();
    match(await a.text(PAGE), /^Undo starts over/);
    await a.evaluate(NO_TRIES);
    a.server.answer({ how: 500 });
    await a.write('p2');
    match(await a.text(ERROR), /^Draft not saved/);
    a.server.hold();
    await a.pressOn(RETRY);
    await until(() => a.text(ERROR), said => said === 'Saving…');
    await a.shot('retry-saving');
    deepEqual([await a.seen(ERROR), await a.seen(RETRY)], [true, true], 'while it saves');
    equal(await a.evaluate(`document.activeElement === ${RETRY}`), true, 'the focus stays on it');
    a.server.answer();
    await until(() => a.text(ERROR), said => said === 'Saved.');
    await until(() => a.seen(ERROR), Boolean);
    await a.shot('retry-saved');
    equal(await a.evaluate('document.activeElement === document.body'), false, 'the focus goes on to something');
  });

  the('no button that is covered can be reached', async a => {
    a.server.answer({ change: (/** @type {any} */ draft) => { draft.toFix = toFix; } });
    await a.write('p1');
    const go = query('[data-slot=agility-go-to-fix] [data-slot=button]');
    equal(await a.seen(go), true);
    await a.choose('p3');
    await a.press('ArrowDown', ALT);
    await a.rest();
    await a.evaluate('scrollTo(0, 0)');
    deepEqual([await a.seen(NOTE), await a.seen(go)], [true, false]);
    deepEqual(await a.evaluate(`[...document.querySelectorAll('[data-slot=agility-said] [data-slot=button]')]
      .filter(b => b.checkVisibility({ visibilityProperty: true })).map(b => b.textContent)`), []);
  });

  the('Load the newer version stays in sight while it loads', async a => {
    await a.elsewhere();
    await a.write('p1');
    match(await a.text(ERROR), /changed somewhere else/);
    await a.pressOn(LOAD);
    const yes = query('ui-dialog-close[value=load] button');
    await until(() => a.evaluate(`${yes}?.getClientRects().length > 0`), Boolean);
    a.server.holdLoad();
    await a.pressOn(yes);
    await until(async () => a.server.loadWaits, Boolean);
    await a.shot('loading');
    equal(await a.seen(LOAD), true, 'while it loads');
    a.server.letLoadGo();
    await until(() => a.text(a.block('h1')), said => said === 'From another tab');
    await until(() => a.evaluate("document.activeElement.dataset.blockId ?? ''"), id => id === 'h1');
    equal(await a.seen(LOAD), false);
  });

  the('Undo reset is in reach also when something must be fixed', async a => {
    await a.evaluate(`(() => { const real = window.fetch; window.fetch = async (path, init) => {
      const answer = await real(path, init);
      if (path !== '/api/reset') return answer;
      return Response.json({ ...await answer.json(), toFix: ${JSON.stringify(toFix)} });
    }; })()`);
    await a.reset();
    await until(() => a.text(PAGE), said => /^The page is back to/.test(said));
    match(await a.text(ERROR), /must be fixed/);
    await a.shot('reset-and-to-fix');
    deepEqual([await a.seen(PAGE), await a.seen(UNDO)], [true, true]);
    await a.pressOn(UNDO);
    await until(() => a.text(PAGE), said => /^Reset undone/.test(said));
    equal(await a.seen(PAGE), true);
  });

  the('what must be fixed and an Undo that is not kept are both shown', async a => {
    await a.evaluate("Storage.prototype.setItem = () => { throw new DOMException('no', 'SecurityError'); }; true");
    a.server.answer({ change: (/** @type {any} */ draft) => { draft.toFix = toFix; } });
    await a.write('p1');
    match(await a.text(ERROR), /must be fixed/);
    match(await a.text(PAGE), /Undo can't be kept/);
    await a.shot('two-that-stand');
    deepEqual([await a.seen(ERROR), await a.seen(PAGE)], [true, true]);
  });

  the('an Undo that is not kept is seen after Retry save too', async a => {
    await a.evaluate(NO_TRIES);
    a.server.answer({ how: 500 });
    await a.write('p1');
    await a.evaluate("Storage.prototype.setItem = () => { throw new DOMException('no', 'SecurityError'); }; true");
    a.server.hold();
    await a.pressOn(RETRY);
    a.server.answer();
    await until(() => a.text(PAGE), said => /Undo can't be kept/.test(said));
    await a.rest();
    await a.shot('retry-not-kept');
    equal(await a.seen(PAGE), true);
  });

  the('a picture that was not added is said whole, dot in its name and all', async a => {
    await a.send('Page.setFontSizes', { fontSizes: { standard: 32, fixed: 26 } });
    await a.evaluate(`import('/src/chrome/picture-page.js').then(({ replacedWords }) => {
      ${PAGE}.textContent = replacedWords('harbour-view.jpg'); return true; })`);
    const drawn = () => a.evaluate(`${PAGE}.dataset.said ?? ${PAGE}.textContent`);
    await until(drawn, Boolean);
    await a.react(200);
    match(await drawn(), /^“harbour-view\.jpg” was not added/);
  });

  the('a new page takes away what the bar’s Undo said of the one before', async a => {
    await a.write('p1');
    await a.reload();
    await a.pressOn(a.button('Undo'));
    await a.rest();
    match(await a.text(NOTE), /^Undid: /);
    await a.reset();
    await until(() => a.text(PAGE), said => /^The page is back to/.test(said));
    await a.shot('undid-then-reset');
    deepEqual([await a.text(NOTE), await a.seen(PAGE), await a.seen(UNDO)], ['', true, true]);
  });
}
