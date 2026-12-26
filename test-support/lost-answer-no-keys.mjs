// A save whose answer never came, in an app without `saveKeys` (lost-answer-cases.mjs). It can't be known again, so the
// author hears that the other version may be their own save or somebody else's. What is sent and stored is as before,
// and it is still a conflict to the app.
import assert from 'node:assert/strict';
import { fail, NEVER, open, STORED } from './lost-answer-cases.mjs';

const WHOSE = new RegExp('^Barkpark has another version of this page now\\. It may be a save of your own that got no '
  + 'answer, or somebody else’s\\. Your newest edit isn’t saved\\. Copy your words, then open the page again\\.');
const ELSEWHERE = /^This page changed elsewhere, so your last edit wasn’t saved/;
const page = () => open(undefined, () => ({ saveKeys: false }));

/** @type {Record<string, () => Promise<void>>} */
export const CASES = {
  async 'no keys: it was stored, and the next save is refused: nobody is blamed, each time'() {
    for (const text of ['One', 'Two']) {
      const c = await page();
      await c.lose('One', STORED);
      const before = structuredClone(c.rows);
      c.write(text);
      for (let i = 0; i < 3; i += 1) {
        const error = await c.not('d1 -', WHOSE, 'One');
        assert.deepEqual([error.rev, error.unconfirmed], ['r1', undefined]);
      }
      assert.deepEqual(c.rows, before);
      await c.load();
      c.write('Three');
      await c.saves('r1 -', 'Three');
    }
  },
  async 'no keys: it was never stored: the next save is stored, once'() {
    const c = await page();
    await c.lose('One', NEVER);
    c.write('Two');
    await c.saves('d1 -', 'Two');
    assert.equal(c.rows.draft._rev, 'r1');
  },
  async 'no keys: somebody else has saved since: theirs stands, and it can’t be told whose it is'() {
    for (const how of [STORED, NEVER]) {
      const c = await page();
      await c.lose('One', how);
      c.other('Theirs');
      c.write('Two');
      assert.equal((await c.not('d1 -', WHOSE, 'Theirs')).rev, 'them');
    }
  },
  async 'no keys: stored, but the answer names no version and the page can’t be read: nobody is blamed'() {
    const c = await page();
    await c.lose('One', async (call, run) => {
      if (call.method === 'GET') return fail();
      await run();
      return Response.json({ results: [{ id: 'drafts.story' }] });
    });
    await c.not('d1 -', WHOSE, 'One');
  },
  async 'a conflict is somebody else’s with no lost answer before it, after a load, and after a confirmed save'() {
    for (const saveKeys of [false, true]) {
      const made = () => open(undefined, () => ({ saveKeys })), key = (/** @type {string} */ k) => saveKeys ? k : '-';
      const plain = await made();
      plain.write('One');
      plain.other('Theirs');
      assert.equal((await plain.not(`d1 ${key('A')}`, ELSEWHERE, 'Theirs')).rev, 'them');
      for (const how of [STORED, NEVER]) {
        const c = await made();
        await c.lose('One', how);
        await c.load();
        c.write('Two');
        c.other('Theirs');
        await c.not(`${how === STORED ? 'r1' : 'd1'} ${key('B')}`, ELSEWHERE, 'Theirs');
      }
      const saved = await made();
      await saved.lose('One', NEVER);
      assert.equal((await saved.press()).error, undefined);
      saved.write('Two');
      saved.other('Theirs');
      await saved.not(`r1 ${key('B')}`, ELSEWHERE, 'Theirs');
    }
  },
};
