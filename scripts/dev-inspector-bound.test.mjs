import { deepEqual, equal, fail } from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { openTab } from '../src/element/chrome-harness.mjs';
import { freePort, pressWhenStill } from '../test-support/chrome-env.mjs';
import { startDevServer } from './dev.mjs';
import { chromeUp, findChrome, startTestChrome, stopOwnedChrome } from './lib/chrome.mjs';

const INSPECTOR = '[data-slot=agility-block-inspector]';
const HEADING = `${INSPECTOR} input[name=heading]`;
const SHOW = `${INSPECTOR} ui-button[aria-label="Show document field"]:not([hidden]) [data-slot=button]`;
const BUTTON = (label) => `#field-binding ui-button[aria-label="${label}"] [data-slot=button]`;
const CREATION = '#field-binding [data-slot=agility-field-creation]';
const NOTE = 'These words are kept in the field Title. Press Show document field to change them.';

async function until(read, matches) {
  const end = Date.now() + 15000;
  for (;;) {
    const actual = await read();
    if (matches(actual)) return actual;
    if (Date.now() >= end) fail(`Unexpected value: ${JSON.stringify(actual)}`);
    await setTimeout(50);
  }
}

test('binding a block in the Fill from a field panel makes its words read-only in Block content', { timeout: 60000,
  skip: !findChrome() }, async (t) => {
  const server = await startDevServer(0);
  const port = await freePort();
  equal(await chromeUp(port), false);
  let pid, tab;
  t.after(async () => {
    try { await tab?.close(); } finally { await stopOwnedChrome(port, pid); await server.close(); }
  });
  const api = (path) => fetch(new URL(path, server.url)).then((res) => res.json());
  pid = await startTestChrome(t, port);
  tab = await openTab(port);
  const { send, evaluate, click, key } = tab;
  await send('Page.enable');
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `
    const errors = window.pageErrors = [];
    addEventListener('error', (e) => errors.push(e.message || e.target?.outerHTML), true);
    addEventListener('unhandledrejection', (e) => errors.push(String(e.reason)));
  ` });
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 1400, deviceScaleFactor: 1, mobile: false });
  equal((await send('Page.navigate', { url: server.url })).errorText, undefined);
  await until(() => evaluate(`document.readyState === 'complete' && !!customElements.get('ui-select')
    && document.querySelector('bp-agility')?.readOnly === false`).catch(() => false), Boolean);

  const heading = () => evaluate(`(() => {
    const input = document.querySelector(${JSON.stringify(HEADING)});
    const note = input.closest('ui-field').querySelector('ui-field-description');
    return { value: input.value, readOnly: input.readOnly, note: note.hidden ? '' : note.textContent,
      described: (input.getAttribute('aria-describedby') ?? '').split(' ').includes(note.id),
      show: !!document.querySelector(${JSON.stringify(SHOW)}) };
  })()`);
  // The panels sit below the canvas and the inspector, so a button is brought into view before it is pressed, and
  // pressed once it holds still: the sheet refits a frame after an edit.
  const press = async (selector) => {
    await evaluate(`document.querySelector(${JSON.stringify(selector)}).scrollIntoView({ block: 'nearest' })`);
    await pressWhenStill(tab, selector);
  };
  await click('[data-block-id=h1]');
  deepEqual(await until(heading, ({ value }) => value === 'Welcome'),
    { value: 'Welcome', readOnly: false, note: '', described: true, show: false });

  // Bind as an author does: name a new field in the Fill from a field panel and press Add field and fill this block.
  await evaluate(`(() => {
    const [name, title] = document.querySelectorAll('#field-binding [data-slot=agility-field-creation] input');
    for (const [input, value] of [[name, 'title'], [title, 'Title']]) {
      input.value = value;
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }
  })()`);
  await press(BUTTON('Add field and fill this block'));
  deepEqual(await until(heading, ({ readOnly }) => readOnly),
    { value: 'Welcome', readOnly: true, note: NOTE, described: true, show: true });
  // Once the save settles (the page locks the editor while it saves), the level stays editable.
  deepEqual(await until(() => evaluate(`[document.querySelector('${INSPECTOR} input[name=level]').readOnly,
    document.querySelector('[data-block-id=h1] h1').textContent]`), ([locked]) => !locked),
  [false, 'Welcome'], 'the inspector shows what the canvas shows');
  equal(await evaluate(`document.querySelector('${CREATION}').checkVisibility()`), false);
  deepEqual(await evaluate(`(() => {
    const input = document.querySelector('${HEADING}');
    const note = input.closest('ui-field').querySelector('ui-field-description');
    const style = getComputedStyle(input);
    return [input.hasAttribute('readonly'), input.hasAttribute('data-disabled'), style.cursor,
      style.color === getComputedStyle(note).color];
  })()`), [true, false, 'text', true]);

  // Assistive tech hears a read-only text box that says why.
  const { nodes } = await send('Accessibility.getFullAXTree');
  const box = nodes.find((node) => !node.ignored && node.role?.value === 'textbox' && node.name?.value === 'Heading');
  deepEqual([box?.properties?.find(({ name }) => name === 'readonly')?.value.value, box?.description?.value],
    [true, NOTE]);
  equal(box?.properties?.find(({ name }) => name === 'disabled')?.value.value, undefined);

  // Focus order: the read-only words, then the way to the field, which lands in the box for its words.
  await evaluate(`document.querySelector(${JSON.stringify(HEADING)}).focus()`);
  await key('Tab');
  equal(await evaluate(`document.activeElement?.closest('ui-button')?.getAttribute('aria-label')`),
    'Show document field');
  await key('Enter');
  const WORDS = '#field-binding [data-slot=agility-field-words] textarea';
  deepEqual(await until(() => evaluate(`[document.activeElement?.getAttribute('aria-label'),
    document.activeElement?.value]`), ([name]) => name === 'Words in Title'), ['Words in Title', 'Welcome']);
  // A locked box and choice take no focus: the panel takes it, and a screen reader names where focus went.
  await evaluate(`document.querySelector('${WORDS}').disabled = true;
    document.querySelector('#field-binding [data-slot=select-trigger]').disabled = true;
    document.querySelector(${JSON.stringify(HEADING)}).focus();
    document.querySelector(${JSON.stringify(SHOW)}).click()`);
  equal(await evaluate('document.activeElement.id'), 'field-binding');
  const { result: { objectId } } = await send('Runtime.evaluate', { expression: 'document.activeElement' });
  const [focused] = (await send('Accessibility.getPartialAXTree', { objectId, fetchRelatives: false })).nodes;
  deepEqual([focused?.role?.value, focused?.name?.value], ['region', 'Fill from a field']);
  await evaluate(`document.querySelector('${WORDS}').disabled = false;
    document.querySelector('#field-binding [data-slot=select-trigger]').disabled = false`);

  // Typing past the lock writes nothing: Apply stays off and the stored words stay.
  await evaluate(`(() => {
    const input = document.querySelector(${JSON.stringify(HEADING)});
    input.value = 'Typed past the lock';
    input.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  equal(await evaluate(`document.querySelector('${INSPECTOR} ui-button[aria-label=Apply]').hasAttribute('disabled')`),
    true);
  equal((await api('/api/draft')).section.blocks[0].heading, 'Welcome');
  await evaluate(`(() => {
    const level = document.querySelector('${INSPECTOR} input[name=level]');
    level.value = '2';
    level.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  await press(`${INSPECTOR} ui-button[aria-label=Apply] [data-slot=button]`);
  const applied = await until(() => api('/api/draft'), ({ section }) => section.blocks[0].level === 2);
  equal(applied.section.blocks[0].heading, 'Welcome');
  equal(applied.section.blocks[0].binding.field, 'title');

  // Stop filling: the words are the block's again and editable at once. It waits out Apply's save in flight.
  const UNBIND = JSON.stringify(BUTTON('Stop filling this block'));
  await until(() => evaluate(`!document.querySelector(${UNBIND}).hasAttribute('data-disabled')`), Boolean);
  await press(BUTTON('Stop filling this block'));
  deepEqual(await until(heading, ({ readOnly }) => !readOnly),
    { value: 'Welcome', readOnly: false, note: '', described: true, show: false });
  await until(() => api('/api/draft'), ({ section }) => section.blocks[0].binding === undefined);
  equal(await evaluate(`document.querySelector('${CREATION}').checkVisibility()`), true);
  deepEqual(await evaluate('pageErrors'), []);
});
