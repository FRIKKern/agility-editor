// The two + Block buttons, in headless Chrome: a screen reader can tell them apart, Escape or a press outside gives
// focus back to the one that opened the palette, both do the same while a save runs, words not yet applied in the panel
// go with, and the panel's is there for one chosen block only.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { author, EDITOR, PALETTE, PANEL, TOP } from '../test-support/article-author.mjs';
import { lookName } from '../test-support/dev-looks.mjs';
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
      said.push(await evaluate(`[${EDITOR}.readOnly, document.querySelector('${PALETTE} [role=status]').textContent]`));
      for (let i = 0; (await me.draft()).section.blocks.length === length && i < 100; i++) await me.settle();
      await wait(`!${EDITOR}.readOnly`);
      const added = await me.after('p5-3');
      equal(added.type, 'heading', `${button}: it lands after the chosen block once the save is done`);
      equal(await evaluate(`${EDITOR}.selected.join()`), added.id);
    }
    console.log(`SAVING ${JSON.stringify(said)}`);
    deepEqual(said[1], said[0]);
    equal(said[0][0], true, 'a save was running');
  });
}

test('words not yet applied in the panel are kept as a block is added from it', { skip, timeout: 60000 }, async (t) => {
  const me = await author(t, LOOKS[0]), { evaluate, press, wait } = me;
  await me.choose('p5-3');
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

test('the panel’s button is there for one chosen block, not for none or several', {
  skip, timeout: 60000,
}, async (t) => {
  const me = await author(t, LOOKS[0]), { evaluate } = me;
  const shows = async (/** @type {string[]} */ ids) => {
    await evaluate(`${EDITOR}.select(${JSON.stringify(ids)})`);
    await me.settle();
    return evaluate(`document.querySelector('${PANEL}').checkVisibility()`);
  };
  deepEqual([await shows([]), await shows(['p1-1']), await shows(['p1-1', 'p1-2']), await shows(['p1-2'])],
    [false, true, false, true]);
});
