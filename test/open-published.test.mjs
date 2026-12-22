// A page that is published and has no draft: opened, changed and saved through the handle an app uses.
import assert from 'node:assert/strict';
import test from 'node:test';
import { barkparkDraft } from '@agility/editor/barkpark';
import { sameStored } from '../src/chrome/barkpark-write.js';
import { barkpark, contentOf, fullPage, publishedAgain, theirDraft, unsafe, withWords }
  from '../test-support/barkpark-rows.mjs';

const lost = () => { throw new TypeError('Failed to fetch'); };
/** @param {Parameters<typeof barkpark>[0]} [rows] */
async function open(rows) {
  const server = barkpark(rows);
  const store = barkparkDraft(server.options);
  const page = /** @type {any} */ (await store.load());
  const write = (/** @type {string} */ text, from = page) => {
    const next = structuredClone(from);
    next.section.blocks[1].text = text;
    return next;
  };
  return { server, store, page, write };
}
const refusal = (/** @type {Promise<any>} */ save) => save.then(() => assert.fail('it was saved'), error => error);

test('a published page opens, and opening it sends no save', async () => {
  const { server, store, page } = await open();
  assert.equal(page.draft, false);
  assert.equal(page.section.blocks[1].text, fullPage().sections[0].blocks[1].text);
  const same = await store.save(page);
  assert.equal(same.rev, page.rev, 'a save without a change is answered here');
  assert.equal(same.draft, false);
  assert.deepEqual(server.posts(), []);
  assert.equal(server.rows.draft, null);
});

test('the first change makes the draft, and nothing else on the page is different', async () => {
  const { server, store, write } = await open();
  const saved = /** @type {any} */ (await store.save(write('New words')));
  assert.deepEqual(server.rows.published, fullPage(), 'the published page is as it was');
  assert.deepEqual(contentOf(server.rows.draft), contentOf(withWords(fullPage(), 'New words')));
  assert.equal(JSON.stringify(server.rows.draft.sections[1]), JSON.stringify(fullPage().sections[1]),
    'a later section keeps its spelling and its order');
  assert.equal(saved.draft, true);
  assert.equal(saved.rev, server.rows.draft._rev);
  assert.equal(saved.toFix, undefined, 'Barkpark’s note that a draft was made is nothing to fix');
  assert.deepEqual(server.saves().map(({ patch }) => Object.keys(patch.set)), [['sections[0]']]);
  assert.deepEqual(unsafe(server.posts()), []);
  const again = /** @type {any} */ (await store.save(write('Newer words', saved)));
  assert.equal(server.rows.draft.sections[0].blocks[1].text, 'Newer words');
  assert.equal(server.rows.draft._rev, again.rev);
  assert.equal(server.saves().at(-1)?.patch.id, 'drafts.story');
  assert.deepEqual(server.rows.published, fullPage());
});

test('fields and values are sent only when they were changed', async () => {
  const { server, store, page } = await open();
  await store.save({ ...page, values: { ingress: 'Words' } });
  assert.deepEqual(server.saves()[0].patch.set, { values: { ingress: 'Words' } });
  assert.deepEqual(contentOf(server.rows.draft), contentOf({ ...fullPage(), values: { ingress: 'Words' } }));
});

test('a Barkpark that stores added types gets them in the edited section only', async () => {
  const { server, store, write } = await open({ storesAddedTypes: true });
  await store.save(write('New words'));
  assert.equal(server.rows.draft.sections[0].blocks[2]._type, 'relief', 'needs v0.2.44');
  assert.deepEqual(server.rows.draft.sections[1], fullPage().sections[1]);
});

for (const [who, change] of /** @type {[string, (server: any) => void][]} */ ([
  ['made a draft', server => { server.rows.draft = theirDraft(); }],
  ['published again', server => { server.rows.published = publishedAgain(); }],
])) {
  for (const when of ['before the save', 'between the rehearsal and the save']) {
    test(`somebody else ${who} ${when}: theirs stands, and the author is told`, async () => {
      const { server, store, write } = await open();
      const mine = write('My words');
      server.hooks.before = (/** @type {any} */ call) => {
        if (call.method === 'POST' && call.dry === (when === 'before the save')) {
          server.hooks.before = null;
          change(server);
        }
      };
      const error = await refusal(store.save(mine));
      assert.equal(error.name, 'DraftConflict');
      assert.match(error.message, /changed elsewhere, so your last edit wasn’t saved\. Your edits are still here\.$/);
      const { draft, published } = server.rows;
      assert.equal(error.rev, (draft ?? published)._rev);
      assert.deepEqual(draft, who === 'made a draft' ? theirDraft() : null);
      assert.deepEqual(published, who === 'made a draft' ? fullPage() : publishedAgain());
      assert.equal(mine.section.blocks[1].text, 'My words');
      assert.equal((await refusal(store.save(mine))).name, 'DraftConflict', 'and again, until the page is reopened');
      assert.deepEqual(unsafe(server.posts()), []);
    });
  }
}

/** Loses the answer to the next real save, after it was stored or before. */
function loseSave(/** @type {any} */ server, /** @type {boolean} */ stored) {
  server.hooks.answer = async (/** @type {any} */ call, /** @type {any} */ run) => {
    if (call.method !== 'POST' || call.dry) return run();
    server.hooks.answer = null;
    if (stored) await run();
    return lost();
  };
}
for (const stored of [true, false]) {
  test(`a lost answer, and the save ${stored ? 'arrived' : 'didn’t'}: the page is read before anything is sent`,
    async () => {
      const { server, store, write } = await open();
      loseSave(server, stored);
      assert.equal((await refusal(store.save(write('My words')))).unconfirmed, true);
      const before = server.log.length;
      const saved = /** @type {any} */ (await store.save(write('My words')));
      assert.equal(server.log[before].method, 'GET');
      assert.equal(server.saves().length, stored ? 1 : 2);
      assert.equal(saved.draft, true);
      assert.equal(saved.rev, server.rows.draft._rev);
      assert.deepEqual(contentOf(server.rows.draft), contentOf(withWords(fullPage(), 'My words')));
      assert.deepEqual(server.rows.published, fullPage());
      assert.deepEqual(unsafe(server.posts()), []);
    });
}

for (const times of [2, 3, 8]) {
  test(`${times} saves in a row without an answer, all stored or only the first: no conflict`, async () => {
    for (const all of [true, false]) {
      const { server, store, write } = await open();
      let saves = 0;
      server.hooks.answer = async (/** @type {any} */ call, /** @type {any} */ run) => {
        if (call.method !== 'POST' || call.dry) return run();
        saves += 1;
        if (all || saves === 1) await run();
        return lost();
      };
      // As an app does: each save starts from the page as it was opened, as no answer has come.
      for (let i = 1; i <= times; i += 1) {
        const error = await refusal(store.save(write(`Words ${i}`)));
        assert.deepEqual([error.name, error.unconfirmed], ['Error', true], `save ${i}`);
      }
      server.hooks.answer = null;
      const saved = /** @type {any} */ (await store.save(write('Last words')));
      assert.deepEqual([saved.draft, saved.rev], [true, server.rows.draft._rev]);
      assert.deepEqual(contentOf(server.rows.draft), contentOf({ ...withWords(fullPage(), 'Last words'),
        fields: [], values: {}, sections: server.rows.draft.sections }));
      assert.equal(server.rows.draft.sections[0].blocks[1].text, 'Last words');
      assert.deepEqual(server.rows.published, fullPage());
      assert.deepEqual(unsafe(server.posts()), []);
    }
  });
}

for (const when of ['after the two', 'between the two']) {
  for (const [what, theirs] of /** @type {[string, (mine: any) => any][]} */ ([
    ['other words', () => theirDraft()],
    ['the words of my first save again', (mine) => ({ ...mine, _rev: 'd9' })],
  ])) {
    // Between the two, the same words can't be told from my own save: nothing of anybody's is lost by taking them.
    if (when === 'between the two' && what !== 'other words') continue;
    test(`two saves without an answer, and somebody else’s change ${when}, ${what}: theirs stands`, async () => {
      const { server, store, write } = await open();
      loseSave(server, true);
      await refusal(store.save(write('One')));
      const first = structuredClone(server.rows.draft);
      if (when === 'after the two') {
        loseSave(server, true);
        assert.equal((await refusal(store.save(write('Two')))).unconfirmed, true);
        assert.equal(server.rows.draft.sections[0].blocks[1].text, 'Two');
      }
      server.rows.draft = theirs(first);
      const before = server.posts().length, mine = write('Three');
      for (let i = 0; i < 2; i += 1) {
        const error = await refusal(store.save(mine));
        assert.equal(error.name, 'DraftConflict');
        assert.match(error.message, /This page changed elsewhere/);
        assert.equal(error.rev, 'd9');
      }
      assert.equal(server.posts().length, before, 'nothing is sent');
      assert.deepEqual(server.rows.draft, theirs(first));
      assert.deepEqual(server.rows.published, fullPage());
      assert.equal(mine.section.blocks[1].text, 'Three');
    });
  }
}

/** The next real save is lost before it is stored, or held back until `late()`. */
function holdSave(/** @type {any} */ server) {
  /** @type {any} */ const held = { late: async () => {} };
  server.hooks.answer = async (/** @type {any} */ call, /** @type {any} */ run) => {
    if (call.method !== 'POST' || call.dry) return run();
    held.late = run;
    server.hooks.answer = null;
    return lost();
  };
  return held;
}

test('back at words that are stored already, a save on its way can’t arrive after “Saved”', async () => {
  const { server, store, write } = await open();
  loseSave(server, true);
  await refusal(store.save(write('One')));
  const held = holdSave(server);
  await refusal(store.save(write('Two')));
  const saved = await store.save(write('One'));
  await held.late();
  assert.equal(server.rows.draft.sections[0].blocks[1].text, 'One');
  assert.equal(saved.rev, server.rows.draft._rev);
});

test('back at the published words, a save on its way can’t arrive after “Saved” either', async () => {
  const { server, store, page, write } = await open();
  const held = holdSave(server);
  await refusal(store.save(write('One')));
  const saved = await store.save(page);
  await held.late();
  assert.equal(saved.rev, server.rows.draft._rev);
  assert.deepEqual(contentOf(server.rows.draft), contentOf(fullPage()));
  assert.deepEqual(server.rows.published, fullPage());
});

test('words of a save that can never arrive any more are somebody else’s when they turn up', async () => {
  const { server, store, write } = await open();
  loseSave(server, false);
  await refusal(store.save(write('One')));
  loseSave(server, true);
  await refusal(store.save(write('Two')));
  loseSave(server, false);
  await refusal(store.save(write('Three')));
  server.rows.draft = { ...withWords(server.rows.draft, 'One'), _rev: 'd9' };
  const theirs = structuredClone(server.rows.draft);
  assert.equal((await refusal(store.save(write('Four')))).name, 'DraftConflict');
  assert.deepEqual(server.rows.draft, theirs);
});

test('words given up by opening the page again are somebody else’s when they turn up', async () => {
  const { server, store, write } = await open();
  loseSave(server, false);
  await refusal(store.save(write('One')));
  const again = await store.load();
  server.rows.draft = { ...withWords(fullPage(), 'One'), _id: 'drafts.story', _rev: 'd9' };
  const theirs = structuredClone(server.rows.draft);
  assert.equal((await refusal(store.save(write('Two', again)))).name, 'DraftConflict');
  assert.deepEqual(server.rows.draft, theirs);
});

for (const [how, prepare] of /** @type {[string, (server: any, take: () => void) => void][]} */ ([
  ['the rehearsal', (server, take) => { server.hooks.before = (/** @type {any} */ call) => call.dry && take(); }],
  ['the save', (server, take) => {
    server.hooks.before = (/** @type {any} */ call) => call.method === 'POST' && !call.dry && take();
  }],
  ['an answer without a version', (server, take) => {
    server.hooks.answer = async (/** @type {any} */ call, /** @type {any} */ run) => {
      const response = await run();
      if (call.method !== 'POST' || call.dry) return response;
      take();
      return Response.json({ results: [{ id: 'drafts.story' }] });
    };
  }],
])) {
  test(`a conflict found by ${how} stands: nothing more is sent, not after Undo either, until opened`, async () => {
    const { server, store, page, write } = await open();
    prepare(server, () => { server.rows.draft = theirDraft(); });
    assert.equal((await refusal(store.save(write('Mine')))).name, 'DraftConflict');
    Object.assign(server.hooks, { before: null, answer: null });
    const before = server.log.length;
    for (const next of [write('Mine 2'), page]) {
      const error = await refusal(store.save(next));
      assert.deepEqual([error.name, error.rev], ['DraftConflict', 'd9']);
    }
    assert.equal(server.log.length, before);
    assert.deepEqual(server.rows.draft, theirDraft());
    const again = /** @type {any} */ (await store.load());
    await store.save(write('After opening', again));
    assert.equal(server.rows.draft.sections[0].blocks[1].text, 'After opening');
  });
}

test('a page without a change isn’t called unchanged when somebody else has been there', async () => {
  const { server, store, page } = await open();
  server.rows.draft = theirDraft();
  assert.equal((await refusal(store.save(page))).name, 'DraftConflict');
  assert.deepEqual(server.posts(), []);
});

test('a draft somebody deleted is no publish: the author is told, and no late save makes “Saved” untrue', async () => {
  for (const text of ['Start', 'Four']) {
    const { server, store, page, write } = await open();
    const start = page.section.blocks[1].text, held = holdSave(server);
    await refusal(store.save(write('One')));
    loseSave(server, true);
    await refusal(store.save(page));
    loseSave(server, false);
    await refusal(store.save(write('Two')));
    server.rows.draft = null;
    const before = server.posts().length;
    assert.equal((await refusal(store.save(write(text === 'Start' ? start : text)))).name, 'DraftConflict');
    assert.equal(server.posts().length, before);
    // Opened again, the page is back at its old version, where the first save can still arrive.
    const again = await store.load();
    const saved = /** @type {any} */ (await store.save(again));
    await held.late();
    assert.equal(server.rows.draft.sections[0].blocks[1].text, start);
    assert.equal(saved.rev, server.rows.draft._rev);
  }
});

test('an answer to the rehearsal that can’t be read is no save that may have arrived', async () => {
  const { server, store, page, write } = await open();
  server.hooks.answer = (/** @type {any} */ call, /** @type {any} */ run) =>
    call.dry ? new Response('<html>') : run();
  const error = await refusal(store.save(write('One')));
  assert.equal(Boolean(error.unconfirmed), false);
  assert.equal(error.message, 'Barkpark’s answer couldn’t be read. Try again in a moment.');
  server.hooks.answer = null;
  assert.equal(/** @type {any} */ (await store.save(page)).draft, false);
  assert.equal(server.rows.draft, null);
});

/** The next real save is stored and answered without a version. Then `change` happens, before the page is read. */
function answerWithoutVersion(/** @type {any} */ server, /** @type {() => void} */ change) {
  server.hooks.answer = async (/** @type {any} */ call, /** @type {any} */ run) => {
    if (call.method !== 'POST' || call.dry) return run();
    server.hooks.answer = null;
    await run();
    change();
    return Response.json({ results: [{ id: 'drafts.story' }] });
  };
}
const publishDraft = (/** @type {any} */ server) => {
  server.rows.published = { ...server.rows.draft, _id: 'story', _rev: 'p3' };
  server.rows.draft = null;
};
const deleteDraft = (/** @type {any} */ server) => { server.rows.draft = null; };

for (const [what, change, words] of /** @type {[string, (server: any) => void, string][]} */ ([
  ['published', publishDraft, 'Mine'],
  ['deleted', deleteDraft, fullPage().sections[0].blocks[1].text],
])) {
  // As Agility sends a page: with `fields` and `values`, so that what is read back can be the same.
  const whole = () => ({ ...fullPage(), fields: [], values: {} });
  const drafted = () => open({ published: whole(), draft: { ...theirDraft(), fields: [], values: {} } });
  test(`a draft ${what} right after a save without a version: a conflict, not “Saved”, and not stuck`, async () => {
    const { server, store, write } = await drafted();
    answerWithoutVersion(server, () => change(server));
    const error = await store.save(write(words)).then((saved) => assert.fail(`saved: ${saved.rev}`), (reason) => reason);
    assert.equal(error.name, 'DraftConflict');
    assert.doesNotMatch((await refusal(store.save(write('After')))).message, /Open the page before saving/);
    const again = /** @type {any} */ (await store.load());
    assert.equal((await store.save(write('After', again))).rev, server.rows.draft._rev);
  });
  test(`a draft ${what} after a lost answer: reconcile says it isn’t there as a draft`, async () => {
    const { server, store, write } = await drafted();
    loseSave(server, true);
    const mine = write(words);
    await refusal(store.save(mine));
    change(server);
    const { landed, draft } = await store.reconcile(mine);
    assert.deepEqual([landed, draft], [false, mine]);
  });
}

test('a draft deleted right after a save without a version: a late save can’t make “Saved” untrue', async () => {
  const { server, store, page, write } = await open({ published: { ...fullPage(), fields: [], values: {} } });
  const held = holdSave(server);
  await refusal(store.save(write('One')));
  loseSave(server, true);
  await refusal(store.save(page));
  loseSave(server, false);
  await refusal(store.save(write('Two')));
  answerWithoutVersion(server, () => deleteDraft(server));
  assert.equal((await refusal(store.save(page))).name, 'DraftConflict');
  await held.late();
  const before = server.log.length;
  assert.equal((await refusal(store.save(page))).name, 'DraftConflict');
  assert.equal(server.log.length, before);
});

test('a first draft deleted right after an answer without a version is not made again', async () => {
  const { server, store, write } = await open();
  loseSave(server, false);
  await refusal(store.save(write('One')));
  answerWithoutVersion(server, () => deleteDraft(server));
  assert.equal((await refusal(store.save(write('Two')))).name, 'DraftConflict');
  assert.equal(server.rows.draft, null);
});

test('a second save that arrives late, on top of the draft: the same', async () => {
  const { server, store, write } = await open();
  loseSave(server, true);
  await refusal(store.save(write('One')));
  const held = holdSave(server);
  await refusal(store.save(write('Two')));
  server.hooks.before = async (/** @type {any} */ call) => {
    if (call.method === 'POST') { server.hooks.before = null; await held.late(); }
  };
  const before = server.posts().length;
  assert.equal((await refusal(store.save(write('Three')))).name, 'DraftConflict');
  assert.equal(server.posts().length, before + 1);
  assert.equal(server.rows.draft.sections[0].blocks[1].text, 'Two');
});

const theirs = (/** @type {any} */ server, /** @type {string} */ words) => {
  server.rows.draft = { ...withWords(server.rows.draft, words), _rev: 'o99' };
};
for (const [what, words, change] of /** @type {[string, string, (server: any) => void][]} */ ([
  ['somebody writes over it', 'Three', (server) => theirs(server, 'Two')],
  ['somebody writes over it and publishes', 'Three', (server) => { theirs(server, 'Two'); publishDraft(server); }],
  ['somebody publishes it', 'Two', publishDraft],
  ['it held the words from before, and somebody publishes it', 'One', publishDraft],
])) {
  test(`stored without a version while an older save has no answer, and ${what}: theirs stands`, async () => {
    const { server, store, write } = await open({ published: { ...fullPage(), fields: [], values: {} } });
    loseSave(server, true);
    await refusal(store.save(write('One')));
    loseSave(server, false);
    await refusal(store.save(write('Two')));
    answerWithoutVersion(server, () => change(server));
    const sent = server.saves().length;
    assert.equal((await refusal(store.save(write(words)))).name, 'DraftConflict');
    assert.equal(server.saves().length, sent + 1, 'one press, one save');
    const { draft, published } = structuredClone(server.rows), before = server.log.length;
    assert.equal((await refusal(store.save(write('Four')))).name, 'DraftConflict');
    assert.equal(server.log.length, before);
    assert.deepEqual([server.rows.draft, server.rows.published], [draft, published]);
  });
}

/** A page where a `_type` is somebody's own: on a block, and on an object in `values`. */
const typed = () => {
  const page = { ...fullPage(), fields: [], values: { callout: { _type: 'info', text: 'Note' } } };
  page.sections[0].blocks[2]._type = 'relief';
  return page;
};
const TYPES = /** @type {[string, (page: any, type: string) => void][]} */ ([
  ['in a value', (page, type) => { page.values.callout._type = type; }],
  ['on a block', (page, type) => { (page.section ?? page.sections[0]).blocks[2]._type = type; }],
]);
for (const [where, retype] of TYPES) {
  const theirs = (/** @type {any} */ server) => {
    server.rows.draft = { ...structuredClone(server.rows.draft), _rev: 'o99' };
    retype(server.rows.draft, 'other');
  };
  test(`somebody changes only a \`_type\` ${where}, right after a save without a version: theirs stands`, async () => {
    const { server, store, write } = await open({ published: typed(), draft: { ...typed(), _id: 'drafts.story' } });
    answerWithoutVersion(server, () => theirs(server));
    assert.equal((await refusal(store.save(write('Edited')))).name, 'DraftConflict');
    const mine = write('Edited');
    assert.deepEqual(await store.reconcile(mine), { landed: false, draft: mine });
  });
  test(`the author changes only a \`_type\` ${where} of a published page: it is saved`, async () => {
    const { server, store, page } = await open({ published: typed() });
    const next = structuredClone(page);
    retype(next, 'mine');
    assert.equal(/** @type {any} */ (await store.save(next)).draft, true);
    const expected = typed();
    retype(expected, 'mine');
    assert.deepEqual(contentOf(server.rows.draft), contentOf(expected));
  });
  test(`somebody stores my words with another \`_type\` ${where}: that is no save of mine`, async () => {
    const { server, store, write } = await open({ published: typed() });
    loseSave(server, true);
    await refusal(store.save(write('One')));
    theirs(server);
    const { draft } = structuredClone(server.rows);
    assert.equal((await refusal(store.save(write('Two')))).name, 'DraftConflict');
    assert.deepEqual(server.rows.draft, draft);
  });
}

test('only a `_type` added to a section or a block is overlooked', () => {
  const page = (/** @type {any} */ change = {}) => ({
    sections: [{ id: 's', blocks: [{ id: 'b', kind: 'x', rows: [{ a: 1 }], ...change.block }], ...change.section }],
    fields: [{ name: 'f', ...change.field }],
    values: { body: { blocks: [{ id: 'v', ...change.value }] }, ...change.values } });
  const type = { _type: 'x' }, same = (/** @type {any} */ sent, /** @type {any} */ read) =>
    sameStored(page(sent), page(read));
  assert.equal(same({}, {}), true);
  assert.equal(same({}, { block: type, section: type }), true, 'added');
  assert.equal(same({ block: type }, { block: type }), true, 'kept');
  for (const [sent, read] of [[{ block: type }, {}], [{ block: type }, { block: { _type: 'y' } }],
    [{ section: type }, {}],
    [{}, { block: { _type: null } }], [{}, { field: type }], [{}, { value: type }], [{}, { values: type }],
    [{}, { block: { rows: [{ a: 1, _type: 'row' }] } }], [{}, { block: { ...type, more: 1 } }]])
    assert.equal(same(sent, read), false, JSON.stringify([sent, read]));
});

test('a new block without `_type`, stored on the draft without a version, is no conflict', async () => {
  const { server, store, write } = await open({ published: { ...fullPage(), fields: [], values: {} } });
  loseSave(server, true);
  await refusal(store.save(write('One')));
  const mine = write('Two');
  mine.section.blocks[2] = { id: 'img', type: 'acme-chart', kind: 'bar' };
  answerWithoutVersion(server, () => {});
  assert.equal((await store.save(mine)).rev, server.rows.draft._rev);
});

test('a type the read adds to a new block is no conflict after a lost answer', async () => {
  const { server, store, write } = await open();
  const mine = write('My words');
  mine.section.blocks[2] = { id: 'img', type: 'acme-chart', kind: 'bar' };
  loseSave(server, true);
  await refusal(store.save(mine));
  const saved = await store.save(mine);
  assert.equal(saved.rev, server.rows.draft._rev);
  assert.equal(server.saves().length, 1);
});

test('after a lost answer, words written since are saved on top of the draft that arrived', async () => {
  const { server, store, write } = await open();
  loseSave(server, true);
  await refusal(store.save(write('My words')));
  await store.save(write('My words, and more'));
  assert.equal(server.rows.draft.sections[0].blocks[1].text, 'My words, and more');
  assert.equal(server.saves().at(-1)?.patch.id, 'drafts.story');
});

test('a save that arrives late, after the page was read: one press is one try, and nothing is lost', async () => {
  const { server, store, write } = await open();
  const held = holdSave(server);
  await refusal(store.save(write('My words')));
  server.hooks.before = async (/** @type {any} */ call) => {
    if (call.method === 'POST') { server.hooks.before = null; await held.late(); }
  };
  const before = server.posts().length, mine = write('My words, and more');
  assert.equal((await refusal(store.save(mine))).name, 'DraftConflict');
  assert.equal(server.posts().length, before + 1, 'nothing is sent again by itself');
  assert.equal(server.rows.draft.sections[0].blocks[1].text, 'My words');
  assert.equal(mine.section.blocks[1].text, 'My words, and more');
  const again = /** @type {any} */ (await store.load());
  await store.save(write('My words, and more', again));
  assert.equal(server.rows.draft.sections[0].blocks[1].text, 'My words, and more');
});

test('a lost answer and somebody else’s draft is a conflict, and nothing is sent', async () => {
  const { server, store, write } = await open();
  loseSave(server, false);
  await refusal(store.save(write('My words')));
  server.rows.draft = theirDraft();
  const before = server.posts().length;
  assert.equal((await refusal(store.save(write('My words')))).name, 'DraftConflict');
  assert.equal(server.posts().length, before);
  assert.deepEqual(server.rows.draft, theirDraft());
});

// The same is read when the save changed the published page itself (test/open-published-guards.test.mjs).
test('a draft that nobody confirmed and somebody published: the author is told, and goes on after opening it', async () => {
  const { server, store, write } = await open();
  loseSave(server, true);
  await refusal(store.save(write('My words')));
  server.rows.published = { ...server.rows.draft, _id: 'story', _rev: 'p2' };
  server.rows.draft = null;
  const error = await refusal(store.save(write('My words')));
  assert.match(error.message, /An edit you saved here is public.*until the page is opened again/);
  assert.equal(server.rows.draft, null);
  const opened = /** @type {any} */ (await store.load());
  assert.deepEqual([opened.draft, opened.rev, opened.section.blocks[1].text], [false, 'p2', 'My words']);
  await store.save(write('More', opened));
  assert.equal(server.rows.draft.sections[0].blocks[1].text, 'More');
});

test('a confirmed draft that somebody published is no conflict', async () => {
  const { server, store, write } = await open();
  const mine = await store.save(write('My words'));
  server.rows.published = { ...server.rows.draft, _id: 'story', _rev: 'p2' };
  server.rows.draft = null;
  const again = /** @type {any} */ ({ ...mine, draft: false, rev: 'p1' });
  const saved = /** @type {any} */ (await store.save(again));
  assert.deepEqual([saved.draft, saved.rev], [false, 'p2']);
  await store.save(write('More', saved));
  assert.equal(server.rows.draft.sections[0].blocks[1].text, 'More');
});

test('reconcile says whether a first save arrived, and sends nothing', async () => {
  for (const stored of [true, false]) {
    const { server, store, write } = await open();
    loseSave(server, stored);
    const mine = write('My words');
    await refusal(store.save(mine));
    const before = server.posts().length;
    const { landed, draft } = await store.reconcile(mine);
    assert.equal(landed, stored);
    assert.equal(draft.rev, stored ? server.rows.draft._rev : 'p1');
    assert.equal(server.posts().length, before);
  }
});

test('a page with a draft opens and saves as before', async () => {
  const { server, store, page, write } = await open({ draft: theirDraft() });
  assert.equal(page.draft, true);
  await store.save(write('New words'));
  const [save] = server.posts();
  assert.equal(server.posts().length, 1);
  assert.equal(save.path, '/w/w/p/p/v2025-02-19/data/mutate/test');
  assert.deepEqual(Object.keys(save.patch), ['id', 'ifRevisionID', 'set']);
  assert.deepEqual(Object.keys(save.patch.set), ['sections', 'fields', 'values']);
  assert.deepEqual(server.rows.published, fullPage());
});
