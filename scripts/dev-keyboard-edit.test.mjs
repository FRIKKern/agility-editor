import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { openTab } from '../src/element/chrome-harness.mjs';
import { freePort } from '../test-support/chrome-env.mjs';
import { startDevServer } from './dev.mjs';
import { checkInlineBox } from './lib/keyboard-journey.mjs';
import { startTestChrome } from './lib/chrome.mjs';

const CAPTURES = process.env.AGILITY_KEYBOARD_CAPTURES;
const EDITOR = 'document.querySelector("bp-agility")';
const FIELD = '[data-slot=agility-block-inspector]';
const STATUS = '[data-slot=agility-inspector-edit-status]';
const QUOTE = '[data-block-id=quote-block-1]';
const PALETTE = '[data-slot=agility-block-popover] [data-slot=popover-trigger]';
const FILTER = '[data-slot=agility-block-palette] input';
const INSERT_QUOTE = '[data-template-id=quote] [data-slot=button]';
const active = (selector) => `document.activeElement.matches(${JSON.stringify(selector)})`;

async function until(read, what) {
  const deadline = performance.now() + 8000;
  do {
    if (await read()) return;
    await setTimeout(50);
  } while (performance.now() < deadline);
  assert.fail(`Timed out waiting for ${what}`);
}

async function openEditor(t, width, scheme, blocks = []) {
  const server = await startDevServer(0);
  let tab;
  t.after(async () => {
    try { if (tab) await Promise.race([tab.close(), setTimeout(2000, undefined, { ref: false })]); }
    finally { await server.close(); }
  });
  const draftUrl = new URL('/api/draft', server.url);
  const draft = () => fetch(draftUrl, { signal: AbortSignal.timeout(4000) }).then((res) => res.json());
  if (blocks.length) {
    const start = await draft();
    start.section.blocks.push(...blocks);
    const response = await fetch(draftUrl, {
      method: 'PUT', body: JSON.stringify(start), signal: AbortSignal.timeout(4000),
    });
    assert.equal(response.status, 200);
  }
  const port = await freePort();
  assert.ok(port > 18000);
  const pid = await startTestChrome(t, port);
  assert.ok(pid, 'the test owns Chrome');
  tab = await openTab(port, { timeoutMs: 4000 });
  const { send, evaluate } = tab;
  await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: false });
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] });
  assert.equal((await send('Page.navigate', { url: server.url })).errorText, undefined);
  const ready = () => until(() => evaluate(`document.readyState === 'complete' && ${EDITOR}?.readOnly === false
    && !!document.querySelector('[data-slot=agility-viewport-bar] [data-slot=select-trigger]')`)
    .catch(() => false), 'the editable page');
  await ready();
  const shot = async (name) => {
    if (!CAPTURES) return;
    await mkdir(CAPTURES, { recursive: true });
    await evaluate(`(async () => {
      await document.fonts.ready;
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    })()`);
    const { data } = await send('Page.captureScreenshot', { format: 'png' });
    await writeFile(join(CAPTURES, `${name}-${width}-${scheme}.png`), Buffer.from(data, 'base64'));
  };
  return { ...tab, ready, draft, shot };
}

function keyboard({ send, evaluate }) {
  const counts = { tabs: 0, total: 0 };
  const press = async (key, modifiers = 0) => {
    counts.total++;
    if (key === 'Tab') counts.tabs++;
    const letter = /^[a-z]$/i.test(key);
    const code = letter ? `Key${key.toUpperCase()}` : key === '.' ? 'Period' : key;
    const codes = { Tab: 9, Enter: 13, Escape: 27, F2: 113, '.': 190 };
    const windowsVirtualKeyCode = letter ? key.toUpperCase().charCodeAt(0) : codes[key];
    const text = modifiers & ~8 ? undefined : key.length === 1 ? key : key === 'Enter' ? '\r' : undefined;
    const event = { key, code, windowsVirtualKeyCode, modifiers };
    const commands = key === 'a' && (modifiers === 4 || modifiers === 2) ? ['SelectAll'] : undefined;
    await send('Input.dispatchKeyEvent', { type: text ? 'keyDown' : 'rawKeyDown', ...event, text, commands });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', ...event });
  };
  const tabTo = async (selector, modifiers = 0) => {
    for (let i = 0; i < 80; i++) {
      if (await evaluate(active(selector))) return i;
      await press('Tab', modifiers);
    }
    assert.fail(`Tab never reached ${selector}`);
  };
  return { counts, press, tabTo };
}

function focusState(selector) {
  return `(() => {
    const el = document.activeElement;
    const { top, bottom } = el.getBoundingClientRect();
    const css = getComputedStyle(el);
    const sheet = document.querySelector('.inspector').getBoundingClientRect();
    const inInspector = el.closest('.inspector');
    const ring = inInspector || el.matches('[data-slot=agility-text]')
      ? css.boxShadow !== 'none' || css.outlineStyle !== 'none' : css.outline.endsWith('solid 1px');
    const limit = inInspector ? Math.min(innerHeight, sheet.bottom) : sheet.top;
    return [el.matches(${JSON.stringify(selector)}), el.matches(':focus-visible'), ring,
      top >= (inInspector ? Math.max(0, sheet.top) : 0) && bottom <= limit];
  })()`;
}

for (const width of [390, 1280]) {
  for (const scheme of ['light', 'dark']) {
    test(`keyboard adds, edits and returns from a Quote at ${width} px in ${scheme} mode`, { timeout: 90000 },
      async (t) => {
        const tab = await openEditor(t, width, scheme);
        const { evaluate, send, ready, draft, shot } = tab;
        const { counts, press, tabTo } = keyboard(tab);
        await tabTo(PALETTE);
        await press('Enter');
        assert.equal(await evaluate(active(FILTER)), true);
        for (const key of 'quote') await press(key);
        await tabTo(INSERT_QUOTE);
        await press('Enter');
        await ready();
        const afterAdd = { ...counts };
        const inline = QUOTE + '[aria-selected=true] [data-slot=agility-text]';
        assert.deepEqual(await evaluate(focusState(inline)), [true, true, true, true], 'adding opens the quote');
        const { result: { objectId } } = await send('Runtime.evaluate', { expression: 'document.activeElement' });
        const [box] = (await send('Accessibility.getPartialAXTree', { objectId, fetchRelatives: false })).nodes;
        assert.match(box.name.value, /Quote.*text/i);
        assert.match(box.description.value, /Esc saves/);
        await shot('enter-quote');
        assert.equal(await evaluate('document.activeElement.selectionStart'), 0);
        assert.equal(await evaluate('document.activeElement.selectionEnd'), 'Add a quotation'.length);
        for (const key of 'Go.') await press(key, key === 'G' ? 8 : 0);
        await press('Escape');
        await ready();
        assert.equal((await draft()).section.blocks.find(({ id }) => id === 'quote-block-1').text, 'Go.');
        assert.deepEqual(await evaluate(focusState(QUOTE + '[aria-selected=true]')), [true, true, true, true]);
        await shot('escape-canvas');
        t.diagnostic(`add: ${afterAdd.tabs} Tabs / ${afterAdd.total} keypresses; edit and return: `
          + `${counts.tabs - afterAdd.tabs} Tab / ${counts.total - afterAdd.total} keypresses`);

        const saved = await draft();
        await press('F2');
        assert.equal(await evaluate(active(inline)), true);
        await press('a', process.platform === 'darwin' ? 4 : 2);
        for (const key of 'skip') await press(key);
        assert.equal(await evaluate('document.activeElement.value'), 'skip');
        await press('Escape');
        assert.equal(await evaluate(active(QUOTE + '[aria-selected=true]')), true);
        await ready();
        const edited = await draft();
        assert.notEqual(edited.rev, saved.rev);
        assert.equal(edited.section.blocks.find(({ id }) => id === 'quote-block-1').text, 'skip');
      });
  }
}

test('editing keys preserve inline editing and explain when a bound inspector refuses', { timeout: 90000 },
  async (t) => {
    const tab = await openEditor(t, 1280, 'light', [
      { id: 'garden-callout', type: 'callout', title: 'Garden day', text: 'Bring gloves' },
      { id: 'garden-metric', type: 'callout', tone: 'metric', title: '12', text: 'Seedlings' },
      { id: 'garden-list', type: 'list', items: ['Bring water', 'Plant seeds'] },
    ]);
    const { evaluate, ready, shot } = tab;
    const { press } = keyboard(tab);
    const focus = (id) => evaluate(`${EDITOR}.focusBlock(${JSON.stringify(id)})`);
    for (const [id, key] of [['h1', 'F2'], ['p1', 'Enter']]) {
      assert.equal(await focus(id), true);
      await press(key);
      assert.equal(await evaluate(active('[data-slot=agility-text]')), true);
      await press('Escape');
      assert.equal(await evaluate(active(`[data-block-id=${id}]`)), true);
    }
    for (const [id, field] of [['garden-callout', 'input[name=title]'], ['garden-metric', 'input[name=metricFigure]'],
      ['garden-list', 'ui-checkbox']]) {
      assert.equal(await focus(id), true);
      await press('Enter');
      assert.equal(await evaluate(active(FIELD + ' ' + field)), true, id);
      await press('Escape');
      assert.equal(await evaluate(active(`[data-block-id=${id}][aria-selected=true]`)), true);
    }
    for (const [id, selector] of [['img', 'figcaption'], ['a1', 'a']]) {
      assert.ok(await focus(id));
      await checkInlineBox({ evaluate, press, shot }, id, selector);
    }
    const shortcuts = await evaluate('document.activeElement.getAttribute("aria-keyshortcuts").split(" ")');
    for (const key of ['Enter', 'F2', 'Shift+F2']) assert.ok(shortcuts.includes(key));
    await press('F2');
    assert.equal(await evaluate(active(FIELD + ' input[name=label]')), true);
    const action = '[data-block-id=a1][aria-selected=true]';
    await evaluate('scrollTo(0, document.documentElement.scrollHeight)');
    assert.ok(await evaluate(`document.querySelector('${action}').getBoundingClientRect().bottom < 0`));
    await press('Escape');
    await until(async () => (await evaluate(focusState(action))).every(Boolean), 'the focused action to be visible');
    assert.equal(await evaluate(`${EDITOR}.apply({ op: 'set-block-binding', id: 'a1', field: 'signup' })`), true);
    await ready();
    await press('Enter');
    assert.equal(await evaluate(active('[data-block-id=a1][aria-selected=true]')), true);
    assert.match(await evaluate(`document.querySelector('${STATUS}[role=alert]').textContent`), /Filled from signup/);
    await shot('bound-refusal');
  });

test('Enter goes on under the title, or in the text below, splits it, and one shortcut restores the page',
  { timeout: 90000 }, async t => {
    const tab = await openEditor(t, 1280, 'light');
    const { press } = keyboard(tab);
    const { evaluate, ready, draft } = tab;
    const { section } = await draft();
    const text = section.blocks[1].text, at = text.indexOf(' ');
    const caret = () => evaluate(`(() => {
      const box = document.activeElement;
      return [box.closest('[data-block-id]')?.dataset.blockId, box.value, box.selectionStart, box.selectionEnd];
    })()`);
    assert.ok(await evaluate(`${EDITOR}.focusBlock('h1')`));
    await press('Enter');
    await press('Enter');
    assert.deepEqual(await caret(), ['h1', '', 0, 0], 'a new text');
    await press('Escape');
    assert.deepEqual((await draft()).section, section);
    await press('Enter');
    await evaluate('document.activeElement.setSelectionRange(1, 1)');
    await press('Enter');
    assert.deepEqual(await caret(), ['p1', text, 0, 0]);
    assert.ok(at > 0);
    await evaluate(`document.activeElement.setSelectionRange(${at}, ${at})`);
    await press('Enter');
    await ready();
    const { blocks } = (await draft()).section;
    assert.equal(blocks[1].text, text.slice(0, at));
    assert.equal(blocks[2].text, text.slice(at + 1));
    assert.deepEqual(await caret(), [blocks[2].id, blocks[2].text, 0, 0]);
    await press('z', process.platform === 'darwin' ? 4 : 2);
    await ready();
    assert.deepEqual((await draft()).section, section);
    assert.deepEqual(await caret(), ['p1', text, at, at], 'the caret is where the two halves meet');
  });
