// The two + Block buttons, in headless Chrome: a screen reader can tell them apart, Escape or a press outside gives
// focus back to the one that opened the palette, both do the same while a save runs, words not yet applied in the panel
// go with, and the panel's is there for one chosen block only.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { DETAILS, OPEN_DETAILS } from '../test-support/details.mjs';
import { author, EDITOR, PALETTE, PANEL, TOP } from '../test-support/article-author.mjs';
import { lookName } from '../test-support/dev-looks.mjs';
import { longArticle } from '../test-support/long-article.mjs';
import { loadNewer, resetPage } from '../test-support/reset.mjs';
import { findChrome } from './lib/chrome.mjs';

/** @typedef {import('../test-support/dev-looks.mjs').LOOKS[number]} Look */
const skip = !findChrome();
const LOOKS = /** @type {Look[]} */ ([[1440, 'wide', 'light', 16], [390, 'compact', 'light', 16]]);
const focused = (/** @type {string} */ at) => `document.activeElement === document.querySelector('${at}')`;

for (const look of LOOKS) {
  test(`at ${lookName(look)} focus goes back to the + Block that opened the palette`, {
    skip, timeout: 120000,
  }, async (t) => {
    const me = await author(t, look), { evaluate, press, send, wait } = me;
    await me.choose('p5-3');
    await send('Accessibility.enable');
    const named = async (/** @type {string} */ at) => {
      const { result } = await send('Runtime.evaluate', { expression: `document.querySelector('${at}')` });
      const { nodes } = await send('Accessibility.getPartialAXTree', { objectId: result.objectId,
        fetchRelatives: false });
      return [nodes[0].role.value, nodes[0].name.value, nodes[0].description?.value ?? ''];
    };
    const names = [await named(TOP), await named(PANEL)];
    console.log(`NAMES ${JSON.stringify(names)}`);
    deepEqual(names.map(([role, name]) => [role, name]),
      [['button', '+ Block'], ['button', '+ Block after this one']]);
    const y = await evaluate('scrollY');
    for (const how of ['Escape', 'a press outside']) {
      await me.openWith(PANEL);
      equal(await evaluate(`[...document.querySelectorAll('${TOP}, ${PANEL}')].map((b) => b.ariaExpanded).join()`),
        'false,true', 'only the button that opened it says so');
      if (how === 'Escape') await press('Escape');
      else {
        // On bare ground at the panel's lower edge, where nothing takes focus.
        await me.mouse(...await evaluate(`[innerWidth - 12, innerHeight - 4]`));
      }
      await wait(`!document.activeElement?.closest('${PALETTE}')`);
      await me.settle();
      ok(await evaluate(focused(PANEL)), `${how}: focus is on the panel's button`);
      equal(await evaluate('scrollY'), y, `${how}: the page stands still`);
      if (how === 'Escape') {
        await me.shot('panel-add-focus');
        ok(await evaluate(`(() => { const { outlineStyle, boxShadow } = getComputedStyle(document.activeElement);
          return document.activeElement.matches(':focus-visible') && (outlineStyle !== 'none' || boxShadow !== 'none');
        })()`), 'with its ring');
      }
    }
    await press('Enter');
    await wait(`!!document.activeElement?.closest('${PALETTE}')`);
    await press('Escape');
    await evaluate("scrollTo({ top: 0, behavior: 'instant' })");
    await me.settle();
    await me.openWith(TOP);
    await press('Escape');
    await wait(focused(TOP));
  });

  test(`at ${lookName(look)} both buttons do the same while a save runs`, { skip, timeout: 120000 }, async (t) => {
    const me = await author(t, look), { evaluate, press, wait } = me;
    await evaluate(`(() => { const real = fetch; window.fetch = async (path, init) => {
      if (init?.method) await new Promise((done) => setTimeout(done, 1500));
      return real(path, init); }; })()`);
    const said = [];
    for (const button of [TOP, PANEL]) {
      await me.choose('p5-3');
      const { section: { blocks: { length } } } = await me.draft();
      await evaluate(`${EDITOR}.apply({ op: 'patch-block', id: 'p9-1',
        set: { text: 'Saved ${said.length}' } }, 'Edit')`);
      if (button === TOP) await evaluate("scrollTo({ top: 0, behavior: 'instant' })");
      await me.settle();
      await me.openWith(button);
      await me.type('hea');
      await press('Enter');
      said.push(await evaluate(`[${EDITOR}.readOnly, document.querySelector('${PALETTE} [role=status]').textContent,
        ${EDITOR}.section.blocks.length - ${length}]`));
      for (let i = 0; (await me.draft()).section.blocks.length === length && i < 100; i++) await me.settle();
      await wait(`!${EDITOR}.readOnly`);
      const added = await me.after('p5-3');
      equal(added.type, 'heading', `${button}: it lands after the chosen block`);
      equal(await evaluate(`${EDITOR}.selected.join()`), added.id);
    }
    console.log(`SAVING ${JSON.stringify(said)}`);
    deepEqual(said[1], said[0]);
    deepEqual(said[0], [true, '', 1], 'a save was running, and the block was there at once');
  });
}

test('words not yet applied in the panel are kept as a block is added from it', { skip, timeout: 60000 }, async (t) => {
  const me = await author(t, LOOKS[0]), { evaluate, press, wait } = me;
  await me.choose('p5-3');
  await evaluate(OPEN_DETAILS);
  await me.settle();
  await me.click('.inspector [data-block-type=paragraph] textarea');
  await evaluate('document.activeElement.select()');
  await me.type('new words');
  await me.openWith(PANEL);
  await me.type('hea');
  await press('Enter');
  for (let i = 0; (await me.after('p5-3')).id === 'p5-4' && i < 100; i++) await me.settle();
  await wait(`!${EDITOR}.readOnly`);
  equal((await me.after('p5-3')).type, 'heading');
  equal((await me.after('p5-2')).text, 'new words');
});

/** Whether the panel's button shows, whether the panel has a form to open, and what is chosen. */
const SHOWN = `(() => { const at = (selector) => !!document.querySelector(selector)?.checkVisibility();
  return { button: at('${PANEL}'), form: at('${DETAILS}'),
    chosen: ${EDITOR}.selected.length }; })()`;
const NONE = { button: false, form: false, chosen: 0 }, ONE = { button: true, form: true, chosen: 1 };

test('the panel’s button is there for one chosen block, not for none or several', {
  skip, timeout: 60000,
}, async (t) => {
  const me = await author(t, LOOKS[0]), { evaluate } = me;
  const shows = async (/** @type {string[]} */ ids) => {
    await evaluate(`${EDITOR}.select(${JSON.stringify(ids)})`);
    await me.settle();
    return evaluate(SHOWN);
  };
  deepEqual([await shows([]), await shows(['p1-1']), await shows(['p1-1', 'p1-2']), await shows(['p1-2'])],
    [NONE, ONE, { ...NONE, chosen: 2 }, ONE]);
});

test('after Reset, Undo reset, Load and a deletion the panel’s button is there only if a block is chosen', {
  skip, timeout: 120000,
}, async (t) => {
  const me = await author(t, LOOKS[0]), { evaluate, click, press, wait } = me;
  const plain = (/** @type {string} */ at) => evaluate(`document.querySelector('${at}').scrollIntoView(
    { block: 'nearest', behavior: 'instant' })`).then(() => me.settle()).then(() => click(at));
  /** Chooses a block, has the page replaced from outside the canvas, and reads what is left. */
  const after = async (/** @type {string} */ id, /** @type {() => Promise<unknown>} */ act) => {
    await evaluate(`${EDITOR}.select(['${id}'])`);
    await me.settle();
    deepEqual(await evaluate(SHOWN), ONE, `${id} is chosen`);
    const { rev } = await evaluate(`({ rev: ${EDITOR}.rev })`);
    await act();
    await wait(`${EDITOR}.rev !== ${JSON.stringify(rev)} && !${EDITOR}.readOnly`);
    await me.settle();
    return evaluate(SHOWN);
  };
  /** The button never disagrees with the panel it stands in. */
  const agrees = (/** @type {{ button: boolean, form: boolean, chosen: number }} */ seen,
    /** @type {string} */ what) => {
    console.log(`AFTER ${what} ${JSON.stringify(seen)}`);
    equal(seen.button, seen.form, `${what}: the button goes with the panel's form`);
    equal(seen.button, seen.chosen === 1, `${what}: and with what is chosen`);
  };
  await evaluate("scrollTo({ top: 0, behavior: 'instant' })");
  agrees(await after('p1-1', () => resetPage(evaluate, plain)), 'Reset');
  agrees(await after('h1', () => plain('#undo-reset [data-slot=button]')), 'Undo reset');
  // Another tab saves; this one's edit is refused, and Load brings a page without the chosen block.
  await evaluate(`${EDITOR}.select(['p1-2'])`);
  const { section, fields } = await me.draft();
  section.blocks = section.blocks.filter((/** @type {{ id: string }} */ { id }) => id !== 'p1-2');
  for (const { places } of Object.values(section.layout.frames)) delete places?.['p1-2'];
  const { status } = await fetch(new URL('/api/draft', me.server.url), { method: 'PUT',
    body: JSON.stringify({ section, fields }) });
  equal(status, 200);
  await evaluate(`${EDITOR}.apply({ op: 'patch-block', id: 'p9-1', set: { text: 'Mine' } }, 'Edit')`);
  await wait(`${EDITOR}.hasAttribute('draft-unsaved') && !${EDITOR}.readOnly`);
  await evaluate(`${EDITOR}.select(['p1-2'])`);
  await me.settle();
  await loadNewer(evaluate, plain);
  await wait(`!${EDITOR}.readOnly`);
  await me.settle();
  agrees(await evaluate(SHOWN), 'Load');
  // Deleted on the canvas, by its key.
  await me.choose('p5-3');
  const { rev } = await me.draft();
  await press('Delete');
  await me.saved(rev);
  await me.settle();
  agrees(await evaluate(SHOWN), 'a deletion');
});

test('an emptied page has no button, and none after Undo reset brings the empty page back', {
  skip, timeout: 60000,
}, async (t) => {
  const section = longArticle(1);
  section.blocks = [];
  for (const frame of Object.values(section.layout.frames)) /** @type {any} */ (frame).places = {};
  const me = await author(t, LOOKS[0], section), { evaluate, wait } = me;
  deepEqual(await evaluate(SHOWN), NONE);
  await resetPage(evaluate, me.click);
  await wait(`${EDITOR}.section.blocks.length > 0 && !${EDITOR}.readOnly`);
  await evaluate(`${EDITOR}.select([${EDITOR}.section.blocks[1].id])`);
  await me.settle();
  deepEqual(await evaluate(SHOWN), ONE);
  await me.click('#undo-reset [data-slot=button]');
  await wait(`${EDITOR}.section.blocks.length === 0 && !${EDITOR}.readOnly`);
  await me.settle();
  deepEqual(await evaluate(SHOWN), NONE);
});

test('a press on the other + Block takes the palette over, and focus goes back to that one', {
  skip, timeout: 60000,
}, async (t) => {
  const me = await author(t, LOOKS[0]), { evaluate, press, wait } = me;
  // Both in the window: a block chosen near the top.
  await evaluate(`${EDITOR}.select(['p1-1']); scrollTo({ top: 0, behavior: 'instant' })`);
  await me.settle();
  for (const [first, second] of [[TOP, PANEL], [PANEL, TOP]]) {
    await me.openWith(first);
    await me.click(second);
    await me.settle();
    const open = await evaluate(`[...document.querySelectorAll('${TOP}, ${PANEL}')].map((b) => b.ariaExpanded).join()`);
    console.log(`OTHER ${first === TOP ? 'panel' : 'header'} pressed: ${open}`);
    equal(open, second === PANEL ? 'false,true' : 'true,false');
    ok(await evaluate(focused(second)), 'focus is on the one just pressed');
    await press('Tab');
    ok(await evaluate(`!!document.activeElement?.closest('${PALETTE}')`), 'and the palette is the next stop');
    await press('Escape');
    await wait(focused(second));
  }
});
