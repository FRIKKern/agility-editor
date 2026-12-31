import { equal, ok } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { mailCardTokens, output } from '../scripts/mail-card-tokens.mjs';
import { buildSurfaceExport } from '../src/core/surface-export.js';
import { createM1Page } from '../src/model/m1-page.js';
import { colour } from './bark-colour.mjs';

test('exported mail resolves the pinned Ember paper for clients without custom properties', () => {
  equal(readFileSync(output, 'utf8'), mailCardTokens());
  const paper = '#' + colour('--ui-background', 'ember', 'light')
    .map(channel => Math.round(255 * channel).toString(16).padStart(2, '0')).join('');
  const page = createM1Page();
  for (const frame of Object.values(page.layout.frames)) frame.places = {};
  const { html } = buildSurfaceExport(page, {
    emailTheme: { ink: [242, 242, 242], paper: [10, 10, 10] },
  }).email;
  ok(html);
  for (const tag of ['body', 'table']) {
    const style = html.match(new RegExp('<' + tag + ' [^>]*style="([^"]*)"'))?.[1];
    ok(style?.includes('background-color: ' + paper + ';'), tag);
    ok(style.includes('background-color: light-dark(' + paper + ','), tag);
  }
});
