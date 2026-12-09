import { deepEqual, equal, fail, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { openTab } from '../src/element/chrome-harness.mjs';
import { freePort } from '../test-support/chrome-env.mjs';
import { startDevServer } from './dev.mjs';
import { chromeUp, findChrome, startChrome, stopOwnedChrome } from './lib/chrome.mjs';

const INSPECTOR = '[data-slot=agility-block-inspector]';
const BOX = (name) => `${INSPECTOR} [name=${name}]`;
const APPLY = `${INSPECTOR} ui-button[aria-label=Apply]`;
const SURFACE = (value) => `[data-slot=agility-surface-bar] ui-segmented-control-item[value=${value}]`;
const QUOTE = { id: 'quote', type: 'quote', text: 'Good tools stay out of the way.', attribution: 'A designer' };
const [TITLE, BODY, BY] = ['Heads up', 'The trail closes at dusk.', 'A trail builder'];

async function until(read, matches) {
  const end = Date.now() + 15000;
  for (;;) {
    const actual = await read();
    if (matches(actual)) return actual;
    if (Date.now() >= end) fail(`Unexpected value: ${JSON.stringify(actual)}`);
    await setTimeout(50);
  }
}

test('Block content edits a Callout card\'s title and body and a quote\'s attribution on every surface',
  { timeout: 90000, skip: !findChrome() }, async (t) => {
    const server = await startDevServer(0);
    const port = await freePort();
    equal(await chromeUp(port), false);
    let pid, tab;
    t.after(async () => {
      try { await tab?.close(); } finally { await stopOwnedChrome(port, pid); await server.close(); }
    });
    const api = (path, init) => fetch(new URL(path, server.url), init).then((res) => res.json());
    // A mail-ready copy of the starting page (its data: image and #anchor are outside the email checkpoint), a quote.
    const start = await api('/api/draft');
    Object.assign(start.section.blocks[2], { src: '/favicon.svg' });
    Object.assign(start.section.blocks[3], { href: '/guide' });
    start.section.blocks.push(QUOTE);
    equal((await api('/api/draft', { method: 'PUT', body: JSON.stringify(start) })).rev, '2');

    pid = await startChrome(port);
    tab = await openTab(port);
    const { send, evaluate, click } = tab;
    await send('Page.enable');
    await send('Page.addScriptToEvaluateOnNewDocument', { source: `
      const errors = window.pageErrors = [];
      addEventListener('error', (e) => errors.push(e.message || e.target?.outerHTML), true);
      addEventListener('unhandledrejection', (e) => errors.push(String(e.reason)));
      console.error = (...args) => { errors.push(args.map(String).join(' ')); };
    ` });
    const metrics = { width: 1280, height: 1400, deviceScaleFactor: 1, mobile: false };
    await send('Emulation.setDeviceMetricsOverride', metrics);
    equal((await send('Page.navigate', { url: server.url })).errorText, undefined);
    const ready = () => until(() => evaluate(`document.readyState === 'complete'
      && !!customElements.get('ui-popover') && document.querySelector('bp-agility')?.readOnly === false`)
      .catch(() => false), Boolean);
    await ready();
    const scrollClick = async (selector) => {
      await evaluate(`document.querySelector(${JSON.stringify(selector)}).scrollIntoView({ block: 'nearest' })`);
      await click(selector);
    };
    /** The visible Block content boxes as [label, words, read-only], or the empty note when none shows. */
    const boxes = () => evaluate(`(() => {
      const panel = document.querySelector('${INSPECTOR}');
      const empty = panel.querySelector('[data-slot=agility-block-empty]');
      if (!empty.hidden) return empty.textContent;
      return [...panel.querySelectorAll('div[data-block-type]:not([hidden]) :is(input, textarea)')]
        .map((box) => [box.getAttribute('aria-label'), box.value, box.readOnly]);
    })()`);
    const edit = (name, value) => evaluate(`(() => {
      const box = document.querySelector(${JSON.stringify(BOX(name))});
      box.value = ${JSON.stringify(value)};
      box.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
    const applyOff = () => evaluate(`document.querySelector('${APPLY}').hasAttribute('disabled')`);

    // Add a Callout card from the page nav, as an author does: + Block, then Add Callout card.
    await click('ui-popover[data-slot=agility-block-popover]:defined ui-popover-trigger:defined button');
    await until(() => evaluate(`!!document.querySelector('li[data-template-id=callout-card] [data-slot=button]')
      ?.getClientRects().length`), Boolean);
    await click('li[data-template-id=callout-card] [data-slot=button]');
    const added = await until(() => api('/api/draft'),
      ({ section }) => section.blocks.some((block) => block.type === 'callout'));
    const id = added.section.blocks.find(({ type }) => type === 'callout').id;
    await ready();
    await scrollClick(`bp-agility [data-block-id="${id}"]`);
    deepEqual(await until(boxes, Array.isArray), [['Title', 'Take note', false], ['Body', 'Add a key detail.', false]]);

    await edit('title', TITLE);
    await edit('body', BODY);
    equal(await applyOff(), false);
    await scrollClick(`${APPLY} [data-slot=button]`);
    const saved = await until(() => api('/api/draft'),
      ({ section }) => section.blocks.find((block) => block.id === id).title === TITLE);
    deepEqual([saved.section.blocks.find((block) => block.id === id).text], [BODY]);
    await ready();

    // What a reader sees on each surface: the canvas card, the live page, the email sheet, the terminal frame.
    const read = {
      web: (block) => evaluate(`document.querySelector('bp-agility [data-block-id="${block}"]')?.textContent ?? ''`),
      email: () => evaluate(`document.querySelector('#mail-preview [data-slot=agility-mail-content]')?.textContent
        ?? ''`),
      tui: () => evaluate(`document.querySelector('#tui-preview pre')?.textContent ?? ''`),
    };
    const choose = async (value) => {
      await scrollClick(SURFACE(value));
      await until(() => evaluate(`document.querySelector('[data-slot=agility-surface-bar] ui-segmented-control')
        .value`), (surface) => surface === value);
    };
    /** Each surface's words that include every one of `words`; fails if a surface never shows them all. */
    const every = async (block, words) => {
      const all = (text) => words.every((word) => text.includes(word));
      await choose('web');
      await until(() => read.web(block), all);
      for (const surface of /** @type {const} */ (['email', 'tui'])) {
        await choose(surface);
        await until(read[surface], all);
      }
      await choose('web');
      const live = await fetch(new URL('/live', server.url)).then((res) => res.text());
      ok(all(live), `the live page shows ${words.join(', ')}`);
    };
    await every(id, [TITLE, BODY]);
    ok(!(await read.web(id)).includes('Take note'), 'the old title is gone');

    // A quote's attribution, the same way.
    await scrollClick('bp-agility [data-block-id=quote]');
    deepEqual(await until(boxes, (rows) => rows?.[0]?.[0] === 'Text'),
      [['Text', QUOTE.text, false], ['Attribution', QUOTE.attribution, false]]);
    await edit('attribution', BY);
    await scrollClick(`${APPLY} [data-slot=button]`);
    await until(() => api('/api/draft'),
      ({ section }) => section.blocks.some((block) => block.id === 'quote' && block.attribution === BY));
    await ready();
    await every('quote', [QUOTE.text, BY]);
    ok((await read.web('quote')).includes(`— ${BY}`), 'Web draws the attribution after a dash');

    // Bound: the binding owns the callout's body, which locks; its title stays the callout's own and edits.
    equal(await evaluate(`document.querySelector('bp-agility').apply({ op: 'set-block-binding', id: '${id}',
      field: 'note' })`), true);
    await until(() => api('/api/draft'),
      ({ section }) => section.blocks.find((block) => block.id === id).binding?.field === 'note');
    await ready();
    await scrollClick(`bp-agility [data-block-id="${id}"]`);
    deepEqual(await until(boxes, (rows) => rows?.[1]?.[2] === true),
      [['Title', TITLE, false], ['Body', '[note: no value yet]', true]]);
    equal(await evaluate(`document.querySelector('${BOX('body')}').closest('ui-field')
      .querySelector('ui-field-description').textContent`),
    'Bound to the field note. Unbind it to edit these words here.');
    await edit('body', 'Typed past the lock');
    equal(await applyOff(), true, 'a bound body is never applied');
    equal((await api('/api/draft')).section.blocks.find((b) => b.id === id).text, BODY);
    deepEqual(await evaluate('pageErrors'), []);
  });
