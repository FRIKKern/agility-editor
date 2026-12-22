import { deepEqual, doesNotMatch, equal, match } from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { renderCanvas } from '../src/canvas/grid.js';
import { project } from '../src/chrome/tui-project.js';
import { createM1Page } from '../src/model/m1-page.js';
import { renderTuiFrame, validateTuiFrame } from '../src/ops/tui-render.js';
import { renderLive } from './lib/dev-live-page.mjs';

const { JSDOM } = createRequire(import.meta.url)('jsdom');

test('the live page gives buttons and links safe destinations and leaves out unresolved fields', (t) => {
  const section = createM1Page();
  section.blocks = [
    { id: 'join', type: 'button', text: 'Sign up', href: '/join?plan=one&view=full' },
    { id: 'guide', type: 'link', label: 'Read more', href: '/guide' },
    { id: 'unsafe', type: 'link', text: 'Unsafe destination', href: 'javascript:void(0)' },
    { id: 'missing', type: 'button', text: 'Unresolved', href: '/saved', binding: { field: 'url' } },
    { id: 'fallback', type: 'link', text: 'With fallback', binding: { field: 'url', fallback: '/fallback' } },
    { id: 'span', type: 'button', binding: { field: 'copy', mode: 'text', fallback: 'Copy only' } },
  ];
  const { window } = new JSDOM(renderLive({ section, fields: [] }, 'wide'));
  t.after(() => window.close());
  const { document } = window;
  deepEqual([...document.querySelectorAll('[data-block]')].map((node) =>
    [node.dataset.block, node.localName, node.textContent, node.getAttribute('href')]), [
    ['join', 'a', 'Sign up', '/join?plan=one&view=full'],
    ['guide', 'a', 'Read more', '/guide'],
    ['unsafe', 'a', 'Unsafe destination', '#'],
    ['fallback', 'a', 'With fallback', '/fallback'],
    ['span', 'span', 'Copy only', null],
  ]);
});

test('card words reach the canvas, live page and Terminal; blank text blocks have no reader pane', (t) => {
  const section = createM1Page();
  section.blocks = [
    { id: 'paragraph', type: 'paragraph' },
    { id: 'heading', type: 'heading', text: '  ' },
    { id: 'callout', type: 'callout' },
    { id: 'quote', type: 'quote' },
    { id: 'list', type: 'list', items: ['', { text: '  ' }] },
    { id: 'cards', type: 'cards', slots: { title: 'Trail guide', body: 'Start here' }, items: [
      { title: 'One card', body: { text: 'Details & notes' } },
      { slots: { title: 'Next stop', body: 'Bring a map' } },
    ] },
    { id: 'converted', type: 'cards', slots: { title: 'Updates', body: { text: 'Details' } } },
    { id: 'divider', type: 'divider' },
    { id: 'video', type: 'video', title: 'A walk' },
  ];
  const { window } = new JSDOM(renderLive({ section, fields: [] }, 'wide'));
  t.after(() => window.close());
  const { document } = window;
  deepEqual([...document.querySelectorAll('[data-block]')].map((node) => [node.dataset.block, node.localName]),
    [['cards', 'div'], ['converted', 'div'], ['divider', 'hr'], ['video', 'p']]);
  equal(document.querySelector('[data-block=video]').textContent, 'A walk\nVideo, shown as text only.');

  const canvas = document.createElement('div');
  renderCanvas(canvas, section, 'wide', { selected: [], lifted: null });
  for (const [id, words] of [
    ['cards', ['Trail guide', 'Start here', 'One card', 'Details & notes', 'Next stop', 'Bring a map']],
    ['converted', ['Updates', 'Details']],
  ]) {
    const tile = canvas.querySelector(`[data-block-id=${id}]`);
    equal(tile.getAttribute('aria-label'), `Cards: ${words[0]}`);
    for (const cards of [tile, document.querySelector(`[data-block=${id}]`)]) {
      deepEqual([...cards.querySelectorAll('p')].map((line) => line.textContent), words);
    }
  }

  const { plan, panes, blocks } = project(section, { cols: 80 }, undefined);
  // Given the stored section, Terminal leaves a film out. The preview is given its words (readerState).
  deepEqual(plan.focusOrder, ['cards', 'converted', 'divider']);
  const frame = renderTuiFrame(panes, { cols: 80 });
  match(frame, /Trail guide[\s\S]*Start here[\s\S]*One card[\s\S]*Details & notes[\s\S]*Next stop[\s\S]*Bring a map/);
  match(frame, /Updates[\s\S]*Details/);
  doesNotMatch(frame, /Paragraph|Heading|Callout|Quote|List/);
  deepEqual(validateTuiFrame(frame, 80, { blocks, focusId: 'cards' }), []);
});

test('the live title prefers the visible level-one heading, else a heading, the title or the first words', (t) => {
  const section = createM1Page();
  section.title = 'Section title';
  const binding = { field: 'title', fallback: 'Trails & <maps>' };
  section.blocks = [
    { id: 'sub', type: 'heading', level: 2, heading: 'A subheading' },
    { id: 'main', type: 'heading', level: 1, binding },
    { id: 'copy', type: 'paragraph', text: 'Plan a visit.' },
  ];
  const title = () => {
    const { window } = new JSDOM(renderLive({ section }, 'wide'));
    t.after(() => window.close());
    return window.document.title;
  };
  equal(title(), 'Trails & <maps>');
  delete binding.fallback;
  equal(title(), 'A subheading');
  section.blocks.shift();
  equal(title(), 'Section title');
  delete section.title;
  equal(title(), 'Plan a visit.');
  section.blocks = [];
  equal(title(), 'Live page');
});
