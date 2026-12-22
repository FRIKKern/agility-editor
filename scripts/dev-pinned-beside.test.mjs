// The strip at the window's top beside the rest of the page, in headless Chrome: the key note covers no button and no
// state, a page opened or loaded again far down has Undo and Redo in it, and Tab goes the same way with both enabled.
// With AGILITY_EVIDENCE_DIR set it saves pinned-note-<step>-<look>.png there.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { lookName } from '../test-support/dev-looks.mjs';
import { longArticle } from '../test-support/long-article.mjs';
import { ADD, block, EDITOR, FAR, NOTE, STOP, UNDO, writer } from '../test-support/pinned-tools.mjs';
import { findChrome } from './lib/chrome.mjs';

/** @typedef {import('../test-support/dev-looks.mjs').LOOKS[number]} Look */
const skip = !findChrome();
const WIDE = /** @type {Look} */ ([1440, 'wide', 'light', 16]);
const PHONE = /** @type {Look} */ ([390, 'compact', 'light', 16]);
const LARGE = /** @type {Look} */ ([390, 'compact', 'light', 32]);

/** @type {[number, string, 'light' | 'dark', number][]} */
const NOTED = [WIDE, PHONE, [768, 'wide', 'light', 16], [1440, 'compact', 'light', 32], LARGE];
for (const look of NOTED) {
  test(`at ${lookName(look)} the key note covers no button and no state`, { skip, timeout: 120000 }, async (t) => {
    const section = longArticle();
    const long = /** @type {any} */ (section.blocks.find((b) => b.id === 'p5-3'));
    long.text = `${long.text} `.repeat(10).trim();
    const me = await writer(t, look, section), { evaluate, press } = me;
    await evaluate("document.getElementById('proof-state').textContent = 'A long state '.repeat(40)");
    /** @type {string[]} */ const wrong = [];
    for (const how of ['Backspace', 'move', 'Enter']) {
      await evaluate(`${EDITOR}.focusBlock('p5-3')`);
      await me.settle();
      if (how === 'move') await press('ArrowDown', 1); else await press(how);
      await me.wait(`!${EDITOR}.readOnly && !!document.querySelector('[data-slot=agility-key-note]').textContent`);
      await me.settle();
      const note = await evaluate(NOTE), { over } = await me.see();
      console.log(`NOTE ${lookName(look)} ${how} ${JSON.stringify(note)} strip to ${over}`);
      ok(over > 0, 'the strip shows');
      await me.shot(`pinned-note-${how.toLowerCase()}`);
      if (note.top < over || note.covers.length) wrong.push(`${how}: ${JSON.stringify(note)}`);
      if (how === 'Enter') await press('Escape');
      await me.settle();
    }
    equal(wrong.join('\n'), '');
  });
}

for (const look of [WIDE, PHONE]) {
  test(`at ${lookName(look)} a page opened or loaded again far down has Undo and Redo in the strip`, {
    skip, timeout: 120000,
  }, async (t) => {
    const me = await writer(t, look), { evaluate, send } = me;
    await send('Emulation.setDeviceMetricsOverride', { width: look[0], height: 600,
      deviceScaleFactor: 1, mobile: false });
    const ready = `document.readyState === 'complete' && ${EDITOR}?.readOnly === false && ${EDITOR}.section
      && !!${block('p5-3')}`;
    for (const how of ['a link to the result', 'a reload', 'already far down as it starts']) {
      if (how === 'a reload') {
        await evaluate('window.__before = true');
        await send('Page.reload');
        await me.wait('!window.__before');
      }
      else {
        await send('Page.navigate', { url: 'about:blank' });
        await me.wait("location.href === 'about:blank' && document.readyState === 'complete'");
        // The page is scrolled before its script runs, as when the browser puts the author back where they were.
        const { identifier } = how.startsWith('already') ? await send('Page.addScriptToEvaluateOnNewDocument',
          { source: FAR }) : { identifier: '' };
        await send('Page.navigate', { url: new URL(identifier ? '/' : '/#proof-status', me.server.url).href });
        await me.wait(ready);
        if (identifier) await send('Page.removeScriptToEvaluateOnNewDocument', { identifier });
      }
      await me.wait(ready);
      await me.settle();
      console.log(`OPENED ${lookName(look)} ${how}: at ${await evaluate('scrollY')}`);
      if (!(await me.see()).strip) await me.choose('p5-3');
      const seen = await me.see();
      ok(seen.strip && seen.tools.history.reach, `${how}: Undo and Redo are in reach`);
      const text = async () => (await me.draft()).section.blocks.find((/** @type {any} */ b) => b.id === 'p9-1').text;
      const [was, { rev }] = [await text(), await me.draft()];
      await evaluate(`${EDITOR}.apply({ op: 'patch-block', id: 'p9-1', set: { text: 'Changed.' } }, 'Changed words')`);
      await me.saved(rev);
      const next = (await me.draft()).rev;
      equal(await text(), 'Changed.');
      await me.click(UNDO);
      await me.saved(next);
      equal(await text(), was, `${how}: Undo works`);
      await evaluate("scrollTo({ top: 0, behavior: 'instant' })");
      await me.settle();
      deepEqual(await evaluate(`(() => { const bar = document.querySelector('[data-slot=agility-bar]');
        return [getComputedStyle(bar).position, bar.style.insetInlineStart]; })()`), ['sticky', '0px'],
      `${how}: the editor's bar still sticks`);
    }
  });
}

test('Tab goes the same way with Undo and Redo enabled, and focus in the strip moves nothing', {
  skip, timeout: 120000,
}, async (t) => {
  const me = await writer(t, WIDE), { evaluate, press } = me;
  for (const text of ['One.', 'Two.']) {
    const { rev } = await me.draft();
    await evaluate(`${EDITOR}.apply({ op: 'patch-block', id: 'p9-1', set: { text: '${text}' } }, 'Changed words')`);
    await me.saved(rev);
  }
  const { rev } = await me.draft();
  await me.click(UNDO);
  await me.saved(rev);
  const names = ['+ Block', 'Wide', 'Undo', 'Redo', 'Width'];
  /** From + Block, by Tab. */
  const walk = async () => {
    const stops = [await evaluate(STOP)];
    for (let i = 0; i < 4; i++) {
      await press('Tab');
      await me.settle();
      stops.push(await evaluate(STOP));
    }
    return stops;
  };
  await evaluate(`scrollTo({ top: 0, behavior: 'instant' }); document.querySelector('.top [role=radio]').focus()`);
  await press('Tab');
  const top = await walk();
  console.log(`TABS ${JSON.stringify(top)}`);
  deepEqual(top.map(({ name, seen }) => [name, seen]), names.map((name) => [name, true]));
  // Far down: the palette opened and closed again leaves focus on + Block, in the strip.
  await me.choose('p5-3');
  const y = await evaluate('scrollY');
  await me.click(ADD);
  await me.wait("!!document.activeElement?.closest('[data-slot=agility-block-palette]')");
  await press('Escape');
  await me.settle();
  const far = await evaluate(STOP);
  deepEqual([far.name, far.seen, await evaluate('scrollY')], ['+ Block', true, y]);
  await evaluate(`document.querySelector(${JSON.stringify(UNDO)}).focus({ preventScroll: true })`);
  await me.settle();
  // From Undo to Redo and back, the strip stays and the page stands still.
  for (const [name, shift] of /** @type {const} */ ([['Undo', 0], ['Redo', 8], ['Undo', 0]])) {
    const stop = await evaluate(STOP);
    deepEqual([stop.name, stop.seen, await evaluate('scrollY'), !!(await me.see()).strip], [name, true, y, true]);
    await press('Tab', shift);
    await me.settle();
  }
  await me.choose('p5-3');
  await evaluate(`document.querySelector(${JSON.stringify(ADD)}).focus({ preventScroll: true })`);
  deepEqual((await walk()).map(({ name, seen }) => [name, seen]), names.map((name) => [name, true]));
});
