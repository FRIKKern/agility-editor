import { deepEqual, equal, ok } from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { lookTab, query, until } from '../test-support/look-tab.mjs';
import { findChrome } from './lib/chrome.mjs';

const CAPTURES = process.env.AGILITY_SHOW_FIELD_CAPTURES;
const blocks = [
  { id: 'title', type: 'heading', heading: 'Write a heading', level: 1 },
  { id: 'intro', type: 'paragraph', text: 'Seasonal notes from the garden.', binding: { field: 'intro' } },
  { id: 'empty-link', type: 'action', label: 'Read the growing guide' },
  { id: 'dead-link', type: 'action', label: 'Visit the seed library', href: '#gone' },
  { id: 'photo', type: 'figure', src: '/favicon.svg', caption: 'Our garden seal', alt: '' },
].map((block, row) => ({ ...block, wide: [row + 1, 1, row + 2, 13], compact: [row + 1, 1, row + 2, 9] }));

const selected = '[data-slot=agility-block][aria-selected=true]';
const back = '[data-slot=agility-difference-return]:not([hidden]) [data-slot=button]';
const surfaceBar = '[data-slot=agility-surface-bar] ui-segmented-control';

const cases = [
  { id: 'empty-link', message: 'No URL yet.', field: 'Link URL', value: 'https://example.test/guide' },
  { id: 'intro', message: 'intro has no value yet.', field: 'Document field' },
  { id: 'title', message: 'Still uses starter words.', field: 'Heading', value: 'Notes from the garden' },
];
const emailOnly = [
  { id: 'photo', message: 'has no alt text', field: 'Alt text', value: 'A rabbit crossing the path' },
  { id: 'dead-link', message: 'which has no target', field: 'Link URL', value: 'https://example.test/library' },
];

const harness = { timeout: 180000, skip: !findChrome() };

test('Show focuses the fixing field and Back revisits the saved differences', harness, async (t) => {
  const look = await lookTab(t, blocks, CAPTURES);
  const { evaluate, open, view, send, choose, click, key } = look;

  const shot = async (name) => {
    if (!CAPTURES) return;
    const { data } = await send('Page.captureScreenshot', { format: 'png' });
    await writeFile(join(CAPTURES, `${name}.png`), Buffer.from(data, 'base64'));
  };
  // A pointer press lands where the control is drawn: wait until it has stopped moving for three frames.
  const press = async (selector) => {
    await evaluate(`${query(selector)}.scrollIntoView({ block: 'center' })`);
    await until(() => evaluate(`(async () => {
      const at = () => JSON.stringify(${query(selector)}?.getBoundingClientRect());
      const seen = [at()];
      for (let frame = 0; frame < 3; frame++) {
        await new Promise((done) => requestAnimationFrame(done));
        seen.push(at());
      }
      return seen.every((box) => box === seen[0]);
    })()`), Boolean);
    await click(selector);
  };
  const activateRow = async (list, message) => {
    const row = `[...document.querySelectorAll(${JSON.stringify(list + ' li')})]
      .find((entry) => entry.firstElementChild.textContent.includes(${JSON.stringify(message)}))`;
    const target = `${row}?.querySelector('[data-slot=button]')`;
    await until(() => evaluate(`${target}?.tabIndex`), (tabIndex) => tabIndex === 0);
    await evaluate(`${target}.focus()`);
    await key('Enter');
  };
  const visibleFocus = (selector) => evaluate(`(() => {
    const active = document.activeElement;
    const inView = (element, box = element?.getBoundingClientRect()) => {
      if (!box || box.top < 0 || box.bottom > innerHeight || box.left < 0 || box.right > innerWidth) return false;
      const x = box.left + box.width / 2;
      return [box.top + 2, box.bottom - 2].every((y) => element.contains(document.elementFromPoint(x, y)));
    };
    const control = ${query(selector)};
    const field = active.closest('ui-field');
    return [${query(surfaceBar)}.value, ${query(selected)}?.dataset.blockId,
      active.getAttribute('aria-label'), inView(active), inView(control),
      !field || field.getBoundingClientRect().top >= 0];
  })()`);
  const visit = async (surface, panel, list, { id, message, field, value = '' }, at) => {
    await activateRow(list, message);
    deepEqual(await visibleFocus(back), ['web', id, field, true, true, true], at);
    equal(await evaluate(`${query(back)}.textContent`), surface === 'email' ? 'Back to Email' : 'Back to Terminal', at);
    await shot(`${at}-show`);
    const rev = await evaluate("document.querySelector('bp-agility').rev");
    if (value) {
      await evaluate(`document.activeElement.select()`);
      await send('Input.insertText', { text: value });
      await key('Enter');
    } else {
      const unbind = '#field-binding ui-button[aria-label="Stop filling this block"] [data-slot=button]';
      await evaluate(`${query(unbind)}.focus()`);
      await key('Enter');
    }
    // The fix saves, and the inspector above redraws shorter, moving Back up: press it once the page has settled,
    // as a person would, not while it moves.
    await until(() => evaluate(`(() => {
      const editor = document.querySelector('bp-agility');
      return editor.rev !== ${JSON.stringify(rev)} && !editor.readOnly;
    })()`), Boolean);
    await evaluate('new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))');
    await press(back);
    equal(await evaluate(`${query(surfaceBar)}.value`), surface, at);
    equal(await evaluate('document.activeElement.id'), `${panel.slice(1)}-differences`, at);
    equal(await evaluate(`Boolean(${query(back)})`), false, at);
    await until(() => evaluate(`({
      at: ${JSON.stringify(at)},
      rows: ${query(list)}.textContent,
      readOnly: document.querySelector('bp-agility').readOnly,
    })`), (result) => result && !result.rows.includes(message));
    await shot(`${at}-back`);
  };

  for (const width of [390, 1280]) {
    for (const theme of ['light', 'dark']) {
      await view(width, theme);
      await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: false });
      for (const surface of ['email', 'tui']) {
        await look.seed(blocks);
        await open('/', "document.querySelector('bp-agility')?.readOnly === false", theme);
        await choose(surface);
        const panel = surface === 'email' ? '#mail-preview' : '#tui-preview';
        const list = `${panel} [data-slot=agility-surface-differences]`;
        for (const entry of surface === 'email' ? [...emailOnly, ...cases] : cases) {
          await visit(surface, panel, list, entry, `${surface}-${width}-${theme}-${entry.id}`);
        }
        if (surface === 'tui') {
          await activateRow(list, 'Our garden seal');
          equal(await evaluate('document.activeElement.dataset.blockId'), 'photo');
          equal(await evaluate(`${query(back)}.textContent`), 'Back to Terminal');
          await shot(`tui-${width}-${theme}-no-fixing-field`);
          await press(back);
          ok(await evaluate(`${query(list)}.textContent.includes('Our garden seal')`));
        }
      }
    }
  }
});
