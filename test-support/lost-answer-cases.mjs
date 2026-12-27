// What can become of a save whose answer never came, and what the author's next save then does. Each case is a
// function, so that a small script can run one against a broken product too.
// test/draft-lost-answer.test.mjs runs them all.
import assert from 'node:assert/strict';
import { barkparkDraft } from '../src/chrome/barkpark-draft.js';
import { barkpark, fullPage } from './barkpark-rows.mjs';

/** @typedef {(call: any, run: () => Promise<Response>) => Promise<Response>} Answer */
export const fail = () => { throw new TypeError('Failed to fetch'); };
const status = (/** @type {number} */ code, body = {}, headers = {}) => Response.json(body, { status: code, headers });
const post = (/** @type {Answer} */ answer) => /** @type {Answer} */ (
  (call, run) => call.method === 'POST' ? answer(call, run) : run());
/** Stored, and then the answer is lost. */ export const STORED = post(async (_, run) => {
  await run();
  return fail();
});
/** The save never gets there. */ export const NEVER = post(async () => fail());
const NEWER = /^Your last save is in Barkpark, but what you changed after it isn’t saved yet\. Save again/;
const ELSEWHERE = /changed elsewhere/;

/** @param {Parameters<typeof barkpark>[0]} [rows] @param {(options: any) => object} [settings] what the host has set
 * in another way */
export async function open(rows, settings = () => ({})) {
  const start = fullPage();
  const server = barkpark(rows ?? { published: null, draft: { ...start, _id: 'drafts.story', _rev: 'd1' } });
  const store = barkparkDraft({ ...server.options, ...settings(server.options) }), { hooks, log } = server;
  /** @type {any} */ let page = await store.load();
  /** @type {string[]} */ const keys = [];
  const first = page.section.blocks[1].text, words = () => server.rows.draft?.sections[0].blocks[1].text;
  const write = (/** @type {string} */ text) => { page = structuredClone(page); page.section.blocks[1].text = text; };
  /** One press on Save: what was asked of Barkpark, each save with the version it named and its key, and the end.
   * @param {AbortSignal} [signal] */
  async function press(signal) {
    const from = log.length;
    /** @type {any} */ let error, saved;
    try {
      page = saved = { ...page, ...await store.save(structuredClone(page), signal) };
    } catch (caught) { error = caught; }
    const asked = log.slice(from).map(({ method, patch, key }) => {
      if (method === 'GET') return 'read';
      if (key && !keys.includes(key)) keys.push(key);
      return `${patch.ifRevisionID} ${key ? 'ABCDEFG'[keys.indexOf(key)] : '-'}`;
    }).join(', ');
    return { asked, error, saved };
  }
  return { server, store, hooks, log, rows: server.rows, first, words, write, press, keys,
    get page() { return page; }, change(/** @type {(section: any) => void} */ edit) {
      page = structuredClone(page);
      edit(page.section);
    },
    async load() { page = await store.load(); },
    /** The author writes this, and the save has this answer. @param {string} text @param {Answer} answer */
    async lose(text, answer) {
      write(text);
      hooks.answer = answer;
      const { error } = await press();
      hooks.answer = null;
      assert.equal(error.unconfirmed, true, error.message);
    },
    /** Somebody else saves. @param {string} text */
    other(text) {
      server.rows.draft.sections[0].blocks[1].text = text;
      server.rows.draft._rev = 'them';
    },
    /** The next save asks this, and is saved. @param {string} asked @param {string} text */
    async saves(asked, text) {
      const { asked: got, error } = await press();
      assert.deepEqual([got, error?.message, words()], [asked, undefined, text]);
      assert.equal(page.rev, server.rows.draft._rev);
    },
    /** The next save asks this and isn't saved, and the author hears this. @param {string} asked @param {RegExp} says
     * @param {string | undefined} text what the draft holds */
    async not(asked, says, text) {
      const { asked: got, error, saved } = await press();
      assert.deepEqual([got, saved, words()], [asked, undefined, text]);
      assert.match(error.message, says);
      assert.equal(error.name === 'DraftConflict',
        /changed elsewhere|differs from your edit|words, then open the page again/.test(error.message));
      return error;
    },
    /** The lost save turns out to be stored, and what was changed after it is saved by the next press.
     * @param {string} asked @param {string} old @param {string} then @param {string} text */
    async newer(asked, old, then, text) {
      await this.not(asked, NEWER, old);
      await this.saves(then, text);
    } };
}

/** @type {Record<string, () => Promise<void>>} */
export const CASES = {
  async 'stored, and saved again: known by its key, and nothing is stored twice'() {
    const c = await open();
    await c.lose('One', STORED);
    const before = structuredClone(c.rows);
    await c.saves('d1 A, read', 'One');
    assert.deepEqual(c.rows, before);
    const [sent, again] = c.server.posts();
    assert.deepEqual([again.body, again.key], [sent.body, sent.key]);
    c.write('Two');
    await c.saves('r1 B', 'Two');
  },
  async 'stored, and the author writes on or takes it back: the next press saves that'() {
    for (const text of ['Two', '']) {
      const c = await open();
      await c.lose('One', STORED);
      c.write(text || c.first);
      await c.newer('d1 A, read', 'One', 'r1 B', text || c.first);
    }
  },
  async 'never stored: the save that is sent again is the one that saves'() {
    for (const text of ['One', 'Two']) {
      const c = await open();
      await c.lose('One', NEVER);
      c.write(text);
      if (text === 'One') await c.saves('d1 A, read', 'One');
      else await c.newer('d1 A, read', 'One', 'r1 B', 'Two');
    }
  },
  async 'a letter, another block, or a field nobody sees was changed after it: that is not called saved'() {
    for (const edit of /** @type {((section: any) => void)[]} */ ([(s) => { s.blocks[1].text = 'Ond'; },
      (s) => { s.blocks[0].heading = 'Another title'; }, (s) => { s.acme.keep.push(4); }])) {
      const c = await open();
      await c.lose('One', STORED);
      c.change(edit);
      await c.not('d1 A, read', NEWER, 'One');
      assert.equal((await c.press()).error, undefined);
      assert.deepEqual(c.rows.draft.sections[0].blocks[1].text, c.page.section.blocks[1].text);
      assert.equal(c.rows.draft.sections[0].blocks[0].heading, c.page.section.blocks[0].heading);
      assert.deepEqual(c.rows.draft.sections[0].acme, c.page.section.acme);
    }
  },
  async 'a copy that was held up comes after everything: it changes nothing'() {
    for (const now of ['Two', '']) {
      const c = await open();
      /** @type {any} */ let late;
      await c.lose('One', post(async (_, run) => { late = run; return fail(); }));
      // Back at what the page holds: "Saved" would be untrue, for the copy can still land.
      c.write(now || c.first);
      await c.newer('d1 A, read', 'One', 'r1 B', now || c.first);
      await late();
      assert.equal(c.words(), now || c.first);
    }
  },
  async 'somebody else has saved since, also with the same words: theirs stands'() {
    for (const how of [STORED, NEVER]) for (const theirs of ['Theirs', 'One', 'Two']) {
      const c = await open();
      await c.lose('One', how);
      c.other(theirs);
      if (theirs === 'Two') c.write('Two');
      const asked = how === STORED ? 'd1 A, read' : 'd1 A';
      assert.equal((await c.not(asked, ELSEWHERE, theirs)).rev, 'them');
      await c.not('d1 B', ELSEWHERE, theirs);
      await c.load();
      c.write('Three');
      await c.saves('them C', 'Three');
    }
  },
  async 'somebody else saves after the author has heard: theirs stands'() {
    const c = await open();
    await c.lose('One', STORED);
    c.write('Two');
    await c.not('d1 A, read', NEWER, 'One');
    c.other('One');
    await c.not('r1 B', ELSEWHERE, 'One');
  },
  async 'no answer again and again: nobody is blamed, and after three tries the page is sent as it is now'() {
    const c = await open();
    await c.lose('One', NEVER);
    c.write('Two');
    c.hooks.answer = NEVER;
    for (let i = 0; i < 4; i += 1) {
      const says = i < 2 ? /^Could not reach Barkpark/ : /still hasn’t said.*copy your words/;
      const error = await c.not(i < 3 ? 'd1 A' : 'd1 B', says, c.first);
      assert.equal(error.unconfirmed, true);
    }
    c.hooks.answer = null;
    await c.saves('d1 B, read', 'Two');
  },
  async 'lost once more, for the newer version: known again'() {
    const c = await open();
    await c.lose('One', STORED);
    c.write('Two');
    await c.not('d1 A, read', NEWER, 'One');
    await c.lose('Two', STORED);
    await c.saves('r1 B, read', 'Two');
  },
  async 'the first is still running, or the repeat is stopped before Barkpark looks at the key: it is asked again'() {
    const busy = { error: { code: 'idempotency_key_in_use' } };
    for (const [answer, says] of /** @type {[() => Response, RegExp][]} */ ([
      [() => status(409, busy), /still working on your last save/], [() => status(401), /not authorized/],
      [() => status(403), /not authorized/], [() => status(408), /refused the request/],
      [() => status(429, {}, { 'retry-after': '40' }), /in 40 seconds/], [() => status(503), /had a problem/],
      [() => new Response('<html>'), /couldn’t be read/], [fail, /Could not reach/]])) {
      const c = await open();
      await c.lose('One', STORED);
      c.hooks.repeat = answer;
      assert.equal((await c.not('d1 A', says, 'One')).unconfirmed, true);
      c.hooks.repeat = null;
      await c.saves('d1 A, read', 'One');
    }
  },
  async 'stored, and then Barkpark had a fault: the page tells at once, but not later'() {
    const fault = () => status(500, {}, { 'idempotency-committed': 'true' });
    const c = await open();
    c.write('One');
    c.hooks.answer = post(async (_, run) => { await run(); return fault(); });
    await c.saves('d1 A, read', 'One');
    await c.lose('Two', STORED);
    c.hooks.repeat = fault;
    await c.not('r1 B', ELSEWHERE, 'Two');
  },
  async 'the repeat is answered without a version: the same words prove nothing'() {
    const c = await open();
    await c.lose('One', STORED);
    c.hooks.repeat = () => status(200, { results: [{ id: 'drafts.story' }] });
    await c.not('d1 A', ELSEWHERE, 'One');
  },
  async 'the page can’t be read after it: nobody is blamed, and the next press asks again'() {
    for (const [answer, says] of /** @type {[() => Response, RegExp][]} */ ([[fail, /Could not reach/],
      [() => status(503), /had a problem/], [() => status(403), /not authorized to open/]])) {
      const c = await open();
      await c.lose('One', STORED);
      c.hooks.answer = async () => answer();
      assert.equal((await c.not('d1 A, read', says, 'One')).unconfirmed, true);
      c.hooks.answer = null;
      await c.saves('d1 A, read', 'One');
    }
  },
};
