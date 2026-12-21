// Editing something else never changes a block the editor does not know: each of the 46 PortableDoc examples, an
// invented type and an invented nested type come back deeply equal, unknown fields and null included, after edits,
// moves, a copy, a delete, Undo and Redo, two saves to the local draft and saves through the Barkpark adapter.
// The element runs on a stub DOM and Barkpark is an in-memory transport: no real server and no browser are tested.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { mount } from '../src/element/embed-harness.mjs';
import { startDevServer } from '../scripts/dev.mjs';
import { barkparkDraft } from '../src/chrome/barkpark-draft.js';
import { dropDragOps, startDrag, updateDrag } from '../src/core/gesture/drag.js';
import { snapshot } from '../src/geometry/snapshot.js';
import { draftPayload } from '../src/model/draft-size.js';
import { portableParagraph } from '../src/model/paragraph-runs.js';
import { EXAMPLES, INVENTED, pageOf } from '../test-support/old-types.mjs';

// The harness's elements take no strings and have no appendChild.
const Stub = /** @type {any} */ (globalThis.HTMLElement), append = Stub.prototype.append;
Object.assign(Stub.prototype, {
  append(...nodes) {
    append.apply(this, nodes.map((node) => typeof node === 'string'
      ? Object.assign(new Stub(), { textContent: node }) : node));
  },
  appendChild(node) { this.append(node); return node; },
});

/** @type {Awaited<ReturnType<typeof startDevServer>>} */ let server;
before(async () => { server = await startDevServer(0); });
after(() => server.close());

const oldOf = (/** @type {any} */ section, id = 'old') => structuredClone(section.blocks.find((b) => b.id === id));
const editor = (/** @type {any} */ section) => {
  const { el, details } = mount({}, structuredClone(section));
  assert.deepEqual(details('error'), []);
  return { el, act: (/** @type {any} */ ops, /** @type {string} */ label) => {
    assert.equal(el.apply(ops, label), true, `${label}: ${JSON.stringify(details('error'))}`);
  } };
};

/** @param {string} path @param {object} [init] */
async function api(path, init) {
  const response = await fetch(server.url + path, init), body = await response.json();
  assert.ok(response.ok, JSON.stringify(body));
  return body;
}

for (const [name, { block }] of Object.entries({ ...EXAMPLES, ...INVENTED })) {
  test(`${name} is saved as it was stored`, async () => {
    const page = pageOf(block), stored = { ...block, id: 'old' }, [section] = page.sections;
    const { el, act } = editor(section);
    const whole = (/** @type {string} */ step, from = el.section) => assert.deepEqual(oldOf(from), stored, step);
    whole('opened');
    let { rev } = await api('api/draft');
    const save = async (/** @type {string} */ step) => {
      const saved = await api('api/draft', { method: 'PUT', headers: { 'content-type': 'application/json' },
        body: draftPayload(el.section, [{ name: 'title', title: 'Title', type: 'string' }], rev, [], undefined) });
      rev = saved.rev;
      const read = await api('api/draft');
      whole(step, read.section);
      return read.section;
    };
    /** @type {[string, any][]} */ const steps = [
      ['edit another paragraph', { op: 'patch-block', id: 'top', set: { text: 'Changed' } }],
      ['format another paragraph', { op: 'paragraph-content', id: 'end',
        set: { content: portableParagraph([{ text: 'Be' }, { text: 'low', italic: true }]) } }],
      ['fill another block from a field', { op: 'set-block-binding', id: 'top', field: 'title', mode: 'text' }],
      ['move another block', { op: 'place', frame: 'wide', id: 'end', area: [6, 1, 7, 13] }],
      ['move the block', { op: 'place', frame: 'wide', id: 'old', area: [8, 2, 9, 14] }],
      ['reorder the block', { op: 'move-block', id: 'old', to: 0, section: 'sec' }],
      ['add a block after it',
        { op: 'insert-after', afterId: 'old', block: { id: 'new', type: 'paragraph', text: 'New' } }],
      ['delete that block', { op: 'remove-block', id: 'new' }],
    ];
    for (const [label, op] of steps) { act(op, label); whole(label); }
    await save('first save');
    for (const [label] of steps.toReversed()) { el.undo(); whole(`undo ${label}`); }
    for (const [label] of steps) { el.redo(); whole(`redo ${label}`); }
    act({ op: 'remove-block', id: 'old' }, 'delete the block');
    assert.equal(oldOf(el.section), undefined);
    el.undo();
    whole('undo the delete');

    // Alt-drag, as the canvas commits it (canvas/pointer.js).
    const grid = snapshot({ left: 0, cols: Array(24).fill(40), rows: Array(12).fill(40), columnGap: 8, rowGap: 8 });
    const press = startDrag(el.section, 'wide', ['old'], { x: 60, y: 340, shift: false, alt: true }, grid, {});
    const ops = /** @type {any[]} */ (dropDragOps(el.section,
      /** @type {any} */ (updateDrag(press, { x: 156, y: 436, shift: false, alt: true }))));
    act(ops, 'copy the block');
    const copy = ops[0].block.id, again = await save('second save, with a copy');
    assert.deepEqual(oldOf(again, copy), { ...stored, id: copy }, 'the copy is whole');
    whole('reopened', editor(again).el.section);
  });
}

/** Barkpark's draft in memory. `mode` is what the next write does: store, lose the receipt, or lose `chart.axes`.
 * @param {any} first */
function barkpark(first) {
  let page = structuredClone(first);
  const host = { mode: 'store', get page() { return page; } };
  const store = barkparkDraft({ origin: 'https://example.org', workspace: 'w', project: 'p', dataset: 'test',
    id: 'story', token: () => 'test-only', request: async (_, init) => {
      if (init.method === 'GET') return Response.json({ result: page });
      const { mutations: [{ patch }] } = JSON.parse(String(init.body));
      page = { ...page, ...patch.set, rev: `${page.rev}a`,
        readingOrder: patch.set.sections.flatMap((/** @type {any} */ s) => s.blocks.map((b) => b.id)) };
      if (host.mode === 'drop') for (const each of page.sections) for (const b of each.blocks) delete b.axes;
      if (host.mode === 'lost') throw new TypeError('Offline');
      return Response.json({ results: [host.mode === 'store' ? { rev: page.rev } : { id: 'story' }] });
    } });
  return { store, host };
}

/** Every example in one page, with a second section the editor never opens. */
function wholePage() {
  const blocks = Object.entries({ ...EXAMPLES, ...INVENTED }).map(([name, { block }], i) =>
    ({ ...block, id: `old-${i}-${name.replace(/\W/g, '-')}` }));
  const page = pageOf({ type: 'divider' }), [section] = page.sections, { places } = section.layout.frames.wide;
  delete places.old;
  blocks.forEach(({ id }, i) => { places[id] = { area: [10 + i, 1, 11 + i, 13] }; });
  section.blocks = [section.blocks[0], ...blocks];
  delete places.end;
  const second = { ...structuredClone(section), id: 'second' }, ids = section.blocks.map(({ id }) => id);
  return { page: { ...page, draft: true, values: { kept: { none: null } }, sections: [section, second],
    readingOrder: [...ids, ...ids] }, blocks };
}

test('the Barkpark adapter keeps every block through save, reopen and a lost receipt', async () => {
  const { page, blocks } = wholePage(), { store, host } = barkpark(page);
  let draft = /** @type {any} */ (await store.load());
  for (const [mode, text] of [['store', 'One'], ['receipt', 'Two'], ['lost', 'Three']]) {
    host.mode = mode;
    const { el, act } = editor(draft.section);
    act({ op: 'patch-block', id: 'top', set: { text } }, 'edit another paragraph');
    const attempt = { ...draft, section: el.section };
    if (mode === 'lost') {
      await assert.rejects(store.save(attempt), /reach Barkpark/);
      assert.equal((await store.reconcile(attempt)).landed, true);
    } else await store.save(attempt);
    draft = await store.load();
    for (const section of host.page.sections) assert.deepEqual(section.blocks.slice(1), blocks, `${mode}: stored`);
    assert.deepEqual(draft.section.blocks.slice(1), blocks, `${mode}: reopened`);
    assert.equal(draft.section.blocks[0].text, text);
    assert.deepEqual(host.page.values, page.values);
  }
});

test('a server that drops one field of one block is caught', async () => {
  const { page, blocks } = wholePage(), { store, host } = barkpark(page);
  host.mode = 'drop';
  await assert.rejects(store.save(/** @type {any} */ (await store.load())), /differs from your edit/);
  const changed = host.page.sections[0].blocks.slice(1).filter((block, i) => {
    try { assert.deepEqual(block, blocks[i]); } catch { return true; }
    return false;
  });
  assert.deepEqual(changed.map(({ type }) => type), ['chart']);
});
