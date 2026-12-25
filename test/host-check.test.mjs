// The mistakes a developer makes when putting the editor in an app, and what they are told: no styles or no parts, a
// second editor in a container, no container, a page of the wrong shape and a wrong setting. A mount that is given up,
// with its signal or without, leaves room for the next. No message holds a setting's value or anything from the page.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { mountAgilityEditor } from '@agility/editor';
import { editorAssets } from '@agility/editor/server';
import { tellWithoutParts, USED } from '../src/element/host-check.js';
import { service } from '../test-support/field-flow-service.mjs';

const { window } = new JSDOM('<main></main>', { url: 'https://example.org' });
const { document, HTMLElement, customElements, Event, CustomEvent, DOMParser } = window;
Object.assign(globalThis, { HTMLElement, customElements, Event, CustomEvent, DOMParser, CSS: { escape: id => id } });
if (document.readyState !== 'complete') await new Promise(done => { window.addEventListener('load', done); });

const guide = readFileSync(new URL('../docs/SDK.md', import.meta.url), 'utf8');
const [, code] = /## A whole section\n[\s\S]*?```js\n([\s\S]*?)```/.exec(guide);
/** The section in docs/SDK.md, a new one each time. */
const whole = () => new Function(`${code}\nreturn section;`)();
const TAKEN = 'This container already holds an editor. Call `app.destroy()` on that one first.';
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

/** Giving a mount up and mounting again worked before a second editor was refused, and has to work still. So each of
 * these ends on what is new: with the live one there, one more is refused. */
const oneMore = async host => {
  assert.equal((await refusal(mountAgilityEditor(host, { section: whole() }))).message, TAKEN);
  assert.equal(editors(host), 1);
};

/** A mount as a framework does it: `stop` is its clean-up, which may come before the editor is ready. */
function effect(host, options) {
  const signal = new AbortController(), made = { app: undefined, error: undefined };
  const ready = mountAgilityEditor(host, { ...options, signal: signal.signal })
    .then(app => { made.app = app; }, error => { made.error = error; });
  return { made, ready, stop() { signal.abort(); made.app?.destroy(); } };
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
  assert.equal(error.message, TAKEN);
  assert.equal(editors(host), 1);
  assert.ok(first.editor.isConnected);
  first.destroy();
  const next = await mountAgilityEditor(host, { section: whole() });
  assert.equal(editors(host), 1);
  host.replaceChildren();
  const last = await mountAgilityEditor(host, { section: whole() });
  assert.equal(editors(host), 1, 'a container that was emptied has room too');
  next.destroy();
  last.destroy();
  assert.equal(host.children.length, 0);
});

test('two mounts at once in one container: one goes in, whichever is ready first', async t => {
  const host = container(t);
  const both = await Promise.allSettled([1, 2].map(() => mountAgilityEditor(host, { section: whole() })));
  assert.deepEqual(both.map(({ status }) => status), ['fulfilled', 'rejected']);
  assert.equal(/** @type {any} */ (both[1]).reason.message, TAKEN);
  assert.equal(editors(host), 1);
  /** @type {any} */ (both[0]).value.destroy();

  const page = slow(), early = refusal(mountAgilityEditor(host, { barkpark: page.barkpark }));
  const late = await mountAgilityEditor(host, { section: whole() });
  t.after(late.destroy);
  page.open();
  assert.equal((await early).message, TAKEN);
  assert.equal(editors(host), 1);
  assert.ok(late.editor.isConnected);
});

for (const order of ['in memory', 'the given up one is answered first', 'the given up one is answered last']) {
  test(`mounted, given up with its signal and mounted again, ${order}: one editor`, async t => {
    const host = container(t), pages = [slow(), slow()];
    const options = page => order === 'in memory' ? { section: whole() } : { barkpark: page.barkpark };
    const first = effect(host, options(pages[0]));
    first.stop();
    const second = effect(host, options(pages[1]));
    t.after(second.stop);
    for (const i of order.endsWith('last') ? [1, 0] : [0, 1]) {
      pages[i].open();
      await [first, second][i].ready;
    }
    assert.equal(first.made.app, undefined);
    assert.equal(first.made.error.name, 'AbortError');
    assert.ok(second.made.app.editor.isConnected);
    assert.equal(host.children.length, 1, 'the one that was given up left nothing');
    await oneMore(host);
  });
}

/** The same without the signal: the clean-up sets a flag, and the first editor is destroyed when it comes. */
const APPS = {
  'with then': host => mountAgilityEditor(host, { section: whole() }),
  'with functions of its own around it': async host => {
    const start = async () => { const app = await mountAgilityEditor(host, { section: whole() }); return app; };
    const app = await start();
    return app;
  },
};
for (const [way, mount] of Object.entries(APPS)) {
  test(`mounted, given up without a signal and mounted again, ${way}: one live editor`, async t => {
    for (const times of [2, 3]) {
      const host = container(t);
      const run = () => {
        let app, gone = false;
        const ready = mount(host).then(made => { if (gone) made.destroy(); else app = made; });
        return { ready, live: () => app, stop() { gone = true; app?.destroy(); } };
      };
      const effects = Array.from({ length: times }, (_, i) => {
        const effect = run();
        if (i < times - 1) effect.stop();
        return effect;
      });
      await Promise.all(effects.map(({ ready }) => ready));
      const last = effects.at(-1);
      assert.ok(last.live().editor.isConnected, `${times} mounts`);
      assert.equal(host.children.length, 1);
      await oneMore(host);
      last.stop();
      assert.equal(host.children.length, 0);
    }
  });
}

test('in a page without MessageChannel, as some test pages are, the next mount still waits for its turn', async t => {
  const { MessageChannel } = globalThis;
  delete globalThis.MessageChannel;
  t.after(() => { globalThis.MessageChannel = MessageChannel; });
  const host = container(t);
  const first = mountAgilityEditor(host, { section: whole() }).then(app => app.destroy());
  const second = await mountAgilityEditor(host, { section: whole() });
  await first;
  assert.ok(second.editor.isConnected);
  assert.equal((await refusal(mountAgilityEditor(host, { section: whole() }))).message, TAKEN);
  second.destroy();
  assert.equal(host.children.length, 0);
});

test('the whole section in the guide mounts as it stands', async t => {
  const app = await mountAgilityEditor(container(t), { section: whole() });
  t.after(app.destroy);
  assert.equal(JSON.stringify(app.editor.section), JSON.stringify(whole()));
  assert.match(app.editor.querySelector('[data-block-id=h1]').textContent, /A day by the sea/);
  await app.save();
});

test('a page of the wrong shape: the message says where and what should be there, never what was', async t => {
  const at = { area: [1, 1, 2, 2] };
  /** The guide's section after `change`. */
  const but = change => { const page = whole(); change(page); return page; };
  const places = 'places should be an object with a place for each block, by the id of a block in this section';
  const relations = 'relations should be a list of lead and align, about blocks in this section';
  const cases = [
    [{ blocks: whole().blocks }, 'type: type should be "section"; '
      + 'layout: layout should be an object with mode, grid, frames and relations'],
    [but(page => { delete page.blocks[0].id; page.blocks[0].heading = SECRET; }),
      'blocks.0: blocks should be a list of objects, each with an id and a type'],
    [SECRET, 'section: section should be an object with type, id, blocks and layout'],
    [but(page => { page.layout.grid.row = 'token:secret.hemmelig-brev'; }),
      'layout.grid.row: row should be the name of a token, such as token:row.m or token:gap.m'],
    [but(page => Object.assign(page.layout.frames.wide.places, { [SECRET]: at, hemmelig: at, 90012345: at })),
      `layout.frames.wide.places.…: ${places}`],
    [but(page => { page.layout.frames.hemmelig = page.layout.frames.compact; }),
      'layout.frames.…: frames should be an object with wide and compact, exactly one of them with ref: true'],
    [but(page => { page.layout.relations = [{ rel: 'lead', block: SECRET }, { rel: { text: SECRET } }]; }),
      `layout.relations.0.…: ${relations}; layout.relations.1.…: ${relations}`],
    [but(page => { page.blocks[1].hemmelig = new Date(); }),
      'blocks.1.…: everything in a section should be plain JSON'],
    [{ type: 'hemmelig', blocks: [], layout: { mode: 'hemmelig' } }, 'type: type should be "section"; '
      + 'layout.mode: mode should be "place"; layout.grid: grid should be an object with row and gap'],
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

test('the console says once that the styles are missing, and nothing when it can’t tell or all is there', async t => {
  const said = t.mock.method(window.console, 'warn', () => {});
  const mount = async () => { t.after((await mountAgilityEditor(container(t), { section: whole() })).destroy); };
  await mount();
  assert.equal(said.mock.callCount(), 0, 'jsdom draws nothing, so nobody can tell');

  // From here on the canvas is drawn, with the styles in `has`.
  const has = { layout: true, colours: true }, look = window.getComputedStyle;
  const rects = window.Element.prototype.getClientRects;
  window.Element.prototype.getClientRects = () => [new window.DOMRect(0, 0, 100, 100)];
  window.getComputedStyle = (node, ...more) => new Proxy(look.call(window, node, ...more), { get(style, key) {
    const canvas = node.dataset?.slot === 'agility-canvas';
    if (canvas && key === 'display') return has.layout ? 'grid' : 'block';
    if (canvas && key === 'getPropertyValue')
      return name => name === '--ui-background' && has.colours ? '#fff' : style.getPropertyValue(name);
    return typeof style[key] === 'function' ? style[key].bind(style) : style[key];
  } });
  t.after(() => { window.getComputedStyle = look; window.Element.prototype.getClientRects = rects; });
  await mount();
  assert.equal(said.mock.callCount(), 0, 'all is there');

  Object.assign(has, { layout: false, colours: false });
  const link = document.createElement('link');
  Object.assign(link, { rel: 'stylesheet', href: '/late.css' });
  document.head.append(link);
  t.after(() => link.remove());
  await mount();
  assert.equal(said.mock.callCount(), 0, 'a stylesheet is on its way');
  Object.defineProperty(link, 'sheet', { value: {} });
  link.dispatchEvent(new Event('load'));
  assert.deepEqual(said.mock.calls.map(({ arguments: [words] }) => words), [
    'Agility: this page lacks the layout styles (`@agility/editor/css`) and BarkUI’s styles, so the editor '
      + 'looks wrong. Load them as docs/SDK.md says under “Mount a workspace”.']);
  await mount();
  assert.equal(said.mock.callCount(), 1, 'a second bare editor adds no line');
});

test('a page without the marker for styles and parts is refused by editorAssets().html()', () => {
  const { html } = editorAssets();
  for (const page of ['<!doctype html><head></head>', '<head><!--barkui--></head>'])
    assert.throws(() => html(page), /The page has no <!-- barkui --> marker, .*<head>/);
  assert.match(html('<head><!-- barkui --></head>'), /^<head><link .*<script type="importmap">/s);
});

test('what an app gives is named at once when it can’t be right, and never shown', async t => {
  const field = { name: 'title', title: 'Title', type: 'string' };
  const FIELDS = /^Invalid fields\. `fields` should be a list/;
  const twice = whole();
  twice.blocks[1].id = twice.blocks[0].id = 'hemmelig';
  const PAGE = /so there is no page to open\. Leave it out to get an empty page\.$/;
  const cases = [
    [{ barkpark: undefined }, PAGE], [{ section: undefined, fields: [] }, PAGE], [{ section: null }, PAGE],
    [{ barkpark: false }, PAGE], [{ barkpark: '' }, PAGE], [{ barkpark: false, values: {} }, PAGE],
    [{ signal: new AbortController() }, /^`signal` should be an AbortSignal, such as/],
    [{ page: whole() },
      /^One of the options isn’t known, .*`section`, `fields`, `values`, `barkpark`, `signal`, `headings`\.$/],
    [{ hemmelig: SECRET }, /^One of the options isn’t known/],
    [{ section: whole(), fields: { hemmelig: 1 } }, FIELDS], [{ section: whole(), fields: ['hemmelig'] }, FIELDS],
    [{ section: whole(), fields: [{ ...field, type: 'hemmelig' }] }, FIELDS],
    [{ section: whole(), fields: [field, field] }, FIELDS],
    [{ section: whole(), values: SECRET }, /^Invalid values\. `values` should be an object/],
    [{ section: whole(), values: [SECRET] }, /^Invalid values/],
    [{ section: twice }, /^Invalid editor section\. blocks: two blocks have the same id/],
  ];
  for (const [options, words] of cases) {
    const host = container(t), error = await refusal(mountAgilityEditor(host, /** @type {any} */ (options)));
    assert.match(error.message, words);
    assert.doesNotMatch(error.message, /hemmelig/i);
    assert.equal(host.children.length, 0);
  }
  for (const [none, what] of /** @type {[any, string][]} */ ([[null, 'there'], [undefined, 'there'],
    ['main', 'an element'], [{ 0: container(t), length: 1, children: () => {} }, 'an element']])) {
    const error = await refusal(mountAgilityEditor(none, { section: whole() }));
    assert.equal(error.message,
      `The container isn’t ${what}. Give \`mountAgilityEditor\` an element that is on the page.`);
    assert.equal(error.constructor, TypeError);
  }
  // What may be left out, or be more than is asked for.
  for (const options of [undefined, {}, { fields: [field] }, { section: whole(), barkpark: undefined },
    { rev: 'a', id: 'story', section: whole(), fields: [field], values: { title: 'Hi' } }]) {
    const host = container(t), app = await mountAgilityEditor(host, /** @type {any} */ (options));
    assert.equal(editors(host), 1);
    app.destroy();
  }
});

test('without a page from Barkpark, `barkpark: false` is as if it weren’t given: the page can be saved', async t => {
  const app = await mountAgilityEditor(container(t), /** @type {any} */ ({ barkpark: false, section: whole() }));
  assert.ok(app.editor.apply({ op: 'patch-block', id: 'p1', set: { text: 'Mine.' } }, 'Edited'));
  assert.equal(app.unsaved, true);
  assert.match(JSON.stringify(await app.save()), /Mine\./);
  app.destroy();
});

test('the console names the parts that are missing, once, a while after the page has loaded', async t => {
  const { window } = new JSDOM('<main></main>'), { document } = window;
  if (document.readyState !== 'complete') await new Promise(done => { window.addEventListener('load', done); });
  t.mock.timers.enable({ apis: ['setTimeout'] });
  Object.assign(window, { setTimeout: globalThis.setTimeout });
  const said = [], editor = document.createElement('bp-agility');
  Object.assign(window.console, { warn: words => said.push(words) });
  tellWithoutParts(editor);
  t.mock.timers.tick(2000);
  assert.deepEqual(said, [], 'it was taken away');
  document.querySelector('main')?.append(editor);
  tellWithoutParts(editor);
  t.mock.timers.tick(1900);
  assert.deepEqual(said, [], 'an app may load its parts late');
  // A textarea is drawn first when the author opens the form.
  for (const name of USED) if (name !== 'ui-textarea' && name !== 'ui-popover')
    window.customElements.define(name, class extends window.HTMLElement {});
  t.mock.timers.tick(100);
  const LINE = 'Agility: 2 seconds after the page, these BarkUI parts weren’t loaded: ui-popover, ui-textarea. '
    + 'What needs them doesn’t work until they are. docs/SDK.md says how to load them, under “Mount a workspace”.';
  assert.deepEqual(said, [LINE]);
  tellWithoutParts(editor);
  t.mock.timers.tick(2000);
  assert.deepEqual(said, [LINE], 'once');
});

test('a mounted editor without parts gives one line, also about the part that View needs', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { setTimeout: own } = window, { warn } = window.console, said = [];
  Object.assign(window, { setTimeout: globalThis.setTimeout });
  Object.assign(window.console, { warn: words => said.push(words) });
  t.after(() => { Object.assign(window, { setTimeout: own }); Object.assign(window.console, { warn }); });
  const app = await mountAgilityEditor(container(t), { section: whole() });
  t.mock.timers.tick(3000);
  app.destroy();
  assert.equal(said.length, 1);
  assert.match(said[0], /ui-popover, .*ui-textarea/);
});
