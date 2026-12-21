// M4.4. The companion ExUnit test stores these pages, then hands us Barkpark's untouched query responses.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderPageShape } from '../src/canvas/page-render.js';
import { PAGE_KEYS, PAGE_QUERY, pageShapeFindings, readPageShape } from '../src/core/page-shape.js';
import { createM1Page } from '../src/model/m1-page.js';

const golden = new URL('../goldens/place/01-barkpark-place.json', import.meta.url);
const kiln = JSON.parse(readFileSync(golden, 'utf8')).before.blocks[0];
const fields = [{ name: 'heroTitle', title: 'Hero title', type: 'string' }];
const live = { _id: 'home', sections: [createM1Page(), kiln], fields };
const edited = createM1Page();
edited.blocks[0].heading = 'Draft heading';
const draft = { _id: 'home', sections: [edited, kiln], fields };
const order = ['h1', 'p1', 'img', 'a1', 'kiln-heading', 'kiln-copy'];

function answer(dir, perspective, id) {
  const body = JSON.parse(readFileSync(join(dir, `${perspective}-${id}.json`), 'utf8'));
  assert.equal(body.query, PAGE_QUERY);
  const page = body.result;
  assert.deepEqual(pageShapeFindings(page), [], perspective);
  assert.deepEqual(Object.keys(page).sort(), [...PAGE_KEYS].sort());
  assert.equal(page.id, id);
  return page;
}

function check(dir, perspective, id, stored) {
  const page = answer(dir, perspective, id);
  assert.equal(page.draft, perspective !== 'published');
  assert.deepEqual(page.sections, stored.sections);
  assert.deepEqual(page.fields, stored.fields);
  assert.deepEqual(page.readingOrder, order);

  const read = readPageShape(page);
  assert.deepEqual(read.findings, []);
  assert.ok(read.page);
  assert.equal(read.page.sections[1].layout.grid.row, 'token:row.m');
  const drawn = renderPageShape(page);
  assert.equal(drawn.status, 200);
  assert.equal(drawn.rev, page.rev);
  assert.equal(drawn.draft, page.draft);
  assert.equal(drawn.title, stored.sections[0].blocks[0].heading);
  assert.deepEqual(Array.from(drawn.html.matchAll(/data-block="([^"]+)"/g), (m) => m[1]), order);
  return page.rev;
}

const [, , command, dir] = process.argv;
if (command === 'fixture') {
  console.log(JSON.stringify({ query: PAGE_QUERY, live, draft }));
} else {
  assert.equal(command, 'verify');
  const published = check(dir, 'published', 'home', live);
  const preview = check(dir, 'drafts', 'home', draft);
  assert.notEqual(preview, published);
  assert.equal(check(dir, 'raw', 'drafts.home', draft), preview);
  const bare = answer(dir, 'published', 'bare');
  assert.deepEqual([bare.draft, bare.sections, bare.fields, bare.readingOrder], [false, [], [], []]);
  assert.equal(renderPageShape(bare).status, 200);
}
