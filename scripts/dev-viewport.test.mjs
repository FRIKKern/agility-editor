import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { openTab } from '../src/element/chrome-harness.mjs';
import { startDevServer } from './dev.mjs';
import { chromeUp, findChrome, startTestChrome, stopOwnedChrome } from './lib/chrome.mjs';
import { freePort } from '../test-support/chrome-env.mjs';
import { VIEW } from '../test-support/view-tools.mjs';

const TRIGGER = '[data-slot=agility-viewport-bar] [data-slot=select-trigger]';

// Every kind of element a person can focus, press or type in.
const FOCUSABLE = 'a[href], area[href], button, input, select, textarea, summary, details, iframe, embed, object, '
  + 'audio[controls], video[controls], [tabindex], [contenteditable], [draggable=true]';
const PLANT = '<button>b</button><input value="i"><select><option>o</option></select><textarea>t</textarea>'
  + '<details><summary>s</summary>d</details><details>only</details><a href="#x">a</a><div tabindex="0">t0</div>'
  + '<div tabindex="-1">t-1</div><p contenteditable>e</p><iframe></iframe><audio controls></audio>'
  + '<video controls></video><span draggable="true">g</span>';
// What under `root` is still reachable: matches the focusable query, is editable, or takes focus when asked.
const reachable = (root) => `[...document.querySelector(${JSON.stringify(root)}).querySelectorAll('*')]
  .filter((el) => { el.focus(); return el.matches(${JSON.stringify(FOCUSABLE)}) || el.isContentEditable
    || document.activeElement === el; })
  .map((el) => el.outerHTML.slice(0, 80))`;

async function until(read) {
  for (let attempt = 0; attempt < 100; attempt++) {
    if (await read()) return;
    await setTimeout(50);
  }
  assert.fail('The viewport did not reach the requested state.');
}

// Serves the editor, opens it in a fresh Chrome at the given window width and waits for the viewport bar.
async function openEditor(t, width) {
  const port = await freePort();
  assert.equal(await chromeUp(port), false);
  const server = await startDevServer(0);
  let pid, tab;
  t.after(async () => {
    try { await tab?.close(); } finally { await stopOwnedChrome(port, pid); await server.close(); }
  });
  pid = await startTestChrome(t, port);
  tab = await openTab(port);
  if (width) {
    await tab.send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: false });
  }
  assert.equal((await tab.send('Page.navigate', { url: server.url })).errorText, undefined);
  await until(() => tab.evaluate(`document.querySelector('bp-agility')?.readOnly === false
    && !!customElements.get('ui-select') && !!document.querySelector(${JSON.stringify(TRIGGER)})`));
  return tab;
}

test('the standalone viewport exposes a read-only stress grid while preserving the editing canvas', {
  timeout: 60000, skip: !findChrome(),
}, async (t) => {
  const { send, evaluate, click } = await openEditor(t);
  await click(VIEW);
  await click(TRIGGER);
  const item = '[data-slot=select-item][value="heading-3x"]';
  await until(() => evaluate(`!!document.querySelector(${JSON.stringify(item)})`));
  await click(item);
  await until(() => evaluate(`document.querySelector('[data-slot=agility-stress-canvas]')?.hidden === false`));
  assert.deepEqual(await evaluate(`(() => {
    const preview = document.querySelector('[data-slot=agility-stress-canvas]');
    const canvases = [...document.querySelectorAll('bp-agility [data-slot="agility-canvas"]')];
    return [canvases.length, canvases[0].hidden, getComputedStyle(preview).display,
      preview.querySelectorAll('[data-resize]').length];
  })()`), [1, true, 'grid', 0]);
  assert.deepEqual(await evaluate(`(() => {
    const editor = document.querySelector('bp-agility');
    const preview = editor.querySelector('[data-slot=agility-stress-canvas]');
    const grid = editor.querySelector('[data-slot=agility-canvas]');
    try {
      editor.style.setProperty('--agility-type-body', '19px');
      const article = getComputedStyle(grid), copy = getComputedStyle(preview);
      return [article.fontSize, copy.fontSize, getComputedStyle(preview.querySelector('p')).fontSize,
        copy.fontFamily === article.fontFamily, copy.lineHeight === article.lineHeight,
        copy.getPropertyValue('--inset') === article.getPropertyValue('--inset')];
    } finally {
      editor.style.removeProperty('--agility-type-body');
    }
  })()`), ['19px', '19px', '19px', true, true, true], 'both grids inherit the same article skin');
  assert.deepEqual(await evaluate(reachable('[data-slot=agility-stress-canvas]')), [],
    'nothing in the stress copy can take focus');
  // Whatever the canvas draws later, the copy strips it: a planted control of every focusable kind is left unreachable.
  assert.deepEqual(await evaluate(`(async () => {
    const { stripInteraction } = await import('/src/chrome/viewport-mount.js');
    const plant = document.createElement('div');
    plant.id = 'agility-plant';
    plant.innerHTML = ${JSON.stringify(PLANT)};
    document.body.append(plant);
    const before = ${reachable('#agility-plant')}.length;
    stripInteraction(plant);
    const after = ${reachable('#agility-plant')};
    plant.remove();
    return [before > 12, after];
  })()`), [true, []]);
  const { nodes } = await send('Accessibility.getFullAXTree');
  assert.ok(nodes.some((node) => !node.ignored && node.role?.value === 'region'
    && node.name?.value === 'Preview with test text'));
  assert.ok(nodes.some((node) => !node.ignored && node.role?.value === 'heading'
    && /^Welcome Welcome/.test(node.name?.value ?? '')));

  const state = await evaluate(`(async () => {
    const { mountViewport } = await import('/src/chrome/viewport-mount.js');
    const host = document.createElement('bp-agility');
    document.body.append(host);
    const section = structuredClone(document.querySelector('bp-agility').section);
    // A width whose frame the section lacks is refused. A wide-only section implies its compact frame (M3), so this
    // one stores compact alone, as its reference.
    delete section.layout.frames.wide;
    section.layout.frames.compact.ref = true;
    host.section = section;
    Object.assign(host.style, { inlineSize: '1024px', boxSizing: 'border-box' });
    const canvas = host.querySelector('[data-slot=agility-canvas]');
    host.style.setProperty('overflow-x', 'scroll', 'important');
    canvas.style.inlineSize = '640px';
    const mount = mountViewport(host, { width: 375 });
    // Screen size stays visible alongside the preview widths.
    const frames = host.querySelector('[data-slot=agility-bar] > [data-slot=segmented-control]');
    const frameShown = [frames.checkVisibility()];
    const refused = [mount.setWidth(1440), host.frame, mount.state.width];
    canvas.querySelector('[data-block-id]').focus();
    const startedOnCanvas = canvas.contains(document.activeElement);
    mount.setStress('heading-3x');
    const focusMoved = mount.bar.contains(document.activeElement);
    mount.destroy();
    mount.destroy();
    frameShown.push(frames.style.display);
    return { frameShown, refused, startedOnCanvas, focusMoved, restored: [host.style.overflowX,
      host.style.getPropertyPriority('overflow-x'), canvas.style.inlineSize, canvas.hidden],
      destroyed: [mount.setWidth(1440), mount.setGuides(true), mount.setStress('rtl')] };
  })()`);
  assert.deepEqual(state, {
    frameShown: [true, ''], refused: [false, 'compact', 375], startedOnCanvas: true, focusMoved: true,
    restored: ['scroll', 'important', '640px', false], destroyed: [false, false, false],
  });
});

test('at 375 px no width overflows the page; a Compact width fits, a Wide one scrolls inside the editor at 1:1', {
  timeout: 60000, skip: !findChrome(),
}, async (t) => {
  const { evaluate, click } = await openEditor(t, 375);
  const expanded = `document.querySelector(${JSON.stringify(VIEW)}).getAttribute('aria-expanded')`;
  assert.equal(await evaluate(expanded), 'false');
  await click(VIEW);
  const measure = `(() => {
    const editor = document.querySelector('bp-agility');
    const shown = editor.querySelector('[data-slot$=canvas]:not([hidden])');
    const bar = document.querySelector('[data-slot=agility-viewport-bar]');
    const page = document.documentElement;
    // The bar spans the editor, and its controls keep the editor's padding as their gutter.
    const gutter = parseFloat(getComputedStyle(editor).paddingInlineStart);
    const inBar = gutter > 0 && [...bar.querySelectorAll('*')].every((node) => {
      // Under 600 px the open tools span the window, with the gutter as padding.
      if (node.matches('[data-slot=agility-viewport-tools]')) return true;
      const { left, right, width } = node.getBoundingClientRect();
      return !width || left >= gutter && right <= page.clientWidth - gutter;
    });
    editor.scrollLeft = editor.scrollWidth;
    const edge = shown.getBoundingClientRect().right <= editor.getBoundingClientRect().right;
    const pad = parseFloat(getComputedStyle(editor).paddingInlineStart);
    const own = editor.querySelector('[data-slot=agility-bar]');
    const inGutter = () => {
      const { left, right } = own.getBoundingClientRect();
      const box = editor.getBoundingClientRect();
      // Words begin at the gutter; what can be pressed goes on outside.
      const ends = [...own.querySelectorAll('button, [data-slot=button], [role=radio]')].map((node) => {
        const { left, right, width } = node.getBoundingClientRect();
        return { left: left + parseFloat(getComputedStyle(node).paddingLeft), right, width };
      }).filter(({ width }) => width);
      return pad > 0 && Math.abs(left - box.left) < 1 && Math.abs(right - box.left - editor.clientWidth) < 1
        && ends.every((end) => end.left >= left + pad - 0.5 && end.right <= right - pad + 0.5);
    };
    const editorBar = inGutter();
    const scrolled = editor.scrollLeft;
    editor.scrollLeft = 0;
    const editorBarAtRest = inGutter();
    return { width: shown.getBoundingClientRect().width, page: page.scrollWidth - page.clientWidth,
      inBar, edge, editorBar: editorBar && editorBarAtRest, scrolls: scrolled > 0 };
  })()`;
  const widths = [375, 430, 768, 1280, 1440];
  for (const stress of [false, true]) {
    if (stress) {
      await click(TRIGGER);
      await until(() => evaluate(`!!document.querySelector('[data-slot=select-item][value=rtl]')`));
      await click('[data-slot=select-item][value=rtl]');
      await until(() => evaluate(`document.querySelector('[data-slot=agility-stress-canvas]')?.hidden === false`));
    }
    for (const width of stress ? [1440, 375] : widths) {
      await click(`[data-slot=agility-viewport-bar] ui-segmented-control-item[value="${width}"]`);
      await until(() => evaluate(`!!document.querySelector('bp-agility [data-viewport="${width}"]:not([hidden])')`));
      assert.deepEqual(await evaluate(measure), {
        width: width < 768 ? 375 : width, page: 0, inBar: true, edge: true, editorBar: true, scrolls: width >= 768,
      }, `${width} px${stress ? ', copy stress' : ''}`);
    }
  }
});

for (const window of [375, 1280]) {
  test(`at a ${window} px window the default width fits: nothing scrolls and the editor's bar keeps its gutter`, {
    timeout: 60000, skip: !findChrome(),
  }, async (t) => {
    const { evaluate } = await openEditor(t, window);
    assert.deepEqual(await evaluate(`(() => {
      const editor = document.querySelector('bp-agility');
      const shown = editor.querySelector('[data-slot$=canvas]:not([hidden])');
      const pad = parseFloat(getComputedStyle(editor).paddingInlineStart);
      const box = editor.getBoundingClientRect();
      const bar = editor.querySelector('[data-slot=agility-bar]').getBoundingClientRect();
      const ends = [...editor.querySelectorAll('[data-slot=agility-bar] [data-slot=button]')]
        .map((node) => node.getBoundingClientRect().right);
      return { width: Number(shown.dataset.viewport), canvas: shown.getBoundingClientRect().width,
        editor: editor.scrollWidth - editor.clientWidth, page: document.documentElement.scrollWidth - innerWidth,
        gutter: pad > 0 && bar.left === box.left && bar.right === box.right
          && ends.length > 0 && ends.every((right) => right <= box.right - pad) };
    })()`), { width: window, canvas: window, editor: 0, page: 0, gutter: true });
  });
}
