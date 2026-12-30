import assert from 'node:assert/strict';
import test from 'node:test';
import { renderMailHtml, validateMailHtml } from './mail-render.js';

const title = { id: 'headline', type: 'card', sourceType: 'heading', content: { level: 1, heading: 'Updates' } };
const figure = {
  id: 'cover', type: 'card', sourceType: 'figure',
  content: { child: { src: '/media/cover.png', alt: 'An open book' }, caption: 'This month' },
};
const accept = (html) => assert.deepEqual(validateMailHtml(html), { ok: true, findings: [] });

test('an image without alt text is left out, keeping its caption, and its row says why', () => {
  for (const alt of [undefined, '', ' \t\u00a0\u200b']) {
    /** @type {any[]} */ const fallbacks = [];
    const media = { ...figure, content: { ...figure.content, child: { src: '/media/cover.png', alt } } };
    const html = renderMailHtml([title, media], { fallbacks });
    accept(html);
    assert.doesNotMatch(html, /<img/);
    assert.match(html, /<td data-block-id="cover"><p dir="auto">This month<\/p><\/td>/);
    assert.deepEqual(fallbacks, [{ blockId: 'cover', kind: 'image-no-alt', label: 'This month' }]);
  }
  /** @type {any[]} */ const fallbacks = [];
  const bare = { id: 'pic', type: 'image', content: { src: 'data:image/png;base64,AAAA', anchor: 'pic' } };
  const html = renderMailHtml([bare], { fallbacks });
  assert.match(html, /<td data-block-id="pic" id="pic"><p><\/p><\/td>/);
  assert.deepEqual(fallbacks, [{ blockId: 'pic', kind: 'image-no-alt', label: '' }]);
  // A field with an address of its own is that picture, not the one stored in the block.
  const filled = { id: 'pic', type: 'image', content: { alt: 'A boat', src: '/old.png', binding: { field: 'photo' } },
    boundFields: [{ field: { name: 'photo' }, placeholder: false, value: 'https://example.com/a.png' }] };
  assert.match(renderMailHtml([title, /** @type {any} */ (filled)]),
    /<img src="https:\/\/example\.com\/a\.png" alt="A boat"/);
});

test('a decorative image is sent with empty alt and is not a difference', () => {
  for (const decorative of [true, 'yes']) {
    /** @type {any[]} */ const fallbacks = [];
    const [rule, swirl] = ['rule', 'swirl'].map((name) => `https://example.test/${name}.png`);
    const nodes = [{ id: 'rule', type: 'image', content: { src: rule, alt: '', decorative } },
      { id: 'swirl', type: 'figure', content: { child: { src: swirl, alt: 'Swirl', decorative } } },
      { id: 'dot', type: 'image', content: { src: 'data:image/png;base64,AAAA', decorative, caption: 'Dot' } }];
    const html = renderMailHtml(nodes, { fallbacks });
    accept(html);
    for (const [id, src] of [['rule', rule], ['swirl', swirl]]) {
      assert.ok(html.includes(`<td data-block-id="${id}"><img src="${src}" alt="" style="`), id);
    }
    // An image saved inside the page never travels by mail; a decorative one has no words to stand in for it.
    assert.match(html, /<td data-block-id="dot"><p dir="auto">Dot<\/p><\/td>/);
    assert.deepEqual(fallbacks, []);
  }
});
