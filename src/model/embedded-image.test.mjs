import { equal } from 'node:assert/strict';
import { test } from 'node:test';
import { createM1Page } from './m1-page.js';
import { embeddedImageWords } from './embedded-image.js';

test('an embedded PNG or GIF is named by its kind and size in pixels', () => {
  const start = createM1Page().blocks.find(({ type }) => type === 'figure').src;
  equal(embeddedImageWords(start), 'Embedded image (PNG, 360 × 240)');
  equal(embeddedImageWords(` ${start} `), 'Embedded image (PNG, 360 × 240)');
  const gif = 'data:image/gif;base64,R0lGODlhAgABAIAAAAAAAP///yH5BAEAAAAALAAAAAACAAEAAAICBAoAOw==';
  equal(embeddedImageWords(gif), 'Embedded image (GIF, 2 × 1)');
});

test('other kinds, or bytes that do not say their size, are named by kind alone', () => {
  equal(embeddedImageWords('data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ=='), 'Embedded image (JPEG)');
  equal(embeddedImageWords('data:image/svg+xml;utf8,<svg/>'), 'Embedded image (SVG)');
  equal(embeddedImageWords('data:image/png;base64,iVBO'), 'Embedded image (PNG)', 'too short to hold a header');
  equal(embeddedImageWords('data:image/png;base64,!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!'), 'Embedded image (PNG)');
  equal(embeddedImageWords('data:image/x-icon;base64,AAA='), 'Embedded image (X-ICON)');
});

test('a URL, a non-image data URL or no source is not an embedded image', () => {
  for (const src of ['/media/start-shape.png', 'https://example.test/a.png', 'data:text/plain,hi', '', undefined]) {
    equal(embeddedImageWords(src), '');
  }
});
