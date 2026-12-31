import { deepEqual, equal } from 'node:assert/strict';
import { test } from 'node:test';
import { renderPageShape } from '../src/canvas/page-render.js';
import { project } from '../src/chrome/tui-project.js';
import { buildSurfaceExport } from '../src/core/surface-export.js';
import { createM1Page } from '../src/model/m1-page.js';
import { renderMailPlainText } from '../src/ops/mail-envelope.js';
import { renderTuiFrame, validateTuiFrame } from '../src/ops/tui-render.js';
import { initialPage } from '../test-support/field-flow-service.mjs';
import { ownPage } from '../test-support/own-page.mjs';

const code = '  <b> &\n\n    a  + b\n';
for (const key of ['content', 'text']) {
  const page = initialPage();
  page.draft = false;
  const section = page.sections[0];
  const block = section.blocks[1] = { type: 'code', id: 'p1',
    [key]: [{ type: 'text', value: '  <b> &' }, { text: '\n\n    a  + b\n' }] };

  test(`code in ${key} keeps its lines on the canvas and published page`, async t => {
    const before = structuredClone(block);
    const { editor } = await ownPage(t, section);
    const web = renderPageShape(page);
    equal(web.status, 200);
    const doc = new DOMParser().parseFromString(web.html, 'text/html');
    for (const node of [editor.querySelector('[data-block-id=p1] p'), doc.querySelector('[data-block=p1]')]) {
      equal(node.textContent, code);
      equal(node.childElementCount, 0);
      equal(node.style.whiteSpace, 'pre-wrap');
    }
    deepEqual(editor.section.blocks[1], before);
    deepEqual(block, before);
  });

  test(`the terminal keeps indentation and blank lines in ${key} code`, () => {
    const cols = 80, { panes, blocks } = project(section, { cols, readOnly: true }, undefined);
    const frame = renderTuiFrame(panes.filter(p => p.id === 'p1'), { cols });
    deepEqual(frame.split('\n').slice(1, -1).map(row => row.slice(4, -1).trimEnd()), code.split('\n'));
    deepEqual(validateTuiFrame(frame, cols, { blocks: blocks.filter(b => b.id === 'p1') }), []);
    const wide = createM1Page();
    wide.blocks[1] = block;
    const { tui } = buildSurfaceExport(wide, { tui: { cols: 120 } });
    deepEqual(tui.findings, []);
    equal(tui.frame?.includes('  <b> &'), true);
  });

  test(`plain text keeps both pieces of ${key} code`, () => {
    equal(renderMailPlainText({ sections: [{ type: 'section', blocks: [block] }] }), code);
  });
}
