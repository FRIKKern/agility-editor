import { deepEqual, equal, fail, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { openTab } from '../src/element/chrome-harness.mjs';
import { mailBodyIn } from '../test-support/mail-frame.mjs';
import { startDevServer } from './dev.mjs';
import { chromeUp, findChrome, startTestChrome, stopOwnedChrome } from './lib/chrome.mjs';
import { freePort } from '../test-support/chrome-env.mjs';

const SURFACE = (value) => `[data-slot=agility-surface-bar] ui-segmented-control-item[value=${value}]`;
const BLOCKED = 'Email preview unavailable. See Differences from Web above.';
const ALT = 'A triangle centered on a plain background.';

async function until(read, matches) {
  const end = Date.now() + 15000;
  for (;;) {
    const actual = await read();
    if (matches(actual)) return actual;
    if (Date.now() >= end) fail(`Unexpected value: ${JSON.stringify(actual)}`);
    await setTimeout(50);
  }
}

test('the editor page shows the saved draft as Email and Terminal previews', { timeout: 60000, skip: !findChrome() },
  async (t) => {
    const server = await startDevServer(0);
    let port, pid, tab;
    t.after(async () => {
      try {
        if (tab) await Promise.race([tab.close(), setTimeout(2000, undefined, { ref: false })]);
      } finally {
        try {
          if (port !== undefined) await stopOwnedChrome(port, pid);
        } finally { await server.close(); }
      }
    });
    const api = (path, init) => fetch(new URL(path, server.url), init).then((res) => res.json());
    const put = (body) => api('/api/draft', { method: 'PUT', body: JSON.stringify(body) });
    // Begin from a copy with a served image and a real link, so the email draws an <img> and a link.
    const start = await api('/api/draft');
    Object.assign(start.section.blocks[2], { src: '/favicon.svg' });
    Object.assign(start.section.blocks[3], { href: '/guide' });
    equal((await put(start)).rev, '2');

    port = await freePort();
    equal(await chromeUp(port), false);
    pid = await startTestChrome(t, port);
    tab = await openTab(port);
    const { send, evaluate, click } = tab;
    await send('Page.enable');
    await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
    await send('Page.addScriptToEvaluateOnNewDocument', { source: `
      const errors = window.pageErrors = [];
      addEventListener('error', (e) => errors.push(e.message || e.target?.outerHTML), true);
      addEventListener('unhandledrejection', (e) => errors.push(String(e.reason)));
      console.error = (...args) => { errors.push(args.map(String).join(' ')); };
    ` });
    await send('Emulation.setDeviceMetricsOverride',
      { width: 1280, height: 1400, deviceScaleFactor: 1, mobile: false });
    equal((await send('Page.navigate', { url: server.url })).errorText, undefined);
    const ready = () => until(() => evaluate(`document.readyState === 'complete'
      && document.querySelector('bp-agility')?.readOnly === false`).catch(() => false), Boolean);
    await ready();

    const preview = () => evaluate(`(() => {
      const region = document.getElementById('mail-preview');
      const bar = document.querySelector('[data-slot=agility-surface-bar]');
      const part = (name) => region.querySelector('[data-slot=agility-mail-' + name + ']');
      return { surface: bar.querySelector('ui-segmented-control').value, hidden: region.hidden,
        follows: bar.previousElementSibling.id, inDetails: region.parentElement.className,
        content: part('content') && ${mailBodyIn()}.textContent,
        findings: part('findings') && region.querySelector('[data-slot=agility-surface-differences]').textContent,
        status: part('preview-panel')?.querySelector('[role=status]').textContent ?? null,
        buttons: [...region.querySelectorAll('ui-button')].filter((b) => !b.closest('ui-dialog-content[hidden]'))
          .map((b) => b.getAttribute('aria-label')) };
    })()`);
    const shows = (text) => until(preview, ({ content }) => content?.includes(text));
    // With a served image and a real link, and its text and figure kept side by side as columns, this page has no
    // difference from Web in Email.
    await until(() => evaluate(`document.querySelector('[data-slot=agility-surface-parity]').textContent`),
      (line) => line.startsWith('Email · no differences found'));
    const closed = await preview();
    deepEqual(closed, { surface: 'web', hidden: true, follows: 'reset', inDetails: 'details',
      content: null, findings: null, status: null, buttons: [] });
    const focused = () => evaluate(`document.activeElement.closest('[data-slot=agility-block]') ? 'canvas'
      : document.activeElement.id`);
    const tap = async (target) => {
      await evaluate(`document.querySelector(${JSON.stringify(target)}).scrollIntoView({ block: 'nearest' })`);
      await click(target);
    };
    const choose = async (value, heading) => {
      await tap(SURFACE(value));
      await until(focused, (id) => id === heading);
    };

    await choose('email', 'mail-preview-heading');
    const opened = await shows('Welcome');
    deepEqual([opened.surface, opened.hidden, opened.buttons],
      ['email', false, ['Load images', 'Open at 100 %', 'View HTML source']]);
    equal(opened.status, 'Email preview ready.');
    ok(opened.content.includes('Start with a shape.'));
    const terminal = () => evaluate(`document.querySelector('#tui-preview pre')?.textContent ?? ''`);
    await choose('tui', 'tui-preview-heading');
    equal((await preview()).hidden, true, 'one preview at a time');
    await until(terminal, (content) => content.includes('Welcome'));

    // Both previews fit on a phone and a desktop, each in a row of its own. On a desktop the terminal shows every
    // column and the email draws at 600 px; narrower, only the terminal frame scrolls and the email scales. The last
    // pass squeezes the details into a 14rem column, where the width options wrap.
    const assertFits = async (id, size) => {
      const fits = await until(() => evaluate(`(() => {
        const fit = (el) => el.scrollWidth <= el.clientWidth;
        const panel = document.getElementById('${id}');
        return { page: fit(document.documentElement), panel: !panel.hidden && fit(panel),
          controls: [...panel.querySelectorAll('[data-slot=segmented-control]')].every(fit) };
      })()`), ({ page, panel }) => page && panel);
      deepEqual(fits, { page: true, panel: true, controls: true }, `${id} at ${size}`);
    };
    for (const [width, column, scrolls] of [[375, '', true], [1280, '', false], [1280, '14rem', true]]) {
      await send('Emulation.setDeviceMetricsOverride', { width, height: 1400, deviceScaleFactor: 1, mobile: false });
      await evaluate(`document.querySelector('.details').style.maxWidth = '${column && `calc(${column} + 2rem)`}'`);
      const size = `${width} px ${column}`;
      await assertFits('tui-preview', size);
      deepEqual(await evaluate(`(() => {
        const frame = document.querySelector('#tui-preview pre');
        return [frame.scrollWidth > frame.clientWidth, getComputedStyle(frame).overflowX];
      })()`), [scrolls, 'auto'], `Terminal frame ${scrolls ? 'scrolls' : 'fits'} at ${size}`);
      await choose('email', 'mail-preview-heading');
      await assertFits('mail-preview', size);
      deepEqual(await evaluate(`(() => {
        const [mode, dark] = document.querySelectorAll('#mail-preview [data-slot=segmented-control]');
        return [dark.getBoundingClientRect().top - mode.getBoundingClientRect().bottom >= 24,
          document.querySelector('#mail-preview iframe').getBoundingClientRect().width === 600];
      })()`), [true, !scrolls], `Email at ${size}`);
      await choose('tui', 'tui-preview-heading');
    }
    await evaluate(`document.querySelector('.details').style.maxWidth = ''`);
    await send('Emulation.setDeviceMetricsOverride',
      { width: 1280, height: 1400, deviceScaleFactor: 1, mobile: false });

    const editHeading = async (heading) => {
      await click('[data-block-id=h1]');
      const inspector = '[data-slot=agility-block-inspector]';
      await evaluate(`Object.assign(document.querySelector('${inspector} input[name=heading]'),
        { value: ${JSON.stringify(heading)} }).dispatchEvent(new Event('input'))`);
      await click(`${inspector} [aria-label=Apply] [data-slot=button]`);
    };
    // Hold the save: the canvas has the edit, the preview keeps the saved page until the store accepts it.
    await evaluate(`(() => {
      const send = window.fetch;
      const held = new Promise((done) => { window.release = done; });
      window.fetch = async (path, init) => {
        if (init?.method === 'PUT') { window.fetch = send; await held; }
        return send(path, init);
      };
    })()`);
    await editHeading('Edited welcome');
    const canvas = `document.querySelector('[data-block-id=h1]').textContent`;
    await until(() => evaluate(canvas), (text) => text.includes('Edited welcome'));
    ok((await terminal()).includes('Welcome') && !(await terminal()).includes('Edited welcome'));
    await choose('email', 'mail-preview-heading');
    const pending = await preview();
    ok(pending.content.includes('Welcome') && !pending.content.includes('Edited welcome'));
    await evaluate('release()');
    await shows('Edited welcome');
    await choose('tui', 'tui-preview-heading');
    await until(terminal, (content) => content.includes('Edited welcome'));
    equal((await api('/api/draft')).section.blocks[0].heading, 'Edited welcome');
    await ready();

    // The canvas keeps the local edit while the previews keep the last confirmed save.
    const stored = await api('/api/draft');
    stored.section.blocks[0].heading = 'Stored elsewhere';
    await put(stored);
    await editHeading('Refused edit');
    await until(() => evaluate(`document.getElementById('draft-error').textContent`),
      (s) => s.includes('Your edits are still here') && s.includes('changed elsewhere'));
    ok((await evaluate(canvas)).includes('Refused edit'));
    ok(!(await terminal()).includes('Refused edit'));
    await choose('email', 'mail-preview-heading');
    ok(!(await shows('Edited welcome')).content.includes('Refused edit'));
    equal((await api('/api/draft')).section.blocks[0].heading, 'Stored elsewhere');
    await ready();

    // Reset restores the starting page. Its email draws the served starting image and leaves the page-top link out
    // (ADR 0008), and says so; it is not blocked.
    await tap('#reset button');
    const TOP = 'Return to the top — Link to the top of the page left out: an email has no page top.';
    const reset = await until(preview, ({ findings, content }) => findings?.includes(TOP)
      && !content?.includes('Stored elsewhere'));
    ok(reset.status !== BLOCKED && !reset.findings.includes('Image shown as its description'), JSON.stringify(reset));
    ok(!reset.content.includes('Return to the top'), reset.content);
    const source = await evaluate(`document.querySelector('[data-slot=agility-mail-source] pre').textContent`);
    ok(!source.includes('data:') && source.includes(`<img src="/media/start-shape.png" alt="${ALT}"`), source);
    await choose('tui', 'tui-preview-heading');
    await until(terminal, (content) => content.includes('Welcome') && !content.includes('Stored elsewhere'));
    await choose('web', 'canvas');
    deepEqual([(await preview()).surface, (await preview()).hidden], ['web', true]);
    equal(await evaluate(`document.getElementById('tui-preview').hidden`), true);

    const blocked = await api('/api/draft');
    const [first, second] = blocked.section.blocks;
    first.anchor = 'chapter';
    Object.assign(second, { type: 'heading', heading: 'Second heading', anchor: first.anchor });
    ok((await put(blocked)).rev);
    await send('Page.navigate', { url: server.url });
    await ready();
    await choose('email', 'mail-preview-heading');
    const conflict = 'Anchor "chapter" has multiple targets';
    equal((await until(preview, ({ findings }) => findings?.includes(conflict))).status, BLOCKED);
    equal(await evaluate(`document.querySelector('[data-slot=agility-mail-findings]').textContent`),
      'The differences from Web are listed above.');
    deepEqual(await evaluate('pageErrors'), []);
  });
