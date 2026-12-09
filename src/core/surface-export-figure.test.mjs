import { equal, match } from 'node:assert/strict';
import { test } from 'node:test';
import { createM1Page } from '../model/m1-page.js';
import { buildSurfaceExport } from './surface-export.js';

test('exports the empty image slot and its caption as separate Terminal text', () => {
  const section = createM1Page();
  section.blocks[2] = { id: 'img', type: 'figure', caption: 'Add a feature image' };
  const { tui } = buildSurfaceExport(section);
  equal(tui.ir.nodes.find(({ id }) => id === 'img').fallback.alt, 'No image yet');
  match(tui.frame, /Add a feature image/);
  match(tui.frame, /\[figure: No image yet\]/);
});
