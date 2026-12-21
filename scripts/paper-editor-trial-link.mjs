// A sketch, not a build: the link field Mod+K could open, made from BarkUI's own popover, text field and buttons on
// the real page. It waits for an answer before anything like it enters src/. It saves a picture of each state and
// checks only that the panel stays in the window and what has focus.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { keyboard, openEditor } from '../test-support/dev-editor-tab.mjs';
import { ID, serve, VOCABULARY } from './paper-editor-trial.mjs';
import { PAGE } from './paper-editor-trial-page.mjs';

// The state's address and message, and whether the words are a link already.
const STATES = [['empty', '', '', false], ['address', 'https://example.com/lamp', '', false],
  ['keyboard', 'https://example.com/lamp', '', false],
  ['wrong', 'example lamp', 'Enter a full address, such as https://example.com.', false],
  ['existing', 'https://example.com/lamp', '', true]];

const SKETCH = String.raw`async (address, message, linked) => {
  const { createChromeButton } = await import('/src/chrome/button.js');
  const range = getSelection().getRangeAt(0).cloneRange(), at = range.getBoundingClientRect();
  CSS.highlights.set('link', new Highlight(range));
  const style = document.createElement('style');
  style.textContent = '::highlight(link) { background: var(--ui-muted-hover, var(--ui-muted)); }';
  document.head.append(style);
  document.querySelector('[data-sketch]')?.remove();
  const popover = document.createElement('ui-popover'), trigger = document.createElement('ui-popover-trigger');
  popover.dataset.sketch = '';
  popover.style.cssText = 'position:fixed;left:' + at.left + 'px;top:' + at.top + 'px';
  const anchor = document.createElement('button');
  anchor.dataset.slot = 'button';
  anchor.tabIndex = -1;
  anchor.style.cssText = 'all:unset;display:block;width:' + at.width + 'px;height:' + at.height + 'px';
  trigger.append(anchor);
  const content = document.createElement('ui-popover-content');
  content.setAttribute('side', 'bottom');
  content.setAttribute('align', 'start');
  content.style.cssText = 'box-sizing:border-box;max-inline-size:calc(100vw - 32px)';
  content.innerHTML = '<ui-field><ui-field-label>Link address</ui-field-label><ui-input>'
    + '<input data-slot="input" type="url" placeholder="https://…"></ui-input>'
    + '<ui-field-error data-slot="field-error" hidden></ui-field-error></ui-field>';
  const row = document.createElement('div');
  row.style.cssText = 'display:flex;gap:calc(var(--ui-spacing, 0.25rem)*2);'
    + 'margin-top:calc(var(--ui-spacing, 0.25rem)*3)';
  for (const label of linked ? ['Apply', 'Remove link'] : ['Apply']) {
    const button = createChromeButton(document, label, () => {});
    button.setDisabled(false);
    row.append(button.host);
  }
  content.append(row);
  popover.append(trigger, content);
  document.body.append(popover);
  await new Promise((done) => setTimeout(done, 200));
  popover.open = true;
  await new Promise((done) => setTimeout(done, 400));
  const input = content.querySelector('input');
  input.focus();
  input.value = address;
  if (message) {
    const field = content.querySelector('ui-field'), error = content.querySelector('ui-field-error');
    field.toggleAttribute('invalid', true);
    input.toggleAttribute('data-invalid', true);
    input.setAttribute('aria-invalid', 'true');
    error.hidden = false;
    error.textContent = message;
  }
  await new Promise((done) => setTimeout(done, 100));
  const box = content.getBoundingClientRect();
  return { shown: content.checkVisibility(), left: box.left, right: box.right, top: box.top, under: at.bottom,
    width: document.documentElement.clientWidth };
}`;

for (const width of [1440, 390]) for (const scheme of /** @type {const} */ (['light', 'dark']))
  test(`the link field sketch at ${width}, ${scheme}`, { timeout: 60000 }, async (t) => {
    const { server, url } = await serve();
    t.after(() => server.close());
    const tab = await openEditor(t, width, scheme, undefined, process.env.AGILITY_EVIDENCE_DIR);
    const { evaluate, shot } = tab, { press } = keyboard(tab);
    await evaluate(`(async () => {
      window.BP_PAPER_EDITOR_NO_INJECT = true;
      const script = document.createElement('script');
      script.src = ${JSON.stringify(url)};
      await new Promise((done, fail) => {
        script.onload = done; script.onerror = fail; document.head.append(script);
      });
    })()`);
    await evaluate(`(${PAGE})(${JSON.stringify(ID)}, ${JSON.stringify(VOCABULARY)})`);
    for (const [name, address, message, linked] of STATES) {
      const words = [{ text: 'A ' }, { text: 'lamp', ...(linked ? { href: address } : {}) },
        { text: ' should light the page and not the room, so we made the shade deep.' }];
      await evaluate(`trial.mount('bp-paper-canvas', ${JSON.stringify(words)})`);
      await evaluate('trial.el.focusSelection()');
      await evaluate('trial.select(2, 6)');
      await sleep(100);
      const state = [address, message, linked].map((value) => JSON.stringify(value)).join(', ');
      const seen = await evaluate(`(${SKETCH})(${state})`);
      if (name === 'keyboard') await press('Tab');
      await sleep(100);
      const focused = await evaluate('document.activeElement.localName + " " + document.activeElement.textContent');
      t.diagnostic(`link field ${name} ${width} ${scheme}: ${JSON.stringify([seen, focused])}`);
      await shot(`link-field-${name}`);
      assert.ok(seen.shown && seen.left >= 0 && seen.right <= seen.width, `${name}: shows inside the window`);
      if (name === 'keyboard') assert.match(focused, /Apply/, 'Tab goes from the address to Apply');
    }
  });
