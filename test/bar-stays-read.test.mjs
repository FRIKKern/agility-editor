// What the bar says of somebody else's change, and of letters that were not written, stands until it can have been read
// (src/element/still-said.js): the next click or letter doesn't take it. By then the author is somewhere else, so
// it says which text it was, and that no text was open. It goes when it isn't true any more, for anything the author
// must know more, and by itself once it is read. A screen reader hears it once. Without a browser.
import { deepEqual, doesNotMatch, equal, match, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { sayForm } from '../src/chrome/form-said.js';
import { startPage } from '../scripts/lib/start-page.mjs';
import { later, page, taken, TAKEN, THERE } from '../test-support/bar-page.mjs';
import { own, quiet, view, WAYS } from '../test-support/held-saves.mjs';
import { slow } from '../test-support/slow-app.mjs';

const doc = view.document, UNDO = { metaKey: true };
const OPEN = 'was not written: no text is open. Choose a text and press Enter to write.';
const WAS = 'was not written: no text was open.';
const LOCKED = 'This page can’t be edited now.';
/** What a screen reader hears from now on. @param {any} t @returns {string[]} */
function hears(t) {
  /** @type {string[]} */ const heard = [], aloud = doc.querySelector('[data-slot=agility-said-aloud]');
  const ear = new view.MutationObserver((all) => heard.push(...all.flatMap(({ addedNodes }) =>
    [...addedNodes].map((each) => each.textContent ?? ''))));
  ear.observe(/** @type {Element} */ (aloud), { childList: true });
  t.after(() => ear.disconnect());
  return heard;
}
let clock = 0;
/** The time it takes to read has gone, also since the window was last come back to in another test. @param {any} t */
const reads = (t) => t.mock.timers.enable({ apis: ['Date'], now: Date.now() + (clock += 100000) });

const ALL = { ...WAYS, 'an app that answers later': slow };
for (const [where, way] of Object.entries(ALL)) {
  test(`${where}: somebody else's words are there, and the author clicks another text: the bar says it still`,
    async (t) => {
      const me = await page(t, way);
      await taken(me);
      const heard = hears(t);
      await me.click('p1');
      equal(me.open(), 'p1');
      deepEqual([me.note(), me.seen().includes(THERE)], [THERE, true]);
      await me.type('x');
      await me.click('h1');
      equal(me.note(), THERE, 'and at the click after that');
      deepEqual(heard.filter((each) => /Somebody/.test(each)), [], 'it isn’t read out again');
      await me.settle();
    });

  test(`${where}: a letter is not written, and the author clicks a text: the bar says it still`, async (t) => {
    const me = await page(t, way);
    await me.click('p1');
    ok(me.editor.apply({ op: 'remove-block', id: 'p1' }, 'Deleted'));
    await me.settle();
    await me.key('q');
    equal(me.note(), `“q” ${OPEN}`);
    await later();
    const heard = hears(t);
    await me.click('h1');
    equal(me.open(), 'h1');
    deepEqual([me.note(), me.seen().includes(`“q” ${WAS}`)], [`“q” ${WAS}`, true]);
    deepEqual(heard.filter((each) => /q/.test(each)), []);
  });
}

/** The start page, with a picture that a press only chooses. @param {any} t */
const start = (t) => page(t, (t) => own(t, [], { section: startPage() }));

test('letters after a press on a picture are named together, and read out once', async (t) => {
  const me = await start(t);
  await me.click('img');
  const heard = hears(t);
  for (const [key, all] of [['q', 'q'], ['w', 'qw'], [' ', 'qw'], ['e', 'qw e']]) {
    await me.key(key);
    equal(me.note(), `“${all}” ${OPEN}`);
    await later();
  }
  deepEqual(heard, [`“q” ${OPEN}`]);
  await me.click('p1');
  equal(me.note(), `“qw e” ${WAS}`);
});

test('once it is read it goes by itself, and the next text says how it ends', async (t) => {
  const me = await page(t, own), wait = setTimeout;
  const real = (/** @type {number} */ ms) => new Promise((done) => { wait(done, ms); });
  await me.click('h1');
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: Date.now() + 60000 });
  try {
    me.editor.apply({ op: 'patch-block', id: 'h1', set: { text: 'Theirs' } }, 'Changed');
    await quiet();
    me.editor.focusBlock('p1');
    await quiet();
    t.mock.timers.tick(7900);
    await real(20);
    ok(me.seen().includes(THERE));
    t.mock.timers.tick(200);
    await real(20);
    ok(!me.seen().some((each) => /Somebody/.test(each)), me.seen().join(' | '));
    await me.key('Enter');
    match(me.note(), /^Esc or Ctrl\+Enter saves/);
  } finally { t.mock.timers.reset(); }
});

test('it was read before the click: it goes at the click, as ever', async (t) => {
  const me = await page(t, own);
  await taken(me);
  reads(t);
  await me.click('p1');
  match(me.note(), /^Esc or Ctrl\+Enter saves/);
});

test('it came while the author looked at another window: the time counts from when they are back', async (t) => {
  const me = await page(t, own);
  let state = 'hidden';
  Object.defineProperty(doc, 'visibilityState', { configurable: true, get: () => state });
  t.after(() => { Reflect.deleteProperty(doc, 'visibilityState'); });
  await taken(me);
  reads(t);
  state = 'visible';
  doc.dispatchEvent(new view.Event('visibilitychange'));
  await me.click('p1');
  equal(me.note(), THERE);
  t.mock.timers.tick(9000);
  await me.click('h1');
  doesNotMatch(me.note(), /Somebody/);
});

test('it goes as soon as it isn’t true: changed again, undone, the block deleted, another page', async (t) => {
  /** @type {Record<string, [(me: any) => any, RegExp]>} */
  const ENDS = {
    'they change it once more': [(me) => me.others('h1', { text: 'Other' }), /^$/],
    'Undo in the bar': [(me) => me.undo(), /^Undid: /],
    'the block is deleted by somebody': [(me) => me.editor.apply({ op: 'remove-block', id: 'h1' }, 'Deleted'), /^$/],
    'the app brings another page': [(me) => {
      const { section } = me.editor;
      me.editor.section = { ...section, id: 's2' };
    }, /^$/],
  };
  for (const [what, [end, says]] of Object.entries(ENDS)) {
    const me = await page(t, own);
    await taken(me);
    await me.click('p1');
    equal(me.note(), THERE, what);
    await end(me);
    await quiet();
    match(me.note(), says, what);
    await me.settle();
  }
});

test('Escape leaves it, and the author’s own words in the same text end it', async (t) => {
  const me = await page(t, own);
  await taken(me);
  await me.click('p1');
  await me.key('Escape');
  equal(me.note(), THERE);
  await me.click('h1');
  await me.type('!');
  await me.key('Escape');
  await me.settle();
  doesNotMatch(me.note(), /Somebody/);
});

test('a lock is said at once, and what stood doesn’t come back over it', async (t) => {
  for (const say of [taken, async (/** @type {any} */ me) => { await me.click('h1'); await me.key('Escape'); }]) {
    const me = await page(t, own);
    await say(me);
    me.editor.readOnly = true;
    await quiet();
    await me.click('p1');
    equal(me.note(), LOCKED);
    ok(me.seen().includes(LOCKED), me.seen().join(' | '));
    me.editor.readOnly = false;
    await quiet();
  }
});

test('a save that failed stands before it, and what became of the author’s words is never under it', async (t) => {
  const me = await page(t, own);
  await taken(me);
  me.fail('500');
  await me.settle();
  await me.click('p1');
  deepEqual(me.seen().map((each) => /^Draft not saved/.test(each)), [true]);
  me.fail('');
  const two = await page(t, own);
  await two.click('h1');
  sayForm(two.editor, 'Your words weren’t applied.');
  await two.others('h1', { text: 'Theirs' });
  await two.click();
  ok(two.seen().includes('Your words weren’t applied.'), two.seen().join(' | '));
  await two.settle();
});

test('two sentences right after each other: the newer one stands', async (t) => {
  const me = await page(t, own);
  await taken(me);
  await me.click('p1');
  await me.others('p1', { text: 'Theirs too' });
  equal(me.note(), TAKEN);
  await me.click('h1');
  equal(me.note(), 'Somebody else changed the text in Paragraph “Theirs too”. Their words are there now.');
  await me.settle();
});

test('a field in the panel leaves it, and a button takes it away, so it never lies over what that opens', async (t) => {
  for (const [name, says] of /** @type {const} */ ([['input', THERE], ['ui-button', '']])) {
    const me = await page(t, own), next = doc.createElement(name);
    next.tabIndex = 0;
    doc.body.append(next);
    await taken(me);
    next.focus();
    await quiet();
    equal(me.note(), says, name);
  }
});

test('the first text opened on this machine says how it ends, also when that had to wait', async (t) => {
  const root = doc.documentElement;
  root.dataset.sheet = '';
  view.localStorage.clear();
  t.after(() => { delete root.dataset.sheet; view.localStorage.clear(); });
  const me = await start(t);
  await me.click('img');
  await me.key('q');
  await me.click('p1');
  equal(me.note(), `“q” ${WAS}`);
  reads(t);
  await me.click('h1');
  match(me.note(), /saves/);
});

test('after a letter that was not written, hidden words that are replaced are still told of', async (t) => {
  const me = await page(t, (t) => {
    const section = startPage();
    Object.assign(/** @type {any} */ (section.blocks.find(({ id }) => id === 'h1')), { text: 'Hidden text' });
    return own(t, [], { section });
  });
  await me.click('img');
  await me.key('q');
  await me.click('h1');
  await me.type('!');
  await me.key('Escape');
  match(me.note(), /They were replaced\. Undo brings them back\./);
  await me.key('z', UNDO);
  match(me.note(), /^Undid: /);
  await me.settle();
});
