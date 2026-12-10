import { deepEqual, equal, fail, match, ok } from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { freePort, openTab } from '../src/element/chrome-harness.mjs';
import { prove, startDevServer } from './dev.mjs';
import { findChrome, startTestChrome, stopOwnedChrome } from './lib/chrome.mjs';

const surface = (value) => `[data-slot=agility-surface-bar] ui-segmented-control-item[value=${value}]`;
const frame = '#tui-preview pre';
const binding = '[data-slot=agility-binding-panel]';
const creation = `${binding} [data-slot=agility-field-creation]`;

test('the toolbar stays put and reader previews show the authored blocks', { skip: !findChrome(), timeout: 60000 },
  async (t) => {
    const port = await freePort();
    const server = await startDevServer(0, (origin, draft) => prove(origin, draft, undefined, port));
    let pid, tab;
    t.after(async () => {
      try { await tab?.close(); } finally {
        try { await stopOwnedChrome(port, pid); } finally { await server.close(); }
      }
    });
    pid = await startTestChrome(t, port);
    tab = await openTab(port);
    const { evaluate, send, click } = tab;
    const viewport = (width) => send('Emulation.setDeviceMetricsOverride',
      { width, height: 1040, deviceScaleFactor: 1, mobile: false });
    const scheme = (value) => send('Emulation.setEmulatedMedia',
      { features: [{ name: 'prefers-color-scheme', value }] });
    const settle = (condition) => wait(evaluate, condition);
    const navigate = async (path, condition) => {
      const url = new URL(path, server.url).href;
      equal((await send('Page.navigate', { url })).errorText, undefined);
      await settle(`location.href === ${JSON.stringify(url)} && document.readyState === 'complete' && (${condition})`);
    };
    const saveShot = async (name, selector) => {
      const dir = process.env.AGILITY_EVIDENCE_DIR;
      if (!dir) return;
      const clip = await evaluate(`(async () => {
        const node = document.querySelector(${JSON.stringify(selector)});
        await document.fonts.ready;
        const { x, y, width, height } = node.getBoundingClientRect();
        return { x: x + scrollX, y: y + scrollY, width, height, scale: 1 };
      })()`);
      const { data } = await send('Page.captureScreenshot', { format: 'png', clip, captureBeyondViewport: true });
      await writeFile(join(dir, name), Buffer.from(data, 'base64'));
    };
    const ready = "document.querySelector('bp-agility')?.readOnly === false";
    await viewport(1280);
    await scheme('light');
    await navigate('/', ready);

    const summary = '[data-slot=agility-surface-parity]';
    await settle(`!document.querySelector('${summary}').hasAttribute('aria-busy')`);
    const positions = await evaluate(`(() => {
      const add = document.querySelector('.top nav [data-slot=popover-trigger]');
      const position = () => {
        const { x, y } = add.getBoundingClientRect();
        return [x, y];
      };
      const before = position();
      document.querySelector('#surface-parity-email').textContent = 'no differences found';
      document.querySelector('#surface-parity-tui').textContent = 'no differences found at 80 columns';
      return [before, position()];
    })()`);
    deepEqual(positions[1], positions[0]);
    await saveShot('08-stable-header.png', '.top');

    await click('[data-block-id=h1]');
    const visible = (selector) => evaluate(
      `document.querySelector(${JSON.stringify(`${binding} ${selector}`)}).getClientRects().length > 0`);
    equal(await visible('button[aria-label="Document field"]'), false);
    for (const label of ['Bind field', 'Unbind field', 'Create and bind field']) {
      equal(await visible(`ui-button[aria-label="${label}"] [data-slot=button]`), label.startsWith('Create'), label);
    }
    await saveShot('09-field-creation.png', '#field-binding');

    const data = await fetch(new URL('/api/draft', server.url)).then((response) => response.json());
    const section = structuredClone(data.section);
    const additions = [
      { id: 'join', type: 'button', text: 'Sign up', href: '/join' },
      { id: 'read', type: 'link', text: 'Read more', href: '/details' },
      { id: 'cards', type: 'cards', items: [{ title: 'One card', body: 'Details go here.' }] },
      { id: 'converted', type: 'cards', slots: { title: 'Updates', body: { text: 'Details' } } },
      { id: 'divider', type: 'divider' },
      { id: 'video', type: 'video' },
      { id: 'empty-words', type: 'paragraph' },
      { id: 'empty-list', type: 'list', items: [] },
    ];
    section.blocks.push(...additions);
    for (const { cols, places } of Object.values(section.layout.frames)) {
      const last = Math.max(...Object.values(places).map(({ area }) => area[2]));
      additions.forEach(({ id }, index) => { places[id] = { area: [last + index, 1, last + index + 1, cols + 1] }; });
    }
    const put = await fetch(new URL('/api/draft', server.url), {
      method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...data, section }),
    });
    ok(put.ok, await put.text());
    await navigate('/live', "!!document.querySelector('main[data-live]')");
    deepEqual(await evaluate(`[
      'join', 'read', 'cards', 'converted', 'divider', 'video', 'empty-words', 'empty-list',
    ].map((id) => {
      const node = document.querySelector('[data-block=' + id + ']');
      return node && [node.localName, node.textContent, node.getAttribute('href')];
    })`), [['a', 'Sign up', '/join'], ['a', 'Read more', '/details'], ['div', 'One cardDetails go here.', null],
      ['div', 'UpdatesDetails', null], ['hr', '', null], null, null, null]);
    await saveShot('10-live-converted-card.png', 'main[data-live]');
    // A divider is one solid rule on both pages, never the browser's inset line, which fades on a dark page.
    const rule = (selector) => evaluate(`(() => {
      const style = getComputedStyle(document.querySelector('${selector}'));
      return [style.borderTopStyle, style.borderTopWidth, style.borderBottomStyle];
    })()`);
    deepEqual(await rule('hr[data-block=divider]'), ['solid', '1px', 'none']);

    await navigate('/', ready);
    deepEqual(await rule('[data-block-id=divider] hr'), ['solid', '1px', 'none']);
    await click('#check [data-slot=button]');
    await settle(`['Clean on Web', 'Blocked'].includes(document.querySelector('#proof-state').textContent)`);
    const bundle = await evaluate("document.querySelector('bp-agility').proofBundle");
    equal(bundle.status, 'pass', JSON.stringify({ laws: bundle.laws.filter(({ status }) => status !== 'pass'),
      contrast: bundle.contrast.filter(({ ratio, min }) => ratio < min), diffs: bundle.diffs }));
    equal(await evaluate("document.querySelector('#proof-warnings').textContent"),
      "Video isn't shown on the live page yet.");
    equal(await evaluate("document.querySelector('#proof-summary').textContent"),
      "Layout holds at all 5 widths. 2 blocks are left out until they are filled, so they weren't measured.");
    await saveShot('14-check-video.png', '[aria-labelledby=proof-label]');

    await saveShot('11-converted-card-on-canvas.png', '[data-block-id=converted]');
    for (const id of ['converted', 'divider']) {
      await evaluate(`document.querySelector('bp-agility').select(['${id}'])`);
      equal(await evaluate(`document.querySelector('${creation}').getClientRects().length`), 0, id);
    }
    await evaluate("document.querySelector('bp-agility').select([])");
    await scheme('dark');
    await evaluate('scrollTo(0, 0)');
    await click(surface('tui'));
    await settle(`!!document.querySelector('${frame}')?.getClientRects().length`);
    const words = await evaluate(`document.querySelector('${frame}').textContent`);
    match(words, /Sign up[\s\S]*→ \/join[\s\S]*Read more[\s\S]*One card[\s\S]*Details go here\./);
    match(words, /Updates[\s\S]*Details/);
    // A long block name reads on the button as its type; the words stay in the row and in the button's name.
    const button = '#tui-preview [aria-label^="Show Paragraph “Start with a shape."] [data-slot=button]';
    await settle(`!!document.querySelector(${JSON.stringify(button)})`);
    deepEqual(await evaluate(`(() => {
      const slot = document.querySelector(${JSON.stringify(button)});
      return [slot.textContent, slot.parentElement.getAttribute('aria-label')];
    })()`), ['Show Paragraph',
      'Show Paragraph “Start with a shape. See how it fits on a wide…” on the Web canvas']);
    await evaluate(`document.querySelector('${frame}').scrollTop = document.querySelector('${frame}').scrollHeight`);
    await saveShot('12-terminal-converted-card.png', '#tui-preview');

    const restored = await fetch(new URL('/api/draft', server.url), {
      method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ section: data.section }),
    });
    ok(restored.ok, await restored.text());
    await viewport(375);
    await scheme('light');
    await navigate('/', ready);
    await click(surface('email'));
    const open = '#mail-preview ui-dialog-trigger button';
    await settle(`!!document.querySelector('${open}')?.getClientRects().length`);
    await evaluate(`(async () => {
      document.querySelector('${open}').scrollIntoView({ block: 'center' });
      for (let i = 0; i < 2; i++) await new Promise((done) => requestAnimationFrame(done));
    })()`);
    await click(open);
    await settle("!!document.querySelector('[data-slot=agility-mail-full-size] iframe')");
    await saveShot('13-email-dialog-375.png', '#mail-preview ui-dialog-content');
  });

async function wait(evaluate, condition) {
  const until = Date.now() + 8000;
  while (Date.now() < until) {
    if (await evaluate(condition).catch(() => false)) return;
    await setTimeout(40);
  }
  fail(`Timed out waiting for ${condition}`);
}
