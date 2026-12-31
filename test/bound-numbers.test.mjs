import { deepEqual, equal, match } from 'node:assert/strict';
import { test } from 'node:test';
import { renderPageShape } from '@agility/editor/render';
import { mountPreviewRegion } from '../src/chrome/preview-region.js';
import { MAIL_PREVIEW, TUI_PREVIEW } from '../src/chrome/surface-switch.js';
import { createSurfaceParity } from '../src/chrome/surface-parity-checks.js';
import { buildSurfaceExport } from '../src/core/surface-export.js';
import { plainText } from '../src/ops/mail-plain-text.js';
import { initialPage } from '../test-support/field-flow-service.mjs';
import { view } from '../test-support/held-saves.mjs';
import { mailBody } from '../test-support/mail-frame.mjs';
import { ownPage } from '../test-support/own-page.mjs';

const fields = [{ name: 'count', title: 'Count', type: 'number' }];
const html = source => new view.DOMParser().parseFromString(source, 'text/html');
const cell = doc => doc.querySelector('td[data-block-id=h1]')?.textContent;
const number = frame => frame.split('\n')[2].slice(1, -1).trim();

function preview(kind, section, values, list = fields) {
  const p = mountPreviewRegion(view.document.createElement('div'), kind, 'preview');
  p.sync(section, list, values);
  p.setOpen(true);
  return p.region;
}

function stock(type, binding = { field: 'count', mode: 'value' }) {
  const section = initialPage().sections[0];
  section.blocks[0] = { id: 'h1', type, text: '25', binding };
  return section;
}

for (const [type, count] of [['counter', 0], ['counter', -1], ['counter', 1e21], ['field-bound', 0]]) {
  test(`${type} shows ${count} on the canvas, Web, Terminal and Email`, async t => {
    const section = stock(type), values = { count }, was = structuredClone(section);
    const p = await ownPage(t, section, { fields, values });
    const page = { ...initialPage(), draft: false, sections: [section], fields, values };
    const web = renderPageShape(page);
    equal(web.status, 200);
    const terminal = preview(TUI_PREVIEW, section, values);
    const mail = preview(MAIL_PREVIEW, section, values);
    const { email, tui } = buildSurfaceExport(section, { doc: values, schema: { type: 'page', fields },
      emailTheme: { ink: [255, 255, 255], paper: [0, 0, 0] } });
    deepEqual(section, was);
    deepEqual(p.editor.section.blocks[0], was.blocks[0]);
    deepEqual([p.editor.querySelector('[data-block-id=h1]').textContent,
      html(web.html).querySelector('[data-block=h1]').textContent, number(terminal.querySelector('pre').textContent),
      cell(mailBody(mail)), number(tui.frame), cell(html(email.html)), plainText(section, values).split('\n')[0]],
      Array(7).fill(String(count)));
  });
}

test('Email uses the declared number even when the binding omits its mode', () => {
  const s = stock('field-bound', { field: 'count' });
  equal(cell(mailBody(preview(MAIL_PREVIEW, s, { count: 0 }))), '0');
  equal(createSurfaceParity(s, fields, { count: '0' })().email.blocked, true);
});

test('Email refuses a string in a number field and still shows a real false', () => {
  const s = stock('field-bound');
  const { email } = createSurfaceParity(s, fields, { count: '0' })();
  equal(email.blocked, true);
  match(email.differences[0].message, /wrong stored type/);
  const bool = [{ ...fields[0], type: 'boolean' }];
  equal(cell(mailBody(preview(MAIL_PREVIEW, s, { count: false }, bool))), 'false');
});

test('a missing number still leaves a placeholder and Stop filling restores the own text', async t => {
  const p = await ownPage(t, stock('counter'), { fields, values: {} });
  const text = () => p.editor.querySelector('[data-block-id=h1]').textContent;
  equal(text(), '[Count: no value yet]');
  p.editor.values = { count: 0 };
  p.editor.focusBlock('h1');
  p.document.querySelector('#field-binding [aria-label="Stop filling this block"] [data-slot=button]').click();
  await p.s.settle();
  deepEqual(p.s.page.section.blocks[0], { id: 'h1', type: 'counter', text: '25' });
  equal(text(), '25');
});
