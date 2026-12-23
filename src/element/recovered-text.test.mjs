// A text whose page or block is gone while it waits: its words stay behind the bar's button, all of them, until the
// author has removed them, whatever is said, chosen, undone or loaded meanwhile.
import { deepEqual, equal, match, ok } from 'node:assert/strict';
import test from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { document, mount, until, window } from '../../test-support/refused-page.mjs';
import { createM1Page } from '../model/m1-page.js';
import { sayKey } from './key-note.js';

const SOME = 'Some text wasn’t saved.';
const settled = () => pause(120);
/** The page, with a paragraph that has no place of its own, so that a host's page lets it be deleted. */
function page1() {
  const section = createM1Page();
  for (const { places } of Object.values(section.layout.frames)) delete places?.p1;
  return section;
}
/** The host takes steps that delete a block, and says no to all others. */
const onlyDeletes = async (/** @type {any[]} */ ops) => {
  if (ops[0].op !== 'remove-block') throw new Error('No');
  return { rev: `r${Math.random()}` };
};

/** @param {import('node:test').TestContext} t */
function open(t) {
  const page = mount(t), { el, find } = page;
  el.section = page1();
  const slot = () => find('agility-recovered')?.querySelector('[data-slot=button]') ?? null;
  const dialog = () => el.querySelector('ui-dialog');
  const button = (/** @type {string} */ name, at = 0) =>
    [...dialog().querySelectorAll('button')].filter(({ textContent }) => textContent === name)[at];
  return {
    ...page, slot, dialog, button,
    line: () => page.seen('agility-recovered-note') && find('agility-recovered-note').dataset.said,
    show() { slot().click(); },
    close() {
      dialog().open = false;
      dialog().dispatchEvent(new window.CustomEvent('openchange', { detail: { value: false } }));
    },
    /** Why and words of each text in the open dialog. */
    texts: () => [...dialog().querySelectorAll('section')].map(section => [section.querySelector('h3').textContent,
      section.querySelector('[data-slot=agility-recovered-text]')?.textContent ?? section.textContent]),
    async refused(/** @type {string} */ id, /** @type {string} */ words) {
      el.accept = onlyDeletes;
      page.open(id, words);
      await settled();
      page.key('Escape');
      await settled();
      ok(page.box(id), `${id} waits`);
    },
    asks() {
      const event = new window.Event('beforeunload', { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    },
  };
}
const LONG = 'The lamp stands by the window, and it is lit at four. '.repeat(5).trim();

test('the block is deleted: the words outlive the next answer, a choice, Undo, and another page', async t => {
  const page = open(t), { el, line, slot, find } = page;
  await page.refused('p1', LONG);
  equal(slot(), null);
  ok(el.deleteBlock());
  await settled();
  equal(line(), SOME, 'on the screen');
  match(find('agility-recovered-note').textContent, /^Paragraph .* not saved: the block was deleted\. It is in Re/);
  sayKey(find('agility-canvas'), 'Row 5, column 1.');
  equal(line(), '', 'the newest answer is shown');
  ok(slot(), 'beside it, the button');
  el.focusBlock('h1');
  equal(line(), SOME, 'and the line is back after it');
  el.accept = async () => ({ rev: 'undone' });
  el.undo();
  await settled();
  ok(el.section.blocks.some(({ id }) => id === 'p1'), 'the block is back');
  ok(!JSON.stringify(el.section).includes('lamp'), 'without the words that were never in the page');
  el.section = createM1Page();
  el.focusBlock(el.section.blocks[0].id);
  equal(line(), SOME, 'a page that is loaded chooses its first block at once');
  page.show();
  deepEqual(page.texts(), [[page.texts()[0][0], LONG]]);
  match(page.texts()[0][0], /^Paragraph “.*”: the block was deleted\.$/);
});

test('two texts give two entries, the newest first, and each is read once', async t => {
  const page = open(t), { el } = page;
  page.pick('h1');
  page.listen();
  await page.refused('h1', 'Heading words');
  await page.refused('p1', 'Paragraph words');
  page.heard.length = 0;
  el.section = createM1Page();
  await until(() => page.heard.length > 1, 'both are read');
  const heard = (await page.heardAll()).filter(words => /Recovered text/.test(words));
  equal(heard.length, 2);
  equal(heard.filter(words => words.endsWith(': Heading words')).length, 1);
  equal(heard.filter(words => words.endsWith(': Paragraph words')).length, 1);
  equal(page.why(), '', 'no box is left to mend');
  page.show();
  deepEqual(page.texts().map(([why, words]) => [/the page was replaced\.$/.test(why), words]).sort(),
    [[true, 'Heading words'], [true, 'Paragraph words']]);
});

test('a text that lost its block is not hidden behind another that waits in its box', async t => {
  const page = open(t), { el } = page;
  await page.refused('p1', 'Paragraph words');
  await page.refused('h1', 'Heading words');
  ok(el.apply({ op: 'remove-block', id: 'p1' }));
  await settled();
  match(page.why(), /^Heading “Hero” not saved/);
  ok(page.slot(), 'the button is there beside it');
  el.focusBlock('a1');
  ok(page.slot());
  equal(page.box('h1').value, 'Heading words');
  el.accept = async () => ({ rev: 'saved' });
  page.box('h1').focus();
  page.key('Escape');
  await until(() => !page.box('h1'), 'the heading is saved');
  sayKey(page.find('agility-canvas'), '');
  equal(page.line(), SOME, 'then the line is seen too');
});

test('seen once, the line is gone and the button stays, until another text comes', async t => {
  const page = open(t), { el } = page;
  await page.refused('h1', 'First words');
  el.section = createM1Page();
  await settled();
  equal(page.line(), SOME);
  page.show();
  page.close();
  equal(page.line(), '');
  ok(page.slot());
  await page.refused('p1', 'Second words');
  el.section = createM1Page();
  await settled();
  equal(page.line(), SOME);
  page.show();
  deepEqual(page.texts().map(([, words]) => words), ['Second words', 'First words']);
});

test('Copy, and what is said when it fails; leaving asks until each is copied or removed', async t => {
  const page = open(t), { el } = page;
  await page.refused('h1', 'First words');
  await page.refused('p1', 'Second words');
  equal(page.asks(), false, 'the boxes are the page’s own to warn about');
  el.section = createM1Page();
  await settled();
  equal(page.asks(), true);
  page.show();
  let works = false;
  /** @type {string[]} */ const copied = [];
  Object.defineProperty(window.navigator, 'clipboard', { configurable: true, value: { async writeText(text) {
    if (!works) throw new Error('No');
    copied.push(text);
  } } });
  const said = () => page.dialog().querySelector('section [role=status]').textContent;
  page.button('Copy text').click();
  await pause();
  equal(said(), 'Couldn’t copy. Select the text and copy it yourself.');
  works = true;
  page.button('Copy text').click();
  await pause();
  equal(said(), 'Copied.');
  equal(copied[0], page.texts()[0][1]);
  equal(page.asks(), true, 'one is left');
  page.button('Remove', 1).click();
  equal(page.asks(), false);
  page.button('Undo').click();
  equal(page.asks(), true);
  el.remove();
  equal(page.asks(), false, 'an editor that is gone asks nothing');
  document.body.append(el);
  equal(page.asks(), true);
});

test('Remove can be undone until the dialog is closed; after the last one the button goes', async t => {
  const page = open(t), { el } = page;
  await page.refused('h1', 'Words');
  el.section = createM1Page();
  await settled();
  page.show();
  page.button('Remove').click();
  match(page.texts()[0][1], /Removed\./);
  equal(document.activeElement, page.button('Undo'));
  page.button('Undo').click();
  equal(page.texts()[0][1], 'Words');
  equal(document.activeElement, page.button('Remove'));
  page.close();
  ok(page.slot(), 'nothing was removed');
  page.show();
  page.button('Remove').click();
  page.close();
  equal(page.slot(), null);
  ok(page.find('agility-canvas').contains(document.activeElement), 'focus is on the page');
  equal(page.find('agility-said').style.display, '');
});

test('an open text stays open while the dialog is, and has its caret after', async t => {
  const page = open(t), { el } = page;
  await page.refused('h1', 'Words');
  el.section = createM1Page();
  await settled();
  page.open('p1', 'Half a sen');
  const box = page.box('p1');
  box.setSelectionRange(4, 4);
  const down = new window.MouseEvent('mousedown', { bubbles: true, cancelable: true });
  page.slot().dispatchEvent(down);
  ok(down.defaultPrevented, 'the press takes no focus');
  page.show();
  page.button('Close').closest('ui-dialog-content').hidden = false;
  page.button('Close').focus();
  await settled();
  equal(page.box('p1'), box);
  equal(box.readOnly, false);
  page.close();
  equal(document.activeElement, box);
  equal(box.selectionStart, 4);
});

test('the page is another one while the box still stands: no retry is offered, and the words are kept', async t => {
  const page = open(t), { el } = page;
  page.open('h1', 'Words');
  el.setAttribute('doc-id', 'other');
  page.key('Escape');
  await settled();
  ok(!page.box('h1'));
  equal(page.why(), '');
  page.show();
  deepEqual(page.texts(), [['Heading “Hero”: the page was replaced.', 'Words']]);
});

test('what the author gave up, or left as it was, is not kept', async t => {
  const page = open(t), { el } = page;
  await page.refused('h1', 'Words');
  page.type('h1', '');
  el.section = createM1Page();
  await settled();
  page.open('p1', el.section.blocks.find(({ id }) => id === 'p1').text);
  el.section = createM1Page();
  await settled();
  equal(page.slot(), null);
  equal(page.asks(), false);
});
