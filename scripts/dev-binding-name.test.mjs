import { deepEqual, equal, fail } from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { openTab } from '../src/element/chrome-harness.mjs';
import { freePort, pressWhenStill } from '../test-support/chrome-env.mjs';
import { startDevServer } from './dev.mjs';
import { chromeUp, findChrome, startTestChrome, stopOwnedChrome } from './lib/chrome.mjs';
import { withoutStop } from '../src/model/short-label.js';

const PARAGRAPH = '[data-block-id=p1] p';
const SUMMARY = '#field-binding [data-slot=agility-current-binding]';
const CREATE = '#field-binding ui-button[aria-label="Add field and fill this block"] [data-slot=button]';
const UNBIND = '#field-binding ui-button[aria-label="Stop filling this block"] [data-slot=button]';
const STORED = 'Start with a shape. See how it fits on a wide or compact page.';

// Each block, its name in the panel, and its canvas group's name (type first when it has words).
/** @type {[import('../src/model/types.js').Block, string, string][]} */
const LABELS = [
  [{ id: 'empty-p', type: 'paragraph', text: '' }, 'Paragraph', 'Paragraph'],
  [{ id: 'empty-q', type: 'quote', text: '' }, 'Quote', 'Quote'],
  [{ id: 'rich-q', type: 'quote', content: [{ text: 'Guide' }] }, 'Guide', 'Quote: Guide'],
  [{ id: 'rich-c', type: 'callout', content: ['Caution'] }, 'Caution', 'Callout: Caution'],
  [{ id: 'unnamed-f', type: 'figure', src: '/favicon.svg' }, 'Image', 'Image'],
];

async function until(read, matches) {
  const end = Date.now() + 15000;
  for (;;) {
    const actual = await read();
    if (matches(actual)) return actual;
    if (Date.now() >= end) fail(`Unexpected value: ${JSON.stringify(actual)}`);
    await setTimeout(50);
  }
}

test('the Fill from a field panel names a paragraph as it appears on the canvas', {
  timeout: 60000, skip: !findChrome(),
}, async (t) => {
  const port = await freePort();
  equal(await chromeUp(port), false);
  const server = await startDevServer(0);
  let pid, tab;
  t.after(async () => {
    try { await tab?.close(); } finally { await stopOwnedChrome(port, pid); await server.close(); }
  });
  const draftUrl = new URL('/api/draft', server.url);
  const draft = await (await fetch(draftUrl)).json();
  draft.section.blocks.push(...LABELS.map(([block]) => block));
  const saved = await fetch(draftUrl, { method: 'PUT', body: JSON.stringify(draft) });
  equal(saved.status, 200);
  const { rev } = await saved.json();
  pid = await startTestChrome(t, port);
  tab = await openTab(port);
  const { send, evaluate, click, chooseBlock } = tab;
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 1400, deviceScaleFactor: 1, mobile: false });
  equal((await send('Page.navigate', { url: server.url })).errorText, undefined);
  // DevTools samples the click coordinates before dispatch. Wait for the draft and a stable hit target.
  let previous;
  await until(() => evaluate(`(() => {
    const editor = document.querySelector('bp-agility');
    if (document.readyState !== 'complete' || document.fonts.status !== 'loaded' || editor?.readOnly !== false
      || editor.rev !== ${JSON.stringify(rev)} || !customElements.get('ui-select')) return null;
    const paragraph = document.querySelector('${PARAGRAPH}');
    paragraph.scrollIntoView({ block: 'nearest' });
    const { x, y, width, height } = paragraph.getBoundingClientRect();
    return paragraph.contains(document.elementFromPoint(x + width / 2, y + height / 2))
      ? [x, y, width, height].join(',') : null;
  })()`).catch(() => null), (bounds) => {
    const stable = bounds && bounds === previous;
    previous = bounds;
    return stable;
  });

  const words = (selector = PARAGRAPH, property = 'innerText') => evaluate(`(() => {
    const line = document.querySelector('${SUMMARY}');
    const selection = getSelection();
    selection.selectAllChildren(line);
    const selected = selection.toString();
    selection.removeAllRanges();
    return [document.querySelector('${selector}').${property}, selected, line.innerText];
  })()`);
  await chooseBlock(PARAGRAPH);
  const expected = `${withoutStop(STORED)} — not filled from a field`;
  deepEqual((await until(words, ([, binding]) => binding === expected)).slice(0, 2), [STORED, expected]);

  for (const [label, text] of [['Field name', 'summary'], ['Field title', 'Summary']]) {
    await evaluate(`document.querySelector('#field-binding input[aria-label="${label}"]').focus()`);
    await send('Input.insertText', { text });
  }
  await evaluate(`document.querySelector(${JSON.stringify(CREATE)}).scrollIntoView({ block: 'nearest' })`);
  await pressWhenStill(tab, CREATE);
  const [canvas, summary, innerText] = await until(words, ([text, binding]) =>
    text === STORED && binding.endsWith(' — filled from Summary'));
  equal(summary, `${withoutStop(canvas)} — filled from Summary`, 'the field is named by its title, in words');
  equal(innerText, `${withoutStop(canvas)} — filled from Summary`);

  const { result: { objectId } } = await send('Runtime.evaluate', {
    expression: `document.querySelector('${SUMMARY}')`,
  });
  const { nodes } = await send('Accessibility.queryAXTree', { objectId, role: 'StaticText' });
  equal(nodes.filter(({ ignored }) => !ignored).map(({ name }) => name?.value).join(''),
    `${withoutStop(canvas)} — filled from Summary`, 'the live line exposes the displayed name to assistive tech');

  // Unbind is disabled while the bind is saved.
  await until(() => evaluate(`document.querySelector('bp-agility')?.readOnly === false
    && document.querySelector('${UNBIND}')?.hasAttribute('data-disabled') === false`).catch(() => false), Boolean);
  await evaluate(`document.querySelector('${UNBIND}').focus()`);
  equal(await evaluate(`document.activeElement.matches('${UNBIND}')`), true);
  await click(UNBIND);
  await until(words, ([text, binding]) => text === STORED && binding.endsWith('not filled from a field'));
  equal(await evaluate(`document.activeElement.matches('${SUMMARY}')`), true);

  for (const [{ id }, label, group] of LABELS) {
    const selector = `[data-block-id=${id}]`;
    await evaluate(`document.querySelector('bp-agility').select(['${id}'])`);
    deepEqual((await words(selector, 'ariaLabel')).slice(0, 2), [group, `${label} — not filled from a field`], id);
  }
});
