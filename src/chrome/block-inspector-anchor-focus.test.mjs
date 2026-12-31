import { deepEqual, equal } from 'node:assert/strict';
import { test } from 'node:test';
import { findChrome } from '../../scripts/lib/chrome.mjs';
import { openChrome } from './chrome-test.mjs';

test('keyboard focus in the BarkUI heading picker', { skip: !findChrome() }, async (t) => {
  const { evaluate, send } = await openChrome(t, ['button', 'select', 'text-field', 'textarea', 'segmented-control']);
  await evaluate(`(async () => {
    const { createBlockInspector } = await import('/src/chrome/block-inspector.js');
    await Promise.all(['ui-button', 'ui-select', 'ui-field', 'ui-input', 'ui-textarea'].map(
      part => customElements.whenDefined(part)));
    window.paint = async () => {
      await new Promise(requestAnimationFrame);
      await new Promise(requestAnimationFrame);
    };
    window.mountAction = async () => {
      const block = { id: 'a', type: 'action', label: 'Start', href: '#top' };
      const heading = { id: 'h', type: 'heading', heading: 'Title', anchor: 'top' };
      window.patches = [];
      const { panel, sync } = createBlockInspector(document, {
        linkPage: () => ({ sectionId: 'page', blocks: [heading, block] }),
        onPatch: patch => patches.push(patch),
      });
      document.querySelector('main').replaceChildren(panel);
      window.picker = panel.querySelector('ui-select[aria-label="Link to a heading"]');
      window.trigger = picker.querySelector('[data-slot=select-trigger]');
      window.urlBox = panel.querySelector('textarea[name=href]');
      window.linkText = panel.querySelector('input[name=label]');
      window.showTitle = async (words, readOnly = false) => {
        heading.heading = words;
        sync({ block, readOnly });
        await paint();
      };
      await showTitle('Title');
      urlBox.focus();
    };
  })()`);
  const key = async (key, windowsVirtualKeyCode) => {
    for (const type of ['rawKeyDown', 'keyUp']) {
      await send('Input.dispatchKeyEvent', { type, key, code: key, windowsVirtualKeyCode });
    }
  };
  const state = () => evaluate(`[picker.hasAttribute('disabled'), trigger.getAttribute('aria-expanded') === 'true',
    picker.value || null, urlBox.value, patches]`);
  const ready = [false, false, 'top', '#top', []];
  const empty = [true, false, null, '#top', []];
  const tabToPicker = async () => {
    await evaluate('mountAction()');
    equal(await evaluate('document.activeElement === urlBox'), true);
    await key('Tab', 9);
    equal(await evaluate('document.activeElement === trigger'), true);
    deepEqual(await state(), ready);
  };

  for (const open of [false, true]) {
    await t.test(`the ${open ? 'open' : 'closed'} picker hands focus to Link URL when its last heading goes`,
      async () => {
        await tabToPicker();
        if (open) {
          await key('ArrowDown', 40);
          await evaluate('paint()');
          equal(await evaluate(`document.activeElement.matches('[data-slot=select-item][value=top]')`), true);
          equal(await evaluate(`trigger.getAttribute('aria-expanded')`), 'true');
        }
        await evaluate("showTitle('')");
        equal(await evaluate('document.activeElement === urlBox'), true);
        deepEqual(await state(), empty);
        await evaluate("showTitle('Back')");
        equal(await evaluate('document.activeElement === urlBox'), true);
        deepEqual(await state(), ready);
      });
  }

  await t.test('a temporary lock gives focus back to the picker', async () => {
    await tabToPicker();
    await evaluate("showTitle('Title', true)");
    equal(await evaluate('document.activeElement === urlBox'), false);
    deepEqual(await state(), [true, false, 'top', '#top', []]);
    await evaluate("showTitle('Title')");
    equal(await evaluate('document.activeElement === trigger'), true);
    deepEqual(await state(), ready);
  });

  const emptyDuringLock = async () => {
    await tabToPicker();
    await evaluate("showTitle('Title', true)");
    deepEqual(await state(), [true, false, 'top', '#top', []]);
    await evaluate("showTitle('', true)");
    deepEqual(await state(), empty);
    equal(await evaluate('urlBox.readOnly && document.activeElement === document.body'), true);
  };

  await t.test('unlocking an empty picker gives its lost focus to Link URL just once', async () => {
    await emptyDuringLock();
    await evaluate("showTitle('')");
    equal(await evaluate('!urlBox.readOnly && document.activeElement === urlBox'), true);
    deepEqual(await state(), empty);
    await evaluate('urlBox.blur()');
    await evaluate("showTitle('Back')");
    equal(await evaluate('document.activeElement === document.body'), true);
    deepEqual(await state(), ready);
  });

  await t.test('unlocking an empty picker respects a move to Link text during the lock', async () => {
    await emptyDuringLock();
    await evaluate('linkText.focus()');
    equal(await evaluate('linkText.readOnly && document.activeElement === linkText'), true);
    await evaluate("showTitle('')");
    equal(await evaluate('!linkText.readOnly && document.activeElement === linkText'), true);
    deepEqual(await state(), empty);
    await evaluate("showTitle('Back')");
    equal(await evaluate('document.activeElement === linkText'), true);
    deepEqual(await state(), ready);
  });

  await t.test('focus stays in Link text as the picker empties and fills again', async () => {
    await tabToPicker();
    await evaluate('linkText.focus()');
    equal(await evaluate('document.activeElement === linkText'), true);
    await evaluate("showTitle('')");
    equal(await evaluate('document.activeElement === linkText'), true);
    deepEqual(await state(), empty);
    await evaluate("showTitle('Back')");
    equal(await evaluate('document.activeElement === linkText'), true);
    deepEqual(await state(), ready);
  });
});
