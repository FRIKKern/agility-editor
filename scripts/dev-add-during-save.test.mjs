// A block chosen in + Block is always added, in headless Chrome: while a save runs, when its answer or a photo lands
// under the open list, from either button; one Undo takes it back. While Reset or Load replaces the page the list says
// that nothing can be added. When an app is slow to take the block, focus waits on the button the author used, far
// down a long article too.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { author, EDITOR, PALETTE, PANEL, TOP } from '../test-support/article-author.mjs';
import { lookName } from '../test-support/dev-looks.mjs';
import { until } from '../test-support/dev-editor-tab.mjs';
import { drawPhotos } from '../test-support/photo-files.mjs';
import { openPhotoTab } from '../test-support/photo-tab.mjs';
import { askForNewer, resetPage } from '../test-support/reset.mjs';
import { findChrome } from './lib/chrome.mjs';

/** @typedef {import('../test-support/dev-looks.mjs').LOOKS[number]} Look */
const skip = !findChrome();
const LOOKS = /** @type {Look[]} */ ([[1440, 'wide', 'light', 16], [390, 'compact', 'light', 16]]);
const SAID = `document.querySelector('${PALETTE} [role=status]').textContent`;
const LISTED = `!!document.activeElement?.closest('${PALETTE}')`;
const focused = (/** @type {string} */ at) => `document.activeElement === document.querySelector('${at}')`;
/** The type of the block after `id` on the page. */
const next = (/** @type {string} */ id) =>
  `${EDITOR}.section.blocks[${EDITOR}.section.blocks.findIndex((b) => b.id === '${id}') + 1].type`;
const edit = (/** @type {string} */ id, /** @type {string} */ words, field = 'text') =>
  `${EDITOR}.apply({ op: 'patch-block', id: '${id}', set: ${JSON.stringify({ [field]: words })} }, 'Edit')`;

/** From now on every load and save waits in `window.held` until `window.go()`. */
const HOLD = `(() => {
  const real = fetch;
  window.held = [];
  window.fetch = async (to, init) => {
    if (/^\\/api\\/(draft|reset)$/.test(String(to))) await new Promise((done) => window.held.push(done));
    return real(to, init);
  };
  window.go = () => window.held.shift()?.();
})()`;
/** Lets every save through until all is stored. @param {(js: string) => Promise<any>} evaluate */
const letGo = (evaluate) => until(() => evaluate(`window.go(), !window.held.length && !${EDITOR}.readOnly`),
  'the last save');

for (const look of LOOKS) {
  test(`at ${lookName(look)} a save’s answer comes with the list open: the block is added at once, in one step`, {
    skip, timeout: 120000,
  }, async (t) => {
    const me = await author(t, look), { evaluate, press, wait } = me;
    await evaluate(HOLD);
    /** @type {string[]} */ const wrong = [];
    for (const button of [TOP, PANEL]) {
      const where = button === TOP ? 'the header' : 'the panel';
      await me.choose('p5-3');
      const was = await evaluate(`${EDITOR}.rev`);
      await evaluate(edit('p9-1', `One, ${where}`));
      await wait('window.held.length === 1');
      await evaluate(edit('p9-2', `Two, ${where}`));
      if (button === TOP) await evaluate("scrollTo({ top: 0, behavior: 'instant' })");
      await me.settle();
      await me.openWith(button);
      // The first save is answered, and the next one goes at once: the page never stops saving.
      await evaluate('window.go()');
      await wait(`window.held.length === 1 && ${EDITOR}.rev !== '${was}'`);
      equal(await evaluate(LISTED), true, `${where}: the list is still open`);
      await me.type('hea');
      await press('Enter');
      const at = await evaluate(`({ next: ${next('p5-3')}, said: ${SAID}, list: ${LISTED},
        saving: ${EDITOR}.getAttribute('draft-saving') })`);
      console.log(`ADDED ${lookName(look)} from ${where} ${JSON.stringify(at)}`);
      await me.shot(`add-during-save-${button === TOP ? 'header' : 'panel'}`);
      if (at.saving !== 'save') wrong.push(`${where}: no save was running`);
      if (at.next !== 'heading' || at.list) wrong.push(`${where}: the block isn’t added. It says “${at.said}”`);
      await letGo(evaluate);
      if (at.next !== 'heading') { await press('Escape'); continue; }
      equal((await me.after('p5-3')).type, 'heading', `${where}: and it is stored`);
      equal(await evaluate(`${EDITOR}.undo()`), true);
      equal(await evaluate(next('p5-3')), 'paragraph', `${where}: one Undo takes the block back`);
      equal(await evaluate(`${EDITOR}.section.blocks.find(({ id }) => id === 'p9-2').text`), `Two, ${where}`);
      await letGo(evaluate);
    }
    equal(wrong.join('\n'), '');
  });
}

test('a photo lands during a save with the list open: the block chosen then is added, and one Undo takes it', {
  skip, timeout: 120000,
}, async (t) => {
  const tab = await openPhotoTab(t), { evaluate, click, draft } = tab;
  const [slow] = await drawPhotos(tab.port, [{ type: 'image/jpeg', quality: 0.93, width: 4032, height: 5000, seed: 43,
    grain: 16 }]);
  const LANDED = `${EDITOR}.section.blocks.find(({ id }) => id === 'img').src.startsWith('data:image/jpeg')`;
  await tab.select('img');
  await evaluate(HOLD);
  await evaluate(edit('h1', 'Held', 'heading'));
  await until(() => evaluate('window.held.length === 1'), 'the held save');
  await tab.choose('slow.jpg', slow);
  await evaluate("scrollTo({ top: 0, behavior: 'instant' })");
  await click(TOP);
  await until(() => evaluate(LISTED), 'the open list');
  equal(await evaluate(LANDED), false, 'the photo is still being made ready');
  await until(() => evaluate(LANDED), 'the photo on the page', 30000);
  equal(await evaluate(LISTED), true, 'the list is still open');
  const page = await evaluate(`${EDITOR}.section`);
  await click('li[data-template-id=heading] [data-slot=button]');
  const at = await evaluate(`({ next: ${next('img')}, said: ${SAID},
    saving: ${EDITOR}.getAttribute('draft-saving') })`);
  console.log(`PHOTO ${JSON.stringify(at)}`);
  deepEqual(at, { next: 'heading', said: '', saving: 'save' });
  const added = await evaluate(`${EDITOR}.section`);
  await letGo(evaluate);
  deepEqual((await draft()).section, added, 'the next save has the photo and the block');
  equal(await evaluate(`${EDITOR}.undo()`), true);
  deepEqual(await evaluate(`${EDITOR}.section`), page, 'one step back');
  await letGo(evaluate);
});

for (const way of ['Reset', 'Load']) {
  test(`while ${way} replaces the page the list says that nothing can be added, and after it a block can`, {
    skip, timeout: 120000,
  }, async (t) => {
    const me = await author(t, LOOKS[0]), { evaluate, press, wait } = me;
    const plain = (/** @type {string} */ at) => evaluate(`document.querySelector('${at}').scrollIntoView(
      { block: 'nearest', behavior: 'instant' })`).then(() => me.settle()).then(() => me.click(at));
    if (way === 'Load') {
      const { section, fields } = await me.draft();
      const { status } = await fetch(new URL('/api/draft', me.server.url), { method: 'PUT',
        body: JSON.stringify({ section, fields }) });
      equal(status, 200);
      await evaluate(edit('p1-1', 'Mine'));
      await wait(`${EDITOR}.hasAttribute('draft-unsaved') && !${EDITOR}.readOnly`);
    }
    await evaluate(HOLD);
    // Both are over once the dialog is confirmed. The answer comes when the test lets go.
    await (way === 'Reset' ? resetPage : askForNewer)(evaluate, plain);
    await wait(`${EDITOR}.getAttribute('draft-saving') === 'load'`);
    await evaluate("scrollTo({ top: 0, behavior: 'instant' })");
    await me.settle();
    await me.openWith(TOP);
    const count = await evaluate(`${EDITOR}.section.blocks.length`);
    await me.type('hea');
    await press('Enter');
    const said = await evaluate(SAID);
    console.log(`WHILE ${way} ${JSON.stringify(said)}`);
    await me.shot(`add-while-${way.toLowerCase()}`);
    const still = await evaluate(`${EDITOR}.section.blocks.length`);
    await evaluate('window.go()');
    await wait(`!${EDITOR}.readOnly && !${EDITOR}.hasAttribute('draft-unsaved')`);
    await me.settle();
    deepEqual([said, still], ['Read-only. Blocks cannot be added.', count]);
    if (!await evaluate(LISTED)) {
      await evaluate("scrollTo({ top: 0, behavior: 'instant' })");
      await me.settle();
      await me.openWith(TOP);
    }
    equal(await evaluate(SAID), '', 'it can be used again');
    const { length } = await evaluate(`${EDITOR}.section.blocks`);
    await evaluate(`document.activeElement.select?.()`);
    await me.type('par');
    await press('Enter');
    await letGo(evaluate);
    equal((await me.draft()).section.blocks.length, length + 1);
  });
}

for (const look of LOOKS.slice(1)) {

  test(`at ${lookName(look)} an app is slow to take the block: focus waits on the panel’s button, far down`, {
    skip, timeout: 60000,
  }, async (t) => {
    const me = await author(t, look), { evaluate, press, wait } = me;
    await me.choose('p5-3');
    await evaluate(`void (${EDITOR}.accept = () => new Promise((done) => {
      window.take = () => done({ rev: '99' }); }))`);
    const y = await evaluate('scrollY');
    ok(y > 1000, `far down: ${y}`);
    await me.openWith(PANEL);
    await me.type('hea');
    await press('Enter');
    await wait(`!!window.take && !${LISTED}`);
    await me.settle();
    deepEqual([await evaluate(focused(PANEL)), await evaluate('scrollY')], [true, y], 'on its button, the page still');
    await evaluate('window.take()');
    await wait(`${next('p5-3')} === 'heading'`);
    ok(await evaluate(`scrollY > 1000`), 'and it lands without a trip to the top');
  });
}
