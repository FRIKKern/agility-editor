import assert from 'node:assert/strict';
import { test } from 'node:test';
import { inspectSection } from './mail-preview-view.js';

const intro = { id: 'intro', type: 'heading', heading: 'Intro', anchor: 'chapter' };
const jump = { id: 'jump', type: 'action', label: 'Read more', href: '#chapter' };
const inspect = (blocks) => inspectSection({ id: 'story', type: 'section', blocks }, undefined, blocks);

test('email preview requires unique explicit fragment targets', () => {
  const link = { ...jump, href: '#missing' };
  const hero = { id: 'hero', type: 'hero' };
  const ready = inspect([intro, jump]);
  assert.match(ready.html, / id="chapter"/);
  assert.deepEqual(ready.findings, []);
  for (const blocks of [[{ ...hero, action: link }], [{ ...hero, slots: { action: link } }],
    [intro, { ...link, href: '#intro' }]]) {
    const { html, findings } = inspect(blocks);
    assert.equal(html, '');
    assert.deepEqual(findings, [{ blockId: blocks.at(-1).id, message: 'This link has no anchor target' }]);
  }
});

test('email preview accepts a heading anchor that matches the section id', () => {
  const { html, anchorConflict, findings } = inspect([{ ...intro, anchor: 'story' }, { ...jump, href: '#story' }]);
  assert.equal(html.match(/ id="story"/g)?.length, 1);
  assert.match(html, /href="#story"/);
  assert.deepEqual(findings, []);
  assert.equal(anchorConflict, false);
});

test('email preview reports a conflict for duplicate rendered heading anchors', () => {
  const { html, anchorConflict, findings } = inspect([intro, { ...intro, id: 'second' }, jump]);
  assert.equal(html, '');
  assert.equal(anchorConflict, true);
  assert.deepEqual(findings, [
    { blockId: 'second', message: 'Anchor "chapter" has multiple targets' },
    { blockId: 'jump', message: 'This link matches multiple anchors' },
  ]);
});
