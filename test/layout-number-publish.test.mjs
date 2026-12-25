// Publish request on Agility's own page with a number typed under Layout that isn't applied (docs/TEXT-OWNER.md, "The
// step before publishing"). A number that can be used goes into the page, and that press publishes nothing. One that
// can't be used is named, stays in its field and stops the request. A request the page would ignore changes nothing.
import assert from 'node:assert/strict';
import test from 'node:test';
import { ownPage, settled } from '../test-support/own-page.mjs';

const READY = /ready to publish/;
const NUMBER_IN = 'Your number is in the page now, but not published yet. '
  + 'Run Check page, then press Publish request again.';
/** The bar answers again in a timer once the save has landed: one of the same length, set after it. */
const answered = () => new Promise((done) => setTimeout(done));
const NAMED = 'Not applied on “Another paragraph”: Column span 0. Enter a whole column span from 1 to 24.';

/** A page Check page has found clean, with Layout open on the first paragraph. @param {any} t */
async function open(t) {
  const me = await ownPage(t, undefined, {}, { header: true }), { s, editor, document, byId } = me;
  s.hold = false;
  t.mock.method(globalThis, 'fetch', async (/** @type {string} */ path, /** @type {any} */ init) =>
    path === '/api/proof' ? Response.json({ bundle: { status: 'pass', rev: s.page.rev, laws: [],
      diffs: [320, 375, 768, 1280, 1440].map((width) => ({ width, changed_px: 0 })) } }) : s.fetch(path, init));
  const part = (/** @type {string} */ name) => /** @type {any} */ (document.querySelector(name));
  const click = async (/** @type {string} */ name) => {
    const slot = part(`${name} [data-slot=button]`);
    slot.tabIndex = 0; // BarkUI does it in a browser
    slot.focus();
    slot.click();
    await settled();
  };
  editor.focusBlock('p1');
  await settled();
  await click('ui-button[aria-label=Layout]');
  await me.press(byId('check'));
  assert.ok(editor.isProofClean(), 'the check is clean');
  const span = () => part('[data-slot=agility-place-inspector] [name=colSpan]');
  s.asked.length = 0;
  return { ...me, span, click, slot: part('[data-slot=agility-publish] [data-slot=button]'),
    top: () => click('[data-slot=agility-publish]'), here: () => click('[data-slot=agility-publish-here]'),
    next: () => byId('proof-next').textContent,
    page: () => JSON.stringify(editor.section),
    width: () => { const [, from,, to] = editor.section.layout.frames.wide.places.p1.area; return to - from; },
    async number(/** @type {string} */ value) {
      span().focus();
      span().value = value;
      span().dispatchEvent(new document.defaultView.Event('input', { bubbles: true }));
      await settled();
    } };
}

for (const from of /** @type {const} */ (['top', 'here'])) {
  const where = from === 'top' ? 'in the bar' : 'under the result';

  test(`${where}: a clean page without a typed number is ready to publish`, async (t) => {
    const me = await open(t);
    await me[from]();
    assert.match(me.next(), READY);
    assert.equal(me.line(), '');
    assert.equal(me.at(), me.byId('proof-status'));
  });

  test(`${where}: a number that can’t be used stops it, stays in its field and is named`, async (t) => {
    const me = await open(t), was = me.page();
    await me.number('0');
    await me[from]();
    assert.equal(me.next(), '');
    assert.equal(me.line(), NAMED);
    assert.deepEqual([me.span().value, me.page(), me.s.asked], ['0', was, []]);
  });

  test(`${where}: a number that can be used goes in, and that press publishes nothing`, async (t) => {
    const me = await open(t), was = me.page();
    await me.number('9');
    await me[from]();
    assert.equal(me.next(), '');
    assert.deepEqual([me.width(), me.span().value], [9, '9']);
    assert.deepEqual(me.s.asked, ['PUT /api/draft'], 'one save');
    assert.equal(me.editor.isProofClean(), false, 'the old check doesn’t count');
    assert.equal(me.slot.title, 'Run Check page first');
    if (from === 'here') assert.equal(me.at(), me.byId('proof-status'), 'its button is gone, and the result has focus');
    await answered();
    assert.equal(me.line(), NUMBER_IN);
    if (from === 'here') assert.equal(me.at(), me.byId('proof-status'), 'only told');
    else assert.ok(me.at().closest('#check'), 'the focus is on Check page');
    await me.pressBar('Undo');
    await answered();
    assert.equal(me.page(), was, 'one step');
    assert.ok(!me.line().includes('Your number'), 'the number is out again, and so are the words');
  });
}

test('after the number is in, the page is checked and publishes', async (t) => {
  const me = await open(t);
  await me.number('9');
  await me.top();
  await me.press(me.byId('check'));
  await me.top();
  assert.match(me.next(), READY);
});

test('the words that the number is in go once Check page starts', async (t) => {
  const me = await open(t), { fetch } = globalThis;
  await me.number('9');
  await me.top();
  await answered();
  assert.equal(me.line(), NUMBER_IN);
  /** @type {() => void} */ let finish = () => {};
  t.after(() => finish());
  t.mock.method(globalThis, 'fetch', async (/** @type {string} */ path, /** @type {any} */ init) => {
    if (path === '/api/proof') await new Promise((done) => { finish = () => done(undefined); });
    return fetch(path, init);
  });
  await me.press(me.byId('check'));
  assert.equal(me.slot.title, 'Waiting for Check page', 'the check has begun, and has no result yet');
  assert.ok(!me.line().includes('Your number'), me.line());
  finish();
  await settled();
});

test('two presses name the number once, and it is no longer named when it is corrected', async (t) => {
  const me = await open(t);
  await me.number('0');
  await me.top();
  await me.top();
  assert.equal(me.line(), NAMED);
  await me.number('9');
  assert.equal(me.line(), '');
  await me.top();
  assert.deepEqual([me.width(), me.line().includes('Not applied')], [9, false]);
});

test('Escape gives the number up, and it is no longer named', async (t) => {
  const me = await open(t), was = me.span().value;
  await me.number('0');
  await me.top();
  me.span().focus();
  await me.key('Escape');
  assert.deepEqual([me.span().value, me.line()], [was, '']);
  await me.top();
  assert.match(me.next(), READY);
});

test('another block chosen after the press names the number once', async (t) => {
  const me = await open(t);
  await me.number('0');
  await me.top();
  me.editor.focusBlock('h1');
  await settled();
  assert.equal(me.line().split('Not applied').length, 2, me.line());
});

for (const [why, change, rev] of /** @type {[string, (me: any) => void, string?][]} */ ([
  ['about an older version', () => {}, '0'],
  ['on a locked page', ({ editor }) => { editor.readOnly = true; }],
  ['while the page is saved', ({ editor }) => { editor.setAttribute('draft-saving', 'save'); }],
  ['in a conflict', ({ editor }) => { editor.setAttribute('draft-unsaved', 'conflict'); }],
  ['of a page that isn’t the saved one', ({ editor }) => {
    editor.rev = '99';
    editor.setProof({ status: 'pass', rev: '99', laws: [], diffs: [] });
  }],
  ['without a check', ({ editor }) => { editor.setProof(null); }],
])) test(`a request ${why} applies nothing and says nothing`, async (t) => {
  const me = await open(t), was = me.page();
  await me.number('9');
  change(me);
  await settled();
  me.editor.dispatchEvent(new me.document.defaultView.CustomEvent('bp-agility:publish-request',
    { bubbles: true, detail: { rev: rev ?? me.editor.rev } }));
  await settled();
  assert.deepEqual([me.page(), me.span().value, me.next(), me.line().includes('Not applied'), me.s.asked],
    [was, '9', '', false, []]);
});
