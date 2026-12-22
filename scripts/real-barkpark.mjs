// Asks a real Barkpark what test-support/barkpark-rows.mjs says it does: a published page without a draft is opened,
// changed and saved with the editor's own handle, on made-up pages, and the stored documents are compared whole.
//   node scripts/real-barkpark.mjs
// From the environment: BARKPARK_API (`<url>/w/<workspace>/p/<project>/v1`), EDITOR_KEY (reads and saves drafts) and
// PUBLISHER_KEY (may also publish). No key is printed. The server must have the page `home` and, of a type with
// `liveEdit`, `live-home`, and it must be on this machine, as pages are made and published here. No check is skipped.
import assert from 'node:assert/strict';
import { answers, ask, contentOf, dataset, edited, editor, expected, faults, handle, lost, page, publisher, refusal,
  row } from './lib/real-barkpark.mjs';

/** @type {string[]} what a check wants shown */ let notes = [];

/** @type {[string, () => Promise<void>][]} */
const checks = [
  ['opening, and saving without a change, stores nothing', async () => {
    const { draftId, save, opened, wire, same } = await page();
    await save(opened);
    assert.equal(wire.posts, 0);
    assert.equal(await row(draftId), null);
    await same();
  }],
  ['the first change makes the draft; the rest of the page and the published page are unchanged', async () => {
    const { draftId, save, load, opened, before, same } = await page();
    const saved = /** @type {any} */ (await save(edited(opened, 'New words')));
    const draft = await row(draftId);
    assert.deepEqual(contentOf(draft), expected(before, 'New words'));
    assert.equal(JSON.stringify(draft.sections[1]), JSON.stringify(before.sections[1]));
    assert.deepEqual([saved.draft, saved.rev, saved.toFix], [true, draft._rev, undefined]);
    await same();
    await save(edited(saved, 'Newer words'));
    assert.equal(/** @type {any} */ (await load()).section.blocks[1].text, 'Newer words');
    await same();
  }],
  ['the seeded page `home`, with a field and a bound block, keeps all it holds', async () => {
    const before = await row('home'), { load, save } = handle('home');
    await save(edited(await load(), 'New words'));
    assert.deepEqual(contentOf(await row('drafts.home')), expected(before, 'New words'));
    assert.equal(JSON.stringify(await row('home')), JSON.stringify(before));
  }],
  ['`_type` on blocks: as stored, and as GROQ reads it, before and after the first save', async () => {
    const { id, draftId, save, opened } = await page();
    const types = (/** @type {any} */ doc) => doc.sections.map((/** @type {any} */ section) =>
      [section._type ?? null, ...section.blocks.map((/** @type {any} */ block) => block._type ?? null)]);
    const was = types(await row(id));
    await save(edited(opened, 'New words'));
    assert.deepEqual(types(await row(draftId)), was);
    notes.push(`stored ${JSON.stringify(was)}`, `read with GROQ ${JSON.stringify(types(opened))}`);
  }],
  ['the rehearsal stores nothing', async () => {
    const { id, draftId, save, opened, wire, same } = await page();
    let seen = 0;
    wire.on = async ({ dry, send }) => {
      const response = await send();
      if (!dry) return response;
      const answer = await response.clone().json();
      assert.equal(answer.dryRun, true);
      assert.equal(answer.results[0].id, draftId);
      assert.equal(await row(draftId), null, 'no draft after the rehearsal');
      await same();
      const { data } = await ask(`/data/history/${dataset}/page/${id}`);
      assert.ok(!JSON.stringify(data).includes('New words'), 'nor a trace in the history');
      seen += 1;
      return response;
    };
    await save(edited(opened, 'New words'));
    assert.equal(seen, 1);
    assert.ok(await row(draftId));
  }],
  ...['before the rehearsal', 'between the rehearsal and the save'].flatMap((when) =>
    /** @type {[string, () => Promise<void>][]} */ (['a draft', 'a new publish'].map((what) => [
      `${what} by somebody else ${when} stands, with a 412`, async () => {
        const { id, draftId, save, opened, wire, theirDraft, publishAgain } = await page();
        /** @type {any[]} */ let theirs = [];
        /** @type {number[]} */ const statuses = [];
        wire.on = async ({ dry, send }) => {
          if (dry === (when === 'before the rehearsal')) {
            await (what === 'a draft' ? theirDraft() : publishAgain());
            theirs = [await row(id), await row(draftId)];
          }
          const response = await send();
          statuses.push(response.status);
          return response;
        };
        const error = await refusal(save(edited(opened, 'My words')));
        assert.equal(error.name, 'DraftConflict');
        assert.equal(statuses.at(-1), 412);
        assert.equal(error.rev, (theirs[1] ?? theirs[0])._rev);
        assert.deepEqual([await row(id), await row(draftId)], theirs);
      }]))),
  ['two savers at once, both rehearsed: one draft, and the other is told', async () => {
    for (let i = 0; i < 5; i += 1) {
      const { id, draftId, opened, before, same } = await page();
      const both = [handle(id), handle(id)];
      /** @type {(() => void)[]} */ const waiting = [];
      const saves = both.map(async ({ load, save, wire }, n) => {
        wire.on = async ({ dry, send }) => {
          if (!dry) await new Promise((go) => { if (waiting.push(() => go(null)) === 2) waiting.forEach((f) => f()); });
          return send();
        };
        await load();
        return save(edited(opened, `Saver ${n}`));
      });
      const results = await Promise.allSettled(saves);
      const won = results.findIndex(({ status }) => status === 'fulfilled');
      const other = /** @type {any} */ (results[1 - won]);
      assert.equal(other.status, 'rejected', 'only one was saved');
      assert.equal(other.reason.name, 'DraftConflict', other.reason.message);
      assert.deepEqual(contentOf(await row(draftId)), expected(before, `Saver ${won}`));
      await same();
    }
  }],
  ...[true, false].map((stored) => /** @type {[string, () => Promise<void>]} */ ([
    `a lost answer, and the save ${stored ? 'arrived: no conflict' : 'arrives after the reading: one try, a 412'}`,
    async () => {
      const { draftId, save, opened, wire, before, same } = await page();
      /** @type {any} */ let late;
      wire.on = async ({ dry, send }) => {
        if (dry) return send();
        if (stored) await send(); else late = send;
        return lost();
      };
      const mine = edited(opened, 'My words');
      assert.equal((await refusal(save(mine))).unconfirmed, true);
      const posts = wire.posts;
      wire.on = async ({ send }) => { if (late) { await late(); late = null; } return send(); };
      if (stored) {
        const { rev } = await save(mine);
        assert.equal(wire.posts, posts, 'nothing was sent again');
        assert.equal(rev, (await row(draftId))._rev);
      } else {
        assert.equal((await refusal(save(mine))).name, 'DraftConflict');
        assert.equal(wire.posts, posts + 1, 'nothing is sent again by itself');
      }
      const draft = await row(draftId);
      assert.deepEqual(contentOf(draft), expected(before, 'My words'));
      await same();
    }])),
  ['three saves in a row without an answer: the next one goes on top, and somebody else’s change still stands',
    async () => {
      const { draftId, save, opened, wire, before, same } = await page();
      wire.on = async ({ dry, send }) => { const response = await send(); return dry ? response : lost(); };
      for (const text of ['One', 'Two', 'Three'])
        assert.equal((await refusal(save(edited(opened, text)))).unconfirmed, true, text);
      wire.on = null;
      await save(edited(opened, 'Last words'));
      assert.equal((await row(draftId)).sections[0].blocks[1].text, 'Last words');
      // From the second save on it is a draft like any other: every section is sent, as the editor reads it.
      assert.deepEqual((await row(draftId)).sections[1], opened.sections[1]);
      wire.on = async ({ dry, send }) => { const response = await send(); return dry ? response : lost(); };
      await refusal(save(edited(opened, 'Lost words')));
      const { status } = await ask(`/data/mutate/${dataset}`, { mutations: [{ patch: { id: draftId, type: 'page',
        set: { sections: expected(before, 'Theirs').sections } } }] });
      assert.equal(status, 200);
      const theirs = await row(draftId);
      wire.on = null;
      assert.equal((await refusal(save(edited(opened, 'Mine')))).name, 'DraftConflict');
      assert.deepEqual(await row(draftId), theirs);
      await same();
    }],
  ['back at words that are stored, a save on its way can’t arrive after “Saved”', async () => {
    const { draftId, save, opened, wire, same } = await page();
    wire.on = async ({ dry, send }) => { const response = await send(); return dry ? response : lost(); };
    await refusal(save(edited(opened, 'One')));
    /** @type {any} */ let late;
    wire.on = async ({ dry, send }) => { if (dry) return send(); late = send; return lost(); };
    await refusal(save(edited(opened, 'Two')));
    wire.on = null;
    const saved = await save(edited(opened, 'One'));
    assert.equal((await late()).status, 412);
    const draft = await row(draftId);
    assert.deepEqual([draft._rev, draft.sections[0].blocks[1].text], [saved.rev, 'One']);
    await same();
  }],
  ['liveEdit: the rehearsal shows it, and nothing is saved with either key', async () => {
    const id = 'live-home', before = JSON.stringify(await row(id, 'livePage'));
    for (const key of [editor, publisher]) {
      const { load, save, wire } = handle(id, key, 'livePage');
      const { message } = await refusal(save(edited(await load(), 'My words')));
      notes.push(`${key === editor ? 'editor' : 'publisher'}: ${message}`);
      assert.match(message, /have no drafts in Barkpark/);
      assert.equal(wire.posts, 1, 'only the rehearsal was sent');
      assert.equal(JSON.stringify(await row(id, 'livePage')), before);
      assert.equal(await row(`drafts.${id}`, 'livePage'), null);
    }
  }],
  ['a wrong key and a missing page each say it plainly', async () => {
    assert.match((await refusal(handle('home', 'not-a-key').load())).message, /not authorized to open this page/);
    assert.match((await refusal(handle('no-such-page').load())).message, /no page here that you can open/);
  }],
];

const clean = (/** @type {any} */ value) => String(value).replaceAll(editor, '***').replaceAll(publisher, '***');
let failed = 0;
for (const [name, check] of checks) {
  notes = [];
  /** @type {any} */ let error = await check().then(() => null, (reason) => reason ?? new Error('failed'));
  error = faults.splice(0)[0] ?? error;
  if (error) failed += 1;
  console.log(`${error ? 'not ok' : 'ok    '}  ${name}`);
  for (const line of [...notes, ...(error ? clean(error.stack ?? error).slice(0, 1500).split('\n') : [])]) {
    console.log(`        ${clean(line)}`);
  }
}
for (const [kind, data] of answers) console.log(`answer  ${kind}: ${clean(JSON.stringify(data)).slice(0, 2000)}`);
console.log(`${checks.length - failed} of ${checks.length} checks passed`);
process.exit(failed ? 1 : 0);
