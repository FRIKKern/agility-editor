import { deepEqual, equal, fail, ok } from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { openTab, freePort } from '../src/element/chrome-harness.mjs';
import { startDevServer } from './dev.mjs';
import { findChrome, startChrome, stopOwnedChrome } from './lib/chrome.mjs';

const PANEL = '[data-slot=agility-block-inspector]';
const ACTION = (label) => `${PANEL} ui-button[aria-label="${label}"] [data-slot=button]`;
const BLOCK = (id) => `bp-agility [data-block-id="${id}"]`;
const BAR = '[data-slot=agility-surface-bar]';
const PALETTE = 'ui-popover[data-slot=agility-block-popover]:defined';
const TRIGGER = `${PALETTE} ui-popover-trigger:defined button`;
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
    const ready = () => until(() => evaluate(`document.readyState === 'complete'
      && document.querySelector('bp-agility')?.readOnly === false`), Boolean, 'Editor ready');
    const press = async (selector) => {
      await evaluate(`${FIND(selector)}.scrollIntoView({ block: 'center' })`);
      await click(selector);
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
    const insert = async (template, id) => {
      await ready();
      await evaluate(`${FIND(TRIGGER)}.scrollIntoView({ block: 'center' })`);
      await until(() => evaluate(`(async () => {
        await document.fonts.ready;
        const control = ${FIND(TRIGGER)};
        if (control?.getAttribute('aria-expanded') !== 'false') return false;
        const at = () => {
          const { x, y, width, height } = control.getBoundingClientRect();
          const hit = document.elementFromPoint(x + width / 2, y + height / 2);
          return control.contains(hit) ? [x, y, width, height].join(',') : '';
        };
        const before = at();
        await ${PAINT};
        return Boolean(before && before === at());
      })()`), Boolean, 'Palette trigger settled');
      await click(TRIGGER);
      const option = `li[data-template-id=${template}] [data-slot=button]`;
      await until(() => evaluate(`Boolean(${FIND(option)}?.getClientRects().length)`), Boolean, template);
      await press(option);
      const saved = await until(draft, ({ section }) => section.blocks.some((block) => block.id === id), id);
      await ready();
      await press(BLOCK(id));
      return saved.section.blocks.find((block) => block.id === id);
    };
    const applied = async (id, matches) => {
      await press(ACTION('Apply'));
      const result = await until(draft, (state) => matches(state.section.blocks.find((block) => block.id === id)));
      await ready();
      return result.section.blocks.find((block) => block.id === id);
    };
    const undo = async (before) => {
      const rev = (await draft()).rev;
      await press('ui-button[aria-label=Undo] [data-slot=button]');
      const saved = await until(draft, (state) => state.rev !== rev);
      deepEqual(saved.section.blocks.find(({ id }) => id === before.id), before);
      await ready();
    };
    const surfaces = async (id, expected, gone) => {
      const matches = (text) => {
        const positions = expected.map((words) => text.indexOf(words));
        return !text.includes(gone) && positions.every((index, i) => index >= 0 && (!i || index > positions[i - 1]));
      };
      await until(() => read(BLOCK(id)), matches, 'Web');
      for (const [surface, selector] of [['email', '#mail-preview [data-slot=agility-mail-content]'],
        ['tui', '#tui-preview pre']]) {
        await choose(surface);
        await until(() => read(selector), matches, surface);
      }
      await choose('web');
      const live = await fetch(url('/live')).then((res) => res.text());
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

    const list = await insert('list', 'list-items-1');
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
    await press(BLOCK(list.id));
    await capture('list');
    await undo(list);
    await until(() => read(BLOCK(list.id)), (text) => text.includes('First point') && !text.includes('Pack a map'));

    const formId = 'bound-form-group-form-1';
    await insert('bound-form-group', formId);
    // Email shows the submit label only when it can link to an absolute page destination.
    const formDraft = await draft();
    const form = formDraft.section.blocks.find(({ id }) => id === formId);
    form.href = 'https://example.test/trail-survey';
    equal((await fetch(url('/api/draft'), { method: 'PUT', body: JSON.stringify(formDraft) })).status, 200);
    await send('Page.reload');
    await until(() => evaluate(`document.querySelector('bp-agility')?.section?.blocks
      .find(({id}) => id === '${formId}')?.href`), (href) => href === form.href, 'Saved form destination');
    await ready();
    await press(BLOCK(formId));
    const formBox = (name) => `${PANEL} [name=form-${name}]`;
    await edit(formBox('title'), 'Trail survey');
    await edit(formBox('intro'), 'Tell us about your hike.');
    await edit(formBox('label-0'), 'Your route');
    await edit(formBox('placeholder-0'), 'Ridge path');
    await edit(formBox('submit'), 'Send survey');
    await applied(form.id, (block) => block.questions[0].prompt === 'Your route');
    await surfaces(form.id, ['Trail survey', 'Tell us about your hike.', 'Your route', 'Ridge path', 'Send survey'],
      'Your response');
    await press(BLOCK(form.id));
    await capture('form');
    await undo(form);
    await until(() => read(BLOCK(form.id)), (text) => text.includes('Your response') && !text.includes('Your route'));
  });
