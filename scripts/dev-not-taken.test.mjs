// In Chrome: a text the page doesn't take says why in the bar, where the author looks, in words for keys and for a
// finger. In little room it says only what to do, and the page doesn't move for it. The text stays open, the reason
// stands until it is saved or written in, and nothing else is in its place.
// Set AGILITY_EVIDENCE_DIR to save the editor as not-taken-<width>-<what>-<light|dark>.png.
import { equal, match, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { lookTab, query, until } from '../test-support/look-tab.mjs';
import { findChrome } from './lib/chrome.mjs';

/** @type {any[]} */ const blocks = [
  { id: 'h1', type: 'heading', level: 1, heading: 'Lamp notes', wide: [1, 5, 2, 21], compact: [1, 1, 2, 9] },
  { id: 'p1', type: 'paragraph', text: 'The lamp stands here.', wide: [2, 5, 3, 21], compact: [2, 1, 3, 9] },
  { id: 'a1', type: 'action', label: 'See the lamp', href: '/lamp', wide: [3, 5, 4, 21], compact: [3, 1, 4, 9] }];
const editor = query('bp-agility'), OPEN = '[data-slot=agility-text]';

for (const [width, touch] of /** @type {const} */ ([[1440, false], [390, true]])) {
  test(`a text that isn't taken says why in the bar, at ${width} px${touch ? ', by touch' : ''}`, {
    timeout: 90000, skip: !findChrome(),
  }, async t => {
    const tab = await lookTab(t, blocks, process.env.AGILITY_EVIDENCE_DIR, { mouse: !touch });
    const { view, open, evaluate, send, key, capture } = tab;
    await view(width, 'light', touch ? 844 : 900);
    if (touch) await send('Emulation.setTouchEmulationEnabled', { enabled: true });
    await open('/', `${editor}?.readOnly === false && !!${editor}.section`, 'light');
    const pictures = async (/** @type {string} */ what) => {
      for (const theme of ['dark', 'light']) {
        await view(width, theme, touch ? 844 : 900);
        await evaluate(`document.documentElement.dataset.colorScheme = ${editor}.scheme = '${theme}'`);
        await capture(`not-taken-${width}-${what}-${theme}`, 'bp-agility');
      }
    };
    /** What is drawn of the part for `slot`, '' where it isn't seen, and whether it runs out at the side. */
    const seen = (slot = 'agility-not-taken') => evaluate(`(() => { const at = ${query(`[data-slot=${slot}]`)};
      const box = at?.getBoundingClientRect();
      if (!box || box.width < 9 || box.height < 9) return '';
      return (at.dataset.said ?? at.textContent) + (at.scrollWidth > at.clientWidth ? ' RUNS OUT' : ''); })()`);
    const tap = async (/** @type {string} */ selector) => {
      const point = await evaluate(`(() => { const r = ${query(selector)}.getBoundingClientRect();
        return { x: r.left + Math.min(20, r.width / 2), y: r.top + r.height / 2 }; })()`);
      await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
      await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    };
    /** Opens the text of `id` and puts `words` there instead. */
    const write = async (/** @type {string} */ id, /** @type {string} */ words) => {
      await evaluate(`${editor}.focusBlock('${id}')`);
      await key('Enter');
      await until(() => evaluate(`document.activeElement?.matches('${OPEN}')`), Boolean);
      if (touch) await tap(OPEN);
      await evaluate('document.activeElement.select()');
      if (words) await send('Input.insertText', { text: words });
      else await evaluate("document.execCommand('delete')");
    };
    const finish = () => touch ? tap('header h1') : key('Escape');

    await write('p1', 'The lamp is out.');
    match(await seen('agility-key-note'), touch ? /^Tap outside to save\.$/ : /saves/);
    const top = () => evaluate(`Math.round(${query('[data-slot=agility-canvas]')}.getBoundingClientRect().top)`);
    const before = await top();
    await evaluate(`${editor}.readOnly = true`);
    await finish();
    const why = await until(() => seen(), Boolean);
    const whole = await evaluate(`${query('[data-slot=agility-not-taken]')}.textContent`);
    match(whole, /^Paragraph “The lamp stands here” not saved: the editor is read-only\./);
    match(whole, touch ? /Tap in the text, then outside it, to retry\.$/ : /Press Esc in the text to retry\.$/);
    if (touch) match(why, /^“The lamp.*” not saved\. Tap in it, then outside\.$/);
    else equal(why.replace(/“.*”/, '“”'), whole.replace(/“.*”/, '“”'), 'only the name may lose words');
    equal(await top(), before, 'the page stays where it is');
    equal(await seen('agility-key-note'), '', 'only the reason stands there');
    equal(await evaluate(`${query(OPEN)}.value`), 'The lamp is out.');
    await pictures('refused');
    await evaluate(`${editor}.readOnly = false`);
    ok(await seen(), 'it stands until the words are saved');
    if (touch) await tap(OPEN);
    await finish();
    await until(() => evaluate(`fetch('/api/draft', { cache: 'no-store' }).then(r => r.json())
      .then(d => d.section.blocks.find(b => b.id === 'p1').text)`), text => text === 'The lamp is out.');
    await until(() => seen(), words => words === '');
    await until(() => evaluate(`${editor}.readOnly === false`), Boolean);

    await write('a1', '');
    await key('Enter');
    equal(await until(() => seen(), Boolean),
      touch ? 'Cannot be empty. Tap outside to cancel.'
        : 'Action label cannot be empty: type words, or Esc to cancel.');
    await pictures('empty');
    await send('Input.insertText', { text: 'Go' });
    equal(await seen(), '', 'something is written');
  });
}
