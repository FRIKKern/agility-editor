// The author writes in a draft, and somebody else publishes the page or deletes the draft. The next save finds no draft
// (404). Nobody's words are lost or written over, the author is told what happened, and can go on.
import assert from 'node:assert/strict';
import test from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { mountAgilityEditor } from '@agility/editor';
import { barkparkDraft } from '@agility/editor/barkpark';
import { publisher, savedDraft } from '../test-support/barkpark-publish.mjs';
import { contentOf, DATED, FIRST, unsafe, withWords } from '../test-support/barkpark-rows.mjs';
import { paper } from '../test-support/paper-app.mjs';

const HERE = ' Your edits are still here.';
const NOT_SAVED = 'Not saved. Your words are still here.\n';
const AGAIN = 'This page was published while you were writing, or its draft was removed, so your last edit wasn’t '
  + `saved yet. Save again to go on in a new draft. What readers see stays as it is.${HERE}`;
const CHANGED = `This page changed elsewhere, so your last edit wasn’t saved.${HERE}`;
const GONE = 'This page isn’t in Barkpark any more, or you can’t open it, so your last edit wasn’t saved.'
  + `${HERE} Copy your words, and ask for access if the page should be there.`;
const DENIED = 'You are not authorized to open this page any more, so your last edit wasn’t saved. Sign in again, '
  + `or ask for access.${HERE}`;
const UNKNOWN = (/** @type {string} */ when) => 'Your last edit wasn’t saved, and it couldn’t be found out what '
  + `happened to the page. Try again ${when}.${HERE}`;
const SOON = UNKNOWN('in a moment');
const copy = (/** @type {any} */ value) => structuredClone(value);
const refusal = (/** @type {Promise<any>} */ save) => save.then(() => assert.fail('it was saved'), (error) => error);

/** The author has the draft open, and writes. */
async function open() {
  const server = publisher(), store = barkparkDraft(server.options);
  const page = /** @type {any} */ (await store.load());
  const write = (/** @type {string} */ text, from = page) => {
    const next = copy(from);
    next.section.blocks[1].text = text;
    return next;
  };
  return { server, store, page, write };
}
/** Somebody else publishes the draft as it is, through Barkpark's own review.
 * @param {ReturnType<typeof publisher>} server */
async function theyPublish(server) {
  const store = /** @type {any} */ (barkparkDraft(server.options)), page = await store.load();
  await store.publish(page, await store.review(page));
  server.log.length = 0;
}
/** What reached the server since: reads, rehearsals and saves. @param {ReturnType<typeof publisher>} server */
const steps = (server) => server.log.map(({ method, path, dry }) =>
  method === 'GET' ? 'read' : path === DATED ? 'draft' : path === FIRST ? dry ? 'rehearsal' : 'first' : path);

test('published as it was: the save says so and stores nothing, and the next one makes a new draft', async () => {
  const { server, store, write } = await open();
  await theyPublish(server);
  const published = copy(server.rows.published), mine = write('My words');
  const error = await refusal(store.save(mine));
  assert.equal(error.message, AGAIN);
  assert.notEqual(error.name, 'DraftConflict', 'the author may go on');
  assert.notEqual(error.unconfirmed, true, 'it is known that nothing was saved');
  assert.deepEqual(steps(server), ['draft', 'read']);
  assert.deepEqual([server.rows.published, server.rows.draft], [published, null]);

  server.log.length = 0;
  const saved = /** @type {any} */ (await store.save(mine));
  assert.deepEqual(steps(server), ['rehearsal', 'first']);
  const sent = /** @type {any[]} */ (server.log);
  assert.deepEqual(unsafe(sent), []);
  assert.ok(sent.every(({ patch }) => patch.ifRevisionID === published._rev), 'both name the version read');
  assert.deepEqual(server.rows.published, published, 'what readers see is as it was');
  assert.deepEqual(contentOf(server.rows.draft), contentOf(withWords(published, 'My words')));
  assert.deepEqual([saved.draft, saved.rev], [true, server.rows.draft._rev]);
  await store.save(write('More words', saved));
  assert.equal(server.rows.draft.sections[0].blocks[1].text, 'More words');
  assert.equal(steps(server).at(-1), 'draft');
});

test('it starts from what was saved last, not only from what was opened, and it can happen again', async () => {
  const { server, store, write } = await open();
  let page = /** @type {any} */ (await store.save(write('Saved once')));
  for (const words of ['After the first publish', 'After the second']) {
    await theyPublish(server);
    const mine = write(words, page);
    assert.equal((await refusal(store.save(mine))).message, AGAIN);
    page = await store.save(mine);
    assert.equal(server.rows.draft.sections[0].blocks[1].text, words);
  }
});

test('a draft that was deleted, with the published page as the author started, is made anew too', async () => {
  const { server, store, write } = await open();
  server.rows.published = { ...copy(savedDraft()), _id: 'story', _rev: 'p1' };
  server.rows.draft = null;
  assert.equal((await refusal(store.save(write('My words')))).message, AGAIN);
  await store.save(write('My words'));
  assert.equal(server.rows.draft.sections[0].blocks[1].text, 'My words');
});

const words = (/** @type {any} */ row, /** @type {string} */ text, /** @type {string} */ rev) =>
  ({ ...withWords(row, text), _rev: rev });
const THEIRS = {
  'published with other words': (/** @type {any} */ rows) => {
    rows.published = { ...words(rows.draft, 'Their words', 'p9'), _id: 'story' };
    rows.draft = null;
  },
  'published with a later section changed': (/** @type {any} */ rows) => {
    rows.published = { ...copy(rows.draft), _id: 'story', _rev: 'p9' };
    rows.published.sections[1].blocks[1].text = 'Their words, further down';
    rows.draft = null;
  },
  'deleted, back at an older published page': (/** @type {any} */ rows) => { rows.draft = null; },
};
for (const [what, act] of Object.entries(THEIRS)) {
  test(`${what}: a conflict, and nothing is written, however often it is tried`, async () => {
    const { server, store, write } = await open();
    act(server.rows);
    const before = copy(server.rows);
    for (let i = 0; i < 3; i++) {
      server.log.length = 0;
      const error = await refusal(store.save(write(`Try ${i}`)));
      assert.deepEqual([error.name, error.message, error.rev], ['DraftConflict', CHANGED, before.published._rev]);
      assert.deepEqual(steps(server), ['draft', 'read']);
    }
    assert.deepEqual(copy(server.rows), before);
  });
}

test('somebody has already begun a new draft: a conflict, and theirs stands', async () => {
  const { server, store, write } = await open();
  await theyPublish(server);
  const theirs = { ...words(server.rows.published, 'Their new draft', 'd9'), _id: 'drafts.story' };
  server.hooks.before = (/** @type {any} */ call) => { if (call.method === 'GET') server.rows.draft = copy(theirs); };
  const error = await refusal(store.save(write('My words')));
  assert.deepEqual([error.name, error.message, error.rev], ['DraftConflict', CHANGED, 'd9']);
  assert.deepEqual(server.rows.draft, theirs);
});

const LATER = {
  'begins a draft': (/** @type {any} */ rows) => {
    rows.draft = { ...words(rows.published, 'Their words', 'd9'), _id: 'drafts.story' };
  },
  'publishes again': (/** @type {any} */ rows) => { rows.published = words(rows.published, 'Their words', 'p9'); },
};
for (const [what, act] of Object.entries(LATER)) {
  for (const when of ['before the author saves again', 'between the rehearsal and the save']) {
    test(`a second person ${what} after the read, ${when}: theirs stands, and mine is a conflict`, async () => {
      const { server, store, write } = await open();
      await theyPublish(server);
      const mine = write('My words');
      assert.equal((await refusal(store.save(mine))).message, AGAIN);
      if (when.startsWith('before')) act(server.rows);
      else {
        server.hooks.before = (/** @type {any} */ call) => {
          if (call.path === FIRST && !call.dry) { server.hooks.before = null; act(server.rows); }
        };
      }
      const error = await refusal(store.save(mine));
      assert.deepEqual([error.name, error.message], ['DraftConflict', CHANGED]);
      const theirs = server.rows.draft ?? server.rows.published;
      assert.equal(theirs.sections[0].blocks[1].text, 'Their words');
      const after = copy(server.rows);
      server.log.length = 0;
      assert.equal((await refusal(store.save(mine))).name, 'DraftConflict', 'until the page is opened again');
      assert.deepEqual(copy(server.rows), after);
      assert.ok(server.log.every(({ method }) => method === 'GET'), 'and nothing more is sent');
    });
  }
}

/** The read after the 404 is answered so. @param {ReturnType<typeof publisher>} server @param {() => any} answer */
const answerRead = (server, answer) => {
  server.hooks.answer = (/** @type {any} */ call, /** @type {() => any} */ run) =>
    call.method === 'GET' ? answer() : run();
};
test('no page, no right to open it, no answer and an answer nobody can read are each told plainly', async () => {
  const json = (/** @type {any} */ body, status = 200) => () => Response.json(body, { status });
  /** @type {[() => any, string, string][]} */ const cases = [
    [json({ result: null }), GONE, 'Error'], [json({}, 401), DENIED, 'Error'], [json({}, 403), DENIED, 'Error'],
    [() => { throw new TypeError('Failed to fetch'); }, SOON, 'Error'], [json({}, 503), SOON, 'Error'],
    [json({}, 408), SOON, 'Error'], [json({}, 429), SOON, 'Error'],
    [json({ error: { details: { retry_after: 40 } } }, 429), UNKNOWN('in 40 seconds'), 'Error'],
    [json({ result: { id: 'another' } }), CHANGED, 'DraftConflict'], [json({}, 404), CHANGED, 'DraftConflict'],
  ];
  for (const [answer, message, name] of cases) {
    const { server, store, write } = await open();
    await theyPublish(server);
    const before = copy(server.rows);
    answerRead(server, answer);
    const error = await refusal(store.save(write('My words')));
    assert.deepEqual([error.message, error.name, Boolean(error.unconfirmed)], [message, name, false]);
    assert.deepEqual(steps(server), ['draft', 'read']);
    assert.deepEqual(copy(server.rows), before);
    // Once it can be read, the author goes on from there. Nothing was guessed meanwhile.
    server.hooks.answer = null;
    assert.equal((await refusal(store.save(write('My words')))).message, AGAIN);
    await store.save(write('My words'));
    assert.equal(server.rows.draft.sections[0].blocks[1].text, 'My words');
  }
});

test('the save that makes the new draft gets no answer: the next one finds it, and makes no second one', async () => {
  const { server, store, write } = await open();
  await theyPublish(server);
  const mine = write('My words');
  await refusal(store.save(mine));
  server.hooks.answer = async (/** @type {any} */ call, /** @type {() => any} */ run) => {
    const answer = await run();
    if (call.path === FIRST && !call.dry) throw new TypeError('Failed to fetch');
    return answer;
  };
  assert.equal((await refusal(store.save(mine))).unconfirmed, true);
  server.hooks.answer = null;
  const { _rev } = server.rows.draft;
  await store.save(write('My words, and more'));
  assert.equal(server.log.at(-1)?.patch.ifRevisionID, _rev, 'on from the draft that was made');
  assert.equal(server.rows.draft.sections[0].blocks[1].text, 'My words, and more');
});

test('a draft that is still there as it was: something else said no, and the words are as before', async () => {
  const { server, store, write } = await open();
  server.hooks.answer = (/** @type {any} */ call, /** @type {() => any} */ run) =>
    call.method === 'POST' ? Response.json({}, { status: 404 }) : run();
  assert.match((await refusal(store.save(write('My words')))).message, /^Barkpark refused the request\. Check that/);
});

/** Waits until the page is being read after the 404. @param {ReturnType<typeof publisher>} server */
async function reading(server) {
  for (let i = 0; server.log.length < 2; i++) {
    assert.ok(i < 1000, 'the page is not read after the 404');
    await pause(2);
  }
}
/** An app on the SDK whose page somebody else has published.
 * `held` keeps the read after the 404 waiting until `go`. @param {any} t @param {boolean} [held] */
async function mounted(t, held = false) {
  const server = publisher(), host = document.createElement('div');
  document.body.append(host);
  const app = await mountAgilityEditor(host, { barkpark: server.options });
  t.after(() => { app.destroy(); host.remove(); });
  await theyPublish(server);
  let go = () => {};
  if (held) {
    const gate = new Promise((done) => { go = () => done(undefined); });
    server.hooks.before = (/** @type {any} */ call) => call.method === 'GET' ? gate : undefined;
  }
  const write = (/** @type {string} */ text) =>
    assert.ok(app.editor.apply({ op: 'patch-block', id: 'p1', set: { text } }, 'Edited'));
  const draft = () => server.rows.draft?.sections[0].blocks[1].text;
  return { server, app, write, reading: () => reading(server), draft, go: () => go() };
}
const ends = (/** @type {Promise<any>} */ saving) => saving.then(() => 'saved', ({ message }) => message);
const HEARD = ['draft', 'read'], MADE = [...HEARD, 'rehearsal', 'first'];

for (const more of [true, false]) {
  test(`SDK: saves that wait while the first is refused hear the same, ${more ? 'with words written meanwhile'
    : 'without a new word'}, and make no draft`, async (t) => {
    const { server, app, write, reading, go, draft } = await mounted(t, true);
    write('First');
    const first = ends(app.save());
    if (more) write('Second');
    const second = ends(app.save());
    await reading();
    if (more) write('Third');
    const third = ends(app.save());
    go();
    assert.deepEqual([await first, await second, await third], [AGAIN, AGAIN, AGAIN]);
    assert.deepEqual([steps(server), draft(), app.unsaved], [HEARD, undefined, true]);
    write('Fourth');
    await app.save();
    assert.deepEqual([steps(server), draft(), app.unsaved], [MADE, 'Fourth', false]);
  });
}

test('SDK: the next call after the message is sent, whoever makes it: no button and no key is needed', async (t) => {
  const { server, app, write, draft } = await mounted(t);
  write('My words');
  assert.equal(await ends(app.save()), AGAIN);
  assert.deepEqual([steps(server), draft()], [HEARD, undefined]);
  assert.equal(await ends(app.save()), 'saved');
  assert.deepEqual([steps(server), draft()], [MADE, 'My words']);
});

for (const later of [0, 1, 2]) {
  test(`SDK: a save asked for ${later} steps after the editor tells that the page changed hears the same`, async (t) => {
    const { server, app, write, draft } = await mounted(t);
    let heard = false, early = false;
    /** @type {Promise<any> | undefined} */ let asked;
    app.editor.addEventListener('bp-agility:reopen', async () => {
      for (let i = 0; i < later; i++) await null;
      early = !heard;
      asked = ends(app.save());
    }, { once: true });
    write('My words');
    await assert.rejects(app.save().finally(() => { heard = true; }), { message: AGAIN });
    assert.equal(await asked, AGAIN);
    assert.equal(early, true, 'nobody had heard it yet');
    assert.deepEqual([steps(server), draft()], [HEARD, undefined]);
  });
}

test('SDK: an editor that is taken down after the message leaves nothing listening', async (t) => {
  /** @type {Set<string>} */ const live = new Set(), window = /** @type {any} */ (document.defaultView);
  /** @type {any[]} */ const known = [];
  const name = (/** @type {any} */ on, /** @type {any[]} */ [type, run, how]) => {
    for (const one of [on, run]) if (!known.includes(one)) known.push(one);
    return [known.indexOf(on), type, known.indexOf(run), Boolean(how?.capture ?? how)].join();
  };
  const { app, write } = await mounted(t);
  for (const on of [window, document]) {
    const { addEventListener: add, removeEventListener: remove } = on;
    on.addEventListener = (/** @type {any[]} */ ...args) => { live.add(name(on, args)); return add.apply(on, args); };
    on.removeEventListener = (/** @type {any[]} */ ...args) => {
      live.delete(name(on, args));
      return remove.apply(on, args);
    };
    t.after(() => { delete on.addEventListener; delete on.removeEventListener; });
  }
  write('My words');
  const saves = [ends(app.save()), ends(app.save())];
  assert.deepEqual(await Promise.all(saves), [AGAIN, AGAIN]);
  app.destroy();
  assert.deepEqual([...live], []);
});

test('SDK: after the message the page is the published one, also when the words are undone', async (t) => {
  const { server, app, write, draft } = await mounted(t);
  let told = 0;
  app.editor.addEventListener('bp-agility:reopen', () => { told += 1; });
  assert.equal(app.published, false);
  write('My words');
  await ends(app.save());
  assert.deepEqual([app.published, told], [true, 1]);
  app.undo();
  assert.deepEqual([app.unsaved, app.published], [false, true]);
  await app.save();
  assert.ok(steps(server).every((step) => ['draft', 'read'].includes(step)), 'nothing was made');
  assert.deepEqual([draft(), app.published], [undefined, true]);
  app.redo();
  await app.save();
  assert.deepEqual([draft(), app.published], ['My words', false]);
});

test('SDK: the page opened again after the message is saved as any published page', async (t) => {
  const { app, write } = await mounted(t);
  write('My words');
  await ends(app.save());
  await app.reopen({ discard: true });
  assert.deepEqual([app.published, app.unsaved], [true, false]);
  await app.save();
  write('My words');
  assert.equal(await ends(app.save()), 'saved');
});

test('SDK: the words stay on the screen and unsaved, leaving warns, and the second save has them', async (t) => {
  const { server, app, write } = await mounted(t);
  write('My words');
  await assert.rejects(app.save(), { message: AGAIN, hear: true });
  assert.deepEqual([app.dirty, app.unsaved, app.editor.section.blocks[1].text], [true, true, 'My words']);
  await app.save();
  assert.deepEqual([app.dirty, app.unsaved, app.published], [false, false, false]);
  assert.equal(server.rows.draft.sections[0].blocks[1].text, 'My words');
  assert.ok(app.undo(), 'and Undo still has the step');
});

for (const when of ['while the page is read', 'after the message']) {
  test(`SDK: the message settles an earlier save without an answer; all undone ${when}: nothing is unsaved`,
    async (t) => {
      const server = publisher(), host = document.createElement('div');
      document.body.append(host);
      const app = await mountAgilityEditor(host, { barkpark: server.options });
      t.after(() => { app.destroy(); host.remove(); });
      server.hooks.answer = () => { throw new TypeError('Failed to fetch'); };
      assert.ok(app.editor.apply({ op: 'patch-block', id: 'p1', set: { text: 'My words' } }, 'Edited'));
      await assert.rejects(app.save(), { unconfirmed: true });
      server.hooks.answer = null;
      await theyPublish(server);
      let go = () => {};
      const gate = new Promise((done) => { go = () => done(undefined); });
      server.hooks.before = (/** @type {any} */ call) => call.method === 'GET' ? gate : undefined;
      const saving = ends(app.save());
      await reading(server);
      if (when.startsWith('while')) app.undo();
      assert.equal(app.unsaved, true, 'nobody knows yet');
      go();
      assert.equal(await saving, AGAIN);
      if (when.startsWith('after')) {
        assert.equal(app.unsaved, true, 'the words are still here, and aren’t saved');
        app.undo();
      }
      assert.equal(app.unsaved, false);
      assert.match(app.publishBlock, /^Readers already see this page/, 'the panel asks for no save');
      assert.deepEqual([steps(server), server.rows.draft], [HEARD, null], 'nothing is sent for it');
      app.redo();
      assert.equal(app.unsaved, true);
      await app.save();
      assert.deepEqual([server.rows.draft.sections[0].blocks[1].text, app.unsaved], ['My words', false]);
    });
}

test('Paper saves by itself, but never tries again by itself; more words, or Save, make the new draft', async (t) => {
  for (const how of ['more words', 'Save']) {
    const server = publisher();
    const { status, state, write, get } = await paper(t, /** @type {any} */ ({ options: server.options,
      page: { sections: [] } }));
    await theyPublish(server);
    write('My words');
    await state('error');
    assert.equal(status.textContent, 'Published page · ' + NOT_SAVED + AGAIN);
    assert.deepEqual(steps(server), ['draft', 'read']);
    await pause(1200);
    assert.deepEqual(steps(server), ['draft', 'read'], 'nothing is asked again');
    if (how === 'Save') get('#save').click(); else write('My words, and more');
    await state('saved');
    assert.deepEqual(steps(server), ['draft', 'read', 'rehearsal', 'first']);
    assert.match(server.rows.draft.sections[0].blocks[1].text, /^My words/);
  }
});

test('Paper: words written while the save was on its way start no save, and the message stands', async (t) => {
  for (const how of ['more words', 'Save']) {
    const server = publisher();
    const { status, state, write, get } = await paper(t, /** @type {any} */ ({ options: server.options,
      page: { sections: [] } }));
    await theyPublish(server);
    let go = () => {};
    const gate = new Promise((done) => { go = () => done(undefined); });
    server.hooks.before = (/** @type {any} */ call) => call.method === 'GET' ? gate : undefined;
    write('My words');
    await reading(server);
    write('My words, written meanwhile');
    go();
    await state('error');
    const told = 'Published page · ' + NOT_SAVED + AGAIN;
    assert.equal(status.textContent, told);
    await pause(1200);
    assert.deepEqual([steps(server), server.rows.draft], [HEARD, null]);
    assert.equal(status.textContent, told, 'the message is still there');
    if (how === 'Save') get('#save').click(); else write('My words, and more');
    await state('saved');
    assert.deepEqual(steps(server), MADE);
    assert.equal(server.rows.draft.sections[0].blocks[1].text,
      how === 'Save' ? 'My words, written meanwhile' : 'My words, and more');
  }
});

test('Paper: words undone while the save was on its way leave nothing to save again', async (t) => {
  const server = publisher();
  const { status, state, write, editor } = await paper(t, /** @type {any} */ ({ options: server.options,
    page: { sections: [] } }));
  await theyPublish(server);
  let go = () => {};
  const gate = new Promise((done) => { go = () => done(undefined); });
  server.hooks.before = (/** @type {any} */ call) => call.method === 'GET' ? gate : undefined;
  write('My words');
  await reading(server);
  editor.undo();
  go();
  for (let i = 0; status.dataset.state === 'pending' && i < 500; i++) await pause(2);
  assert.equal(status.textContent, 'Published page · No changes');
  await pause(500);
  assert.deepEqual([steps(server), server.rows.draft, status.textContent],
    [HEARD, null, 'Published page · No changes']);
});

for (const when of ['while the page is read', 'after the message']) {
  test(`Paper: an answer was lost, the page was published, and all is undone ${when}: nothing is left`, async (t) => {
    const server = publisher();
    const { status, state, write, editor, get, leave } = await paper(t, /** @type {any} */ ({
      options: server.options, page: { sections: [] } }));
    // The first save never gets there, and nobody hears so.
    server.hooks.answer = () => { throw new TypeError('Failed to fetch'); };
    write('My words');
    await state('error');
    assert.equal(leave(), true, 'it may have been stored');
    server.hooks.answer = null;
    await theyPublish(server);
    let go = () => {};
    const gate = new Promise((done) => { go = () => done(undefined); });
    server.hooks.before = (/** @type {any} */ call) => call.method === 'GET' ? gate : undefined;
    get('#save').click();
    await reading(server);
    if (when.startsWith('while')) editor.undo();
    go();
    for (let i = 0; status.dataset.state === 'pending' && i < 500; i++) await pause(2);
    if (when.startsWith('after')) {
      assert.deepEqual([status.textContent, leave()], ['Published page · ' + NOT_SAVED + AGAIN, true]);
      editor.undo();
    }
    assert.deepEqual([status.textContent, status.hasAttribute('data-not-saved'), leave()],
      ['Published page · No changes', false, false]);
    await pause(500);
    assert.deepEqual([steps(server), server.rows.draft], [HEARD, null], 'nothing more is sent');
    editor.redo();
    assert.equal(leave(), true, 'the words are back, and aren’t saved');
    await state('saved');
    assert.deepEqual([server.rows.draft.sections[0].blocks[1].text, leave()], ['My words', false]);
  });
}

test('Paper: Undo after the message shows the published page without changes, and Redo saves the words', async (t) => {
  const server = publisher();
  const { status, state, write, editor } = await paper(t, /** @type {any} */ ({ options: server.options,
    page: { sections: [] } }));
  await theyPublish(server);
  write('My words');
  await state('error');
  const said = state('saved');
  editor.undo();
  await said;
  assert.equal(status.textContent, 'Published page · No changes');
  assert.equal(server.rows.draft, null);
  // Redo is the author's next edit: the words are saved, and the message doesn't come back.
  /** @type {string[]} */ const told = [];
  const watch = new (/** @type {any} */ (document.defaultView)).MutationObserver(() => told.push(status.textContent));
  watch.observe(status, { childList: true, characterData: true, subtree: true });
  const saved = state('saved');
  editor.redo();
  await saved;
  watch.disconnect();
  assert.equal(server.rows.draft.sections[0].blocks[1].text, 'My words');
  assert.ok(!told.some((words) => words.includes('was published')), told.join(' | '));
});

test('Paper after somebody else’s version: one try for each edit, and nothing is written', async (t) => {
  const server = publisher();
  const { status, state, write } = await paper(t, /** @type {any} */ ({ options: server.options,
    page: { sections: [] } }));
  THEIRS['published with other words'](server.rows);
  const before = copy(server.rows);
  server.log.length = 0;
  write('My words');
  await state('error');
  assert.ok(status.textContent.startsWith('Barkpark draft · ' + NOT_SAVED + CHANGED), status.textContent);
  await pause(1200);
  assert.deepEqual(steps(server), ['draft', 'read']);
  assert.deepEqual(copy(server.rows), before);
});
