import assert from 'node:assert/strict';
import test from 'node:test';
import {
  assertTier1SurfaceReady, formatCompletenessMatrix, judgeSurfaceCompleteness,
} from './surface-completeness.mjs';

const href = 'https://example.test/register';
const alt = 'Entrance by the desk';
const title = 'Reserve a seat';

/** @returns {any} */
function fixture() {
  /** @type {any[]} */ const blocks = [
    { id: 'intro', type: 'heading', slots: { title: { binding: { field: 'page.title' }, required: true } } },
    { id: 'entrance', type: 'image', slots: { media: { alt } } },
    { id: 'register', type: 'action', slots: { action: { href, label: 'Register' } } },
    { id: 'copy', type: 'paragraph', text: 'Doors open at noon.' },
  ];
  const capture = (surface) => {
    const rows = structuredClone(blocks);
    rows[0].slots.title.value = title;
    if (surface === 'tui') rows[1].slots.media = { fallback: alt };
    return { blocks: rows };
  };
  return {
    source: { blocks },
    doc: { fields: { page: { title } } },
    schema: { type: 'page', fields: [{ name: 'page.title', type: 'string', title: 'Page title', required: true }] },
    surfaces: { web: capture('web'), email: capture('email'), tui: capture('tui') },
  };
}

const codes = (verdict) => verdict.failures.map(({ code }) => code);
const fail = (input, code, surface, options) => {
  const verdict = judgeSurfaceCompleteness(input, options);
  assert.equal(verdict.status, 'fail');
  assert.ok(codes(surface ? verdict.surfaces[surface] : verdict).includes(code), JSON.stringify(verdict));
  return verdict;
};

test('passes matching projections', () => {
  const input = fixture();
  assert.deepEqual(judgeSurfaceCompleteness(input), {
    status: 'pass', failures: [],
    surfaces: {
      web: { status: 'pass', failures: [] },
      email: { status: 'pass', failures: [] },
      tui: { status: 'pass', failures: [] },
    },
  });
  assert.equal(Object.isFrozen(input.source.blocks[0]), false);
});

test('accepts schema options and null-prototype data', () => {
  const { schema, ...input } = fixture();
  Object.setPrototypeOf(input, null);
  Object.setPrototypeOf(input.surfaces, null);
  Object.setPrototypeOf(input.doc.fields.page, null);
  assert.equal(judgeSurfaceCompleteness(input, { schema }).status, 'pass');
});

test('normalizes mail and rejects both keys', () => {
  const input = fixture();
  const canonical = judgeSurfaceCompleteness(input);
  const { email, ...rest } = input.surfaces;
  input.surfaces = { ...rest, mail: email };
  assert.deepEqual(judgeSurfaceCompleteness(input), canonical);
  input.surfaces.email = email;
  const verdict = fail(input, 'surface-alias-conflict', 'email');
  assert.deepEqual(verdict.failures, [{ code: 'surface-alias-conflict', path: 'surfaces.email' }]);
  assert.equal(verdict.surfaces.web.status, 'pass');
  assert.equal(verdict.surfaces.tui.status, 'pass');
});

test('detects shared CTA loss', () => {
  const input = fixture();
  for (const capture of Object.values(input.surfaces)) capture.blocks.splice(2, 1);
  const verdict = fail(input, 'missing-cta');
  assert.deepEqual(Object.values(verdict.surfaces).map(({ status }) => status), ['fail', 'fail', 'fail']);
  assert.equal(verdict.failures.length, 3);
});

test('detects dropped or altered action slots', () => {
  const input = fixture();
  const body = { body: { value: 'Choose a session' } };
  input.source.blocks.push({ id: 'offer', type: 'hero', slots: { ...body, action: { href } } });
  input.surfaces.email.blocks.push({ id: 'offer', type: 'hero', slots: body });
  input.surfaces.web.blocks[2].slots.action.href = '/different';
  input.surfaces.tui.blocks[2].slots.action.label = 'Details';
  fail(input, 'missing-cta', 'email');
  fail(input, 'cta-href-mismatch', 'web');
  fail(input, 'content-mismatch', 'tui');
});

test('requires a safe rendered href', () => {
  const unsafe = ['', '#', 'tel:', 'mailto:', '//outside.test', 'javascript:alert(1)', 'data:text/plain,test',
    'https://', '/one\\two', '/%0a', '/%q0', '/\u0001', '/\u200b'];
  for (const value of [...unsafe, undefined, 12]) {
    const input = fixture();
    const slot = input.surfaces.email.blocks[2].slots.action;
    slot.value = href;
    if (value === undefined) delete slot.href;
    else slot.href = value;
    fail(input, 'missing-cta-href', 'email');
  }
});

test('requires accessible media descriptions', () => {
  const input = fixture();
  input.surfaces.web.blocks[1].slots.media.alt = '';
  input.surfaces.email.blocks[1].slots.media.alt = 'A different entrance';
  input.surfaces.tui.blocks[1].slots.media = { alt, fallback: '\u200b' };
  fail(input, 'missing-alt', 'web');
  fail(input, 'alt-mismatch', 'email');
  fail(input, 'missing-alt', 'tui');
});

test('accepts decorative media', () => {
  const input = fixture();
  input.source.blocks[1].slots.media = { decorative: true };
  for (const capture of Object.values(input.surfaces)) capture.blocks[1].slots.media = {};
  assert.equal(judgeSurfaceCompleteness(input).status, 'pass');
});

test('requires bindings and live values', () => {
  const input = fixture();
  delete input.surfaces.tui.blocks[0].slots.title.binding;
  input.surfaces.email.blocks[0].slots.title.value = 'Stale title';
  fail(input, 'unbound-required-slot', 'tui');
  fail(input, 'missing-required-field', 'tui');
  fail(input, 'field-value-mismatch', 'email');
  delete input.source.blocks[0].slots.title.binding;
  fail(input, 'missing-required-field');
  fail(input, 'unbound-required-slot');
});

test('requires real values and accepts zero and false', () => {
  const input = fixture();
  input.doc.fields.page.title = ' ';
  fail(input, 'missing-required-value');
  input.doc.fields.page.title = title;
  const entries = /** @type {const} */ ([['count', 'number', 0], ['open', 'boolean', false]]);
  for (const [name, type, value] of entries) {
    input.schema.fields.push({ name, type, title: name, required: true });
    input.doc.fields[name] = value;
    const block = { id: name, type: 'body', binding: { field: name } };
    input.source.blocks.push(block);
    for (const capture of Object.values(input.surfaces)) capture.blocks.push({ ...block, value });
  }
  assert.equal(judgeSurfaceCompleteness(input).status, 'pass');
  input.surfaces.web.blocks.at(-1).value = 'false';
  fail(input, 'field-value-mismatch', 'web');
});

test('rejects empty, hidden or altered projections', () => {
  const input = fixture();
  input.surfaces.email.blocks = [];
  fail(input, 'empty-projection', 'email');
  for (const fallback of ['', '...', '[TBD]', '{{ title }}', '\u200b', ' \n ']) {
    const next = fixture();
    next.surfaces.tui.blocks[3] = { id: 'copy', type: 'paragraph', fallback };
    fail(next, 'empty-projection', 'tui');
  }
  input.surfaces.web.blocks[3].hidden = true;
  input.surfaces.tui.blocks[3].text = 'Doors open at dusk.';
  fail(input, 'empty-projection', 'web');
  fail(input, 'content-mismatch', 'tui');
});

test('treats items as structure', () => {
  const input = fixture();
  const cards = { id: 'sessions', type: 'cards', slots: { items: [{ id: 'time', type: 'text', text: 'Noon' }] } };
  input.source.blocks.push(cards);
  for (const capture of Object.values(input.surfaces)) capture.blocks.push(structuredClone(cards));
  assert.equal(judgeSurfaceCompleteness(input).status, 'pass');
  input.surfaces.tui.blocks.at(-1).slots.items[0].text = 'Midnight';
  fail(input, 'content-mismatch', 'tui');
  input.surfaces.web.blocks.at(-1).slots.items = { binding: { field: 'page.title' } };
  fail(input, 'structural-slot', 'web');
  cards.slots.items = null;
  fail(input, 'structural-slot');
});

test('asserts readiness with a coded error', () => {
  const input = fixture();
  assert.deepEqual(assertTier1SurfaceReady(input), judgeSurfaceCompleteness(input));
  delete input.surfaces.email;
  assert.throws(() => assertTier1SurfaceReady(input), {
    code: 'tier1-surface-incomplete', verdict: judgeSurfaceCompleteness(input),
  });
});

test('formats a stable ASCII matrix', () => {
  const input = fixture();
  input.surfaces.email.blocks[2].slots.action.href = '/stale';
  const expected = ['Surface | Status | Failures', 'web     | PASS   | 0',
    'email   | FAIL   | 1', 'tui     | PASS   | 0'].join('\n');
  const report = formatCompletenessMatrix(judgeSurfaceCompleteness(input));
  assert.equal(report, expected);
  assert.match(report, /^[\x20-\x7e\n]+$/);
  input.surfaces = { tui: input.surfaces.tui, mail: input.surfaces.email, web: input.surfaces.web };
  assert.equal(formatCompletenessMatrix(judgeSurfaceCompleteness(input)), expected);
});

test('rejects accessors without invoking them', () => {
  const getter = { enumerable: true, get() { assert.fail('accessor ran'); } };
  const targets = /** @type {const} */ ([
    [(input) => input, 'source'],
    [(input) => input.surfaces, 'email'],
    [(input) => input.doc.fields.page, 'title'],
    [(input) => input.surfaces.web.blocks[2].slots.action, 'href'],
    [(input) => input.surfaces.tui.blocks, '0'],
  ]);
  for (const [getTarget, key] of targets) {
    const input = fixture();
    Object.defineProperty(getTarget(input), key, getter);
    fail(input, 'invalid-data');
  }
  const input = fixture();
  const options = Object.defineProperty({}, 'schema', getter);
  fail(input, 'invalid-data', undefined, options);
  Object.defineProperty(input.surfaces, 'mail', getter);
  fail(input, 'surface-alias-conflict', 'email');
});

test('rejects nonstandard containers', () => {
  class Rows extends Array {}
  const input = fixture();
  Object.setPrototypeOf(input.surfaces.web.blocks[2].slots.action, { href });
  fail(input, 'invalid-data', 'web');
  input.surfaces.email.blocks = Rows.from(input.surfaces.email.blocks);
  fail(input, 'invalid-data', 'email');
  const traps = {
    getPrototypeOf() { assert.fail('prototype trap ran'); },
    getOwnPropertyDescriptor() { assert.fail('descriptor trap ran'); },
  };
  input.surfaces.tui = new Proxy(input.surfaces.tui, traps);
  fail(input, 'invalid-data', 'tui');
  fail(Object.create(fixture()), 'invalid-data');
});

test('rejects sparse and disguised sparse lists', { timeout: 1000 }, () => {
  const input = fixture();
  const sparse = new Array(1e6);
  sparse[0] = input.source.blocks[0];
  sparse[sparse.length - 1] = input.source.blocks[1];
  input.source.blocks = sparse;
  fail(input, 'invalid-data');
  const next = fixture();
  const disguised = [next.surfaces.web.blocks[0], , next.surfaces.web.blocks[2]];
  Object.defineProperty(disguised, 'extra', { value: {}, enumerable: true });
  next.surfaces.web.blocks = disguised;
  fail(next, 'invalid-data', 'web');
  next.schema.fields = new Array(1e6);
  fail(next, 'invalid-data');
});

test('rejects malformed data and inventories', () => {
  for (const input of [null, undefined, 5, 'doc', [], new Date(), {}]) fail(input, 'invalid-data');
  const input = fixture();
  fail(input, 'invalid-data', undefined, []);
  input.surfaces.web.blocks = 12;
  input.surfaces.email.blocks.push(null);
  input.schema.fields[0].name = 'page.__proto__';
  const verdict = fail(input, 'invalid-field');
  for (const code of ['invalid-block', 'invalid-blocks']) assert.ok(codes(verdict).includes(code));
});

test('sorts and deeply freezes verdicts', () => {
  const input = fixture();
  const checkFrozen = (value) => {
    assert.ok(Object.isFrozen(value));
    for (const child of Object.values(value)) if (child !== null && typeof child === 'object') checkFrozen(child);
  };
  checkFrozen(judgeSurfaceCompleteness(input));
  input.surfaces.web.blocks[2].slots.action.href = '';
  delete input.surfaces.email.blocks[0].slots.title.binding;
  const verdict = fail(input, 'missing-cta-href');
  const keys = verdict.failures.map(({ code, path }) => `${path}\0${code}`);
  assert.deepEqual(keys, keys.toSorted());
  checkFrozen(verdict);
  assert.throws(() => Object.assign(verdict.surfaces.web.failures[0], { code: 'changed' }), TypeError);
});
