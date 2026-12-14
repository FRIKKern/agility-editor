// BarkUI's own markup passes chrome-elements; the shapes the plant holds fail it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lint } from '../scripts/checks/chrome-elements.mjs';

test('real BarkUI part markup passes', () => {
  const markup = [
    '<ui-button><button data-slot="button" data-variant="solid" type="button">Publish</button></ui-button>',
    '<ui-button><button data-slot="button" type="button" aria-label="Bold"><svg></svg></button></ui-button>',
    '<ui-segmented-control aria-label="Frame"><ui-segmented-control-item data-checked>Wide</ui-segmented-control-item>',
    '<ui-segmented-control-indicator role="presentation"></ui-segmented-control-indicator></ui-segmented-control>',
    '<ui-field><ui-field-label>Slug</ui-field-label>',
    '<ui-textarea><textarea data-slot="textarea"></textarea></ui-textarea></ui-field>',
  ].join('\n');
  assert.deepEqual(lint(markup, 'src/chrome/ok.mjs'), []);
});

test('an unnamed button, a bare native control and a div with onclick fail', () => {
  const out = lint('<ui-button><button data-slot="button"></button></ui-button>\n<input>\n<div onclick="x()">', 'x');
  assert.equal(out.length, 3, out.join('; '));
});

test('a createElementNS control passes only as a slot appended to a ui-* part', () => {
  const ok = ["const host = doc.createElement('ui-input');", "const input = doc.createElementNS(XHTML, 'input');",
    "input.dataset.slot = 'input';", 'host.append(input);'].join('\n');
  assert.deepEqual(lint(ok, 'ok.js'), []);
  const bare = lint("const b = doc.createElementNS(XHTML, 'button');\nwrap.append(b);", 'bare.js');
  assert.match(bare.join(), /bare\.js:1: a native button made by createElementNS that is not a UI SDK slot/);
  const loose = lint(ok.replace("createElement('ui-input')", "createElement('div')"), 'loose.js');
  assert.match(loose.join(), /loose\.js:2: a native input slot made by createElementNS that is not put in a ui-\* /);
});

test('a createElementNS control cannot borrow a slot or a ui-* host from another block', () => {
  // The two bypasses #599's review found, beside the real code whose names they borrowed.
  const palette = ["function createFilter(doc) {", "  const host = doc.createElement('ui-input');",
    "  const input = doc.createElementNS(XHTML, 'input');", "  input.dataset.slot = 'input';", '  host.append(input);',
    '}', "export const addTo = (host, doc) => { const b = doc.createElementNS(XHTML, 'button'); "
    + "b.dataset.slot = 'button'; host.append(b); };"].join('\n');
  assert.deepEqual(lint(palette, 'palette.js'),
    ['palette.js:7: a native button slot made by createElementNS that is not put in a ui-* part']);
  const header = ['export function mountMore(doc) {', "  const trigger = doc.createElement('ui-popover-trigger');",
    "  const button = doc.createElementNS(XHTML, 'button');", "  button.dataset.slot = 'button';",
    '  trigger.append(button);', '}', 'export function addBare(doc, nav) {',
    "  const button = doc.createElementNS(XHTML, 'button');", '  nav.append(button);', '}'].join('\n');
  assert.deepEqual(lint(header, 'header.js'),
    ['header.js:8: a native button made by createElementNS that is not a UI SDK slot']);
  // assigned twice in its own block, a name no longer says which element it holds
  const twice = header.split('\n').slice(0, 6).join('\n').replace("  trigger.append(button);",
    "  button = doc.createElement('div');\n  trigger.append(button);");
  assert.deepEqual(lint(twice, 'twice.js'),
    ['twice.js:3: a native button made by createElementNS that is not a UI SDK slot']);
});
