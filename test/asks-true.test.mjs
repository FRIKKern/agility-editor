// Leaving Agility's own page asks when the page holds something the server hasn't confirmed, and only then
// (docs/TEXT-OWNER.md, rule 5): after a save that was surely not stored, or was refused for somebody
// else's version, and after every answer that leaves it in doubt. And an open text counts only while it differs from the
// page.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { portableParagraph } from '../src/model/paragraph-runs.js';
import { asks as slowApp, view, WAYS } from '../test-support/held-saves.mjs';
import { initialPage } from '../test-support/field-flow-service.mjs';
import { ownPage, settled } from '../test-support/own-page.mjs';

/** @typedef {import('../test-support/own-page.mjs').How} How */
const SURE = /** @type {How[]} */ ([400, 'denied', 401, 413, 422, 429]);
const DOUBT = /** @type {How[]} */ (['no', 'before', 'after', 'cut', 'reason', 'proxy', 404, 408, 503]);
/** Those of them that come after it was stored. */ const STORED = /** @type {How[]} */ (['after', 'cut', 'reason']);
/** The same words in every one: only the look and the link differ. @param {object} [how] */
const look = (how = {}) => portableParagraph([{ text: 'Another ' }, { text: 'paragraph', ...how }]);
const wordsOf = (/** @type {any} */ { text, content }) => text
  ?? content.blocks[0].content.map((/** @type {any} */ run) => run.text).join('');
const LINKED = look({ italic: true, href: 'https://example.org' });
/** What asks before the window is left. A page goes with its window; here the next one gets the same window, and one
 * that has closed must not ask for it. @type {Set<any>} */ const leaving = new Set();
const { prototype } = /** @type {any} */ (view).EventTarget, { addEventListener } = prototype;
prototype.addEventListener = function add(/** @type {any[]} */ ...what) {
  if (what[0] === 'beforeunload') leaving.add(what[1]);
  return addEventListener.apply(this, what);
};
/** The page, and no try of its own: the author has left it, as far as that goes. @param {any} t */
async function open(t) {
  // What still waits is answered while the page is whole, so that it leaves nothing behind for the next.
  t.after(() => p.s.settle());
  const start = initialPage().sections[0];
  start.blocks.push({ id: 'p2', type: 'paragraph', text: 'Another paragraph' });
  for (const { places } of Object.values(start.layout.frames)) if (places) places.p2 = { area: [30, 1, 31, 5] };
  for (const each of leaving) view.removeEventListener('beforeunload', each);
  const p = await ownPage(t, start);
  view.dispatchEvent(new view.Event('pagehide'));
  const apply = async (/** @type {object} */ set, op = 'patch-block', id = 'p1') => {
    ok(p.editor.apply({ op, id, set }, 'Changed'));
    await settled();
  };
  const step = async (/** @type {'undo' | 'redo'} */ side) => { p.editor[side](); await settled(); };
  const boxes = () => /** @type {any[]} */ ([...p.editor.querySelectorAll('[data-slot=agility-text]')]);
  /** What stands in the open text, as if it was typed or taken away. @param {string} value */
  const fill = async (value, box = p.at()) => {
    box.value = value;
    box.dispatchEvent(new view.Event('input', { bubbles: true }));
    await settled();
  };
  return { ...p, apply, step, boxes, fill };
}

for (const how of SURE) {
  test(`a save answered ${how} was surely not stored: back at the server’s version nothing is asked`, async (t) => {
    const p = await open(t);
    await p.write('p1', ' Mine.');
    equal(p.asks(), true, 'on its way');
    await p.s.answer(how);
    equal(p.asks(), true, 'not saved');
    await p.step('undo');
    equal(p.asks(), true, 'the Undo is on its way');
    await p.s.answer(how);
    equal(p.asks(), false, 'refused too, and nothing would go');
    const line = p.line();
    ok(/not saved/i.test(line), line);
    await p.step('redo');
    await p.s.answer(how);
    equal(p.asks(), true, 'the words are there again');
  });
}

for (const how of DOUBT) {
  test(`a save answered ${how} may be stored: also back at the server’s version it is asked`, async (t) => {
    const p = await open(t);
    await p.write('p1', ' Mine.');
    await p.s.answer(how);
    await p.step('undo');
    await p.s.answer(422);
    equal(p.asks(), true, 'refused, but the one before it is still in doubt');
    p.byId('retry-save').dispatchEvent(new view.Event('action'));
    await settled();
    await p.s.settle();
    equal(p.asks(), false, 'until one is confirmed');
    deepEqual(p.stored(), p.words());
  });
}

test('a page too large to send is no loss once the picture is taken back', async (t) => {
  const p = await open(t), asked = p.s.asked.length;
  await p.apply({ text: 'x'.repeat(1100000) });
  deepEqual([p.s.asked.length, p.asks()], [asked, true], 'it was never sent');
  await p.step('undo');
  await p.s.answer(422);
  equal(p.asks(), false);
});

test('after somebody else’s version, Undo is free to leave, and a link alone asks', async (t) => {
  const p = await open(t);
  p.s.theirs('Theirs');
  await p.apply({ content: LINKED }, 'paragraph-content');
  await p.s.settle();
  equal(p.asks(), true, 'the link and the italics are the author’s');
  await p.step('undo');
  equal(p.asks(), false, 'as the author last had it confirmed');
  ok(p.line().includes('changed somewhere else'), p.line());
  await p.step('redo');
  equal(p.asks(), true);
});

test('somebody else’s version after an answer that never came still asks', async (t) => {
  const p = await open(t);
  await p.write('p1', ' Mine.');
  await p.s.answer('before');
  p.s.theirs('Theirs');
  await p.step('undo');
  await p.s.settle();
  equal(p.asks(), true);
});

for (const [where, way] of Object.entries(WAYS)) {
  test(`${where}: a text typed back to what it was asks nothing, open or closed`, async (t) => {
    const me = await way(t);
    await me.open('p1');
    const was = me.box().value;
    equal(me.warns(), false, 'opened');
    await me.type('ab');
    equal(me.warns(), true);
    const box = me.box(), put = async (/** @type {string} */ value) => {
      box.value = value;
      box.dispatchEvent(new view.Event('input', { bubbles: true }));
      await settled();
    };
    await put(was);
    equal(me.warns(), false, 'typed back');
    await put('');
    equal(me.warns(), true, 'emptied');
    box.dispatchEvent(new view.Event('compositionstart', { bubbles: true }));
    await put(was);
    equal(me.warns(), true, 'a letter is being composed');
    box.dispatchEvent(new view.Event('compositionend', { bubbles: true }));
    equal(me.warns(), false);
    await me.key('Escape');
    deepEqual([me.warns(), me.waiting()], [false, 0], 'and nothing is sent');
  });
}

test('typed back while an app has yet to answer the words before, a text still counts', async (t) => {
  const me = await slowApp(t), { openWords } = await import('../src/element/open-words.js');
  const open = openWords(me.editor, () => {});
  t.after(open.destroy);
  await me.open('p1');
  const box = me.box(), was = box.value;
  await me.type('!');
  await me.key('Escape');
  equal(me.waiting(), 1, 'the app is asked');
  box.value = was;
  box.dispatchEvent(new view.Event('input', { bubbles: true }));
  equal(open.changed, true, 'the app can say yes to the words before');
  await me.answer();
  const words = me.words()[1], now = me.editor.querySelector('[data-slot=agility-text]')?.value;
  equal(words, `${was}!`);
  equal(open.changed, now !== undefined && now !== words, 'what is written since isn’t in the page');
});

/** Numbers from 0 to 1, the same each time. @param {number} seed */
const random = (seed) => () => {
  seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
  return seed / 2 ** 32;
};
test('whatever is written, undone and answered, leaving asks exactly when something would go', async (t) => {
  const seen = { asks: 0, free: 0, failed: 0, back: 0, theirs: 0, spared: 0 };
  const from = Number(process.env.FROM ?? 1), to = from + Number(process.env.WALKS ?? 25);
  for (let seed = from; seed < to; seed++) await t.test(`walk ${seed}`, async (t) => {
    const p = await open(t), chance = random(seed), /** @type {string[]} */ trail = [];
    const one = (/** @type {any[]} */ all) => all[Math.floor(chance() * all.length)];
    const copy = (/** @type {any} */ { section, fields, values }) => structuredClone({ section, fields, values });
    /** What the server has said it has. */ let known = copy(p.s.page);
    /** Whether something sent may be stored. */ let doubt = false, theirs = false, loading = false, n = 0;
    let done = p.s.asked.length;
    /** What the page has for this open text. */
    const wordsUnder = (/** @type {any} */ box) => wordsOf(p.editor.section.blocks
      .find((/** @type {any} */ b) => b.id === box.closest('[data-block-id]').dataset.blockId));
    const doing = {
      async write() {
        if (p.at().localName !== 'textarea') await p.write(one(['h1', 'p1']), '', '');
        await p.type(`${n++}`);
      },
      async back() {
        const [box] = p.boxes();
        if (!box) return;
        await p.fill(wordsUnder(box), box);
        seen.back += 1;
      },
      async leave() { if (p.at().localName === 'textarea') await p.key('Escape'); },
      async link() {
        const content = one([LINKED, look(), look({ italic: true })]);
        if (!p.boxes().length && !p.editor.readOnly) await p.apply({ content }, 'paragraph-content', 'p2');
      },
      async undo() { await p.step('undo'); }, async redo() { await p.step('redo'); },
      async retry() { p.byId('retry-save').dispatchEvent(new view.Event('action')); await settled(); },
      async theirs() {
        if (chance() > 0.3 || theirs) return;
        p.s.theirs(`Theirs ${n++}`);
        theirs = true;
        seen.theirs += 1;
      },
      async load() {
        const button = p.byId('load-newer');
        if (button.closest('[hidden]') || button.hasAttribute('disabled') || p.boxes().length) return;
        button.dispatchEvent(new view.Event('action'));
        await settled();
        if (p.question()) await p.say('load');
        loading = p.s.asked.length > done;
      },
      async answer() {
        if (!p.s.waiting()) return;
        const sent = p.s.asked[done++], reads = sent.startsWith('GET'), before = p.s.page, luck = chance();
        const how = luck < 0.4 ? '' : luck < 0.8 ? one(SURE) : one(reads ? DOUBT : [...DOUBT, 'twice']);
        trail.push(`${sent} ${how || 'yes'}`);
        await p.s.answer(how);
        if (how) seen.failed += 1;
        if (reads && loading) {
          loading = false;
          if (!how) { known = copy(p.s.page); doubt = theirs = false; }
        } else if (reads) {
          // It is read after a refusal, to see whose version is there.
          if (how) doubt = true;
          else if (!theirs) { known = copy(p.s.page); doubt = false; }
        } else if (!how && p.s.page !== before) { known = copy(p.s.page); doubt = false; }
        // One for an older version is refused as that, whatever else would have come of it.
        else if (DOUBT.includes(how) && (p.s.page !== before || !STORED.includes(how))) doubt = true;
      },
    };
    for (let i = 0; i < 60; i++) {
      const what = one(['write', 'write', 'back', 'leave', 'leave', 'link', 'undo', 'undo', 'redo', 'retry', 'theirs',
        'load', 'answer', 'answer', 'answer', 'answer']);
      trail.push(what);
      await doing[/** @type {keyof typeof doing} */ (what)]();
      const page = copy(p.editor), open = p.boxes().some((box) => box.value !== wordsUnder(box));
      const same = JSON.stringify(page) === JSON.stringify(known), sending = p.s.waiting() > 0 && !loading;
      const should = open || sending || doubt || !same;
      equal(p.asks(), should, `${JSON.stringify({ open, sending, doubt, same })} after ${trail.join(', ')}`);
      seen[should ? 'asks' : 'free'] += 1;
      if (!should && p.editor.hasAttribute('draft-unsaved')) seen.spared += 1; // a failed save, and nothing to lose
    }
  });
  t.diagnostic(JSON.stringify(seen));
  for (const [what, times] of Object.entries(seen)) ok(times > 5, `${what}: ${times}`);
});
