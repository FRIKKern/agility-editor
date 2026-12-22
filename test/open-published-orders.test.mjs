// Thousands of random orders of saving, losing answers, undoing, opening again and somebody else's changes, against the
// stand-in for Barkpark, where every save lands only on the version it names. After each order everything that was
// delayed lands, and then three things must hold:
//   overwritten   nobody else's version was replaced, unless the author had opened that version
//   not saved     when "Saved" was the last thing said and nobody else came after, the page is as on the screen; and
//                 after "No changes", no save of the author's own turns up
//   false alarm   "changed elsewhere" is said only when somebody else did something, or an old save of the author's
//                 arrived after they had opened the page again. Counted apart for a page that has a draft already,
//                 which blames somebody else after one lost answer, as before this change
// The seed is fixed, so the ordinary run is the same each time. To run more, and to see the shortest order of each kind:
//   ORDERS=50000 SEED=2 SHOW=1 node --test test/open-published-orders.test.mjs
// One case is accepted and counted: somebody else stores exactly the words of a save that may still arrive for all the
// author can know. The two can't be told apart.
import assert from 'node:assert/strict';
import test from 'node:test';
import { barkparkDraft } from '@agility/editor/barkpark';
import { barkpark, fullPage, unsafe } from '../test-support/barkpark-rows.mjs';

const ORDERS = Number(process.env.ORDERS ?? 2000), SEED = Number(process.env.SEED ?? 1);
/** A small random number generator, so that an order can be run again from its number. @param {number} seed */
function dice(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const wordsOf = (/** @type {any} */ row) => row.sections[0].blocks[1].text;

/** One order. @param {number} seed @param {'published' | 'draft'} state */
async function run(seed, state) {
  const next = dice(seed), pick = (/** @type {any[]} */ list) => list[Math.floor(next() * list.length)];
  const start = fullPage(), server = barkpark(state === 'draft'
    ? { draft: { ...start, _id: 'drafts.story', _rev: 'd0' } } : {});
  const { rows, hooks } = server, store = barkparkDraft(server.options), steps = /** @type {string[]} */ ([]);
  const found = { overwritten: 0, 'not saved': 0, 'false alarm': 0, 'false alarm on a draft': 0,
    accepted: 0, published: 0 };
  const current = () => rows.draft ?? rows.published;
  /** Versions somebody else made, and whether the author can't tell them from a save of their own. */
  const theirs = new Map();
  /** What the author sent without an answer, by the version it was for. @type {{ rev: string, words: string }[]} */
  let unanswered = [];
  /** @type {(() => Promise<void>)[]} */ let delayed = [];
  let others = 0, made = 0, reopened = false, seen = current()._rev;
  const opened = new Set([seen]);
  // The author's app: what it has on the screen, what it last heard, and what it says.
  /** @type {any} */ let page = await store.load();
  let screen = wordsOf(start), confirmed = screen, openedWith = screen, stored = screen, said = '', saidAt = -1;
  const texts = [screen], sentWords = /** @type {string[]} */ ([]);

  const store1 = async (/** @type {any} */ call, /** @type {() => Promise<Response>} */ run) => {
    const before = current(), other = theirs.get(before._rev), response = await run();
    // The page published with just the words the author opened or last stored. It stays published, and a draft on top
    // of it is no surprise to anybody.
    const known = !before._id.startsWith('drafts.') && [openedWith, stored].includes(wordsOf(before));
    if (response.ok && !call.dry) stored = wordsOf(current());
    if (response.ok && !call.dry && other && !opened.has(before._rev) && !known) {
      if (other.twin) found.accepted += 1; else found.overwritten += 1;
    }
    return response;
  };
  hooks.answer = async (/** @type {any} */ call, /** @type {any} */ run) => {
    if (call.method === 'GET') { seen = current()._rev; return run(); }
    if (call.dry) return run();
    const fate = pick(['answered', 'answered', 'stored, no answer', 'delayed', 'never']), { patch } = call;
    const section = patch.set['sections[0]'] ?? patch.set.sections[0];
    steps.push(fate);
    sentWords.push(section.blocks[1].text);
    if (fate === 'answered') {
      const response = await store1(call, run);
      if (response.ok) seen = current()._rev;
      return response;
    }
    unanswered.push({ rev: patch.ifRevisionID, words: section.blocks[1].text });
    if (fate === 'stored, no answer') await store1(call, run);
    if (fate === 'delayed') delayed.push(async () => { await store1(call, run); });
    throw new TypeError('Failed to fetch');
  };

  const elsewhere = (/** @type {string} */ words) => {
    const twin = unanswered.some((one) => one.rev === seen && one.words === words);
    const row = structuredClone(current());
    row.sections[0].blocks[1].text = words;
    rows.draft = { ...row, _id: 'drafts.story', _rev: `o${made += 1}` };
    theirs.set(rows.draft._rev, { twin });
    others += 1;
  };
  /** @type {Record<string, () => any>} */ const does = {
    write() { texts.push(screen = `Words ${made += 1}`); },
    undo() { screen = pick(texts); },
    async save() {
      const sent = structuredClone(page), count = others;
      sent.section.blocks[1].text = screen;
      try {
        const saved = /** @type {any} */ (await store.save(sent));
        // Sometimes the app has stopped listening right then, and saves from the old version next time.
        if (next() < 0.1) { said = 'stopped'; steps.push('stopped listening'); return; }
        page = saved;
        confirmed = screen;
        said = saved.draft ? 'Saved' : 'No changes';
        saidAt = others;
      } catch (error) {
        said = error.name === 'DraftConflict' ? 'conflict' : 'not saved';
        if (said === 'conflict' && !count && !reopened)
          found[page.draft ? 'false alarm on a draft' : 'false alarm'] += 1;
      }
      steps.push(`-> ${said}`);
    },
    async land() { if (delayed.length) await delayed.splice(Math.floor(next() * delayed.length), 1)[0](); },
    other() { elsewhere(`Theirs ${made += 1}`); },
    // Most often words the author has sent, as those are the ones that can be mistaken for the author's own.
    same() { elsewhere(pick(sentWords.length && next() < 0.8 ? sentWords : texts)); },
    publish() {
      if (!rows.draft) return;
      const was = theirs.get(rows.draft._rev);
      rows.published = { ...rows.draft, _id: 'story', _rev: `p${made += 1}` };
      rows.draft = null;
      if (was) theirs.set(rows.published._rev, was);
      others += 1;
    },
    async reopen() {
      page = await store.load();
      seen = page.rev;
      opened.add(seen);
      screen = confirmed = openedWith = page.section.blocks[1].text;
      texts.push(screen);
      unanswered = [];
      reopened ||= delayed.length > 0;
      said = 'opened';
    },
  };
  const often = ['write', 'write', 'undo', 'undo', 'save', 'save', 'save', 'save', 'save', 'land', 'other', 'same',
    'same', 'publish', 'reopen'];
  for (let i = 4 + Math.floor(next() * 12); i > 0; i -= 1) {
    const step = pick(often), before = JSON.stringify(rows.published), publishes = step === 'publish';
    steps.push(step);
    await does[step]();
    if (!publishes && JSON.stringify(rows.published) !== before) found.published += 1;
  }
  const published = JSON.stringify(rows.published);
  while (delayed.length) await does.land();
  if (JSON.stringify(rows.published) !== published) found.published += 1;
  const holds = saidAt === others && screen === confirmed;
  const wrong = wordsOf(current()) !== screen && (said === 'Saved' ? holds
    : said === 'No changes' && screen === confirmed && !theirs.has(current()._rev));
  if (wrong) found['not saved'] += 1;
  found.published += unsafe(server.posts().map(({ path, body }) => ({ path, patch: body.mutations[0].patch }))).length;
  return { found, steps };
}

for (const state of /** @type {const} */ (['published', 'draft'])) {
  test(`${ORDERS} random orders on a page that is a ${state === 'draft' ? 'draft' : 'published page'}`, async (t) => {
    /** @type {Record<string, number>} */ const all = {};
    /** @type {Record<string, string>} */ const first = {};
    for (let i = 0; i < ORDERS; i += 1) {
      const { found, steps } = await run(SEED * 1e6 + i, state);
      for (const [what, count] of Object.entries(found)) {
        all[what] = (all[what] ?? 0) + (count ? 1 : 0);
        if (count && (!first[what] || steps.length < first[what].split(', ').length)) first[what] = steps.join(', ');
      }
    }
    t.diagnostic(`orders with: ${JSON.stringify(all)}`);
    if (process.env.SHOW) for (const [what, steps] of Object.entries(first)) t.diagnostic(`${what}: ${steps}`);
    assert.equal(all.overwritten, 0, `somebody else’s version was overwritten: ${first.overwritten}`);
    assert.equal(all['not saved'], 0, `“Saved” was said and isn’t true: ${first['not saved']}`);
    assert.equal(all.published, 0, `the published page was changed: ${first.published}`);
    assert.equal(all['false alarm'], 0, `nobody else was there: ${first['false alarm']}`);
  });
}
