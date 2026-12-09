import { deepEqual, equal, fail, ok } from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { openTab } from '../src/element/chrome-harness.mjs';
import { freePort } from '../test-support/chrome-env.mjs';
import { mailBodyIn } from '../test-support/mail-frame.mjs';
import { startDevServer } from './dev.mjs';
import { findChrome, startChrome, stopOwnedChrome } from './lib/chrome.mjs';

const PANEL = '[data-slot=agility-block-inspector]';
const ACTION = (label) => `${PANEL} ui-button[aria-label="${label}"] [data-slot=button]`;
const BLOCK = (id) => `bp-agility [data-block-id="${id}"]`;
const BAR = '[data-slot=agility-surface-bar]';
const PALETTE = 'ui-popover[data-slot=agility-block-popover]:defined';
const TRIGGER = `${PALETTE} ui-popover-trigger:defined button`;
const PARITY = '[data-slot=agility-surface-parity]';
const FIND = (selector) => `document.querySelector(${JSON.stringify(selector)})`;
const PAINT = 'new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())))';
const CAPTURES = process.env.AGILITY_INSPECTOR_CAPTURES;

async function until(read, matches, label = 'Unexpected value') {
  for (let i = 0; ; i++) {
    const value = await read();
    if (matches(value)) return value;
    if (i === 300) fail(`${label}: ${JSON.stringify(value)}`);
    await setTimeout(50);
  }
}

test('List and Form group Apply updates Web, /live, Email and Terminal, and one Undo restores each block',
  { timeout: 90000, skip: !findChrome() }, async (t) => {
    const port = await freePort();
    const server = await startDevServer(0);
    let pid, tab;
    t.after(async () => {
      try { await tab?.close(); } finally { await stopOwnedChrome(port, pid); await server.close(); }
    });
    const url = (path) => new URL(path, server.url);
    const draft = () => fetch(url('/api/draft')).then((res) => res.json());
    const base = await draft();
    // Start with a page the Email checkpoint can render.
    base.section.blocks.find(({ id }) => id === 'img').src = '/favicon.svg';
    base.section.blocks.find(({ id }) => id === 'a1').href = '/guide';
    equal((await fetch(url('/api/draft'), { method: 'PUT', body: JSON.stringify(base) })).status, 200);

    pid = await startChrome(port);
    tab = await openTab(port);
    const { send, evaluate, click } = tab;
    const size = (width, height = 1150) => send('Emulation.setDeviceMetricsOverride',
      { width, height, deviceScaleFactor: 1, mobile: false });
    await size(1280);
    equal((await send('Page.navigate', { url: server.url })).errorText, undefined);
    const ready = (rev) => until(() => evaluate(`(() => {
      const editor = document.querySelector('bp-agility');
      return document.readyState === 'complete' && editor?.rev === ${JSON.stringify(rev)} && !editor.readOnly;
    })()`), Boolean, `Editor ready at revision ${rev}`);
    const press = async (selector) => {
      await evaluate(`${FIND(selector)}?.scrollIntoView({ block: 'center' })`);
      let previous;
      await until(() => evaluate(`(() => {
        const target = ${FIND(selector)};
        if (!target) return null;
        const { x, y, width, height } = target.getBoundingClientRect();
        return target.contains(document.elementFromPoint(x + width / 2, y + height / 2))
          ? [x, y, width, height].join(',') : null;
      })()`), (bounds) => {
        const settled = bounds && bounds === previous;
        previous = bounds;
        return settled;
      }, `Click target settled: ${selector}`);
      await click(selector);
    };
    const select = async (id) => {
      await press(BLOCK(id));
      await until(() => evaluate(`document.querySelector('bp-agility').selected`),
        (ids) => ids.length === 1 && ids[0] === id, `Selected ${id}`);
    };
    const edit = (selector, value) => evaluate(`(() => {
      const input = ${FIND(selector)};
      input.value = ${JSON.stringify(value)};
      input.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
    const read = (selector) => evaluate(`${FIND(selector)}?.innerText ?? ''`);
    const choose = async (surface) => {
      await press(`${BAR} ui-segmented-control-item[value=${surface}]`);
      await until(() => evaluate(`${FIND(BAR + ' ui-segmented-control')}.value`), (current) => current === surface);
    };
    const insert = async (template, title, id) => {
      await ready((await draft()).rev);
      await until(() => evaluate(`(() => {
        const parity = ${FIND(PARITY)};
        const status = parity?.querySelector('[data-surface=tui]')?.dataset.parity;
        return status && status !== 'unchecked' && !parity.hasAttribute('aria-busy');
      })()`), Boolean, 'Saved draft comparison settled');
      await evaluate('document.fonts.ready.then(() => true)');
      await press(TRIGGER);
      await until(() => evaluate(`${FIND(TRIGGER)}.getAttribute('aria-expanded')`),
        (state) => state === 'true', 'Palette opened');
      await edit(`${PALETTE} input[type=search]`, title);
      const option = `li[data-template-id=${template}] [data-slot=button]`;
      await until(() => evaluate(`Boolean(${FIND(option)}?.getClientRects().length)`), Boolean, template);
      await press(option);
      const saved = await until(draft, ({ section }) => section.blocks.some((block) => block.id === id), id);
      await ready(saved.rev);
      return saved;
    };
    const applied = async (id, matches) => {
      await press(ACTION('Apply'));
      const result = await until(draft, (state) => matches(state.section.blocks.find((block) => block.id === id)));
      await ready(result.rev);
      return result.section.blocks.find((block) => block.id === id);
    };
    const undo = async (before) => {
      const rev = (await draft()).rev;
      await press('ui-button[aria-label=Undo] [data-slot=button]');
      const saved = await until(draft, (state) => state.rev !== rev);
      deepEqual(saved.section.blocks.find(({ id }) => id === before.id), before);
      await ready(saved.rev);
    };
    const surfaces = async (id, expected, gone) => {
      const matches = (text) => {
        const positions = expected.map((words) => text.indexOf(words));
        return !text.includes(gone) && positions.every((index, i) => index >= 0 && (!i || index > positions[i - 1]));
      };
      await until(() => read(BLOCK(id)), matches, 'Web');
      await choose('email');
      await until(() => evaluate(`${mailBodyIn()}.textContent`), matches, 'Email');
      await choose('tui');
      await until(() => read('#tui-preview pre'), matches, 'Terminal');
      await choose('web');
      const live = await evaluate(`(async () => {
        const html = await fetch('/live').then((response) => response.text());
        return new DOMParser().parseFromString(html, 'text/html')
          .querySelector(${JSON.stringify(`[data-block="${id}"]`)})?.textContent ?? '';
      })()`);
      ok(matches(live), `/live shows ${expected.join(', ')}`);
    };
    const capture = async (kind) => {
      if (!CAPTURES) return;
      await mkdir(CAPTURES, { recursive: true });
      for (const width of [375, 1280]) {
        await size(width, 1000);
        for (const scheme of ['light', 'dark']) {
          await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] });
          await until(() => evaluate(`matchMedia('(prefers-color-scheme: ${scheme})').matches`),
            Boolean, 'Theme applied');
          const clip = await evaluate(`(async () => {
            const panel = ${FIND(PANEL)};
            panel.scrollIntoView({ block: 'center' });
            await ${PAINT};
            const rect = panel.getBoundingClientRect();
            return { x: rect.left + scrollX, y: rect.top + scrollY, width: rect.width, height: rect.height, scale: 1 };
          })()`);
          const shot = await send('Page.captureScreenshot', { format: 'png', clip, captureBeyondViewport: true });
          await writeFile(join(CAPTURES, `${kind}-${width}-${scheme}.png`), Buffer.from(shot.data, 'base64'));
        }
      }
      await size(1280);
      await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
    };

    const listId = 'list-items-1';
    const listDraft = await insert('list', 'List', listId);
    const list = listDraft.section.blocks.find(({ id }) => id === listId);
    await select(list.id);
    const item = (index) => `${PANEL} [name=list-item][aria-label="Item ${index}"]`;
    await edit(item(1), 'Bring water');
    await press(ACTION('Add item'));
    equal(await evaluate(`${FIND(ACTION('Apply'))}.hasAttribute('data-disabled')`), true);
    await edit(item(4), 'Pack a map');
    await press(ACTION('Move up item 4'));
    const ordered = `${PANEL} [data-block-type=list] ui-checkbox`;
    await press(ordered);
    await until(() => evaluate(`${FIND(ordered)}.getAttribute('aria-checked')`), (state) => state === 'true',
      'Ordered checked');
    await edit(`${PANEL} [name=list-start]`, '3');
    const points = ['Bring water', 'Second point', 'Pack a map', 'Third point'];
    const updated = await applied(list.id, (block) => block.start === 3);
    deepEqual([updated.ordered, updated.items], [true, points]);
    await surfaces(list.id, points, 'First point');
    await select(list.id);
    await capture('list');
    await undo(list);
    await until(() => read(BLOCK(list.id)), (text) => text.includes('First point') && !text.includes('Pack a map'));

    const formId = 'bound-form-group-form-1';
    const formDraft = await insert('bound-form-group', 'Form group', formId);
    deepEqual(formDraft.fields, [
      { name: 'bound-form-group-title-field-1', title: 'Form title', type: 'string' },
      { name: 'bound-form-group-instructions-field-1', title: 'Form instructions', type: 'text' },
    ]);
    // Email shows the submit label only when it can link to an absolute page destination.
    const form = formDraft.section.blocks.find(({ id }) => id === formId);
    form.href = 'https://example.test/trail-survey';
    const response = await fetch(url('/api/draft'), { method: 'PUT', body: JSON.stringify(formDraft) });
    equal(response.status, 200);
    const { rev } = await response.json();
    await send('Page.reload');
    await ready(rev);
    await select(form.id);
    const formBox = (name) => `${PANEL} [name=form-${name}]`;
    await edit(formBox('title'), 'Trail survey');
    await edit(formBox('intro'), 'Tell us about your hike.');
    await edit(formBox('label-0'), 'Your route');
    await edit(formBox('placeholder-0'), 'Ridge path');
    await edit(formBox('submit'), 'Send survey');
    await applied(form.id, (block) => block.questions[0].prompt === 'Your route');
    await surfaces(form.id, ['Trail survey', 'Tell us about your hike.', 'Your route', 'Ridge path', 'Send survey'],
      'Your response');
    await select(form.id);
    await capture('form');
    await undo(form);
    await until(() => read(BLOCK(form.id)), (text) => text.includes('Your response') && !text.includes('Your route'));
  });
