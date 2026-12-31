// An older page can hold a link target that nobody could set today: two headings share it, it is the page's own, or its
// shape is wrong. When an author changes it, Undo and Redo bring back exactly what each step found, on Agility's own
// page and in an app, and what the published page gives as ids follows. A new target like that is still refused.
import { deepEqual, equal, notDeepEqual, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { renderPageShape } from '../src/canvas/page-render.js';
import { STANDALONE_HISTORY } from '../src/history/stack.js';
import { app } from '../test-support/core-app.mjs';
import { quiet, view } from '../test-support/held-saves.mjs';
import { pageWith } from '../test-support/old-words.mjs';
import { ownPage, settled } from '../test-support/own-page.mjs';

/** @typedef {Awaited<ReturnType<typeof ownPage>>} Page */
/** @typedef {(p: Page) => Promise<void>} Act */
const h = (/** @type {string} */ id, /** @type {string} */ heading, /** @type {string} */ anchor) =>
  ({ type: 'heading', id, heading, level: 2, anchor });
const SPRING = h('b', 'Spring', 'times'), SUMMER = h('c', 'Summer', 'times');
const shared = () => pageWith(SPRING, SUMMER);

/** The ids the published page gives its second-level headings, in order, `-` for none. @param {any} section */
function published(section) {
  const { status, html } = renderPageShape(/** @type {any} */ ({ id: 'story', draft: false, rev: '1', updatedAt: null,
    sections: [structuredClone(section)], fields: [], values: {},
    readingOrder: section.blocks.map((/** @type {any} */ { id }) => id) }));
  equal(status, 200);
  const found = [...new view.DOMParser().parseFromString(html, 'text/html').querySelectorAll('h2')];
  ok(found.length, 'the published page has headings');
  return found.map((node) => node.id || '-').join(' ');
}

/** Writes in a field of the panel and leaves it, as an author does.
 * @param {string} id @param {string} name @param {string} value @returns {Act} */
const put = (id, name, value) => async (p) => {
  p.editor.focusBlock(id);
  await settled();
  const field = p.field(name);
  field.focus();
  field.value = value;
  field.dispatchEvent(new view.Event('input', { bubbles: true }));
  field.blur();
  await settled();
};
const target = (/** @type {string} */ id, /** @type {string} */ value) => put(id, 'anchor', value);
const rename = (/** @type {string} */ id, /** @type {string} */ words) => put(id, 'heading', words);
/** @type {(id: string) => Act} */
const remove = (id) => async (p) => {
  equal(p.editor.apply({ op: 'remove-block', id }), true);
  await settled();
};

/** @param {any} t @param {any} start */
async function open(t, start) {
  const p = await ownPage(t, start);
  p.s.hold = false;
  return p;
}

/** Each case: the page, the author's steps, and the ids the published page gives before the first and after each.
 * @type {Record<string, { start: any, acts: Act[], ids: string[] }>} */
const OLD = {
  'shared by two, the first changed once': { start: shared(), acts: [target('b', 'spring')],
    ids: ['- -', 'spring times'] },
  'shared by two, changed twice after a rename': { start: shared(),
    acts: [rename('b', 'June'), target('b', 'spring'), target('b', 'hours')],
    ids: ['- -', '- -', 'spring times', 'hours times'] },
  'shared by two, changed three times between two renames': { start: shared(),
    acts: [rename('b', 'June'), target('b', 'spring'), target('b', 'hours'), target('b', 'open'), rename('b', 'July')],
    ids: ['- -', '- -', 'spring times', 'hours times', 'open times', 'open times'] },
  'shared by two, the second changed': { start: shared(), acts: [target('c', 'summer'), target('c', 'late')],
    ids: ['- -', 'times summer', 'times late'] },
  'shared by three, each changed': { start: pageWith(SPRING, SUMMER, h('d', 'Autumn', 'times')),
    acts: [target('b', 'spring'), target('c', 'summer'), target('d', 'autumn')],
    ids: ['- - -', 'spring - -', 'spring summer times', 'spring summer autumn'] },
  'shared, taken away and another given': { start: shared(), acts: [target('b', ''), target('b', 'spring')],
    ids: ['- -', '- times', 'spring times'] },
  'shared, and the other heading removed': { start: shared(), acts: [target('b', 'spring'), remove('c')],
    ids: ['- -', 'spring times', 'spring'] },
  'shared, and taken by a third heading since': { start: pageWith(SPRING, SUMMER, h('d', 'Autumn', 'sale')),
    acts: [target('b', 'spring'), target('c', 'summer'), target('d', 'times')],
    ids: ['- - sale', 'spring times sale', 'spring summer sale', 'spring summer times'] },
  'with a space in it': { start: pageWith(h('b', 'Spring', 'old times'), h('c', 'Summer', 'summer')),
    acts: [target('b', 'spring'), target('b', 'hours')], ids: ['- summer', 'spring summer', 'hours summer'] },
  'with a space in it, and shared': { start: pageWith(h('b', 'Spring', 'old times'), h('c', 'Summer', 'old times')),
    acts: [target('b', 'spring'), target('c', 'summer')], ids: ['- -', 'spring -', 'spring summer'] },
  'the page’s own': { start: pageWith(h('b', 'Spring', 's'), h('c', 'Summer', 'summer')),
    acts: [target('b', 'spring')], ids: ['- summer', 'spring summer'] },
};
/** These come back on main too. @type {typeof OLD} */
const ORDINARY = {
  'distinct targets': { start: pageWith(h('b', 'Spring', 'first'), h('c', 'Summer', 'times')),
    acts: [rename('b', 'June'), target('b', 'spring'), target('b', ''), target('b', 'hours')],
    ids: ['first times', 'first times', 'spring times', '- times', 'hours times'] },
  'a shared target that nobody changes': { start: shared(), acts: [rename('b', 'June'), rename('c', 'July')],
    ids: ['- -', '- -', '- -'] },
};

for (const [name, { start, acts, ids }] of Object.entries({ ...OLD, ...ORDINARY })) {
  test(`a target ${name}: every Undo and Redo brings back what was there`, async (t) => {
    const p = await open(t, start);
    const now = () => {
      const { section } = p.editor;
      deepEqual(p.s.page.section, section, 'the server has what the author sees');
      return section;
    };
    const pages = [now()];
    deepEqual(pages[0], start);
    for (const act of acts) {
      await act(p);
      notDeepEqual(now(), pages.at(-1), 'each step changes the page');
      pages.push(now());
    }
    deepEqual(pages.map(published), ids);
    for (let at = acts.length - 1; at >= 0; at--) {
      await p.pressBar('Undo');
      deepEqual(now(), pages[at], `Undo to ${at}: ${p.line()}`);
    }
    equal(p.editor[STANDALONE_HISTORY]().steps('undo').length, 0, 'every step was taken back');
    for (let at = 1; at <= acts.length; at++) {
      await p.pressBar('Redo');
      deepEqual(now(), pages[at], `Redo to ${at}: ${p.line()}`);
    }
  });
}

test('an author who gives a third heading the shared target is told so, and nothing changes', async (t) => {
  const start = pageWith(SPRING, SUMMER, h('d', 'Autumn', 'sale')), p = await open(t, start), { rev } = p.s.page;
  await target('d', 'times')(p);
  const error = p.field('anchor').closest('ui-field').querySelector('ui-field-error:not([hidden])');
  equal(error?.textContent, 'Heading “Spring” already uses #times. Pick another link target.');
  deepEqual([p.editor.section, p.s.page.section, p.s.page.rev], [start, start, rev]);
});

test('somebody else saved first: the shared target comes back on screen, and their page stays theirs', async (t) => {
  const start = shared(), p = await open(t, start);
  await target('b', 'spring')(p);
  p.s.theirs('Their words');
  const theirs = structuredClone(p.s.page);
  await p.pressBar('Undo');
  await p.s.settle();
  deepEqual(p.editor.section, start);
  equal(p.editor.getAttribute('draft-unsaved'), 'conflict');
  deepEqual(p.s.page, theirs);
});

test('somebody else’s steps after the author’s are taken back first, and then the shared target', async (t) => {
  const editor = /** @type {any} */ (view.document.createElement('bp-agility'));
  view.document.body.replaceChildren(editor);
  t.after(() => editor.remove());
  const start = pageWith(SPRING, SUMMER, h('d', 'Autumn', 'sale'));
  editor.section = structuredClone(start);
  await quiet();
  const pages = [editor.section];
  ok(editor.apply({ op: 'patch-block', id: 'b', set: { anchor: 'spring' } }));
  pages.push(editor.section);
  for (const [id, anchor] of [['c', 'summer'], ['d', 'times']]) {
    const prevRev = editor.rev, patch = { op: 'patch-block', id, set: { anchor } };
    editor[STANDALONE_HISTORY]().receive({ prevRev, rev: String(Number(prevRev) + 1), actor: 'agent', patch });
    pages.push(editor.section);
  }
  deepEqual(pages.map(published), ['- - sale', 'spring times sale', 'spring summer sale', 'spring summer times']);
  for (const page of pages.slice(0, -1).reverse()) {
    ok(editor.undo());
    await quiet();
    deepEqual(editor.section, page);
  }
  for (const page of pages.slice(1)) {
    ok(editor.redo());
    await quiet();
    deepEqual(editor.section, page);
  }
});

/** The editor in an app that stores each step as it is sent. @param {any} start @param {string} contract */
function inApp(start, contract) {
  const { el, errors } = app(start, contract), sent = /** @type {any[]} */ ([]);
  let page = structuredClone(start), rev = 0;
  el.accept = async (/** @type {any[]} */ ops) => {
    for (const op of JSON.parse(JSON.stringify(ops))) {
      const set = contract === '0.2' ? op.patch : op.set;
      sent.push(set);
      page = { ...page, blocks: page.blocks.map((/** @type {any} */ b) => b.id === op.id ? { ...b, ...set } : b) };
    }
    return { rev: String(++rev), field_revs: {} };
  };
  return { el, errors, sent, page: () => page,
    async step(/** @type {boolean} */ done) {
      ok(done, JSON.stringify(errors));
      await quiet();
      deepEqual(el.section, page, 'the app has what the author sees');
      return el.section;
    } };
}
const patch = (/** @type {string} */ id, /** @type {any} */ set) => ({ op: 'patch-block', id, set });

for (const contract of ['0.1', '0.2']) {
  for (const [name, old] of [['shared', 'times'], ['malformed', 'old times'], ['ordinary', 'first']]) {
    test(`contract ${contract}, a target ${name}: Undo and Redo send the app exactly what was there`, async () => {
      const start = pageWith(h('b', 'Spring', old), SUMMER), me = inApp(start, contract), pages = [start];
      const steps = [{ heading: 'June' }, { anchor: 'spring' }, { anchor: 'hours' }];
      for (const set of steps) pages.push(await me.step(me.el.apply(patch('b', set))));
      deepEqual(me.sent.splice(0), steps);
      for (const page of pages.slice(0, -1).reverse()) deepEqual(await me.step(me.el.undo()), page);
      deepEqual(me.sent.splice(0), [{ anchor: 'spring' }, { anchor: old }, { heading: 'Spring' }]);
      for (const page of pages.slice(1)) deepEqual(await me.step(me.el.redo()), page);
      deepEqual([me.sent, me.errors], [steps, []]);
    });
  }

  test(`contract ${contract}: an app’s own shared or malformed target, or the page’s own, is refused`, async () => {
    const start = pageWith(SPRING, SUMMER, h('d', 'Autumn', 'sale')), me = inApp(start, contract);
    for (const [anchor, code, message] of [['times', 'anchor', 'link target is taken'],
      ['s', 'anchor', 'link target is taken'], ['old times', 'value', 'invalid value for anchor']]) {
      equal(me.el.apply(patch('d', { anchor })), false);
      const [error] = me.errors.splice(0);
      deepEqual([error.code, error.message], [code, message]);
    }
    deepEqual([me.el.section, me.page(), me.sent], [start, start, []]);
    ok(await me.step(me.el.apply(patch('d', { anchor: 'autumn' }))), 'an ordinary one goes in');
  });
}
