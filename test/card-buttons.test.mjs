import { deepEqual, equal } from 'node:assert/strict';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import { renderLive } from '../scripts/lib/dev-live-page.mjs';
import { renderCanvas } from '../src/canvas/grid.js';
import { renderPageShape } from '../src/canvas/page-render.js';
import { createM1Page } from '../src/model/m1-page.js';

const book = { label: 'Book <now>', href: '/book?a=1&b=2' };

function check(t, block, expected) {
  const section = createM1Page();
  section.blocks = [{ id: 'offer', ...block }];
  section.layout.frames = { wide: { ref: true, cols: 1 } };
  const before = structuredClone(section);
  const page = renderPageShape({ id: 'home', draft: false, rev: '1', updatedAt: null, sections: [section],
    readingOrder: ['offer'], fields: [] });
  equal(page.status, 200);
  const { window } = new JSDOM(page.html);
  const live = new JSDOM(renderLive({ section }, 'wide')).window;
  t.after(() => { window.close(); live.close(); });
  const canvas = window.document.createElement('div');
  renderCanvas(canvas, section, 'wide', { selected: [], lifted: null });
  for (const root of [window.document, live.document, canvas]) {
    const lines = [...root.querySelectorAll('p, a')];
    deepEqual(lines.map(node => [node.textContent, node.getAttribute('href')]), expected);
    for (const a of root.querySelectorAll('a')) {
      if (root === canvas) equal(a.dispatchEvent(new window.MouseEvent('click', { cancelable: true })), false);
      else equal(a.dataset.print, a.getAttribute('href'));
    }
  }
  deepEqual(section, before);
}

test('each button follows its own card, including the leading slots', t => {
  check(t, { type: 'cards', slots: { title: 'Rail', action: { label: 'Plan', href: '/plan' } }, items: [
    { title: 'Ferry', body: 'Daily', action: book }, { title: 'Bus' },
    { slots: { title: 'Walk', action: [{ href: '/empty' }, { label: 'Map', href: '/map' },
      { label: 'Bad', href: 'javascript:alert(1)' }] } },
  ] }, [['Rail', null], ['Plan', '/plan'], ['Ferry', null], ['Daily', null], [book.label, book.href],
    ['Bus', null], ['Walk', null], ['Map', '/map']]);
});

test('a button alone keeps the collection on the page', t => {
  check(t, { type: 'cards', items: [{ action: book }] }, [[book.label, book.href]]);
});

test('a plain card title no longer hides its button', t => {
  check(t, { type: 'card', title: 'Ferry', action: book }, [['Ferry', null], [book.label, book.href]]);
});

test('a column keeps a card link but never substitutes a fallback for a field address', t => {
  const binding = { field: 'url', mode: 'link', fallback: '/old' };
  check(t, { type: 'columns', columns: [[{ type: 'cards', items: [
    { title: 'Ferry', action: { ...book, binding } }, { title: 'Rail', action: book },
  ] }]] }, [['Ferry', null], ['Rail', null], [book.label, book.href]]);
});
