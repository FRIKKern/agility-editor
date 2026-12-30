// What the bar says of somebody else's change, and of letters that were not written, has its time once
// (toRead in src/chrome/fields-said.js). It never comes back or starts again when the author has been in another
// window, whatever they do then. Without a browser.
import { deepEqual, equal, match, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { sayGone, toRead } from '../src/chrome/fields-said.js';
import { putSaid, settleSaid } from '../src/chrome/said-place.js';
import { startPage } from '../scripts/lib/start-page.mjs';
import { later, page, taken, THERE } from '../test-support/bar-page.mjs';
import { own, quiet, view, WAYS } from '../test-support/held-saves.mjs';
import { slow } from '../test-support/slow-app.mjs';

const doc = view.document, OLD = /Somebody else changed|not written/;
const WAS = '“q” was not written: no text was open.';
/** No test's time is before another's. */ let now = Date.now();
let state = 'visible';
Object.defineProperty(doc, 'visibilityState', { configurable: true, get: () => state });

/** Holds the time. `pass`: it goes on, and the bar looks again, as it does by itself when a time is out. `away`: the
 * author is in another window, or tab, for five minutes.
 * @param {any} t @param {(time: { pass: (ms: number, me?: any) => Promise<any>, away: () => Promise<any> }) => any} run
 * @param {('Date' | 'setTimeout')[]} [apis] */
async function timed(t, run, apis = ['Date']) {
  t.mock.timers.enable({ apis, now: now += 100000 });
  const pass = async (/** @type {number} */ ms, /** @type {any} */ me) => {
    t.mock.timers.tick(ms);
    if (me) settleSaid(me.editor.querySelector('[data-slot=agility-key-note]'));
    await later(5);
  };
  const turn = (/** @type {string} */ to) => { state = to; doc.dispatchEvent(new view.Event('visibilitychange')); };
  try {
    await run({ pass, async away() { turn('hidden'); await pass(300000); turn('visible'); await later(5); } });
  } finally {
    now = Date.now();
    t.mock.timers.reset();
  }
}
/** @param {any} me @param {string} when */
const gone = (me, when) => deepEqual(me.seen().filter((/** @type {string} */ each) => OLD.test(each)), [], when);

/** What is said, what it says once the author has gone on, and the text they go to.
 * @type {Record<string, [(me: any) => any, string, string]>} */
const SAID = {
  'somebody else’s change': [taken, THERE, 'p1'],
  'a letter that was not written': [async (me) => {
    await me.click('p1');
    ok(me.editor.apply({ op: 'remove-block', id: 'p1' }, 'Deleted'));
    await me.settle();
    await me.key('q');
    match(me.note(), /^“q” was not written: no text is open/);
    await later();
  }, WAS, 'h1'],
};
for (const [where, way, what] of /** @type {const} */ ([['Agility’s own page', own, 'somebody else’s change'],
  ['an app that answers later', slow, 'a letter that was not written']])) {
  const [say, there, next] = SAID[what];
  test(`${where}, ${what}: it had its time, and the author comes back from another window: it stays away`, (t) =>
    timed(t, async ({ pass, away }) => {
      const me = await page(t, way);
      await say(me);
      await me.click(next);
      ok(me.seen().includes(there));
      await pass(8100, me);
      gone(me, 'after its time');
      await me.type('q');
      await away();
      gone(me, 'back in the window');
      await me.key('Escape');
      gone(me, 'as it is saved');
      await me.settle();
      gone(me, 'when it is saved');
      await me.key('Enter');
      match(me.note(), /saves/, 'the text says how it ends');
    }));

  test(`${where}, ${what}: the author leaves before its time is out: it has it when they are back, and once`, (t) =>
    timed(t, async ({ pass, away }) => {
      const me = await page(t, way);
      await say(me);
      await me.click(next);
      await pass(3000, me);
      await away();
      await pass(7900, me);
      ok(me.seen().includes(there), 'they can read it now');
      await pass(200, me);
      gone(me, 'after its time');
      await me.type('q');
      await away();
      await me.key('Escape');
      gone(me, 'after another trip');
      await me.settle();
    }));

  test(`${where}, ${what}: it had its time before the trip, and the author goes on after it: it goes`, (t) =>
    timed(t, async ({ pass, away }) => {
      const me = await page(t, way);
      await say(me);
      await pass(8100, me);
      await away();
      await me.click(next);
      gone(me, 'at the click');
      match(me.note(), /saves/);
    }));
}

/** What can happen between, once it has had its time. @type {Record<string, (me: any, time: any) => any>} */
const BETWEEN = {
  'a lock on and off': async (me, { away }) => {
    me.editor.readOnly = true;
    await away();
    me.editor.readOnly = false;
  },
  'a save that fails, and then goes in': async (me, { away }) => {
    me.fail('500');
    await me.settle();
    await away();
    me.fail('');
  },
  'three trips': async (me, { pass, away }) => { for (let i = 0; i < 3; i++) { await away(); await pass(1000, me); } },
};
for (const [what, happens] of Object.entries(BETWEEN)) test(`it doesn’t come back after ${what}`, (t) =>
  timed(t, async (time) => {
    const me = await page(t, own);
    await taken(me);
    await me.click('p1');
    await time.pass(8100, me);
    await me.type('q');
    await happens(me, time);
    await time.away();
    await me.key('Escape');
    gone(me, 'Escape');
    await me.settle();
    await me.click('h1');
    gone(me, 'the next text');
    await me.settle();
  }));

test('its time runs out while the editor is out of the page: it isn’t there when that is put back', (t) =>
  timed(t, async ({ pass, away }) => {
    const me = await page(t, WAYS['an app']), { editor } = me, home = editor.parentElement;
    await taken(me);
    await me.click('p1');
    await pass(2000, me);
    ok(me.seen().includes(THERE));
    editor.remove();
    await pass(8100);
    await away();
    home.append(editor);
    await quiet();
    await pass(100, me);
    gone(me, 'put back');
    await me.settle();
  }));

test('of two editors in one page each sentence has its own time', (t) => timed(t, async ({ pass, away }) => {
  const one = toRead(doc);
  await pass(5000);
  const two = toRead(doc);
  await pass(3000);
  deepEqual([one(), two()], [0, 5000]);
  await away();
  deepEqual([one(), two()], [0, 8000]);
  const three = toRead(doc);
  await pass(8000);
  await away();
  deepEqual([one(), two(), three()], [0, 0, 0]);
}));

test('lost words that are said later don’t make it stand longer', async (t) => {
  const me = await page(t, own), lost = () => me.seen().some((each) => /my words/.test(each));
  await me.click('h1');
  await timed(t, async ({ pass }) => {
    me.editor.apply({ op: 'patch-block', id: 'h1', set: { text: 'Theirs' } }, 'Changed');
    await quiet();
    me.editor.focusBlock('p1');
    await quiet();
    await pass(5000);
    sayGone(me.editor, 'my words', true);
    await later(20);
    deepEqual([me.seen().includes(THERE), lost()], [true, true]);
    await pass(3100);
    await later(20);
    deepEqual([me.seen().includes(THERE), lost()], [false, true]);
  }, ['Date', 'setTimeout']);
});

test('what must be fixed stands beside it once the author has gone on', async (t) => {
  const me = await page(t, (t) => own(t, [], { section: startPage() })), fix = doc.createElement('p');
  fix.textContent = 'This must be fixed before the page can be published:';
  await timed(t, async () => {
    ok(putSaid(me.editor, [fix], 'stands'));
    await me.click('img');
    await me.key('q');
    ok(!me.seen().includes(fix.textContent), 'an answer goes before it');
    await me.click('p1');
    equal(me.note(), WAS);
    deepEqual([WAS, fix.textContent].map((each) => me.seen().includes(each)), [true, true]);
  });
});
