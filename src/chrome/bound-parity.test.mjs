import { deepEqual, equal, ok } from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { renderCanvas } from '../canvas/grid.js';
import { createM1Page } from '../model/m1-page.js';
import { mountPreviewRegion } from './preview-region.js';
import { MAIL_PREVIEW, TUI_PREVIEW } from './surface-switch.js';
import { mailBody, mailLines } from '../../test-support/mail-frame.mjs';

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
    email: text(mailBody(mail.region)),
    terminal: text(tui.region.querySelector('pre')),
    labels: [...canvas.children].map((node) => node.getAttribute('aria-label')),
  };
}

test('a bound block with no value shows its placeholder on Web; Email and Terminal leave it out for readers', () => {
  const section = page();
  section.blocks[0].binding = { field: 'title' };
  section.blocks[1].binding = { field: 'intro' };
  const fields = [{ name: 'title', title: 'Page title', type: 'string' }, { name: 'intro', type: 'text' }];
  const shown = surfaces(section, fields);
  const [title, intro] = ['[Page title: no value yet]', '[intro: no value yet]'];
  deepEqual(shown.web.slice(0, 2), [title, intro]);
  for (const surface of ['email', 'terminal']) {
    const words = shown[/** @type {'email' | 'terminal'} */ (surface)];
    ok(!/no value yet|\[field|Page title|intro/.test(words), `${surface} draws no placeholder or badge: ${words}`);
    ok(!words.includes('Welcome') && !words.includes('Start with a shape'), `${surface} hides the stored words`);
    ok(words.indexOf('A study in simple shapes.') < words.indexOf('Return to the top'), `${surface} keeps order`);
  }
  ok(!shown.email.includes('absent from the schema'));
  deepEqual(shown.labels.slice(0, 2), ['Heading: Hero', `Paragraph: ${intro}`],
    'a title fallback names the block when it has no label, after its type');
  // An unbound block keeps its stored words on all three.
  const words = 'Return to the top';
  ok(shown.web.includes(words) && shown.email.includes(words) && shown.terminal.includes(words), words);
});

test('a bound action with no value shows its placeholder on Web and names its canvas group by it; readers miss it',
  () => {
    const section = page();
    const index = section.blocks.findIndex((block) => block.type === 'action');
    section.blocks[index].binding = { field: 'cta' };
    // Listed with no title: a list that lacks it would name it as missing (missing-field.test.mjs).
    const shown = surfaces(section, [{ name: 'cta', type: 'string' }]);
    const words = '[cta: no value yet]';
    equal(shown.web[index], words);
    equal(shown.labels[index], `Action: ${words}`, 'the canvas group name says its type, then the words inside it');
    for (const surface of ['email', 'terminal']) {
      const seen = shown[/** @type {'email' | 'terminal'} */ (surface)];
      ok(!seen.includes(words) && !seen.includes('Return to the top'), `${surface} leaves the action out: ${seen}`);
    }
  });

test('a saved field title with controls names the block on Web; Email and Terminal draw neither it nor its key', () => {
  const section = page();
  section.blocks[1].binding = { field: 'intro' };
  const shown = surfaces(section, [{ name: 'intro', title: 'A\u001b\u202e\nB', type: 'text' }]);
  const words = '[A B: no value yet]';
  equal(shown.web[1], words);
  equal(shown.labels[1], `Paragraph: ${words}`);
  for (const seen of [shown.email, shown.terminal]) ok(!/A B|intro|\[field/.test(seen), seen);
});

test('unbinding brings the stored words back on all three surfaces', () => {
  const shown = surfaces(page());
  equal(shown.web[0], 'Welcome');
  ok(shown.email.includes('Welcome') && shown.terminal.includes('Welcome'));
  ok(!`${shown.web} ${shown.email} ${shown.terminal}`.includes('no value yet'));
});

test('Terminal uses paragraph words and omits an empty paragraph with a layer name', () => {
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
  ok(!empty.terminal.includes('Intro layer'), empty.terminal);

  Object.assign(paragraph, { text: words, binding: { field: 'intro' } });
  const bound = surfaces(section);
  ok(!/no value yet|Intro layer/.test(bound.terminal) && !bound.terminal.includes(words), bound.terminal);
  Object.assign(paragraph, { binding: { field: 'intro', fallback: 'Fallback words.' } });
  const fallback = surfaces(section).terminal;
  ok(fallback.includes('[field:intro]') && fallback.includes('Fallback words.'), fallback);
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
    email: mailLines(mail.region),
    terminal: pane?.split('\n').map((line) => line.replace(/^[│┃┌┏─━┘┛\s]+|[│┃─━┐┓\s]+$/gu, '')).filter(Boolean),
  };
}

const UNBOUND_FIGURE = {
  web: { parts: ['img', 'figcaption'], caption: 'A study in simple shapes.',
    img: ['/favicon.svg', 'A triangle centered on a plain background.',
      'width: 100%; aspect-ratio: 2 / 1; object-fit: cover; object-position: 50% 40%;'], frame: null },
  email: ['img: A triangle centered on a plain background.', 'A study in simple shapes.'],
  // Terminal draws the image's stand-in above its caption, as Web does.
  terminal: [
    '[image: A triangle centered on a plain background.]', 'A study in simple shapes.',
  ],
};

test('an unbound figure shows its caption on Web, Email and Terminal', () => {
  const shown = figureOn(page());
  deepEqual(shown.web, UNBOUND_FIGURE.web);
  ok(shown.email.join('|').includes(UNBOUND_FIGURE.email.join('|')), `email: ${shown.email}`);
  deepEqual(shown.terminal, UNBOUND_FIGURE.terminal);
});

test('a bound figure with no value shows the placeholder in its image slot and caption on Web; readers miss it',
  () => {
    const section = page();
    section.blocks[2].binding = { field: 'hero' };
    const words = '[hero: no value yet]', caption = 'A study in simple shapes.';
    const shown = figureOn(section);
    deepEqual(shown.web, { parts: ['div', 'figcaption'], caption, img: null, frame: ['div', words, words] },
      'Web: an empty frame named by the words where the picture was, the figure\'s own caption below');
    const email = shown.email.join('|');
    ok(!/no value yet|triangle|Image:/.test(email) && !email.includes(caption), `Email leaves it out: ${email}`);
    // The pane at the figure's index is the next block's: the Terminal draws no figure pane.
    ok(!shown.terminal?.some((line) => /\[field|\[figure|no value yet/.test(line) || line === caption),
      `${shown.terminal}`);
    // Unbinding brings the stored figure back on every surface.
    delete section.blocks[2].binding;
    deepEqual(figureOn(section).web, UNBOUND_FIGURE.web);
  });
