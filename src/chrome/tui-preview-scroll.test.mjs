import { deepEqual, doesNotMatch, equal, match, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { createTuiPreviewPanel } from './tui-preview-panel.js';

// Layout is modeled from the frame text: 10px per line, and a frame styled to 24 lines shows at most that many.
const LINE = 10;
const ROWS = 24;

class MockElement extends EventTarget {
  attrs = new Map();
  /** @type {MockElement[]} */ children = [];
  /** @type {MockElement | null} */ parentNode = null;
  dataset = {};
  textContent = '';
  tabIndex = -1;
  hidden = false;
  title = '';
  top = 0;
  clientWidth = 0;
  scrollWidth = 0;
  constructor(tagName) {
    super();
    this.tagName = tagName;
  }
  setAttribute(key, value) { this.attrs.set(key, value); }
  getAttribute(key) { return this.attrs.get(key) ?? null; }
  hasAttribute(key) { return this.attrs.has(key); }
  toggleAttribute(key, enabled) {
    if (enabled) this.setAttribute(key, '');
    else this.attrs.delete(key);
  }
  get firstElementChild() { return this.children[0] ?? null; }
  get isConnected() { return this.tagName === 'document' || Boolean(this.parentNode?.isConnected); }
  get scrollHeight() { return this.hidden ? 0 : this.textContent.split('\n').length * LINE; }
  get clientHeight() {
    const bounded = /max-block-size: 24lh; overflow: auto/.test(this.getAttribute('style') ?? '');
    return bounded ? Math.min(this.scrollHeight, ROWS * LINE) : this.scrollHeight;
  }
  get scrollTop() { return this.top; }
  set scrollTop(value) { this.top = Math.max(0, Math.min(value, this.scrollHeight - this.clientHeight)); }
  append(...nodes) {
    for (const node of nodes) {
      node.remove();
      node.parentNode = this;
      this.children.push(node);
    }
  }
  remove() {
    const parent = this.parentNode;
    if (parent) parent.children.splice(parent.children.indexOf(this), 1);
    this.parentNode = null;
  }
  querySelectorAll(selector) {
    const [, tag, attr, value] = /^([\w-]*)(?:\[([\w-]+)="([^"]*)"\])?$/.exec(selector);
    return this.children.flatMap((node) => [
      ...(!tag || node.tagName === tag) && (!attr || node.getAttribute(attr) === value) ? [node] : [],
      ...node.querySelectorAll(selector),
    ]);
  }
  querySelector(selector) { return this.querySelectorAll(selector)[0] ?? null; }
}

class MockParser {
  parseFromString(markup) {
    const body = new MockElement('body');
    const stack = [body];
    for (const token of markup.match(/<[^>]+>|[^<]+/g)) {
      if (token.startsWith('</')) stack.pop();
      else if (token.startsWith('<')) {
        const [, tag, attrs] = /^<([\w-]+)([^>]*)>$/.exec(token);
        const node = new MockElement(tag);
        for (const [, key, value] of attrs.matchAll(/([\w-]+)="([^"]*)"/g)) node.setAttribute(key, value);
        stack.at(-1).append(node);
        stack.push(node);
      } else stack.at(-1).textContent += token;
    }
    return { body };
  }
}

function mount() {
  const root = new MockElement('document');
  const doc = { defaultView: { DOMParser: MockParser }, importNode: (node) => node,
    createElement: (tag) => new MockElement(tag) };
  const calls = [];
  const panel = createTuiPreviewPanel(/** @type {Document} */ (/** @type {unknown} */ (doc)), {
    onSelectBlock: (id) => calls.push(id),
  });
  const element = /** @type {MockElement} */ (/** @type {unknown} */ (panel.element));
  root.append(element);
  const pre = element.querySelector('pre');
  return {
    ...panel, pre, calls,
    columns: (value) => element.querySelector('ui-segmented-control')
      .dispatchEvent(new CustomEvent('valuechange', { detail: { value } })),
    key(key, modifiers = {}) {
      return !pre.dispatchEvent(Object.assign(new Event('keydown', { cancelable: true }), { key, ...modifiers }));
    },
    /** The focused pane's lines, from its top border to its bottom border. */
    pane() {
      const lines = pre.textContent.split('\n');
      const start = lines.findIndex((line) => line.startsWith('┏'));
      return [start, start + lines.slice(start).findIndex((line) => line.startsWith('┗'))];
    },
    /** The frame lines inside the scrolled box. */
    shown: () => [pre.scrollTop / LINE, (pre.scrollTop + pre.clientHeight) / LINE - 1],
  };
}

const words = (n, seed) => Array.from({ length: n }, (_, i) => `${seed}${i}`).join(' ');
const blocks = Object.freeze(Array.from({ length: 14 }, (_, i) => Object.freeze(i % 4 === 0
  ? { type: 'heading', id: `h${i}`, heading: `Part ${i}`, level: 2 }
  : { type: 'paragraph', id: `p${i}`, text: words(i === 9 ? 260 : 24 + i * 4, `w${i}-`) })));
const ids = blocks.map(({ id }) => id);
const section = Object.freeze({ id: 'long', blocks });

/** @param {ReturnType<typeof mount>} p */
function assertShown(p) {
  const [top, bottom] = p.pane();
  const [first, last] = p.shown();
  ok(last - first + 1 <= ROWS, `the frame shows at most ${ROWS} lines, not ${last - first + 1}`);
  if (bottom - top + 1 > ROWS) equal(first, top, 'a pane taller than the box starts at its top border');
  else ok(first <= top && bottom <= last, `pane lines ${top}-${bottom} are outside the shown lines ${first}-${last}`);
}

test('keeps the keyboard-focused pane in a bounded frame and keeps every line in it', () => {
  const p = mount();
  p.sync({ section });
  match(p.pre.getAttribute('style'), /max-block-size: 24lh; overflow: auto/);
  ok(p.pre.scrollHeight / LINE > 4 * ROWS, 'the synthetic layout is several boxes tall');
  for (const id of ids.slice(1)) {
    equal(p.key('ArrowDown'), true);
    assertShown(p);
  }
  deepEqual(p.calls, ids.slice(1));
  equal(p.pre.textContent.match(/[┌┏]/gu)?.length, ids.length, 'one pane per block');
  for (const id of ids) doesNotMatch(p.pre.textContent, new RegExp(`\\b${id}\\b`), 'panes draw no block id');
  ok(p.pre.textContent.split('\n').every((line) => line.length === 80));
  const end = p.pre.scrollTop;
  equal(p.key('Tab'), false, 'Tab leaves the preview from the last pane');
  equal(p.pre.scrollTop, end);
  for (let i = 0; i < ids.length - 1; i += 1) {
    equal(p.key('ArrowUp'), true);
    assertShown(p);
  }
  equal(p.pre.scrollTop, 0);
  equal(p.key('Tab', { shiftKey: true }), false, 'Shift+Tab leaves the preview from the first pane');
});

test('moves the frame only as far as the focused pane needs', () => {
  const p = mount();
  p.sync({ section });
  p.key('ArrowDown');
  equal(p.pre.scrollTop, 0, 'a pane already shown does not scroll the frame');
  p.pre.scrollTop = 5 * LINE;
  p.key('ArrowUp');
  equal(p.pre.scrollTop, 0);
  for (let i = 0; i < 6; i += 1) p.key('ArrowDown');
  const [, bottom] = p.pane();
  equal(p.pre.scrollTop, (bottom + 1 - ROWS) * LINE, 'a pane below the box lands on its last line');
});

test('keeps the focused pane shown across width changes and read-only syncs', () => {
  const p = mount();
  p.sync({ section, readOnly: true, selectedBlockId: 'p13' });
  assertShown(p);
  for (const width of ['120', '100', '80']) {
    p.columns(width);
    assertShown(p);
    ok(p.pre.textContent.split('\n').every((line) => line.length === Number(width)));
  }
  p.sync({ section, readOnly: true, selectedBlockId: 'p9' });
  assertShown(p);
  deepEqual(p.calls, []);
});

test('a re-sync of the same block and width keeps the reader\'s own scroll', () => {
  const p = mount();
  p.sync({ section, selectedBlockId: 'p9' });
  assertShown(p);
  const [top] = p.pane();
  p.pre.scrollTop = (top + 30) * LINE;
  const read = p.pre.scrollTop;
  p.sync({ section, selectedBlockId: 'p9' });
  equal(p.pre.scrollTop, read, 'the same focus does not snap back to the pane');
  p.sync({ section, selectedBlockId: 'p13' });
  assertShown(p);
  p.columns('120');
  assertShown(p);
});

test('a save with a return path while editing outside Terminal leaves its scroll alone', () => {
  const p = mount();
  const visit = { section, selectedBlockId: 'p13', previousIds: ids.slice(0, -1).reverse() };
  p.sync(visit);
  assertShown(p);
  p.pre.scrollTop = LINE;
  p.sync({ ...visit, section: { ...section } });
  equal(p.pre.scrollTop, LINE);
  p.sync({ section });
  equal(p.pre.scrollTop, LINE, 'ending the visit does not turn a save into a new request');
});

test('a row added above a checklist moves the marker without pulling the reader back', () => {
  const p = mount();
  const kit = { id: 'kit', type: 'list', task: true, items: ['Map', 'Water'] };
  const draw = text => p.sync({ selectedBlockId: 'kit', selectedItem: 1, previousIds: ['above'],
    section: { id: 'trip', blocks: [...blocks, { id: 'above', type: 'paragraph', text }, kit] } });
  draw('Trail');
  const row = Number(p.pre.dataset.focusLine);
  assertShown(p);
  p.pre.scrollTop = LINE;
  p.pre.dispatchEvent(new Event('wheel'));
  draw('Trail '.repeat(15));
  equal(Number(p.pre.dataset.focusLine), row + 1);
  equal(p.pre.scrollTop, LINE);
});

test('only an offered width changes the rendered frame', () => {
  const p = mount();
  p.sync({ section });
  for (const [width, fits] of [[100, 100], [120, 120], [90, 120], [80, 80]]) {
    p.columns(String(width));
    const style = p.pre.getAttribute('style');
    match(style, /^max-block-size: 24lh; overflow: auto; background: /);
    match(style, new RegExp(`font-size: clamp\\(0\\.625rem, .* / ${fits} / .*1rem\\);`));
    // Each end's cover scrolls with the text (local); the shades under them stay at the frame's edges.
    equal(p.pre.getAttribute('style').match(/no-repeat local, /g)?.length, 2, 'a shade at each edge');
    ok(p.pre.textContent.split('\n').every((line) => line.length === fits), 'the frame text uses the offered width');
  }
});

test('the audit reports horizontal scrolling at the current width', () => {
  const p = mount();
  const status = p.element.querySelector('[role="status"]');
  p.pre.clientWidth = 400;
  p.pre.scrollWidth = 480;
  p.sync({ section });
  equal(status.textContent, 'Keyboard order looks good. Scroll sideways to see all 80 characters.');
  p.columns('120');
  equal(status.textContent, 'Keyboard order looks good. Scroll sideways to see all 120 characters.');
  p.pre.clientWidth = 800;
  p.sync({ section });
  equal(status.textContent, 'Keyboard order looks good. Terminal layout looks good.');
});

test('a short checklist has room below its border and a tall one starts at the first line when it can', () => {
  const p = mount();
  const show = count => {
    const items = Array.from({ length: count }, (_, i) => 'Task ' + i);
    const kit = { id: 'kit', type: 'list', task: true, items };
    p.sync({ section: { id: 'pack', blocks: [...blocks, kit, { ...blocks[1], id: 'after' }] },
      selectedBlockId: 'kit', selectedItem: 1, opening: true });
  };
  show(3);
  const [first, last] = p.shown(), [top, bottom] = p.pane();
  ok(first <= top && last > bottom);
  show(42);
  equal(p.shown()[0], p.pane()[0]);
  ok(Number(p.pre.dataset.focusLine) <= p.shown()[1]);
});

test('a tall checklist reveals the task itself after wrapping and nested tasks', () => {
  const p = mount();
  const items = Array.from({ length: 45 }, (_, i) => ({ text: 'Walk ' + i, checked: i % 2 === 0 }));
  Object.assign(items[1], { text: words(90, 'path'), children: [{ type: 'list', task: true, items: ['Boots'] }] });
  p.sync({ section: { id: 'pack', blocks: [{ id: 'kit', type: 'list', task: true, items }] },
    selectedBlockId: 'kit', selectedItem: 37 });
  for (const width of ['80', '120']) {
    p.columns(width);
    const at = p.pre.textContent.split('\n').findIndex(line => line.includes('☐ Walk 37'));
    const [first, last] = p.shown();
    ok(at > ROWS && first <= at && at <= last, `task at ${at} in ${first}–${last}`);
    equal(p.pre.dataset.focusLine, String(at));
  }
});
