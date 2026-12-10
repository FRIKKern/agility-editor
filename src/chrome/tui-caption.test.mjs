// A Terminal image's caption reads once: with no alt text, the stand-in says so rather than repeating the caption
// the pane's label already shows.
import { deepEqual, equal } from 'node:assert/strict';
import { test } from 'node:test';
import { renderTuiFrame, validateTuiFrame } from '../ops/tui-render.js';
import { project } from './tui-project.js';

const CAPTION = 'The Old Library, side entrance.';
const section = (/** @type {Record<string, unknown>} */ image) => ({ type: 'section', id: 's', blocks: [
  { id: 'pic', type: 'image', src: 'https://example.com/library.png', caption: CAPTION, ...image }] });

/** The frame's rows inside the pane's border, as a reader sees them, and the frame check's findings. */
function frame(/** @type {Record<string, unknown>} */ image) {
  const { panes, blocks } = project(/** @type {any} */ (section(image)), { cols: 80, readOnly: true }, undefined);
  const text = renderTuiFrame(panes, { cols: 80, sectionId: 's' });
  const rows = text.split('\n').slice(1, -1).map((row) => row.slice(1, -1).trim());
  return { rows, findings: validateTuiFrame(text, 80, { blocks, focusId: 'pic' }) };
}

test('an image with no alt text shows its caption once, below a stand-in that says it has no description', () => {
  for (const alt of [undefined, '', '  ']) {
    const { rows, findings } = frame({ alt });
    deepEqual(rows, ['[image: no description]', CAPTION], JSON.stringify(alt));
    deepEqual(findings, []);
  }
  deepEqual(frame({ alt: '', decorative: true }).rows, ['[image: decorative]', CAPTION]);
});

test('an image with alt text keeps it in the stand-in, its caption below', () => {
  const { rows, findings } = frame({ alt: 'A stone doorway' });
  deepEqual(rows, ['[image: A stone doorway]', CAPTION]);
  deepEqual(findings, []);
  equal(frame({ alt: CAPTION }).rows.filter((row) => row.includes(CAPTION)).length, 2, 'alt is its own words');
});
