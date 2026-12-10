import assert from 'node:assert/strict';
import { test } from 'node:test';
import { inspectSection } from './mail-preview-view.js';
import { surfaceParity } from './surface-parity-checks.js';

const intro = { id: 'intro', type: 'heading', heading: 'Intro', anchor: 'chapter' };
const jump = { id: 'jump', type: 'action', label: 'Read more', href: '#chapter' };
const inspect = (blocks) => inspectSection({ id: 'story', type: 'section', blocks }, undefined, blocks);

const DESCRIBED = 'Image shown as its description: an email cannot carry an image saved inside the page. '
  + 'Give the image a web address to show it.';

test('a missing anchor preserves the Email message and sends the action words as plain text', () => {
  const { html, findings } = inspect([intro, { ...jump, href: '#visit' }]);
  assert.match(html, /<h2>Intro<\/h2>/);
  assert.match(html, /<p>Read more<\/p>/);
  assert.doesNotMatch(html, /#visit/);
  assert.deepEqual(findings, [{
    blockId: 'jump', message: '“Read more” links to #visit, which has no target in this email. Sent as plain text.',
  }]);
});

const missing = (href) => `“Read more” links to ${href}, which has no target in this email. Sent as plain text.`;
const shared = (slug) => `Anchor “${slug}” is shared by several blocks, so it is left out of the email.`;

test('only explicit fragment targets count, including in nested actions', () => {
  const link = { ...jump, href: '#missing' };
  const hero = { id: 'hero', type: 'hero' };
  const ready = inspect([intro, jump]);
  assert.match(ready.html, / id="chapter"/);
  assert.deepEqual(ready.findings, []);
  for (const { blocks, href } of [
    { blocks: [{ ...hero, action: link }], href: '#missing' },
    { blocks: [{ ...hero, slots: { action: link } }], href: '#missing' },
    { blocks: [intro, { ...link, href: '#intro' }], href: '#intro' },
  ]) {
    const { html, findings } = inspect(blocks);
    assert.match(html, /<p>Read more<\/p>/);
    assert.deepEqual(findings, [{ blockId: blocks.at(-1).id, message: missing(href) }]);
  }
});

test('email preview accepts a heading anchor that matches the section id', () => {
  const { html, findings } = inspect([{ ...intro, anchor: 'story' }, { ...jump, href: '#story' }]);
  assert.equal(html.match(/ id="story"/g)?.length, 1);
  assert.match(html, /href="#story"/);
  assert.deepEqual(findings, []);
});

test('duplicate anchors and their ambiguous links fall back without hiding the message', () => {
  const targets = [{ ...intro, anchor: 'route-café' }, { ...intro, id: 'second', anchor: { slug: 'route-café' } }];
  const href = '#route-caf%C3%A9';
  const { html, findings } = inspect([...targets, { ...jump, href }]);
  assert.equal(html.match(/<h2>Intro<\/h2>/g)?.length, 2);
  assert.match(html, /<p>Read more<\/p>/);
  assert.doesNotMatch(html, / id="route-café"| href=/);
  assert.deepEqual(findings, [
    { blockId: 'intro', message: shared('route-café') },
    { blockId: 'second', message: shared('route-café') },
    { blockId: 'jump', message: `“Read more” links to ${href}, which matches multiple anchors in this email. `
      + 'Sent as plain text.' },
  ]);
});

test('email preview detects heading anchors that collide in UTF-8', () => {
  const { html, findings } = inspect([
    { ...intro, anchor: '\uD800' }, { ...intro, id: 'second', anchor: '\uFFFD' },
  ]);
  assert.match(html, /<h2>Intro<\/h2>/);
  assert.doesNotMatch(html, / id="\uFFFD"/);
  assert.deepEqual(findings, ['intro', 'second'].map((blockId) => ({ blockId, message: shared('\uFFFD') })));
});

test('email preview checks the hero action that appears in the HTML', () => {
  const { html, findings } = inspect([{
    id: 'hero', type: 'hero', anchor: 'chapter', action: jump,
    slots: { action: { ...jump, href: '#missing' } },
  }]);
  assert.match(html, /href="#chapter"/);
  assert.doesNotMatch(html, /#missing/);
  assert.deepEqual(findings, []);
});

test('email preview retains duplicate-anchor conflicts alongside invalid URLs', () => {
  const second = { ...intro, id: 'second' };
  const duplicates = [intro, second].map(({ id: blockId }) => ({ blockId, message: shared('chapter') }));
  for (const href of ['bad url', 'bad\u0000url', null]) {
    const action = { ...jump, href };
    // A link with no URL at all says so; a URL Email cannot carry is called disallowed.
    const invalidUrl = { blockId: 'jump', message: href === null
      ? 'the link has no URL yet; add one to send it in Email' : 'the URL is outside the allowed mail URL schemes' };
    for (const [blocks, expected] of [
      [[action, intro, second], [invalidUrl, ...duplicates]],
      [[intro, second, action], [...duplicates, invalidUrl]],
    ]) {
      const { html, findings } = inspect(blocks);
      assert.equal(html, '');
      assert.deepEqual(findings, expected);
    }
  }
});

test('a refused image keeps its row and anchor while the preview checks the other rows', () => {
  const missingAlt = { id: 'missing-alt', type: 'figure', src: '/cover.png', alt: '', anchor: 'chapter' };
  const img = { id: 'img', type: 'figure', alt: 'A square', src: 'data:image/png;base64,AAAA' };
  const broken = { ...jump, id: 'missing', href: '#missing' };
  const { html, findings } = inspect([broken, img, jump, missingAlt]);
  assert.equal(html, '');
  assert.deepEqual(findings, [
    { blockId: 'missing', message: missing('#missing') },
    { blockId: 'img', message: DESCRIBED },
    { blockId: 'missing-alt', message: 'A figure needs nonempty alt text.' },
  ]);
});

test('Email parity reports every omission and keeps the rendered preview', () => {
  const blocks = [intro, { id: 'line', type: 'divider' }, { id: 'clip', type: 'video' }, jump];
  const { html, findings } = inspect(blocks);
  const expected = ['line', 'clip'].map((blockId) => ({ blockId, message: 'not sent in email' }));
  assert.deepEqual(findings, expected);
  assert.deepEqual(surfaceParity({ id: 'story', type: 'section', blocks }).email,
    { state: 'differs', differences: expected });
  assert.match(html, /<h2>Intro<\/h2>/);

  const empty = inspect(blocks.slice(1, 3));
  assert.equal(empty.omittedAll, true);
  assert.equal(empty.html, '');
  assert.deepEqual(empty.findings, expected);

  const broken = inspect([...blocks, { ...jump, id: 'broken', href: '#missing' }]);
  assert.match(broken.html, /<p>Read more<\/p>/);
  assert.deepEqual(broken.findings, [...expected, { blockId: 'broken', message: missing('#missing') }]);
});
