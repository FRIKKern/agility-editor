// Comparisons that exercise stacking need a genuine two-column page, independent of the editor's default layout.
import { equal } from 'node:assert/strict';
import { createM1Page } from '../src/model/m1-page.js';

export function inColumns(section) {
  section.layout = createM1Page().layout;
  return section;
}

export async function columnDraft(server) {
  const url = new URL('/api/draft', server.url);
  const draft = await (await fetch(url)).json();
  inColumns(draft.section);
  const saved = await fetch(url, {
    method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(draft),
  });
  equal(saved.status, 200);
}
