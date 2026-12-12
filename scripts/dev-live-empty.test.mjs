import { deepEqual, equal, match, ok } from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { freePort, openTab } from '../src/element/chrome-harness.mjs';
import { NO_WORDS } from '../src/chrome/preview-region.js';
import { createM1Page } from '../src/model/m1-page.js';
import { prove, startDevServer } from './dev.mjs';
import { findChrome, startTestChrome, stopOwnedChrome } from './lib/chrome.mjs';

const COPY = 'This page has nothing to show yet.';
const NOTICE = 'Readers would see an empty page. Every block is left out.';
const TITLE = 'Field notes';
const NOTHING = 'Nothing to check yet: use Start again on the canvas to bring back the starting blocks.';

async function until(read) {
  const deadline = Date.now() + 30000;
  while (!(await read())) {
    ok(Date.now() < deadline, 'page did not reach the expected state');
    await setTimeout(50);
  }
}

test('an all-gaps draft has a reader fallback, a clean proof and an accessible Check note',
  { timeout: 180000, skip: !findChrome() }, async (t) => {
    const port = await freePort();
    const server = await startDevServer(0, (origin, draft) => prove(origin, draft, undefined, port));
    let pid, tab;
    t.after(async () => {
      try { await tab?.close(); }
      finally {
        try { await stopOwnedChrome(port, pid); }
        finally { await server.close(); }
      }
    });
    pid = await startTestChrome(t, port);
    tab = await openTab(port);
    const { click, evaluate, send } = tab;
    const open = async (pathname, ready) => {
      const url = new URL(pathname, server.url).href;
      equal((await send('Page.navigate', { url })).errorText, undefined);
      await until(() => evaluate(`location.href === ${JSON.stringify(url)} && document.readyState === 'complete'
        && (${ready})`).catch(() => false));
    };
    const evidence = process.env.AGILITY_EMPTY_EVIDENCE;
    const shot = async (name) => {
      if (!evidence) return;
      await evaluate('new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))');
      const { data } = await send('Page.captureScreenshot', { format: 'png' });
      await writeFile(join(evidence, `${name}.png`), Buffer.from(data, 'base64'));
    };
    const metrics = (width) => send('Emulation.setDeviceMetricsOverride', {
      width, height: 900, deviceScaleFactor: 1, mobile: false,
    });
    const scheme = (value) => send('Emulation.setEmulatedMedia', {
      features: [{ name: 'prefers-color-scheme', value }],
    });
    const editorReady = "document.querySelector('bp-agility')?.readOnly === false"
      + " && !document.querySelector('#check').hasAttribute('disabled')";
    const check = async (state = /^Clean on Web\b(?!.*, with gaps)/) => {
      const button = '#check [data-slot=button]';
      await evaluate(`document.querySelector('${button}').scrollIntoView({ block: 'center' })`);
      await click(button);
      await until(() => evaluate(`/^(Clean on Web\\b|Blocked$|Nothing to check)/
        .test(document.querySelector('#proof-state').textContent)`));
      match(await evaluate("document.querySelector('#proof-state').textContent"), state,
        await evaluate("document.querySelector('#proof-summary').textContent"));
    };

    await metrics(1280);
    await scheme('light');
    await open('/live', "!!document.querySelector('main h1')");
    equal(await evaluate("document.querySelector('main h1').textContent"), 'Welcome');
    equal(await evaluate("document.querySelector('[data-live-empty]')"), null);
    await shot('normal-live-1280-light');
    await open('/', editorReady);
    await check();
    equal(await evaluate("document.querySelector('#proof-empty').hidden"), true);

    const section = createM1Page();
    section.title = TITLE;
    section.blocks.pop();
    for (const frame of Object.values(section.layout.frames)) delete frame.places.a1;
    section.blocks[0].binding = { field: 'headline' };
    section.blocks[1].text = '  ';
    delete section.blocks[2].src;
    const fields = [{ name: 'headline', title: 'Headline', type: 'text' }];
    const saved = await fetch(new URL('/api/draft', server.url), {
      method: 'PUT', body: JSON.stringify({ section, fields }),
    });
    equal(saved.status, 200, 'the draft saves');

    for (const width of [390, 1280]) {
      await metrics(width);
      for (const theme of ['light', 'dark']) {
        await scheme(theme);
        await open('/live', "!!document.querySelector('[data-live-empty]')");
        deepEqual(await evaluate("[...document.querySelectorAll('main h1, main p')].map((el) => el.textContent)"),
          [TITLE, COPY]);
        equal(await evaluate('document.documentElement.scrollWidth === innerWidth'), true);
        await shot(`empty-live-${width}-${theme}`);
      }

      await scheme('light');
      await open('/', editorReady);
      await check(/^Clean on Web\b.*, with gaps/);
      equal(await evaluate("document.querySelector('#proof-empty').textContent"), NOTICE);
      equal(await evaluate("document.querySelector('bp-agility').isProofClean()"), true, 'the draft can publish');

      // Check page moved focus to the result, read by focus with the region quiet; Tab away and back reads it live.
      deepEqual(await evaluate("[document.activeElement.id, document.activeElement.getAttribute('aria-live')]"),
        ['proof-status', 'off']);
      for (const modifiers of [8, 0]) {
        const tabKey = { key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9, modifiers };
        await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...tabKey });
        await send('Input.dispatchKeyEvent', { type: 'keyUp', ...tabKey });
      }
      for (let step = 0; step < 50; step++) {
        if (await evaluate("document.activeElement.id === 'proof-status'")) break;
        const tabKey = { key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 };
        await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...tabKey });
        await send('Input.dispatchKeyEvent', { type: 'keyUp', ...tabKey });
      }
      equal(await evaluate('document.activeElement.id'), 'proof-status');
      const { nodes } = await send('Accessibility.getFullAXTree');
      let status = nodes.find(({ name, role }) => name?.value === NOTICE && role?.value === 'StaticText');
      ok(status, 'the note is exposed to assistive technology');
      while (status && status.role?.value !== 'status') {
        status = nodes.find(({ nodeId }) => nodeId === status.parentId);
      }
      const properties = new Map(status?.properties?.map(({ name, value }) => [name, value.value]));
      deepEqual([properties.get('live'), properties.get('atomic')], ['polite', true]);

      await evaluate("document.querySelector('#proof-empty').scrollIntoView({ block: 'center' })");
      await shot(`empty-check-${width}-light`);
      await scheme('dark');
      await shot(`empty-check-${width}-dark`);
    }

    await scheme('light');
    for (const [surface, region] of [['email', 'mail-preview'], ['tui', 'tui-preview']]) {
      const item = `[data-slot=agility-surface-bar] ui-segmented-control-item[value=${surface}]`;
      await evaluate(`document.querySelector('${item}').scrollIntoView({ block: 'center' })`);
      await click(item);
      await until(() => evaluate(`document.querySelector('#${region} > [role=status]').textContent`)
        .then((text) => text === NO_WORDS));
      equal(await evaluate(`document.querySelector('#${region} > h3').textContent`), TITLE);
      await shot(`empty-${surface}-1280-light`);
    }

    // No blocks at all: nothing is measured, so it is not clean, and Publish request is held and says why.
    section.blocks = [];
    for (const frame of Object.values(section.layout.frames)) frame.places = {};
    const none = await fetch(new URL('/api/draft', server.url), {
      method: 'PUT', body: JSON.stringify({ section, fields }),
    });
    equal(none.status, 200, 'the empty draft saves');
    await metrics(390);
    await open('/', editorReady);
    const publish = 'ui-button[aria-label="Publish request"] [data-slot=button]';
    const held = `[document.querySelector('${publish}').getAttribute('aria-disabled'),
      document.querySelector('${publish}').title]`;
    deepEqual(await evaluate(held), ['true', NOTHING], 'before a check');
    await check(new RegExp(`^${NOTHING}$`));
    deepEqual(await evaluate(held), ['true', NOTHING], 'after it');
    equal(await evaluate("document.querySelector('bp-agility').isProofClean()"), false);
    equal(await evaluate("document.querySelector('#proof-empty').hidden"), true, 'no "every block" of no blocks');
    equal(await evaluate('document.activeElement.id'), 'proof-status', 'focus lands on the line');
    equal(await evaluate('document.documentElement.scrollWidth === innerWidth'), true);
    for (const theme of ['light', 'dark']) {
      await scheme(theme);
      await shot(`no-blocks-check-390-${theme}`);
    }
  });
