// What an email reader gets for a card's title and a picture: the title is a paragraph, as /live draws it, so the
// heading outlines agree; the plain-text part says a picture is one, "[Image: …]", and a decorative one not at all.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { inspectSection } from './mail-preview-view.js';

const inspect = (/** @type {any[]} */ blocks) =>
  inspectSection({ id: 'story', type: 'section', blocks }, undefined, blocks);
const plain = (/** @type {any[]} */ blocks) => inspect(blocks).envelope?.multipart.plainText.body.trim().split('\n');
const intro = { id: 'intro', type: 'heading', text: 'Plot news', level: 2 };

test('a card\'s title is a paragraph in the email, as on /live; the page\'s own heading stays a heading', () => {
  const { html, findings } = inspect([intro,
    { id: 'tools', type: 'cards', items: [{ title: 'Tool library', text: 'Borrow a spade.' }] }]);
  deepEqual(findings, []);
  const headings = [...html.matchAll(/<(h[1-6]) style="[^"]+" dir="auto">([^<]*)/g)];
  deepEqual(headings.map(([, tag, words]) => [tag, words]), [['h2', 'Plot news']]);
  ok(html.includes('<td data-block-id="tools"><p dir="auto">Tool library</p><p dir="auto">Borrow a spade.</p>'), html);
});

test('the plain text marks a picture "[Image: alt]" and says nothing for a decorative one', () => {
  const lines = plain([intro,
    { id: 'logo', type: 'image', src: 'https://example.test/logo.png', alt: 'Our logo, redrawn' },
    { id: 'swirl', type: 'image', src: 'https://example.test/swirl.png', alt: 'A swirl', decorative: true },
    { id: 'map', type: 'figure', src: 'https://example.test/map.png', alt: 'The plots', caption: 'Plot map' }]);
  deepEqual(lines?.filter((line) => line.trim()), ['Plot news', '[Image: Our logo, redrawn]', '[Image: The plots]',
    'Plot map']);
  equal(lines?.some((line) => line.includes('swirl') || line.includes('A swirl')), false);
});

test('on a page with no address, a site-path image reads "[Image: alt]" in the plain text, as any image does', () => {
  const lines = plain([intro, { id: 'beds', type: 'image', src: '/beds.png', alt: 'Raised beds' }]);
  deepEqual(lines?.filter((line) => line.trim()), ['Plot news', '[Image: Raised beds]']);
});
