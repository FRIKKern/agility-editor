import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { openTab } from '../test-support/details.mjs';
import { freePort, pressInView, pressWhenStill } from '../test-support/chrome-env.mjs';
import { NO_TRIES } from '../test-support/own-tries.mjs';
import { SHOW_RESULT } from '../test-support/show-result.mjs';
import { prove, startDevServer } from './dev.mjs';
import { findChrome, startTestChrome, stopOwnedChrome } from './lib/chrome.mjs';

const PUBLISH = 'ui-button[aria-label="Publish request"] [data-slot=button]';
const CHECK = '#check [data-slot=button]';
const NOTHING = 'Nothing to check yet: use Start again on the canvas for a page to write on.';
const STARTER = 'Clean on Web · Email: 1 difference from Web · Terminal: 1';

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
    pid = await startTestChrome(t, port);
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
      window.note = document.querySelector('[data-slot=agility-publish] small');
      window.proofState = document.querySelector('#proof-state');
      window.proofSurfaces = document.querySelector('#proof-surfaces');
      await document.fonts.ready;
    })()`);

    const proofState = (state) => wait(state instanceof RegExp ? `${state}.test(proofState.textContent)`
      : `proofState.textContent === ${JSON.stringify(state)}`);
    const publishState = () => evaluate(`[
      publish.hasAttribute('data-disabled'), publish.getAttribute('aria-disabled'), publish.tabIndex, publish.title,
      document.getElementById(publish.getAttribute('aria-describedby')) === note, getComputedStyle(note).visibility,
    ]`);
    const canvasTop = () => evaluate(
      'editor.querySelector("[data-slot=agility-canvas]").getBoundingClientRect().top + scrollY',
    );
    const screenshot = async (name, selector = undefined) => {
      const dir = process.env.AGILITY_EVIDENCE_DIR;
      if (!dir) return;
      if (selector) {
        await evaluate(`document.querySelector(${JSON.stringify(selector)}).scrollIntoView({ block: 'center' })`);
      }
      await evaluate('new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))');
      const { data } = await send('Page.captureScreenshot', { format: 'png' });
      await writeFile(join(dir, name), Buffer.from(data, 'base64'));
    };

    // A Tab stop while it waits: its reason is read there, and a press goes to what comes first.
    const checkFirst = [true, 'true', 0, 'Run Check page first', true, 'visible'];
    assert.deepEqual(await publishState(), checkFirst);
    assert.equal(await evaluate('note.textContent'), 'Run Check page first');
    const { nodes } = await send('Accessibility.getFullAXTree');
    const publishAX = nodes.find((node) => node.role?.value === 'button' && node.name?.value === 'Publish request');
    assert.equal(publishAX?.description?.value, 'Run Check page first');
    await click(PUBLISH);
    await proofState('Not checked yet');
    const top = await canvasTop();
    await screenshot('01-check-required.png');

    await click(CHECK);
    await proofState(STARTER);
    await wait("!document.querySelector('[data-slot=agility-surface-parity]').hasAttribute('aria-busy')");
    const [email, terminal] = await evaluate(`['email', 'tui']
      .map((surface) => document.getElementById('surface-parity-' + surface).textContent)`);
    // The summary beside the switch says what the headline says.
    assert.deepEqual([email, terminal], ['Email: 1 difference from Web', 'Terminal: 1']);
    const advisory = 'Email shows 1 difference and Terminal shows 1 difference at 80 characters.\n'
      + 'Email and Terminal differences don’t block publishing. See the Email and Terminal previews.';
    assert.equal(await evaluate("document.querySelector('#proof-summary').textContent"),
      'The live page matches the canvas at all 5 widths.');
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
    await wait("document.activeElement.id === 'proof-status'");
    assert.equal(await evaluate('proofState.textContent'), STARTER);
    assert.equal(await evaluate("document.querySelector('#proof-summary').textContent"),
      'The live page matches the canvas at all 5 widths.');
    assert.match(await evaluate("document.querySelector('#proof-next').textContent"),
      /^This version of the page passed Check page/);
    assert.equal(await evaluate('proofSurfaces.hidden'), false);
    assert.equal(await evaluate("location.pathname === '/' && editor.rev === '1'"), true);
    await screenshot('03-ready-to-publish.png');

    await pressInView(tab, '[data-block-id=h1]');
    await tab.closeText();
    await evaluate(NO_TRIES);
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
    await pressInView(tab, 'ui-button[aria-label=Apply] [data-slot=button]');
    await wait("editor.hasAttribute('draft-unsaved') && !editor.readOnly");
    assert.equal(await evaluate("document.querySelector('#check').hasAttribute('disabled')"), true);
    assert.deepEqual(await publishState(), [true, 'true', 0, 'Retry save first', true, 'visible']);
    assert.equal(await evaluate('note.textContent'), 'Retry save first');
    // Apply returns focus to the canvas, which can scroll the retry button above the window.
    await evaluate('scrollTo(0, 0)');
    await screenshot('04-save-required.png');
    await pressWhenStill(tab, '#retry-save [data-slot=button]');
    // The local edit already advanced editor.rev before the failed PUT.
    await wait("editor.rev === '2' && !editor.readOnly && !editor.hasAttribute('draft-unsaved')");
    const draftUrl = new URL('/api/draft', server.url);
    const draft = await fetch(draftUrl).then((response) => response.json());
    assert.equal(draft.rev, '2');
    assert.equal(draft.section.blocks[0].level, 3);
    assert.equal(await evaluate('editor.proofBundle'), null);
    await proofState('Not checked yet');
    assert.equal(await evaluate('proofSurfaces.hidden'), true);
    assert.deepEqual(await publishState(), checkFirst);
    await evaluate('scrollTo(0, 0)');
    await click(CHECK);
    await proofState('Blocked');
    // A blocked proof keeps the reader notes a clean one shows.
    assert.equal(await evaluate('proofSurfaces.hidden'), false);
    assert.deepEqual(await publishState(), [true, 'true', 0, 'Fix the issue in Proof first', true, 'visible']);
    assert.equal(await evaluate('note.textContent'), 'Fix the issue in Proof first');
    await screenshot('05-blocked-proof.png');

    const saveAndCheck = async (state) => {
      const res = await fetch(draftUrl, { method: 'PUT', body: JSON.stringify(draft) });
      assert.equal(res.status, 200);
      draft.rev = (await res.json()).rev;
      assert.equal((await send('Page.navigate', { url: server.url })).errorText, undefined);
      await wait(`document.querySelector('bp-agility')?.rev === ${JSON.stringify(draft.rev)}
        && !document.querySelector('bp-agility').readOnly`);
      await evaluate(`window.editor = document.querySelector('bp-agility');
        window.publish = document.querySelector(${JSON.stringify(PUBLISH)});
        window.proofState = document.querySelector('#proof-state');`);
      await click(CHECK);
      await proofState(state);
    };

    const [title, intro, image] = draft.section.blocks;
    Object.assign(title, { level: 1, binding: { field: 'title' } });
    draft.fields = [{ name: 'title', title: 'Page title', type: 'string' }];
    draft.section.blocks.push({ id: 'feature', type: 'heading', level: 2, heading: 'Feature title' });
    await saveAndCheck('Blocked');
    const warning = 'Page title has no value yet, so readers’ headings start at level 2. Give it a fallback.';
    assert.deepEqual(await evaluate('editor.proofBundle.outline'), [{ level: 2, text: 'Feature title' }]);
    assert.equal(await evaluate(`editor.proofBundle.laws.find(({ id }) => id === 'skipped-heading-level').status`),
      'fail');
    assert.ok((await evaluate("document.querySelector('#proof-warnings').textContent")).includes(warning));
    assert.equal(await evaluate("publish.getAttribute('aria-disabled')"), 'true');
    await screenshot('06-omitted-heading.png', '#proof-warnings');

    title.binding.fallback = 'Welcome';
    intro.binding = { field: 'intro', fallback: '' };
    delete image.src;
    await saveAndCheck(/^Clean on Web\b(?!.*, with gaps)/);
    assert.equal(await evaluate("document.querySelector('#proof-summary').textContent"),
      'The live page matches the canvas at all 5 widths. '
        + '2 blocks are left out until they are filled, so they weren’t measured.');
    assert.equal(await evaluate("publish.hasAttribute('aria-disabled')"), false);
    await screenshot('07-omitted-blocks.png', '#proof-summary');

    // No blocks: nothing is measured, so the check is never clean, and Publish request stays held and says why.
    draft.section.blocks = [];
    for (const frame of Object.values(draft.section.layout.frames)) frame.places = {};
    await saveAndCheck(NOTHING);
    await evaluate("window.note = document.querySelector('[data-slot=agility-publish] small')");
    assert.deepEqual(await publishState(), [true, 'true', 0, NOTHING, true, 'visible']);
    assert.equal(await evaluate('note.textContent'), 'No blocks yet. Use Start again below.', 'two lines, under it');
    assert.ok(await evaluate(SHOW_RESULT));
    await screenshot('08-no-blocks.png', '#proof-status');
  });
