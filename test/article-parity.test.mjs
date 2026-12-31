import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { renderLive } from '../scripts/lib/dev-live-page.mjs';
import { startPage } from '../scripts/lib/start-page.mjs';
import { renderSitePage } from '../scripts/lib/site-live.mjs';
import { renderPageShape } from '../src/canvas/page-render.js';
import { createM1Page } from '../src/model/m1-page.js';
import { createController } from '../src/element/controller.js';
import { articleColumn, articleLook } from '../src/model/article.js';
import { validateSection } from '../src/model/place.js';

const editor = readFileSync(new URL('../src/chrome/layout.css', import.meta.url), 'utf8');

test('only article blocks get the centered measure, action inset and caption face in the editor', () => {
  const rules = /\[data-article\] > \[data-slot=agility-block\] \{([\s\S]*?)\n\}/.exec(editor)?.[1] ?? '';
  for (const value of ['var(--agility-column)', 'var(--inset)', 'var(--cap)']) {
    assert.ok(rules.includes(value), value);
    assert.ok(!editor.replace(rules, '').includes(value), 'unguarded ' + value);
  }
});

function mixedPage() {
  const plain = createM1Page();
  plain.id = 'plain';
  for (const block of plain.blocks) block.id = 'plain-' + block.id;
  for (const frame of Object.values(plain.layout.frames)) {
    frame.places = Object.fromEntries(Object.entries(frame.places).map(([id, place]) => ['plain-' + id, place]));
  }
  const sections = [startPage(), plain];
  const published = renderPageShape({ id: 'mixed', draft: false, rev: '1', updatedAt: '2026-12-01T10:00:00Z',
    sections, fields: [], readingOrder: sections.flatMap(s => s.blocks.map(b => b.id)) });
  assert.equal(published.status, 200);
  const parts = sections.map(section => ({ slot: 'main', section }));
  const live = renderSitePage({ page: { title: 'Test' }, parts }, {}, null, '');
  return { live, site: published.css + published.html };
}

for (const [name, page] of Object.entries(mixedPage())) {
  test(name + ' applies the ordinary body size even beside an article', () => {
    const sections = [...page.matchAll(/<section [^>]*data-section="([^"]+)"([^>]*)>/g)];
    assert.deepEqual(sections.map(m => [m[1], m[2].includes('data-article')]), [['s1', true], ['plain', false]]);
    const rule = /\[data-section\]:not\(\[data-article\]\)\s*\{([^}]+)\}/.exec(page)?.[1] ?? '';
    assert.match(rule, /--agility-type-body:\s*1rem;/);
    assert.match(rule, /font-size:\s*var\(--agility-type-body\)/);
  });
}

// A block may grow over its neighbour, but no move lays it there: then there is no step to undo, and Undo takes the one
// before it, which put the two beside each other.
for (const [name, id, key, shiftKey, expected, words] of /** @type {const} */ ([
  ['the image grows one column into its neighbour', 'img', 'ArrowRight', true, [6, 5, 9, 14], /^9 columns wide/],
  ['the action is not moved into its neighbour', 'a1', 'ArrowLeft', false, [8, 13, 9, 21],
    /^That would cover Image “.+”\.$/],
])) {
  test(name + ', and the page does not go back to an article', () => {
    /** @type {string[]} */ const said = [];
    const ctrl = createController({
      getFrame: () => 'wide', isReadOnly: () => false, onRender() {}, onSyncChrome() {}, onSyncSelection() {},
      onFocusSelected() {}, onSay: (text) => { said.push(text); }, onPreview() {}, onEmit(type, detail) {
        if (type === 'error') assert.fail(detail.message);
      },
    });
    ctrl.setSection(startPage());
    function lift(block, arrow, count, shift = false) {
      ctrl.select([block]);
      ctrl.handleKey({ key: ' ' });
      for (let i = 0; i < count; i++) ctrl.handleKey({ key: arrow, shiftKey: shift });
      ctrl.handleKey({ key: ' ' });
      ctrl.finishKeyRun();
    }
    const area = block => ctrl.section.layout.frames.wide.places[block].area;
    lift('img', 'ArrowLeft', 8, true);
    lift('a1', 'ArrowLeft', 8, true);
    lift('a1', 'ArrowRight', 8);
    assert.equal(articleColumn(ctrl.section), true);
    lift('a1', 'ArrowUp', 1);
    assert.deepEqual(area('img'), [6, 5, 9, 13]);
    assert.deepEqual(area('a1'), [8, 13, 9, 21]);
    assert.equal(articleColumn(ctrl.section), false);
    ctrl.select([id]);
    ctrl.handleKey({ key, shiftKey, altKey: true });
    assert.match(said.at(-1) ?? '', words);
    ctrl.finishKeyRun();
    assert.deepEqual(area(id), expected);
    assert.deepEqual(validateSection(ctrl.section), []);
    assert.equal(articleColumn(ctrl.section), false);
    for (const frame of ['wide', 'compact']) {
      assert.match(renderLive({ section: ctrl.section }, frame), /<section [^>]*data-article\b/, 'the look stays');
    }
    const steps = shiftKey ? [['undo', false], ['undo', true], ['redo', false], ['redo', false]]
      : [['undo', true], ['redo', false]];
    for (const [step, active] of steps) {
      assert.ok(ctrl[/** @type {'undo' | 'redo'} */ (step)]());
      assert.equal(articleColumn(ctrl.section), active);
    }
  });
}

test('row overlap within the same column still fits, including a narrower image', () => {
  const page = startPage();
  page.layout.frames.wide.places.img.area = [6, 6, 10, 20];
  assert.equal(articleColumn(page), true);
});

test('malformed places cannot throw during article detection', () => {
  const page = startPage();
  for (const bad of [null, {}, { area: null }, { area: [1] }]) {
    page.layout.frames.wide.places.img = bad;
    assert.equal(articleColumn(page), false);
    assert.equal(articleLook(page), true, 'the look is the saved choice alone');
  }
});
