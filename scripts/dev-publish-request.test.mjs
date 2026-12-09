import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { freePort, openTab } from '../src/element/chrome-harness.mjs';
import { prove, startDevServer } from './dev.mjs';
import { findChrome, startChrome, stopOwnedChrome } from './lib/chrome.mjs';

const PUBLISH = 'ui-button[aria-label="Publish request"] [data-slot=button]';
const CHECK = '#check [data-slot=button]';

test('Check page unlocks a focusable Publish request for the saved revision only',
  { skip: !findChrome(), timeout: 120000 }, async (t) => {
    const port = await freePort();
    const server = await startDevServer(0, (origin, draft) => prove(origin, draft, undefined, port));
    let pid, tab;
    t.after(async () => {
      try { await tab?.close(); } finally {
        try { await stopOwnedChrome(port, pid); } finally { await server.close(); }
      }
    });
    pid = await startChrome(port);
    tab = await openTab(port);
    const { evaluate, send, click, key } = tab;
    await send('Emulation.setDeviceMetricsOverride', {
      width: 1280, height: 1200, deviceScaleFactor: 1, mobile: false,
    });
    await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
    await send('Page.enable');
    await send('Page.addScriptToEvaluateOnNewDocument', { source: `
      window.waitFrames = async (condition, message) => {
        for (let frame = 0; frame < 420; frame++) {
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
    await evaluate(`(async () => {
      window.editor = document.querySelector('bp-agility');
      window.publish = document.querySelector(${JSON.stringify(PUBLISH)});
      window.proofState = document.querySelector('#proof-state');
      await document.fonts.ready;
    })()`);

    const proofState = (state) => wait(`proofState.textContent === ${JSON.stringify(state)}`);
    const publishState = () => evaluate(`[
      publish.hasAttribute('data-disabled'), publish.getAttribute('aria-disabled'), publish.tabIndex, publish.title,
      document.getElementById(publish.getAttribute('aria-describedby')).textContent,
    ]`);
    const screenshot = async (name) => {
      const dir = process.env.AGILITY_EVIDENCE_DIR;
      if (!dir) return;
      await evaluate('new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))');
      const { data } = await send('Page.captureScreenshot', { format: 'png' });
      await writeFile(join(dir, name), Buffer.from(data, 'base64'));
    };

    assert.deepEqual(await publishState(), [true, 'true', 0, 'Run Check page first', 'Run Check page first']);
    await evaluate('publish.focus()');
    assert.equal(await evaluate('document.activeElement === publish'), true);
    await key('Enter');
    await proofState('Unchecked');
    await screenshot('01-check-required.png');

    await click(CHECK);
    await proofState('Clean');
    assert.deepEqual(await publishState(), [false, null, 0, '', '']);
    assert.equal(await evaluate('editor.proofBundle.rev === editor.rev'), true);
    await screenshot('02-clean-proof.png');
    await evaluate('publish.focus()');
    await key('Enter');
    await proofState('Ready to publish');
    assert.equal(await evaluate('document.activeElement === proofState'), true);
    assert.equal(await evaluate("location.pathname === '/' && editor.rev === '1'"), true);
    await screenshot('03-ready-to-publish.png');

    await click('[data-block-id=h1]');
    await evaluate(`(() => {
      const level = document.querySelector('[data-slot=agility-block-inspector] [name=level]');
      level.value = '3';
      level.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
    await click('ui-button[aria-label=Apply] [data-slot=button]');
    await wait("editor.rev === '2' && !editor.readOnly");
    assert.equal(await evaluate('editor.proofBundle'), null);
    await proofState('Unchecked');
    assert.deepEqual(await publishState(), [true, 'true', 0, 'Run Check page first', 'Run Check page first']);
    await evaluate('scrollTo(0, 0)');
    await click(CHECK);
    await proofState('Blocked');
    assert.deepEqual(await publishState(), [true, 'true', 0, 'Fix 1 issue first', 'Fix 1 issue first']);
    await screenshot('04-blocked-proof.png');
  });
