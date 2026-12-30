// A constructed colour can pass a scan of source literals. Check the actual CSS before token substitution.
import { deepEqual, equal, match, ok } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { resolveAsset } from '../scripts/lib/barkui-serve.mjs';
import { colourValues } from '../scripts/lib/css-colours.mjs';
import { LIVE_CSS } from '../scripts/lib/dev-live-page.mjs';
import { SITE_CSS } from '../src/canvas/page-css.js';
import { CANVAS_WORDS, PAPER } from '../src/canvas/prose.js';
import { BARKUI } from '../starters/barkui.mjs';

const root = new URL('../node_modules/@barkpark/barkui/', import.meta.url);
const tokens = readFileSync(new URL('tokens.css', root), 'utf8');
const ember = /\[data-skin="ember"\][^{]*\{[^}]*--bark-base-background: light-dark\((hsl\([^)]+\))/.exec(tokens)?.[1];

test('canvas, live and site emit token references even when the paper is assembled in JavaScript', () => {
  const light = 'var(--agility-paper-light, var(--ui-background))';
  equal(PAPER, `var(--agility-paper, light-dark(${light}, var(--ui-background)))`);
  for (const [name, css] of [['canvas', CANVAS_WORDS], ['live', LIVE_CSS], ['site', SITE_CSS]]) {
    deepEqual(colourValues(name, css), []);
    ok(css.includes(PAPER), name);
  }
});

test('the served tokens and the standalone starter palette use the pinned Ember light surface', () => {
  const mounts = new Map([['/barkui/', fileURLToPath(root)]]);
  const asset = resolveAsset({ mounts }, '/barkui/tokens.css');
  ok(asset && ember);
  const css = asset.body.toString();
  ok(css.startsWith(tokens));
  for (const sheet of [css, BARKUI]) {
    match(sheet, /:root\s*\{[^}]*--agility-paper-light:/);
    equal(/--agility-paper-light:\s*([^;]+);/.exec(sheet)?.[1], ember);
  }
});

test('the no-colour check sees a computed colour in the final CSS', () => {
  const hex = [253, 252, 251].map(channel => channel.toString(16)).join('');
  const changed = CANVAS_WORDS.replace(PAPER, `light-dark(#${hex}, var(--ui-background))`);
  deepEqual(colourValues('canvas', changed), ['canvas:1: a hex colour']);
});
