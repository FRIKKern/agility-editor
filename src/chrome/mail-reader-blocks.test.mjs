// What an email reader gets that Web doesn't say: an image at a site path loads in an inbox only at the page's https
// address, and a block with no words drew an empty box or bar there, though /live and Terminal leave it out.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { inspectSection } from './mail-preview-view.js';

const inspect = (/** @type {any[]} */ blocks) =>
  inspectSection({ id: 'story', type: 'section', blocks }, undefined, blocks);
const intro = { id: 'intro', type: 'paragraph', text: 'Before the picture.' };

// A site-path image by the page's address: none (nothing in the editor writes one) stays quiet, http is listed with
// what to do, https goes out at that address.
const sitePaths = [intro, { id: 'mark', type: 'image', src: '/media/mark.png', alt: 'A small mark' },
  { id: 'plain', type: 'image', src: 'plain.png', decorative: true }];
const at = (/** @type {string | undefined} */ pageUrl) => inspectSection(
  { id: 'story', type: 'section', ...(pageUrl && { pageUrl }), blocks: sitePaths }, undefined, sitePaths);

test('a site-path image on a page with no address is sent as it is and not listed', () => {
  const { html, findings } = at(undefined);
  deepEqual(findings, []);
  ok(html.includes('<img src="/media/mark.png" alt="A small mark"'), html);
});

test('a site-path image on a page with an http address is listed, with what to do', () => {
  deepEqual(at('http://example.test/trail/').findings, [
    { blockId: 'mark', message: 'Image “A small mark” is at /media/mark.png, which only works on the website, so it '
      + 'won’t load in the email. Give the image a full web address to show it.' },
    { blockId: 'plain', message: 'An image is at plain.png, which only works on the website, so it won’t '
      + 'load in the email. Give the image a full web address to show it.' },
  ]);
});

test('a site-path image is read against the page\'s https address, sent at that address and not listed', () => {
  const { html, findings } = at('https://example.test/trail/notes');
  deepEqual(findings, []);
  ok(html.includes('<img src="https://example.test/media/mark.png" alt="A small mark"'), html);
  ok(html.includes('<img src="https://example.test/trail/plain.png" alt=""'), html);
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
