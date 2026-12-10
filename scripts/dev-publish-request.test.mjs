import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { freePort, openTab } from '../src/element/chrome-harness.mjs';
import { prove, startDevServer } from './dev.mjs';
import { findChrome, startChrome, stopOwnedChrome } from './lib/chrome.mjs';

const PUBLISH = 'ui-button[aria-label="Publish request"] [data-slot=button]';
const CHECK = '#check [data-slot=button]';

test('Check page unlocks Publish request for the saved revision only',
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
      window.note = document.querySelector('[data-slot=agility-bar] small');
      window.proofState = document.querySelector('#proof-state');
      window.proofSurfaces = document.querySelector('#proof-surfaces');
      await document.fonts.ready;
    })()`);

    const proofState = (state) => wait(`proofState.textContent === ${JSON.stringify(state)}`);
    const publishState = () => evaluate(`[
      publish.hasAttribute('data-disabled'), publish.getAttribute('aria-disabled'), publish.tabIndex, publish.title,
      document.getElementById(publish.getAttribute('aria-describedby')) === note, getComputedStyle(note).visibility,
    ]`);
    const canvasTop = () => evaluate(
      'editor.querySelector("[data-slot=agility-canvas]").getBoundingClientRect().top + scrollY',
    );
    const screenshot = async (name) => {
      const dir = process.env.AGILITY_EVIDENCE_DIR;
      if (!dir) return;
      await evaluate('new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))');
      const { data } = await send('Page.captureScreenshot', { format: 'png' });
      await writeFile(join(dir, name), Buffer.from(data, 'base64'));
    };

    const checkFirst = [true, 'true', -1, 'Run Check page first', true, 'visible'];
    assert.deepEqual(await publishState(), checkFirst);
    assert.equal(await evaluate('note.textContent'), 'Run Check page first');
    const { nodes } = await send('Accessibility.getFullAXTree');
    const publishAX = nodes.find((node) => node.role?.value === 'button' && node.name?.value === 'Publish request');
    assert.equal(publishAX?.description?.value, 'Run Check page first');
    await click(PUBLISH);
    await proofState('Unchecked');
    const top = await canvasTop();
    await screenshot('01-check-required.png');

    await click(CHECK);
    await proofState('Clean on Web');
    await wait("!document.querySelector('[data-slot=agility-surface-parity]').hasAttribute('aria-busy')");
    const [email, terminal] = await evaluate(`['email', 'tui']
      .map((surface) => document.getElementById('surface-parity-' + surface).textContent)`);
    assert.deepEqual([email, terminal], ['2 differences', '2 differences at 80 columns']);
    const advisory = `Email shows ${email} and Terminal shows ${terminal}. `
      + 'This doesn’t block publishing. See the Email and Terminal previews.';
    assert.equal(await evaluate("document.querySelector('#proof-summary').textContent"),
      'Layout holds at all 5 widths.');
    assert.doesNotMatch(await evaluate("document.querySelector('#proof-parity').textContent"), /parity/,
      'a clean proof never says "parity" next to the Email and Terminal differences');
    assert.equal(await evaluate('proofSurfaces.hidden'), false);
    assert.equal(await evaluate('proofSurfaces.textContent'), advisory);
    assert.deepEqual(await publishState(), [false, null, 0, '', false, 'hidden']);
    assert.equal(await canvasTop(), top);
    assert.equal(await evaluate('editor.proofBundle.rev === editor.rev'), true);
    await screenshot('02-clean-proof.png');
    await evaluate('publish.focus()');
    await key('Enter');
    await proofState('Ready to publish');
    assert.equal(await evaluate('document.activeElement === proofState'), true);
    assert.equal(await evaluate("document.querySelector('#proof-summary').textContent"),
      'Nothing has been sent. Publishing is done by the server.');
    assert.equal(await evaluate('proofSurfaces.hidden'), false);
    assert.equal(await evaluate("location.pathname === '/' && editor.rev === '1'"), true);
    await screenshot('03-ready-to-publish.png');

    await click('[data-block-id=h1]');
    await evaluate(`(() => {
      const fetchDraft = window.fetch;
      window.fetch = async (path, init) => {
        if (path !== '/api/draft' || init?.method !== 'PUT') return fetchDraft(path, init);
        window.fetch = fetchDraft;
        return Response.json({ error: 'Save failed' }, { status: 500 });
      };
      const level = document.querySelector('[data-slot=agility-block-inspector] [name=level]');
      level.value = '3';
      level.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
    await click('ui-button[aria-label=Apply] [data-slot=button]');
    await wait("editor.hasAttribute('draft-unsaved') && !editor.readOnly");
    assert.equal(await evaluate("document.querySelector('#check').hasAttribute('disabled')"), true);
    assert.deepEqual(await publishState(), [true, 'true', -1, 'Save the draft first', true, 'visible']);
    assert.equal(await evaluate('note.textContent'), 'Save the draft first');
    await screenshot('04-save-required.png');
    await click('#retry-save [data-slot=button]');
    await wait("editor.rev === '2' && !editor.readOnly");
    assert.equal(await evaluate('editor.proofBundle'), null);
    await proofState('Unchecked');
    assert.equal(await evaluate('proofSurfaces.hidden'), true);
    assert.deepEqual(await publishState(), checkFirst);
    await evaluate('scrollTo(0, 0)');
    await click(CHECK);
    await proofState('Blocked');
    assert.equal(await evaluate('proofSurfaces.hidden'), true);
    assert.deepEqual(await publishState(), [true, 'true', -1, 'Fix 1 warning first', true, 'visible']);
    assert.equal(await evaluate('note.textContent'), 'Fix 1 warning first');
    await screenshot('05-blocked-proof.png');
  });
