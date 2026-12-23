// A refused text waits in its block, and something else is drawn there. Whatever it is, the words are in a box, on the
// page or in Recovered text after it, and in the end nothing counts as unsaved.
import { deepEqual, equal, match, ok } from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { document, window } from '../../test-support/refused-page.mjs';
import { open } from '../../test-support/recovered-page.mjs';
import { replaceWords, textsOn } from '../canvas/open-texts.js';
import { mountBindingPanel } from '../chrome/binding-mount.js';

globalThis.DOMParser = window.DOMParser;
const WORDS = 'Words that wait', settled = () => pause(80);

/** @param {import('node:test').TestContext} t */
async function waiting(t) {
  const page = open(t), { el } = page, side = document.body.appendChild(document.createElement('div'));
  const panel = mountBindingPanel(el, side);
  t.after(() => { panel.destroy(); side.remove(); });
  await page.refused('p1', WORDS);
  el.accept = null;
  const form = () => el.querySelector('[role=group][aria-label="Edit paragraph"]');
  const press = (/** @type {string} */ name, at = side) =>
    at.querySelector(`ui-button[aria-label="${name}"] [data-slot=button]`).click();
  return {
    ...page, form, press, paragraph: () => el.querySelector('[data-block-id=p1] p'),
    recovered: () => page.find('agility-recovered-note')?.textContent ?? '',
    openForm() { panel.sync(); press('Edit paragraph'); },
    type(/** @type {string} */ words) {
      const box = form().querySelector('textarea');
      box.value = words;
      box.dispatchEvent(new window.Event('input', { bubbles: true }));
    },
    open: () => textsOn(page.find('agility-canvas')).length,
  };
}

/** @type {[string, (p: any) => unknown][]} */ const WAYS = [
  ['the form is opened', p => p.openForm()],
  ['the form is opened and written in', p => { p.openForm(); p.type('In the form'); }],
  ['the form is opened and given up', p => { p.openForm(); p.press('Cancel paragraph', p.form()); }],
  ['the form is opened and applied', p => {
    p.openForm();
    p.type('In the form');
    p.press('Apply paragraph', p.form());
  }],
  ['anything else is drawn there',
    p => { replaceWords(p.paragraph(), 'it was drawn again', document.createTextNode('x')); }],
];
for (const [what, act] of WAYS) test(`${what}: the words that waited can be fetched`, async t => {
  const page = await waiting(t);
  await act(page);
  await settled();
  match(page.recovered(), new RegExp(`^Paragraph .* not saved: .*: ${WORDS}$`));
  equal(page.open(), 0, 'the text has come to its end');
  equal(page.why(), '', 'and the bar no longer asks for it');
});

test('the form says where the words went, and only when there were any', async t => {
  const page = await waiting(t);
  page.openForm();
  equal(page.form().querySelector('[role=status]').textContent,
    'What you had written in the paragraph is in Recovered text.');
  page.press('Cancel paragraph', page.form());
  page.openForm();
  equal(page.form().querySelector('[role=status]').textContent, '');
  page.show();
  equal(page.texts().length, 1, 'the words are there once');
});

for (const [what, redraw] of /** @type {[string, (el: any) => void][]} */ ([
  ['the canvas is drawn again', el => el.refreshValues()], ['another frame', el => { el.frame = 'compact'; }]])) {
  test(`${what}: the text is put back, or its words are saved`, async t => {
    const page = await waiting(t);
    redraw(page.el);
    await settled();
    ok(page.box('p1')?.value === WORDS || JSON.stringify(page.el.section).includes(WORDS));
    equal(page.open(), page.box('p1') ? 1 : 0);
  });
}

test('the author opens the same block while the first text is off the page: both texts are kept', async t => {
  const page = await waiting(t), { el } = page, canvas = page.find('agility-canvas');
  const send = (/** @type {string} */ type) =>
    canvas.dispatchEvent(new window.MouseEvent(type, { bubbles: true, cancelable: true }));
  send('pointerdown');
  el.refreshValues();
  await settled();
  page.pick('p1');
  page.key('Enter');
  page.box('p1').value = 'Second words';
  page.box('p1').dispatchEvent(new window.Event('input', { bubbles: true }));
  send('pointerup');
  await settled();
  await settled();
  equal(page.box('p1').value, 'Second words', 'what is being written stays');
  match(page.recovered(), new RegExp(`${WORDS}$`));
  equal(page.open(), 1);
});

test('the page can’t be drawn after a step: the text doesn’t count for ever', async t => {
  const page = await waiting(t), make = document.createElement;
  let left = 1;
  // The error is still told of, as before. Here it is awaited, and not counted against the test.
  const heard = process.listeners('unhandledRejection');
  process.removeAllListeners('unhandledRejection');
  const wrong = new Promise(done => { process.once('unhandledRejection', done); });
  document.createElement = function (/** @type {any} */ name, /** @type {any[]} */ ...rest) {
    if (left && name === 'div') { left--; throw new Error('It can’t be drawn.'); }
    return make.call(this, name, ...rest);
  };
  t.after(() => {
    document.createElement = make;
    process.removeAllListeners('unhandledRejection');
    for (const each of heard) process.on('unhandledRejection', each);
  });
  page.box('p1').focus();
  page.key('Escape');
  match(String(await Promise.race([wrong, pause(2000)])), /can’t be drawn/);
  await settled();
  ok(JSON.stringify(page.el.section).includes(WORDS), 'the step is in the page');
  page.el.refreshValues();
  await settled();
  ok(!page.box('p1'));
  equal(page.why(), '');
  equal(page.open(), 0, 'the next drawing ends it');
  equal(page.recovered(), '', 'and the words are in one place');
});

/** The ways to put something in place of what stands in a node, by name. */
const REPLACES = ['replaceChildren', 'replaceWith', 'inner' + 'HTML'];

test('nothing that stands in a block is replaced in another way', () => {
  /** What each file does with nodes of its own, that no text can stand in. */
  const OWN = { 'guides.js': 1, 'open-texts.js': 1, 'text-box.js': 1 };
  const found = Object.fromEntries(readdirSync(new URL('../canvas/', import.meta.url))
    .filter(file => file.endsWith('.js')).map(file => [file, [...readFileSync(new URL(`../canvas/${file}`,
      import.meta.url), 'utf8').matchAll(new RegExp(REPLACES.join('|'), 'g'))].length])
    .filter(([, count]) => count));
  deepEqual(found, OWN);
  const form = readFileSync(new URL('../chrome/paragraph-editor.js', import.meta.url), 'utf8');
  ok(!REPLACES.some(way => form.includes(way)));
});
