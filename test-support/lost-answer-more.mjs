// More of what can become of a save whose answer never came (lost-answer-cases.mjs): the page is published or deleted,
// Barkpark or the host doesn't know the key, and the saves that have none.
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { paperHandler } from '../examples/paper-consumer/server.mjs';
import { barkparkDraft } from '../src/chrome/barkpark-draft.js';
import { fullPage } from './barkpark-rows.mjs';
import { NEVER, open, STORED } from './lost-answer-cases.mjs';

const ELSEWHERE = /changed elsewhere/, NEW_DRAFT = /or its draft was removed.*Save again to go on in a new draft/;
const SECOND = /^Your last save is in Barkpark, but/, WHOSE = /^Barkpark has another version .* or somebody else’s/;
const refuse = (/** @type {number} */ status, body = {}) => async () => Response.json(body, { status });
/** A draft on top of the page it was made from. */
const both = () => ({ published: fullPage(), draft: { ...fullPage(), _id: 'drafts.story', _rev: 'd1' } });

/** @type {Record<string, () => Promise<void>>} */
export const CASES = {
  async 'the draft was deleted after it: the author is told, and the next press makes a new draft'() {
    for (const [how, asked] of /** @type {const} */ ([[STORED, 'd1 A, read, read'], [NEVER, 'd1 A, read']])) {
      const c = await open(both()), before = structuredClone(c.rows.published);
      await c.lose('One', how);
      c.rows.draft = null;
      c.write('Two');
      assert.equal((await c.not(asked, NEW_DRAFT, undefined)).hear, true);
      const { error } = await c.press();
      assert.deepEqual([error, c.words()], [undefined, 'Two']);
      assert.deepEqual(c.rows.published, before);
    }
  },
  async 'deleted, and somebody has made a new draft, also with the same words: theirs stands'() {
    for (const how of [STORED, NEVER]) for (const theirs of ['One', 'Two', 'Theirs']) {
      const c = await open(both());
      await c.lose('One', how);
      c.other(theirs);
      c.write('Two');
      await c.not(how === STORED ? 'd1 A, read' : 'd1 A', ELSEWHERE, theirs);
      await c.not('d1 B', ELSEWHERE, theirs);
    }
  },
  async 'published after it: the public page is never taken for the draft, whatever its version is'() {
    for (const rev of ['p2', 'r1']) {
      const c = await open(both());
      await c.lose('One', STORED);
      c.rows.published = { ...c.rows.draft, _id: 'story', _rev: rev };
      c.rows.draft = null;
      const before = structuredClone(c.rows);
      await c.not('d1 A, read, read', ELSEWHERE, undefined);
      assert.deepEqual(c.rows, before);
    }
  },
  async 'the page is gone, or can’t be opened: said plainly'() {
    const c = await open();
    await c.lose('One', STORED);
    c.rows.draft = null;
    await c.not('d1 A, read, read', /isn’t in Barkpark any more/, undefined);
  },
  async 'Barkpark has forgotten the key, or the host takes the header away: nothing is written over'() {
    // A host that passes requests on, and leaves out the headers it doesn't know.
    const without = ({ request }) => ({ request: (/** @type {any} */ url, /** @type {any} */ init) =>
      request(url, { ...init, headers: { ...init.headers, 'Idempotency-Key': '' } }) });
    for (const host of [without, undefined]) for (const how of [STORED, NEVER]) {
      const c = await open(undefined, host), key = host ? ['-', '-'] : ['A', 'B'];
      await c.lose('One', how);
      c.server.kept.clear();
      // It names a version the page has left. So the author is told once too often, as without keys.
      if (how === STORED) await c.not(`d1 ${key[0]}`, ELSEWHERE, 'One');
      else await c.saves(`d1 ${key[0]}, read`, 'One');
      assert.equal(c.rows.draft._rev, 'r1');
      if (how === STORED) await c.not(`d1 ${key[1]}`, ELSEWHERE, 'One');
    }
  },
  async 'a host that hasn’t asked for keys: no header is sent, and a save is as it was'() {
    for (const saveKeys of [undefined, false]) {
      /** @type {string[][]} */ const headers = [];
      const c = await open(both(), ({ request }) => ({ saveKeys, request: (/** @type {any} */ url,
        /** @type {any} */ init) => { headers.push(Object.keys(init.headers)); return request(url, init); } }));
      c.write('One');
      await c.saves('d1 -', 'One');
      await c.lose('Two', NEVER);
      c.write('Three');
      await c.saves('r1 -', 'Three');
      await c.lose('Four', STORED);
      await c.not('r2 -', WHOSE, 'Four');
      assert.deepEqual([...new Set(headers.flat())], ['Authorization', 'Content-Type']);
    }
  },
  async 'each new save has a key of its own, also where there is no crypto.randomUUID'() {
    const { randomUUID } = crypto;
    Object.defineProperty(crypto, 'randomUUID', { value: undefined, configurable: true });
    try {
      const c = await open();
      for (const [i, text] of ['One', 'Two', 'Three'].entries()) {
        c.write(text);
        await c.saves(`${['d1', 'r1', 'r2'][i]} ${'ABC'[i]}`, text);
      }
      for (const key of c.keys) assert.match(key, /^[0-9a-f]{32}$/);
    } finally { Object.defineProperty(crypto, 'randomUUID', { value: randomUUID, configurable: true }); }
  },
  async 'an answer that came is never asked for again, also a no'() {
    for (const [answer, says] of /** @type {[any, RegExp][]} */ ([
      [refuse(422), /rejected this page/], [refuse(413), /too big/], [refuse(429), /too many saves/],
      [refuse(401), /not authorized/], [refuse(409, { error: { code: 'halted' } }), ELSEWHERE]])) {
      const c = await open();
      c.write('One');
      c.hooks.answer = answer;
      await c.not('d1 A', says, c.first);
      c.hooks.answer = null;
      await c.saves('d1 B', 'One');
    }
  },
  async 'a no to the repeat is an answer too: the next press is a new save'() {
    for (const [answer, says] of /** @type {[any, RegExp][]} */ ([[refuse(422), /rejected this page/],
      [refuse(413), /too big/], [refuse(409, { error: { code: 'halted' } }), ELSEWHERE]])) {
      const c = await open();
      await c.lose('One', NEVER);
      c.hooks.answer = answer;
      await c.not('d1 A', says, c.first);
      c.hooks.answer = null;
      c.write('Two');
      await c.saves('d1 B', 'Two');
    }
  },
  async 'opened again: what was sent before is given up, and what comes late of it is a version like any other'() {
    const c = await open();
    /** @type {any} */ let late;
    await c.lose('One', async (call, run) => { late = run; return NEVER(call, run); });
    await c.load();
    await late();
    c.write('Two');
    await c.not('d1 B', ELSEWHERE, 'One');
  },
  async 'an answer without a version to a new save: the page is read at once, as before'() {
    const c = await open(), unnamed = (/** @type {string} */ then) => async (/** @type {any} */ call,
      /** @type {any} */ run) => {
      if (call.method === 'GET') return run();
      await run();
      if (then) c.other(then);
      return Response.json({ results: [{ id: 'drafts.story' }] });
    };
    c.write('One');
    c.hooks.answer = unnamed('');
    await c.saves('d1 A, read', 'One');
    c.write('Two');
    c.hooks.answer = unnamed('Theirs');
    await c.not('r1 B, read', /differs from your edit/, 'Theirs');
  },
  async '`liveEdit` is turned on after it: nothing becomes public, and the first save of a page has no key'() {
    const c = await open(both()), before = structuredClone(c.rows.published);
    await c.lose('One', STORED);
    c.hooks.live = true;
    c.write('Two');
    await c.not('d1 A, read', SECOND, 'One');
    await c.not('r1 B', ELSEWHERE, 'One');
    c.rows.draft = null;
    await c.not('r1 C', ELSEWHERE, undefined);
    assert.deepEqual(c.rows.published, before);
    const d = await open({ published: fullPage() });
    d.write('One');
    await d.saves('p1 -, p1 -', 'One');
    d.write('Two');
    await d.saves('r2 A', 'Two');
  },
  async 'the Paper app’s server passes the key on, and the word that the save was stored back'() {
    /** @type {any[]} */ const sent = [];
    const env = { BARKPARK_URL: 'https://example.org', BARKPARK_WORKSPACE: 'w', BARKPARK_PROJECT: 'p',
      BARKPARK_DATASET: 'test', BARKPARK_PAGE_ID: 'story', BARKPARK_TOKEN: 'test-only' };
    const handler = paperHandler(env, /** @type {any} */ (async (/** @type {any} */ _, /** @type {any} */ init) => {
      sent.push(init.headers);
      return Response.json({}, { status: 500, headers: { 'idempotency-committed': 'true' } });
    }));
    const patch = { id: 'drafts.story', ifRevisionID: 'd1', set: { fields: [] } };
    const ask = async (/** @type {object} */ headers) => {
      const req = Object.assign(Readable.from([Buffer.from(JSON.stringify({ mutations: [{ patch }] }))]), {
        socket: { localPort: 4174 }, method: 'POST', url: '/w/w/p/p/v2025-02-19/data/mutate/test',
        headers: { host: '127.0.0.1:4174', authorization: 'Bearer paper', ...headers } });
      /** @type {any} */ let answer;
      await handler(/** @type {any} */ (req), /** @type {any} */ ({ end() {},
        writeHead: (/** @type {number} */ status, /** @type {any} */ given) => { answer = { status, ...given }; } }));
      return answer;
    };
    const key = 'a'.repeat(32), answer = await ask({ 'idempotency-key': key });
    assert.deepEqual([answer.status, answer['idempotency-committed']], [500, 'true']);
    await ask({});
    await ask({ 'idempotency-key': 'not a key' });
    assert.deepEqual(sent.map((headers) => headers['Idempotency-Key']), [key, undefined, undefined]);
  },
};
