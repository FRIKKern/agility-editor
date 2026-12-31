// + Block by keys names a Hero and focuses its title. A single Heading opens for typing with advice on how
// to finish. Escape leaves the block focused with its ring. At 390 and 1440, light and dark.
// With AGILITY_EVIDENCE_DIR set it saves palette-said-<step>-<width>-<scheme>.png there.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { EDITOR, keyboard, openEditor, until } from '../test-support/dev-editor-tab.mjs';
import { findChrome } from './lib/chrome.mjs';

const TRIGGER = 'ui-popover[data-slot=agility-block-popover] ui-popover-trigger button';
const FILTER = '[data-slot=agility-block-popover] input[type=search]';
const NOTE = '[data-slot=agility-key-note]';
const q = (/** @type {string} */ selector) => `document.querySelector(${JSON.stringify(selector)})`;
// The note's words and role, whether it shows whole in the window, and the focused block with its ring.
const HEARD = `(() => {
  const note = ${q(NOTE)}, r = note?.getBoundingClientRect(), el = document.activeElement;
  const style = el && getComputedStyle(el);
  return { said: note?.textContent ?? '', role: note?.getAttribute('role') ?? '',
    shown: Boolean(r && r.width > 1 && r.top >= 0 && r.bottom <= innerHeight),
    focus: el?.dataset.blockId ?? el?.localName ?? '',
    ring: Boolean(el?.matches(':focus-visible') && (style.outlineStyle !== 'none' || style.boxShadow !== 'none')) };
})()`;

for (const [width, height] of [[390, 844], [1440, 900]]) {
  for (const scheme of /** @type {const} */ (['light', 'dark'])) {
    test(`+ Block by keys says what it added and focuses its first block, ${width} ${scheme}`, {
      skip: !findChrome(), timeout: 90000,
    }, async (t) => {
      const tab = await openEditor(t, width, scheme, undefined, process.env.AGILITY_EVIDENCE_DIR);
      const { evaluate, send, draft, shot } = tab;
      const { press } = keyboard(tab);
      await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
      const idle = () => until(() => evaluate(`${EDITOR}.readOnly === false`), 'the saved draft', 15000);
      /** Opens + Block from its trigger by keys, types `words` in its filter and presses Enter. */
      const add = async (/** @type {string} */ words, /** @type {string} */ id) => {
        await idle();
        await evaluate(`${q(TRIGGER)}.scrollIntoView({ block: 'nearest' }); ${q(TRIGGER)}.focus()`);
        await press('Enter');
        await until(() => evaluate(`document.activeElement === ${q(FILTER)}`), 'the filter has focus');
        for (const letter of words) await press(letter);
        await press('Enter');
        await until(() => draft().then((d) => d.section.blocks.some((block) => block.id === id)), `${id} saved`);
      };

      await evaluate(`${EDITOR}.select(['h1']); ${EDITOR}.focusBlock('h1')`);
      await add('hero', 'hero-title-1');
      await until(() => evaluate(`${q(NOTE)}?.textContent`).then(Boolean), 'words for the Hero', 1000);
      await idle();
      const hero = await evaluate(HEARD);
      t.diagnostic(`hero: ${JSON.stringify(hero)}`);
      deepEqual(hero, { said: 'Added Hero: heading, paragraph, action.', role: 'status', shown: true,
        focus: 'hero-title-1', ring: true }, 'the Hero is named with its parts, and focus is on its title');
      await shot('palette-said-hero');

      await add('heading', 'heading-block-1');
      await idle();
      const heading = await evaluate(HEARD);
      t.diagnostic(`heading: ${JSON.stringify(heading)}`);
      equal(heading.said, 'Added Heading. Enter saves and goes on below. Esc saves.');
      ok(await evaluate("document.activeElement.matches('[data-block-id=heading-block-1] [data-slot=agility-text]')"));
      await shot('palette-said-heading');
      await press('Escape');
      const closed = await evaluate(HEARD);
      equal(closed.focus, 'heading-block-1');
      ok(closed.ring, 'the new heading shows its ring');

      const { scrollWidth, clientWidth } = await evaluate(`(({ scrollWidth, clientWidth }) =>
        ({ scrollWidth, clientWidth }))(document.documentElement)`);
      ok(scrollWidth <= clientWidth, `no sideways page at ${width}`);
    });
  }
}
