// Undo and Redo may put the caret back into plain words. They never ask for an editor for a paragraph with formatted
// words: the app would open its own editor over a paragraph nobody chose to open. Counted in an app and on Agility's own
// page, in one certain order and in random ones.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { mountAgilityEditor } from '@agility/editor';
import { initialPage } from '../test-support/field-flow-service.mjs';
import { quiet, view } from '../test-support/held-saves.mjs';
import { ownPage } from '../test-support/own-page.mjs';

const SEEDS = 8, STEPS = 40;
const { document } = view;
const marked = (/** @type {string} */ type) => ({ blocks: [{ type: 'paragraph', content: [
  { type: 'text', text: 'Desk', marks: [{ type }] }, { type: 'text', text: ' next', marks: [] }] }] });
/** Formatted words, by the id of their paragraph. @type {Record<string, any>} */
const FORMATTED = { italic: marked('italic'), strong: marked('strong'),
  list: [{ type: 'text', value: 'Desk', marks: ['strong'] }, { type: 'text', value: ' next' }] };

function section() {
  const [page] = initialPage().sections;
  const [first, second] = page.blocks;
  page.blocks = [first, ...Object.entries(FORMATTED).map(([id, content]) => ({ id, type: 'paragraph', content })),
    second];
  return page;
}

/** @type {Record<string, (t: any) => Promise<{ editor: any, settle: () => Promise<void> }>>} */
const HOSTS = {
  async 'an app'(t) {
    const main = document.createElement('main');
    document.body.replaceChildren(main);
    const mounted = await mountAgilityEditor(main, { section: section() });
    t.after(async () => {
      /** @type {any} */ (document.activeElement)?.blur();
      await quiet();
      mounted.destroy();
    });
    return { editor: mounted.editor, settle: quiet };
  },
  async 'Agility’s own page'(t) {
    const { editor, s } = await ownPage(t, section());
    return { editor, settle: () => s.settle() };
  },
};

/** @param {any} t @param {string} where */
async function start(t, where) {
  /** @type {string[]} */ const asked = [];
  // Before the editor's own form, which answers for the words it can keep.
  const hear = (/** @type {any} */ event) => { asked.push(event.detail.id); };
  view.addEventListener('bp-agility:edit-block', hear, true);
  t.after(() => view.removeEventListener('bp-agility:edit-block', hear, true));
  const { editor, settle } = await HOSTS[where](t);
  const box = () => /** @type {any} */ (document.activeElement ?? document.body);
  const key = async (/** @type {string} */ name, how = {}) => {
    box().dispatchEvent(new view.KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true, ...how }));
    await quiet();
  };
  const choose = async (/** @type {string} */ id) => { editor.focusBlock(id); await quiet(); };
  let made = 0;
  return { editor, asked, settle, box, key, choose,
    open: async (/** @type {string} */ id) => { await choose(id); await key('Enter'); },
    async type(/** @type {string} */ words) {
      const at = box();
      if (at.localName !== 'textarea' || at.readOnly) return;
      at.setRangeText(words, at.selectionStart, at.selectionEnd, 'end');
      at.dispatchEvent(new view.Event('input', { bubbles: true }));
      await quiet();
    },
    /** A plain paragraph right below `afterId`. */
    async add(/** @type {string} */ afterId) {
      const id = `new-${++made}`;
      const added = editor.apply({ op: 'insert-after', afterId, block: { id, type: 'paragraph', text: 'New' } }, 'Added');
      await settle();
      return added && id;
    },
    /** By key, as from the text the author is in, or as the bar and an app do. */
    async step(/** @type {'undo' | 'redo'} */ side, byKey = false) {
      if (byKey) await key('z', { metaKey: true, shiftKey: side === 'redo' });
      else editor[side]();
      await settle();
    } };
}

for (const where of Object.keys(HOSTS)) {
  for (const id of Object.keys(FORMATTED)) for (const byKey of [true, false]) {
    test(`${where}: Undo of a paragraph added below ${id} words asks for nothing, ${byKey ? 'key' : 'bar'}`, async (t) => {
      const me = await start(t, where), before = me.editor.section;
      await me.choose(id);
      const added = await me.add(id);
      await me.open(added);
      equal(me.box().value, 'New', 'the caret is in the new paragraph');
      for (const side of /** @type {const} */ (['undo', 'redo', 'undo'])) {
        await me.step(side, byKey && side === 'undo' && me.box().localName === 'textarea');
        equal(me.editor.section.blocks.length, before.blocks.length + Number(side === 'redo'), side);
        deepEqual(me.asked, [], side);
      }
      deepEqual(me.editor.section, before);
      await me.open(id);
      deepEqual(me.asked, [id], 'Enter on it does ask, once');
    });
  }

  test(`${where}: no Undo or Redo asks for an editor, in random orders`, async (t) => {
    let taken = 0, opened = 0;
    for (let seed = 1; seed <= SEEDS; seed++) await t.test(`seed ${seed}`, async (t) => {
      const me = await start(t, where), did = /** @type {string[]} */ ([]);
      let at = seed * 7919 + 13;
      const pick = (/** @type {any[]} */ list) => {
        at = (at * 48271) % 2147483647;
        return list[at % list.length];
      };
      for (let i = 0; i < STEPS; i++) {
        const move = pick(['open', 'type', 'Enter', 'Escape', 'add', 'add', 'undo', 'undo', 'undo', 'redo']);
        const id = pick(me.editor.section.blocks).id, byKey = pick([true, false]);
        const before = JSON.stringify(me.editor.section);
        did.push(`${move} ${id}${byKey ? ' by key' : ''}`);
        me.asked.length = 0;
        if (move === 'open') {
          await me.open(id);
          opened += me.asked.length;
          me.asked.length = 0;
        } else if (move === 'add') {
          await me.choose(id);
          const added = await me.add(id);
          if (added) await me.open(added);
        } else if (move === 'type') await me.type('w');
        else if (move === 'Escape' || (move === 'Enter' && me.box().localName === 'textarea')) await me.key(move);
        else if (move !== 'Enter') {
          await me.step(move, byKey);
          taken += Number(before !== JSON.stringify(me.editor.section));
        }
        await me.settle();
        deepEqual(me.asked, [], did.join(', '));
      }
    });
    ok(taken > SEEDS * 3, `only ${taken} steps were taken back or forth`);
    ok(opened > SEEDS, `only ${opened} formatted paragraphs were asked for by the author`);
  });
}
