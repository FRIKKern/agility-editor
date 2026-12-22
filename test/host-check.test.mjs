// Four mistakes a developer makes when putting the editor in an app, and what they are told: no styles or parts, a
// second editor in a container, a page of the wrong shape and a wrong setting. What isn't a mistake is left alone: a
// framework that mounts, gives that up and mounts again. No message holds a setting's value or the page's words.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { JSDOM } from 'jsdom';
import { mountAgilityEditor } from '@agility/editor';
import { editorAssets } from '@agility/editor/server';
import { service } from '../test-support/field-flow-service.mjs';

const { window } = new JSDOM('<main></main>', { url: 'https://example.org' });
const { document, HTMLElement, customElements, Event, CustomEvent, DOMParser } = window;
Object.assign(globalThis, { HTMLElement, customElements, Event, CustomEvent, DOMParser, CSS: { escape: id => id } });
if (document.readyState !== 'complete') await new Promise(done => { window.addEventListener('load', done); });

const guide = readFileSync(new URL('../docs/SDK.md', import.meta.url), 'utf8');
const [, code] = /## A whole section\n[\s\S]*?```js\n([\s\S]*?)```/.exec(guide);
/** The section in docs/SDK.md, a new one each time. */
const whole = () => new Function(`${code}\nreturn section;`)();
const TAKEN = /^This container already holds an editor, .*Call `app\.destroy\(\)` on that one first/;
const SECRET = 'Hemmelig brev';

function container(t) {
  const host = document.createElement('div');
  document.body.append(host);
  t.after(() => host.remove());
  return host;
}
const editors = host => host.querySelectorAll('bp-agility').length;
/** What the promise is refused with. */
const refusal = work => work.then(() => assert.fail('it was not refused'), error => error);

/** A mount as a framework does it: `stop` is its clean-up, which may come before the editor is ready. */
function effect(host, options) {
  let app, gone = false;
  const ready = mountAgilityEditor(host, options).then(made => { if (gone) made.destroy(); else app = made; });
  return { ready, get app() { return app; }, stop() { gone = true; app?.destroy(); } };
}
/** A page in Barkpark that is read when `open` is called. */
function slow() {
  const { options } = service();
  /** @type {() => void} */ let open;
  const gate = new Promise(done => { open = done; });
  const request = async (url, init) => { await gate; return options.request(url, init); };
  return { open, barkpark: { ...options, request } };
}

test('a second editor in a container is refused, and the first one stays; after destroy there is room', async t => {
  const host = container(t), first = await mountAgilityEditor(host, { section: whole() });
  const error = await refusal(mountAgilityEditor(host, { section: whole() }));
  assert.match(error.message, TAKEN);
  assert.equal(editors(host), 1);
  assert.ok(first.editor.isConnected);
  first.destroy();
  const next = await mountAgilityEditor(host, { section: whole() });
  t.after(next.destroy);
  assert.equal(editors(host), 1);
});

test('two mounts at once in one container: the later one is refused', async t => {
  const host = container(t);
  const both = await Promise.allSettled([1, 2].map(() => mountAgilityEditor(host, { section: whole() })));
  assert.deepEqual(both.map(({ status }) => status), ['fulfilled', 'rejected']);
  assert.match(/** @type {any} */ (both[1]).reason.message, TAKEN);
  assert.equal(editors(host), 1);
  /** @type {any} */ (both[0]).value.destroy();
});

test('mounted twice, and the earlier one comes last: both are in, and the console says so', async t => {
  const said = t.mock.method(console, 'error', () => {});
  const host = container(t), page = slow();
  const early = mountAgilityEditor(host, { barkpark: page.barkpark });
  const late = await mountAgilityEditor(host, { section: whole() });
  page.open();
  const app = await early;
  t.after(() => { app.destroy(); late.destroy(); });
  assert.equal(editors(host), 2);
  await pause(700);
  assert.equal(said.mock.callCount(), 1);
  assert.match(said.mock.calls[0].arguments[0], TAKEN);
});

for (const order of ['one after the other', 'the given up one comes last', 'the given up one comes first']) {
  test(`mounted, given up before it is ready and mounted again, ${order}: one editor, and no word`, async t => {
    const said = t.mock.method(console, 'error', () => {});
    const host = container(t), pages = [slow(), slow()];
    const inMemory = order === 'one after the other';
    const [first, second] = pages.map((page, i) => {
      const mount = effect(host, inMemory ? { section: whole() } : { barkpark: page.barkpark });
      if (!i) mount.stop();
      return mount;
    });
    const turns = order.endsWith('last') ? [1, 0] : [0, 1];
    for (const i of turns) {
      pages[i].open();
      if (!inMemory) await [first, second][i].ready;
    }
    await Promise.all([first.ready, second.ready]);
    t.after(() => second.stop());
    assert.equal(first.app, undefined);
    assert.ok(second.app.editor.isConnected);
    assert.equal(editors(host), 1);
    await pause(700);
    assert.equal(said.mock.callCount(), 0);
  });
}

test('mounted, destroyed and mounted again at once, and a container that was emptied, have room', async t => {
  const host = container(t), first = effect(host, { section: whole() });
  await first.ready;
  first.stop();
  const second = await mountAgilityEditor(host, { section: whole() });
  host.replaceChildren();
  const third = await mountAgilityEditor(host, { section: whole() });
  t.after(() => { second.destroy(); third.destroy(); });
  assert.equal(editors(host), 1);
});

test('a mount that waits for room stops at its signal', async t => {
  const host = container(t), first = await mountAgilityEditor(host, { section: whole() });
  t.after(first.destroy);
  const stop = new AbortController();
  setTimeout(() => stop.abort(), 100);
  const error = await refusal(mountAgilityEditor(host, { section: whole(), signal: stop.signal }));
  assert.equal(error.name, 'AbortError');
  assert.equal(editors(host), 1);
});

test('the whole section in the guide mounts as it stands', async t => {
  const app = await mountAgilityEditor(container(t), { section: whole() });
  t.after(app.destroy);
  assert.equal(JSON.stringify(app.editor.section), JSON.stringify(whole()));
  assert.match(app.editor.querySelector('[data-block-id=h1]').textContent, /A day by the sea/);
  await app.save();
});

test('a page of the wrong shape: the message says where and what, and never the words', async t => {
  const at = { area: [1, 1, 2, 2] }, orphans = { a: at, b: at, c: at, d: at };
  const wide = places => { const page = whole(); Object.assign(page.layout.frames.wide.places, places); return page; };
  const lead = whole();
  lead.layout.relations = [{ rel: 'lead', block: SECRET }, { rel: { text: SECRET } }];
  const cases = [
    [{ blocks: whole().blocks }, 'type: type is "section"; layout: layout is an object'],
    [{ ...whole(), blocks: [{ type: 'paragraph', text: SECRET }] },
      'blocks.0: a block is an object with a string id and type'],
    [{ ...whole(), layout: { mode: 'place' } },
      'layout.grid: grid has row and gap; layout.frames: frames is an object keyed by frame name'],
    [SECRET, 'section: a stored section is an object'],
    [wide({ [SECRET]: at }), 'layout.frames.wide.places.…: it is not a child of this section'],
    [lead, 'layout.relations.0.block: it is not a child of this section; '
      + 'layout.relations.1.rel: it is not in the v1 vocabulary (lead, align)'],
    [wide(orphans), `${['a', 'b', 'c'].map(id => `layout.frames.wide.places.${id}: it is not a child of this section`)
      .join('; ')}; and 1 more`],
  ];
  for (const [section, what] of cases) {
    const host = container(t);
    const error = await refusal(mountAgilityEditor(host, { section }));
    assert.equal(error.message, `Invalid editor section. ${what}. docs/SDK.md shows a whole section.`);
    assert.equal(error.constructor, Error);
    assert.equal(host.children.length, 0, 'nothing is left behind');
  }
});

test('a wrong setting is named, with what it should be and never what it was', async t => {
  const { options } = service();
  const ID = '`id` is the page id without `drafts.`.', DATASET = /^Invalid draft settings\. `dataset` is /;
  const cases = [
    [{ id: 'drafts.hemmelig' }, `Invalid draft settings. ${ID}`],
    [{ id: undefined }, `Invalid draft settings. ${ID}`],
    [{ dataset: undefined }, DATASET],
    [{ dataset: SECRET }, DATASET],
    [{ dataset: SECRET, id: '' }, /^Invalid draft settings\. `dataset` is .* `id` is /],
    [{ origin: 'http://ola:hemmelig@barkpark.example' }, /^Invalid draft settings\. `origin` is /],
    [{ origin: 'localhost:4000' }, /^Invalid draft settings\. `origin` is /],
    [{ origin: undefined }, /^Invalid URL\. `origin` is /, 'ERR_INVALID_URL'],
    [{ origin: 'hemmelig.example' }, /^Invalid URL\. `origin` is /, 'ERR_INVALID_URL'],
    [{ token: undefined }, /^token is not a function\. Give `token` a function/, 'type'],
    [{ token: 'hemmelig' }, /^token is not a function\. Give `token` a function/, 'type'],
    [{ workspace: '' }, 'Choose a workspace and project.'],
  ];
  for (const [wrong, words, kind] of cases) {
    const error = await refusal(mountAgilityEditor(container(t), { barkpark: { ...options, ...wrong } }));
    const about = JSON.stringify(Object.keys(wrong));
    if (typeof words === 'string') assert.equal(error.message, words);
    else assert.match(error.message, words, about);
    assert.doesNotMatch(error.message, /hemmelig/i, about);
    assert.equal(error.constructor, kind ? TypeError : Error, about);
    assert.equal(error.code, kind === 'ERR_INVALID_URL' ? kind : undefined, about);
  }
});

test('the console says once which styles and parts are missing, and nothing when all is there', async t => {
  const said = t.mock.method(window.console, 'warn', () => {});
  /** @type {Set<() => void>} */ const asked = new Set();
  const timer = window.setTimeout, clear = window.clearTimeout, look = window.getComputedStyle;
  const known = customElements.get.bind(customElements);
  const has = { layout: false, colours: false, parts: false };
  // The question asked two seconds after the page has loaded is asked here when the test says so.
  window.setTimeout = (run, ms, ...more) => {
    if (ms !== 2000) return timer.call(window, run, ms, ...more);
    asked.add(run);
    return run;
  };
  window.clearTimeout = id => { if (!asked.delete(id)) clear.call(window, id); };
  t.after(() => Object.assign(window, { setTimeout: timer, clearTimeout: clear }));
  const ask = () => {
    window.getComputedStyle = () => ({ getPropertyValue: name =>
      (name === '--editor-unit' ? has.layout : has.colours) ? '4px' : '' });
    customElements.get = name => has.parts && name.startsWith('ui-') ? HTMLElement : known(name);
    try { for (const run of asked) run(); } finally {
      window.getComputedStyle = look;
      delete customElements.get;
    }
  };
  const app = await mountAgilityEditor(container(t), { section: whole() });
  assert.equal(said.mock.callCount(), 0);
  ask();
  assert.equal(said.mock.callCount(), 1);
  const [words] = said.mock.calls[0].arguments;
  assert.match(words, /^Agility: this page lacks the layout styles \(`@agility\/editor\/css`\) and BarkUI’s styles/);
  assert.match(words, /BarkUI’s parts \([^)]*ui-button[^)]*\)/);
  assert.match(words, /docs\/SDK\.md .*“Mount a workspace”/);
  Object.assign(has, { colours: true, parts: true });
  ask();
  assert.match(said.mock.calls[1].arguments[0], /lacks the layout styles \(`@agility\/editor\/css`\), so /);
  has.layout = true;
  ask();
  assert.equal(said.mock.callCount(), 2, 'all is there');
  app.destroy();
  assert.equal(asked.size, 0, 'an editor that is destroyed no longer asks');
});

test('a page without the marker for styles and parts is refused by editorAssets().html()', () => {
  const { html } = editorAssets();
  for (const page of ['<!doctype html><head></head>', '<head><!--barkui--></head>'])
    assert.throws(() => html(page), /The page has no <!-- barkui --> marker, .*<head>/);
  assert.match(html('<head><!-- barkui --></head>'), /^<head><link .*<script type="importmap">/s);
});
