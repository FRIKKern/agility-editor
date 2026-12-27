import { deepEqual, equal } from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { createTuiPreviewPanel } from './tui-preview-panel.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');
const section = { id: 'guide', blocks: [{ type: 'heading', id: 'title', heading: 'Trail guide', level: 1 }] };

test('a host may put the width field beside the panel, where it keeps working until destroy', () => {
  const { document, CustomEvent } = new JSDOM('<!doctype html><main></main><aside></aside>').window;
  const [host, elsewhere] = [document.querySelector('main'), document.querySelector('aside')];
  /** @type {number[]} */ const widths = [];
  const panel = createTuiPreviewPanel(document, { onWidthChange: (cols) => widths.push(cols) });
  const { element, controls } = panel;
  const control = controls.querySelector('ui-segmented-control');
  const choose = (/** @type {string} */ value) => control.dispatchEvent(new CustomEvent('valuechange',
    { detail: { value } }));
  const lineLength = () => element.querySelector('pre').textContent.split('\n')[0].length;
  equal(controls.parentNode, element);
  equal(controls.localName, 'ui-field');
  host.append(element);
  panel.sync({ section });
  host.prepend(controls);
  choose('120');
  deepEqual([widths, lineLength()], [[120], 120], 'beside the panel, a new width redraws the frame');
  elsewhere.append(controls);
  choose('100');
  deepEqual([widths, lineLength()], [[120], 120], 'anywhere else it is not the panel\'s any more');
  host.prepend(controls);
  panel.destroy();
  deepEqual([controls.parentNode, element.parentNode], [null, null]);
});

test('loaded fonts refresh the audit when only the text width changes', async () => {
  const { document } = new JSDOM('<!doctype html>').window;
  const fonts = new EventTarget();
  const ready = new Promise((resolve) => { fonts.addEventListener('ready', resolve, { once: true }); });
  Object.defineProperty(document, 'fonts', { value: Object.assign(fonts, { ready }) });
  const panel = createTuiPreviewPanel(document);
  document.body.append(panel.element);
  const pre = panel.element.querySelector('pre');
  const audit = panel.element.querySelector('[role=status]');
  const fit = 'Keyboard order looks good. Terminal layout looks good.';
  const scroll = 'Keyboard order looks good. Scroll sideways to see all 80 characters.';
  let scrollWidth = 800;
  Object.defineProperties(pre, { clientWidth: { value: 800 }, scrollWidth: { get: () => scrollWidth } });
  panel.sync({ section });
  equal(audit.textContent, fit);
  scrollWidth = 810;
  fonts.dispatchEvent(new Event('ready'));
  await ready;
  equal(audit.textContent, scroll);
  scrollWidth = 800;
  fonts.dispatchEvent(new Event('loadingdone'));
  equal(audit.textContent, fit);
  panel.destroy();
});

test('the width choices read as short numbers on one row, each named with its unit', () => {
  const { document } = new JSDOM('<!doctype html>').window;
  const { controls } = createTuiPreviewPanel(document);
  deepEqual([...controls.querySelectorAll('ui-segmented-control-item')]
    .map((item) => [item.textContent, item.getAttribute('aria-label')]),
  [['48', '48 characters'], ['80', '80 characters'], ['100', '100 characters'], ['120', '120 characters']]);
});

test('a narrow frame opens compact until the author chooses a width', t => {
  const { window } = new JSDOM('<!doctype html>');
  t.after(() => window.close());
  const doc = window.document;
  /** @type {number[]} */ const widths = [];
  const panel = createTuiPreviewPanel(doc, { onWidthChange: cols => widths.push(cols) });
  doc.body.append(panel.element);
  const pre = panel.element.querySelector('pre'), control = panel.controls.querySelector('ui-segmented-control');
  const columns = () => pre.textContent.split('\n')[0].length;
  let room = 340;
  Object.defineProperties(pre, { clientWidth: { get: () => room }, scrollWidth: { get: () => columns() * 6 } });
  const open = () => panel.sync({ section, opening: true });
  open();
  deepEqual([columns(), control.getAttribute('value'), widths], [48, '48', [48]]);
  room = 800;
  open();
  equal(columns(), 80);
  room = 340;
  open();
  control.dispatchEvent(new window.CustomEvent('valuechange', { detail: { value: '100' } }));
  panel.sync({ section });
  open();
  deepEqual([columns(), widths], [100, [48, 80, 48, 100]]);
});
