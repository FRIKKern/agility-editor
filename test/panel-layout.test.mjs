// The real panel in jsdom, and the rules the browser uses to lay it out. Pixels need a browser.
import { deepEqual, doesNotMatch, equal, match, ok } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { panelPage } from '../test-support/panel-page.mjs';
import { colour, ratio } from './bark-colour.mjs';

const page = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const sheet = readFileSync(new URL('../src/chrome/writing-page.css', import.meta.url), 'utf8');
const panel = page.slice(page.indexOf('[data-slot=agility-block-inspector] {'), page.indexOf('.inspector:has'));

test('Row and Column start together even with a status or error under Row', (t) => {
  const i = panelPage(t);
  i.select('img');
  i.press('Layout');
  const row = i.box('row').closest('ui-field'), col = i.box('col').closest('ui-field');
  ok(row.querySelector('[data-slot=agility-place-said]:empty'));
  equal(row.parentElement, col.parentElement);
  equal(row.parentElement.style.alignItems, 'flex-start');
  match(sheet, /\[data-slot=agility-place-said\]:empty\s*\{\s*position: absolute/);
  i.type('row', '0');
  ok(row.hasAttribute('invalid'));
  equal(col.hasAttribute('invalid'), false);
});

test('off buttons have muted ink on their own face in both schemes, except after a failed save', (t) => {
  const face = sheet.match(/--face: light-dark\(var\((--[\w-]+)\), var\((--[\w-]+)\)\)/);
  ok(face);
  const disabled = sheet.slice(sheet.indexOf('&[data-disabled]'), sheet.indexOf('& :is(.top, [data-slot=agility-bar])'));
  match(disabled, /background: var\(--bark-button-bg\)/);
  match(disabled, /color: var\(--ui-muted-foreground\)/);
  match(disabled, /#draft-error:not\(:empty, \[data-saving\]\).*color: var\(--ui-foreground\)/);
  match(disabled, /forced-colors: active.*color: GrayText !important/);
  match(sheet, /& h3 \{[^}]*color: var\(--bark-inverse-muted-pressed\)/);
  for (const [scheme, ground] of [['light', face[1]], ['dark', face[2]]]) {
    const bg = colour(ground, 'neutral', scheme);
    const off = colour('--ui-muted-foreground', 'neutral', scheme);
    const full = colour('--ui-foreground', 'neutral', scheme);
    t.diagnostic(scheme + ' off ' + ratio(off, bg).toFixed(2) + ', failed save ' + ratio(full, bg).toFixed(2));
    ok(ratio(off, bg) >= 4.5 && ratio(full, bg) >= 7);
  }
});

test('the picture wraps by available room and keeps the order of fields and buttons', (t) => {
  const i = panelPage(t);
  i.select('img');
  i.press('Details');
  const fields = ['src', 'alt', 'caption'].map(name => i.box(name).closest('ui-field'));
  const group = fields[0].parentElement;
  deepEqual([...group.querySelectorAll('input[name]')].map(box => box.name), ['src', 'alt', 'caption']);
  const choose = i.button('Choose image…'), apply = i.button('Apply');
  ok(fields[0].contains(choose) && (choose.compareDocumentPosition(apply) & 4));
  match(panel, /& > div \{ display: flex; flex-wrap: wrap; align-items: flex-start/);
  deepEqual(fields.map(field => field.style.flexBasis), ['', '15rem', '15rem']);
  const picture = sheet.slice(sheet.indexOf('[data-block-type=figure]'));
  match(picture, /flex: 1 1 31rem/);
  match(picture, /~ \[data-slot=agility-block-actions\][^{]*\{\s*flex: none; align-self: flex-end/);
  i.press('Details');
  equal(fields[1].style.flexBasis, '14rem');
  i.press('Details');
  equal(fields[1].style.flexBasis, '15rem');
});

test('typing leaves the page ground inside the focus ring, grey belongs to read-only fields', () => {
  const fields = panel.slice(panel.indexOf('& :is(input,textarea) {'));
  match(fields, /background: var\(--ui-background\)/);
  match(fields, /&:focus \{[^}]*outline: 2px solid var\(--ui-ring-border\)/);
  doesNotMatch(fields, /&:focus \{[^}]*background/);
  match(fields, /&:read-only \{ background: var\(--bark-highlight\)/);
});
