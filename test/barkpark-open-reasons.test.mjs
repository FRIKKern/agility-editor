// A page in Barkpark that can't be opened: what a developer is told is wrong with it, wherever the page is read. No
// value, word, name or id that the page holds is in the message, and of another page than the one asked for nothing
// is said. That it can't be opened, and what the author has here meanwhile, is as before.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { mountAgilityEditor } from '@agility/editor';
import { barkparkDraft } from '@agility/editor/barkpark';
import { bootStandalone } from '../src/chrome/standalone-shell.js';
import { initialPage, service } from '../test-support/field-flow-service.mjs';

const index = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const { window } = new JSDOM(index.slice(index.indexOf('<body')),
  { url: 'https://example.org', pretendToBeVisual: true });
const { document, HTMLElement, customElements, Event, CustomEvent, DOMParser } = window;
Object.assign(globalThis, { HTMLElement, customElements, Event, CustomEvent, DOMParser, CSS: { escape: id => id } });
await import('../src/element/bp-agility.js');

const CLOSED = 'Could not open the requested page.';
const RIGHT = `${CLOSED} Put this right in Barkpark: `;
const WORDS = 'Hemmelig brev', DIGITS = '9876543210';
const FIELD = 'fields: Field 1 is not a document field (field-type): each field should have a name of its own, such as '
  + 'author.name, a title and a type: string, text, portableDoc, image, url, boolean or number';
const COLS = 'sections.0.layout.frames.wide.cols: cols should be an integer >= 1';
const EMPTY = `${CLOSED} It has no section, and the editor needs one. Add a first section to it in Barkpark. `
  + 'docs/SDK.md shows one.';

/** A page in Barkpark after `change`, and the settings to open it with. @param {(page: any) => void} [change] */
function stored(change = () => {}) {
  const page = initialPage(), server = service(page);
  change(page);
  return { page, ...server };
}
/** What `work` is refused with. @param {Promise<any>} work @returns {Promise<any>} */
const refusal = (work) => work.then(() => assert.fail('it was not refused'), (error) => error);
const wrongField = (/** @type {any} */ page) => {
  page.fields = [{ name: 'hemmelig', title: WORDS, type: 'hemmelig' }];
};
const wrongGrid = (/** @type {any} */ page) => { page.sections[0].layout.frames.wide.cols = 0; };
const noSections = (/** @type {any} */ page) => { page.sections = page.readingOrder = []; };

test('a wrong field, a wrong grid and a page without sections are each refused with what to do', async () => {
  for (const [change, message] of /** @type {[(page: any) => void, string][]} */ ([
    [wrongField, `${RIGHT}${FIELD}.`], [wrongGrid, `${RIGHT}${COLS}.`], [noSections, EMPTY]])) {
    const error = await refusal(stored(change).store.load());
    assert.equal(error.message, message);
    assert.equal(error.unclear, true);
  }
  // A draft may come under its own id.
  const draft = await refusal(stored((page) => { wrongGrid(page); page.id = 'drafts.story'; }).store.load());
  assert.equal(draft.message, `${RIGHT}${COLS}.`);
});

test('the message names the place and the rule, and never what the page holds there', async () => {
  const layout = (/** @type {(layout: any) => void} */ change) =>
    (/** @type {any} */ page) => change(page.sections[0].layout);
  const inSection = 'sections.0.layout', places = `${inSection}.frames.wide.places`;
  const area = (/** @type {number[]} */ lines) => layout(({ frames }) => { frames.wide.places.h1.area = lines; });
  /** @type {[(page: any) => void, string][]} */ const cases = [
    [(page) => { page.fields = { hemmelig: WORDS }; }, 'fields: Fields must be a list'],
    [(page) => { page.values = [WORDS]; }, 'values: values should be a field map'],
    [(page) => { page.sections = WORDS; }, 'sections: sections should be a list'],
    [(page) => { page.sections[0].blocks[1].id = 'h1'; },
      'sections.0.blocks.1.id: each block in a section should have its own id'],
    [(page) => { page.sections[0].blocks[1].constructor = WORDS; },
      'sections.0: constructor is not allowed as a key'],
    [(page) => {
      let deep = {};
      for (let i = 0; i < 600; i += 1) deep = { [WORDS]: deep };
      page.values = deep;
    }, 'the page: the page nests over 512 deep: a page should be JSON data'],
    [layout(({ grid }) => { grid.row = 'token:letter.hemmelig-brev'; }),
      `${inSection}.grid.row: something here is not a v1 row token (token:row.s, token:row.m, token:row.l)`],
    [layout(({ grid }) => { grid.gap = `${WORDS} is not here`; }),
      `${inSection}.grid.gap: gap should be a token name such as "token:gap.m", never a value`],
    [layout(({ frames }) => { frames.wide.places[DIGITS] = { area: [1, 1, 2, 2] }; }),
      `${places}: something here is not a child of this section`],
    [layout(({ frames }) => { frames[DIGITS] = { cols: 3 }; }),
      `${inSection}.frames: something here is not a frame name (wide, compact)`],
    // Two of them are said once.
    [layout(({ frames }) => {
      Object.assign(frames.wide.places, { [WORDS]: { area: [1, 1, 2, 2] }, 'hemmelig.area': { area: [1, 1, 2, 2] } });
    }), `${places}: something here is not a child of this section`],
    [layout(({ frames }) => { frames['wide.hemmelig'] = { cols: 3 }; }),
      `${inSection}.frames: something here is not a frame name (wide, compact)`],
    [layout(({ frames }) => { frames.mail = { cols: 3 }; }),
      `${inSection}.frames: mail is a reserved frame name, not in use in v1`],
    [layout((to) => { to.relations = [{ rel: 'align', blocks: ['h1', `${WORDS} is not here`], edge: 'top' }]; }),
      `${inSection}.relations.0.blocks.1: something here is not a child of this section`],
    [layout((to) => { to.relations = [{ rel: { text: `${WORDS}\n` } }]; }),
      `${inSection}.relations.0.rel: something here is not in the v1 vocabulary (lead, align)`],
    [area([777, 1, 2, 2]), `${places}: rowStart is not before rowEnd`],
    [area([1, 777, 2, 1e21]), `${places}: colEnd is past the last line`],
    [area([]), `${places}: area should be 4 integers >= 1: [rowStart, colStart, rowEnd, colEnd]`],
  ];
  for (const [change, what] of cases) {
    const error = await refusal(stored(change).store.load());
    assert.equal(error.message, `${RIGHT}${what}.`);
    assert.doesNotMatch(error.message, /hemmelig|777|e\+21|98765/i);
    assert.equal(error.unclear, true);
  }
});

test('a key that looks like a position or a part of a section is not taken for one', async () => {
  const frames = 'sections.0.layout.frames', name = `${frames}: something here is not a frame name (wide, compact)`;
  /** @type {[(page: any) => void, string][]} */ const cases = [
    [(page) => {
      let deep = {};
      for (let i = 0; i < 600; i += 1) deep = { a: deep };
      page.sections = { [DIGITS]: deep };
    }, 'the page: the page nests over 512 deep: a page should be JSON data'],
    [(page) => { page.sections[0].layout.frames['wide.cols'] = { cols: 3 }; }, name],
    [(page) => { page.sections[0].layout.frames[`wide.places.${DIGITS}`] = { cols: 0 }; },
      `${name}; ${frames}: cols should be an integer >= 1`],
  ];
  for (const [change, what] of cases)
    assert.equal((await refusal(stored(change).store.load())).message, `${RIGHT}${what}.`);
});

test('a page with much wrong is told of three places', async () => {
  const { store } = stored((page) => {
    wrongField(page);
    const { layout } = page.sections[0];
    layout.mode = 'hemmelig';
    layout.frames.wide.cols = layout.frames.compact.cols = 0;
    layout.relations = Array.from({ length: 500 }, () => ({ rel: WORDS }));
  });
  const { message } = await refusal(store.load());
  assert.equal(message, `${RIGHT}${FIELD}; sections.0.layout.mode: mode should be "place"; `
    + `${COLS.replace('wide', 'compact')}.`);
});

test('of another page than the one asked for nothing is said', async () => {
  for (const change of [wrongField, wrongGrid, noSections, () => {}]) {
    for (const other of [{ id: 'hemmelig' }, { id: undefined }, { id: 'drafts.story', draft: false }]) {
      const error = await refusal(stored((page) => { change(page); Object.assign(page, other); }).store.load());
      assert.equal(error.message, CLOSED);
      assert.equal(error.unclear, true);
    }
  }
});

test('a refused page whose `draft` isn’t true is not known by the id of a draft', async () => {
  for (const draft of ['false', 'true', 1, {}]) {
    const error = await refusal(stored((page) => Object.assign(page, { id: 'drafts.story', draft })).store.load());
    assert.equal(error.message, CLOSED);
    assert.equal(error.unclear, true);
  }
});

/** What an app's own `request` may give instead of a Response. @param {any} result @returns {any} */
const handMade = (result) => ({ ok: true, status: 200, headers: new Headers(), json: async () => ({ result }) });
/** A page with a getter that throws. @param {string} name @param {object} [more] */
const throwing = (name, more = {}) => Object.defineProperty({ ...initialPage(), ...more }, name,
  { enumerable: true, get() { throw new TypeError('From the getter'); } });

test('a getter in an answer that an app has made itself is not run, and the page is refused as any other', async () => {
  for (const [page, message] of /** @type {[any, string][]} */ ([
    [throwing('id'), CLOSED], [throwing('draft', { id: 'drafts.story' }), CLOSED],
    [throwing('draft'), `${RIGHT}the page: expected enumerable data properties: a page should be JSON data.`]])) {
    const error = await refusal(barkparkDraft({ ...stored().options, request: async () => handMade(page) }).load());
    assert.equal(error.message, message);
    assert.equal(error.unclear, true);
  }
});

test('a save that finds no draft, and then a page with such a getter, is a conflict', async () => {
  const { options } = stored();
  let gone = false;
  const store = barkparkDraft({ ...options, async request(url, init) {
    if (init.method !== 'POST') return gone ? handMade(throwing('id')) : options.request(url, init);
    gone = true;
    return Response.json({}, { status: 404 });
  } });
  assert.equal((await refusal(store.save(await store.load()))).name, 'DraftConflict');
  assert.equal(gone, true);
});

test('a page that Barkpark stores in its own spelling opens, as a draft and as a published page', async () => {
  for (const draft of [true, false]) {
    const { store } = stored((page) => {
      page.draft = draft;
      page.sections[0].layout.grid = { row: 'md', gap: 'none' };
      delete page.sections[0].layout.relations;
    });
    const { section } = await store.load();
    assert.deepEqual({ ...section.layout.grid }, { row: 'token:row.m', gap: 'token:gap.none' });
  }
});

test('an app is told as it mounts and as it opens the page again, and the author’s page stands', async (t) => {
  const host = document.createElement('div');
  document.body.append(host);
  t.after(() => host.remove());
  const early = await refusal(mountAgilityEditor(host, { barkpark: stored(wrongGrid).options }));
  assert.equal(early.message, `${RIGHT}${COLS}.`);
  assert.equal(host.children.length, 0);

  const { page, options } = stored();
  const app = await mountAgilityEditor(host, { barkpark: options });
  t.after(app.destroy);
  const before = JSON.stringify(app.editor.section);
  noSections(page);
  assert.equal((await refusal(app.reopen())).message, EMPTY);
  assert.equal(JSON.stringify(app.editor.section), before);
  assert.equal(app.unsaved, false);
});

test('Agility’s own page says it where it says what went wrong', async () => {
  const editor = /** @type {any} */ (document.querySelector('bp-agility'));
  editor.draftStore = stored(wrongField).store;
  await bootStandalone(editor);
  assert.equal(document.querySelector('#draft-error').textContent, `${RIGHT}${FIELD}.`);
  assert.equal(editor.section, null);
});

test('a save whose page can’t be read afterwards says why, and is still not confirmed', async () => {
  const { page, options } = stored();
  let sent = 0;
  const store = barkparkDraft({ ...options, async request(url, init) {
    if (init.method !== 'POST') return options.request(url, init);
    sent += 1;
    wrongGrid(page);
    return Response.json({ results: [{ id: 'drafts.story' }] });
  } });
  const error = await refusal(store.save(await store.load()));
  assert.equal(sent, 1);
  assert.equal(error.unconfirmed, true);
  assert.equal(error.message, `${RIGHT}${COLS}.`);
});

test('a save that finds no draft, and then a page that can’t be read, is a conflict as before', async () => {
  const { page, options } = stored();
  const store = barkparkDraft({ ...options, async request(url, init) {
    if (init.method !== 'POST') return options.request(url, init);
    wrongField(page);
    return Response.json({}, { status: 404 });
  } });
  const error = await refusal(store.save(await store.load()));
  assert.equal(error.name, 'DraftConflict');
  assert.equal(error.message,
    'This page changed elsewhere, so your last edit wasn’t saved. Your edits are still here.');
});

test('a review that finds nothing, and then a page that can’t be read, says why nothing was published', async () => {
  const { page, options } = stored();
  const store = barkparkDraft({ ...options, async request(url, init) {
    if (init.method !== 'POST') return options.request(url, init);
    wrongGrid(page);
    return Response.json({}, { status: 404 });
  } });
  const error = await refusal(store.review(await store.load()));
  assert.equal(error.reason, 'failed');
  assert.equal(error.message, `Nothing was published. ${RIGHT}${COLS}.`);
});
