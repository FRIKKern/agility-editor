import { deepEqual, equal } from 'node:assert/strict';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import { renderLive } from '../scripts/lib/dev-live-page.mjs';
import { renderCanvas } from '../src/canvas/grid.js';
import { renderPageShape } from '../src/canvas/page-render.js';
import { article } from '../test-support/held-article.mjs';

const heading = 'Free entry', text = 'On Mondays';

function check(t, words, expected, values = {}) {
  const section = article(1);
  section.blocks = [{ id: 'b0', type: 'hero', ...words }];
  const fields = [{ name: 'day', title: 'Day', type: 'string' }];
  const page = { id: 'home', rev: '1', draft: false, updatedAt: null, sections: [section],
    fields, values, readingOrder: ['b0'] };
  const before = structuredClone(page);
  const { window } = new JSDOM(renderLive({ section, fields, values }, 'wide'));
  t.after(() => window.close());
  const { document } = window, canvas = document.createElement('div');
  renderCanvas(canvas, section, 'wide', { selected: [], fields, values });
  const site = document.createElement('div'), result = renderPageShape(page);
  equal(result.status, 200);
  deepEqual(result.readingOrder, ['b0']);
  site.innerHTML = result.html;
  deepEqual(page, before);
  for (const root of [site, canvas, document]) {
    const block = root.querySelector('[data-slot=agility-block]');
    equal(block?.dataset.slot, 'agility-block');
    deepEqual([...block.querySelectorAll('summary,h1,h2,h3,h4,h5,h6,p')].map(n => [n.localName, n.textContent]), expected);
    equal(block.textContent, expected.map(line => line[1]).join(''));
    equal(block.querySelector('em'), null);
  }
}

test('a stored Hero keeps its level and puts its own introduction below the heading', t => {
  check(t, { heading, level: 3, text }, [['h3', heading], ['p', text]]);
  check(t, { title: heading, text }, [['h2', heading], ['p', text]]);
  const content = '<em>Monday</em> & Friday';
  check(t, { heading, content }, [['h2', heading], ['p', content]]);
});

test('a Hero takes the introduction from the field or its fallback, never the replaced words', t => {
  const hero = { heading, text: 'Old', binding: { field: 'day', mode: 'text', fallback: text } };
  check(t, hero, [['h2', heading], ['p', 'Friday']], { day: 'Friday' });
  check(t, hero, [['h2', heading], ['p', text]]);
});

test('a Hero inside an expandable uses the same field, fallback and empty value as one outside', t => {
  const hero = { id: 'inside', type: 'hero', heading, text: 'Old', binding: { field: 'day', fallback: text } };
  const more = { type: 'expandable', summary: 'More', blocks: [hero] };
  const lines = [['summary', 'More'], ['h2', heading]];
  check(t, more, [...lines, ['p', 'Friday']], { day: 'Friday' });
  check(t, more, [...lines, ['p', text]]);
  check(t, more, lines, { day: '' });
});

test('one line stays one line, including an old copy on an ordinary heading', t => {
  for (const saved of [{}, { text: heading }, { content: ' Free  entry ' }, { text: '', content: 'Old' },
    { text: 42 }, { type: 'heading', text: 'Old', content: 'Older' }]) {
    check(t, { heading, ...saved }, [['h2', heading]]);
  }
  check(t, { text }, [['p', text]]);
});

test('a field fills the introduction below a Hero title', t => {
  const hero = { title: heading, level: 3, text: 'Old', binding: { field: 'day', mode: 'text', fallback: text } };
  check(t, hero, [['h3', heading], ['p', 'Friday']], { day: 'Friday' });
  check(t, hero, [['h3', heading], ['p', text]]);
  check(t, hero, [['h3', heading]], { day: heading });
});

for (const key of ['heading', 'title']) test(`an unfilled introduction leaves the Hero ${key}`, t => {
  const hero = { [key]: heading, content: 'Old', binding: { field: 'day', mode: 'text' } };
  check(t, hero, [['h2', heading]]);
  check(t, hero, [['h2', heading]], { day: '' });
});
