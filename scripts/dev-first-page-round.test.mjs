// A draft, never merged. One round from the app's untouched start page, as a person first meets it: a title, Enter, a
// paragraph, the first picture, its caption, Layout, Undo, saved, and a reload. Every step says GREEN or RED for
// itself, and the test is red when one of them is. The finished page is printed in the log as a picture.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { createNewPage } from '../src/model/new-page.js';
import { DETAILS } from '../test-support/details.mjs';
import { EDITOR } from '../test-support/dev-editor-tab.mjs';
import { cursorIn, SAID, WORDS } from '../test-support/new-page-tab.mjs';
import { DRAWN, FIGURE, picture, PICTURE, q, startPageTab } from './lib/first-page-round.mjs';
import { keyboard, MOD } from './lib/keyboard-journey.mjs';

const TITLE = 'Notes from the harbour', TEXT = 'We row out before the sun is up.';
const CAPTION = 'The pier at dawn', MORE_CAPTION = 'old ';
const WHOLE = 'The old pier at dawn';
const PANEL = '[data-slot=agility-block-inspector]', PLACE = '[data-slot=agility-place-disclosure]';

test('the first page, from the untouched start page to a reload', { timeout: 300000 }, async (t) => {
  ok(process.env.GITHUB_ACTIONS, 'this runs on GitHub only');
  const dir = await mkdtemp(join(tmpdir(), 'first-page-')), file = join(dir, 'harbour.png');
  t.after(() => rm(dir, { recursive: true, force: true }));
  await writeFile(file, picture());
  const tab = await startPageTab(t), { evaluate, send, wait, draft, server, ear, show, hand } = tab;
  const { press } = keyboard(send);
  /** @type {string[]} */ const red = [];
  /** One step: it says how it went, and the next one is tried either way.
   * @param {string} name @param {() => Promise<unknown>} run */
  const step = async (name, run) => {
    const before = ear.wrong.length;
    try {
      const said = await run();
      deepEqual(ear.wrong.slice(before), [], 'nothing goes wrong in the page or its console');
      console.log(`ROUND GREEN ${name} ${JSON.stringify(said ?? '')}`);
    } catch (error) {
      red.push(name);
      const now = await evaluate(`({ drawn: ${DRAWN}, said: ${SAID}, focus: document.activeElement?.outerHTML
        .slice(0, 200) })`).catch(String);
      console.log(`ROUND RED ${name} ${String(error.message).slice(0, 900)} NOW ${JSON.stringify(now)}`);
      await show(`red-${red.length}`).catch(() => {});
    }
  };
  const type = async (/** @type {string} */ words) => {
    for (const letter of words) { await press(letter); await sleep(25); }
  };
  /** Until the page has no save on its way, and the server has what the editor has. */
  const saved = async () => {
    await wait(`!${EDITOR}.readOnly && !${EDITOR}.hasAttribute('draft-saving')
      && !${EDITOR}.hasAttribute('draft-unsaved') && !/Saving/.test(${q('#draft-error')}.textContent)
      && fetch('/api/draft').then((r) => r.json())
        .then((d) => JSON.stringify(d.section) === JSON.stringify(${EDITOR}.section))`);
  };
  const form = async (/** @type {string} */ field) => {
    if (!await evaluate(`${field}?.checkVisibility() ?? false`)) await hand(q(DETAILS));
    await wait(`${field}?.checkVisibility()`);
  };
  const same = async (/** @type {any} */ want) => {
    const now = await evaluate(DRAWN);
    deepEqual({ title: now.title, text: now.text, caption: now.caption, picture: now.picture }, want);
    return now;
  };
  const ALL = { title: TITLE, text: TEXT, caption: WHOLE, picture: true };

  await step('1 the page opens', async () => {
    equal((await send('Page.navigate', { url: server.url })).errorText, undefined);
    await wait(`document.readyState === 'complete' && ${EDITOR}?.readOnly === false`);
    await wait(cursorIn('h1'));
    await evaluate(`window.saidSaved = []; new MutationObserver(() => { const now = ${q('#draft-error')}.textContent;
      if (/saved/i.test(now)) window.saidSaved.push(now); }).observe(${q('#draft-error')},
      { childList: true, characterData: true, subtree: true })`);
    const { section, rev } = await draft();
    deepEqual([rev, section], ['1', createNewPage()], 'it is the untouched start page');
    equal(await evaluate(`${q('#draft-error')}.textContent`), '');
    return { rev, blocks: section.blocks.length, said: await evaluate(SAID) };
  });
  await step('2 a title, Enter, a paragraph', async () => {
    await type(TITLE);
    await press('Enter');
    await wait(cursorIn('p1'));
    await type(TEXT);
    equal(await evaluate('document.activeElement.value'), TEXT);
  });
  await step('3 the first picture', async () => {
    await hand(q('.top [data-slot=agility-block-popover] ui-popover-trigger button'));
    await hand(q('[data-slot=agility-block-palette] [data-template-id=image]'));
    await wait(`!!${FIGURE}`);
    const CHOOSE = q(`${PANEL} ui-button[aria-label="Choose image…"] [data-slot=button]`);
    await form(CHOOSE);
    const [node] = await Promise.all([ear.picker(), hand(CHOOSE)]);
    await send('DOM.setFileInputFiles', { files: [file], backendNodeId: node });
    await wait(`${PICTURE}?.querySelector('img')?.naturalWidth === 640`);
    equal(await evaluate(WORDS), JSON.stringify([TITLE, TEXT, null]), 'the words are there');
    return evaluate(`${FIGURE}.src.slice(0, 22)`);
  });
  // A picture without a caption has nothing under it to press: its first words go in the panel's Caption field.
  await step('4a one press in the Caption field, and write', async () => {
    const FIELD = q(`${PANEL} [data-block-type=figure] [name=caption]`);
    await form(FIELD);
    await hand(FIELD);
    await type(CAPTION);
    equal(await evaluate(`${FIELD}.value`), CAPTION);
    await press('Enter');
    await wait(`${PICTURE}.querySelector('figcaption')?.textContent.trim() === ${JSON.stringify(CAPTION)}`);
  });
  await step('4b one press on the caption’s words in the page, and write', async () => {
    await hand(`(() => { const text = ${PICTURE}.querySelector('figcaption').firstChild, range = document.createRange();
      text.parentElement.scrollIntoView({ block: 'center', behavior: 'instant' });
      range.setStart(text, 4); range.setEnd(text, 5); const r = range.getClientRects()[0];
      return { x: r.left + r.width / 4, y: (r.top + r.bottom) / 2 }; })()`);
    await type(MORE_CAPTION);
    equal(await evaluate('document.activeElement.value'), WHOLE);
    await press('Escape');
    await wait(`${FIGURE}.caption === ${JSON.stringify(WHOLE)}`);
    await same(ALL);
  });

  const SPAN = q(`${PLACE} input[name=colSpan]`);
  const places = () => evaluate(`JSON.stringify(${EDITOR}.section.layout)`);
  const area = () => evaluate(`${EDITOR}.section.layout.frames.wide.places[${FIGURE}.id].area`);
  /** Makes the picture narrower by hand, in Layout. */
  const narrower = async () => {
    await hand(q('[data-slot=agility-place-toggle] [data-slot=button]'));
    await wait(`${SPAN}.checkVisibility()`);
    const was = Number(await evaluate(`${SPAN}.value`)), next = was - 4;
    await hand(SPAN);
    await press('a', MOD);
    await type(String(next));
    await hand(q(`${PLACE} ui-button[aria-label="Apply layout"] [data-slot=button]`));
    await wait(`${SPAN}.value === '${next}' && (([, a, , b]) => b - a === ${next})(${EDITOR}.section.layout.frames
      .wide.places[${FIGURE}.id].area)`);
    return { was, next };
  };
  let before = '', page = null;
  await step('5 Layout is changed', async () => {
    await saved();
    before = await places();
    page = await evaluate(`${EDITOR}.section`);
    const drawn = (await evaluate(DRAWN)).width, from = await area(), spans = await narrower();
    ok(await places() !== before);
    const now = await same(ALL);
    ok(now.width < drawn, `the picture is drawn narrower: ${drawn} px, then ${now.width} px`);
    return { ...spans, from, to: await area(), px: [drawn, now.width] };
  });
  await step('6 Undo takes back that change and nothing else', async () => {
    await saved();
    ok(page && await places() !== before, 'there is a change of layout to take back');
    await hand(q('[data-slot=agility-bar] ui-button[aria-label="Undo"] [data-slot=button]'));
    await wait(`JSON.stringify(${EDITOR}.section.layout) === ${JSON.stringify(before)}`);
    deepEqual(await evaluate(`${EDITOR}.section`), page);
    return same(ALL);
  });
  const reload = async () => {
    await evaluate('window.before = true');
    await send('Page.reload');
    await wait(`!window.before && document.readyState === 'complete' && ${EDITOR}?.readOnly === false
      && !!${PICTURE}?.querySelector('img')?.naturalWidth`);
  };
  await step('7 saved, reloaded, and all of it stands', async () => {
    await saved();
    ok(await evaluate("dispatchEvent(new Event('beforeunload', { cancelable: true }))"), 'leaving asks nothing');
    const word = await evaluate('window.saidSaved'), had = await evaluate(`${EDITOR}.section`);
    await reload();
    deepEqual(await evaluate(`${EDITOR}.section`), had, 'the editor opens the same page');
    deepEqual((await draft()).section, had, 'and the server has it');
    equal(await places(), before, 'the layout is as it was before the change that was taken back');
    const now = await same(ALL);
    return { now, saidSaved: word, said: await evaluate(SAID) };
  });
  await show('after-reload', true);
  // Undo left the layout as it began, so 7 alone can't tell a layout that is saved from one that never was.
  await step('8 a changed layout stands after a reload too', async () => {
    await hand(`${PICTURE}.querySelector('img')`);
    await wait(`${q('[data-slot=agility-place-toggle] [data-slot=button]')}.checkVisibility()`);
    await narrower();
    await saved();
    const had = await places();
    ok(had !== before);
    await reload();
    equal(await places(), had);
    return same(ALL);
  });
  console.log(`ROUND WRONG IN THE PAGE ${JSON.stringify(ear.wrong)}`);
  deepEqual(red, [], 'every step is green');
});
