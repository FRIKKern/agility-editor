import assert from 'node:assert/strict';
import { openEditor } from '../../test-support/details.mjs';
import { EDITOR, keyboard, until } from '../../test-support/dev-editor-tab.mjs';
import { PAINT, is } from './keyboard-journey.mjs';
import { reloadAt } from './preview-dock-probes.mjs';

const WORDS = 'A practical guide to growing vegetables on a small balcony';
const SLUG = 'a-practical-guide-to-growing-vegetables-on-a-small-balcony';
const SOLID = 'balconygarden'.repeat(4);
const CASES = [
  { words: WORDS, slug: SLUG, click: false },
  { words: SLUG, slug: SLUG, click: true },
  { words: SOLID, slug: SOLID, click: false },
  { words: 'Hi', slug: 'hi', click: true },
];
const FIELD = '.inspector input[name=anchor]';
const USE = '.inspector ui-button[aria-label^="Use #"] [data-slot=button]';

// BarkUI draws the two bands of the button ring inside the slot. Check both edges after Tab has scrolled it.
const READ = `(() => {
  const aside = document.querySelector('.inspector'), box = aside.getBoundingClientRect();
  const el = document.activeElement, r = el.getBoundingClientRect(), style = getComputedStyle(el);
  const left = box.left + aside.clientLeft, top = box.top + aside.clientTop;
  const range = document.createRange();
  range.selectNodeContents(el);
  const lines = [...range.getClientRects()];
  return { scroll: aside.scrollWidth, client: aside.clientWidth, right: r.right, lines: lines.length,
    ring: el.matches(':focus-visible') && style.boxShadow.includes('inset') && style.boxShadow.includes('4px'),
    inside: r.left > Math.max(0, left) && r.right < Math.min(innerWidth, left + aside.clientWidth)
      && r.top >= Math.max(0, top) && r.bottom <= Math.min(innerHeight, top + aside.clientHeight),
    whole: lines.every(line => line.left >= r.left && line.right <= r.right)
      && [r.top + 3, r.bottom - 3].every(y => el.contains(document.elementFromPoint(r.left + r.width / 2, y))) };
})()`;

async function tryHeading(tab, words, slug, click) {
  const { evaluate } = tab, { press } = keyboard(tab);
  assert.ok(await evaluate(`${EDITOR}.apply({ op: 'patch-block', id: 'h1',
    set: { heading: ${JSON.stringify(words)}, anchor: undefined } })`));
  await until(() => evaluate(`!${EDITOR}.readOnly`), 'editable heading');
  await evaluate(`${EDITOR}.focusBlock('h1')`);
  await evaluate(PAINT);
  await evaluate(`document.querySelector('${FIELD}').focus()`);
  await press('Tab');
  await evaluate(PAINT);
  assert.ok(await evaluate(is(USE)), 'Tab reaches the suggestion');
  assert.equal(await evaluate('document.activeElement.textContent'), `Use #${slug}`);
  const result = await evaluate(READ);
  if (click) {
    // Press near the start, where a clipped suggestion can still be used on a phone.
    const point = await evaluate(`(() => {
      const r = document.activeElement.getBoundingClientRect();
      return { x: r.left + 16, y: r.top + r.height / 2 };
    })()`);
    for (const type of ['mousePressed', 'mouseReleased']) {
      await tab.send('Input.dispatchMouseEvent', { type, ...point, button: 'left', clickCount: 1 });
    }
  } else await press('Enter');
  assert.ok(await evaluate(is(FIELD)), 'the suggestion returns focus to Link target');
  assert.equal(await evaluate('document.activeElement.value'), slug);
  await press('Tab');
  await until(() => evaluate(`!${EDITOR}.readOnly && ${EDITOR}.section.blocks[0].anchor === '${slug}'`),
    'the suggested name saved on the heading');
  return result;
}

/** @param {import('node:test').TestContext} t */
export async function checkSuggestedTarget(t) {
  const tab = await openEditor(t, 320, 'light');
  await tab.send('Emulation.setFocusEmulationEnabled', { enabled: true });
  const failures = [];
  let count = 0;
  for (const [width, height] of [[320, 568], [390, 844], [1440, 900]]) {
    for (const scheme of ['light', 'dark']) {
      await tab.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] });
      for (const font of [16, 32]) {
        await reloadAt(tab, width, height, font);
        await tab.evaluate('document.fonts.ready.then(() => true)');
        assert.ok(await tab.evaluate(`matchMedia('(prefers-color-scheme: ${scheme})').matches`));
        assert.equal(await tab.evaluate('getComputedStyle(document.documentElement).fontSize'), `${font}px`);
        for (const { words, slug, click } of CASES) {
          const r = await tryHeading(tab, words, slug, click);
          const label = `${width} ${scheme} ${font}px ${words.slice(0, 8)} ${click ? 'click' : 'Enter'}`;
          const detail = `${label} ${JSON.stringify(r)}`;
          t.diagnostic(detail);
          const fits = slug === 'hi' ? r.lines === 1 : r.lines >= (width < 600 ? 2 : 1);
          if (r.scroll > r.client || !r.inside || !r.ring || !r.whole || !fits) failures.push(detail);
          count++;
        }
      }
    }
  }
  assert.equal(count, 48);
  assert.deepEqual(failures, []);
}
