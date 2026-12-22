import { deepEqual, equal, fail, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { openTab } from '../src/element/chrome-harness.mjs';
import { mailBodyIn } from '../test-support/mail-frame.mjs';
import { freePort } from '../test-support/chrome-env.mjs';
import { startDevServer } from './dev.mjs';
import { chromeUp, findChrome, startTestChrome, stopOwnedChrome } from './lib/chrome.mjs';

const INSPECTOR = '[data-slot=agility-block-inspector]';
const BOX = (name) => `${INSPECTOR} [name=${name}]`;
const APPLY = `${INSPECTOR} ui-button[aria-label=Apply]`;
const SURFACE = (value) => `[data-slot=agility-surface-bar] ui-segmented-control-item[value=${value}]`;
const PALETTE = 'ui-popover[data-slot=agility-block-popover]:defined';
const TRIGGER = `${PALETTE} ui-popover-trigger:defined button`;
const CONTENT = `${PALETTE} ui-popover-content:defined`;
const CALLOUT = 'li[data-template-id=callout-card] [data-slot=button]';
const AFTER_PAINT = 'new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())))';
const QUOTE = { id: 'quote', type: 'quote', text: 'Good tools stay out of the way.', attribution: 'A designer' };
const [TITLE, BODY, BY] = ['Headsup', 'The trail\ncloses at dusk.', 'A trail builder'];
const QUOTE_TEXT = 'Good tools stay\n out of the way.';

async function until(read, matches, what = 'Unexpected value') {
  for (let remaining = 300; ; remaining -= 1) {
    const actual = await read();
    if (matches(actual)) return actual;
    if (remaining === 0) fail(`${what}: ${JSON.stringify(actual)}`);
    await setTimeout(50);
  }
}

test('Block content edits a Callout card\'s title and body and a quote\'s text and attribution on every surface',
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
    const { rev } = await api('/api/draft', { method: 'PUT', body: JSON.stringify(start) });
    equal(rev, '2');

    pid = await startTestChrome(t, port);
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

    // The nav can wrap while loading, and Chrome measures + Block before dispatching the pointer events.
    const triggerReady = () => evaluate(`(async () => {
      if (document.querySelector('bp-agility')?.rev !== ${JSON.stringify(rev)}) return false;
      await document.fonts.ready;
      const bounds = () => {
        const button = document.querySelector('${TRIGGER}');
        if (!button?.hasAttribute('aria-expanded') || !document.querySelector('${CONTENT}')) return null;
        const { x, y, width, height } = button.getBoundingClientRect();
        const hit = document.elementFromPoint(x + width / 2, y + height / 2);
        return width > 0 && height > 0 && button.contains(hit) ? [x, y, width, height].join(',') : null;
      };
      const before = bounds();
      await ${AFTER_PAINT};
      return before !== null && before === bounds();
    })()`);
    const paletteState = () => evaluate(`({ open: document.querySelector('${PALETTE}')?.open,
      expanded: document.querySelector('${TRIGGER}')?.getAttribute('aria-expanded') })`);
    const closed = (state) => state.open === false && state.expanded === 'false';
    const settleTrigger = () => until(triggerReady, Boolean, '+ Block did not settle on a clickable position');

    await settleTrigger();
    ok(closed(await paletteState()), '+ Block starts closed');
    await click(TRIGGER);
    await evaluate(AFTER_PAINT);
    if (closed(await paletteState())) {
      await settleTrigger();
      if (closed(await paletteState())) {
        t.diagnostic('+ Block stayed closed after the first click. Retrying once after the trigger settles.');
        await click(TRIGGER);
      }
    }
    await until(paletteState, (state) => state.open === true && state.expanded === 'true',
      'Block palette did not open');
    await until(() => evaluate(`!!document.querySelector('${CALLOUT}')?.getClientRects().length`),
      Boolean, 'Add Callout card did not become visible');
    await evaluate(`document.querySelector('${CALLOUT}')
      .scrollIntoView({ block: 'nearest', container: 'nearest' })`);
    await evaluate(AFTER_PAINT);
    await click(CALLOUT);
    const added = await until(() => api('/api/draft'),
      ({ section }) => section.blocks.some((block) => block.type === 'callout'));
    const id = added.section.blocks.find(({ type }) => type === 'callout').id;
    await ready();
    await scrollClick(`bp-agility [data-block-id="${id}"]`);
    deepEqual(await until(boxes, Array.isArray),
      [['Title', '', false], ['Body', 'Add a key detail.', false]], 'the Optional title starts empty');

    await edit('title', ' \u202e ');
    equal(await applyOff(), true);
    await edit('title', ' Heads\u202eup ');
    await edit('body', 'The trail\ncloses\u001bat dusk.');
    equal(await applyOff(), false);
    await scrollClick(`${APPLY} [data-slot=button]`);
    const saved = await until(() => api('/api/draft'),
      ({ section }) => section.blocks.find((block) => block.id === id).title === TITLE);
    deepEqual([saved.section.blocks.find((block) => block.id === id).text], [BODY]);
    await ready();

    // What a reader sees on each surface: the canvas card, the live page, the email sheet, the terminal frame.
    const read = {
      web: (block) => evaluate(`document.querySelector('bp-agility [data-block-id="${block}"]')?.textContent ?? ''`),
      email: () => evaluate(`(() => {
        const body = ${mailBodyIn()};
        for (const br of body.querySelectorAll('br')) br.replaceWith('\\n');
        return body.textContent;
      })()`),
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
      await choose('email');
      await until(read.email, all);
      if (block === 'quote') equal(
        await evaluate(`${mailBodyIn()}.querySelectorAll('[data-block-id=quote] br').length`),
        1, 'the quote has one visible line break');
      await choose('tui');
      const lines = words.flatMap((word) => word.split('\n').map((line) => line.trim()));
      await until(read.tui, (text) => lines.every((line) => text.includes(line)));
      await choose('web');
      const live = await fetch(new URL('/live', server.url)).then((res) => res.text());
      ok(all(live), `the live page shows ${words.join(', ')}`);
    };
    await every(id, [TITLE, BODY]);
    ok(!(await read.web(id)).includes('Add a key detail.'), 'the starter body is gone');

    // A quote's text and attribution, the same way.
    await scrollClick('bp-agility [data-block-id=quote]');
    deepEqual(await until(boxes, (rows) => rows?.[0]?.[0] === 'Text'),
      [['Text', QUOTE.text, false], ['Attribution', QUOTE.attribution, false]]);
    await edit('quote', QUOTE_TEXT);
    equal(await applyOff(), false);
    await edit('attribution', 'A trail\u001bbuilder');
    await scrollClick(`${APPLY} [data-slot=button]`);
    const savedQuote = await until(() => api('/api/draft'),
      ({ section }) => section.blocks.some((block) => block.id === 'quote' && block.attribution === BY));
    equal(savedQuote.section.blocks.find((block) => block.id === 'quote').text, QUOTE_TEXT);
    await ready();
    await every('quote', [QUOTE_TEXT, BY]);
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
    'These words are kept in the field note. Press Show document field to change them.');
    await edit('body', 'Typed past the lock');
    equal(await applyOff(), true, 'a bound body is never applied');
    equal((await api('/api/draft')).section.blocks.find((b) => b.id === id).text, BODY);
    for (const [id, field, input, expected] of [
      ['h1', 'heading', ' Trail\u2069guide ', 'Trailguide'],
      ['p1', 'text', 'First\u001bfork\nSecond\u202efork', 'First fork\nSecondfork'],
    ]) {
      await scrollClick(`bp-agility [data-block-id="${id}"]`);
      await edit(field, input);
      await scrollClick(`${APPLY} [data-slot=button]`);
      await until(() => api('/api/draft'),
        ({ section }) => section.blocks.some((block) => block.id === id && block[field] === expected));
      await ready();
    }
    deepEqual(await evaluate('pageErrors'), []);
  });
