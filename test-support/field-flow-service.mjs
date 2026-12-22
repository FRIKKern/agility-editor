import assert from 'node:assert/strict';
import { createM1Page } from '../src/model/m1-page.js';
import { readingOrder } from '../src/model/place.js';
import { barkparkDraft } from '../src/chrome/barkpark-draft.js';

export function initialPage() {
  const section = createM1Page();
  section.blocks = [{ id: 'h1', type: 'paragraph', text: 'Draft' },
    { id: 'p1', type: 'paragraph', text: 'Another paragraph' }];
  for (const frame of Object.values(section.layout.frames)) {
    if (frame.places) { delete frame.places.img; delete frame.places.a1; }
  }
  return { id: 'story', draft: true, rev: 'a', updatedAt: null, sections: [section], fields: [],
    readingOrder: ['h1', 'p1'], values: {} };
}

export function service(page = initialPage()) {
  /** @type {number | 'offline' | 'abort'} */ let failure = 0;
  const posts = [];
  const options = { origin: 'https://example.org', workspace: 'w', project: 'p', dataset: 'test',
    id: page.id, token: () => 'test-only', request: async (url, init) => {
      const route = new URL(String(url));
      assert.equal(new Headers(init.headers).get('authorization'), 'Bearer test-only');
      const prefix = '/w/w/p/p/v2025-02-19/data/';
      if (init.method === 'GET') {
        assert.equal(route.pathname, prefix + 'query/test');
        assert.equal(route.searchParams.get('perspective'), 'drafts');
        assert.match(route.searchParams.get('query'), /values/);
        assert.equal(route.searchParams.get('$id'), '"story"');
        return Response.json({ result: page });
      }
      assert.equal(route.pathname, prefix + 'mutate/test');
      assert.equal(init.method, 'POST');
      assert.equal(new Headers(init.headers).get('content-type'), 'application/json');
      const { mutations } = JSON.parse(String(init.body));
      assert.equal(mutations.length, 1);
      const { patch } = mutations[0];
      assert.equal(patch.id, 'drafts.story');
      assert.equal(patch.ifRevisionID, page.rev);
      assert.deepEqual(Object.keys(patch.set).sort(), ['fields', 'sections', 'values']);
      posts.push(patch);
      if (failure === 'offline') throw new TypeError('Offline');
      if (failure === 'abort') throw new DOMException('Canceled', 'AbortError');
      if (failure === 412) return Response.json({ error: {
        code: 'precondition_failed',
        message: 'document revision mismatch',
        details: { expected: patch.ifRevisionID, actual: 'current-rev', id: patch.id, index: 0 },
        hint: 'Re-fetch the document and retry with the current revision — it changed under you.',
        request_id: 'test-request',
      } }, { status: 412 });
      if (failure) return Response.json({ rev: 'newer' }, { status: failure });
      page = { ...page, ...patch.set, rev: page.rev + 'a',
        readingOrder: patch.set.sections.flatMap(readingOrder) };
      return Response.json({ results: [{ rev: page.rev }] });
    } };
  return { store: barkparkDraft(options), options, posts,
    get page() { return page; }, fail(status) { failure = status; } };
}
