import { equal, ok } from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { followBlock } from './preview-follow.js';
import { mountSurfaceSwitch } from './surface-switch.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');
const blocks = [
  { id: 'kit', type: 'list', task: true, items: ['Boots'] },
  { id: 'link', type: 'action', label: 'See the specs', href: '#missing' },
  { id: 'photo', type: 'figure', alt: 'Trail sign', src: 'data:image/png;base64,AAAA' },
];

// A saved page already has differences when the author opens Terminal from a list item.
// Hold the idle comparison caused by fitting 80 columns into a narrow frame.
function openTerminal(t, width) {
  const { window } = new JSDOM(`<nav></nav><main><div></div><article></article><aside>
    <ui-input><input data-slot="input" name="list-item" value="Boots"></ui-input>
    <ui-textarea aria-label="Link URL"><textarea data-slot="textarea" name="href">#missing</textarea></ui-textarea>
    </aside></main>`, { pretendToBeVisual: true });
  t.after(() => window.close());
  const doc = window.document, q = selector => doc.querySelector(selector);
  const editor = q('article'), section = { id: 'walk', type: 'section', blocks };
  editor.section = section;
  editor.selected = ['kit'];
  for (const { id } of blocks) {
    const node = doc.createElement('p');
    Object.assign(node.dataset, { slot: 'agility-block', blockId: id });
    editor.append(Object.assign(node, { id, tabIndex: 0 }));
  }
  editor.focusBlock = id => {
    editor.selected = [id];
    doc.getElementById(id).focus();
    return true;
  };
  window.innerWidth = width;
  Object.defineProperties(window.HTMLPreElement.prototype, {
    clientWidth: { value: width - 50 },
    scrollWidth: { get() { return this.textContent.split('\n')[0].length * 6; } },
  });
  const idle = [];
  window.requestIdleCallback = run => idle.push(run);
  const settle = () => { for (const run of idle.splice(0)) run(); };
  const { sync, previews } = mountSurfaceSwitch(q('nav'), q('main > div'), editor, null, q('aside'));
  sync(section);
  settle();
  q('input').focus();
  q('input').setSelectionRange(1, 3);
  q('input').dispatchEvent(new window.KeyboardEvent('keydown', {
    key: 'F8', ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true,
  }));
  equal(doc.activeElement, q('pre'));
  equal(q('#tui-preview ui-segmented-control').getAttribute('value'), width === 390 ? '48' : '80');
  const show = (name, surface = 'tui') => previews[surface].region.querySelector(
    `li [aria-label="Show ${name} on the Web canvas"] [data-slot=button]`);
  return { window, doc, q, editor, settle, show, region: previews.tui.region };
}

for (const [width, surface, name, target] of /** @type {const} */ ([[390, 'tui', 'See the specs', 'textarea'],
  [1440, 'email', 'Trail sign', '#photo']])) {
  test(`Show ${name} in ${surface} takes focus to ${target} at ${width} before idle`, async t => {
    const { window, doc, q, editor, settle, show } = openTerminal(t, width);
    if (surface === 'email') {
      q('nav ui-segmented-control').dispatchEvent(new window.CustomEvent('valuechange', {
        detail: { value: 'email' },
      }));
      await Promise.resolve();
    }
    const button = show(name, surface);
    ok(button);
    button.focus();
    button.click();
    settle();
    await Promise.resolve();
    equal(doc.activeElement, q(target));
    equal(editor.selected[0], target === 'textarea' ? 'link' : 'photo');
    equal(q('#tui-preview').hidden && q('#mail-preview').hidden, true);
  });
}

test('fitting Terminal does not replace Show under a press', t => {
  const { window, doc, q, settle, show } = openTerminal(t, 390);
  const button = show('Trail sign');
  button.focus();
  button.dispatchEvent(new window.Event('pointerdown', { bubbles: true }));
  settle();
  equal(show('Trail sign'), button);
  button.click();
  equal(doc.activeElement, q('#photo'));
});

for (const width of [390, 1440]) {
  test(`Back to Terminal keeps Show in view while the selected pane changes at ${width}`, async t => {
    const { window, doc, q, region, settle, show } = openTerminal(t, width);
    settle();
    // The pane is above Differences. Both cannot fit in the 200px scrollport together.
    Object.defineProperty(region, 'clientHeight', { value: 200 });
    window.Range.prototype.getBoundingClientRect = () => new window.DOMRect(0, 300 - region.scrollTop, 200, 80);
    followBlock(region, window, 8);
    const button = show('Trail sign');
    button.scrollIntoView = () => { region.scrollTop = 600; };
    button.focus();
    button.click();
    equal(doc.activeElement, q('#photo'));
    q('[data-slot=agility-difference-return] [data-slot=button]').click();
    const paint = () => new Promise(done => window.requestAnimationFrame(done));
    await paint();
    equal(q('pre').dataset.focusBlock, 'photo');
    equal(doc.activeElement, button);
    equal(region.scrollTop, 600, 'the pane redraw must not undo the scroll to Show');
    q('pre').focus();
    await paint();
    equal(region.scrollTop, 292, 'entering the frame brings the photo back into view with its ring');
  });
}

test('Back to Terminal keeps Show in view while the selected pane changes', async t => {
  const { window, doc, q, region, settle, show } = openTerminal(t, 390);
  settle();
  // The pane is above Differences. Both cannot fit in the 200px scrollport together.
  Object.defineProperty(region, 'clientHeight', { value: 200 });
  window.Range.prototype.getBoundingClientRect = () => new window.DOMRect(0, 300 - region.scrollTop, 200, 80);
  followBlock(region, window, 8);
  const button = show('Trail sign');
  button.scrollIntoView = () => { region.scrollTop = 600; };
  button.focus();
  button.click();
  equal(doc.activeElement, q('#photo'));
  q('[data-slot=agility-difference-return] [data-slot=button]').click();
  const paint = () => new Promise(done => window.requestAnimationFrame(done));
  await paint();
  equal(q('pre').dataset.focusBlock, 'photo');
  equal(doc.activeElement, button);
  equal(region.scrollTop, 600, 'the pane redraw must not undo the scroll to Show');
  q('pre').focus();
  await paint();
  equal(region.scrollTop, 292, 'entering the frame brings the photo back into view with its ring');
});
