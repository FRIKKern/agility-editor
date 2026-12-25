// A save of a draft whose answer is lost, in an app. The author's next save knows its own version again, and somebody
// else's words are never written over. The stand-in follows Barkpark's rules (test-support/barkpark-rows.mjs).
import assert from 'node:assert/strict';
import test from 'node:test';
import '../test-support/paper-app.mjs';
import { mountAgilityEditor } from '../src/element/sdk.js';
import { barkparkDraft } from '../src/chrome/barkpark-draft.js';
import { barkpark, fullPage } from '../test-support/barkpark-rows.mjs';

/** @typedef {(call: any, run: () => Promise<Response>) => Promise<Response>} Answer */
const draftOf = (text = 'Start') => {
  const page = fullPage();
  page.sections[0].blocks[1].text = text;
  return { ...page, _id: 'drafts.story', _rev: 'd1' };
};
const fail = () => { throw new TypeError('Failed to fetch'); };
/** Every save that is stored loses its answer. @type {Answer} */
const LOST = async (call, run) => {
  const answer = await run();
  return call.method === 'POST' && answer.ok ? fail() : answer;
};
/** No save gets an answer, stored or refused. @type {Answer} */
const SILENT = async (call, run) => { const answer = await run(); return call.method === 'POST' ? fail() : answer; };
/** A save never gets there. @type {Answer} */
const NEVER = async (call, run) => call.method === 'POST' ? fail() : run();
const ELSEWHERE = /changed elsewhere/;
const status = (/** @type {number} */ code, body = {}, headers = {}) => Response.json(body, { status: code, headers });

/** @param {Parameters<typeof barkpark>[0]} [rows] */
function backend(rows = { draft: draftOf() }) {
  const server = barkpark(rows);
  let theirs = 0;
  return Object.assign(server, {
    words: () => server.rows.draft?.sections[0].blocks[1].text,
    /** Somebody else saves these words. @param {string} text */
    other(text) {
      server.rows.draft.sections[0].blocks[1].text = text;
      server.rows.draft._rev = `them${theirs += 1}`;
    },
    /** What `run` asked Barkpark for. @param {() => Promise<any>} run */
    async asked(run) {
      const from = server.log.length;
      await run();
      return server.log.slice(from).map(({ method, patch }) => patch ? `POST ${patch.ifRevisionID}` : method).join();
    },
  });
}
/** @param {any} t @param {ReturnType<typeof backend>} [server] */
async function open(t, server = backend()) {
  const host = document.createElement('div');
  document.body.append(host);
  const app = await mountAgilityEditor(host, { barkpark: server.options });
  t.after(() => { app.destroy(); host.remove(); });
  const write = (/** @type {string} */ text) =>
    assert.ok(app.editor.apply(/** @type {any} */ ({ op: 'patch-block', id: 'p1', set: { text } }), 'Edited'));
  const refused = () => app.save().then(() => assert.fail('it was saved'), (/** @type {any} */ error) => error);
  /** The author writes this, and the save gets this answer. @param {string} text @param {Answer} [answer] */
  const lose = async (text, answer = LOST) => {
    write(text);
    server.hooks.answer = answer;
    const error = await refused();
    server.hooks.answer = null;
    return error;
  };
  /** The save is refused, as somebody else was there, and theirs stands. @param {string} theirs */
  const conflict = async (theirs) => {
    const error = await refused();
    assert.equal(error.name, 'DraftConflict', error.message);
    assert.match(error.message, ELSEWHERE);
    assert.equal(server.words(), theirs);
    return error;
  };
  return { server, app, write, refused, lose, conflict };
}

for (const [what, next, words, asked] of /** @type {[string, (c: any) => void, string, string][]} */ ([
  ['saves again', () => {}, 'One', 'POST d1,GET'],
  ['writes on', ({ write }) => write('Two'), 'Two', 'POST d1,GET,POST r1'],
  ['takes it back', ({ app }) => app.undo(), 'Start', 'POST d1,GET,POST r1'],
])) test(`the page was stored, the answer is lost, and the author ${what}`, async (t) => {
  const c = await open(t), { server, app } = c;
  assert.equal((await c.lose('One')).unconfirmed, true);
  assert.equal(server.words(), 'One');
  next(c);
  assert.equal(app.unsaved, true);
  assert.equal(await server.asked(() => app.save()), asked);
  assert.deepEqual([server.words(), app.unsaved], [words, false]);
  c.write('After');
  assert.match(await server.asked(() => app.save()), /^POST \w+$/, 'an ordinary save is one request');
  assert.equal(server.words(), 'After');
});

test('the page was not stored, and the author saves again: one request, as always', async (t) => {
  const c = await open(t);
  await c.lose('One', NEVER);
  c.write('Two');
  assert.equal(await c.server.asked(() => c.app.save()), 'POST d1');
  assert.equal(c.server.words(), 'Two');
});

test('two and three lost answers in a row', async (t) => {
  const c = await open(t), { server } = c;
  await c.lose('One');
  await c.lose('Two');
  assert.equal(server.words(), 'Two', 'the second is sent for the version of the first');
  await c.lose('Three');
  assert.equal(server.words(), 'Three');
  c.write('Four');
  assert.equal(await server.asked(() => c.app.save()), 'POST d1,GET,POST r3');
  assert.equal(server.words(), 'Four');
});

test('the refusal of the second is lost too', async (t) => {
  const c = await open(t), { server } = c;
  await c.lose('One', SILENT);
  await c.lose('Two', SILENT);
  assert.equal(server.words(), 'One');
  assert.equal(await server.asked(() => c.app.save()), 'POST d1,GET,POST r1');
  assert.equal(server.words(), 'Two');
});

test('the second never got there: the version that was found is still known as the author’s', async (t) => {
  const c = await open(t), { server } = c;
  await c.lose('One');
  await c.lose('Two', NEVER_AGAIN());
  assert.equal(server.words(), 'One');
  c.write('Three');
  assert.equal(await server.asked(() => c.app.save()), 'POST d1,GET,POST r1');
  assert.equal(server.words(), 'Three');
});
/** The first save is answered, and the one that is sent for the newer version never gets there. @returns {Answer} */
function NEVER_AGAIN() {
  return async (call, run) => call.method === 'POST' && call.patch.ifRevisionID !== 'd1' ? fail() : run();
}

test('back to what is stored while a newer save may still arrive: it is sent, so that nothing old can', async (t) => {
  const c = await open(t), { server } = c;
  await c.lose('One');
  await c.lose('Two', NEVER_AGAIN());
  c.write('One');
  assert.equal(await server.asked(() => c.app.save()), 'POST d1,GET,POST r1');
  assert.deepEqual([server.words(), server.rows.draft._rev], ['One', 'r2']);
});

test('older words put back by somebody else, after newer ones were stored, are theirs', async (t) => {
  const c = await open(t), { server } = c;
  await c.lose('One');
  await c.lose('Two');
  server.other('One');
  c.write('Three');
  await c.conflict('One');
});

for (const [was, answer] of /** @type {[string, Answer][]} */ ([['was', LOST], ['wasn’t', NEVER]]))
  test(`a save ${was} stored, and somebody else saves: theirs stands until the page is opened again`, async (t) => {
  const c = await open(t), { server, app } = c;
  await c.lose('One', answer);
  server.other('Theirs');
  c.write('Two');
  assert.equal((await c.conflict('Theirs')).rev, 'them1');
  // Not even when the newest is lost, and somebody else happens to put the same words there.
  await c.lose('Three', NEVER);
  server.other('Three');
  c.write('Four');
  assert.equal(await server.asked(() => c.conflict('Three')), 'POST d1');
  await app.reopen({ discard: true });
  c.write('Five');
  assert.equal(await server.asked(() => app.save()), 'POST them2');
  assert.equal(server.words(), 'Five');
});

test('somebody else saves between the read and the new save: theirs stands, and it is asked once', async (t) => {
  const c = await open(t), { server } = c;
  await c.lose('One');
  c.write('Two');
  server.hooks.answer = async (/** @type {any} */ call, /** @type {any} */ run) => {
    const answer = await run();
    if (call.method === 'GET') server.other('Theirs');
    return answer;
  };
  assert.equal(await server.asked(() => c.conflict('Theirs')), 'POST d1,GET,POST r1');
  server.hooks.answer = null;
  assert.equal(await server.asked(() => c.conflict('Theirs')), 'POST d1,GET');
  assert.equal(await server.asked(() => c.conflict('Theirs')), 'POST d1');
});

test('the lost save arrives after the read: that save is refused, and the next one knows it again', async (t) => {
  const c = await open(t), { server } = c;
  await c.lose('One');
  /** @type {any} */ let late;
  await c.lose('Two', async (call, run) => {
    if (call.method !== 'POST' || call.patch.ifRevisionID === 'd1') return run();
    late = run;
    return fail();
  });
  c.write('Three');
  server.hooks.answer = async (/** @type {any} */ call, /** @type {any} */ run) => {
    const answer = await run();
    if (call.method === 'GET') await late();
    return answer;
  };
  assert.equal(await server.asked(() => c.conflict('Two')), 'POST d1,GET,POST r1');
  server.hooks.answer = null;
  assert.equal(await server.asked(() => c.app.save()), 'POST d1,GET,POST r2');
  assert.equal(server.words(), 'Three');
});

test('another tab with the same author is somebody else', async (t) => {
  const server = backend(), here = await open(t, server), there = await open(t, server);
  await here.lose('One');
  there.write('There');
  await there.conflict('One');
  await there.app.reopen({ discard: true });
  there.write('There');
  await there.app.save();
  here.write('Two');
  await here.conflict('There');
});

test('published after the loss: it says that the page changed, and the public page stands', async (t) => {
  const c = await open(t), { server } = c;
  await c.lose('One');
  server.rows.published = { ...server.rows.draft, _id: 'story', _rev: 'p2' };
  server.rows.draft = null;
  c.write('Two');
  const before = structuredClone(server.rows);
  assert.match((await c.refused()).message, ELSEWHERE);
  assert.deepEqual(server.rows, before);
});

test('the draft was discarded after the loss: nothing is made of it without a word', async (t) => {
  const c = await open(t), { server } = c;
  await c.lose('One');
  server.rows.draft = null;
  c.write('Two');
  assert.equal(await server.asked(() => c.refused()), 'POST d1,GET');
  assert.equal(server.rows.draft, null);
});

test('published or discarded between the read and the new save: a conflict, and no more is asked', async (t) => {
  const c = await open(t), { server } = c;
  await c.lose('One');
  c.write('Two');
  server.hooks.answer = async (/** @type {any} */ call, /** @type {any} */ run) => {
    const answer = await run();
    if (call.method === 'GET') server.rows.draft = null;
    return answer;
  };
  assert.equal(await server.asked(async () => assert.match((await c.refused()).message, ELSEWHERE)),
    'POST d1,GET,POST r1');
  assert.equal(server.rows.draft, null);
});

test('the first save of a published page is lost, and then an ordinary one', async (t) => {
  const c = await open(t, backend({})), { server, app } = c;
  await c.lose('One', async (call, run) => {
    const answer = await run();
    return call.method === 'POST' && !call.dry ? fail() : answer;
  });
  c.write('Two');
  await app.save();
  assert.deepEqual([server.words(), app.published], ['Two', false]);
  await c.lose('Three');
  c.write('Four');
  assert.equal(await server.asked(() => app.save()), 'POST r3,GET,POST r4');
  assert.equal(server.words(), 'Four');
});

test('refused as a conflict while the page is at the same version: no second try, and nothing is forgotten',
  async (t) => {
    const c = await open(t), { server } = c;
    await c.lose('One', NEVER);
    server.hooks.answer = async (/** @type {any} */ call, /** @type {any} */ run) =>
      call.method === 'POST' ? status(409) : run();
    assert.equal(await server.asked(() => c.conflict('Start')), 'POST d1,GET');
    server.hooks.answer = null;
    await c.lose('Two');
    c.write('Three');
    await c.app.save();
    assert.equal(server.words(), 'Three');
  });

for (const [what, read, says, more] of /** @type {[string, () => Response, RegExp, any][]} */ ([
  ['no answer', fail, /couldn’t be reached.*still here/, {}],
  ['a server with a problem', () => status(503), /couldn’t be reached.*still here/, {}],
  ['no access', () => status(403), /not authorized to open this page/, { denied: true }],
  ['no page', () => status(200, { result: null }), /no page here that you can open/, {}],
  ['a wait', () => status(429, {}, { 'retry-after': '40' }), /in 40 seconds/, { retryAfter: 40 }],
])) test(`the read fails too, with ${what}: nobody is blamed, and the next save asks again`, async (t) => {
  const c = await open(t), { server, app } = c;
  await c.lose('One');
  const error = await c.lose('Two', async (call, run) => call.method === 'GET' ? read() : run());
  assert.match(error.message, says);
  assert.notEqual(error.name, 'DraftConflict');
  for (const [key, value] of Object.entries({ unconfirmed: true, ...more })) assert.equal(error[key], value, key);
  assert.deepEqual([server.words(), app.unsaved], ['One', true]);
  // "Two" was refused, so the same words are somebody else's.
  const same = await open(t, server);
  same.write('Two');
  await same.app.save();
  c.write('Three');
  await c.conflict('Two');
});

test('the read fails once, and then the author’s own version is known again', async (t) => {
  const c = await open(t), { server } = c;
  await c.lose('One');
  await c.lose('Two', async (call, run) => call.method === 'GET' ? fail() : run());
  assert.equal(await server.asked(() => c.app.save()), 'POST d1,GET,POST r1');
  assert.equal(server.words(), 'Two');
});

for (const [what, change] of /** @type {[string, (draft: any) => void][]} */ ([
  ['has no sections', (draft) => { draft.sections = []; }],
  ['has blocks of a wrong form', (draft) => { draft.sections[1].blocks = ['x']; }],
])) test(`a page that ${what} can’t be compared, so it is a conflict`, async (t) => {
  const c = await open(t), { server } = c;
  await c.lose('One');
  server.other('One');
  change(server.rows.draft);
  // Barkpark's stand-in adds types on a read, which a page of a wrong form can't take.
  server.hooks.answer = async (/** @type {any} */ call, /** @type {any} */ run) => call.method === 'POST' ? run()
    : status(200, { result: { ...structuredClone(server.rows.draft), id: 'story', rev: 'them1', draft: true } });
  c.write('Two');
  const before = structuredClone(server.rows.draft), error = await c.refused();
  assert.deepEqual([error.name, ELSEWHERE.test(error.message)], ['DraftConflict', true], error.message);
  assert.deepEqual(server.rows.draft, before);
});

for (const [what, answer] of /** @type {[string, Answer][]} */ ([
  ['a 502', async (call, run) => { const got = await run(); return call.method === 'POST' ? status(502) : got; }],
  ['an answer that can’t be read', async (call, run) => {
    const got = await run();
    return call.method === 'POST' ? new Response('<html>') : got;
  }],
  ['an answer without a version, and no answer to the read', async (call, run) => {
    await run();
    return call.method === 'POST' ? status(200, { results: [{ id: 'drafts.story' }] }) : fail();
  }],
])) test(`stored, but the save gets ${what}`, async (t) => {
  const c = await open(t);
  assert.equal((await c.lose('One', answer)).unconfirmed, true);
  c.write('Two');
  await c.app.save();
  assert.equal(c.server.words(), 'Two');
});

test('an answer without a version, for a page somebody else has changed since: no second try', async (t) => {
  const c = await open(t), { server } = c;
  await c.lose('One', NEVER);
  c.write('Two');
  server.hooks.answer = async (/** @type {any} */ call, /** @type {any} */ run) => {
    if (call.method === 'GET') return run();
    await run();
    server.other('Theirs');
    return status(200, { results: [{ id: 'drafts.story' }] });
  };
  assert.equal(await server.asked(async () => assert.equal((await c.refused()).name, 'DraftConflict')),
    'POST d1,GET');
  server.hooks.answer = null;
  assert.equal(await server.asked(() => c.conflict('Theirs')), 'POST d1');
});

test('a save that never gets there doesn’t make the page forget the ones that did', async (t) => {
  const c = await open(t), { server } = c;
  await c.lose('One');
  await c.lose('Two', NEVER_AGAIN());
  await c.lose('Three', NEVER);
  c.write('Four');
  assert.equal(await server.asked(() => c.app.save()), 'POST d1,GET,POST r1');
  assert.equal(server.words(), 'Four');
});

test('once a newer save is known to be stored, the words of an older one are somebody else’s', async (t) => {
  const c = await open(t), { server } = c;
  await c.lose('One', NEVER);
  await c.lose('Two', async (call, run) => {
    await run();
    return call.method === 'POST' ? status(200, { results: [{ id: 'drafts.story' }] }) : fail();
  });
  server.other('One');
  c.write('Three');
  await c.conflict('One');
});

test('published just before the read: the public page is never taken for the draft', async (t) => {
  const c = await open(t), { server } = c;
  await c.lose('One');
  c.write('Two');
  server.hooks.answer = async (/** @type {any} */ call, /** @type {any} */ run) => {
    const answer = await run();
    if (call.method === 'POST') {
      server.rows.published = { ...server.rows.draft, _id: 'story', _rev: 'p2' };
      server.rows.draft = null;
    }
    return answer;
  };
  assert.equal(await server.asked(async () => assert.match((await c.refused()).message, ELSEWHERE)), 'POST d1,GET');
});

test('the draft went and somebody has made a new one: also the same words are theirs', async (t) => {
  const c = await open(t), { server } = c;
  await c.lose('One', NEVER);
  server.rows.published = { ...draftOf('Public'), _id: 'story', _rev: 'p2' };
  server.rows.draft = null;
  assert.match((await c.refused()).message, ELSEWHERE);
  server.rows.draft = { ...draftOf('One'), _rev: 'them1' };
  c.write('Two');
  assert.equal(await server.asked(() => c.conflict('One')), 'POST d1');
});

for (const how of ['saved', 'opened']) test(`a caller’s older copy, after the page is ${how} again`, async () => {
  const server = backend(), store = barkparkDraft(server.options);
  const mine = /** @type {any} */ (structuredClone(await store.load())), older = structuredClone(mine);
  mine.section.blocks[1].text = 'One';
  older.section.blocks[1].text = 'Old';
  server.hooks.answer = LOST;
  await assert.rejects(store.save(mine), /Could not reach/);
  server.hooks.answer = null;
  assert.equal((await (how === 'saved' ? store.save(mine) : store.load())).rev, 'r1');
  await assert.rejects(store.save(older), { name: 'DraftConflict' });
  assert.equal(server.words(), 'One');
});

test('a caller that holds an older copy never gets past somebody else with the memory of a newer one', async () => {
  const server = backend(), store = barkparkDraft(server.options);
  const older = /** @type {any} */ (structuredClone(await store.load()));
  const withText = (/** @type {any} */ page, /** @type {string} */ text) => {
    const next = structuredClone(page);
    next.section.blocks[1].text = text;
    return next;
  };
  const newer = await store.save(withText(older, 'One'));
  server.hooks.answer = LOST;
  await assert.rejects(store.save(withText({ ...newer, section: newer.sections[0] }, 'Two')), /Could not reach/);
  server.hooks.answer = null;
  assert.equal(server.words(), 'Two');
  await assert.rejects(store.save(withText(older, 'Old')), { name: 'DraftConflict' });
  assert.equal(server.words(), 'Two');
  const saved = await store.save(withText({ ...newer, section: newer.sections[0] }, 'Three'));
  assert.deepEqual([server.words(), saved.rev], ['Three', server.rows.draft._rev]);
});
