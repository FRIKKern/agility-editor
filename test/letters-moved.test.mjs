// rad 161, funn 1-2
import { equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { quiet } from '../test-support/held-saves.mjs';
import { add, at, doc, type } from '../test-support/insert-letters.mjs';
const field = x => x.editor.querySelector(`[data-block-id="${x.id}"] textarea[data-slot=agility-text]`);
const alert = x => x.editor.querySelector('[data-slot=agility-status]')?.textContent ?? '';
const warned = x => /not written/i.test(x.note() + alert(x));
function state(t, x) {
  t.diagnostic(`selected=${x.editor.selected} focus=${at().localName}#${at().closest('[data-block-id]')?.dataset.blockId}` +
    ` field=${JSON.stringify(field(x)?.value)} stored=${JSON.stringify(x.words())} bar=«${x.note()}» alert=«${alert(x)}»`);
  ok(x.words() !== undefined, 'heading inserted');
}
for (const letters of ['', 'Op']) test(`1 editoren flyttes mens appen svarer, bokstaver «${letters}»`, async t => {
  const x = add('heading'); type(letters);
  doc.body.appendChild(doc.createElement('section')).appendChild(x.editor);
  await quiet(); await x.yes(); state(t, x);
  if (!letters) { ok(at() === field(x), 'feltet aapnes ved ja'); return; }
  ok(field(x)?.value === 'Op' || x.words() === 'Op' || warned(x), 'ordene er borte uten varsel');
});
for (const partial of [true, false]) test(`2 Op, tekstfelt og tilbake, en: ${partial ? 'partial' : 'all'}`, async t => {
  const x = add('heading'), button = at(); type('Op');
  const input = doc.body.appendChild(doc.createElement('input'));
  input.focus(); equal(at(), input);
  button.focus(); equal(at(), button); type('en');
  await x.yes(); state(t, x);
  equal(input.value, '');
  const kept = x.words() === 'Open' || field(x)?.value === 'Open';
  if (partial) ok(x.words() !== 'Op' || kept || warned(x), 'halvt lagret uten varsel');
  else ok(kept || warned(x), 'Open missing without warning');
});
