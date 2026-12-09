import { deepEqual, doesNotMatch, equal, match } from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { renderCanvas } from '../canvas/grid.js';
import { createM1Page } from '../model/m1-page.js';
import { renderTuiFrame, validateTuiFrame } from '../ops/tui-render.js';
import { mountPreviewRegion } from './preview-region.js';
import { TUI_PREVIEW } from './surface-switch.js';
import { project } from './tui-preview-panel.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');

function draw(/** @type {number} */ index, /** @type {Record<string, unknown>} */ fields) {
  const { window } = new JSDOM('<main></main><aside></aside>');
  const canvas = window.document.querySelector('main');
  const section = createM1Page();
  const block = Object.assign(section.blocks[index], fields);
  renderCanvas(canvas, section, 'wide', { selected: [], lifted: null });

  const preview = mountPreviewRegion(window.document.querySelector('aside'), TUI_PREVIEW, 'tui-preview');
  preview.sync(section);
  preview.setOpen(true);
  const pre = preview.region.querySelector('pre');
  for (let step = 0; step < index; step++) {
    pre.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'ArrowDown' }));
  }
  const frame = pre.textContent;
  // Panes draw no block id; the frame lists them in block order.
  const pane = frame.split(/[└┗]/u)[index];
  // Every row starts at one indent; the title is the first that is not a field badge or an image's stand-in.
  const title = pane?.split('\n').find((row) => /^[│┃] {3}(?!\[figure: |\[field)/u.test(row))?.slice(4, -1)
    .trimEnd() ?? '';
  const web = canvas.querySelector('[data-block-id=' + JSON.stringify(block.id) + ']');
  const audit = preview.region.querySelector('[data-slot=agility-tui-audit]').textContent;
  const focus = preview.region.querySelector('[data-slot=agility-tui-focus]').textContent;
  return { web, title, pane, audit, focus };
}

test('the preview audit catches plain paragraph panes drawn in reverse order', () => {
  const cols = 80;
  const { panes, blocks } = project({ id: 'plain', type: 'section', blocks: [
    { id: 'a', type: 'paragraph', text: 'First paragraph.' },
    { id: 'b', type: 'paragraph', text: 'Second paragraph.' },
  ] }, { cols }, undefined);
  const expected = { blocks, focusId: 'b' };
  deepEqual(validateTuiFrame(renderTuiFrame(panes, { cols, focusId: 'b' }), cols, expected), []);
  // Keep the focus indicator in the second pane so only the swapped words can expose the defect.
  const reversed = renderTuiFrame(panes.toReversed(), { cols, focusId: 'a' });
  deepEqual(validateTuiFrame(reversed, cols, expected).map(({ code, path }) => [code, path]),
    [['label', 'a'], ['label', 'b']]);
});

test('invisible-only text uses the Web layer name for the Terminal title', () => {
  const { web, title } = draw(1, { text: '\u200b', name: 'Introduction' });
  equal(web.querySelector('p').textContent, '\u200b');
  equal(title, web.getAttribute('aria-label'));
  equal(title, 'Introduction');
});

test('invisible-only text without a layer name leaves the Terminal title empty', () => {
  const { web, title, pane, audit, focus } = draw(1, { text: '\u200b' });
  equal(web.querySelector('p').textContent, '\u200b');
  equal(title, '');
  // No row draws the id.
  doesNotMatch(pane, /p1/);
  equal(focus, 'Focused: block 2 of 4');
  match(audit, /Terminal layout looks good\./);
});

test('an invisible-only heading does not use the block’s hidden paragraph text', () => {
  const { web, title, focus } = draw(0, { heading: '\u200b', text: 'Hidden copy', label: undefined });
  equal(web.querySelector('h1').textContent, '\u200b');
  equal(title, '');
  equal(focus, 'Focused: block 1 of 4');
});

test('a blank Web figure caption leaves the Terminal title empty', () => {
  const { web, title, pane, audit, focus } = draw(2, { caption: '' });
  equal(web.querySelector('figcaption').textContent, '');
  equal(title, web.querySelector('figcaption').textContent);
  match(pane, /\[figure: A triangle centered on a plain background\.\]/);
  equal(focus, 'Focused: Figure (3 of 4)');
  match(audit, /Terminal layout looks good\./);
});

test('an action uses the words drawn in the Web link, framed as the button Web draws', () => {
  const { web, title } = draw(3, { text: 'Read the guide', label: 'Guide link' });
  equal(web.querySelector('a').textContent, 'Read the guide');
  equal(title, `[ ${web.querySelector('a').textContent} ]`);
});

test('the Terminal title uses the same label-first fallback as Web', () => {
  const { web, title } = draw(1, { text: undefined, label: 'Introduction', title: 'Welcome note' });
  equal(web.querySelector('p').textContent, 'Introduction');
  equal(title, web.querySelector('p').textContent);
});

test('empty paragraph words leave an empty Terminal title and a descriptive canvas name', () => {
  for (const fields of [{ text: undefined, content: [] }, { text: '', content: 'Hidden' }]) {
    for (const [name, label, expected] of [
      [undefined, undefined, 'Paragraph'], ['Introduction', undefined, 'Introduction'],
      ['Introduction', 'First paragraph', 'First paragraph'],
    ]) {
      const { web, title, pane, audit } = draw(1, { ...fields, name, label });
      equal(web.querySelector('p').textContent, '');
      equal(web.getAttribute('aria-label'), expected);
      equal(title, '');
      doesNotMatch(pane, /p1/);
      match(audit, /Terminal layout looks good\./);
    }
  }
});
