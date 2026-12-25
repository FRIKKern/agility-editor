// A save on Agility's own page that was refused, or got no answer, is tried again by the page itself: the author's words
// are stored without a press once the server is back. A try nobody pressed takes nothing from the author, and stops at
// somebody else's version (docs/TEXT-OWNER.md, "Trying again by itself"). Whole, and without a browser.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { LIMIT } from '../src/chrome/standalone-request.js';
import { initialPage } from '../test-support/field-flow-service.mjs';
import { view } from '../test-support/held-saves.mjs';
import { ownPage, settled } from '../test-support/own-page.mjs';

const SECOND = 'Another paragraph', AGAIN = ' The page also tries again by itself.';
const ELSEWHERE = /changed somewhere else/, GET = 'GET /api/draft', PUT = 'PUT /api/draft';
const GONE = `Draft not saved. Your edits are still here. Couldn’t reach the editor’s server.${AGAIN} [Retry save]`;
const S = 1000;

/** A page whose clock the test sets. @param {any} t @param {object} [more] what else the server says of it
 * @param {any} [start] */
async function open(t, more, start) {
  const p = await ownPage(t, start, more);
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const wait = async (/** @type {number} */ ms) => { t.mock.timers.tick(ms); await settled(); };
  const asked = () => p.s.asked.splice(0);
  return { ...p, wait, asked, retry: () => p.press(p.byId('retry-save')),
    /** Writes in the title, and the save goes as said. */
    async fail(/** @type {any} */ how = 'before') { await p.write('h1', ' mine'); await p.s.answer(how); asked(); },
    tell: async (/** @type {string} */ type) => { view.dispatchEvent(new view.Event(type)); await settled(); } };
}
/** Everything is stored, nobody is blamed, leaving is free, and nothing more is asked. @param {any} p
 * @param {string[]} want */
async function good(p, want) {
  deepEqual([p.words(), p.stored(), p.asks()], [want, want, false]);
  ok(!ELSEWHERE.test(p.line()) && !p.line().includes('Retry save'), p.line());
  p.asked();
  await p.wait(3600 * S);
  deepEqual(p.asked(), [], 'it stops');
}

const FAILS = /** @type {const} */ (['no', 'proxy', 'before', 'after', 'cut', 'reason', 'hangs']);
for (const how of FAILS) test(`a save fails (${how}), and the server comes back: it is stored without a press, once`,
  async (t) => {
    const p = await open(t);
    await p.write('h1', ' mine');
    if (how === 'hangs') { await p.wait(LIMIT + 2 * S); await p.s.answer('before'); } else await p.s.answer(how);
    ok(p.line().endsWith(`${AGAIN} [Retry save]`), p.line());
    p.asked();
    await p.wait(6 * S);
    deepEqual(p.asked(), [GET], 'it reads first');
    equal(p.byId('retry-save').hasAttribute('disabled'), false, 'and holds nothing up meanwhile');
    equal(p.editor.hasAttribute('draft-saving'), false);
    await p.s.settle();
    equal(p.line(), 'Saved.');
    equal(p.s.page.rev, '2', 'one version');
    await good(p, ['Draft mine', SECOND]);
  });

for (const how of /** @type {const} */ (['after', 'reason'])) for (const edits of [0, 1, 2]) {
  test(`stored, but the page wasn’t told (${how}), and ${edits} edits since: the try goes on from there`, async (t) => {
    const p = await open(t);
    await p.fail(how);
    const more = [' on', ' and on'].slice(0, edits);
    for (const words of more) { await p.write('p1', words); await p.s.answer('before'); }
    await p.wait(6 * S);
    await p.s.settle();
    equal(p.s.page.rev, edits ? '3' : '2');
    await good(p, ['Draft mine', SECOND + more.join('')]);
  });
}

test('stored, refused with a reason, and the author writes on: nobody is blamed', async (t) => {
  const p = await open(t);
  await p.fail('reason');
  await p.write('p1', ' on');
  await p.s.settle();
  await good(p, ['Draft mine', `${SECOND} on`]);
});

test('it waits longer each time, never two at once, and goes on for as long as the server is away', async (t) => {
  const p = await open(t);
  await p.fail();
  for (const s of [5, 10, 20, 40, 60, 300, 300, 300]) {
    await p.wait(s * S - 1);
    deepEqual(p.asked(), [], `not before ${s} s`);
    await p.wait(1);
    deepEqual([p.asked(), p.s.waiting()], [[GET], 1]);
    equal(p.line(), GONE);
    await p.s.answer('before');
  }
  // An edit is the author's own try: it begins from the first wait again.
  await p.write('p1', ' on');
  await p.s.answer('before');
  p.asked();
  await p.wait(5 * S);
  deepEqual(p.asked(), [GET]);
  await p.s.settle();
  await good(p, ['Draft mine', `${SECOND} on`]);
});

test('a read that hangs is given up, and holds up neither Reset nor Retry save', async (t) => {
  const p = await open(t);
  await p.fail();
  await p.wait(5 * S);
  const held = () => ['reset', 'retry-save'].map((id) => p.byId(id).hasAttribute('disabled'));
  deepEqual(held(), [false, false]);
  await p.wait(LIMIT + S);
  deepEqual([held(), p.line()], [[false, false], GONE]);
  p.asked();
  await p.wait(10 * S);
  deepEqual(p.asked(), [GET]);
  await p.s.answer();
  deepEqual([p.asked(), p.s.waiting()], [[], 1], 'the first read comes late, and starts nothing');
  await p.s.settle();
  await good(p, ['Draft mine', SECOND]);
});

test('a refusal that trying again can’t mend is not tried again, and the page doesn’t say so', async (t) => {
  const p = await open(t);
  await p.fail('denied');
  equal(p.line(), 'Draft not saved. Your edits are still here. You may not. [Retry save]');
  await p.wait(3600 * S);
  await p.tell('online');
  deepEqual(p.asked(), []);
  // The same when only the read says so.
  await p.retry();
  await p.s.answer('before');
  p.asked();
  await p.wait(5 * S);
  await p.s.answer('denied');
  equal(p.line(), 'Draft not saved. Your edits are still here. You may not. [Retry save]');
  await p.wait(3600 * S);
  deepEqual(p.asked(), [GET]);
});

for (const how of /** @type {const} */ ([408, 429])) test(`${how} may pass by itself: it is tried again`, async (t) => {
  const p = await open(t);
  await p.fail(how);
  ok(p.line().endsWith(`${AGAIN} [Retry save]`), p.line());
  await p.wait(5 * S);
  await p.s.answer(how);
  p.asked();
  await p.wait(10 * S);
  deepEqual(p.asked(), [GET], 'also when the read is refused so');
  await p.s.settle();
  await good(p, ['Draft mine', SECOND]);
});

for (const how of /** @type {const} */ ([401, 403, 413])) test(`${how} is not tried again`, async (t) => {
  const p = await open(t);
  await p.fail(how);
  ok(/\[Retry save\]$/.test(p.line()) && !p.line().includes(AGAIN), p.line());
  await p.wait(3600 * S);
  await p.tell('online');
  deepEqual(p.asked(), []);
});

test('a page that is too large is not tried again', async (t) => {
  const p = await open(t);
  p.asked();
  p.editor.apply({ op: 'patch-block', id: 'p1', patch: { text: 'y'.repeat(1100000) } });
  await settled();
  ok(/\[Retry save\]$/.test(p.line()) && !p.line().includes(AGAIN), p.line());
  await p.wait(3600 * S);
  deepEqual(p.asked(), []);
});

test('a Reset without an answer is not undone by a try', async (t) => {
  const p = await open(t);
  await p.fail();
  await p.reset();
  await p.s.answer(); // It reads what became of the save.
  await p.s.answer('after');
  ok(p.line().startsWith('It isn’t clear whether the page was reset.'), p.line());
  ok(!p.line().includes(AGAIN), p.line());
  p.asked();
  await p.wait(3600 * S);
  deepEqual(p.asked(), []);
});

test('a Reset the server refused during the wait: the words are still tried, as the page says', async (t) => {
  const p = await open(t);
  await p.fail();
  await p.wait(3 * S);
  await p.reset();
  await p.s.answer();
  await p.s.answer('no');
  ok(p.line().startsWith('Could not reset the page. The page is unchanged. The disk is full. Draft not saved.'), p.line());
  ok(p.line().endsWith(`${AGAIN} [Retry save]`), p.line());
  p.asked();
  await p.wait(5 * S);
  deepEqual(p.asked(), [GET]);
  await p.s.settle();
  await good(p, ['Draft mine', SECOND]);
});

test('a Reset the server did, though it said that it failed: the words go on top', async (t) => {
  const p = await open(t);
  await p.fail();
  await p.reset();
  await p.s.answer();
  await p.s.answer('reason');
  equal(p.stored()[0], 'Draft');
  await p.wait(5 * S);
  await p.s.settle();
  await good(p, ['Draft mine', SECOND]);
});

/** Somebody else's page is there. @type {Record<string, (p: any) => void>} */
const THEIRS = {
  'the next number': () => {},
  'a lower number': (p) => { p.s.page.rev = '0'; },
  'a much higher number': (p) => { p.s.page.rev = '40'; },
};
for (const [name, number] of Object.entries(THEIRS)) {
  test(`somebody else’s version stays (${name}), and trying ends`, async (t) => {
    const p = await open(t);
    await p.fail();
    p.s.theirs('Theirs');
    number(p);
    const { rev } = p.s.page;
    const at = p.at();
    await p.wait(5 * S);
    await p.s.settle();
    deepEqual([p.stored()[0], p.s.page.rev, p.words()[0]], ['Theirs', rev, 'Draft mine']);
    ok(ELSEWHERE.test(p.line()) && p.line().includes('Copy my edit') && !p.line().includes('Retry save'), p.line());
    ok(p.at() === at, 'focus stays where the author has it');
    equal(p.asks(), true);
    p.asked();
    await p.wait(3600 * S);
    await p.tell('online');
    deepEqual(p.asked(), []);
  });
}

test('a server that lost its page: a conflict, and nothing is written', async (t) => {
  const p = await open(t), first = structuredClone(p.s.page);
  for (const words of [' a', ' b']) { await p.write('h1', words); await p.s.settle(); }
  await p.write('h1', ' c');
  await p.s.answer('before');
  p.s.page = first;
  await p.wait(5 * S);
  await p.s.settle();
  ok(ELSEWHERE.test(p.line()), p.line());
  deepEqual([p.stored()[0], p.words()[0]], ['Draft', 'Draft a b c']);
});

/** What became of the save on top of the page the server started again with, and what then came of it.
 * @type {[string, 'before' | 'after', (p: any) => void, string, string][]} */
const STARTED = [
  ['was lost, and somebody else writes', 'before', (p) => p.s.theirs('Theirs'), 'Theirs', '1001'],
  ['was stored without an answer, and somebody else writes', 'after', (p) => p.s.theirs('Theirs'), 'Theirs', '1002'],
  ['was lost', 'before', () => {}, 'Draft mine', '1001'],
  ['was stored without an answer', 'after', () => {}, 'Draft mine', '1001'],
  ['was lost, and the server starts once more', 'before', (p) => { p.s.page.rev = '2000'; }, 'Draft mine', '2001'],
];
for (const [name, how, then, stored, rev] of STARTED) {
  test(`the server started again with a page nobody has written in, and the try’s save ${name}`, async (t) => {
    const p = await open(t);
    await p.fail();
    p.s.page = { ...p.s.page, rev: '1000', fresh: true };
    await p.wait(5 * S);
    for (let i = 0; i < 3; i++) await p.s.answer(); // The read, a save that is refused, and what is there now.
    deepEqual([p.s.asked.at(-1), p.stored()[0], p.s.waiting()], [PUT, 'Draft', 1]);
    await p.s.answer(how);
    then(p);
    await p.wait(10 * S);
    await p.s.settle();
    deepEqual([p.stored()[0], p.s.page.rev, p.words()[0]], [stored, rev, 'Draft mine']);
    if (stored === 'Theirs') ok(ELSEWHERE.test(p.line()), p.line()); else await good(p, ['Draft mine', SECOND]);
  });
}

test('the first save arrives late, between the read and the save after it: the words are stored', async (t) => {
  const p = await open(t);
  await p.write('h1', ' mine');
  await p.wait(LIMIT + 2 * S);
  await p.write('p1', ' on');
  await p.s.answer('before', 1);
  await p.wait(5 * S);
  equal(p.s.waiting(), 2);
  await p.s.answer('', 1); // the read: nothing is stored yet
  equal(p.s.asked.at(-1), PUT);
  await p.s.answer(); // the late one
  equal(p.stored()[0], 'Draft mine');
  await p.s.settle();
  equal(p.s.page.rev, '3');
  await good(p, ['Draft mine', `${SECOND} on`]);
});

test('two tabs that both try: the first is stored, and the other says that the page changed', async (t) => {
  const p = await open(t);
  await p.fail();
  await p.wait(5 * S);
  await p.s.answer(); // It reads, and then the other tab is first.
  p.s.theirs('The other tab');
  await p.s.settle();
  deepEqual([p.stored()[0], p.words()[0]], ['The other tab', 'Draft mine']);
  ok(ELSEWHERE.test(p.line()), p.line());
});

/** What the author does while the page waits, or reads. @type {Record<string, [(p: any) => any, string[]]>} */
const MEANWHILE = {
  'an edit': [(p) => p.write('p1', ' on'), ['Draft mine', `${SECOND} on`]],
  'Retry save': [(p) => p.retry(), ['Draft mine', SECOND]],
  Undo: [(p) => p.pressBar('Undo'), ['Draft', SECOND]],
  Reset: [(p) => p.reset(), ['Draft', SECOND]],
};
for (const [name, [act, want]] of Object.entries(MEANWHILE)) for (const reads of [false, true]) {
  test(`${name} while the page ${reads ? 'reads' : 'waits'}: that is done, and the try is dropped`, async (t) => {
    const p = await open(t);
    await p.fail();
    await p.wait((reads ? 5 : 3) * S);
    const { signal } = reads ? /** @type {any} */ (globalThis.fetch).mock.calls.at(-1).arguments[1] : {};
    p.asked();
    await act(p);
    const own = p.asked();
    equal(own.length, 1, 'one request');
    equal(p.s.waiting(), reads ? 2 : 1);
    if (reads) {
      equal(signal.aborted, true, 'the connection is given back');
      await p.s.answer(); // The read comes all the same, and is not heard.
      deepEqual(p.asked(), []);
    }
    await p.s.settle();
    ok(Number(p.s.page.rev) <= 2);
    await good(p, want);
  });
}

test('an open text keeps its words, its cursor and focus through a try, and goes with its own save', async (t) => {
  const p = await open(t);
  await p.fail();
  await p.write('p1', ' half', '');
  const box = p.at();
  box.setSelectionRange(3, 5);
  await p.wait(5 * S);
  await p.s.answer();
  equal(p.s.asked.at(-1), PUT);
  await p.type('!');
  await p.s.settle();
  deepEqual([p.at() === box, box.isConnected, box.readOnly, box.value], [true, true, false, `${SECOND} half!`]);
  equal(p.stored()[0], 'Draft mine');
  equal(p.line(), '', 'not “Saved.”: the open text isn’t');
  await p.key('Escape');
  await p.s.settle();
  await good(p, ['Draft mine', `${SECOND} half!`]);
});

test('a field in the panel keeps its words and focus through a try', async (t) => {
  const p = await open(t);
  await p.fail();
  p.editor.focusBlock('p1');
  await settled();
  const field = p.field('text');
  ok(field, 'there is a field');
  field.focus();
  await p.type(' more');
  field.setSelectionRange(2, 4);
  await p.wait(5 * S);
  await p.s.settle();
  equal(p.stored()[0], 'Draft mine');
  deepEqual([p.at() === field, field.isConnected, field.readOnly, field.disabled, field.value, field.selectionStart,
    field.selectionEnd], [true, true, false, false, `${SECOND} more`, 2, 4]);
});

test('“Edit paragraph” keeps its words and focus through a try that ends in a conflict', async (t) => {
  const p = await open(t);
  await p.fail();
  p.editor.focusBlock('p1');
  await settled();
  p.document.querySelector('ui-button[aria-label="Edit paragraph"] [data-slot=button]').click();
  await settled();
  const box = p.at();
  equal(box.getAttribute('aria-label'), 'Paragraph text');
  await p.type(' more');
  const had = box.value;
  p.s.theirs('Theirs');
  await p.wait(5 * S);
  await p.s.settle();
  ok(ELSEWHERE.test(p.line()), p.line());
  deepEqual([p.at() === box, box.isConnected, box.value], [true, true, had]);
});

test('the read answers but each save fails: it is told once, and what the editor said stays', async (t) => {
  const p = await open(t), region = p.byId('draft-error');
  await p.fail();
  p.editor.dispatchEvent(new view.CustomEvent('bp-agility:error', { detail: { message: 'The editor said this.' } }));
  await settled();
  const words = region.textContent;
  ok(words.endsWith(`${AGAIN} The editor said this.`), words);
  let changes = 0;
  const seen = new view.MutationObserver((/** @type {any[]} */ list) => { changes += list.length; });
  seen.observe(region, { childList: true, characterData: true, subtree: true });
  for (const s of [5, 10, 20]) {
    await p.wait(s * S);
    await p.s.answer();
    equal(p.s.asked.at(-1), PUT);
    await p.s.answer('before');
    equal(region.textContent, words);
  }
  equal(changes, 0, 'nothing is read out again');
  await p.wait(40 * S);
  await p.s.settle();
  equal(region.textContent, 'Saved. The editor said this.');
  seen.disconnect();
  await good(p, ['Draft mine', SECOND]);
});

test('“Saved.” goes when a text is written in, and what the editor said beside it stays', async (t) => {
  const p = await open(t), region = p.byId('draft-error');
  await p.fail();
  p.editor.dispatchEvent(new view.CustomEvent('bp-agility:error', { detail: { message: 'The editor said this.' } }));
  await p.wait(5 * S);
  await p.s.settle();
  equal(region.textContent, 'Saved. The editor said this.');
  await p.write('p1', ' half', '');
  equal(region.textContent, 'The editor said this.');
  ok(region.hasAttribute('data-quiet'), 'and is not read out again');
  await p.key('Escape');
  await p.s.settle();
  await good(p, ['Draft mine', `${SECOND} half`]);
});

test('focus on Retry save: it stays while the page tries, goes to the page when that worked', async (t) => {
  const p = await open(t);
  await p.fail();
  const button = p.byId('retry-save').querySelector('button');
  button.focus();
  await p.wait(5 * S);
  await p.s.answer('before');
  ok(p.at() === button, 'a failed try leaves it');
  await p.wait(10 * S);
  await p.s.settle();
  equal(p.byId('retry-save').hidden, true);
  ok(p.editor.contains(p.at()), 'the button is gone, and focus is not lost with it');
  await good(p, ['Draft mine', SECOND]);
});

/** What is scrolled to from now on: a block by its id, else the element's own, or ''. @param {any} t */
function scrolls(t) {
  const { prototype } = view.HTMLElement, { focus } = prototype, seen = /** @type {string[]} */ ([]);
  const note = (/** @type {any} */ node) => { seen.push(node.dataset.blockId ?? node.id); };
  t.after(() => { prototype.focus = focus; Reflect.deleteProperty(prototype, 'scrollIntoView'); });
  prototype.focus = function (/** @type {any} */ how) { if (!how?.preventScroll) note(this); focus.call(this, how); };
  prototype.scrollIntoView = function () { note(this); };
  return seen;
}

test('Retry save is refused, and the page’s own try works: focus goes to the block, nothing scrolls', async (t) => {
  const p = await open(t);
  await p.fail();
  await p.retry();
  await p.s.answer('before');
  ok(p.byId('retry-save').contains(p.at()), 'focus is still on the button');
  const seen = scrolls(t); // The author scrolls on, and presses nothing.
  await p.wait(5 * S);
  await p.s.settle();
  equal(p.byId('retry-save').hidden, true);
  deepEqual([p.at().dataset.blockId, seen], ['h1', []]);
  await good(p, ['Draft mine', SECOND]);
});

test('the author’s own Retry save works: focus goes to the block, and it is scrolled to', async (t) => {
  const p = await open(t);
  await p.fail();
  const seen = scrolls(t);
  await p.retry();
  await p.s.settle();
  deepEqual([p.at().dataset.blockId, seen.filter(Boolean)], ['h1', ['h1']]);
  await good(p, ['Draft mine', SECOND]);
});

test('focus on Retry save, and the try meets somebody else’s version: focus goes to the words about it', async (t) => {
  const p = await open(t);
  await p.fail();
  p.byId('retry-save').querySelector('button').focus();
  p.s.theirs('Theirs');
  const seen = scrolls(t);
  await p.wait(5 * S);
  await p.s.settle();
  ok(p.at() === p.byId('draft-error'), 'the button is gone, and focus is not lost with it');
  deepEqual(seen, [], 'and nothing scrolls');
});

test('online, or the page shown again: at once, but five seconds after the last try, and never lost', async (t) => {
  for (const type of ['online', 'visibilitychange', 'pageshow']) {
    const p = await open(t);
    await p.fail();
    for (const s of [5, 10, 20, 40]) { await p.wait(s * S); await p.s.answer('before'); }
    p.asked();
    await p.wait(2 * S);
    await p.tell(type);
    await p.tell(type);
    deepEqual(p.asked(), [], `${type}: too soon`);
    await p.wait(3 * S);
    deepEqual(p.asked(), [GET], `${type}: postponed, not lost`);
    await p.s.answer('before');
    await p.wait(20 * S);
    await p.tell(type);
    await p.wait(0);
    deepEqual(p.asked(), [GET], `${type}: at once`);
    await p.s.settle();
    await good(p, ['Draft mine', SECOND]);
    t.mock.timers.reset();
  }
});

test('online while a read or a save hangs is not lost either', async (t) => {
  const p = await open(t);
  await p.fail();
  await p.wait(5 * S);
  p.asked();
  await p.wait(2 * S);
  await p.tell('online');
  await p.wait(3 * S);
  deepEqual(p.asked(), [GET], 'a new read in place of the one that hangs');
  await p.s.answer('', 1);
  equal(p.s.asked.at(-1), PUT);
  await p.tell('online');
  await p.wait(LIMIT + 2 * S);
  p.asked();
  await p.wait(5 * S);
  deepEqual(p.asked(), [GET], 'soon after the save gave up');
});

test('the page shown again while a read hangs: that read goes on, and the next one comes soon', async (t) => {
  const p = await open(t);
  await p.fail();
  for (const s of [5, 10, 20]) { await p.wait(s * S); await p.s.answer('before'); }
  await p.wait(40 * S);
  p.asked();
  await p.wait(6 * S);
  await p.tell('visibilitychange');
  await p.wait(0);
  deepEqual(p.asked(), []);
  await p.s.answer('before');
  await p.wait(5 * S);
  deepEqual(p.asked(), [GET]);
});

test('a question that is open is answered first: no try takes the press on it away', async (t) => {
  const p = await open(t);
  await p.fail();
  await p.press(p.byId('reset'));
  ok(p.question(), 'Reset asks');
  await p.wait(60 * S);
  deepEqual(p.asked(), []);
  await p.say('');
  await p.wait(5 * S);
  deepEqual(p.asked(), [GET]);
  await p.press(p.byId('reset'));
  ok(p.question(), 'also when it is asked during the read');
  await p.s.answer();
  deepEqual(p.asked(), [], 'nothing is sent');
  await p.say('reset');
  await p.s.settle();
  await good(p, ['Draft', SECOND]);
});

const BUTTONS = '[role=group][aria-label="Existing field content"] ui-button';
/** Asks to fill the paragraph from a field that has words already. The panel asks what to do with them. */
async function fill(/** @type {any} */ p) {
  p.editor.focusBlock('p1');
  await settled();
  const pick = p.document.querySelector('#field-binding ui-select[aria-label="Document field"]');
  pick.value = 'intro';
  pick.dispatchEvent(new view.CustomEvent('valuechange'));
  await settled();
  p.document.querySelector('#field-binding ui-button[aria-label="Fill this block"] [data-slot=button]').click();
  await settled();
}
const INTRO = { fields: [{ name: 'intro', title: 'Intro', type: 'string' }], values: { intro: 'Kept words' } };
/** What the panel asks, and where focus is. @param {any} p */
const asking = (p) => [[...p.document.querySelectorAll(BUTTONS)].map((node) => node.textContent), p.at().textContent];
const ASKED = [['Keep existing value', 'Overwrite with this block', 'Cancel'], 'Keep existing value'];

for (const when of ['before the try', 'during its read', 'during its save']) {
  test(`a question in the panel is not taken away by a try (asked ${when}), and keeps focus`, async (t) => {
    const p = await open(t, INTRO);
    await p.fail();
    if (when !== 'before the try') await p.wait(5 * S);
    if (when === 'during its save') { await p.s.answer(); equal(p.s.asked.at(-1), PUT); }
    await fill(p);
    // jsdom gives a span no focus of its own; BarkUI makes it a button.
    const first = p.document.querySelector(`${BUTTONS} [data-slot=button]`);
    first.tabIndex = 0;
    first.focus();
    deepEqual(asking(p), ASKED);
    if (when !== 'before the try') await p.s.answer();
    for (let i = 0; i < 4; i++) { await p.wait(5 * S); await p.s.settle(); }
    deepEqual(asking(p), ASKED);
    ok(p.at() === first, 'focus stays on the answer');
    equal(p.stored()[0], when === 'during its save' ? 'Draft mine' : 'Draft', 'no save goes while it stands');
    first.click();
    await settled();
    await p.s.settle();
    equal(p.document.querySelector(BUTTONS), null);
    deepEqual([p.editor.section.blocks[1].binding?.field, p.s.page.values], ['intro', { intro: 'Kept words' }]);
    equal(p.stored()[0], 'Draft mine');
  });
}

test('Cancel in the panel’s question: then the page tries', async (t) => {
  const p = await open(t, INTRO);
  await p.fail();
  await fill(p);
  await p.wait(60 * S);
  deepEqual(p.asked(), []);
  p.document.querySelector(`${BUTTONS}[aria-label=Cancel] [data-slot=button]`).click();
  await p.wait(5 * S);
  deepEqual(p.asked(), [GET]);
  await p.s.settle();
  equal(p.stored()[0], 'Draft mine');
});

/** The other choices that stand in the panel ask for no wait: a save leaves them as they are. How each comes up, and its
 * button. @type {Record<string, [(p: any) => any, string]>} */
const CHOICES = {
  'a caption for the picture before': [async (p) => { await p.put('b.png'); }, 'Keep caption'],
  'a description that went with its picture': [async (p) => { await p.put('b.png'); }, 'Use the old description'],
  'a description for an address that is mended': [async (p) => { await p.put('a.png', true); }, 'Keep description'],
  'a name the page has already': [async (p) => {
    p.editor.focusBlock('p1');
    await settled();
    const name = p.document.querySelector('#field-binding input[aria-label="Field name"]');
    name.focus();
    await p.type('intro');
  }, 'Pick Intro from Document field'],
};
for (const [name, [ask, label]] of Object.entries(CHOICES)) {
  test(`a choice in the panel stands through a try, with its focus: ${name}`, async (t) => {
    const start = initialPage().sections[0];
    start.blocks.push({ id: 'pic', type: 'figure', alt: 'A lamp', caption: 'By the door',
      src: `${name.includes('mended') ? 'ftp' : 'https'}://example.org/a.png` });
    const p = await open(t, INTRO, start);
    const put = async (/** @type {string} */ file) => {
      p.editor.focusBlock('pic');
      await settled();
      const src = p.field('src');
      src.focus();
      src.value = `https://example.org/${file}`;
      src.dispatchEvent(new view.Event('input', { bubbles: true }));
      await p.key('Enter');
      if (p.s.waiting()) await p.s.answer('before');
    };
    await p.fail();
    await ask({ ...p, put });
    const button = p.document.querySelector(`ui-button[aria-label="${label}"] [data-slot=button]`);
    const up = () => !button.closest('[hidden]') && !button.closest('ui-button').hasAttribute('disabled');
    ok(button && up(), 'it is there');
    button.tabIndex = 0;
    button.focus();
    ok(p.at() === button);
    p.asked();
    await p.wait(5 * S);
    deepEqual(p.asked(), [GET]);
    await p.s.answer();
    deepEqual([p.asked(), up(), p.at() === button], [[PUT], true, true], 'while it saves');
    await p.s.settle();
    // The name isn't added yet, so not all is saved.
    equal(p.line(), name.startsWith('a name') ? '' : 'Saved.');
    deepEqual([button.isConnected, up(), p.at() === button], [true, true, true], 'and after');
  });
}

test('More is open: no try’s save takes the press on Reset away', async (t) => {
  const p = await open(t), more = p.byId('reset').closest('ui-popover');
  await p.fail();
  await p.wait(5 * S);
  more.open = true;
  p.asked();
  await p.s.answer();
  await p.wait(60 * S);
  deepEqual(p.asked(), [], 'also when it was opened during the read');
  equal(p.byId('reset').hasAttribute('disabled'), false);
  more.open = false;
  await p.wait(5 * S);
  deepEqual(p.asked(), [GET]);
  await p.s.settle();
  await good(p, ['Draft mine', SECOND]);
});

test('a page that is left tries no more, until the browser brings it back', async (t) => {
  const p = await open(t);
  await p.fail();
  await p.tell('pagehide');
  await p.wait(3600 * S);
  deepEqual(p.asked(), []);
  await p.tell('pageshow');
  await p.wait(0);
  deepEqual(p.asked(), [GET]);
  await p.s.settle();
  await good(p, ['Draft mine', SECOND]);
});

test('another page is put in: the one before it is not tried', async (t) => {
  const p = await open(t);
  await p.fail();
  p.editor.section = structuredClone(p.s.page.section);
  await settled();
  await p.wait(5 * S);
  await p.s.settle();
  await p.wait(3600 * S);
  deepEqual(p.asked(), [GET], 'it reads, and sends nothing');
  equal(p.line(), '');
});
