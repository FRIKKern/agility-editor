// Agility's own page in random orders: writing on the canvas, in a field and in a form, Undo and Redo, Reset, Undo
// reset, Load, Retry save, somebody else's version, and a server that answers late, refuses, or stores without an
// answer. Every word has a number, and each is accounted for after each step: it is on the page, in a box, in what
// Undo reset has, in what the author undid, or the author was asked, with the words that say so, and said yes.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ownPage, settled } from '../test-support/own-page.mjs';

const RUNS = Number(process.env.RESET_RUNS ?? 40), FROM = Number(process.env.RESET_FROM ?? 1), STEPS = 45;
const numbers = (/** @type {string} */ text) => new Set(text.match(/w\d+w/g));
const page = (/** @type {any} */ { section, fields, values }) =>
  JSON.stringify({ section, fields: fields ?? [], values: values ?? {} });

/** @param {any} t @param {number} seed */
async function run(t, seed) {
  let at = seed * 7919 + 13;
  const roll = () => { at = (at * 1103515245 + 12345) % 2147483648; return at / 2147483648; };
  const pick = (/** @type {any[]} */ list) => list[Math.floor(roll() * list.length)];
  const p = await ownPage(t), { s, editor, document } = p, did = /** @type {string[]} */ ([]);
  let count = 0;
  const word = () => ` w${++count}w`;
  const fail = (/** @type {string} */ why) => assert.fail(`seed ${seed}: ${why}\n${did.join('\n')}\nsays: ${p.line()}`);
  const boxes = () => /** @type {any[]} */ ([...document.querySelectorAll('textarea, input:not([type=file])')])
    .filter((box) => !box.closest('[hidden]') && !box.closest('ui-dialog'));
  const inPage = () => numbers(page(editor)), inBoxes = () => numbers(boxes().map(({ value }) => value).join(' '));
  const seen = () => new Set([...inPage(), ...inBoxes()]);
  /** What the author has said yes to losing. */ const given = /** @type {Set<string>} */ (new Set());
  /** What the author has undone: Redo has it, until something new is written. */
  let undone = /** @type {Set<string>} */ (new Set());
  /** The page Undo reset has promised, as it was. */ let kept = '';
  /** What is on its way, and the page then. */ let sent = '', before = '';
  let was = seen();
  /** After each step. */
  function look() {
    const now = seen();
    for (const each of was) if (!now.has(each) && !given.has(each) && !undone.has(each)
      && !(p.undoButton() && numbers(kept).has(each))) fail(`${each} is gone`);
    was = now;
    if (s.waiting() === 0) {
      const same = page(editor) === page(s.mine), open = [...inBoxes()].some((each) => !inPage().has(each));
      if (!p.asks() && !(same && !open)) fail(`leaving doesn’t ask, and ${same ? 'a box' : 'the page'} isn’t stored`);
      if (/^Saved\./.test(p.line()) && !(same && !open)) fail('it says Saved, and it isn’t');
      // With “Draft not saved” beside it, it is the page on the screen that is unchanged.
      if (/^Could not (reset|undo).* is unchanged/.test(p.line()) && !/not saved/.test(p.line()) && !same) fail('it says unchanged, and the server has another page');
    }
  }
  /** Says yes or no to what is asked, and checks that it names what will be lost. @param {string} yes */
  async function answer(yes) {
    const asked = p.question();
    if (!asked) return true;
    did.push(`  asked: ${asked}`);
    const loses = /will be (lost|removed)/.test(asked);
    if (!loses) fail(`asked without saying what is lost: ${asked}`);
    const open = [...inBoxes()].filter((each) => !inPage().has(each));
    if (open.length && !/form or field|haven’t applied/.test(asked)) fail(`${open} in a box isn’t named: ${asked}`);
    if (roll() < 0.3) { did.push('  no'); await p.say(''); return false; }
    did.push('  yes');
    // Reset gives the page to Undo reset: only what stands in a box is lost by it, and the page that was kept before.
    for (const each of yes === 'reset' ? open : seen()) given.add(each);
    if (yes !== 'undo' && p.undoButton() && kept) {
      if (!/page (from )?before (Reset|the last Reset|that)/.test(asked)) fail(`the kept page isn’t named: ${asked}`);
      // A repeated Reset can promise to keep the earlier page. Its words must still be accounted for.
      if (yes === 'reset' && asked.includes('Undo reset still brings back')) before = kept;
      else for (const each of numbers(kept)) given.add(each);
    }
    await p.say(yes);
    return true;
  }
  /** An open form is lost when the canvas is drawn anew or another block is chosen. That is FAULTS 3 and 4, and isn't
   * what is tried here, so the author finishes it first. Whether they can write now. */
  async function ready() {
    if (editor.readOnly && editor.getAttribute('draft-saving') !== 'save') return false;
    const button = /** @type {any} */ (
      document.querySelector('ui-button[aria-label="Apply paragraph"] [data-slot=button]'));
    if (button) undone = new Set();
    button?.click();
    await settled();
    return true;
  }
  /** @type {Record<string, () => Promise<any>>} */ const steps = {
    async canvas() {
      const id = pick(['h1', 'p1']);
      if (!await ready()) return;
      undone = new Set();
      await p.write(id, word(), pick(['Escape', 'Enter', '']));
    },
    async field() {
      if (!await ready()) return;
      editor.focusBlock(pick(['h1', 'p1']));
      await settled();
      const box = p.field('text');
      if (!box) return;
      box.focus();
      await p.type(word());
      if (roll() < 0.7) { undone = new Set(); box.blur(); await settled(); }
    },
    async form() {
      if (!await ready()) return;
      editor.focusBlock(pick(['h1', 'p1']));
      await settled();
      const button = /** @type {any} */ (
        document.querySelector('ui-button[aria-label="Edit paragraph"] [data-slot=button]'));
      button.click();
      await settled();
      const box = /** @type {any} */ (document.querySelector('[aria-label="Edit paragraph"] textarea'));
      if (!box) return;
      box.focus();
      await p.type(word());
      if (roll() < 0.6) {
        undone = new Set();
        /** @type {any} */ (document.querySelector('ui-button[aria-label="Apply paragraph"] [data-slot=button]'))
          .click();
        await settled();
      }
    },
    async undo() {
      if (!await ready()) return;
      const all = seen();
      editor.undo();
      await settled();
      for (const each of all) if (!seen().has(each)) undone.add(each);
    },
    async redo() {
      if (!await ready()) return;
      const all = seen();
      editor.redo();
      await settled();
      for (const each of all) if (!seen().has(each)) undone.add(each);
    },
    async reset() {
      if (!await p.press(p.byId('reset'))) return;
      before = page(editor);
      if (!p.question() || !await answer('reset')) return;
      sent = 'reset';
    },
    /** The bar's Redo of a Reset asks only when something is begun, and then as Reset does. */
    async redoReset() {
      /** @type {any} */ (document.activeElement)?.blur?.();
      await settled();
      if (p.bar('Redo').title !== 'Redo: reset') return;
      before = page(editor);
      await p.pressBar('Redo');
      if (p.question() && !await answer('reset')) return;
      sent = 'reset';
    },
    async undoReset() {
      const button = p.undoButton();
      if (!button || !await p.press(button)) return;
      if (await answer('undo')) sent = 'undo';
    },
    async load() {
      if (!await p.press(p.byId('load-newer'))) return;
      // Nothing is asked when nothing is unsaved: the page is then the author's last stored one.
      if (!p.question()) for (const each of inPage()) given.add(each);
      if (await answer('load')) {
        sent = 'load';
        // This held GET is an explicit Load. A conflict check may also read the newer page.
        s.loadRequest = s.asked.length;
      }
    },
    async retry() { await p.press(p.byId('retry-save')); },
    async theirs() { if (roll() < 0.3) s.theirs(`Theirs ${count}`); },
    async one() { await s.answer(pick(['', '', '', 'no', 'before', 'after', 'cut', 'proxy'])); },
    async all() { await s.settle(); },
  };
  /** Follows what Undo reset has: the page a Reset replaced, just as it was. @param {() => Promise<any>} step */
  async function followed(step) {
    const had = page(editor), offered = Boolean(p.undoButton());
    await step();
    if (sent === 'reset' && /^(The page is back|Redid)/.test(p.line())) {
      kept = before;
      sent = '';
    } else if (sent === 'undo' && had !== page(editor) && offered && !p.undoButton()) {
      if (page(editor) !== kept) fail(`Undo reset gave another page than it promised: ${kept}`);
      sent = kept = '';
    }
  }
  const names = ['canvas', 'canvas', 'field', 'form', 'undo', 'redo', 'reset', 'reset', 'undoReset', 'undoReset',
    'redoReset', 'redoReset', 'load', 'load', 'retry', 'theirs', 'one', 'one', 'one', 'all'];
  for (let i = 0; i < STEPS; i++) {
    const name = pick(names);
    did.push(name);
    // Undo reset can ask by itself, when what waited for a save is to be done and more was written.
    if (p.question() && await answer('undo')) sent = 'undo';
    await followed(steps[name]);
    did[did.length - 1] += `: ${[...inPage()]} | ${[...inBoxes()]} | ${s.waiting()} waiting | ${p.line()}`;
    look();
  }
  if (p.question()) await p.say('');
  await followed(() => s.settle());
  look();
  return count;
}

test(`${RUNS} random orders: every word is accounted for, and the page says only what is so`, async (t) => {
  let words = 0;
  for (let seed = FROM; seed < FROM + RUNS; seed++) await t.test(`seed ${seed}`, async (t) => { words += await run(t, seed); });
  t.diagnostic(`${words} words`);
});

test('a lost save answer, another writer and a refused Reset still require a warning', async (t) => {
  await run(t, 502800);
});
