import { deepEqual, equal, ok } from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { renderCanvas } from '../canvas/grid.js';
import { createM1Page } from '../model/m1-page.js';
import { applyBlockPatch } from '../ops/patch-block.js';
import { keepSheetFocusInView } from './inspector-sheet-focus.js';
import { createPageInspector } from './page-inspector.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');

/** The inspector against a real canvas, with frames advanced by hand. */
function page(t, block, field, index = 0) {
  const { window } = new JSDOM(), doc = window.document;
  const frames = [];
  window.requestAnimationFrame = run => frames.push(run);
  const frame = () => { for (const run of frames.splice(0)) run(0); };
  const editor = doc.body.appendChild(doc.createElement('main'));
  const canvas = editor.appendChild(doc.createElement('div'));
  canvas.dataset.slot = 'agility-canvas';
  const aside = doc.body.appendChild(doc.createElement('aside'));
  const section = createM1Page(), calls = [];
  section.blocks[0] = { ...block, id: 'h1' };
  section.layout.article = true;
  Object.defineProperty(globalThis, 'DOMParser', { configurable: true, value: window.DOMParser });
  t.after(() => {
    Reflect.deleteProperty(globalThis, 'DOMParser');
    window.close();
  });
  const inspector = createPageInspector(editor, {
    onPatch(patch) {
      calls.push(patch);
      const next = applyBlockPatch(section, patch).section;
      replace(next.blocks[0]);
      return true;
    },
  });
  const { panel } = inspector;
  aside.append(panel);
  const draw = () => renderCanvas(canvas, section, 'wide', { selected: ['h1'], lifted: null, fitContent: true });
  function replace(next) {
    if (next) section.blocks[0] = { ...next, id: 'h1' };
    else section.blocks.shift();
    draw();
    inspector.sync({ block: next ? section.blocks[0] : null }, new Set(section.blocks.map(b => b.id)), false);
  }
  replace(block);
  const input = /** @type {HTMLInputElement | HTMLTextAreaElement} */ (
    panel.querySelectorAll(`[data-block-type]:not([hidden]) [name="${field}"]`)[index]);
  const root = () => canvas.querySelector('[data-block-id=h1]');
  const enter = words => {
    input.focus();
    input.value = words;
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
  };
  return { window, doc, editor, aside, inspector, panel, frame, frames, replace, root, input, enter, calls, section };
}

test('a first caption takes its own direction in the panel preview and after Apply', t => {
  const { enter, frame, root, section, inspector } = page(t, { type: 'figure', src: '/sea.png' }, 'caption');
  const words = '12 סירות ליד Pier 3', caption = () => root().querySelector('figcaption');
  equal(caption(), null);
  enter(words);
  frame();
  equal(section.blocks[0].caption, undefined);
  deepEqual([caption().textContent, caption().dir], [words, 'auto']);
  inspector.submit(true);
  frame();
  equal(section.blocks[0].caption, words);
  deepEqual([caption().textContent, caption().dir], [words, 'auto']);
});

for (const [block, field, words, tag] of [
  [{ type: 'heading', text: 'Before', level: 3 }, 'heading', 'North shore', 'h3'],
  [{ type: 'paragraph', content: 'Before' }, 'text', 'First line\nSecond line', 'p'],
  [{ type: 'action', label: 'Before', href: '/start' }, 'label', 'Go there', 'a'],
  [{ type: 'action', text: 'Before', href: '/start' }, 'label', 'Start here', 'a'],
  [{ type: 'callout', title: 'Before', text: 'Open' }, 'title', 'New title', 'strong'],
  [{ type: 'callout', tone: 'metric', title: 'Before', text: 'Open' }, 'metricFigure', '48%', 'strong'],
  [{ type: 'quote', text: 'Before' }, 'quote', 'See you soon', 'blockquote p'],
  [{ type: 'quote', text: 'Speech' }, 'attribution', 'The guide', 'footer small'],
  [{ type: 'callout', text: 'Before' }, 'body', 'Come along', 'p'],
  [{ type: 'callout', tone: 'metric', title: '8', text: 'Old' }, 'metricLabel', 'Readers', 'p:last-child'],
  [{ type: 'figure', src: '/photo.png', alt: 'Picture' }, 'caption', 'Seen at sea', 'figcaption'],
  [{ type: 'image', src: '/photo.png', alt: 'Picture', caption: 'Before' }, 'caption', 'A boat', 'figcaption'],
]) {
  test(`${field} in ${tag}: the same words and type before Apply and after`, t => {
    const { calls, section, enter, root, frame, inspector, doc } = page(t, block, field);
    const image = root().querySelector('img'), before = structuredClone(section);
    const create = doc.createElement.bind(doc);
    let requests = 0;
    doc.createElement = (...args) => {
      if (args[0] === 'img') requests++;
      return create(...args);
    };
    enter(words);
    frame();
    doc.createElement = create;
    const run = root().querySelector(tag);
    if (field === 'attribution') ok(run.textContent.includes(words));
    else equal(run.textContent, words);
    equal(root().querySelector('img'), image);
    equal(requests, 0);
    deepEqual([calls, section], [[], before]);
    const copy = run.cloneNode(true);
    inspector.submit(true);
    frame();
    equal(calls.length, 1);
    ok(root().querySelector(tag).isEqualNode(copy));
  });
}

test('the frame uses the last letter only and never reads the page or redraws the other block', t => {
  const nested = { type: 'list', items: ['Tent'] };
  const list = { type: 'list', ordered: true, start: 9, items: ['Here', { content: 'Pack', children: [nested] }] };
  const { editor, frame, frames, enter, root, input, inspector, calls, window } = page(t, list, 'list-item', 1);
  const row = root().querySelector('ol > li:nth-child(2) > div');
  const other = editor.querySelector('[data-block-id=p1]');
  const watch = new window.MutationObserver(() => {});
  watch.observe(editor, { childList: true, characterData: true, subtree: true });
  Object.defineProperty(editor, 'section', { get() { throw Error('read the whole page'); } });
  enter('P');
  enter('Pa');
  enter('Pack this');
  equal(frames.length, 1);
  equal(row.textContent, 'Pack');
  frame();
  equal(row.textContent, 'Pack this');
  equal(root().querySelector('ol').start, 9);
  equal(root().querySelector('ul li').textContent, 'Tent');
  equal(editor.querySelector('[data-block-id=p1]'), other);
  const writes = watch.takeRecords();
  equal(writes.length, 1);
  equal(writes[0].target, row.firstChild);
  enter('');
  frame();
  equal(input.hasAttribute('data-invalid'), true, 'a sublist requires its own words');
  equal(row.textContent, 'Pack');
  inspector.escape(input);
  deepEqual([input.value, calls], ['Pack', []]);
});

test('an emptied required field shows the original. Escape restores it with no step', t => {
  const { root, frame, enter, input, calls, inspector } = page(t, { type: 'heading', heading: 'First' }, 'heading');
  const original = root().cloneNode(true);
  enter('A'.repeat(110));
  frame();
  equal(root().querySelector('h2').textContent.length, 110);
  enter('');
  frame();
  ok(root().isEqualNode(original));
  inspector.escape(input);
  frame();
  deepEqual([input.value, calls], ['First', []]);
  ok(root().isEqualNode(original));
});

test('newer words stay with their field through another edit, then disappear with the block', t => {
  const list = { type: 'list', items: ['First', 'Old'] };
  const { root, enter, frame, input, calls, replace } = page(t, list, 'list-item', 1);
  enter('Mine');
  frame();
  equal(root().querySelector('li:last-child').textContent, 'Mine');
  replace({ ...list, items: ['First', 'Theirs'] });
  frame();
  equal(input.value, 'Mine');
  equal(root().querySelector('li:last-child').textContent, 'Mine');
  enter('More');
  replace(null);
  frame();
  equal(root(), null);
  deepEqual(calls, []);
});

test('a new page can have the same id, and a frame still due belongs to the old page', t => {
  const { frame, enter, root, replace, inspector, calls } = page(t, { type: 'paragraph', text: 'First' }, 'text');
  enter('Mine');
  frame();
  equal(root().querySelector('p').textContent, 'Mine');
  enter('More');
  inspector.forget();
  replace({ type: 'paragraph', text: 'Another page' });
  frame();
  equal(root().querySelector('p').textContent, 'Another page');
  deepEqual(calls, []);
});

test('an open canvas text keeps its node and words', t => {
  const action = { type: 'action', label: 'Go', href: '/there' };
  const { root, frame, enter, calls, doc } = page(t, action, 'label');
  const text = doc.createElement('span');
  text.dataset.slot = 'agility-text';
  text.textContent = 'Still open';
  root().append(text);
  enter('New button');
  frame();
  equal(root().querySelector('a').textContent, 'Go');
  equal(text.isConnected, true);
  equal(text.textContent, 'Still open');
  text.remove();
  enter('Now closed');
  frame();
  equal(root().querySelector('a').textContent, 'Now closed');
  deepEqual(calls, []);
});

test('a bad address leaves the button as it was', t => {
  const { root, frame, enter, calls } = page(t, { type: 'action', label: 'Go', href: '/there' }, 'href');
  const before = root().cloneNode(true);
  enter('bad address');
  frame();
  ok(root().isEqualNode(before));
  deepEqual(calls, []);
});

test('Apply fits above the pinned line with the item, only on focus and only with room', t => {
  const { window, doc, panel, aside, input, frame, enter } = page(t, { type: 'list', items: ['A'] }, 'list-item');
  panel.classList.add('panel');
  Object.assign(aside.dataset, { line: 'wide', open: '' });
  Object.assign(aside.style, { position: 'sticky', bottom: '0px' });
  const line = panel.appendChild(doc.createElement('div'));
  line.dataset.slot = 'agility-line-actions';
  const style = window.getComputedStyle.bind(window);
  window.getComputedStyle = (el, pseudo) => pseudo ? { height: '0px' }
    : el === line ? { bottom: '0px' } : style(el);
  const rect = (el, top, height) => { el.getBoundingClientRect = () => new window.DOMRect(0, top, 500, height); };
  const scrolls = [];
  aside.scrollBy = how => scrolls.push(how.top);
  rect(aside, 560, 340);
  rect(line, 848, 52);
  rect(input.closest('ui-field'), 665, 58);
  rect(input, 685, 36);
  const apply = panel.querySelector('[aria-label=Apply] [data-slot=button]');
  rect(apply, 828, 36);
  keepSheetFocusInView(window, aside);
  input.focus();
  frame();
  deepEqual(scrolls, [16]);
  enter('New');
  frame();
  deepEqual(scrolls, [16]);
  enter('A');
  input.blur();
  rect(apply, 1000, 36);
  input.focus();
  frame();
  deepEqual(scrolls, [16]);
});

test('a list that wraps only rises by the new part under the sheet', t => {
  const { window, root, aside, frame, enter } = page(t, { type: 'list', items: ['One'] }, 'list-item');
  let resized = () => {}, high = 100, top = 450;
  const moves = [];
  window.ResizeObserver = class {
    constructor(run) { resized = run; }
    observe(node) { equal(node, root()); }
    disconnect() { resized = () => {}; }
  };
  aside.classList.add('inspector');
  aside.dataset.line = 'wide';
  aside.getBoundingClientRect = () => new window.DOMRect(0, 560, 500, 340);
  root().getBoundingClientRect = () => new window.DOMRect(0, top, 500, high);
  window.scrollBy = by => { moves.push(by.top); top -= by.top; };
  enter('One more line');
  frame();
  resized();
  deepEqual(moves, []);
  high += 30;
  resized();
  deepEqual(moves, [20]);
  top += 50;
  high += 30;
  resized();
  deepEqual(moves, [20], 'already under the sheet before this letter');
});

test('clearing a caption removes just its line, and typing it back restores the original', t => {
  const block = { type: 'figure', caption: 'On deck', src: '/deck.png', alt: 'Boat' };
  const { root, enter, frame, calls } = page(t, block, 'caption');
  const image = root().querySelector('img'), caption = root().querySelector('figcaption');
  enter('');
  frame();
  equal(root().querySelector('figcaption'), null);
  equal(root().querySelector('img'), image);
  enter('On deck');
  frame();
  equal(root().querySelector('figcaption'), caption);
  deepEqual(calls, []);
});
