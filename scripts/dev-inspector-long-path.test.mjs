import { deepEqual, equal, fail } from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { openTab } from '../test-support/details.mjs';
import { createM1Page } from '../src/model/m1-page.js';
import { freePort } from '../test-support/chrome-env.mjs';
import { startDevServer } from './dev.mjs';
import { findChrome, startTestChrome, stopOwnedChrome } from './lib/chrome.mjs';

const INSPECTOR = '[data-slot=agility-block-inspector]';
const PICKER = '#field-binding ui-select[aria-label="Document field"]';
const TRIGGER = `${PICKER} [data-slot=select-trigger]`;
const LIST = `${PICKER} ui-select-content`;
const TARGETS = [['h1', 'heading'], ['p1', 'text'], ['callout', 'body']];
const PATH = 'someVeryLongSection.someVeryLongGroup.someVeryLongFieldName';
const WORD = 'SomeVeryLongUnbrokenFieldNameAndValueThatMustFitInsideTheBlockContentPanel';
const CAPTURES = process.env.AGILITY_INSPECTOR_CAPTURES;

async function untilReady(read) {
  const deadline = Date.now() + 15000;
  for (;;) {
    if (await read().catch(() => false)) return;
    if (Date.now() >= deadline) fail('The editor did not load the bound draft.');
    await setTimeout(50);
  }
}

test('long bound content and its document field picker fit the viewport', {
  timeout: 90000, skip: !findChrome(),
}, async (t) => {
  const port = await freePort();
  const server = await startDevServer(0);
  let pid, tab;
  t.after(async () => {
    try { await tab?.close(); } finally { await stopOwnedChrome(port, pid); await server.close(); }
  });
  if (CAPTURES) await mkdir(CAPTURES, { recursive: true });
  pid = await startTestChrome(t, port);
  tab = await openTab(port);
  const { send, evaluate, click, key } = tab;
  const query = (selector) => `document.querySelector(${JSON.stringify(selector)})`;
  const viewport = (width) => send('Emulation.setDeviceMetricsOverride', {
    width, height: 760, deviceScaleFactor: 1, mobile: false,
  });
  async function capture(name) {
    if (!CAPTURES) return;
    const shot = await send('Page.captureScreenshot', { format: 'png' });
    await writeFile(join(CAPTURES, `${name}.png`), Buffer.from(shot.data, 'base64'));
  }

  const pickerFit = (selector) => evaluate(`(() => {
    const page = document.documentElement;
    const panel = ${query('#field-binding')};
    const control = ${query(selector)};
    const bounds = panel.getBoundingClientRect();
    const rect = control.getBoundingClientRect();
    const [left, right] = ${selector === TRIGGER} ? [bounds.left, bounds.right] : [0, page.clientWidth];
    return {
      viewport: innerWidth,
      pageOverflow: page.scrollWidth - page.clientWidth,
      panelOverflow: panel.scrollWidth - panel.clientWidth,
      fits: rect.width > 0 && rect.width <= bounds.width && rect.left >= left && rect.right <= right,
      controlOverflow: control.scrollWidth - control.clientWidth,
      labels: ${selector === TRIGGER} ? [control.textContent.trim()]
        : Array.from(control.querySelectorAll('ui-select-item'), (item) => item.textContent.trim()),
    };
  })()`);

  async function checkPicker(width, theme, kind, field, options) {
    await viewport(width);
    await evaluate(`${query(TRIGGER)}.scrollIntoView({ block: 'center' })`);
    const expected = { viewport: width, pageOverflow: 0, panelOverflow: 0, fits: true, controlOverflow: 0 };
    const at = `${width} px in ${theme} mode for the ${kind} field`;
    deepEqual(await pickerFit(TRIGGER), { ...expected, labels: [field] }, `picker trigger at ${at}`);
    const { nodes } = await send('Accessibility.getFullAXTree');
    const picker = nodes.find(({ ignored, role, name }) => !ignored && role?.value === 'combobox'
      && name?.value === 'Document field');
    equal(picker?.value?.value, field, 'Chrome exposes the full selected value to assistive technology');
    if (width === 375) await capture(`${kind}-picker-${theme}`);
    await click(TRIGGER);
    await untilReady(() => evaluate(`${query(TRIGGER)}.getAttribute('aria-expanded') === 'true'`));
    deepEqual(await pickerFit(LIST), { ...expected, labels: options }, `picker list at ${at}`);
    const { nodes: openNodes } = await send('Accessibility.getFullAXTree');
    for (const option of options) {
      equal(openNodes.some(({ ignored, role, name }) => !ignored && role?.value === 'option' && name?.value === option),
        true, 'Chrome exposes the full option name to assistive technology');
    }
    if (width === 375) await capture(`${kind}-picker-open-${theme}`);
    await key('Escape');
    await untilReady(() => evaluate(`${query(TRIGGER)}.getAttribute('aria-expanded') === 'false'`));
  }

  const results = [];
  for (const [name, field, fallback] of [['dotted', PATH, undefined], ['word', WORD, WORD]]) {
    const section = createM1Page();
    section.blocks[3] = { id: 'callout', type: 'callout', title: 'Reminder', text: 'Original callout body.' };
    for (const { places } of Object.values(section.layout.frames)) {
      places.callout = places.a1;
      delete places.a1;
    }
    for (const block of [section.blocks[0], section.blocks[1], section.blocks[3]]) {
      block.binding = { field, mode: 'text', fallback };
    }
    // Load existing bindings through the draft API, which accepts dotted paths.
    const saved = await fetch(new URL('/api/draft', server.url), { method: 'PUT', body: JSON.stringify({ section }) });
    equal(saved.status, 200, await saved.text());

    for (const theme of ['light', 'dark']) {
      await viewport(375);
      await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: theme }] });
      equal((await send('Page.navigate', { url: server.url })).errorText, undefined);
      await untilReady(() => evaluate(`document.readyState === 'complete'
        && ${query('bp-agility')}?.readOnly === false && !!customElements.get('ui-select')`));
      await evaluate(`document.documentElement.dataset.colorScheme = '${theme}';
        ${query('bp-agility')}.scheme = '${theme}';`);

      for (const [id, control] of TARGETS) {
        const block = `[data-block-id=${id}]`;
        const input = `${INSPECTOR} [name=${control}]`;
        await evaluate(`${query(block)}.scrollIntoView({ block: 'center' })`);
        await click(block);
        await evaluate(`${query(INSPECTOR)}.scrollIntoView({ block: 'center' })`);
        await capture(`${name}-${control}-${theme}`);
        const result = await evaluate(`(() => {
          const page = document.documentElement;
          const panel = ${query(INSPECTOR)};
          const input = ${query(input)};
          const note = input.closest('ui-field').querySelector('ui-field-description');
          const bounds = panel.getBoundingClientRect();
          const control = input.getBoundingClientRect();
          const range = document.createRange();
          range.selectNodeContents(note);
          const fragments = [...range.getClientRects()], sheet = panel.closest('.inspector');
          return {
            viewport: innerWidth,
            pageOverflow: Math.max(0, page.scrollWidth - page.clientWidth),
            // The sheet is what could scroll sideways. A button goes on past its words, into the sheet's own padding.
            panelOverflow: Math.max(0, sheet.scrollWidth - sheet.clientWidth),
            wordsFit: [...panel.querySelectorAll('[data-slot=button], [data-slot=popover-trigger]')]
              .filter((button) => button.checkVisibility()).every((button) => {
                range.selectNodeContents(button);
                const words = range.getBoundingClientRect();
                return words.left >= bounds.left - 0.5 && words.right <= bounds.right + 0.5;
              }),
            controlFits: control.width > 0 && control.left >= bounds.left && control.right <= bounds.right,
            textareaFits: input.localName !== 'textarea' || input.scrollWidth <= input.clientWidth,
            hintVisible: fragments.length > 0 && fragments.every((rect) =>
              rect.left >= Math.max(0, bounds.left) && rect.right <= Math.min(page.clientWidth, bounds.right)
              && rect.top >= Math.max(0, bounds.top) && rect.bottom <= Math.min(innerHeight, bounds.bottom)),
            hint: note.textContent,
            value: input.value,
            readOnly: input.readOnly,
          };
        })()`);
        results.push({ name, theme, control, ...result });
      }
      const options = name === 'dotted' ? [PATH] : [PATH, WORD];
      for (const width of [375, 1280]) await checkPicker(width, theme, name, field, options);
    }
  }

  for (const { name, theme, control, ...actual } of results) {
    const field = name === 'dotted' ? PATH : WORD;
    deepEqual(actual, {
      viewport: 375, pageOverflow: 0, panelOverflow: 0, wordsFit: true, controlFits: true, textareaFits: true,
      hintVisible: true,
      hint: `Filled from ${field}. Stop filling this block to edit these words here.`,
      value: name === 'dotted' ? `[${PATH}: no value yet]` : WORD, readOnly: true,
    }, `${name} binding in the ${control} field in ${theme} mode`);
  }
});
