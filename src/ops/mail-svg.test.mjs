import { deepEqual } from 'node:assert/strict';
import { test } from 'node:test';
import { evaluateMailMatrix } from './mail-matrix.js';
import { renderMailHtml } from './mail-render.js';
import { svgImages } from './mail-svg.js';

const image = (id, src) => ({ id, type: 'image', content: { src, alt: 'A mark' } });

test('Client support names each block whose image is an SVG, once, for the apps that do not draw it', () => {
  const html = renderMailHtml([image('logo', 'https://example.com/logo.SVG?v=2&amp;x=1'),
    image('photo', 'https://example.com/photo.png'), image('icon', 'https://example.com/icon.svg#mark'),
    image('fake', 'https://example.com/svg/photo.jpg?file=.svg')]);
  deepEqual(svgImages(html), ['logo', 'icon']);
  deepEqual(svgImages(undefined), []);
  const { blockers } = evaluateMailMatrix({ html });
  deepEqual(blockers.filter(({ feature }) => feature === 'svg-images').map(({ client, blockId }) => [client, blockId]),
    ['gmail-web', 'gmail-mobile', 'outlook-desktop'].flatMap((client) => [[client, 'logo'], [client, 'icon']]));
});
