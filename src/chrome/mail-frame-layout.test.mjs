import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findChrome } from '../../scripts/lib/chrome.mjs';
import { openChrome } from './chrome-test.mjs';
import { FRAME_HEIGHT } from './mail-frame.js';

const skip = !findChrome() && 'no Chrome found (set CHROME)';
const sourceButton = '[aria-label="View HTML source"] [data-slot=button]';
const imagesButton = '[aria-label="Load images"] [data-slot=button]';
const openButton = 'ui-dialog-trigger button';
const closeButton = 'ui-dialog-close button';

test('Email preview keeps its controls usable across widths and sections', { skip, timeout: 60000 }, async (t) => {
  const { evaluate, click, send, listen } = await openChrome(t, ['button', 'segmented-control', 'dialog'], 1400);
  const emulate = (value) =>
    send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value }] });
  await emulate('light');
  await evaluate(`(async () => {
    const { createMailPreviewPanel } = await import('/src/chrome/mail-preview-panel.js');
    window.waitForEmail = async (condition, message) => {
      for (let frame = 0; frame < 180; frame++) {
        if (condition()) return;
        await new Promise((done) => requestAnimationFrame(done));
      }
      throw new Error(message);
    };
    await waitForEmail(() => ['ui-button', 'ui-segmented-control'].every((part) => customElements.get(part)),
      'The Email preview controls did not load');
    window.section = { id: 'news', type: 'section', blocks: [
      { id: 'map', type: 'figure', alt: 'Trail map', src: '/map.svg' },
    ] };
    window.panel = createMailPreviewPanel(document);
    document.querySelector('main').append(panel.element);
    window.q = (selector) => panel.element.querySelector(selector);
    window.source = q(${JSON.stringify(sourceButton)});
    panel.sync({ section });
  })()`);

  await t.test('keeps the source disclosure below the frame, drawn at 100 % where it fits', async () => {
    const cases = [
      ['desktop', 600, 375, 16], ['desktop', 600, 479.5, 21], ['desktop', 600, 599.75, 14],
      ['desktop', 600, 1440, 16], ['mobile', 375, 375, 21], ['mobile', 375, 1440, 14],
    ];
    for (const [mode, frameWidth, panelWidth, fontSize] of cases) {
      await evaluate(`Object.assign(document.querySelector('main').style, {
        width: '${panelWidth}px', fontSize: '${fontSize}px',
      })`);
      await click(`ui-segmented-control-item[value="${mode}"]`);
      const geometry = await evaluate(`(async () => {
        await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
        const stage = q('[data-slot=agility-mail-stage]').getBoundingClientRect();
        const frame = q('iframe').getBoundingClientRect();
        const button = source.getBoundingClientRect();
        return {
          hitsButton: source.contains(document.elementFromPoint(button.x + button.width / 2,
            button.y + button.height / 2)),
          stageHeight: stage.height, expectedHeight: stage.width * ${FRAME_HEIGHT} / ${frameWidth},
          frameBottom: frame.bottom, stageBottom: stage.bottom, buttonTop: button.top,
          scaled: q('iframe').style.transform !== '', frameWidth: frame.width,
        };
      })()`);
      const { hitsButton, stageHeight, expectedHeight, frameBottom, stageBottom, buttonTop } = geometry;
      // The email draws at its real width whenever it fits, and scales down whole only when it does not.
      assert.deepEqual([geometry.scaled, geometry.frameWidth === frameWidth], [panelWidth < frameWidth,
        panelWidth >= frameWidth], `${mode} at ${panelWidth}px`);
      assert.ok(hitsButton, `${mode} at ${panelWidth}px: ${JSON.stringify(geometry)}`);
      assert.ok(Math.abs(stageHeight - expectedHeight) < 0.05, JSON.stringify(geometry));
      assert.ok(Math.abs(frameBottom - stageBottom) < 0.05, JSON.stringify(geometry));
      assert.ok(stageBottom <= buttonTop, JSON.stringify(geometry));
    }
  });

  await t.test('keeps image permission within the selected section', async () => {
    const imageState = () => evaluate(`[q(${JSON.stringify(imagesButton)}).ariaPressed,
      q('iframe').srcdoc.includes("img-src 'none'")]`);
    await click(imagesButton, { checkHit: true });
    await evaluate('panel.sync({ section: { ...section } })');
    assert.deepEqual(await imageState(), ['true', false]);
    await evaluate("panel.sync({ section: { ...section, id: 'another-story' } })");
    assert.deepEqual(await imageState(), ['false', true]);
    await evaluate('panel.sync({ section })');
    assert.deepEqual(await imageState(), ['false', true]);
  });

  await t.test('Off draws a light email on a dark OS and On draws it dark', async () => {
    const sessions = new Map();
    const stop = listen(({ method, params }) => {
      if (method === 'Target.attachedToTarget') sessions.set(params.targetInfo.targetId, params.sessionId);
    });
    try {
      await send('Target.setAutoAttach', { autoAttach: true, flatten: true, waitForDebuggerOnStart: false });
      await emulate('dark');
      assert.equal(await evaluate("matchMedia('(prefers-color-scheme: dark)').matches"), true);
      const look = async () => {
        const { targetInfos } = await send('Target.getTargets');
        const isolated = targetInfos.find(({ type }) => type === 'iframe');
        const session = sessions.get(isolated?.targetId);
        const { frameTree } = await send('Page.getFrameTree', {}, session);
        const frameId = isolated ? frameTree.frame.id : frameTree.childFrames[0].frame.id;
        const { executionContextId } = await send('Page.createIsolatedWorld', { frameId }, session);
        const { result } = await send('Runtime.evaluate', { contextId: executionContextId, returnByValue: true,
          expression: `(() => {
            const root = document.documentElement;
            root.style.backgroundColor = 'Canvas';
            const channel = (value) => Number(value.match(/\\d+/)[0]);
            return [channel(getComputedStyle(root).backgroundColor), channel(getComputedStyle(document.body).color)];
          })()`,
        }, session);
        return result.value;
      };
      const [light, darkText] = await look();
      assert.ok(light > 220 && darkText < 50, `Off draws dark text on light paper: ${light}, ${darkText}`);
      await evaluate(`(() => {
        window.darkFrameLoaded = false;
        const frame = q('iframe');
        const loaded = () => {
          if (!frame.srcdoc.includes('content="dark"')) return;
          frame.removeEventListener('load', loaded);
          window.darkFrameLoaded = true;
        };
        frame.addEventListener('load', loaded);
      })()`);
      await click('ui-segmented-control-item[value=on]');
      await evaluate("waitForEmail(() => darkFrameLoaded, 'The dark Email frame did not load')");
      const [dark, lightText] = await look();
      assert.ok(dark < 60 && lightText > 215, `On draws light text on dark paper: ${dark}, ${lightText}`);
      assert.deepEqual(await evaluate(`(() => {
        const control = q('[aria-label="Dark-mode checks"]');
        const note = document.getElementById(control.getAttribute('aria-describedby'));
        return [note === control.nextElementSibling, note.hidden, note.textContent];
      })()`), [true, false, 'Shows how clients like Apple Mail draw a message without its own colors. ' +
        'Gmail and Outlook use their own color inversion.']);
    } finally {
      await emulate('light');
      await send('Target.setAutoAttach', { autoAttach: false, flatten: true, waitForDebuggerOnStart: false });
      stop();
    }
  });

  await t.test('opens the same email at its selected width, with horizontal scrolling inside the dialog', async () => {
    const snippet = '[data-slot=agility-mail-snippet]';
    const fullSizeFrame = '[data-slot=agility-mail-full-size] iframe';
    const openFullSize = async (checkHit = false) => {
      await click(openButton, { checkHit });
      await evaluate(`waitForEmail(() => q('${fullSizeFrame}'), 'The full-size Email frame did not appear')`);
    };
    await click(snippet, { checkHit: true });
    assert.equal(await evaluate('document.activeElement === panel.element'), false);
    await evaluate("document.querySelector('main').style.width = 'min(270px, 100%)'");
    await click('ui-segmented-control-item[value=desktop]');
    await click(imagesButton);
    for (const [width, frameWidth, mode] of [[1280, 600, 'desktop'], [375, 600, 'desktop'], [375, 375, 'mobile']]) {
      await send('Emulation.setDeviceMetricsOverride', { width, height: 820, deviceScaleFactor: 1, mobile: false });
      await click(`ui-segmented-control-item[value=${mode}]`);
      await openFullSize(true);
      const state = await evaluate(`(() => {
        const dialog = q('ui-dialog-content');
        const scroll = dialog.querySelector('[data-slot=agility-mail-full-size]');
        const full = q('${fullSizeFrame}'), inline = q('[data-slot=agility-mail-content] iframe');
        const page = document.documentElement;
        const note = dialog.querySelector('ui-dialog-description');
        const range = document.createRange();
        range.selectNodeContents(note);
        const lines = [...range.getClientRects()];
        const bounds = note.getBoundingClientRect();
        return { width: full.getBoundingClientRect().width, scaledInline: inline.getBoundingClientRect().width,
          scrolls: scroll.scrollWidth > scroll.clientWidth, fitsPage: page.scrollWidth === page.clientWidth,
          title: full.title, noteFits: lines.length > 0 && lines.every((r) => r.left >= bounds.left
            && r.right <= bounds.right),
          sameFrame: ['sandbox', 'referrerpolicy', 'srcdoc', 'title'].every(
            (name) => full.getAttribute(name) === inline.getAttribute(name)),
          imagesAndDark: !full.srcdoc.includes("img-src 'none'") && full.srcdoc.includes('content="dark"'),
          focus: dialog.contains(document.activeElement) };
      })()`);
      const { scaledInline, ...actual } = state;
      assert.ok(scaledInline < frameWidth);
      assert.deepEqual(actual, {
        width: frameWidth, scrolls: width === 375, fitsPage: true, sameFrame: true, imagesAndDark: true, focus: true,
        title: mode === 'mobile' ? 'Mobile email (375 px), dark' : 'Desktop email (600 px), dark', noteFits: true,
      });
      if (mode === 'mobile') await click(closeButton, { checkHit: true });
      else {
        for (const type of ['keyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, key: 'Escape' });
      }
      assert.deepEqual(await evaluate(`[q('ui-dialog').open, document.activeElement === q('${openButton}'),
        q('${fullSizeFrame}') === null]`), [false, true, true]);
    }
    await openFullSize();
    await evaluate("panel.sync({ section: { ...section, id: 'next' } })");
    assert.equal(await evaluate(`q('${fullSizeFrame}').srcdoc.includes("img-src 'none'")`),
      true, 'the replacement section starts with images blocked in the open dialog');
    await evaluate('panel.sync()');
    assert.deepEqual(await evaluate(`[q('ui-dialog').open, q('ui-dialog').hidden,
      q('${fullSizeFrame}') === null, document.activeElement === panel.element]`),
    [false, true, true, true]);
    await evaluate('panel.element.blur(); panel.sync({ section })');
    await click(snippet, { checkHit: true });
    assert.equal(await evaluate('document.activeElement === panel.element'), false);

    await evaluate(`(() => {
      const main = panel.element.parentElement;
      const heading = document.createElement('h2');
      Object.assign(heading, { id: 'mail-preview-heading', textContent: 'Email preview', tabIndex: -1 });
      main.prepend(heading);
      main.setAttribute('aria-labelledby', heading.id);
      panel.sync({ section });
    })()`);
    await openFullSize();
    await evaluate(`q('${fullSizeFrame}').focus(); panel.sync()`);
    assert.equal(await evaluate('document.activeElement.id'), 'mail-preview-heading');
  });
});
