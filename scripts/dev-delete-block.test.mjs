import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { openTab } from '../test-support/details.mjs';
import { freePort } from '../test-support/chrome-env.mjs';
import { startDevServer } from './dev.mjs';
import { findChrome, startTestChrome, stopOwnedChrome } from './lib/chrome.mjs';

const BLOCK = (id) => `bp-agility [data-block-id=${id}]`;
const DELETE = 'ui-button[aria-label="Delete block"] [data-slot=button]';
const HEADING = '[data-slot=agility-block-inspector] [name=heading]';

test('standalone deletion by key and button preserves the only block and Undo restores the exact block and places',
  { skip: !findChrome(), timeout: 60000 }, async (t) => {
    const server = await startDevServer(0);
    const port = await freePort();
    let pid, tab;
    t.after(async () => {
      try { await tab?.close(); } finally {
        try { await stopOwnedChrome(port, pid); } finally { await server.close(); }
      }
    });
    pid = await startTestChrome(t, port);
    tab = await openTab(port);
    const { evaluate, send, click, key } = tab;
    await send('Emulation.setDeviceMetricsOverride', {
      width: 1280, height: 1360, deviceScaleFactor: 1, mobile: false,
    });
    await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
    await send('Page.enable');
    await send('Page.addScriptToEvaluateOnNewDocument', { source: `
      window.waitFrames = async (condition, message) => {
        for (let frame = 0; frame < 180; frame++) {
          if (condition()) return;
          await new Promise((done) => requestAnimationFrame(done));
        }
        throw new Error(message);
      };
    ` });
    assert.equal((await send('Page.navigate', { url: server.url })).errorText, undefined);
    const wait = (condition) => evaluate(`waitFrames(() => ${condition}, ${JSON.stringify(condition)})`);
    await wait("document.readyState === 'complete' && !!customElements.get('ui-button') "
      + "&& document.querySelector('bp-agility')?.readOnly === false");
    await evaluate(`window.editor = document.querySelector('bp-agility'); document.fonts.ready`);
    const settled = (rev) => wait(`!editor.readOnly && editor.rev === '${rev}'`);
    const draft = () => fetch(new URL('/api/draft', server.url)).then((res) => res.json());
    const { section } = await draft();
    const focus = () => evaluate('document.activeElement.dataset.blockId');
    const status = () => evaluate("document.querySelector('[data-slot=agility-status]')?.textContent");
    const said = () => evaluate("document.querySelector('[data-slot=agility-key-note]').textContent");
    const clickInView = async (selector) => {
      await evaluate(`document.querySelector(${JSON.stringify(selector)}).scrollIntoView({ block: 'nearest' })`);
      await click(selector);
      if (selector.startsWith('bp-agility [data-block-id=')) await tab.closeText();
    };
    const undo = async () => {
      const shortcut = { key: 'z', code: 'KeyZ', modifiers: 2 }; // Ctrl+Z
      await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...shortcut });
      await send('Input.dispatchKeyEvent', { type: 'keyUp', ...shortcut });
    };
    const screenshot = async (name) => {
      const dir = process.env.AGILITY_EVIDENCE_DIR;
      if (!dir) return;
      const { data } = await send('Page.captureScreenshot', { format: 'png' });
      await writeFile(join(dir, name), Buffer.from(data, 'base64'));
    };

    await clickInView(BLOCK('h1'));
    assert.equal(await focus(), 'h1');

    // Delete in the inspector and Backspace in the inline editor stay text-editing keys.
    await evaluate(`document.querySelector(${JSON.stringify(HEADING)}).focus()`);
    await key('Delete');
    assert.equal((await draft()).rev, '1');
    await clickInView(BLOCK('h1'));
    await key('Enter');
    await wait("document.activeElement.dataset.slot === 'agility-text'");
    await key('Backspace');
    assert.equal(await evaluate('editor.section.blocks[0].id'), 'h1');
    await key('Escape');
    assert.equal(await focus(), 'h1');

    await evaluate(`(() => {
      const editable = document.createElement('div');
      editable.contentEditable = 'true';
      editable.textContent = 'Draft';
      document.activeElement.append(editable);
      editable.focus();
    })()`);
    await key('Delete');
    assert.equal(await evaluate('editor.section.blocks[0].id'), 'h1');
    await evaluate("document.activeElement.remove(); editor.focusBlock('h1')");

    await evaluate(`document.querySelector(${JSON.stringify(DELETE)}).scrollIntoView({ block: 'nearest' })`);
    await screenshot('01-delete-block.png');
    await clickInView(DELETE);
    await settled(2);
    assert.equal(await focus(), 'p1');
    assert.equal(await said(), 'Deleted Heading “Welcome”. Undo takes it back.');
    assert.deepEqual((await draft()).section.blocks, section.blocks.slice(1));
    await screenshot('02-focus-follows-delete.png');

    await undo();
    await settled(3);
    assert.deepEqual((await draft()).section, section);
    assert.equal(await evaluate("document.querySelector('ui-button[aria-label=Undo]').hasAttribute('disabled')"), true);
    await screenshot('03-undo-restores-block.png');

    await clickInView(BLOCK('a1'));
    await key('Backspace');
    assert.equal(await focus(), 'a1');
    assert.match(await evaluate("document.querySelector('[data-slot=agility-key-note]').textContent"), /kept.*Delete/);
    assert.deepEqual(await evaluate('editor.section'), section);
    await key('Delete');
    await settled(4);
    assert.equal(await focus(), 'img', 'deleting the last block focuses the previous one');
    assert.deepEqual((await draft()).section.blocks, section.blocks.slice(0, -1));
    await undo();
    await settled(5);
    assert.deepEqual((await draft()).section, section);

    await clickInView(BLOCK('p1'));
    await key('Delete');
    await settled(6);
    assert.equal(await focus(), 'img');
    assert.match(await said(), /^Deleted Paragraph “.+”\. Undo takes it back\.$/);
    await undo();
    await settled(7);
    assert.deepEqual((await draft()).section, section);

    for (const [id, rev] of [['a1', 8], ['img', 9], ['p1', 10]]) {
      await evaluate(`editor.focusBlock(${JSON.stringify(id)})`);
      await key('Delete');
      await settled(rev);
    }
    const refusal = "This is the page's only block. Add another block before deleting it.";
    await key('Backspace');
    assert.equal(await status(), refusal);
    assert.equal(await focus(), 'h1');
    const control = JSON.stringify(DELETE);
    assert.deepEqual(await evaluate(`(() => {
      const button = document.querySelector(${control});
      button.focus();
      return [document.activeElement === button, button.tabIndex, button.getAttribute('aria-disabled'),
        document.getElementById(button.getAttribute('aria-describedby')).textContent];
    })()`), [true, 0, 'true', refusal]);
    await key('Enter');
    const kept = await draft();
    assert.equal(kept.rev, '10');
    assert.deepEqual(kept.section.blocks, section.blocks.slice(0, 1));
    await screenshot('04-only-block.png');
  });
