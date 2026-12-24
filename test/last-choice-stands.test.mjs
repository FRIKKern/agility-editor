// The last thing the author chose is where they are, also when they chose nothing. Only their own press or key moves
// them, also one the app answers with `focusBlock`: not an Undo that is answered late, not the app's `select`, and not
// a `focusBlock` the app calls by itself. An app that is asked about each step (`accept`) takes its time here, and
// letters typed meanwhile are stored where they were typed.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { startPage } from '../scripts/lib/start-page.mjs';
import { placeOf } from '../test-support/drawn-page.mjs';
import { open } from '../test-support/drawn-slow-app.mjs';
import { later, quiet, view } from '../test-support/slow-app.mjs';

const page = (heading = 'He', text = 'Mid', last = 'Last') => [{ id: 'h1', type: 'heading', level: 1, heading },
  { id: 'p1', type: 'paragraph', text }, { id: 'p2', type: 'paragraph', text: last }];

/** What the author does, in order: `p1:click` last in its words, `p1:enter`, `p1:tap` with a finger, `p1:key` and
 * `p1:tab` only choose it, and `p1:app` presses it in the app's own list, which calls `focusBlock`. `p1:code` is the
 * app's `focusBlock` too, with no press before it. `p1:hold=yes` is a click with the answer while the button is down.
 * `beside` presses beside all blocks; `yes` and `no` are the app's; else a key, or `all`.
 * @param {any} me @param {string} walk */
async function goes(me, walk) {
  const { canvas, editor } = me;
  for (const what of walk.split(' ').filter(Boolean)) {
    const [id, way] = what.split(':');
    if (way === 'click') await me.back(id);
    else if (way === 'enter') await me.go(id, 'Enter');
    else if (way === 'tap') await me.touch.click(me.node(id).firstElementChild, placeOf(canvas, id, 1));
    else if (way === 'tab') { me.node(id).focus(); await quiet(); }
    else if (way === 'app') await me.app(id);
    else if (way?.startsWith('hold=')) {
      const at = me.node(id).querySelector('textarea') ?? me.node(id).firstElementChild;
      const place = placeOf(canvas, id, (at.value ?? at.textContent).length || 1);
      await me.hand.down(at, place);
      await goes(me, way.slice(5));
      await me.hand.up(at.isConnected ? at : canvas, place);
    } else if (way === 'code') { await later(5); editor.focusBlock(id); await quiet(); }
    else if (way === 'key') {
      const ids = [...canvas.querySelectorAll('[data-block-id]')].map((/** @type {any} */ at) => at.dataset.blockId);
      const steps = ids.indexOf(id) - ids.indexOf(me.at()[0]);
      for (let i = 0; i < Math.abs(steps); i++) await me.press(steps < 0 ? 'ArrowUp' : 'ArrowDown');
      equal(me.at()[0], id);
    } else if (what === 'beside') await me.hand.click(canvas, { x: 700, y: 1900 });
    else if (what === 'undo' || what === 'redo') { me[what](); await quiet(); }
    else if (what === 'yes') { await me.answer(); await later(35); }
    else if (what === 'no') { me.fail('no'); await me.answer(); me.fail(''); await later(35); }
    else if (what === 'all') await me.all(35);
    else await me.press(what);
  }
}
/** Where all the words are at last: the text is finished as with Escape, and the app has answered. @param {any} me */
async function ends(me) {
  await me.all(35);
  if (me.box().localName === 'textarea') await me.press('Escape');
  await me.all(35);
  return [me.texts(), me.boxes()];
}
/** @param {string} name @param {any[]} blocks @param {string} walk @param {string[]} texts @param {any} [more] */
const tries = (name, blocks, walk, texts, more) => test(name, async (t) => {
  const me = await open(t, blocks);
  more?.(me);
  await goes(me, walk);
  deepEqual(await ends(me), [texts, []]);
});

// An Undo or Redo waits, and the author chooses another block.
for (const [side, before, title] of [['undo', '', 'He'], ['redo', 'undo all ', 'Hey']]) {
  for (const way of ['tap', 'key', 'tab', 'app']) {
    tries(`${side}, and another text chosen (${way}) before the answer: it stays chosen, and Enter opens it`, page(),
      `h1:enter y Escape all ${before}p2:tab ${side} p1:${way} yes Enter a b`, [title, 'Midab', 'Last']);
    if (way !== 'tap') tries(`${side}, and “Start writing” chosen (${way}) before the answer: the letters go there`,
      page('He', ''), `h1:enter y Escape all ${before}p2:tab ${side} p1:${way} yes a b`, [title, 'ab', 'Last']);
  }
  test(`${side}, and nothing chosen since: it ends at the block of its step, as ever`, async (t) => {
    const me = await open(t, page());
    await goes(me, `h1:enter y Escape all ${before}p2:tab ${side} yes`);
    deepEqual([me.at()[0], me.editor.selected, me.texts()], ['h1', ['h1'], [title, 'Mid', 'Last']]);
  });
}
test('Undo, and another block chosen before the answer: the app is told of that block, once', async (t) => {
  const me = await open(t, page()), told = /** @type {string[]} */ ([]);
  await goes(me, 'h1:enter y Escape all p2:tab undo');
  me.editor.addEventListener('bp-agility:select', (/** @type {any} */ ev) => told.push(ev.detail.ids.join()));
  await goes(me, 'p1:app yes');
  deepEqual([told, me.editor.selected], [['p1'], ['p1']]);
});
test('Undo, and a press beside all blocks before the answer: nothing is chosen, and it stays so', async (t) => {
  const me = await open(t, page());
  await goes(me, 'h1:enter y Escape all undo beside yes a');
  deepEqual([me.editor.selected, me.texts(), me.boxes()], [[], ['He', 'Mid', 'Last'], []]);
});
test('Undo, and two blocks chosen with Shift before the answer: both stay chosen', async (t) => {
  const me = await open(t, page());
  me.editor.section = startPage();
  await quiet();
  await goes(me, 'h1:enter y Escape all undo img:tab');
  await me.press('ArrowUp', { shiftKey: true });
  deepEqual(me.editor.selected, ['p1', 'img']);
  await goes(me, 'yes');
  deepEqual(me.editor.selected, ['p1', 'img']);
});
tries('two Undos, and then another block: it stays chosen through both', page('He', ''),
  'h1:enter y Escape all p2:enter z Escape all undo undo p1:tab yes yes a b', ['He', 'ab', 'Last']);
test('Undo, another block, and Undo again: the last Undo was the last thing they did', async (t) => {
  const me = await open(t, page());
  await goes(me, 'h1:enter y Escape all p2:enter z Escape all undo p1:tab undo all');
  deepEqual([me.at()[0], me.texts()], ['h1', ['He', 'Mid', 'Last']]);
});
tries('Undo that is refused, and another block chosen before that: it stays chosen', page('He', ''),
  'h1:enter y Escape all p2:tab undo p1:tab no a b', ['Hey', 'ab', 'Last']);
test('Undo takes the chosen block away: it ends where its step was', async (t) => {
  const me = await open(t, page());
  await goes(me, 'p1:enter Enter N Escape all');
  const made = me.editor.section.blocks[2].id;
  await goes(me, `p2:tab undo ${made}:tab yes`);
  deepEqual([me.at()[0], me.texts()], ['p1', ['He', 'Mid', 'Last']]);
});

// The same, from a text that is open.
for (const answer of ['yes', 'no']) for (const typed of ['', ' a b']) {
  const title = answer === 'yes' ? 'He' : 'Hey', words = typed ? 'Lastab' : 'Last';
  tries(`Undo in an open text${typed && ', letters'}, another block, and a ${answer}: writing goes on in that one`,
    page('He', ''), `h1:enter y Escape all p2:enter undo${typed} p1:tab ${answer} c d`, [title, 'cd', words]);
}
tries('Undo in a new paragraph, letters, and another block: the letters are stored once, and stay there', page('He', ''),
  'h1:enter y Escape all p2:enter Enter undo a b p1:tab yes c d', ['He', 'cd', 'Last', 'ab']);
tries('Undo of words that are in an open text still, and another block: writing goes on in that one', page('He', ''),
  'p2:enter z undo p1:tab yes yes c d', ['He', 'cd', 'Last']);
tries('Undo in an open text, another block, and back in the text: writing goes on there', page('He', ''),
  'h1:enter y Escape all p2:enter undo a p1:tab p2:click b yes c', ['He', '', 'Lastabc']);

// Letters wait for a text, and the author chooses.
tries('letters wait, and Undo has been answered: the block they chose last takes the next', page('He', ''),
  'h1:enter y Escape all undo p2:click a p1:tab yes c d', ['He', 'cd', 'Lasta']);
tries('Escape in a text without letters: the next go on in it, not in the one before', page(),
  'h1:click ! p1:click a p2:click Escape Enter b c', ['He!', 'Mida', 'Lastbc']);
tries('Escape in a text without letters: Backspace takes none from the one before', page(),
  'h1:click ! p1:click a b c p2:click Escape Backspace Backspace', ['He!', 'Midabc', 'Last']);
tries('Escape in “Start writing”: the next letters go in it, not in the title', page('', ''),
  'p2:click ! h1:click a p1:click Escape b c', ['a', 'bc', 'Last!']);
tries('Escape as the page is at a text that waited before: the author is where they pressed it', page('', 'Mid'),
  'h1:enter F p2:click a p1:click b p2:click yes Escape Enter c', ['F', 'Midb', 'Lastac']);
tries('a press beside all blocks: Backspace takes no letter that waits', page(),
  'h1:click ! p1:click a b c beside Backspace Backspace', ['He!', 'Midabc', 'Last']);
tries('the same block chosen again: Backspace takes no letter that waits for its text', page(),
  'h1:click ! p1:click a b p2:tab p1:tab Backspace', ['He!', 'Midab', 'Last']);
tries('chosen again before any letter, and Enter: its text opens with the letters', page(),
  'h1:click ! p1:click p1:app Enter a b', ['He!', 'Midab', 'Last']);
tries('back in a text that was refused, which letters wait for too: writing goes on there', page(),
  'h1:click x p1:click a h1:click b p1:click c no h1:click d yes e yes f g', ['Hexdefgb', 'Midac', 'Last']);
tries('back in a text that was refused, and nothing typed until the app has answered again: it is open still', page(),
  'h1:click x p1:click a h1:click b p1:click c no h1:click yes yes f g', ['Hexfgb', 'Midac', 'Last']);
tries('Enter in a new title, another text, and back in the title before the answer: writing goes on in the title',
  page('', ''), 'h1:click H e y Enter p2:click b h1:click yes c', ['Heyc', '', 'Lastb']);
test('two texts wait, and a third block is chosen: neither opens over it', async (t) => {
  const me = await open(t, [...page(), { id: 'p3', type: 'paragraph', text: 'More' }]), seen = /** @type {any[]} */ ([]);
  await goes(me, 'h1:click ! p1:click a p2:click b p3:tab');
  me.canvas.addEventListener('focusin', () => seen.push(me.at()[0]));
  await me.all(35);
  ok(seen.every((id) => id === 'p3'), `the focus stays: ${seen}`);
  await goes(me, 'Enter c d');
  deepEqual(await ends(me), [['He!', 'Mida', 'Lastb', 'Morecd'], []]);
});
test('words pasted on a block chosen since go there, and not in the text that waits', async (t) => {
  const me = await open(t, page('He', ''));
  await goes(me, 'h1:click ! p2:click b p1:tab');
  me.box().dispatchEvent(Object.assign(new view.Event('paste', { bubbles: true, cancelable: true }),
    { clipboardData: { files: [], getData: () => 'Pasted' } }));
  deepEqual(await ends(me), [['He!', 'Pasted', 'Lastb'], []]);
});
test('a click in a new paragraph that waits, and then the block above it: Backspace takes nothing', async (t) => {
  const me = await open(t, page());
  await goes(me, 'p2:enter Enter N Escape h1:click a');
  await me.hand.click(me.node('p2').querySelector('textarea'), placeOf(me.canvas, 'p2', 0));
  await goes(me, 'p2:app Backspace');
  deepEqual(await ends(me), [['Hea', 'Mid', 'Last', 'N'], []]);
});
for (const text of ['Mid', '']) {
  test(`the answer comes while the button is down on ${text ? 'a text' : '“Start writing”'}: it opens`, async (t) => {
    const me = await open(t, page('He', text)), place = placeOf(me.canvas, 'p1', text.length || 1);
    await goes(me, 'h1:click ! p2:click a');
    const at = me.node('p1').firstElementChild;
    await me.hand.down(at, place);
    await goes(me, 'yes');
    await me.hand.up(at.isConnected ? at : me.canvas, place);
    await goes(me, 'b c');
    deepEqual(await ends(me), [['He!', `${text}bc`, 'Lasta'], []]);
  });
}

// `select` is the app's, and the author goes on where they are.
const onStored = ({ editor }) => editor.addEventListener('bp-agility:ops',
  (/** @type {any} */ ev) => editor.select([ev.detail.ops[0].id]));
for (const [title, text] of [['', ''], ['', 'Mid']]) {
  tries(`the app selects what was stored, and the author writes in ${text ? 'a text' : '“Start writing”'}`,
    page(title, text), 'h1:click H e y p1:click F i yes r s', ['Hey', `${text}Firs`, 'Last'], onStored);
}
tries('the app selects what it is told is selected, while an Undo waits: the author’s choice stands', page('He', ''),
  'h1:enter y Escape all undo p2:click a p1:tab yes c d', ['He', 'cd', 'Lasta'],
  (/** @type {any} */ { editor }) => {
    let within = false;
    editor.addEventListener('bp-agility:select', (/** @type {any} */ ev) => {
      if (within) return;
      within = true;
      editor.select(ev.detail.ids);
      within = false;
    });
  });
tries('the app selects another block while an Undo waits: the author’s own choice stands', page('He', ''),
  'h1:enter y Escape all p2:tab undo p1:tab yes c d', ['He', 'cd', 'Last'],
  (/** @type {any} */ { editor }) => {
    let once = false;
    editor.addEventListener('bp-agility:select', () => {
      if (once || editor.selected[0] !== 'p1') return;
      once = true;
      editor.select(['p2']);
    });
  });

// The app's `focusBlock` takes the author along when they asked for it, by a press or a key. As the app's own answer to
// a step it doesn't, whether it comes at once, in a promise or from a timer: the author can be somewhere else by then.
/** @type {Record<string, (run: () => void) => void>} */ const WHEN = { 'at once': (run) => run(),
  'in a promise': (run) => { void Promise.resolve().then(run); }, 'from a timer': (run) => { setTimeout(run, 2); } };
const HOW = { 'an app that answers at once': () => undefined, 'an app that answers in a promise': () => {
  let rev = 1;
  return async () => ({ rev: String(++rev) });
}, 'an app that takes its time': (/** @type {any} */ { editor }) => editor.accept };
for (const [when, does] of Object.entries(WHEN)) for (const [how, accept] of Object.entries(HOW)) {
  const goesTo = (/** @type {any} */ { editor }) => editor.addEventListener('bp-agility:ops',
    (/** @type {any} */ ev) => does(() => editor.focusBlock(ev.detail.ops[0].id)));
  // Later the text is open again, and goes to its block as it does whenever the app calls `focusBlock`.
  if (when === 'at once') test(`${how} goes to the block of an Undo ${when}: its text is open again`, async (t) => {
    const me = await open(t, page()), all = async () => { await me.all(5); await later(35); };
    me.editor.accept = accept(me);
    await goes(me, 'h1:enter y Escape');
    await all();
    await goes(me, 'p1:enter');
    goesTo(me);
    me.undo();
    await all();
    await goes(me, 'a b c');
    deepEqual([me.at(), me.boxes()], [['h1', 'Heabc', 5], ['Heabc']]);
  });
  if (when === 'from a timer' && how !== 'an app that takes its time') continue;
  for (const typed of ['', 'A B ']) {
    test(`${how} goes to what it has stored ${when}: ${typed ? 'letters and ' : ''}the next go where the author is`,
      async (t) => {
        const me = await open(t, page()), all = async () => { await me.all(5); await later(35); };
        me.editor.accept = accept(me);
        goesTo(me);
        await goes(me, `h1:click y p2:click${typed && ` ${typed.trim()}`}`);
        await all();
        await goes(me, 'Z');
        deepEqual([me.at()[0], me.at()[1]], ['p2', `Last${typed.replaceAll(' ', '')}Z`]);
      });
  }
}
tries('the app goes to a block by itself while letters wait: they go on in their text', page(),
  'h1:click ! p1:click a p2:code b yes c', ['He!', 'Midabc', 'Last']);
tries('the app goes to a block by itself while an Undo waits: it ends at the block of its step', page('He', ''),
  'p1:enter y Escape all p2:tab undo h1:code yes a b', ['He', 'ab', 'Last']);
tries('the app selects a block as it is pressed in its list, and goes to it: that is where the author is',
  page('He', ''), 'h1:click ! p2:click a p1:app yes b c', ['He!', 'bc', 'Lasta'],
  (/** @type {any} */ { editor }) => {
    const { focusBlock } = editor;
    editor.focusBlock = (/** @type {string} */ id) => { editor.select([id]); focusBlock.call(editor, id); };
  });

// The block whose text waits, chosen once more: the author is there already.
for (const [way, name] of [['tap', 'a finger'], ['app', 'the app’s list']]) {
  tries(`letters wait for a text, and it is pressed with ${name}: the next go on in it`, page(),
    `p1:click a p2:click b p2:${way} c yes d`, ['He', 'Mida', 'Lastbcd']);
}
tries('Enter in a block the app went to by itself, letters, and a tap on another: the next don’t go in the first',
  page('He', ''), 'p1:tab p2:code h1:click ! p2:code Enter a p1:tap b', ['He!', 'b', 'Lasta']);
tries('letters wait for a text, and the button is down on it as the app says no: none is lost', page(),
  'h1:click a p2:click b p2:hold=no c no h1:hold=yes yes', ['Hea', 'Mid', 'Lastbc']);
tries('a refused text is left with the button down as the app answers: its words are stored before the letters that wait',
  page('', 'Mid'), 'p2:enter a h1:hold= b p2:enter c p2:hold=no p1:hold=yes d', ['b', 'Midd', 'Lastac']);
tries('two texts wait, the page is at the first, and the author opens that one: the letters go there', page('He', '', ''),
  'p2:enter a p1:click b p2:click no c p1:enter d', ['He', 'bd', 'ac']);
tries('Undo in a new paragraph with words, letters, and another block: they are stored once', page(),
  'p1:click Enter a undo b p2:tap', ['He', 'Mid', 'ab', 'Last']);

const SEEDS = Number(process.env.SEEDS ?? 40), FROM = Number(process.env.FROM ?? 1);
/** The same numbers for the same seed. @param {number} seed */
function dice(seed) {
  let x = (seed * 104729 + 7) % 2147483647;
  return (/** @type {number} */ n) => { x = (x * 16807) % 2147483647; return x % n; };
}
/** Which letters each text has. Where in it is one-click-letters.test.mjs's. @param {any[]} at */
const letters = ([texts, boxes]) => [texts, boxes].map((all) => all.map((/** @type {string} */ words) =>
  [...words].sort().join('')));
// An Undo is pressed once the page is as the author sees it, and what it takes back is a step of its own: letters that
// wait aren't a step yet, and those that waited for the same text become one.
test('random orders with Escape, a press beside and Undo end as in an app that answers at once', async (t) => {
  const seen = { Escape: 0, beside: 0, undo: 0, app: 0 };
  for (let seed = FROM; seed < FROM + SEEDS; seed++) {
    const random = dice(seed), any = (/** @type {string[]} */ all) => all[random(all.length)];
    const blocks = page(any(['', 'Head']), any(['', 'Mid'])), me = await open(t, structuredClone(blocks));
    const done = /** @type {string[]} */ ([]);
    let typed = 0, at = '', how = 'nothing', own = 0;
    const step = async (/** @type {string} */ what) => {
      done.push(what);
      const name = what.replace(/^.*:/, '');
      if (name in seen) seen[/** @type {keyof typeof seen} */ (name)]++;
      await goes(me, what);
      // The press is over (canvas/press-on.js).
      if (what === 'beside') await later(1);
      while (me.waiting() && !random(4)) { await me.answer(); await later([1, 15, 40][random(3)]); }
    };
    const writes = async () => { own++; await step(String.fromCharCode(0x4e00 + typed++)); };
    const other = () => { at = any(['h1', 'p1', 'p2'].filter((id) => id !== at)); own = 0; return at; };
    const opens = async () => { how = 'open'; await step(`${other()}:${any(['click', 'click', 'enter'])}`); };
    const chooses = async () => { how = 'chosen'; await step(`${other()}:app`); };
    await opens();
    await writes();
    for (let i = 0; i < 16; i++) {
      const what = random(16);
      if (what < 4) { await opens(); if (random(4)) await writes(); }
      else if (what < 8) {
        if (how === 'chosen') { how = 'open'; await step('Enter'); } else if (how !== 'open') await opens();
        await writes();
      } else if (what < 10) {
        // After letters the text goes on waiting, and says so: the next thing is another block.
        if (how === 'open') { how = own ? 'finished' : 'chosen'; await step('Escape'); }
      } else if (what < 12) await chooses();
      else if (what < 13) { [at, how] = ['', 'nothing']; await step('beside'); }
      else if (what < 14) { if (how === 'chosen' || how === 'nothing') await step('Backspace'); }
      else {
        await me.all(35);
        await opens();
        await writes();
        await step('Escape');
        await me.all(35);
        // Letters that waited stand in a text that is open still.
        await step('Escape');
        await me.all(35);
        await step('undo');
        if (random(2)) await chooses(); else { await opens(); await writes(); }
        if (random(2)) await me.all(35);
      }
    }
    const slowly = await ends(me), quick = await open(t, structuredClone(blocks));
    quick.editor.accept = undefined;
    for (const what of done) { await goes(quick, what); if (what === 'beside') await later(1); }
    deepEqual(letters(slowly), letters(await ends(quick)), `${seed}: ${done.join(' ')}`);
  }
  ok(SEEDS < 20 || Object.values(seen).every(Boolean), `all were tried: ${JSON.stringify(seen)}`);
});
