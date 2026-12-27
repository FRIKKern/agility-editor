import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { test } from 'node:test';
import { freePort, openTab } from '../src/element/chrome-harness.mjs';
import { startDevServer } from './dev.mjs';
import { findChrome, startTestChrome, stopOwnedChrome } from './lib/chrome.mjs';

const DIR = process.env.AGILITY_HISTORY_EVIDENCE_DIR;
const PANEL = '[data-slot=agility-history-panel]';
const STEPS = '[data-slot=toolbar]'; // Undo and Redo, in the row at the top
const NOTE = 'Undo starts over: the page was changed outside this tab since your last edit here.';
const FIELD = { name: 'headliner', title: 'Headliner', type: 'string' };
const RUNS = [[390, 'light'], [390, 'dark'], [1280, 'light'], [1280, 'dark']];

async function browser(t) {
  const server = await startDevServer(0);
  let tab, pid, port;
  t.after(async () => {
    try { if (tab) await Promise.race([tab.close(), pause(2000, undefined, { ref: false })]); }
    finally {
      try { await stopOwnedChrome(port, pid); }
      finally { await server.close(); }
    }
  });
  port = await freePort();
  assert.ok(port > 18000);
  pid = await startTestChrome(t, port);
  assert.ok(pid, 'the test owns its Chrome process');
  tab = await openTab(port, { timeoutMs: 10000 });
  const { send, evaluate, click } = tab;
  await send('Page.enable');
  const wait = async (expression) => {
    const deadline = performance.now() + 8000;
    do {
      if (await evaluate(expression)) return;
      await pause(40, undefined, { signal: t.signal });
    } while (performance.now() < deadline);
    assert.fail(`Waiting for ${expression}`);
  };
  const ready = (rev) => wait(`document.readyState === 'complete' && window.editor?.readOnly === false
    && window.editor.rev === '${rev}'`);
  const open = async () => {
    await send('Page.addScriptToEvaluateOnNewDocument', {
      source: "Object.defineProperty(window, 'editor', { get: () => document.querySelector('bp-agility') });",
    });
    assert.equal((await send('Page.navigate', { url: server.url })).errorText, undefined);
    await ready(1);
  };
  const reload = async (rev) => {
    const previous = await evaluate('performance.timeOrigin');
    await send('Page.reload');
    await wait(`performance.timeOrigin !== ${previous}`);
    await ready(rev);
  };
  const press = async (button, within = STEPS) => {
    const selector = `${within} ui-button[aria-label="${button}"] [data-slot=button]`;
    await evaluate(`document.querySelector(${JSON.stringify(selector)}).scrollIntoView({ block: 'center' })`);
    await click(selector);
  };
  const request = (path, init = undefined) => fetch(new URL(path, server.url), init);
  const draft = async () => (await request('/api/draft')).json();
  const note = () => evaluate("document.querySelector('#reset-status').textContent");
  const rows = () => evaluate(`Array.from(document.querySelectorAll('${PANEL} li'), (row) => row.textContent)`);
  return { tab, wait, ready, open, reload, press, request, draft, note, rows };
}

for (const [width, scheme] of RUNS) {
  test(`Undo, Redo and History survive reload at ${width} in ${scheme}`, {
    skip: !findChrome(), timeout: 90000,
  }, async (t) => {
    const { tab, wait, ready, open, reload, press, request, draft, note, rows } = await browser(t);
    const { send, evaluate, click } = tab;
    await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: false });
    await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] });
    await open();
    const before = await draft();
    const shot = async (what, selector) => {
      if (!DIR) return;
      await evaluate(`document.querySelector(${JSON.stringify(selector)}).scrollIntoView({ block: 'center' });
        document.fonts.ready`);
      const { data } = await send('Page.captureScreenshot', { format: 'png' });
      await writeFile(join(DIR, `${what}-${width}-${scheme}.png`), Buffer.from(data, 'base64'));
    };
    const field = 'Add field and fill this block';
    assert.equal(await evaluate(`editor.apply({ op: 'patch-block', id: 'h1',
      set: { heading: 'A new heading', label: 'A new label' } }, 'Rename heading')`), true);
    await ready(2);
    await evaluate("editor.focusBlock('h1')");
    const binding = '#field-binding';
    await wait(`!!document.querySelector('${binding} input[aria-label="Field title"]')`);
    for (const [label, text] of [['Field name', FIELD.name], ['Field title', FIELD.title]]) {
      await evaluate(`document.querySelector('${binding} input[aria-label="${label}"]').focus()`);
      await send('Input.insertText', { text });
    }
    const create = `${binding} ui-button[aria-label="${field}"] [data-slot=button]`;
    await evaluate(`document.querySelector(${JSON.stringify(create)}).scrollIntoView({ block: 'center' })`);
    await click(create);
    await ready(3);
    const bound = await draft();
    assert.deepEqual(bound.fields, [FIELD]);

    await reload(3);
    await press('Undo');
    await ready(4);
    assert.deepEqual((await draft()).fields, [], 'Undo removes the doc field it created');
    assert.equal((await draft()).section.blocks[0].binding, undefined);
    await reload(4);
    const history = await rows();
    assert.ok(history.some((row) => /Filled from Headliner.*Undone/.test(row)), history.join('\n'));
    assert.ok(history.some((row) => row.includes('Rename heading')), history.join('\n'));
    await shot('restored-history', PANEL);
    await press('Undo');
    await ready(5);
    assert.deepEqual((await draft()).section, before.section, 'Undo restores a slot that was absent');
    await press('Redo');
    await ready(6);
    await press('Redo');
    await ready(7);
    assert.deepEqual((await draft()).fields, [FIELD], 'Redo restores the field definition as well as the binding');
    assert.deepEqual((await draft()).section, bound.section);

    assert.equal((await request('/api/reset', { method: 'POST' })).status, 200);
    await reload(8);
    assert.equal(await note(), NOTE);
    assert.equal(await evaluate("document.querySelector('#draft-error').textContent"), '');
    assert.deepEqual(await rows(), []);
    assert.equal(await evaluate('editor.undo() || editor.redo()'), false);
    await shot('history-cleared', '#reset-status');
    await reload(8);
    assert.equal(await note(), '');
  });
}

test('blocked browser storage leaves editing and in-memory history working', {
  skip: !findChrome(), timeout: 90000,
}, async (t) => {
  const { tab, open, ready, press, reload, draft, note } = await browser(t);
  await tab.send('Page.addScriptToEvaluateOnNewDocument', { source: `
    window.pageErrors = [];
    for (const event of ['error', 'unhandledrejection']) addEventListener(event, (err) => pageErrors.push(err.type));
    Object.defineProperty(window, 'sessionStorage', { get() { throw new DOMException('Blocked', 'SecurityError'); } });
  ` });
  await open();
  const before = await draft();
  assert.equal(await tab.evaluate(`editor.apply({ op: 'patch-block', id: 'h1', set: { heading: 'New heading' } })`),
    true);
  await ready(2);
  await press('Undo');
  await ready(3);
  assert.deepEqual((await draft()).section, before.section);
  assert.deepEqual(await tab.evaluate('pageErrors'), []);
  await reload(3);
  assert.equal(await note(), '');
  assert.deepEqual(await tab.evaluate('pageErrors'), []);
  assert.equal(await tab.evaluate('editor.undo() || editor.redo()'), false);
});
