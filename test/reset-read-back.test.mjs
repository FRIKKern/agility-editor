// A save may have reached the server before its 500. Only a read of this page settles that.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { HOLDS_WHAT } from '../src/chrome/standalone-save-state.js';
import { pictures } from '../test-support/new-picture.mjs';
import { ownPage } from '../test-support/own-page.mjs';

for (const undo of [false, true]) {
  const action = undo ? 'Undo reset' : 'Reset';
  for (const what of ['confirmed', 'cut', 'failed', 'different', 'written on', 'refused', 'picture', 'newer']) {
    test(`${action} after a failed save: ${what}`, async (t) => {
      const p = await ownPage(t);
      if (undo) {
        await p.write('h1', ' prior');
        await p.s.settle();
        await p.reset();
        await p.s.settle();
      }
      await p.write('h1', ' mine');
      await p.s.answer(what === 'refused' ? 'denied' : what === 'different' ? 'no' : 'reason');
      if (what === 'written on') {
        await p.write('p1', ' later');
        await p.s.answer('denied');
      }
      if (what === 'newer') p.s.theirs('Theirs');
      if (what === 'picture') {
        const page = pictures(t, p), open = page.slow();
        t.after(open);
        ok(await page.drop('p1', undefined, 20));
      }
      const mine = ['Draft mine', 'Another paragraph'];
      const seen = what === 'written on' ? [mine[0], 'Another paragraph later'] : mine;
      const stored = ['different', 'refused'].includes(what) ? ['Draft', mine[1]] : mine;
      for (const cut of what === 'refused' ? [false] : [true, false]) {
        if (undo) {
          ok(await p.press(p.undoButton()));
          await p.say('undo');
        } else await p.reset();
        if (what !== 'refused') {
          equal(p.s.asked.at(-1), 'GET /api/draft');
          equal(p.s.waiting(), 1);
          await p.s.answer(cut ? (what === 'failed' ? 'no' : 'cut') : '');
        }
        if (cut) {
          equal(p.s.waiting(), 0);
          if (what === 'cut' || what === 'failed') break;
          if (what === 'newer') {
            ok(p.line().includes('Draft not saved.'), p.line());
            ok(p.line().includes('[Retry save]'), p.line());
            equal(p.asks(), true);
          }
        } else if (what !== 'newer') {
          equal(p.s.asked.at(-1), undo ? 'PUT /api/draft' : 'POST /api/reset');
          equal(p.s.waiting(), 1);
          await p.s.answer('denied');
        }
      }
      deepEqual(p.words(), seen);
      deepEqual(p.stored(), what === 'newer' ? ['Theirs', mine[1]] : stored);
      equal(p.asks(), what !== 'confirmed');
      if (what === 'newer') {
        ok(p.line().includes('changed somewhere else'), p.line());
        ok(!p.byId('copy-edit').closest('[hidden]'));
        return;
      }
      if (what === 'picture') equal(p.editor[HOLDS_WHAT]().picture, true);
      if (what === 'confirmed') {
        const verb = undo ? 'undo the reset' : 'reset the page';
        const buttons = undo ? '[Retry save] [Undo reset]' : '[Retry save]';
        equal(p.line(), `Could not ${verb}. The page is unchanged. You may not. ${buttons}`);
      } else {
        ok(p.line().includes('Draft not saved.'), p.line());
        ok(p.line().includes('[Retry save]'), p.line());
      }
    });
  }
}
