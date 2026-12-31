import { deepEqual, equal } from 'node:assert/strict';
import { test } from 'node:test';
import { renderPageShape } from '../src/canvas/page-render.js';
import { buildSurfaceExport } from '../src/core/surface-export.js';
import { createM1Page } from '../src/model/m1-page.js';
import { renderMailPlainText } from '../src/ops/mail-envelope.js';
import { initialPage } from '../test-support/field-flow-service.mjs';
import { ownPage } from '../test-support/own-page.mjs';

const code = '  <b> &\n\n    a  + b\n';
const pageWith = (/** @type {object} */ given) => {
  const page = initialPage();
  page.draft = false;
  page.sections[0].blocks[1] = { type: 'code', id: 'p1', ...given };
  return page;
};
const published = (/** @type {object} */ page) => {
  const web = renderPageShape(page);
  equal(web.status, 200);
  return new DOMParser().parseFromString(web.html, 'text/html').querySelector('[data-block=p1]');
};

for (const key of ['content', 'text']) {
  test(`code in ${key} keeps its lines on the canvas and the published page`, async t => {
    const page = pageWith({ [key]: [{ type: 'text', value: '  <b> &' }, { text: '\n\n    a  + b\n' }] });
    const section = page.sections[0], before = structuredClone(section.blocks[1]);
    const { editor } = await ownPage(t, section);
    for (const node of [editor.querySelector('[data-block-id=p1] p'), published(page)]) {
      equal(node.textContent, code);
      equal(node.childElementCount, 0);
      equal(node.style.whiteSpace, 'pre-wrap');
    }
    deepEqual(editor.section.blocks[1], before);
    deepEqual(section.blocks[1], before);
  });
}

test('code with a piece from a field never shows the stored words', async t => {
  const bound = [{ type: 'text', value: 'old', binding: { field: 'city', mode: 'text' } }];
  for (const given of [{ content: bound }, { content: [{ text: 'City: ' }, { content: bound }] },
    { text: bound, content: [{ text: 'old' }] }]) {
    const page = pageWith(given);
    const { editor } = await ownPage(t, page.sections[0]);
    equal(editor.querySelector('[data-block-id=p1] p').textContent, 'Code');
    equal(published(page)?.textContent ?? '', '');
  }
  const block = { type: 'code', content: bound };
  equal(renderMailPlainText({ sections: [{ type: 'section', blocks: [block] }], fields: { city: 'London' } }), 'London');
});

test('plain text and the terminal take the same code as before', () => {
  equal(renderMailPlainText({ blocks: [{ type: 'code', text: 'OK', content: Array(65000).fill('x') }] }), 'OK');
  const page = createM1Page();
  for (const words of ['x'.repeat(32) + '\u1100\u1161', '// 설정 파일을 읽고 사용자 이름과 비밀 번호를 확인합니다'.normalize('NFD')]) {
    page.blocks[1] = { id: 'p1', type: 'code', content: [{ type: 'text', value: words }] };
    for (const cols of [40, 80, 120]) {
      const { tui } = buildSurfaceExport(page, { tui: { cols } });
      deepEqual(tui.findings, []);
      equal(typeof tui.frame, 'string');
    }
  }
});
