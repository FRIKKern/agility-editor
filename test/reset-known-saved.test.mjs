// Once a read has shown that the author's very words are stored, the old "Draft not saved" is over: it never comes back
// by itself (src/chrome/standalone-save-state.js). While words may be unsaved, the page says so. Whole, no browser.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { pictures } from '../test-support/new-picture.mjs';
import { ownPage, settled } from '../test-support/own-page.mjs';

const SECOND = 'Another paragraph', MINE = ['Draft mine', SECOND], LATER = ['Draft mine', `${SECOND} later`];
const KEEPS = 'Your edits are still here. Retry save keeps them.', AGAIN = 'Press Undo reset again.';
const NOT_SAVED = 'Draft not saved. Your edits are still here.', TRIES = 'The page also tries again by itself.';
/** A read that is cut off, one that fails, and one that gets no answer. */
const READS = /** @type {const} */ (['cut', 'no', 'before']);

/** The words are stored, and the page is told that the save failed. @param {any} t @param {boolean} undo */
async function open(t, undo) {
  const p = await ownPage(t), { s } = p;
  if (undo) {
    await p.write('h1', ' prior');
    await s.settle();
    await p.reset();
    await s.settle();
  }
  await p.write('h1', ' mine');
  await s.answer('reason');
  const last = undo ? '[Retry save] [Undo reset]' : '[Retry save]';
  const refused = `Could not ${undo ? 'undo the reset' : 'reset the page'}. The page is unchanged. You may not.`;
  return { ...p, last, refused,
    notSent: undo ? 'The reset wasn’t undone. There was no answer.' : 'The page wasn’t reset. There was no answer.',
    way: undo ? AGAIN : KEEPS,
    /** Reset, or Undo reset: how the read and then the change are answered. @param {any[]} answers */
    async act(...answers) {
      if (undo) {
        ok(await p.press(p.undoButton()));
        if (p.question()) await p.say('undo');
      } else await p.reset();
      equal(s.asked.at(-1), 'GET /api/draft');
      for (const how of answers) await s.answer(how);
      equal(s.waiting(), 0);
    },
    /** All that is said with its buttons, the words, what is stored, and whether leaving asks. @param {string} says */
    is(says, asks = false, words = MINE, stored = MINE) {
      deepEqual([p.line(), p.words(), p.stored(), p.asks()], [says, words, stored, asks]);
    },
    /** The read shows the words, and the change is refused. */
    async known() { await this.act('', 'denied'); this.is(`${refused} ${last}`); },
    /** A picture that is still being read. */
    async picture() {
      const page = pictures(t, p), end = page.slow();
      t.after(end);
      ok(await page.drop('p1', undefined, 20));
    },
    /** Words in an open form. */
    async form() {
      p.editor.focusBlock('p1');
      await settled();
      const edit = p.document.querySelector('ui-button[aria-label="Edit paragraph"] [data-slot=button]');
      /** @type {any} */ (edit).click();
      await settled();
      /** @type {any} */ (p.document.querySelector('[aria-label="Edit paragraph"] textarea')).focus();
      await p.type(' OPEN');
    },
  };
}

for (const undo of [false, true]) {
  const name = undo ? 'Undo reset' : 'Reset';
  for (const read of READS) for (const first of [true, false]) {
    test(`${name}: the words are known to be stored, and the next read fails (${read}${first ? ', as the first' : ''})`,
      async (t) => {
        const p = await open(t, undo);
        if (first) await p.act(read);
        await p.known();
        await p.act(read);
        p.is(`${p.notSent} ${p.way} ${p.last}`);
        await p.known();
        ok(await p.press(p.byId('retry-save')));
        await p.s.settle();
        p.is('Saved.');
        equal(p.editor.hasAttribute('draft-unsaved'), false);
      });
  }

  for (const first of [true, false]) test(`${name}: an error from the editor${first ? ', a read cut off first' : ''}`,
    async (t) => {
      const p = await open(t, undo);
      if (first) await p.act('cut');
      await p.known();
      p.editor.dispatchEvent(new CustomEvent('bp-agility:error', { detail: { message: 'Too long.' } }));
      await settled();
      p.is(`${p.refused} Too long. ${p.last}`);
    });

  for (const [how, why] of [['before', 'There was no answer.'], ['reason', 'It went wrong.']]) {
    test(`${name}: the read shows the words, and the change fails (${how}): only that is unclear`, async (t) => {
      const p = await open(t, undo);
      await p.act('', how);
      const stored = how === 'before' ? MINE : [undo ? 'Draft prior' : 'Draft', SECOND];
      p.is(undo ? `It isn’t clear whether the reset was undone. ${why} ${AGAIN} [Undo reset]`
        : `It isn’t clear whether the page was reset. ${why} ${KEEPS} [Retry save]`, true, MINE, stored);
    });
  }

  test(`${name}: what is known to be stored isn’t tried again, and a refused Retry save doesn’t last`, async (t) => {
    // open() schedules the retry. The same clock must start it and cancel it.
    t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
    const p = await open(t, undo);
    await p.known();
    const { length } = p.s.asked;
    t.mock.timers.tick(3600000);
    await settled();
    equal(p.s.asked.length, length);
    p.is(`${p.refused} ${p.last}`);
    ok(await p.press(p.byId('retry-save')));
    await p.s.answer('denied');
    p.is(`${NOT_SAVED} You may not. ${p.last}`);
    await p.act('cut');
    p.is(`${p.notSent} ${p.way} ${p.last}`);
  });

  for (const read of READS) test(`${name}: more is written, its save is refused, and the read fails (${read})`,
    async (t) => {
      const p = await open(t, undo);
      await p.known();
      await p.write('p1', ' later');
      await p.s.answer('denied');
      p.is(`${NOT_SAVED} You may not. [Retry save]`, true, LATER);
      await p.act(read);
      p.is(`${p.notSent} ${NOT_SAVED} You may not. ${p.last}`, true, LATER);
      await p.act('', 'denied'); // It has other words.
      p.is(`${p.refused} ${NOT_SAVED} You may not. ${p.last}`, true, LATER);
    });

  test(`${name}: more is written, nobody knows if it is stored, and then it is known`, async (t) => {
    const p = await open(t, undo);
    await p.known();
    await p.write('p1', ' later');
    await p.s.answer('reason');
    p.is(`${NOT_SAVED} It went wrong. ${TRIES} [Retry save]`, true, LATER, LATER);
    await p.act('cut');
    p.is(`${p.notSent} ${NOT_SAVED} It went wrong. ${p.last}`, true, LATER, LATER);
    await p.act('', 'denied');
    p.is(`${p.refused} ${p.last}`, false, LATER, LATER);
  });

  for (const what of /** @type {const} */ (['picture', 'form'])) {
    const some = what === 'form' ? 'words in an open form' : 'a picture on its way';
    test(`${name}: ${some} when the page is read: the warning stays`, async (t) => {
      const p = await open(t, undo);
      await p[what]();
      await p.act('', 'denied');
      p.is(`${p.refused} ${NOT_SAVED} It went wrong. ${TRIES} ${p.last}`, true);
      await p.act('cut');
      p.is(`${p.notSent} ${NOT_SAVED} It went wrong. ${p.last}`, true);
    });

    test(`${name}: ${some} after that: leaving asks, and Retry save is there`, async (t) => {
      const p = await open(t, undo);
      await p.known();
      await p[what]();
      p.is(`${p.refused} ${p.last}`, true);
      await p.act('cut');
      p.is(`${p.notSent} ${p.way} ${p.last}`, true);
    });
  }

  test(`${name}: more is written, and somebody else has a newer page`, async (t) => {
    const p = await open(t, undo);
    await p.known();
    await p.write('p1', ' later');
    await p.s.answer('denied');
    p.s.theirs('Theirs');
    await p.act('cut');
    p.is(`${p.notSent} ${NOT_SAVED} You may not. ${p.last}`, true, LATER, ['Theirs', SECOND]);
    await p.act('');
    ok(p.line().startsWith('This page changed somewhere else'), p.line());
    ok(!p.byId('copy-edit').closest('[hidden]'));
    deepEqual([p.words(), p.stored(), p.asks()], [LATER, ['Theirs', SECOND], true]);
  });
}
