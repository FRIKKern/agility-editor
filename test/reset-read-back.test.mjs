// A save may have reached the server before its 500. Only a read of this page settles that.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { ownPage } from '../test-support/own-page.mjs';

for (const undo of [false, true]) {
  const action = undo ? 'Undo reset' : 'Reset';
  for (const what of undo ? ['confirmed', 'newer'] : ['confirmed', 'different', 'written on', 'newer']) {
    test(`${action} after a failed save: ${what}`, async (t) => {
      const p = await ownPage(t);
      if (undo) {
        await p.write('h1', ' prior');
        await p.s.settle();
        await p.reset();
        await p.s.settle();
      }
      await p.write('h1', ' mine');
      await p.s.answer(what === 'different' ? 'no' : 'reason');
      if (what === 'written on') {
        await p.write('p1', ' later');
        await p.s.answer('denied');
      }
      if (what === 'newer') p.s.theirs('Theirs');
      const mine = ['Draft mine', 'Another paragraph'];
      const seen = what === 'written on' ? [mine[0], 'Another paragraph later'] : mine;
      const stored = what === 'different' ? ['Draft', mine[1]] : mine;
      for (const cut of [true, false]) {
        if (undo) {
          ok(await p.press(p.undoButton()));
          await p.say('undo');
        } else await p.reset();
        equal(p.s.asked.at(-1), 'GET /api/draft');
        equal(p.s.waiting(), 1);
        await p.s.answer(cut ? 'cut' : '');
        if (cut) {
          equal(p.s.waiting(), 0);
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
