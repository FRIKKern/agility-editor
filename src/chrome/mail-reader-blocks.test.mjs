// What an email reader gets that Web doesn't say: an image at a site path never loads in an inbox, and a block with
// no words draws an empty box or bar there, though /live and Terminal leave it out.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { inspectSection } from './mail-preview-view.js';

const inspect = (/** @type {any[]} */ blocks) =>
  inspectSection({ id: 'story', type: 'section', blocks }, undefined, blocks);
const intro = { id: 'intro', type: 'paragraph', text: 'Before the picture.' };

test('an image at a site path is named in the email\'s differences, with what to do', () => {
  const { findings } = inspect([intro, { id: 'mark', type: 'image', src: '/favicon.svg', alt: 'A small mark' },
    { id: 'plain', type: 'image', src: 'images/plain.png', decorative: true }]);
  deepEqual(findings, [
    { blockId: 'mark', message: 'Image “A small mark” is at /favicon.svg, which only works on the website, so it '
      + 'won’t load in the email. Give the image a full web address to show it.' },
    { blockId: 'plain', message: 'An image is at images/plain.png, which only works on the website, so it won’t '
      + 'load in the email. Give the image a full web address to show it.' },
  ]);
});

test('a site-path image is read against the page\'s https address, sent as that address and not listed', () => {
  const blocks = [intro, { id: 'mark', type: 'image', src: '/media/mark.png', alt: 'A small mark' },
    { id: 'bare', type: 'image', src: 'plain.png', alt: 'A plain one' }];
  const at = (pageUrl) => inspectSection({ id: 'story', type: 'section', pageUrl, blocks }, undefined, blocks);
  const sent = at('https://example.test/trail/notes');
  deepEqual(sent.findings, []);
  ok(sent.html.includes('<img src="https://example.test/media/mark.png" alt="A small mark"'), sent.html);
  ok(sent.html.includes('<img src="https://example.test/trail/plain.png" alt="A plain one"'), sent.html);
  // An http page address is not one an inbox will load from, so the author still hears about it.
  deepEqual(at('http://example.test/trail/').findings.map(({ blockId }) => blockId), ['mark', 'bare']);
});

test('an image at a full web address is not a difference', () => {
  const { html, findings } = inspect([intro, { id: 'mark', type: 'image', src: 'https://example.test/m.png',
    alt: 'A small mark' }]);
  deepEqual(findings, []);
  ok(html.includes('<img src="https://example.test/m.png" alt="A small mark"'));
});

test('a block with no words draws nothing in the email, as on /live and in Terminal', () => {
  const empty = [{ id: 'note', type: 'callout' }, { id: 'said', type: 'quote' }, { id: 'para', type: 'paragraph' },
    { id: 'list', type: 'list', items: [] }, { id: 'go', type: 'action', href: '/go' }];
  const { html, findings, envelope } = inspect([intro, ...empty]);
  for (const { id } of empty) ok(!html.includes(`data-block-id="${id}"`), `${id}: ${html}`);
  ok(html.includes('Before the picture.'));
  deepEqual(findings, []);
  equal(envelope?.multipart.plainText.body.trim().split('\n').at(-1), 'Before the picture.');
});
