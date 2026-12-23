// A text on the canvas that isn't taken says why where the author looks, and not only to a screen reader: in the bar's
// place for words. It is said once and stands until the text is saved, given up or, where it was empty, written in.
import { deepEqual, equal, match, ok } from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { putSaid } from '../chrome/said-place.js';
import { createM1Page } from '../model/m1-page.js';
import { sayKey } from './key-note.js';
import { notTaken } from './not-taken.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');
const { window } = new JSDOM('<main tabindex="0"></main>', { pretendToBeVisual: true });
const { document, HTMLElement, customElements, Event, CustomEvent, KeyboardEvent } = window;
Object.assign(globalThis, { HTMLElement, customElements, Event, CustomEvent, CSS: { escape: id => id } });
// Words are fitted only where they have a height, and what is covered has none.
Object.defineProperty(HTMLElement.prototype, 'offsetHeight', { get() { return this.closest('[hidden]') ? 0 : 20; } });
await import('./bp-agility.js');

/** Waits until `ready` holds. @param {() => unknown} ready @param {string} what */
async function until(ready, what) {
  for (let end = Date.now() + 5000; !ready(); await pause(5)) ok(Date.now() < end, what);
}
const refusals = (/** @type {string[]} */ heard) => heard.filter(words => /not saved/.test(words));

/** @param {import('node:test').TestContext} t */
function mount(t) {
  const el = /** @type {any} */ (document.createElement('bp-agility'));
  document.body.append(el);
  t.after(() => el.remove());
  el.section = createM1Page();
  const find = slot => el.querySelector(`[data-slot=${slot}]`);
  /** What the part for `slot` shows; '' where it is covered or silent. */
  const seen = slot => find(slot)?.parentElement.hidden ? '' : find(slot)?.textContent ?? '';
  /** @type {string[]} */ const heard = [];
  const key = name => document.activeElement.dispatchEvent(
    new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }));
  const box = id => el.querySelector(`[data-block-id="${id}"] [data-slot=agility-text]`);
  return {
    el, find, seen, heard, key, box, why: () => seen('agility-not-taken'), note: () => seen('agility-key-note'),
    /** Each test begins with keys: what was used last is remembered for the page. */
    pick(id) {
      el.focusBlock(id);
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab' }));
    },
    open(id, words) {
      this.pick(id);
      key('Enter');
      this.type(id, words);
    },
    type(id, words) {
      box(id).value = words;
      box(id).dispatchEvent(new Event('input', { bubbles: true }));
    },
    /** Until all that was said before has been read: what is said last is read last. */
    async heardAll() {
      sayKey(find('agility-canvas'), 'The last words.');
      await until(() => heard.includes('The last words.'), 'the last words are read');
      return heard.filter(words => words !== 'The last words.');
    },
    listen() {
      const watch = new window.MutationObserver(records => records.forEach(({ addedNodes }) =>
        addedNodes.forEach(node => heard.push(node.textContent))));
      watch.observe(find('agility-said-aloud'), { childList: true });
      t.after(() => watch.disconnect());
    },
  };
}

const REFUSED = 'Heading “Hero” not saved: the editor refused the edit. The words stay in the box. ';

test('a slow answer that says no is shown until the words are saved, and read once', async t => {
  const page = mount(t), { el, why, note, key, box, heard } = page;
  /** @type {(why: Error) => void} */ let refuse = () => {};
  el.accept = () => new Promise((_, reject) => { refuse = reject; });
  page.open('h1', 'Hello');
  page.listen();
  match(note(), /saves/, 'how the text ends');
  key('Enter');
  await pause();
  equal(why(), '', 'nothing is wrong while the answer is on its way');
  refuse(new Error('No'));
  await until(() => refusals(heard).length, 'the reason is read');
  equal(why(), REFUSED + 'Press Esc to retry.');
  equal(note(), '', 'the reason goes before how the text ends');
  equal(box('h1').value, 'Hello');
  equal(page.find('agility-status')?.textContent ?? '', '', 'no second alert');
  deepEqual(heard.slice(1), [REFUSED + 'Press Esc to retry.'], 'without how the text ends once more');
  // Writing on, choosing another block and what is said of that mend nothing.
  page.type('h1', 'Hello again');
  el.select(['p1']);
  sayKey(page.find('agility-canvas'), 'Row 5, column 1.');
  equal(why(), REFUSED + 'Press Esc to retry.');
  equal(note(), '');
  el.accept = async () => ({ rev: 'next' });
  box('h1').focus();
  key('Escape');
  await until(() => !box('h1'), 'the text is saved and closed');
  equal(why(), '');
  equal(refusals(await page.heardAll()).length, 1);
});

test('sent again, the old reason goes while the answer is awaited, and a new no is said again', async t => {
  const page = mount(t), { el, find, why, key, box, heard } = page;
  page.open('h1', 'Hello');
  page.listen();
  el.readOnly = true;
  key('Escape');
  match(why(), /the editor is read-only/);
  el.readOnly = false;
  /** @type {(why: Error) => void} */ let refuse = () => {};
  el.accept = () => new Promise((_, reject) => { refuse = reject; });
  const saving = document.createElement('p');
  ok(putSaid(el, [saving], 'saving'));
  for (const times of [2, 3]) {
    key('Escape');
    sayKey(find('agility-canvas'), '');
    saving.textContent = 'Saving…';
    await until(() => box('h1').readOnly && !saving.parentElement.hidden, 'Saving… is seen');
    equal(why(), '');
    equal(box('h1').title, 'Heading “Hero” is being saved');
    refuse(new Error('No'));
    await until(() => refusals(heard).length === times, 'it is said again');
    equal(box('h1').title, 'Heading “Hero” not saved: the editor refused the edit');
    equal(why(), REFUSED + 'Press Esc to retry.');
    saving.textContent = '';
  }
});

test('covered by an error, the words are still for the hand in use, where the box points at them', async t => {
  const page = mount(t), { el, find, why, key, box } = page, error = document.createElement('p');
  page.open('a1', ' ');
  ok(putSaid(el, [error], 'error'));
  error.textContent = 'Draft not saved.';
  await until(() => !error.parentElement.hidden, 'the error is seen');
  key('Enter');
  equal(why(), '', 'it is covered');
  const pointed = () => document.getElementById(box('a1').getAttribute('aria-errormessage')).textContent;
  equal(pointed(), 'Action label cannot be empty: type words, or Esc to cancel.');
  for (const [type, props, way] of [['pointerdown', { pointerType: 'touch' }, 'tap outside'],
    ['keydown', { key: 'Tab' }, 'Esc'], ['pointerdown', { pointerType: 'touch' }, 'tap outside']]) {
    window.dispatchEvent(Object.assign(new Event(type), props));
    equal(pointed(), `Action label cannot be empty: type words, or ${way} to cancel.`);
  }
  error.textContent = '';
  await until(why, 'it comes back');
  equal(why(), pointed());
  equal(find('agility-not-taken').textContent, pointed());
});

test('the words follow what the author uses, a finger or keys', async t => {
  const page = mount(t), { el, why, key } = page;
  page.open('h1', 'Hello');
  el.readOnly = true;
  key('Escape');
  await pause();
  match(why(), /^Heading “Hero” not saved: the editor is read-only\..* Press Esc to retry\.$/);
  window.dispatchEvent(Object.assign(new Event('pointerdown'), { pointerType: 'touch' }));
  match(why(), /^Heading “Hero” not saved: .* read-only\..* Tap in the text, then outside it, to retry\.$/);
  el.readOnly = false;
});

test('a long paragraph is named by its first words, and not by all of them', async t => {
  const page = mount(t), { el, why, key } = page, section = createM1Page();
  Object.assign(section.blocks.find(({ id }) => id === 'p1'), { text: 'The lamp stands here. '.repeat(40) });
  el.section = section;
  page.open('p1', 'Out.');
  el.readOnly = true;
  key('Escape');
  await pause();
  match(why(), /^Paragraph “The lamp stands here[^”]{0,60}” not saved: the editor is read-only\. /);
  el.readOnly = false;
});

test('in little room what to do stands there, and the whole reason is still read', async t => {
  const page = mount(t), { el, key, why, find, heard } = page, drawn = () => find('agility-not-taken').dataset.said;
  page.open('h1', 'Hello');
  page.listen();
  el.readOnly = true;
  key('Escape');
  await until(() => refusals(heard).length, 'the reason is read');
  match(refusals(heard)[0], /^Heading “Hero” not saved: the editor is read-only\. .* Press Esc to retry\.$/);
  equal(drawn(), 'Not saved. Esc tries again.');
  window.dispatchEvent(Object.assign(new Event('pointerdown'), { pointerType: 'touch' }));
  equal(drawn(), 'Not saved. Tap in it, then outside.');
  match(why(), /^Heading “Hero” not saved: the editor is read-only\./);
  el.readOnly = false;
});

test('an empty action label is shown to be the reason until something is written, or it is given up', async t => {
  const page = mount(t), { why, key, box, find } = page;
  page.open('a1', ' ');
  key('Enter');
  equal(why(), 'Action label cannot be empty: type words, or Esc to cancel.');
  ok(find('agility-not-taken').id);
  equal(box('a1').getAttribute('aria-errormessage'), find('agility-not-taken').id);
  page.type('a1', 'Go');
  equal(why(), '');
  page.type('a1', '');
  key('Enter');
  match(why(), /^Action label cannot be empty/);
  key('Escape');
  ok(!box('a1'));
  equal(why(), '');
});

test('a heading says that it is empty under its own words, and not in the bar too', async t => {
  const page = mount(t), { el, why, key } = page;
  page.open('h1', ' ');
  key('Enter');
  match(el.querySelector('[data-slot=field-error]').textContent, /^Hero cannot be empty/);
  equal(why(), '');
});

test('of two texts that wait the newest speaks, and the one before comes back without being read again', async t => {
  const page = mount(t), { why, heard, find } = page;
  page.pick('h1');
  page.listen();
  const canvas = find('agility-canvas'), [one, two] = [notTaken(canvas), notTaken(canvas)];
  const how = { keys: true, touch: 'Tap.' };
  one('One.', how);
  two('Two.', how);
  equal(why(), 'Two.');
  one('');
  equal(why(), 'Two.', 'the one before is mended meanwhile');
  one('One again.', how);
  two('');
  equal(why(), 'One again.');
  two('Two again.', how);
  two('');
  equal(why(), 'One again.', 'it comes back');
  one('');
  equal(why(), '');
  deepEqual(await page.heardAll(), ['One.', 'Two.', 'One again.', 'Two again.']);
});

test('another page takes the reason with it, and words that were lost are shown until something is chosen', async t => {
  const page = mount(t), { el, why, note, key } = page;
  page.open('h1', 'Hello');
  el.readOnly = true;
  key('Escape');
  await pause();
  match(why(), /not saved/);
  el.readOnly = false;
  el.section = createM1Page();
  equal(why(), '');
  await pause();
  equal(note(), 'Heading “Hero” not saved: the document was replaced. Dropped: Hello');
  equal(why(), '');
  el.focusBlock('p1');
  equal(note(), '');
});
