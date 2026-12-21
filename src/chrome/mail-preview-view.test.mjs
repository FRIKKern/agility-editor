import assert from 'node:assert/strict';
import { test } from 'node:test';
import { nameDash } from './block-name.js';
import { gmailSizeCopy, inspectSection } from './mail-preview-view.js';
import { surfaceParity } from './surface-parity-checks.js';
import { shortCopy } from './surface-parity-words.js';

const intro = { id: 'intro', type: 'heading', heading: 'Intro', anchor: 'chapter' };
const jump = { id: 'jump', type: 'action', label: 'Read more', href: '#chapter' };
const inspect = (blocks) => inspectSection({ id: 'story', type: 'section', blocks }, undefined, blocks);

const DESCRIBED = 'Image shown as its description. '
  + 'Choose a readable image file or give it a web address.';

test('a missing anchor preserves the Email message and sends the action words as plain text', () => {
  const { html, findings } = inspect([intro, { ...jump, href: '#visit' }]);
  assert.match(html, /<h2 style="[^"]+" dir="auto">Intro<\/h2>/);
  assert.match(html, /<p dir="auto">Read more<\/p>/);
  assert.doesNotMatch(html, /#visit/);
  assert.deepEqual(findings, [{
    blockId: 'jump', fix: 'href', message: 'Links to #visit, which has no target in this email. Sent as plain text.',
  }]);
  // The row leads with the action's name, so the author reads the link's words once.
  assert.equal(nameDash('Read more', findings[0].message),
    'Read more — Links to #visit, which has no target in this email. Sent as plain text.');
});

/** A link inside another block (a hero) still names its words; an action's own row already does. */
const missing = (href, link = 'Links') => `${link} to ${href}, which has no target in this email. Sent as plain text.`;
const shared = (slug) => `Anchor “${slug}” is shared by several blocks, so it is left out of the email.`;

test('only explicit fragment targets count, including in nested actions', () => {
  const link = { ...jump, href: '#missing' };
  const hero = { id: 'hero', type: 'hero' };
  const ready = inspect([intro, jump]);
  assert.match(ready.html, / id="chapter"/);
  assert.deepEqual(ready.findings, []);
  for (const { blocks, href, words } of [
    { blocks: [{ ...hero, action: link }], href: '#missing', words: '“Read more” links' },
    { blocks: [{ ...hero, slots: { action: link } }], href: '#missing', words: '“Read more” links' },
    { blocks: [intro, { ...link, href: '#intro' }], href: '#intro' },
  ]) {
    const { html, findings } = inspect(blocks);
    assert.match(html, /<p dir="auto">Read more<\/p>/);
    assert.deepEqual(findings, [{ blockId: blocks.at(-1).id, message: missing(href, words), fix: 'href' }]);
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
  assert.equal(html.match(/<h2 style="[^"]+" dir="auto">Intro<\/h2>/g)?.length, 2);
  assert.match(html, /<p dir="auto">Read more<\/p>/);
  assert.doesNotMatch(html, / id="route-café"| href=/);
  assert.deepEqual(findings, [
    { blockId: 'intro', message: shared('route-café') },
    { blockId: 'second', message: shared('route-café') },
    { blockId: 'jump', message: `Links to ${href}, which matches multiple anchors in this email. Sent as plain text.` },
  ]);
});

test('email preview detects heading anchors that collide in UTF-8', () => {
  const { html, findings } = inspect([
    { ...intro, anchor: '\uD800' }, { ...intro, id: 'second', anchor: '\uFFFD' },
  ]);
  assert.match(html, /<h2 style="[^"]+" dir="auto">Intro<\/h2>/);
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
    const invalidUrl = { blockId: 'jump', fix: 'href', stops: true, message: href === null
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

const NO_ALT = 'has no alt text, so it is left out of the email. Add alt text to send it.';

test('an image without alt text is left out and listed once, keeping its anchor, while Email still builds', () => {
  const missingAlt = { id: 'missing-alt', type: 'figure', src: '/cover.png', alt: '', anchor: 'chapter' };
  const captioned = { id: 'captioned', type: 'figure', src: '/map.png', caption: 'The  trail map\n' };
  const decorative = { id: 'flourish', type: 'image', src: 'https://example.test/flourish.png', decorative: true };
  const img = { id: 'img', type: 'figure', alt: 'A square', src: 'data:image/png;base64,AAAA' };
  const broken = { ...jump, id: 'missing', href: '#missing' };
  const { html, findings } = inspect([broken, img, jump, missingAlt, captioned, decorative]);
  assert.match(html, /<td data-block-id="missing-alt" id="chapter"><p><\/p><\/td>/);
  assert.match(html, /<td data-block-id="captioned"><p dir="auto">The {2}trail map\n<\/p><\/td>/);
  assert.ok(html.includes('<td data-block-id="flourish"><img src="https://example.test/flourish.png" alt="" style="'));
  assert.match(html, /<a href="#chapter" style="[^"]*" dir="auto">Read more<\/a>/);
  assert.deepEqual(findings, [
    { blockId: 'missing', message: missing('#missing'), fix: 'href' },
    { blockId: 'img', message: DESCRIBED },
    { blockId: 'missing-alt', message: `An image ${NO_ALT}`, fix: 'alt' },
    { blockId: 'captioned', message: `Image “The trail map” ${NO_ALT}`, fix: 'alt' },
  ]);
  const parity = surfaceParity({ id: 'story', type: 'section', blocks: [intro, captioned] }).email;
  assert.deepEqual(parity, { state: 'differs',
    differences: [{ blockId: 'captioned', message: `Image “The trail map” ${NO_ALT}`, fix: 'alt' }] });
});

test('Email that cannot be built says so, rather than counting differences', () => {
  const hostile = { id: 'hostile', type: 'figure', src: 'javascript:alert(1)', alt: 'A trap' };
  const { html, findings } = inspect([intro, hostile]);
  assert.equal(html, '');
  assert.deepEqual(findings,
    [{ blockId: 'hostile', message: 'the URL is outside the allowed mail URL schemes', stops: true }]);
  const parity = surfaceParity({ id: 'story', type: 'section', blocks: [intro, hostile] }).email;
  assert.deepEqual(parity, { state: 'differs', differences: findings, blocked: true });
  // It names the block that stops it, as its Show button names it, else points to its preview's list.
  assert.equal(shortCopy(parity, '', new Map([['hostile', 'A trap']])), 'can’t be built until “A trap” is fixed');
  assert.equal(shortCopy(parity, ''), 'can’t be built until the issue its preview lists is fixed');
  assert.equal(shortCopy({ ...parity, blocked: undefined }, ''), '1 difference');
});

test('Email parity reports every omission and keeps the rendered preview', () => {
  const blocks = [intro, { id: 'line', type: 'divider' }, { id: 'clip', type: 'video' }, jump];
  const { html, findings } = inspect(blocks);
  const expected = ['line', 'clip'].map((blockId) => ({ blockId, message: 'not sent in email' }));
  assert.deepEqual(findings, expected);
  // The saved page's own preview sends the film's words instead (readerState), and tells the author so.
  assert.deepEqual(surfaceParity({ id: 'story', type: 'section', blocks }).email, { state: 'differs',
    differences: [expected[0], { blockId: 'clip', message: 'Uses plain text as an email fallback.' }] });
  assert.match(html, /<h2 style="[^"]+" dir="auto">Intro<\/h2>/);

  const empty = inspect(blocks.slice(1, 3));
  assert.equal(empty.omittedAll, true);
  assert.equal(empty.html, '');
  assert.deepEqual(empty.findings, expected);

  const broken = inspect([...blocks, { ...jump, id: 'broken', href: '#missing' }]);
  assert.match(broken.html, /<p dir="auto">Read more<\/p>/);
  assert.deepEqual(broken.findings, [...expected, { blockId: 'broken', message: missing('#missing'), fix: 'href' }]);
});

test('the Gmail size line is two sentences, with no "·" to dangle where a phone wraps it', () => {
  const size = (/** @type {number} */ bytes, /** @type {boolean} */ clipped) =>
    gmailSizeCopy({ bytes, limitBytes: 102400, remainingBytes: 102400 - bytes, clipped });
  assert.equal(size(2765, false), 'Gmail message size: 2.7 KB of 100 KB. Won’t be clipped.');
  assert.equal(size(110592, true), 'Gmail message size: 108 KB of 100 KB. May be clipped in Gmail.');
  assert.equal(gmailSizeCopy(undefined), 'Gmail message size unavailable until preview is ready.');
});
