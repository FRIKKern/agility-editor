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

// Each review case for #599 (two rounds): the createElementNS rule reads the parsed source and resolves names by scope.
const HOST = "function make(doc) {\n  const host = doc.createElement('ui-button');\n";
const SLOT = "  const b = doc.createElementNS(X, 'button');\n  b.dataset.slot = 'button';\n";
const LET = HOST.replace('const host', 'let host');
const REAL = "function filter(doc) {\n  const host = doc.createElement('ui-input');\n"
  + "  const i = doc.createElementNS(X, 'input');\n  i.dataset.slot = 'input';\n  host.append(i);\n}\n";
const ADD = "addTo = (host, doc) => { %; const b = doc.createElementNS(X, 'button'); b.dataset.slot = 'button'; "
  + 'host.append(b); };';
const SLOT_ = 'not a UI SDK slot', PART = 'not put in a ui-* part';
const CASES = [
  ['a parameter host (round 1)', REAL + ADD.replace('%; ', ''), 7, PART],
  ["another function's slot (round 1)", "function more(doc) {\n"
    + "  const trigger = doc.createElement('ui-popover-trigger');\n"
    + "  const button = doc.createElementNS(X, 'button');\n  button.dataset.slot = 'button';\n"
    + "  trigger.append(button);\n}\nfunction bare(doc, nav) {\n  const button = doc.createElementNS(X, 'button');\n"
    + '  nav.append(button);\n}', 8, SLOT_],
  ['1: a } in a regex literal', REAL + ADD.replace('%', 'const end = /^\\s*}/'), 7, PART],
  ['1: a } in a nested template', REAL + ADD.replace('%', 'const t = `${`}`}`'), 7, PART],
  ['2: host shadowed by a forEach parameter', `${HOST + SLOT}  [doc.body].forEach((host) => host.append(b));\n}`,
    3, PART],
  ['2: host shadowed by a function parameter', `${HOST + SLOT}  function put(host) { host.append(b); }\n`
    + '  put(doc.body);\n}', 3, PART],
  ['2: host shadowed by for…of', `${HOST + SLOT}  for (const host of [doc.body]) host.append(b);\n}`, 3, PART],
  ['3: let host &&=', `${LET + SLOT}  { host &&= doc.body; }\n  host.append(b);\n}`, 3, PART],
  ['3: let host destructured', `${LET + SLOT}  { [host] = [doc.body]; }\n  host.append(b);\n}`, 3, PART],
  ['3: let host set in a template', LET + SLOT + '  `${host = doc.body}`;\n  host.append(b);\n}', 3, PART],
  ['4: data-slot on a member chain', `${HOST}  const b = doc.createElementNS(X, 'button');\n`
    + "  o.b.dataset.slot = 'button';\n  host.append(b);\n}", 3, SLOT_],
  ['4: a member passed, b put elsewhere', `${HOST + SLOT}  host.append(o.b);\n  doc.body.append(b);\n}`, 3, PART],
];

test('a createElementNS slot passes only when its own binding is slotted and put in a const ui-* part', () => {
  assert.deepEqual(lint(`${HOST + SLOT}  host.append(b);\n}`, 'ok.js'), []);
  assert.deepEqual(lint(REAL, 'real.js'), []);
  for (const [name, code, line, why] of CASES) {
    const tag = why === PART ? 'native button slot' : 'native button';
    assert.deepEqual(lint(code, 'x.js'), [`x.js:${line}: a ${tag} made by createElementNS that is ${why}`], name);
  }
  assert.deepEqual(lint("const t = doc.createElementNS(X, tag);", 'tag.js'),
    ['tag.js:1: a createElementNS whose tag is not a literal']);
});
