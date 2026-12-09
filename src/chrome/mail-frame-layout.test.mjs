import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findChrome } from '../../scripts/lib/chrome.mjs';
import { openChrome } from './chrome-test.mjs';
import { FRAME_HEIGHT } from './mail-frame.js';

const skip = !findChrome() && 'no Chrome found (set CHROME)';
const sourceButton = '[aria-label="View HTML source"] [data-slot=button]';
const imagesButton = '[aria-label="Load images"] [data-slot=button]';

test('Email preview keeps its controls usable across widths and sections', { skip }, async (t) => {
  const { evaluate, click } = await openChrome(t, ['button', 'segmented-control'], 1400);
  await evaluate(`(async () => {
    const { createMailPreviewPanel } = await import('/src/chrome/mail-preview-panel.js');
    await Promise.all(['ui-button', 'ui-segmented-control'].map((part) => customElements.whenDefined(part)));
    window.section = { id: 'news', type: 'section', blocks: [
      { id: 'map', type: 'figure', alt: 'Trail map', src: '/map.svg' },
    ] };
    window.panel = createMailPreviewPanel(document);
    document.querySelector('main').append(panel.element);
    window.q = (selector) => panel.element.querySelector(selector);
    window.source = q(${JSON.stringify(sourceButton)});
    panel.sync({ section });
  })()`);

  await t.test('keeps the source disclosure below the scaled frame', async () => {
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
        };
      })()`);
      const { hitsButton, stageHeight, expectedHeight, frameBottom, stageBottom, buttonTop } = geometry;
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
});
