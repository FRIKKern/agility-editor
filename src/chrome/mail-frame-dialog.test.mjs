import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findChrome } from '../../scripts/lib/chrome.mjs';
import { contrast } from '../../test-support/look-tab.mjs';
import { openFullSizeEmail } from '../../test-support/mail-frame.mjs';
import { openChrome } from './chrome-test.mjs';

const skip = !findChrome() && 'no Chrome found (set CHROME)';
const OPEN = 'ui-dialog-trigger button';
const CLOSE = 'ui-dialog-close button';
const SCROLL = '[data-slot=agility-mail-full-size]';
const FRAME = `${SCROLL} iframe`;

test('the full-size Email dialog is offered while the email is scaled, and Escape closes it from anywhere',
  { skip, timeout: 95000 }, async (t) => {
    const tab = await openChrome(t, ['button', 'segmented-control', 'dialog'], 900);
    const { evaluate, click, send } = tab;
    const scheme = (value) => send('Emulation.setEmulatedMedia',
      { features: [{ name: 'prefers-color-scheme', value }] });
    await scheme('light');
    await evaluate(`(async () => {
      const { createMailPreviewPanel } = await import('/src/chrome/mail-preview-panel.js');
      const panel = createMailPreviewPanel(document);
      const section = { id: 'news', type: 'section', blocks: [{ id: 'story', type: 'heading', text: 'Trail news' }] };
      document.querySelector('main').append(panel.element);
      document.body.append(Object.assign(document.createElement('div'), { style: 'height: 3000px' }));
      panel.sync({ section });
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
      && document.activeElement === document.querySelector('${selector}'), 'no focus').catch(() => {
        throw new Error('Focus should be on ${selector}, found ' + document.activeElement?.localName
          + ' (document.hasFocus: ' + document.hasFocus() + ')');
      })`);
    const dialogOpen = () => evaluate("document.querySelector('ui-dialog').open");
    const offered = (yes) => evaluate(`waitFrames(() => document.querySelector('${OPEN}').checkVisibility() === ${yes},
      'Open at 100% should be ${yes ? 'shown' : 'hidden'}')`);

    await t.test('Open at 100% is offered only while the page draws the email scaled down', async () => {
      // A wide page draws the 600 px email at 100 %: the dialog would show the same email again, smaller.
      await offered(false);
      assert.equal(await evaluate("document.querySelector('[data-slot=agility-mail-content] iframe').style.transform"),
        '');
      await evaluate("document.querySelector('main').style.width = '320px'");
      await offered(true);
    });

    await t.test('Tab goes between Close and the email region, which shows its ring and a 3:1 edge', async () => {
      await open();
      assert.equal(await evaluate("document.querySelector('ui-dialog-description').textContent.trim()"),
        'Press Esc to close.');
      for (const selector of [SCROLL, CLOSE]) {
        await press('Tab');
        await focused(selector);
      }
      for (const selector of [SCROLL, CLOSE]) {
        await press('Tab', 8);
        await focused(selector);
      }
      await press('Tab');
      await focused(SCROLL);
      for (const value of ['light', 'dark']) {
        await scheme(value);
        const [ring, ...colours] = await evaluate(`(() => {
          // Each colour as its sRGB channels, whatever space the tokens are written in.
          const channels = (colour) => {
            const paint = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
            paint.fillStyle = colour;
            paint.fillRect(0, 0, 1, 1);
            return [...paint.getImageData(0, 0, 1, 1).data].slice(0, 3).join(' ');
          };
          const region = document.querySelector('${SCROLL}');
          const style = getComputedStyle(region);
          return [region.matches(':focus-visible') && style.boxShadow !== 'none' && style.borderTopWidth === '1px',
            channels(style.borderTopColor), channels(getComputedStyle(region.parentElement).backgroundColor)];
        })()`);
        const edge = contrast(colours[0], colours[1]);
        assert.ok(ring, `${value}: the focused region shows its ring`);
        assert.ok(edge >= 3, `${value}: the region's edge is ${edge.toFixed(2)}:1`);
      }
      await scheme('light');
      await click(CLOSE);
    });

    await t.test('Escape closes from Close, the region and after a click in the email; the trigger is in view',
      async () => {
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

        // A press in the sandboxed email would keep every key there; focus goes back to the region instead.
        await open();
        const [x, y] = await evaluate(`(() => {
          const { x, y, width, height } = document.querySelector('${FRAME}').getBoundingClientRect();
          return [x + Math.min(width, 200) / 2, y + Math.min(height, 200) / 2];
        })()`);
        for (const type of ['mousePressed', 'mouseReleased']) {
          await send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
        }
        await focused(SCROLL);
        // The page behind scrolled away while the dialog was open: closing brings the trigger back, whole and on top.
        await evaluate('scrollTo(0, document.documentElement.scrollHeight)');
        await press('Escape');
        assert.equal(await dialogOpen(), false);
        await focused(OPEN);
        assert.equal(await evaluate(`waitFrames(() => {
          const button = document.querySelector('${OPEN}'), box = button.getBoundingClientRect();
          return box.top >= 0 && box.bottom <= innerHeight
            && button.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
        }, 'the trigger should be in view').then(() => true)`), true);
      });
  });
