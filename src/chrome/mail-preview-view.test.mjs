import assert from 'node:assert/strict';
import { test } from 'node:test';
import { inspectSection } from './mail-preview-view.js';
import { surfaceParity } from './surface-parity-checks.js';

const intro = { id: 'intro', type: 'heading', heading: 'Intro', anchor: 'chapter' };
const jump = { id: 'jump', type: 'action', label: 'Read more', href: '#chapter' };
const inspect = (blocks) => inspectSection({ id: 'story', type: 'section', blocks }, undefined, blocks);

const DESCRIBED = 'Image shown as its description: an email cannot carry an image saved inside the page. '
  + 'Give the image a web address to show it.';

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

test('email preview detects heading anchors that collide in UTF-8', () => {
  const { html, anchorConflict, findings } = inspect([
    { ...intro, anchor: '\uD800' }, { ...intro, id: 'second', anchor: '\uFFFD' },
  ]);
  assert.equal(html, '');
  assert.equal(anchorConflict, true);
  assert.deepEqual(findings, [{ blockId: 'second', message: 'Anchor "\uFFFD" has multiple targets' }]);
});

test('email preview checks the hero action that appears in the HTML', () => {
  const { html, anchorConflict, findings } = inspect([{
    id: 'hero', type: 'hero', anchor: 'chapter', action: jump,
    slots: { action: { ...jump, href: '#missing' } },
  }]);
  assert.match(html, /href="#chapter"/);
  assert.doesNotMatch(html, /#missing/);
  assert.equal(anchorConflict, false);
  assert.deepEqual(findings, []);
});

test('email preview retains duplicate-anchor conflicts alongside invalid URLs', () => {
  const second = { ...intro, id: 'second' };
  const duplicate = { blockId: 'second', message: 'Anchor "chapter" has multiple targets' };
  const invalidUrl = { blockId: 'jump', message: 'the URL is outside the allowed mail URL schemes' };
  for (const href of ['bad url', 'bad\u0000url', null]) {
    const action = { ...jump, href };
    for (const [blocks, expected] of [
      [[action, intro, second], [invalidUrl, duplicate]],
      [[intro, second, action], [duplicate, invalidUrl]],
    ]) {
      const { html, anchorConflict, findings } = inspect(blocks);
      assert.equal(html, '');
      assert.equal(anchorConflict, true);
      assert.deepEqual(findings, expected);
    }
  }
});

test('a refused image keeps its row and anchor while the preview checks the other rows', () => {
  const missingAlt = { id: 'missing-alt', type: 'figure', src: '/cover.png', alt: '', anchor: 'chapter' };
  const img = { id: 'img', type: 'figure', alt: 'A square', src: 'data:image/png;base64,AAAA' };
  const missing = { ...jump, id: 'missing', href: '#missing' };
  const { html, findings } = inspect([missing, img, jump, missingAlt]);
  assert.equal(html, '');
  assert.deepEqual(findings, [
    { blockId: 'missing', message: 'This link has no anchor target' },
    { blockId: 'img', message: DESCRIBED },
    { blockId: 'missing-alt', message: 'A figure needs nonempty alt text.' },
  ]);
  assert.equal(inspect([intro, missingAlt, jump]).anchorConflict, false, 'the render refusal still blocks export');
});

test('Email parity reports every omission and keeps the rendered preview', () => {
  const blocks = [intro, { id: 'line', type: 'divider' }, { id: 'clip', type: 'video' }, jump];
  const { html, findings, anchorConflict } = inspect(blocks);
  const expected = ['line', 'clip'].map((blockId) => ({ blockId, message: 'not sent in email' }));
  assert.deepEqual(findings, expected);
  assert.deepEqual(surfaceParity({ id: 'story', type: 'section', blocks }).email,
    { state: 'differs', differences: expected });
  assert.match(html, /<h2>Intro<\/h2>/);
  assert.equal(anchorConflict, false);

  const empty = inspect(blocks.slice(1, 3));
  assert.equal(empty.omittedAll, true);
  assert.equal(empty.html, '');
  assert.deepEqual(empty.findings, expected);

  const broken = inspect([...blocks, { ...jump, id: 'broken', href: '#missing' }]);
  assert.equal(broken.html, '');
  assert.deepEqual(broken.findings, [...expected, { blockId: 'broken', message: 'This link has no anchor target' }]);
});
