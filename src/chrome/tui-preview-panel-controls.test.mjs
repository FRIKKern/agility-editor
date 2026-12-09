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
