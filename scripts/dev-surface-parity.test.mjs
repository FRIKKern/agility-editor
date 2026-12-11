import { deepEqual, equal, fail, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { openTab } from '../src/element/chrome-harness.mjs';
import { resetPage } from '../test-support/reset.mjs';
import { startDevServer } from './dev.mjs';
import { chromeUp, findChrome, startTestChrome, stopOwnedChrome } from './lib/chrome.mjs';

const PORT = 26500 + process.pid % 1500;
const SURFACE = (value) => `[data-slot=agility-surface-bar] ui-segmented-control-item[value=${value}]`;
// This id fits the frame at 120 columns; at 80 or 100 its pane cannot be drawn.
const LONG = `note-${'x'.repeat(94)}`;
const NOTE = 'A note with a long id. Its words also run longer than one line.';
const SHORT_NOTE = 'A note with a long id. Its words also run…';
// No full stop.
const SHOW = (name) => `Show ${name.replace(/(?<!\.)\.$/, '')} on the Web canvas`;
const IMAGE = 'A triangle centered on a plain background'; // stop dropped
// A block id is never drawn, so what cannot fit is the note's field badge.
const FIELD = `note${'x'.repeat(90)}`;

async function until(read, matches) {
  const end = Date.now() + 15000;
  for (;;) {
    const actual = await read();
    if (matches(actual)) return actual;
    if (Date.now() >= end) fail(`Unexpected value: ${JSON.stringify(actual)}`);
    await setTimeout(50);
  }
}

test('the editor page says next to the surface switch how the saved page translates to Email and Terminal',
  { timeout: 60000, skip: !findChrome() }, async (t) => {
    const server = await startDevServer(0);
    equal(await chromeUp(PORT), false);
    let pid, tab;
    t.after(async () => {
      try { await tab?.close(); } finally { await stopOwnedChrome(PORT, pid); await server.close(); }
    });
    const api = (path, init) => fetch(new URL(path, server.url), init).then((res) => res.json());

    pid = await startTestChrome(t, PORT);
    tab = await openTab(PORT);
    const { send, evaluate, click, key } = tab;
    await send('Page.enable');
    await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
    await send('Page.addScriptToEvaluateOnNewDocument', { source: `
      const errors = window.pageErrors = [];
      addEventListener('error', (e) => errors.push(e.message || e.target?.outerHTML), true);
      addEventListener('unhandledrejection', (e) => errors.push(String(e.reason)));
      console.error = (...args) => { errors.push(args.map(String).join(' ')); };
    ` });
    const load = async (width) => {
      await send('Emulation.setDeviceMetricsOverride', { width, height: 1400, deviceScaleFactor: 1, mobile: false });
      equal((await send('Page.navigate', { url: server.url })).errorText, undefined);
      await until(() => evaluate(`document.readyState === 'complete'
        && document.querySelector('bp-agility')?.readOnly === false`).catch(() => false), Boolean);
    };
    const line = () => evaluate(`document.querySelector('[data-slot=agility-surface-parity]').textContent`);
    const described = async () => {
      const { nodes } = await send('Accessibility.getFullAXTree');
      return nodes.filter((node) => !node.ignored && node.role?.value === 'radio')
        .map((node) => [node.name?.value, node.description?.value ?? ''])
        .filter(([name]) => ['Web', 'Email', 'Terminal'].includes(name));
    };

    // Email keeps the pair as columns and leaves out the page-top link.
    await load(1280);
    // Before Check page the summary says what the Proof says, then each surface.
    const START = 'Unchecked · 1 difference in Email · 2 differences in Terminal';
    equal(await until(line, (text) => !text.includes('not checked')), START);
    deepEqual(await described(),
      [['Web', ''], ['Email', '1 difference in Email'], ['Terminal', '2 differences in Terminal']]);
    deepEqual(await evaluate(`(() => {
      const line = document.querySelector('[data-slot=agility-surface-parity]');
      return [line.getAttribute('aria-live'), line.previousElementSibling.getAttribute('aria-label'),
        line.parentElement.parentElement.getAttribute('aria-label')];
    })()`), ['polite', 'Preview surface', 'Page']);

    await click(SURFACE('tui'));
    const terminal = () => evaluate(`document.querySelector('#tui-preview pre').textContent`);
    // An action is framed as a button; its link to the section root reads as the place, never the raw id.
    ok((await until(terminal, (frame) => frame.includes('[ Return to the top ]'))).includes('→ top of page'));

    await click(SURFACE('email'));
    const list = (id) => evaluate(`[...document.querySelectorAll('#${id} [data-slot=agility-surface-differences] li')]
      .map((li) => [li.querySelector(':scope > span')?.textContent ?? null,
        li.querySelector('ui-button')?.getAttribute('aria-label')])`);
    const TOP = 'Return to the top — Link to the top of the page left out: an email has no page top.';
    deepEqual(await until(() => list('mail-preview'), (rows) => rows.length > 0), [
      [TOP, SHOW('Return to the top')],
    ]);
    const readings = async (text) => (await send('Accessibility.getFullAXTree')).nodes
      .filter((node) => !node.ignored && node.role?.value === 'StaticText' && node.name?.value.includes(text)).length;
    await until(() => readings('Link to the top of the page left out'), (count) => count > 0);
    deepEqual([await readings('Image shown as its description'),
      await readings(TOP),
      await readings('single-column stack')], [0, 1, 0]);
    equal(await evaluate(`document.querySelector('#mail-preview [data-slot=agility-surface-differences] p')
      .textContent`), 'One difference between the saved Web page and Email. Mail apps are checked under Client'
      + ' support.');

    const startingRows = [
      [`${IMAGE} — Shown as a text stand-in.`, SHOW(IMAGE)],
      // One note for the page, with no button.
      ['Web places these side by side; here they stack in one column: “Start with a shape…” and '
        + '“A triangle centered on…”.',
        null],
    ];
    const showBlock = (panel, name) => `#${panel} [data-slot=agility-surface-differences] `
      + `[aria-label="${SHOW(name)}"] [data-slot=button]`;
    const bar = '[data-slot=agility-surface-bar] ui-segmented-control';
    const selected = '[data-slot=agility-block][aria-selected=true]';
    const showOnWeb = async (panel, id, name) => {
      const show = showBlock(panel, name);
      await evaluate(`document.querySelector('${show}').scrollIntoView({ block: 'nearest' })`);
      await click(show);
      deepEqual(await until(() => evaluate(`[document.querySelector('${bar}').value,
        document.getElementById('${panel}').hidden,
        document.activeElement.dataset.blockId, document.querySelector('${selected}')?.dataset.blockId]`),
      ([, , , selected]) => selected === id), ['web', true, id, id]);
    };

    await showOnWeb('mail-preview', 'a1', 'Return to the top');
    await click(SURFACE('tui'));
    deepEqual(await list('tui-preview'), startingRows);
    await showOnWeb('tui-preview', 'img', IMAGE);

    // A block Terminal cannot draw: its Show button selects it on the Web canvas.
    const draft = await api('/api/draft');
    draft.section.blocks.push({ id: LONG, type: 'paragraph', label: NOTE, binding: { field: FIELD, fallback: NOTE } });
    equal((await api('/api/draft', { method: 'PUT', body: JSON.stringify(draft) })).rev, '2');
    for (const width of [375, 1280]) {
      await load(width);
      equal(await until(line, (text) => !text.includes('not checked')),
        'Unchecked · 1 difference in Email · 3 differences in Terminal');
      await evaluate(`document.querySelector('${SURFACE('tui')}').scrollIntoView({ block: 'nearest' })`);
      await click(SURFACE('tui'));
      deepEqual(await until(() => list('tui-preview'), (rows) => rows.length > 0), [
        ...startingRows,
        [`${SHORT_NOTE} — Does not fit at 80 characters.`, SHOW(SHORT_NOTE)],
      ]);
      equal(await evaluate(`(() => {
        const panel = document.getElementById('tui-preview');
        const button = document.querySelector('${showBlock('tui-preview', SHORT_NOTE)}');
        return button.getBoundingClientRect().right <= panel.getBoundingClientRect().right
          && button.scrollWidth <= button.clientWidth;
      })()`), true, `the Terminal parity button fits at ${width} px`);
      equal(await evaluate(`document.documentElement.scrollWidth <= document.documentElement.clientWidth`), true,
        `the page does not scroll sideways at ${width} px`);
    }
    const widthItem = '#tui-preview ui-segmented-control-item';
    const summary = () => evaluate(`document.querySelector('#tui-preview [data-slot=agility-surface-differences] p')
      .textContent`);
    await evaluate(`document.querySelector('${widthItem}[value="80"]').focus()`);
    const steps = /** @type {const} */ ([
      [100, 'ArrowRight'], [120, 'ArrowRight'], [100, 'ArrowLeft'], [80, 'ArrowLeft'],
    ]);
    // Only 80 columns stacks the pair.
    for (const [cols, arrow] of steps) {
      await key(arrow);
      const count = { 80: '3 differences', 100: '2 differences', 120: '1 difference' }[cols];
      equal(await until(summary, (text) => text.endsWith(`at ${cols} characters.`)),
        `${cols === 120 ? 'One difference' : count} between the saved Web page and Terminal at ${cols} characters.`);
      equal(await line(), `Unchecked · 1 difference in Email · ${count} in Terminal`);
      const art = `${IMAGE} — Drawn as block art, coarser than on Web.`;
      // The long note prevents the whole frame from drawing below 120 columns.
      const rows = await until(() => list('tui-preview'), (rows) => cols !== 120 || rows[0]?.[0] === art);
      deepEqual(rows.map(([message]) => message), [
        ...startingRows.map(([message], i) => (i === 0 && cols === 120 ? art : message)).slice(0, cols === 80 ? 2 : 1),
        ...(cols === 120 ? [] : [`${SHORT_NOTE} — Does not fit at ${cols} characters.`]),
      ]);
      equal(await evaluate(`document.activeElement.matches('${widthItem}[value="${cols}"]')`), true);
    }
    await showOnWeb('tui-preview', LONG, SHORT_NOTE);

    // Hold the next check: the save disables the buttons.
    await evaluate(`window.requestIdleCallback = (run) => { window.finishParityCheck = run; }`);
    const buttons = () => evaluate(`[...document.querySelectorAll('[data-slot=agility-surface-differences] ui-button')]
      .map((button) => [button.hasAttribute('disabled'),
        getComputedStyle(button.firstElementChild).cursor === 'not-allowed'])`);
    await resetPage(evaluate, click);
    await until(() => evaluate(`typeof window.finishParityCheck === 'function'`), Boolean);
    deepEqual(await buttons(), Array(3).fill([true, true]));
    await evaluate('window.finishParityCheck()');
    equal(await until(line, (text) => text === START), START);
    deepEqual(await buttons(), Array(2).fill([false, false]));

    await click(SURFACE('email'));
    await key('Tab');
    const focused = () => evaluate(`(() => {
      const active = document.activeElement;
      const button = active.closest('ui-button');
      return [document.getElementById('mail-preview').contains(active), button?.getAttribute('aria-label')];
    })()`);
    const onBlock = [true, SHOW('Return to the top')];
    deepEqual(await focused(), onBlock);
    await evaluate(`
      window.oldParityButton = document.activeElement;
      window.parityChecks = [];
      window.requestIdleCallback = (run) => { window.parityChecks.push(run); };
    `);
    // Save twice before either comparison runs, keeping focus on the open preview.
    for (const [count, heading] of ['First save', 'Second save'].entries()) {
      equal(await evaluate(`document.querySelector('bp-agility')
        .apply({ op: 'patch-block', id: 'h1', set: { heading: ${JSON.stringify(heading)} } })`), true);
      await until(() => evaluate('window.parityChecks.length'), (length) => length === count + 1);
      deepEqual(await focused(), onBlock);
    }
    await evaluate('window.parityChecks.splice(0).forEach((run) => run())');
    deepEqual(await focused(), onBlock);
    equal(await evaluate('window.oldParityButton.isConnected'), false);
    equal(await evaluate('document.activeElement.tabIndex'), 0);
    deepEqual(await evaluate('pageErrors'), []);
  });
