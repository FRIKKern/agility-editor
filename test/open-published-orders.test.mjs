// Random orders of saving, losing answers, undoing, opening again and somebody else's changes, against the
// stand-in for Barkpark, where every save lands only on the version it names. After each order everything that was
// delayed lands, and then nine things must hold:
//   overwritten   nobody else's version was replaced, unless the author had opened that version
//   not saved     when "Saved" or "No changes" was said last and nobody else came after, the page is as on the screen
//   not told      no save goes through as if nothing had happened after somebody deleted a draft the author had seen
//   stuck         no save fails here, before anything is asked of Barkpark, unless it is for a conflict
//   tried twice   one press on Save is one rehearsal and one save at most
//   twice public  one save may change the published page, when `liveEdit` is turned on right after its rehearsal. No
//                 other does before the page is opened again
//   not told public  while the page still shows that save, none goes through, and a refused first save says so
//   sent anyway   after "changed elsewhere", nothing is sent before the page is opened again
//   false alarm   "changed elsewhere" is said only when somebody else did something, or an old save of the author's
//                 arrived after they had opened the page again. Counted apart for a page that has a draft already
// One warning is not a fault, and is counted apart as "own late save": an unanswered save arrives between the reading
// of the page and the new save. A press on Save is one try, so the author is told that the page changed.
// Somebody else can store other words, the same ones (as restoring an old version does) or only another `_type`. They
// can publish, unpublish, and delete the draft, which brings the published page back at its old version. Not here: the
// whole page deleted or given another type; a page restored from a backup with its old versions; and changes to what
// the editor doesn't read, such as the title.
// The seed is fixed, so the ordinary run is always the same. To run more, and to see the shortest order of each kind:
//   ORDERS=50000 SEED=2 SHOW=1 node --test test/open-published-orders.test.mjs
// Accepted and counted: somebody else stores exactly the words of a save that may still arrive.
import assert from 'node:assert/strict';
import test from 'node:test';
import { barkparkDraft } from '@agility/editor/barkpark';
import { barkpark, fullPage, unsafe } from '../test-support/barkpark-rows.mjs';

const ORDERS = Number(process.env.ORDERS ?? 500), SEED = Number(process.env.SEED ?? 1);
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
/** The two `_type`s somebody else may change, as they are read. The author never changes them. */
const typesOf = (/** @type {any} */ row) =>
  `${row.values.callout._type} ${row.sections[0].blocks[2]._type ?? row.sections[0].blocks[2].kind}`;

/** One order. `turned`: somebody turns `liveEdit` on between a rehearsal and its save, and sometimes off again.
 * @param {number} seed @param {'published' | 'draft' | 'turned'} state @param {boolean} saveKeys whether each save of a
 * draft has a key, and a lost one is sent again (docs/SDK.md) */
async function run(seed, state, saveKeys) {
  const next = dice(seed), pick = (/** @type {any[]} */ list) => list[Math.floor(next() * list.length)];
  const start = { ...fullPage(), fields: [], values: { callout: { _type: 'info', text: 'Note' } } };
  const server = barkpark({ published: start,
    draft: state === 'draft' ? { ...start, _id: 'drafts.story', _rev: 'd0' } : null });
  const kind = pick(['quiet', 'busy', 'bad net']);
  const { rows, hooks } = server, store = barkparkDraft({ ...server.options, saveKeys });
  const steps = /** @type {string[]} */ ([]);
  const found = { overwritten: 0, 'not saved': 0, 'not told': 0, 'sent anyway': 0, 'tried twice': 0, stuck: 0,
    'own late save': 0, 'went public': 0, 'twice public': 0, 'not told public': 0, 'false alarm': 0,
    'false alarm on a draft': 0, accepted: 0, published: 0 };
  const current = () => rows.draft ?? rows.published;
  /** Versions somebody else made, and whether the author can't tell them from a save of their own. */
  const theirs = new Map();
  /** What the author sent without an answer, by the version it was for. @type {{ rev: string, words: string }[]} */
  let unanswered = [];
  /** @type {(() => Promise<void>)[]} */ let delayed = [];
  let others = 0, during = 0, made = 0, arrived = false, reopened = false, deleted = false, refused = false,
    over = false, barred = false;
  /** Saves of the author's that changed the published page since it was opened, and its version then. */
  let went = 0, shown = '';
  let types = typesOf(current()), seen = current()._rev;
  const opened = new Set([seen]);
  // The author's app: what it has on the screen, what it last heard, and what it says.
  /** @type {any} */ let page = await store.load();
  let screen = wordsOf(start), confirmed = screen, openedWith = screen, stored = screen, said = '', saidAt = -1;
  const texts = [screen], sentWords = /** @type {string[]} */ ([]);

  const store1 = async (/** @type {any} */ call, /** @type {() => Promise<Response>} */ run) => {
    const before = current(), other = theirs.get(before._rev), open = JSON.stringify(rows.published);
    const turned = state === 'turned' && !call.dry && next() < 0.4;
    if (turned) hooks.live = true;
    const response = await run();
    // Barkpark refuses a save to a draft whose type has `liveEdit` now.
    if (response.status === 409) barred = true;
    if (JSON.stringify(rows.published) !== open) {
      went += 1;
      shown = rows.published._rev;
      found['went public'] += 1;
      if (went > 1) found['twice public'] += 1;
    }
    if (turned && next() < 0.7) hooks.live = false;
    // The page published with just the words the author opened or last stored: a draft on top of it is no surprise.
    const known = typesOf(before) === types && !before._id.startsWith('drafts.')
      && [openedWith, stored].includes(wordsOf(before));
    if (response.ok && !call.dry) stored = wordsOf(current());
    if (response.ok && !call.dry && other && !opened.has(before._rev) && !known) {
      if (other.twin) found.accepted += 1; else found.overwritten += 1;
    }
    return response;
  };
  hooks.answer = async (/** @type {any} */ call, /** @type {any} */ run) => {
    if (call.method === 'GET') {
      seen = current()._rev;
      // Somebody else's draft with just the author's words can't be told from the save that arrived.
      if (rows.draft && theirs.get(seen)?.twin) went = 0;
      return run();
    }
    if (refused) found['sent anyway'] += 1;
    // The page was just read. What is on its way can arrive right here.
    if (delayed.length && next() < 0.15) {
      steps.push('a late save arrives meanwhile');
      const before = current()._rev;
      await does.land();
      arrived ||= current()._rev !== before;
    }
    if (call.dry) {
      const fate = pick(kind === 'bad net' ? ['ok']
        : ['ok', 'ok', 'ok', 'ok', 'ok', 'ok', 'fails', 'refused', 'garbled', 'never']);
      if (fate === 'ok') return run();
      steps.push(`rehearsal ${fate}`);
      if (fate === 'never') throw new TypeError('Failed to fetch');
      return fate === 'garbled' ? new Response('<html>') : Response.json({}, { status: fate === 'fails' ? 500 : 403 });
    }
    const { patch } = call, fate = pick(kind === 'bad net'
      ? ['stored, no answer', 'stored, no answer', 'never', 'never', 'no version', 'no version']
      : ['answered', 'answered', 'answered', 'no version', 'refused', 'stored, no answer', 'stored, no answer',
        'delayed', 'delayed', 'never']);
    const section = patch.set['sections[0]'] ?? patch.set.sections[0];
    steps.push(fate);
    sentWords.push(section.blocks[1].text);
    if (fate === 'answered') {
      const response = await store1(call, run);
      if (response.ok) seen = current()._rev;
      return response;
    }
    if (fate === 'refused') return Response.json({}, { status: 422 });
    if (fate === 'no version') {
      const response = await store1(call, run), body = await response.json();
      // The app now reads the page to learn its version. Somebody can be there first.
      const between = response.ok && pick(['', '', 'publish', 'deleteDraft', 'other', 'same', 'same', 'retype']);
      if (response.ok) {
        // It was stored, so nothing sent before it can arrive any more.
        seen = 'just stored';
        unanswered = [{ rev: seen, words: section.blocks[1].text }];
      }
      if (between) {
        steps.push(`${between} meanwhile`);
        if (between === 'deleteDraft') deleted ||= Boolean(rows.published) && !theirs.has(rows.draft?._rev);
        await does[between]();
        during += 1;
      }
      for (const result of body.results ?? []) { delete result.document; delete result.rev; }
      return Response.json(body, { status: response.status });
    }
    unanswered.push({ rev: patch.ifRevisionID, words: section.blocks[1].text });
    if (fate === 'stored, no answer') await store1(call, run);
    if (fate === 'delayed') delayed.push(async () => { await store1(call, run); });
    throw new TypeError('Failed to fetch');
  };

  // A save that was stored is sent again with its key. That answer can be lost too, time and again.
  hooks.repeat = async (/** @type {any} */ _, /** @type {any} */ repeated) => {
    const fate = pick(kind === 'bad net' ? ['heard', 'never', 'never', 'never'] : ['heard', 'heard', 'never', 'busy']);
    steps.push(`asked again, ${fate}`);
    if (fate === 'never') throw new TypeError('Failed to fetch');
    return fate === 'heard' ? repeated()
      : Response.json({ error: { code: 'idempotency_key_in_use' } }, { status: 409 });
  };

  const elsewhere = (/** @type {string} */ words, /** @type {string} */ type = '') => {
    const row = structuredClone(current());
    if (type && next() < 0.5) row.values.callout._type = type;
    else if (type) row.sections[0].blocks[2]._type = type;
    row.sections[0].blocks[1].text = words;
    rows.draft = { ...row, _id: 'drafts.story', _rev: `o${made += 1}` };
    // With another `_type` than the author's page has, nobody can take it for a save of the author's.
    const twin = typesOf(row) === types && unanswered.some((one) => one.rev === seen && one.words === words);
    theirs.set(rows.draft._rev, { twin });
    others += 1;
  };
  /** @type {Record<string, () => any>} */ const does = {
    write() { texts.push(screen = `Words ${made += 1}`); },
    // All the way back is what an author does most, and what a late save or a deleted draft can disturb.
    undo() { screen = next() < 0.5 ? texts[0] : pick(texts); },
    async save() {
      const sent = structuredClone(page), asked = server.log.length, public_ = went > 0;
      arrived = false;
      sent.section.blocks[1].text = screen;
      try {
        const saved = /** @type {any} */ (await store.save(sent));
        if (went) found['not told public'] += 1;
        // Sometimes the app has stopped listening right then, and saves from the old version next time.
        if (next() < 0.2) { said = 'stopped'; steps.push('stopped listening'); return; }
        if (deleted) found['not told'] += 1;
        page = saved;
        confirmed = screen;
        said = saved.draft ? 'Saved' : 'No changes';
        saidAt = others;
      } catch (error) {
        said = error.name === 'DraftConflict' ? 'conflict' : 'not saved';
        // A save that went public in this very press, without an answer, is found by the next one.
        const told = /^An edit you saved here is public|^Barkpark changed the published page/.test(error.message);
        const stands = went && !page.draft && !rows.draft && rows.published._rev === shown;
        if (stands && !told && (public_ || said === 'conflict')) found['not told public'] += 1;
        // The author is told, and nothing more is saved from here, whatever comes.
        if (/^Barkpark changed the published page/.test(error.message)) over = true;
        // The author has heard that the draft is gone, and the next save makes a new one.
        if (/^This page was published while .* or its draft was removed/.test(error.message)) deleted = false;
        if (said === 'not saved' && !over && server.log.length === asked) found.stuck += 1;
        if (said === 'conflict' && !others && !reopened && !refused && arrived && !page.draft)
          found['own late save'] += 1;
        else if (said === 'conflict' && !others && !reopened && !refused && !went && !barred)
          found[page.draft ? 'false alarm on a draft' : 'false alarm'] += 1;
      }
      // The same warning again, until the page is opened. A page that has a draft already sends again.
      if (said === 'conflict' && !page.draft) refused = true;
      const posts = server.log.slice(asked).filter(({ method }) => method === 'POST');
      if (posts.length > new Set(posts.map(({ dry }) => dry)).size) found['tried twice'] += 1;
      steps.push(`-> ${said}`);
    },
    async land() { if (delayed.length) await delayed.splice(Math.floor(next() * delayed.length), 1)[0](); },
    other() { elsewhere(`Theirs ${made += 1}`); },
    // Most often words the author has sent, as those are the ones that can be mistaken for the author's own.
    same() { elsewhere(pick(sentWords.length && next() < 0.8 ? sentWords : texts)); },
    // The author's words, or those that stand there, and only a `_type` is new.
    retype() { elsewhere(pick([wordsOf(current()), ...sentWords.slice(-2)]), `type${made += 1}`); },
    publish() {
      if (!rows.draft) return;
      const was = theirs.get(rows.draft._rev);
      rows.published = { ...rows.draft, _id: 'story', _rev: `p${made += 1}` };
      rows.draft = null;
      if (was) theirs.set(rows.published._rev, was);
      others += 1;
    },
    unpublish() {
      if (!rows.published) return;
      const row = rows.draft ? null : { ...rows.published, _id: 'drafts.story', _rev: `u${made += 1}` };
      if (row) theirs.set(row._rev, { twin: typesOf(row) === types
        && unanswered.some((one) => one.rev === seen && one.words === wordsOf(row)) });
      rows.draft ??= row;
      rows.published = null;
      went = 0; // Nothing is public any more.
      others += 1;
    },
    deleteDraft() {
      if (!rows.draft || !rows.published) return;
      deleted ||= seen === rows.draft._rev && !theirs.has(seen);
      rows.draft = null;
      others += 1;
    },
    async reopen() {
      page = await store.load();
      deleted = refused = false;
      went = 0;
      types = typesOf(current());
      seen = page.rev;
      opened.add(seen);
      screen = confirmed = openedWith = page.section.blocks[1].text;
      texts.push(screen);
      unanswered = [];
      reopened ||= delayed.length > 0;
      said = 'opened';
    },
  };
  // Somebody else may come only now and then, so that lost saves pile up, or only right after a save.
  const mine = ['write', 'write', 'undo', 'undo', 'save', 'save', 'save', 'save', 'save', 'land'];
  const someone = ['other', 'same', 'retype', 'publish', 'deleteDraft'];
  const often = kind === 'bad net' ? ['write', 'save', 'save', 'save', 'undo']
    : kind === 'quiet' ? [...mine, ...mine, ...mine, ...someone, 'reopen']
    : [...mine, ...someone, 'same', 'publish', 'deleteDraft', 'unpublish', 'reopen'];
  for (let i = 4 + Math.floor(next() * 12); i > 0 && !over; i -= 1) {
    const step = pick(often), before = JSON.stringify(rows.published), then = during;
    steps.push(step);
    await does[step]();
    // What somebody else did, in this step or during it, is not a change by a save.
    const same = during !== then || JSON.stringify(rows.published) === before;
    if (state !== 'turned' && !/publish/.test(step) && !same) found.published += 1;
  }
  const published = JSON.stringify(rows.published);
  while (delayed.length) await does.land();
  if (state !== 'turned' && JSON.stringify(rows.published) !== published) found.published += 1;
  const holds = saidAt === others && screen === confirmed;
  if (holds && ['Saved', 'No changes'].includes(said) && wordsOf(current()) !== screen) found['not saved'] += 1;
  found.published += unsafe(server.posts().map(({ path, body }) => ({ path, patch: body.mutations[0].patch }))).length;
  return { found, steps };
}

// Each start has code of its own: a first save, here without keys, and a draft and `liveEdit`, with them.
for (const [state, saveKeys] of /** @type {const} */ ([['published', false], ['draft', true], ['turned', true]])) {
  const what = { published: 'a published page', draft: 'a draft',
    turned: 'a published page, and `liveEdit` is turned on during a save' }[state];
  test(`${ORDERS} random orders on a page that is ${what}${saveKeys ? ', with keys' : ''}`, async (t) => {
    /** @type {Record<string, number>} */ const all = {};
    /** @type {Record<string, string>} */ const first = {};
    for (let i = 0; i < ORDERS; i += 1) {
      const { found, steps } = await run(SEED * 1e6 + i, state, saveKeys);
      for (const [what, count] of Object.entries(found)) {
        all[what] = (all[what] ?? 0) + (count ? 1 : 0);
        if (count && (!first[what] || steps.length < first[what].split(', ').length)) first[what] = steps.join(', ');
      }
    }
    t.diagnostic(`orders with: ${JSON.stringify(all)}`);
    if (process.env.SHOW) for (const [what, steps] of Object.entries(first)) t.diagnostic(`${what}: ${steps}`);
    assert.equal(all.overwritten, 0, `somebody else’s version was overwritten: ${first.overwritten}`);
    assert.equal(all['not saved'], 0, `“Saved” was said and isn’t true: ${first['not saved']}`);
    assert.equal(all['not told'], 0, `the author’s draft was deleted, and nobody said so: ${first['not told']}`);
    assert.equal(all['tried twice'], 0, `sent again without the author: ${first['tried twice']}`);
    assert.equal(all.stuck, 0, `the author can’t save any more: ${first.stuck}`);
    assert.equal(all['twice public'], 0, `published again: ${first['twice public']}`);
    assert.equal(all['not told public'], 0, `public, and the author isn’t told: ${first['not told public']}`);
    assert.equal(all['went public'] > 0, state === 'turned', 'and it is tried only where it can happen');
    assert.equal(all['sent anyway'], 0, `somebody else’s version stood there: ${first['sent anyway']}`);
    assert.equal(all.published, 0, `the published page was changed: ${first.published}`);
    assert.equal(all['false alarm'], 0, `nobody else was there: ${first['false alarm']}`);
  });
}
