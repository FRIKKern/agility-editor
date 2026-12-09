import { deepEqual, equal, ok } from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { renderCanvas } from '../canvas/grid.js';
import { createM1Page } from '../model/m1-page.js';
import { mountPreviewRegion } from './preview-region.js';
import { MAIL_PREVIEW, TUI_PREVIEW } from './surface-switch.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');

/** The starting page, mail-ready (its data: image and section link are outside the email checkpoint). */
function page() {
  const section = createM1Page();
  Object.assign(section.blocks[2], { src: '/favicon.svg' });
  Object.assign(section.blocks[3], { href: '/guide' });
  return section;
}

/** The words a reader sees for each block on Web, Email and Terminal, for one saved section. */
function surfaces(/** @type {any} */ section, fields = []) {
  const { document } = new JSDOM('<!doctype html><main></main><div class="details"></div>').window;
  const canvas = document.createElement('div');
  document.querySelector('main').append(canvas);
  renderCanvas(canvas, section, 'wide', { selected: [], lifted: null, fields });
  const dock = /** @type {Element} */ (document.querySelector('.details'));
  const mail = mountPreviewRegion(dock, MAIL_PREVIEW, 'mail-preview');
  const tui = mountPreviewRegion(dock, TUI_PREVIEW, 'tui-preview');
  for (const preview of [mail, tui]) {
    preview.sync(section, fields);
    preview.setOpen(true);
  }
  const text = (/** @type {Element | null} */ node) => node?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  return {
    web: [...canvas.children].map((node) => text(node.firstElementChild)),
    email: text(mail.region.querySelector('[data-slot=agility-mail-content]')),
    terminal: text(tui.region.querySelector('pre')),
    labels: [...canvas.children].map((node) => node.getAttribute('aria-label')),
  };
}

test('a bound block shows the same no-value words on Web, Email and Terminal', () => {
  const section = page();
  section.blocks[0].binding = { field: 'title' };
  section.blocks[1].binding = { field: 'intro' };
  const fields = [{ name: 'title', title: 'Page title', type: 'string' }, { name: 'intro', type: 'text' }];
  const shown = surfaces(section, fields);
  const [title, intro] = ['[Page title: no value yet]', '[intro: no value yet]'];
  deepEqual(shown.web.slice(0, 2), [title, intro]);
  for (const surface of ['email', 'terminal']) {
    const words = shown[/** @type {'email' | 'terminal'} */ (surface)];
    ok(words.includes(title) && words.includes(intro), `${surface} shows both placeholders: ${words}`);
    ok(!words.includes('Welcome') && !words.includes('Start with a shape'), `${surface} hides the stored words`);
    ok(words.indexOf(title) < words.indexOf(intro), `${surface} keeps reading order`);
  }
  ok(!shown.email.includes('absent from the schema'));
  deepEqual(shown.labels.slice(0, 2), ['Hero', intro], 'a title fallback names the block when it has no label');
  // An unbound block keeps its stored words on all three.
  const words = 'Return to the top';
  ok(shown.web.includes(words) && shown.email.includes(words) && shown.terminal.includes(words), words);
});

test('a bound action shows its no-value words on Web, Email and Terminal and names its canvas group by them', () => {
  const section = page();
  const index = section.blocks.findIndex((block) => block.type === 'action');
  section.blocks[index].binding = { field: 'cta' };
  const shown = surfaces(section); // An older draft without any saved fields.
  const words = '[cta: no value yet]';
  equal(shown.web[index], words);
  equal(shown.labels[index], words, 'the canvas group name matches the words inside it');
  for (const surface of ['email', 'terminal']) {
    const seen = shown[/** @type {'email' | 'terminal'} */ (surface)];
    ok(seen.includes(words) && !seen.includes('Return to the top'), `${surface} shows the placeholder: ${seen}`);
  }
});

test('a saved field title with controls renders in Email and names the block on Web and Terminal', () => {
  const section = page();
  section.blocks[1].binding = { field: 'intro' };
  const shown = surfaces(section, [{ name: 'intro', title: 'A\u001b\u202e\nB', type: 'text' }]);
  const words = '[A B: no value yet]';
  equal(shown.web[1], words);
  equal(shown.labels[1], words);
  ok(shown.email.includes(words), shown.email);
  ok(shown.terminal.includes('[field: A B]') && shown.terminal.includes(words), shown.terminal);
  ok(!shown.terminal.includes('[field:intro]'), shown.terminal);
});

test('unbinding brings the stored words back on all three surfaces', () => {
  const shown = surfaces(page());
  equal(shown.web[0], 'Welcome');
  ok(shown.email.includes('Welcome') && shown.terminal.includes('Welcome'));
  ok(!`${shown.web} ${shown.email} ${shown.terminal}`.includes('no value yet'));
});

test('Terminal uses paragraph words before its layer name and keeps the name for an empty block', () => {
  const section = page();
  const paragraph = section.blocks[1];
  Object.assign(paragraph, { name: 'Intro layer' });
  const words = 'Start with a shape. See how it fits on a wide or compact page.';
  const shown = surfaces(section);
  equal(shown.web[1], words);
  ok(shown.email.includes(words) && shown.terminal.includes(words), words);
  ok(!shown.terminal.includes('Intro layer'), shown.terminal);

  Object.assign(paragraph, { text: '  ' });
  const empty = surfaces(section);
  ok(empty.terminal.includes('Intro layer'), empty.terminal);

  Object.assign(paragraph, { text: words, binding: { field: 'intro' } });
  const bound = surfaces(section);
  ok(bound.terminal.includes('[intro: no value yet]'), bound.terminal);
  ok(!bound.terminal.includes('Intro layer') && !bound.terminal.includes(words), bound.terminal);
});

/** The figure as each surface draws it: Web's markup, the email sheet's words, the terminal pane's lines. */
function figureOn(/** @type {any} */ section) {
  const { document } = new JSDOM('<!doctype html><main></main><div class="details"></div>').window;
  const canvas = document.createElement('div');
  document.querySelector('main').append(canvas);
  renderCanvas(canvas, section, 'wide', { selected: [], lifted: null });
  const dock = /** @type {Element} */ (document.querySelector('.details'));
  const mail = mountPreviewRegion(dock, MAIL_PREVIEW, 'mail-preview');
  const tui = mountPreviewRegion(dock, TUI_PREVIEW, 'tui-preview');
  for (const preview of [mail, tui]) {
    preview.sync(section);
    preview.setOpen(true);
  }
  // Panes draw no block id; the frame lists them in block order.
  const at = section.blocks.findIndex((/** @type {any} */ block) => block.id === 'img');
  const pane = (tui.region.querySelector('pre')?.textContent ?? '').split(/[└┗]/u)[at];
  const fig = canvas.querySelector('[data-block-id=img] figure'), img = fig?.querySelector('img');
  const frame = fig?.querySelector('[role=img]');
  return {
    web: { parts: [...fig?.children ?? []].map((node) => node.localName), caption: fig?.querySelector('figcaption')
      ?.textContent, img: img && [img.getAttribute('src'), img.alt, img.getAttribute('style')],
    frame: frame && [frame.localName, frame.getAttribute('aria-label'), frame.textContent] },
    email: [...mail.region.querySelectorAll('[data-slot=agility-mail-content] > *')].map((node) => node.textContent),
    terminal: pane?.split('\n').map((line) => line.replace(/^[│┃┌┏─━┘┛\s]+|[│┃─━┐┓\s]+$/gu, '')).filter(Boolean),
  };
}

const UNBOUND_FIGURE = {
  web: { parts: ['img', 'figcaption'], caption: 'A study in simple shapes.',
    img: ['/favicon.svg', 'A triangle centered on a plain background.', 'object-position: 50% 40%;'], frame: null },
  email: ['Image: A triangle centered on a plain background.', 'A study in simple shapes.'],
  // Terminal draws the image's stand-in above its caption, as Web does.
  terminal: [
    '[figure: A triangle centered on a plain background.]', 'A study in simple shapes.',
  ],
};

test('an unbound figure shows its caption on Web, Email and Terminal', () => {
  const shown = figureOn(page());
  deepEqual(shown.web, UNBOUND_FIGURE.web);
  ok(shown.email.join('|').includes(UNBOUND_FIGURE.email.join('|')), `email: ${shown.email}`);
  deepEqual(shown.terminal, UNBOUND_FIGURE.terminal);
});

test('a bound figure with no value shows the placeholder in its image slot and keeps its caption, on every surface',
  () => {
    const section = page();
    section.blocks[2].binding = { field: 'hero' };
    const words = '[hero: no value yet]', caption = 'A study in simple shapes.';
    const shown = figureOn(section);
    deepEqual(shown.web, { parts: ['div', 'figcaption'], caption, img: null, frame: ['div', words, words] },
      'Web: an empty frame named by the words where the picture was, the figure\'s own caption below');
    const email = shown.email.join('|');
    ok(email.includes(`${words}|${caption}`), `Email: the words stand in for the image, then the caption: ${email}`);
    equal(shown.email.filter((line) => line === words).length, 1, `email says it once: ${email}`);
    ok(!email.includes('Image:') && !email.includes('triangle'), email);
    deepEqual(shown.terminal, ['[field:hero]', `[figure: ${words}]`, caption],
      'Terminal: the placeholder on its media line, then the figure caption');
    // With no caption of its own, Web captions it as an unbound figure would, by its label: never the words twice.
    delete section.blocks[2].caption;
    const noCaption = figureOn(section);
    deepEqual(noCaption.web.caption, 'Figure');
    deepEqual(noCaption.terminal, ['[field:hero]', `[figure: ${words}]`, 'Figure']);
    // Unbinding brings the stored figure back on every surface.
    section.blocks[2].caption = caption;
    delete section.blocks[2].binding;
    deepEqual(figureOn(section).web, UNBOUND_FIGURE.web);
  });
