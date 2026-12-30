import assert from 'node:assert/strict';
import { test } from 'node:test';
import { renderMailHtml } from './mail-render.js';

const action = { id: 'lead', type: 'action', content: { tone: 'lead', href: '/guide', label: 'Read & plan' } };
const nested = { id: 'hero', type: 'hero', content: { slots: { action: action.content } } };

test('relative action words survive in Email with their own fallback entry and no link', () => {
  for (const node of [action, nested]) {
    const fallbacks = [];
    const html = renderMailHtml([node], { fallbacks });
    assert.match(html, /<p[^>]*>Read &amp; plan<\/p>/);
    assert.doesNotMatch(html, /href=/);
    assert.deepEqual(fallbacks, [{ blockId: node.id, kind: 'relative-action', href: '/guide', label: 'Read & plan' }]);
  }
});
