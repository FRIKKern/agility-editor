// A lost save that gets no answer, however often it is sent (lost-answer-cases.mjs): a page with a picture that is
// too big for the line and the app's time limit, or one the server always fails on. After three tries the page is
// sent as it is by then, for the same version. The lost one may still arrive: after the new one, before it, or never.
import assert from 'node:assert/strict';
import { fullPage } from './barkpark-rows.mjs';
import { fail, NEVER, open, STORED } from './lost-answer-cases.mjs';

const STOPPED = /^The save was stopped before Barkpark answered, so your newest edit may not be saved\. Save again/;
const COPY = /still hasn’t said.*copy your words, then try again/, FAULT = /^Barkpark had a problem/;
const SECOND = /^Your last save is in Barkpark, but/, ELSEWHERE = /changed elsewhere/;
const WHOSE = /^Barkpark has another version of this page now\. It may be a save of your own.*Save again to find out/;
const OPEN_AGAIN = /^Barkpark has another version of this page now.*Copy your words, then open the page again/;

/** A page whose saves with a picture meet the time limit, or the server's fault, each time. `keep` gets the first of
 * them, which may arrive later.
 * @param {'limit' | 'fault'} how @param {(run: () => Promise<Response>) => any} [keep] */
async function slow(how, keep = () => {}) {
  const c = await open();
  /** @type {AbortController} */ let limit;
  let first = true;
  const answer = async (/** @type {any} */ call, /** @type {any} */ run) => {
    if (call.method === 'GET' || !call.patch.set['sections'][0].acme.picture) return run();
    if (first) await keep(run);
    first = false;
    if (how === 'fault') return Response.json({}, { status: 504 });
    limit.abort(new DOMException('The operation timed out.', 'TimeoutError'));
    return new Promise(() => {});
  };
  c.hooks.answer = c.hooks.repeat = answer;
  return Object.assign(c, {
    /** One press with a limit of its own. @param {string} asked @param {RegExp} [says] nothing: it is saved */
    async limited(asked, says) {
      limit = new AbortController();
      const { asked: got, error } = await c.press(limit.signal);
      assert.equal(got, asked);
      if (says) assert.match(error.message, says); else assert.equal(error, undefined);
      return error;
    },
    /** The picture is put in and doesn't get through, is taken out, and the three tries are in vain. */
    async tired() {
      c.write('One');
      c.change((section) => { section.acme.picture = 'big'; });
      const says = how === 'limit' ? STOPPED : FAULT;
      assert.equal((await this.limited('d1 A', says)).unconfirmed, true);
      c.change((section) => { delete section.acme.picture; });
      for (const now of [says, says, COPY]) assert.equal((await this.limited('d1 A', now)).unconfirmed, true);
    } });
}
/** The new save is on its way when this happens. @param {any} c @param {() => any} happens */
function meanwhile(c, happens) {
  const { answer } = c.hooks;
  c.hooks.answer = async (/** @type {any} */ call, /** @type {any} */ run) => {
    if (call.method === 'POST') {
      c.hooks.answer = answer;
      await happens();
    }
    return answer(call, run);
  };
}

/** @type {Record<string, () => Promise<void>>} */
export const CASES = {
  async 'a picture is too big for the time limit, or the server fails on it: without it, the page is saved'() {
    for (const how of /** @type {const} */ (['limit', 'fault'])) {
      const c = await slow(how);
      await c.tired();
      await c.limited('d1 B');
      assert.deepEqual([c.words(), c.rows.draft.sections[0].acme.picture], ['One', undefined]);
      c.write('Two');
      await c.saves('r1 C', 'Two');
    }
  },
  async 'the picture stays in: the same save is sent each time, and the author is told to copy the words'() {
    const c = await slow('limit');
    await c.tired();
    c.change((section) => { section.acme.picture = 'big'; });
    for (let i = 0; i < 3; i += 1) await c.limited('d1 A', COPY);
  },
  async 'the lost save arrives after the new one: it changes nothing, and the next save goes on'() {
    /** @type {any} */ let late;
    const c = await slow('limit', (run) => { late = run; });
    await c.tired();
    await c.limited('d1 B');
    const before = structuredClone(c.rows);
    assert.equal((await late()).status, 412);
    assert.deepEqual(c.rows, before);
    c.write('Two');
    await c.saves('r1 C', 'Two');
  },
  async 'the lost save arrives right before the new one: nobody is blamed, and it is known by its key'() {
    /** @type {any} */ let late;
    const c = await slow('limit', (run) => { late = run; });
    await c.tired();
    meanwhile(c, () => late());
    const error = await c.limited('d1 B', WHOSE);
    assert.deepEqual([error.name, error.unconfirmed, error.rev], ['Error', true, 'r1']);
    c.hooks.repeat = null; // The line is better now.
    await c.limited('d1 A, read', SECOND);
    assert.equal(c.rows.draft.sections[0].acme.picture, 'big');
    await c.saves('r1 C', 'One');
    assert.equal(c.rows.draft.sections[0].acme.picture, undefined);
  },
  async 'it was stored, and can’t be asked for: nothing is written over, and the author hears the way on each time'() {
    const c = await slow('limit', (run) => run());
    await c.tired();
    const before = structuredClone(c.rows);
    for (const asked of ['d1 B', 'd1 A', 'd1 A', 'd1 A', 'd1 C', 'd1 A']) {
      const error = await c.limited(asked, WHOSE);
      assert.deepEqual([error.unconfirmed, error.rev], [true, 'r1']);
      assert.deepEqual(c.rows, before);
    }
    await c.load();
    c.write('Two');
    c.change((section) => { delete section.acme.picture; });
    await c.saves('r1 D', 'Two');
  },
  async 'somebody else saves before the new one: theirs stands, and the author is told as soon as that is sure'() {
    for (const landed of [true, false]) for (const theirs of ['Theirs', 'One']) {
      const c = await slow('limit', (run) => landed && run());
      await c.tired();
      c.other(theirs);
      const before = structuredClone(c.rows);
      await c.limited('d1 B', WHOSE);
      c.hooks.answer = c.hooks.repeat = null;
      assert.equal((await c.not(landed ? 'd1 A, read' : 'd1 A', ELSEWHERE, theirs)).rev, 'them');
      await c.not('d1 C', ELSEWHERE, theirs);
      assert.deepEqual(c.rows, before);
    }
  },
  async 'the new one gets no answer either: each of them can be the one that was stored'() {
    for (const stored of ['One', 'Two', 'none']) {
      const c = await open(), how = (/** @type {string} */ text) => stored === text ? STORED : NEVER;
      await c.lose('One', how('One'));
      c.write('Two');
      c.hooks.answer = NEVER;
      c.hooks.repeat = async () => fail();
      for (let i = 0; i < 3; i += 1) await c.press();
      c.hooks.answer = how('Two');
      await c.not('d1 B', COPY, stored === 'none' ? c.first : stored);
      c.hooks.answer = c.hooks.repeat = null;
      if (stored === 'One') {
        await c.not('d1 B', WHOSE, 'One');
        await c.newer('d1 A, read', 'One', 'r1 C', 'Two');
      } else await c.saves('d1 B, read', 'Two');
    }
  },
  async 'two of them without an answer: they are asked for in turn'() {
    const c = await open();
    await c.lose('One', STORED);
    c.hooks.repeat = async () => fail();
    c.hooks.answer = NEVER;
    c.write('Two');
    for (let i = 0; i < 7; i += 1) await c.press();
    c.hooks.answer = c.hooks.repeat = null;
    c.write('Three');
    await c.not('d1 C', WHOSE, 'One');
    await c.newer('d1 A, read', 'One', 'r1 D', 'Three');
  },
  async 'more saves without an answer than are kept: nobody is blamed, and the way on is to open the page again'() {
    const c = await open();
    await c.lose('Words 0', STORED);
    c.hooks.repeat = async () => fail();
    c.hooks.answer = NEVER;
    for (let i = 1; i < 24; i += 1) {
      c.write(`Words ${i}`);
      assert.equal((await c.press()).error.unconfirmed, true);
    }
    c.hooks.answer = c.hooks.repeat = null;
    /** @type {any} */ let error;
    for (let i = 0; i < 8 && error?.name !== 'DraftConflict'; i += 1) {
      ({ error } = await c.press());
      assert.match(error.message, error.name === 'DraftConflict' ? OPEN_AGAIN : WHOSE);
    }
    assert.equal(error.name, 'DraftConflict');
    assert.match((await c.press()).error.message, OPEN_AGAIN);
    assert.equal(c.words(), 'Words 0');
  },
  async 'signed out after a lost answer: the author is told to sign in, however often'() {
    const c = await open();
    await c.lose('One', STORED);
    c.hooks.repeat = async () => Response.json({}, { status: 401 });
    for (let i = 0; i < 5; i += 1) await c.not('d1 A', /Sign in again/, 'One');
    c.hooks.repeat = null;
    await c.saves('d1 A, read', 'One');
  },
  async 'a second lost answer, and the author writes on: the version is followed all the way'() {
    const c = await open();
    await c.lose('One', STORED);
    c.write('Two');
    await c.not('d1 A, read', SECOND, 'One');
    await c.lose('Two', STORED);
    c.write('Three');
    await c.newer('r1 B, read', 'Two', 'r2 C', 'Three');
  },
  async 'the last save is known, and then the page is published: the next press goes on in a new draft'() {
    const c = await open();
    await c.lose('One', STORED);
    c.write('Two');
    await c.not('d1 A, read', SECOND, 'One');
    c.rows.published = { ...c.rows.draft, _id: 'story', _rev: 'p2' };
    c.rows.draft = null;
    assert.equal((await c.not('r1 B, read', /Save again to go on in a new draft/, undefined)).hear, true);
    assert.equal((await c.press()).error, undefined);
    assert.equal(c.words(), 'Two');
  },
  async 'the save after a lost first save has no key, and works as without them'() {
    const c = await open({ published: fullPage() });
    c.write('One');
    c.hooks.answer = async (/** @type {any} */ call, /** @type {any} */ run) =>
      call.method === 'POST' && !call.dry ? STORED(call, run) : run();
    assert.equal((await c.press()).error.unconfirmed, true);
    c.hooks.answer = null;
    c.write('Two');
    const { asked, error } = await c.press();
    assert.deepEqual([asked, error, c.words()], ['read, r2 -', undefined, 'Two']);
    c.write('Three');
    await c.saves('r3 A', 'Three');
  },
};
