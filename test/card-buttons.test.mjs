import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { renderLive } from '../scripts/lib/dev-live-page.mjs';
import { renderPageShape } from '../src/canvas/page-render.js';
import { view } from '../test-support/held-saves.mjs';
import { pageWith } from '../test-support/old-words.mjs';

const book = { label: 'Book', href: '/book' };
const links = node => [...node.querySelectorAll('a')].map(a => [a.textContent, a.getAttribute('href')]);

function surfaces(block) {
  const section = pageWith({ id: 'b', ...block }), before = structuredClone(section);
  const doc = view.document, editor = doc.createElement('bp-agility');
  doc.body.replaceChildren(editor);
  editor.section = section;
  const page = renderPageShape({ id: 'trip', draft: false, rev: '1', updatedAt: null, sections: [section],
    readingOrder: ['top', 'b', 'last'], fields: [], values: {} });
  equal(page.status, 200);
  const read = html => {
    const template = doc.createElement('template');
    template.innerHTML = html;
    return template.content.querySelector('[data-block=b]');
  };
  const roots = [editor.querySelector('[data-block-id=b]').firstElementChild,
    read(page.html), read(renderLive({ section }, 'wide'))];
  deepEqual(section, before);
  deepEqual(editor.section, before);
  return roots;
}

test('each offer keeps its own button after its words, including the leading slots', () => {
  const roots = surfaces({ type: 'cards', slots: { title: 'Ferry', action: book }, items: [
    { title: 'Bus', text: 'Daily', body: 'Old', action: { text: 'Ride', href: '/bus' } },
    { slots: { title: 'Train', body: 'Noon', action: [{ label: 'Buy', href: '/rail' }, book] } },
  ] });
  for (const root of roots) {
    deepEqual([...root.querySelectorAll('article')].map(card => [card.textContent, links(card)]), [
      ['FerryBook', [['Book', '/book']]], ['BusDailyRide', [['Ride', '/bus']]],
      ['TrainNoonBuyBook', [['Buy', '/rail'], ['Book', '/book']]],
    ]);
  }
});

test('a button alone reaches readers and stays out of the canvas tab order', () => {
  const roots = surfaces({ type: 'cards', items: [{ action: book }] });
  for (const root of roots) {
    ok(root);
    deepEqual(links(root), [['Book', '/book']]);
  }
  equal(roots[0].querySelector('a').tabIndex, -1);
});

test('a plain card title keeps its button without revealing the old slot title or hidden body', () => {
  for (const root of surfaces({ type: 'card', title: 'Ferry', slots: { title: 'Old', body: 'Private', action: book } })) {
    equal(root.textContent, 'FerryBook');
    deepEqual(links(root), [['Book', '/book']]);
  }
});

test('only visible actions contribute words and only safe destinations become links', () => {
  const missing = { ...book, label: 'Old', binding: { field: 'missing', mode: 'link' } };
  const action = [{ href: '/blank' }, { label: 'Wait' }, { label: 'Stop', href: 'javascript:alert(1)' },
    missing, { ...book, label: 'A < B', binding: { field: 'route', fallback: '/next' } }];
  for (const root of surfaces({ type: 'cards', items: [{ title: 'Trip', action },
    { action: missing, slots: { action: book } }, { action: { ...book, hidden: true } },
    { title: 'Private', action: book, binding: { field: 'missing' } }] })) {
    equal(root.textContent, 'TripWaitStopA < B');
    deepEqual(links(root), [['A < B', '/next']]);
  }
});

test('a collection keeps its plain introduction only when no title or body supplants it', () => {
  for (const root of surfaces({ type: 'cards', text: 'Next sailing', slots: { action: book } })) {
    equal(root.textContent, 'Next sailingBook');
  }
  for (const root of surfaces({ type: 'cards', title: 'Old', slots: { body: 'Daily', action: book } })) {
    equal(root.textContent, 'DailyBook');
  }
});
