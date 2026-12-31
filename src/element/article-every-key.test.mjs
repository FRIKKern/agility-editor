// The keys an article takes, with one, several and all blocks chosen, at the top, in the middle and at the bottom,
// pressed until it meets a limit: it answers, says something, and never lays a block over another.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { startPage } from '../../scripts/lib/start-page.mjs';
import { dispatchFrom, mount } from './embed-harness.mjs';

const IDS = ['h1', 'p1', 'img', 'a1'], FRAMES = ['wide', 'compact'];
const PARTS = Array.from({ length: 15 }, (_, i) => IDS.filter((_id, bit) => (i + 1) & (1 << bit)));
/** One at each end, neighbours, two apart and all. */
const SOME = [['h1'], ['a1'], ['h1', 'p1'], ['p1', 'img'], ['h1', 'img'], IDS];
const MODS = { Shift: { shiftKey: true }, Alt: { altKey: true }, 'Alt+Shift': { altKey: true, shiftKey: true } };
const ARROWS = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];

function covered(section) {
  return FRAMES.flatMap(frame => {
    const areas = Object.entries(section.layout.frames[frame].places).map(([id, { area }]) => ({ id, area }));
    return areas.flatMap(({ id, area: a }, i) => areas.slice(i + 1).filter(({ area: b }) =>
      a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3]).map(b => frame + ' ' + id + '/' + b.id));
  });
}

function open(frame, ids) {
  const { el, doc, details } = mount({ frame }, startPage());
  el.select(ids);
  /** @type {HTMLElement} */ (el.querySelector(`[data-block-id="${ids[0]}"]`)).focus();
  const press = (key, props) => {
    const { defaultPrevented } = dispatchFrom(doc.activeElement, 'keydown', { key, ...props });
    dispatchFrom(doc.activeElement, 'keyup', { key: 'Alt', altKey: false });
    return defaultPrevented;
  };
  return { el, details, press, note: () => el.querySelector('[data-slot="agility-key-note"]')?.textContent };
}

for (const [frame, name] of [['wide', 'Shift'], ['wide', 'Alt'], ['compact', 'Alt+Shift']]) {
  test(`${frame}: ${name} with every arrow, for one and several blocks, up to the limit`, () => {
    for (const ids of SOME) for (const key of ARROWS) {
      const { el, details, press, note } = open(frame, ids);
      const at = [frame, name, key, ids].join(' ');
      for (let i = 0; i < 6; i++) {
        const before = JSON.stringify([el.section, el.selected]);
        const taken = press(key, MODS[name]), same = before === JSON.stringify([el.section, el.selected]);
        assert.ok(taken, at);
        // Several blocks moved sideways are seen, not said, as before. Whatever changes nothing says why.
        if (same || ids.length === 1) assert.ok(note(), at + ' says something');
        assert.deepEqual(covered(el.section), [], at);
        assert.ok(el.selected.length > 0, at);
      }
      assert.deepEqual(details('error'), [], at);
    }
  });
}

test('Space lifts every choice of blocks, Escape puts them back, and the next Escape goes back to one', () => {
  for (const frame of FRAMES) for (const ids of PARTS) {
    const { el, press, note, details } = open(frame, ids), page = el.section;
    assert.ok(press(' ', {}));
    assert.match(note(), /^Lifted /);
    assert.equal(el.querySelectorAll('[aria-grabbed="true"]').length, ids.length);
    press('ArrowRight', {});
    assert.equal(press('Escape', {}), true);
    assert.deepEqual([el.section, el.selected], [page, ids]);
    assert.equal(press('Escape', {}), ids.length > 1);
    assert.deepEqual(el.selected, [ids[0]]);
    assert.deepEqual(details('ops'), []);
  }
});

for (const [frame, drop] of [['wide', ' '], ['compact', 'Enter']]) {
  test(`${frame}: every arrow while several blocks are lifted, up to the limit, then ${drop === ' ' ? 'Space' : drop}`,
    () => {
      for (const ids of SOME.filter(part => part.length > 1)) for (const key of ARROWS) {
        for (const props of [{}, MODS.Alt]) {
          const { el, press, note, details } = open(frame, ids), page = el.section;
          const at = [frame, key, JSON.stringify(props), ids].join(' ');
          press(' ', {});
          for (let i = 0; i < 6; i++) {
            const before = JSON.stringify(el.section);
            assert.ok(press(key, props), at);
            if (before === JSON.stringify(el.section)) assert.ok(note(), at + ' says why');
            assert.deepEqual(covered(el.section), [], at);
          }
          assert.ok(press(drop, {}), at);
          assert.deepEqual(covered(el.section), [], at + ' dropped');
          assert.deepEqual(details('error'), [], at);
          assert.deepEqual(el.selected, ids);
          if (details('ops').length) assert.ok(el.undo(), at);
          assert.deepEqual(el.section, page, at + ' one Undo');
          assert.equal(el.undo(), false, at);
        }
      }
    });
}

test('any run of these keys leaves every word in view, and Undo leads all the way back', () => {
  let seed = 978;
  const draw = n => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return Math.floor(seed / 4294967296 * n);
  };
  for (let run = 0; run < 10; run++) {
    const frame = FRAMES[run % 2], { el, press, details } = open(frame, PARTS[draw(PARTS.length)]);
    const page = el.section, keys = [];
    for (let i = 0; i < 40; i++) {
      const mod = ['Shift', 'Alt', 'Alt+Shift', 'Escape'][draw(4)], key = ARROWS[draw(2)];
      keys.push(mod === 'Escape' ? mod : mod + '+' + key);
      if (mod === 'Escape') press(mod, {});
      else assert.ok(press(key, MODS[mod]), keys.join(' '));
      assert.deepEqual(covered(el.section), [], frame + ' ' + keys.join(' '));
      assert.ok(el.selected.length > 0);
    }
    assert.deepEqual(details('error'), []);
    for (let i = 0; i < 80 && el.undo(); i++);
    assert.deepEqual(el.section, page, frame + ' ' + keys.join(' '));
  }
});

test('any run of arrows while several blocks are lifted leaves every word in view, and one Undo takes it back', () => {
  let seed = 990;
  const draw = n => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return Math.floor(seed / 4294967296 * n);
  };
  const several = PARTS.filter(part => part.length > 1);
  for (let run = 0; run < 150; run++) {
    const { el, press, details } = open(FRAMES[run % 2], several[draw(several.length)]), page = el.section;
    const keys = [];
    press(' ', {});
    for (let i = 0; i < 25; i++) {
      keys.push(ARROWS[draw(4)]);
      assert.ok(press(keys.at(-1), {}));
      assert.deepEqual(covered(el.section), [], keys.join(' '));
    }
    press(' ', {});
    assert.deepEqual(covered(el.section), [], keys.join(' ') + ', dropped');
    assert.deepEqual(details('error'), []);
    if (details('ops').length) assert.ok(el.undo());
    assert.deepEqual(el.section, page);
  }
});
