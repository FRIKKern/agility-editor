import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import { formatLine } from '../src/canvas/format-line.js';
import { blockDrawing } from '../src/chrome/block-drawings.js';

function open(t, width = 1024, canvas = false) {
  const { window: w } = new JSDOM('<main><div data-block-id="a"><p tabindex="0"></p></div></main><button></button>');
  t.after(() => w.close());
  w.innerWidth = width;
  const doc = w.document, box = doc.querySelector('p'), calls = [];
  const lines = [], selection = [4, 8], state = { bold: false, italic: true, href: '', mixedLink: false };
  let listener, y = 90, row = 40;
  box.getBoundingClientRect = () => new w.DOMRect(100, y, 600, 100);
  box.parentNode.getBoundingClientRect = box.getBoundingClientRect;
  if (canvas) {
    const page = doc.querySelector('main');
    page.dataset.slot = 'agility-canvas';
    page.getBoundingClientRect = () => new w.DOMRect(0, 0, width, 768);
  }
  box.focus();
  const change = why => listener?.(why);
  const stop = formatLine({ doc, box: () => box, range: () => selection, state: () => state,
    lines: () => lines.map(([left, top, width]) => new w.DOMRect(left, y + top, width, 20)),
    rect: () => selection[0] === selection[1] ? null : new w.DOMRect(170, y + row, 60, 20),
    toggle(kind) { calls.push(kind); state[kind] = !state[kind]; change('mark'); },
    focus() { box.focus(); calls.push([...selection]); },
    link(href) {
      calls.push(href);
      if (href.startsWith('<')) return 'Not a link: ' + href;
      state.href = href;
      change('mark');
      return '';
    },
    onChange(fn) { listener = fn; return () => { listener = null; }; },
  });
  const line = () => doc.querySelector('[data-slot=agility-format-line]');
  const visible = () => !!line() && !line().hidden;
  const key = (key, options) => doc.activeElement.dispatchEvent(
    new w.KeyboardEvent('keydown', { key, cancelable: true, bubbles: true, ...options }));
  const scroll = top => { y = top; doc.dispatchEvent(new w.Event('scroll')); };
  /** Another block comes above this one. */
  const draw = top => { y = top; box.parentNode.before(doc.createElement('div')); };
  const wrap = top => { row = top; w.dispatchEvent(new w.Event('resize')); };
  return { w, doc, box, lines, selection, state, line, visible, change, calls, key, scroll, wrap, draw, stop, subscribed: () => !!listener };
}

test('the selection settles before the line follows it, and dismissal lasts until a new selection', t => {
  const x = open(t);
  x.box.dispatchEvent(new x.w.MouseEvent('pointerdown', { bubbles: true }));
  x.change('select');
  equal(x.visible(), false);
  x.box.dispatchEvent(new x.w.MouseEvent('pointerup', { bubbles: true }));
  ok(x.visible());
  equal(x.line().style.left, '720px');
  equal(x.line().style.top, '123px');
  x.scroll(40);
  equal(x.line().style.top, '73px');
  x.change('type');
  x.scroll(75);
  equal(x.visible(), false);
  x.change('select');
  ok(x.visible());
  x.doc.body.dispatchEvent(new x.w.MouseEvent('pointerdown', { bubbles: true }));
  equal(x.visible(), false);
  x.change('select');
  x.selection[1] = 4;
  x.change('select');
  equal(x.visible(), false);
  x.stop();
  equal(x.subscribed(), false);
  equal(x.line(), null);
  equal(x.key('F10', { altKey: true }), true);
});

test('one tab stop, shortcuts, pressed marks and a return to the selected words', t => {
  const x = open(t);
  x.change('select');
  const bar = x.line()?.querySelector('ui-toolbar[aria-label=Formatting]');
  ok(bar);
  const buttons = [...bar.querySelectorAll('[data-slot=toolbar-button]')];
  deepEqual(buttons.map(b => b.tabIndex), [0, -1, -1]);
  deepEqual(buttons.map(b => b.getAttribute('aria-pressed')), ['false', 'true', 'false']);
  for (const b of buttons) ok(b.getAttribute('aria-keyshortcuts'));
  const [bold, italic, link] = buttons;
  ok(link.querySelector('svg'));
  equal(x.key('F10', { altKey: true }), false);
  equal(x.doc.activeElement, bold);
  x.key('ArrowRight');
  equal(x.doc.activeElement, italic);
  equal(italic.tabIndex, 0);
  x.key('ArrowLeft');
  equal(x.doc.activeElement, bold);
  bold.click();
  equal(x.doc.activeElement, x.box);
  equal(bold.getAttribute('aria-pressed'), 'true');
  equal(italic.dispatchEvent(new x.w.MouseEvent('mousedown', { cancelable: true, bubbles: true })), false);
  italic.click();
  deepEqual(x.calls, ['bold', [4, 8], 'italic', [4, 8]]);
});

test('Tab from the text passes the buttons, both ways, and Shift+Tab from them goes back to the words', t => {
  const x = open(t), line = '[data-slot=agility-format-line]';
  for (const how of [{}, { shiftKey: true }]) {
    x.change('select');
    ok(x.visible());
    x.key('Tab', { ctrlKey: true });
    x.key('Tab', { isComposing: true });
    ok(x.visible(), 'the author stays in the text');
    equal(x.key('Tab', how), true, 'the browser goes on by itself');
    equal(x.visible(), false, 'and finds no button on its way');
  }
  x.change('select');
  x.key('F10', { altKey: true });
  ok(x.doc.activeElement.closest(line));
  equal(x.key('Tab', { shiftKey: true }), false);
  equal(x.doc.activeElement, x.box);
  deepEqual(x.calls.at(-1), [4, 8]);
  ok(x.visible());
  x.key('F10', { altKey: true });
  equal(x.key('Tab'), true, 'on from the buttons too');
});

test('the address replaces the buttons, keeps refusals as text and saves or removes one link', t => {
  const x = open(t);
  x.change('select');
  ok(x.visible());
  x.line().querySelectorAll('[data-slot=toolbar-button]')[2].click();
  const field = () => x.line().querySelector('input');
  const action = () => x.line().querySelector('[data-slot=button]');
  const edit = text => { field().value = text; field().dispatchEvent(new x.w.Event('input', { bubbles: true })); };
  equal(field(), x.doc.activeElement);
  equal(field().placeholder, 'Paste a link', 'it is whole at 800 px too');
  ok(field().getAttribute('aria-label'));
  equal(action().textContent, 'Add');
  equal(x.line().style.left, '720px');
  equal(x.line().style.width, '240px');
  edit('<img src=x>');
  x.key('Enter');
  equal(field(), x.doc.activeElement);
  equal(field().value, '<img src=x>');
  ok(x.line().textContent.includes('Not a link: <img src=x>'));
  equal(x.line().querySelector('img'), null);
  edit('farm.example/diary');
  x.key('Enter');
  deepEqual(x.calls.slice(-2), ['https://farm.example/diary', [4, 8]]);
  equal(x.doc.activeElement, x.box);
  x.change('ask-link');
  equal(field().value, 'https://farm.example/diary');
  equal(action().textContent, 'Remove');
  edit('/visit');
  equal(action().textContent, 'Save');
  action().click();
  equal(x.state.href, '/visit');
  x.change('ask-link');
  action().click();
  deepEqual(x.calls.slice(-2), ['', [4, 8]]);
  equal(x.doc.activeElement, x.box);
});

test('the address is one box, framed as a whole while it is written, and a button in it by itself', t => {
  for (const [width, air] of [[1024, '0px 12px'], [870, '0px 8px']]) {
    const x = open(t, width);
    x.change('ask-link');
    const input = x.doc.activeElement, row = input.closest('[data-slot=agility-format-line] > div');
    const save = row.querySelector('[data-slot=button]');
    equal(row.style.outline, '2px solid var(--ui-ring-border)');
    deepEqual([input.style.boxShadow, input.style.outline, input.style.clipPath], ['none', 'none', 'none']);
    deepEqual([input.style.padding, save.style.padding], [air, air]);
    ok(row.contains(save));
    save.focus();
    equal(row.style.outline, 'none');
    deepEqual([save.style.boxShadow, save.style.outline], ['', ''], 'BarkUI frames the button');
    input.focus();
    equal(row.style.outline, '2px solid var(--ui-ring-border)');
  }
});

test('Escape cancels an address, then dismisses the buttons, without ending the text', t => {
  const x = open(t);
  x.change('ask-link');
  equal(x.doc.activeElement.localName, 'input');
  equal(x.key('Escape'), false);
  ok(x.visible());
  equal(x.doc.activeElement, x.box);
  equal(x.key('Escape'), false);
  equal(x.visible(), false);
  deepEqual(x.calls, [[4, 8]]);
  x.change('close');
  equal(x.line(), null);
  equal(x.subscribed(), false);
});

test('an adjacent block, a panel or a narrow margin leaves only the requested address below', t => {
  const x = open(t, 870);
  x.change('select');
  ok(x.visible());
  x.change('ask-link');
  const [input, save] = [x.doc.activeElement, x.line().querySelector('[data-slot=button]')];
  const looks = () => [x.line().style.left, x.line().style.top, x.line().style.width, input.style.width,
    save.style.width];
  deepEqual(looks(), ['720px', '123px', '138px', '100%', '100%'], 'two rows, from where the buttons stood');
  x.w.innerHeight = 180;
  x.scroll(90);
  deepEqual(looks(), ['720px', '123px', '150px', '0px', ''], 'one row where two would leave the window');
  x.w.innerHeight = 768;
  x.key('Escape');
  const other = x.doc.querySelector('main').appendChild(x.doc.createElement('div'));
  other.dataset.blockId = 'next';
  other.getBoundingClientRect = () => new x.w.DOMRect(770, 100, 90, 80);
  x.change('select');
  equal(x.visible(), false);
  other.removeAttribute('data-block-id');
  other.className = 'inspector';
  x.change('select');
  equal(x.visible(), false);
  other.className = '';
  x.w.innerWidth = 780;
  x.change('select');
  equal(x.visible(), false);
  x.change('ask-link');
  equal(x.doc.activeElement.localName, 'input');
  ok(x.box.parentNode.contains(x.doc.activeElement));
  x.key('Escape');
  equal(x.visible(), false);
  equal(x.doc.activeElement, x.box);
});

test('two rows may lie over a picture under the text, never over words', t => {
  const x = open(t, 870), below = x.doc.querySelector('main').appendChild(x.doc.createElement('div'));
  below.dataset.blockId = 'below';
  below.textContent = 'Words';
  below.getBoundingClientRect = () => new x.w.DOMRect(50, 160, 760, 200);
  let words = [];
  x.w.Range.prototype.getClientRects = () => words;
  x.change('ask-link');
  equal(x.line().style.width, '138px');
  words = [new x.w.DOMRect(100, 165, 700, 20)];
  x.scroll(90);
  equal(x.line().style.width, '150px', 'one row');
  equal(x.line().style.top, '123px');
});

test('the link sign is the whole chain that stands by Action in + Block', t => {
  const x = open(t);
  x.change('select');
  const drawn = svg => [...svg.querySelectorAll('path')].map(p => [p.getAttribute('d'), p.getAttribute('transform')]);
  deepEqual(drawn(x.line().querySelector('svg')), drawn(blockDrawing(x.doc, 'action')));
});

test('the words stay marked while their address is written, outside the text, and no longer', t => {
  const x = open(t), marks = () => x.doc.querySelector('[data-slot=agility-chosen-words]');
  const places = () => [marks().style.top, ...[...marks().children].map(({ style }) =>
    [style.left, style.top, style.width].join(' '))];
  x.lines.push([170, 0, 530], [100, 20, 60]);
  x.change('select');
  equal(marks(), null, 'the browser marks them itself');
  const gone = [
    () => x.key('Escape'),
    () => {
      x.doc.activeElement.value = 'farm.example';
      x.doc.activeElement.dispatchEvent(new x.w.Event('input'));
      x.key('Enter');
    },
    () => x.doc.body.dispatchEvent(new x.w.MouseEvent('pointerdown', { bubbles: true })),
    () => x.change('close'),
  ];
  for (const go of gone) {
    x.change('ask-link');
    x.scroll(90);
    equal(x.doc.activeElement.localName, 'input');
    deepEqual(places(), ['90px', '70px 0px 530px', '0px 20px 60px']);
    x.scroll(50);
    equal(places()[0], '50px', 'they follow the page');
    equal(x.box.contains(marks()) || x.box.parentNode.contains(marks()), false);
    deepEqual([marks().textContent, marks().getAttribute('aria-hidden')], ['', 'true']);
    go();
    equal(marks(), null);
  }
});

test('retyping a link never turns Save into Remove, and an empty Add cannot remove mixed links', t => {
  const x = open(t);
  x.state.href = '/park';
  x.change('ask-link');
  const input = x.doc.activeElement;
  input.value = '/park';
  input.dispatchEvent(new x.w.Event('input'));
  x.key('Enter');
  equal(x.calls[0], '/park');
  x.state.mixedLink = true;
  x.change('ask-link');
  equal(x.doc.activeElement.value, '');
  x.key('Enter');
  ok(!x.calls.includes(''));
  equal(x.doc.activeElement, input);
});

test('the page is drawn again with nothing scrolled: the line and the marked words go where the words are', async t => {
  const x = open(t, 1024, true), later = () => new Promise(done => { setTimeout(done); });
  x.lines.push([170, 0, 530]);
  x.change('select');
  equal(x.line().style.top, '83px');
  x.draw(150);
  await later();
  equal(x.line().style.top, '143px');
  x.change('ask-link');
  const marks = () => x.doc.querySelector('[data-slot=agility-chosen-words]');
  equal(marks().style.top, '150px');
  x.draw(190);
  await later();
  deepEqual([marks().style.top, x.line().style.top], ['190px', '183px']);
  equal(x.doc.activeElement.localName, 'input');
  // Others' words before the chosen ones, in the same text.
  x.lines[0] = [200, 20, 60];
  x.change('renew');
  const { left, top, width } = marks().firstChild.style;
  deepEqual([left, top, width, x.line().style.top], ['100px', '20px', '60px', '203px']);
  equal(x.doc.activeElement.localName, 'input');
  x.key('Escape');
  x.change('type');
  x.change('renew');
  x.draw(90);
  await later();
  equal(x.visible(), false, 'what was put away stays away');
});

test('after a reflow the line follows the selection to its new row, and never leaves the window', t => {
  const x = open(t);
  x.change('select');
  x.w.innerHeight = 200;
  x.wrap(100);
  equal(x.visible(), false);
  x.w.innerHeight = 400;
  x.wrap(80);
  ok(x.visible());
  equal(x.line().style.top, '163px');
});
