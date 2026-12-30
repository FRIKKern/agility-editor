// Check Next's document and the Astro page wiring without a framework build. The separate M4.3
// build check covers each compiled document and card contrast. No browser paint or CSS cascade here.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { BARKUI } from '../starters/barkui.mjs';
import { siteDocument } from '../starters/next/lib/agility.mjs';

test('Next puts both card fills and the shared palette before page CSS', () => {
  const css = '.note { color: var(--ui-foreground); }';
  const html = siteDocument({ title: 'Note', css, body: '<p>Note</p>' });
  const style = html.match(/<style>([^]*?)<\/style>/)?.[1] ?? '';
  for (const name of ['--ui-muted', '--ui-muted-hover', '--ui-foreground']) {
    assert.ok(style.includes(name + ': light-dark('), name);
  }
  assert.equal(style, BARKUI + css);
});

test('Astro prepends the shared palette to the stylesheet it emits', () => {
  const file = new URL('../starters/astro/src/pages/[...path].astro', import.meta.url);
  const [, script, page] = readFileSync(file, 'utf8').split(/^---$/m);
  assert.match(script, /^import \{ BARKUI \} from '\.\.\/\.\.\/\.\.\/barkui\.mjs';$/m);
  assert.match(script, /^answer\.css = BARKUI \+ answer\.css;$/m);
  assert.match(page, /<style is:inline set:html=\{answer\.css\}><\/style>/);
});
