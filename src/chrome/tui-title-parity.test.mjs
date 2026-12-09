import { equal, match } from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { renderCanvas } from '../canvas/grid.js';
import { createM1Page } from '../model/m1-page.js';
import { mountPreviewRegion } from './preview-region.js';
import { TUI_PREVIEW } from './surface-switch.js';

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
  const frame = preview.region.querySelector('pre').textContent;
  const pane = frame.split('└').find((part) => part.includes('data-block-id=' + JSON.stringify(block.id)));
  const title = pane?.split('\n').find((row) => row.startsWith('│   '))?.slice(4, -1).trimEnd() ?? '';
  const web = canvas.querySelector('[data-block-id=' + JSON.stringify(block.id) + ']');
  const audit = preview.region.querySelector('[data-slot=agility-tui-audit]').textContent;
  return { web, title, pane, audit };
}

test('invisible-only text uses the Web layer name for the Terminal title', () => {
  const { web, title } = draw(1, { text: '\u200b', name: 'Introduction' });
  equal(web.querySelector('p').textContent, '\u200b');
  equal(title, web.getAttribute('aria-label'));
  equal(title, 'Introduction');
});

test('a blank Web figure caption leaves the Terminal title empty', () => {
  const { web, title, pane, audit } = draw(2, { caption: '' });
  equal(web.querySelector('figcaption').textContent, '');
  equal(title, web.querySelector('figcaption').textContent);
  match(pane, /\[figure: A triangle centered on a plain background\.\]/);
  match(audit, /Terminal layout looks good\./);
});

test('an action uses the words drawn in the Web link', () => {
  const { web, title } = draw(3, { text: 'Read the guide', label: 'Guide link' });
  equal(web.querySelector('a').textContent, 'Read the guide');
  equal(title, web.querySelector('a').textContent);
});

test('the Terminal title uses the same label-first fallback as Web', () => {
  const { web, title } = draw(1, { text: undefined, label: 'Introduction', title: 'Welcome note' });
  equal(web.querySelector('p').textContent, 'Introduction');
  equal(title, web.querySelector('p').textContent);
});
