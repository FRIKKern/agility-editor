// A11Y-1. Check the preview's actual markup and keyboard focus in a readable copy of its srcdoc.
// The editor walk measures the scaled sandbox pixels separately. Exported mail gets no preview styles.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findChrome } from '../../scripts/lib/chrome.mjs';
import { contrast } from '../../test-support/look-tab.mjs';
import { renderMailHtml } from '../ops/mail-render.js';
import { openChrome } from './chrome-test.mjs';
import { mailFrameDoc } from './mail-frame.js';

const html = renderMailHtml([
  { id: 'lead', type: 'action', content: {
    tone: 'lead', label: 'Read the full issue', href: 'https://example.com/letter',
  } },
  { id: 'more', type: 'action', content: { label: 'Read more', href: 'https://example.com/more' } },
]);

test('preview link rings use the inverted text colour inside the fill without changing mail output', () => {
  assert.doesNotMatch(html, /outline/);
  for (const dark of [false, true]) {
    const doc = mailFrameDoc(html, { dark });
    assert.equal(doc.split('outline-color: Canvas; outline-width: 3px; outline-offset: -4px;').length - 1, 2);
    assert.doesNotMatch(doc, /outline-style:|outline:/, 'leave visibility to :focus-visible');
  }
});

test('a plain form link gets an outside ring in the preview only', () => {
  const form = renderMailHtml([{ id: 'q', type: 'form', content: { href: 'https://example.com/form' } }]);
  assert.doesNotMatch(form, /outline/);
  assert.match(mailFrameDoc(form), /outline-color: CanvasText; outline-width: 3px; outline-offset: 2px;/);
});

test('the mail output has no outline, and the preview leaves link rings to :focus-visible', () => {
  assert.doesNotMatch(html, /outline/);
  for (const dark of [false, true]) {
    const doc = mailFrameDoc(html, { dark });
    assert.doesNotMatch(doc, /outline-style:|outline:/, 'leave visibility to :focus-visible');
  }
});

test('Tab shows a mail link ring contrasting with both link and cell in light and dark', {
  skip: !findChrome() && 'no Chrome found (set CHROME)', timeout: 60000,
}, async (t) => {
  const { evaluate, send } = await openChrome(t, ['button']);
  await send('Emulation.setFocusEmulationEnabled', { enabled: true });
  for (const dark of [false, true]) {
    await evaluate(`(async () => {
      const { createChromeButton } = await import('/src/chrome/button.js');
      await customElements.whenDefined('ui-button');
      const start = createChromeButton(document, 'Before preview', () => {});
      start.setDisabled(false);
      const frame = document.createElement('iframe');
      const loaded = new Promise(done => frame.addEventListener('load', () => done(), { once: true }));
      frame.srcdoc = ${JSON.stringify(mailFrameDoc(html, { dark }))};
      document.querySelector('main').replaceChildren(start.host, frame);
      await loaded;
      start.slot.focus();
      if (document.activeElement !== start.slot) throw new Error('Preview start button did not receive focus');
    })()`);
    for (const label of ['Read the full issue', 'Read more']) {
      for (const type of ['rawKeyDown', 'keyUp'])
        await send('Input.dispatchKeyEvent', { type, key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
      const read = await evaluate(`(() => {
        const doc = document.querySelector('iframe').contentDocument;
        const a = doc.activeElement, css = el => doc.defaultView.getComputedStyle(el), s = css(a);
        return { label: a.innerText, visible: a.matches(':focus-visible'), width: s.outlineWidth,
          offset: s.outlineOffset, ring: s.outlineColor, fill: s.backgroundColor,
          cell: css(a.closest('td')).backgroundColor };
      })()`);
      assert.equal(read.label, label);
      assert.deepEqual([read.visible, read.width, read.offset], [true, '3px', '-4px']);
      for (const bg of [read.fill, read.cell]) {
        assert.match(bg, /^rgb\(/);
        assert.ok(contrast(read.ring, bg) >= 3, `${label} dark=${dark} ring ${read.ring} against ${bg}`);
      }
    }
  }
});
