// What keeps a first save away from the published page. Servers that run today answer 200 to the wrong save and change
// the page, so the stand-in does too: nothing but these guards stops it.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { barkparkDraft, draftRoutes, draftWrite } from '@agility/editor/barkpark';
import { barkpark, DATED, FIRST, fullPage, theirDraft, unsafe } from '../test-support/barkpark-rows.mjs';

const settings = { origin: 'https://example.org', workspace: 'w', project: 'p', dataset: 'test', id: 'story' };
const refusal = (/** @type {Promise<any>} */ save) => save.then(() => assert.fail('it was saved'), error => error);
const lost = () => { throw new TypeError('Failed to fetch'); };
/** @param {Parameters<typeof barkpark>[0]} [rows] */
async function edited(rows) {
  const server = barkpark(rows);
  const store = barkparkDraft(server.options);
  const page = /** @type {any} */ (structuredClone(await store.load()));
  page.section.blocks[1].text = 'My words';
  return { server, store, page };
}

test('the stand-in changes the published page for its id on the dated route, as a real server does', async () => {
  const server = barkpark();
  const patch = { id: 'story', type: 'page', ifRevisionID: 'p1', set: { title: 'Changed' } };
  const send = (/** @type {string} */ path, /** @type {any} */ change = {}) => {
    const body = JSON.stringify({ mutations: [{ patch: { ...patch, ...change } }] });
    return server.request(settings.origin + path, { method: 'POST', body });
  };
  for (const path of [DATED, FIRST]) assert.equal((await send(path, { id: 'drafts.story' })).status, 404);
  assert.deepEqual([server.rows.published, server.rows.draft], [fullPage(), null]);
  assert.equal((await send(DATED)).status, 200);
  assert.equal(server.rows.published.title, 'Changed');
  assert.deepEqual(unsafe(server.saves()).length, 1, 'and the check these tests use finds it');
});

test('one place builds a save: no published id outside /v1, and none without a version', () => {
  const routes = draftRoutes(settings);
  const set = { sections: [] };
  const patchOf = (/** @type {string} */ url) => JSON.parse(draftWrite(routes, url, 'p1', set)).mutations[0].patch;
  assert.deepEqual(patchOf(routes.writeUrl), { id: 'drafts.story', ifRevisionID: 'p1', set });
  for (const url of [routes.tryUrl, routes.firstUrl]) {
    assert.equal(new URL(url).pathname, FIRST);
    assert.deepEqual(patchOf(url), { id: 'story', type: 'page', ifRevisionID: 'p1', set });
  }
  assert.equal(JSON.parse(draftWrite(routes, routes.tryUrl, 'p1', set)).dryRun, true);
  assert.equal(new URL(routes.tryUrl).search, '?dryRun=true');
  const dated = `${settings.origin}${DATED}`;
  for (const wrong of [{ firstUrl: `${dated}?x` }, { firstUrl: dated.replace('/w/w', '/v1/w/w') },
    { tryUrl: `${dated}?dryRun=true` }, { draftId: 'story' }]) {
    const made = /** @type {any} */ ({ ...routes, ...wrong });
    const url = made[Object.keys(wrong)[0] === 'draftId' ? 'writeUrl' : Object.keys(wrong)[0]];
    assert.throws(() => draftWrite(made, url, 'p1', set), /only on \/v1|names a draft/, JSON.stringify(wrong));
  }
  assert.throws(() => draftWrite(routes, 'https://example.org/elsewhere', 'p1', set), /only on \/v1/);
  for (const url of [routes.writeUrl, routes.tryUrl, routes.firstUrl]) {
    for (const rev of [undefined, null, '', 7]) {
      assert.throws(() => draftWrite(routes, url, rev, set), /no version from Barkpark.*Nothing was sent/);
    }
    for (const wrong of /** @type {any[]} */ ([{ title: 'x' }, [], [set], true, 7, 'sections', null, undefined])) {
      assert.throws(() => draftWrite(routes, url, 'p1', wrong), /only the page’s content/, JSON.stringify(wrong));
    }
  }
});

test('a page read without a version is never saved', async () => {
  const { server, store, page } = await edited();
  await assert.rejects(store.save({ ...page, rev: undefined }), /before saving/);
  assert.deepEqual(server.posts(), []);
});

test('every way to save, retry and check again keeps the published id on /v1, with its version', async () => {
  const steps = /** @type {[string, any, (server: any, call: any, run: any) => any][]} */ ([
    ['no trouble', {}, (_server, _call, run) => run()],
    ['the rehearsal is lost', {}, (_server, call, run) => call.dry ? lost() : run()],
    ['the save is lost, stored', {}, async (_server, call, run) => { await run(); return call.dry ? run() : lost(); }],
    ['the save is lost, not stored', {}, (_server, call, run) => call.dry ? run() : lost()],
    ['the server fails', {}, () => new Response('<h1>', { status: 500 })],
    ['the version is old', {}, (_server, call, run) => { call.patch.ifRevisionID = 'old'; return run(); }],
    ['a draft is made', {}, (server, _call, run) => { server.rows.draft ??= theirDraft(); return run(); }],
    ['the answer has no version', {}, async (_server, call, run) => {
      const body = await (await run()).json();
      if (!call.dry) body.results = [{ id: body.results[0].id }];
      return Response.json(body);
    }],
    ['no drafts', { liveEdit: true }, (_server, _call, run) => run()],
    ['a draft is there', { draft: theirDraft() }, (_server, _call, run) => run()],
  ]);
  for (const [name, rows, answer] of steps) {
    const { server, store, page } = await edited(rows);
    const before = JSON.stringify(server.rows.published);
    let hits = 0;
    server.hooks.answer = (/** @type {any} */ call, /** @type {any} */ run) =>
      call.method === 'POST' && (hits += 1) <= 2 ? answer(server, call, run) : run();
    /** @type {any} */ let now = page;
    for (let i = 0; i < 4; i += 1) {
      now = await store.save(now).catch(() => now);
      await store.reconcile(now);
      now = structuredClone(now);
      now.section.blocks[1].text += '.';
    }
    assert.ok(server.posts().length > 0, name);
    const real = server.posts().map(({ path, body }) => ({ path, patch: body.mutations[0].patch }));
    assert.deepEqual(unsafe(real), [], name);
    assert.equal(JSON.stringify(server.rows.published), before, `${name}: the published page is as it was`);
  }
});

test('a type without drafts is known from the rehearsal, before anything is stored', async () => {
  const { server, store, page } = await edited({ liveEdit: true });
  for (let i = 0; i < 2; i += 1) {
    const error = await refusal(store.save(page));
    assert.match(error.message, /no drafts in Barkpark, so a save would change the published page at once/);
    assert.match(error.message, /Nothing was saved\. Your edits are still here\.$/);
    assert.ok(!error.unconfirmed);
  }
  assert.deepEqual(server.saves(), []);
  assert.deepEqual(server.rows.published, fullPage());
});

test('a type without drafts is known also when the key may not publish', async () => {
  const { server, store, page } = await edited({ liveEdit: true });
  const forbidden = { error: { code: 'forbidden', reason: 'publish_not_permitted' } };
  server.hooks.answer = (/** @type {any} */ call, /** @type {any} */ run) =>
    call.method === 'POST' ? Response.json(forbidden, { status: 403 }) : run();
  assert.match((await refusal(store.save(page))).message, /no drafts in Barkpark.*Nothing was saved/);
  assert.equal(server.posts().length, 1);
});

test('an answer that doesn’t name the draft stops all saving, and says so', async () => {
  for (const [results, message] of /** @type {[any, RegExp][]} */ ([
    [[{ id: 'story', document: { _rev: 'x' } }], /changed the published page instead of making a draft/],
    [[{ id: 'drafts.other' }], /doesn’t say that a draft was saved/], [[], /doesn’t say that a draft was saved/],
    [undefined, /doesn’t say that a draft was saved/],
  ])) {
    const { server, store, page } = await edited();
    server.hooks.answer = (/** @type {any} */ call, /** @type {any} */ run) =>
      call.method === 'POST' && !call.dry ? Response.json({ results }) : run();
    const error = await refusal(store.save(page));
    assert.match(error.message, message);
    assert.match(error.message, /Nothing more is saved from here/);
    assert.equal(error.unconfirmed, true, 'leaving still warns');
    const before = server.log.length;
    assert.match((await refusal(store.save(page))).message, message);
    assert.match((await refusal(store.save({ ...page, draft: true }))).message, message);
    assert.equal(server.log.length, before, 'nothing more is sent');
  }
});

test('a host that refuses the first save gives a plain “not saved”, and no other route is tried', async () => {
  for (const status of [400, 404, 405]) {
    const { server, store, page } = await edited();
    server.hooks.answer = (/** @type {any} */ call, /** @type {any} */ run) =>
      call.path === FIRST ? new Response('{}', { status }) : run();
    const error = await refusal(store.save(page));
    assert.match(error.message, /nothing was saved\. .* doesn’t let the first save through\. Your edits are still/);
    assert.deepEqual(server.posts().map(({ path }) => path), [FIRST]);
    assert.deepEqual([server.rows.published, server.rows.draft], [fullPage(), null]);
  }
});

test('a host that makes the rehearsal a real save is stopped after it', async () => {
  const { server, store, page } = await edited();
  server.hooks.answer = async (/** @type {any} */ call, /** @type {any} */ run) => {
    const response = await run();
    if (call.method !== 'POST') return response;
    const { dryRun, ...body } = await response.json();
    return Response.json(body);
  };
  assert.match((await refusal(store.save(page))).message, /changed the save on its way to Barkpark/);
  const before = server.log.length;
  await refusal(store.save(page));
  assert.equal(server.log.length, before);
});

test('no page, no right to open, no right to change and a session that ended each say it plainly', async () => {
  const none = barkpark({ published: null });
  const gone = await refusal(barkparkDraft({ ...none.options,
    request: /** @type {any} */ (async () => Response.json({ result: null })) }).load());
  assert.match(gone.message, /no page here that you can open/);
  const closed = await refusal(barkparkDraft({ ...none.options,
    request: /** @type {any} */ (async () => Response.json({}, { status: 403 })) }).load());
  assert.match(closed.message, /not authorized to open this page/);
  for (const status of [401, 403]) {
    const { server, store, page } = await edited();
    server.hooks.answer = (/** @type {any} */ call, /** @type {any} */ run) =>
      call.method === 'POST' ? Response.json({}, { status }) : run();
    const error = await refusal(store.save(page));
    assert.match(error.message, /not authorized to save a draft of this page, so nothing was saved/);
    assert.ok(!error.unconfirmed);
  }
  const messages = [gone.message, closed.message];
  assert.equal(new Set(messages).size, 2);
});

test('a refused field is named also when Barkpark sends no findings, as before v0.2.44', async () => {
  const { server, store, page } = await edited();
  const details = { sections: ['/sections/0/blocks/1/text: Must be at most 500 characters'] };
  const refused = () => Response.json({ error: { code: 'validation_failed', details } }, { status: 422 });
  server.hooks.answer = (/** @type {any} */ call, /** @type {any} */ run) =>
    call.method === 'POST' ? refused() : run();
  const error = await refusal(store.save(page));
  assert.match(error.message, /rejected this page\. Fix this, then save again:\nParagraph “My words”: the/);
  assert.deepEqual(error.toFix.blocks.map((/** @type {any} */ block) => block.id), ['p1']);
});

// Recorded by scripts/real-barkpark.mjs from the next Barkpark and from the one servers run today, with the page's id
// changed and its content left out.
const REAL = JSON.parse(readFileSync(new URL('../test-support/first-save-answers.json', import.meta.url), 'utf8'));
/** An answer's keys and kinds, without its values. @param {any} value @returns {any} */
const shape = (value) => Array.isArray(value) ? value.map(shape) : value && typeof value === 'object'
  ? Object.fromEntries(Object.keys(value).sort().map((key) => [key, shape(value[key])])) : typeof value;

for (const [version, answers] of Object.entries(REAL)) {
  test(`recorded answers, Barkpark ${version}: saved, somebody else was first, and no drafts`, async () => {
    const replay = async (/** @type {any} */ rehearsal, /** @type {any} */ save, status = 200) => {
      const { server, store, page } = await edited();
      server.hooks.answer = (/** @type {any} */ call, /** @type {any} */ run) => call.method !== 'POST' ? run()
        : call.dry ? Response.json(rehearsal, { status: save ? 200 : status }) : Response.json(save, { status });
      return store.save(page).then((saved) => ({ saved, error: null }), (error) => ({ saved: null, error }));
    };
    const ready = answers['rehearsal 200'], stored = answers['save 200'];
    const { saved } = /** @type {any} */ (await replay(ready, stored));
    assert.deepEqual([saved.draft, saved.rev, saved.toFix], [true, stored.results[0].document._rev, undefined]);
    for (const refused of [await replay(answers['rehearsal 412'], null, 412),
      await replay(ready, answers['save 412'], 412)]) assert.equal(refused.error.name, 'DraftConflict');
    if (answers['rehearsal 403']) {
      const { error } = await replay(answers['rehearsal 403'], null, 403);
      assert.match(error.message, /no drafts in Barkpark/);
    }
    // The stand-in answers in the same form.
    const { server, store, page } = await edited();
    /** @type {any} */ const seen = {};
    server.hooks.answer = async (/** @type {any} */ call, /** @type {any} */ run) => {
      const response = await run();
      if (call.method === 'POST') seen[call.dry ? 'rehearsal 200' : 'save 200'] = await response.clone().json();
      return response;
    };
    await store.save(page);
    for (const kind of ['rehearsal 200', 'save 200']) {
      const { _id, _rev } = seen[kind].results[0].document;
      seen[kind].results[0].document = { _id, _rev };
      assert.deepEqual(shape(seen[kind]), shape(answers[kind]), kind);
    }
  });
}

/** The first save changes the published page and its answer is lost: `liveEdit` was turned on after the rehearsal.
 * @param {any} server @param {boolean} stays whether it is still on afterwards */
function goesLive(server, stays) {
  server.hooks.answer = async (/** @type {any} */ call, /** @type {any} */ run) => {
    if (call.method === 'GET' || call.dry) return run();
    server.hooks.live = true;
    await run();
    server.hooks.live = stays;
    return lost();
  };
}
for (const stays of [true, false]) {
  test(`a first save changed the published page and had no answer, liveEdit ${stays ? 'on' : 'off again'}: only once`,
    async () => {
      const { server, store, page } = await edited();
      goesLive(server, stays);
      await refusal(store.save(page));
      assert.equal(server.rows.draft, null);
      assert.equal(server.rows.published.sections[0].blocks[1].text, 'My words', 'it went public');
      const once = JSON.stringify(server.rows.published), sent = server.saves().length;
      const more = structuredClone(page);
      more.section.blocks[1].text = 'More words';
      for (const next of [page, more, page]) {
        const error = await refusal(store.save(next));
        assert.match(error.message, /An edit you saved here is public/, 'and the author is told');
        assert.equal(error.name, 'DraftConflict');
      }
      assert.equal(JSON.stringify(server.rows.published), once, 'nothing more is published');
      assert.equal(server.saves().length, sent);
    });
}

test('reconcile takes only a draft for the save that arrived, and the page can be saved again', async () => {
  const { server, store, page } = await edited();
  server.rows.published = { ...fullPage(), _rev: 'p2' };
  server.rows.published.sections[0].blocks[1].text = 'My words';
  const { landed, draft } = await store.reconcile(page);
  assert.deepEqual([landed, draft.rev], [false, 'p1']);
  const opened = structuredClone(await store.load());
  opened.section.blocks[1].text = 'More words';
  assert.equal((await store.save(opened)).draft, true);
});

/** A first save without an answer that goes public during the next one, before its rehearsal or its save arrives.
 * @param {boolean} dry @param {string} words what the author saves then */
async function lateDuring(dry, words) {
  const { server, store, page } = await edited();
  /** @type {any} */ let late;
  server.hooks.answer = (/** @type {any} */ call, /** @type {any} */ run) => {
    if (call.method === 'GET' || call.dry) return run();
    late = run;
    return lost();
  };
  await refusal(store.save(page));
  server.hooks.answer = async (/** @type {any} */ call, /** @type {any} */ run) => {
    if (late && call.method === 'POST' && call.dry === dry) {
      server.hooks.live = true;
      await late();
      late = server.hooks.live = false;
    }
    return run();
  };
  const next = structuredClone(page);
  next.section.blocks[1].text = words;
  return { server, store, next };
}
for (const dry of [true, false]) {
  for (const words of ['My words', 'More words']) {
    test(`a late first save goes public right before the next ${dry ? 'rehearsal' : 'save'}, “${words}”: it is said`,
      async () => {
        const { server, store, next } = await lateDuring(dry, words);
        for (let i = 0; i < 2; i += 1) {
          const error = await refusal(store.save(next));
          assert.match(error.message, /^An edit you saved here is public/);
          assert.equal(error.rev, server.rows.published._rev);
          const sent = server.posts().length;
          assert.equal(sent, dry ? 3 : 4, 'nothing more is sent');
        }
        assert.equal(server.rows.published.sections[0].blocks[1].text, 'My words');
        assert.equal(server.rows.draft, null);
      });
  }
}

test('when the page can’t be read after that, the first refusal stands', async () => {
  const { server, store, next } = await lateDuring(true, 'More words');
  let reads = 0;
  const { answer } = server.hooks;
  server.hooks.answer = (/** @type {any} */ call, /** @type {any} */ run) =>
    call.method === 'GET' && (reads += 1) === 2 ? lost() : answer(call, run);
  const error = await refusal(store.save(next));
  assert.deepEqual([error.name, reads], ['DraftConflict', 2]);
  assert.match(error.message, /^This page changed elsewhere/);
});

test('a first save that something on the way gave up waiting for may have arrived', async () => {
  const { server, store, page } = await edited();
  server.hooks.answer = async (/** @type {any} */ call, /** @type {any} */ run) => {
    if (call.method === 'GET' || call.dry) return run();
    server.hooks.live = true;
    await run();
    server.hooks.live = false;
    return new Response('', { status: 408 });
  };
  const error = await refusal(store.save(page));
  assert.equal(error.unconfirmed, true);
  assert.match(error.message, /the save isn’t confirmed/);
  assert.match((await refusal(store.save(page))).message, /^An edit you saved here is public/);
  assert.equal(server.saves().length, 1);
});

test('a late first save goes public after the page was opened again: it is said', async () => {
  const { server, store, page } = await edited();
  /** @type {any} */ let late;
  server.hooks.answer = (/** @type {any} */ call, /** @type {any} */ run) => {
    if (call.method === 'GET' || call.dry) return run();
    late = run;
    return lost();
  };
  await refusal(store.save(page));
  const next = /** @type {any} */ (structuredClone(await store.load()));
  next.section.blocks[1].text = 'More words';
  server.hooks.live = true;
  await late();
  server.hooks.live = false;
  assert.match((await refusal(store.save(next))).message, /^An edit you saved here is public/);
  assert.equal(server.saves().length, 1);
});

test('an edit went public under somebody else’s draft: it is said once that draft is gone', async () => {
  const { server, store, page } = await edited();
  goesLive(server, false);
  await refusal(store.save(page));
  server.rows.draft = theirDraft();
  assert.match((await refusal(store.save(page))).message, /^This page changed elsewhere/);
  server.rows.draft = null;
  assert.match((await refusal(store.save(page))).message, /^An edit you saved here is public/);
  assert.equal(server.saves().length, 1);
});

test('a first save answered without a version, and public before it is read back: it is said', async () => {
  for (const [who, theirs, says] of /** @type {[string, string, RegExp][]} */ ([
    ['the same words', '', /^An edit you saved here is public/],
    ['others', 'Theirs', /^This page changed elsewhere/]])) {
    const { server, store, page } = await edited({ published: { ...fullPage(), fields: [], values: {} } });
    server.hooks.answer = async (/** @type {any} */ call, /** @type {any} */ run) => {
      if (call.method === 'GET' || call.dry) return run();
      server.hooks.answer = null;
      await run();
      server.rows.published = { ...server.rows.draft, _id: 'story', _rev: 'p2' };
      server.rows.draft = null;
      if (theirs) server.rows.published.sections[0].blocks[1].text = theirs;
      return Response.json({ results: [{ id: 'drafts.story' }] });
    };
    for (let press = 0; press < 2; press += 1) {
      const error = await refusal(store.save(page));
      assert.deepEqual([error.name, error.rev], ['DraftConflict', 'p2'], who);
      assert.match(error.message, says, who);
    }
    assert.equal(server.saves().length, 1, 'and nothing more is sent');
  }
});
