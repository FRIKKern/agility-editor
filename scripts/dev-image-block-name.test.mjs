import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { lookTab, query, until } from '../test-support/look-tab.mjs';
import { inTheWay, reach } from '../test-support/chrome-env.mjs';
import { findChrome } from './lib/chrome.mjs';

const CUT = 'A row of pine trees along the old railway line…';
/** @type {[Record<string, unknown>, string][]} */
const CASES = [
  [{ label: 'Trail sign', alt: 'Painted arrow', caption: 'North fork' }, 'Trail sign'],
  [{ alt: 'A row of pine trees along the old railway line near the bridge', caption: 'The railway' }, CUT],
  [{ alt: '', caption: 'At the crossing' }, 'At the crossing'],
  [{}, 'Image'],
  [{ alt: '', decorative: true }, 'Image (decorative)'],
];
const BINDING = '#field-binding [data-slot=agility-current-binding]';
const DIFFERENCES = '[data-slot=agility-surface-differences]';
const FOCUS = '[data-slot=agility-tui-focus]';
const SURFACE = '[data-slot=agility-surface-bar] ui-segmented-control';
const CAPTURES = process.env.AGILITY_IMAGE_NAME_CAPTURES;
// A Show button names its block as its row does, a long name cut short at a word (show-label.js).
const SHORT = 'A row of pine trees…';
const showName = (/** @type {string} */ name) => `Show ${name} on the Web canvas`;

// The canvas group says the type first; an image with no words is named by its type alone.
const groupName = (/** @type {string} */ name) => (/^Image( \(|$)/.test(name) ? name : `Image: ${name}`);

test('canvas focus, field binding and both Differences views share image names', {
  timeout: 90000, skip: !findChrome(),
}, async (t) => {
  // An unreadable image still needs a named fallback in both views. A valid PNG travels with the email.
  const src = 'data:image/png;base64,AAAA';
  const blocks = CASES.map(([words], i) => ({ ...words, id: `photo-${i}`, type: 'figure', ...(i < 2 && { src }),
    wide: [1 + i * 5, 6, 6 + i * 5, 20], compact: [1 + i * 5, 1, 6 + i * 5, 9] }));
  const tab = await lookTab(t, blocks, CAPTURES);
  const { send, evaluate, key, view, open, capture } = tab;
  await send('Accessibility.enable');
  const labels = CASES.map(([, name]) => name);

  async function press(/** @type {string} */ selector) {
    await reach(evaluate, selector);
    const took = await evaluate(`(() => {
      const target = ${query(selector)};
      target.focus();
      return document.activeElement === target;
    })()`);
    equal(took, true, took ? '' : `${selector} took no focus: ${await inTheWay(evaluate, selector)}`);
    await key(' ', 'Space');
  }

  async function choose(/** @type {string} */ surface) {
    await press(`${SURFACE} ui-segmented-control-item[value=${surface}]`);
    await until(() => evaluate(`${query(SURFACE)}.value`), (value) => value === surface);
  }

  async function ax(/** @type {string} */ selector) {
    const { result: { objectId } } = await send('Runtime.evaluate', { expression: query(selector) });
    const { nodes: [node] } = await send('Accessibility.getPartialAXTree', { objectId, fetchRelatives: false });
    return [node.role?.value, node.name?.value, node.properties.some(({ name, value }) =>
      name === 'focused' && value.value)];
  }

  for (const width of [390, 1280]) {
    for (const theme of ['light', 'dark']) {
      const tag = `${width}-${theme}`;
      await view(width, theme);
      await open('/', `${query('bp-agility')}?.readOnly === false`, theme);
      deepEqual(await evaluate(`[innerWidth, matchMedia('(prefers-color-scheme: ${theme})').matches]`), [width, true]);

      for (const [i, name] of labels.entries()) {
        const selector = `[data-block-id=photo-${i}]`;
        await evaluate(`${query('bp-agility')}.select(['photo-${i}']); ${query(selector)}.focus()`);
        deepEqual(await ax(selector), ['group', groupName(name), true], `${tag}: focused photo ${i}`);
        equal(await evaluate(`${query(BINDING)}.innerText`), `${name} — not filled from a field`, tag);
        if (i === 0) {
          await capture(`canvas-${tag}`, selector);
          await capture(`binding-${tag}`, '#field-binding');
        }
      }

      for (const [surface, region] of [['email', 'mail-preview'], ['tui', 'tui-preview']]) {
        await choose(surface);
        const section = `#${region} ${DIFFERENCES}`;
        const rows = await until(() => evaluate(`[...document.querySelectorAll('${section} li')].map((row) => [
          row.querySelector(':scope > span').textContent.split(' — ')[0],
          row.querySelector('ui-button [data-slot=button]')?.innerText,
          row.querySelector('ui-button')?.ariaLabel])`), (list) => list?.length >= labels.length);
        const expected = labels.map((name) => [name, `Show ${name === CUT ? SHORT : name}`, showName(name)]);
        deepEqual(rows.sort(), expected.sort(), tag);
        const show = (/** @type {string} */ name) =>
          `${section} ui-button[aria-label='${showName(name)}'] [data-slot=button]`;
        const button = show('Trail sign');
        await until(() => evaluate(`${query(button)}.getAttribute('role') === 'button'`), Boolean);
        deepEqual((await ax(show(CUT))).slice(0, 2), ['button', showName(CUT)], tag);
        await capture(`${surface}-${tag}`, section);
        await press(button);
        const block = '[data-block-id=photo-0]';
        await until(() => evaluate(`document.activeElement === ${query(block)}`), Boolean);
        deepEqual(await ax(block), ['group', groupName('Trail sign'), true],
          `${tag}: Show returns focus to the named photo`);
        if (surface === 'tui') {
          await choose('tui');
          const status = await evaluate(`${query(FOCUS)}.innerText`);
          ok(/^Block \d of \d: Trail sign$/.test(status), status);
        }
      }
      t.diagnostic(`${tag} focused AX groups and both Differences views: ${labels.join(' | ')}`);
    }
  }
});
