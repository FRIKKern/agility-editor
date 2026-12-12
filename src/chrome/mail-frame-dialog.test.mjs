import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findChrome } from '../../scripts/lib/chrome.mjs';
import { openFullSizeEmail } from '../../test-support/mail-frame.mjs';
import { openChrome } from './chrome-test.mjs';

const skip = !findChrome() && 'no Chrome found (set CHROME)';
const OPEN = 'ui-dialog-trigger button';
const CLOSE = 'ui-dialog-close button';
const SCROLL = '[data-slot=agility-mail-full-size]';
const FRAME = `${SCROLL} iframe`;

test('the full-size Email dialog wraps Tab and explains where Escape works', { skip, timeout: 95000 }, async (t) => {
  const tab = await openChrome(t, ['button', 'segmented-control', 'dialog'], 900);
  const { evaluate, click, send } = tab;
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
  await evaluate(`(async () => {
    const { createMailPreviewPanel } = await import('/src/chrome/mail-preview-panel.js');
    const panel = createMailPreviewPanel(document);
    const section = { id: 'news', type: 'section', blocks: [{ id: 'story', type: 'heading', text: 'Trail news' }] };
    document.querySelector('main').append(panel.element);
    window.showEmail = (links = []) => panel.sync({ section: { ...section, blocks: [...section.blocks, ...links] } });
    showEmail();
    window.waitFrames = async (condition, message) => {
      for (let i = 0; i < 180; i++) {
        if (condition()) return;
        await new Promise((done) => requestAnimationFrame(done));
      }
      throw new Error(message);
    };
    await waitFrames(() => ['ui-button', 'ui-dialog'].every((part) => customElements.get(part)),
      'Email dialog controls did not load');
  })()`);

  const open = async () => {
    await evaluate(`(() => {
      window.fullEmailLoaded = false;
      document.addEventListener('load', function loaded(event) {
        if (!event.target.matches?.('${FRAME}')) return;
        document.removeEventListener('load', loaded, true);
        window.fullEmailLoaded = true;
      }, true);
    })()`);
    await openFullSizeEmail(tab);
    await evaluate("waitFrames(() => fullEmailLoaded, 'The full-size sandboxed Email frame did not load')");
    await focused(CLOSE);
  };
  const press = async (key, modifiers = 0) => {
    for (const type of ['rawKeyDown', 'keyUp']) {
      await send('Input.dispatchKeyEvent', { type, key, code: key, modifiers });
    }
  };
  const focused = (selector) => evaluate(`waitFrames(() => document.hasFocus()
    && document.activeElement === document.querySelector('${selector}'), 'Focus should be on ${selector}').catch(() => {
      throw new Error('Focus should be on ${selector}, found ' + document.activeElement?.localName
        + ' (document.hasFocus: ' + document.hasFocus() + ')');
    })`);
  const dialogOpen = () => evaluate("document.querySelector('ui-dialog').open");

  await t.test('Tab and Shift+Tab wrap through Close, the scroll region and the sandboxed frame', async () => {
    await open();
    assert.equal(await evaluate("document.querySelector('ui-dialog-description').textContent.trim()"),
      'Press Esc to close, or Tab out of the email to reach Close.');
    for (const selector of [SCROLL, FRAME, CLOSE]) {
      await press('Tab');
      await focused(selector);
    }
    for (const selector of [FRAME, SCROLL, CLOSE]) {
      await press('Tab', 8);
      await focused(selector);
    }
    await click(CLOSE);
  });

  await t.test('Escape closes from Close or the scroll region, and Tab reaches Close from the email', async () => {
    await open();
    await press('Escape');
    assert.equal(await dialogOpen(), false);
    await focused(OPEN);

    await open();
    await press('Tab');
    await focused(SCROLL);
    await press('Escape');
    assert.equal(await dialogOpen(), false);
    await focused(OPEN);

    await evaluate(`showEmail([{ id: 'guide', type: 'action', label: 'Guide', href: '#guide', anchor: 'guide' }])`);
    await open();
    await press('Tab');
    await press('Tab');
    await focused(FRAME);
    await press('Tab');
    await focused(FRAME); // The message's link is a keyboard stop inside the sandbox.
    await press('Escape');
    assert.equal(await dialogOpen(), true);
    await focused(FRAME);
    await press('Tab');
    await focused(CLOSE);
    await press('Escape');
    assert.equal(await dialogOpen(), false);
    await focused(OPEN);
  });
});
