// The M1 starting section and its check. The check reads a section once, as own data (own-data.js), so a getter, a
// proxy that answers twice or throws, or a key planted on a prototype decides nothing; it runs beside page code that
// may replace a built-in's member, so each Reflect, Object, Array, Set and Number member it uses is taken here, once.
import { copyOwn, isList, ownData, ownLength, ownRecord } from './own-data.js';
import { isPinned, validateSection } from './place.js';
import { apply, holds, push } from './locale-tag.js';
import { trimSpace } from './short-label.js';

const construct = Reflect.construct, hasOwn = Object.hasOwn, keysOf = Object.keys, SavedSet = Set;
const setAdd = Set.prototype.add;

/** @typedef {import('./types.js').Area} Area */
/** @typedef {import('./types.js').Block} Block */
/** @typedef {import('./types.js').Finding} Finding */
/** @typedef {import('./types.js').Frame} Frame */
/** @typedef {import('./types.js').Section} Section */
/** @typedef {(code: string, path: string, message: string) => void} AddFinding */

// A synthetic 360 × 240 drawing, a dark triangle on a light ground (8-bit greyscale), embedded so the draft can be
// opened offline. A 2:1 figure crops its top and bottom around the focal point; the triangle sits clear of both.
const FIGURE_SRC = 'data:image/png;base64,'
  + 'iVBORw0KGgoAAAANSUhEUgAAAWgAAADwCAAAAAAIzKGTAAAFMElEQVR42u3dMXKjQBCFYcz1IYecA5BzAPIhV7ylfA6wtVUu77pWloSY'
  + '6X6N/he47LUEq88IjbpHw8evhlikhQBooAnQQANNgAaaAA000ARooAnQQANNgAaaAA000ARooAnQQANNgAaaAA000ARooAnQQANNgAaa'
  + 'AA000ARooAnQQANNgAbaJ+sKtEXyMGSgDTJdrxPQ9XOZm2a+AF0949cXoGtmTn++phnoyq+En6fnKQNdNf0ncO6Brpntawi9bkBXTHfz'
  + 'W6DLD6H/fh9sMB0K+rvtv+pAl30lvPsj0KWypO8/pwXoKkPo/94OjhnoGu+982N6oAsMoW+cKJYN6OIZnv5HoA8NoW9WRi8T0IWH0D+U'
  + '6+Yr0GWH0D8MMMIUl4JAr+mn36QV6IJD6DsvekE6tTGg75U1ghSXQkBf7jauYnRqQ0D3h34N9LN5dMheZqCLDKEfnoQjVKYDQD8eVuQB'
  + '6OPZnhgoB+jUykPnp5qwXQb66CvhU+ff6wz0wSH0k29HpgvQhzIWvyHQt7KkZ2+p3qnVht7TFBTv1GpD78ET79RKQ2+7TgfanVpp6K7q'
  + 'zYH+GrLtLGFIV6aFofe7KReXhKF7k7sAvab99xHu1MpCvzaPoM9A7z3fvkSWJ6B3DqFfLMfNG9C7Mpjf8T2hX59CoNqp1YQ+8tZDdDCt'
  + 'CX1kmpdop1YS+tgSM5oL1ChCHz0mJac9KkIfPctKFpcEoY+PGxSnPQpCjxKbOD/0nI5vQ3CBGjnoMtUKvQVq5KDL1N/0PkOkBr0VGgTL'
  + 'TXtUg+7kNnRO6HKFCrXBtBZ0SR2x4pIWdC+7sXNBL6nk1rSmPSpBl549JzXtUQm6NIzUtEch6K34U11p2qMQ9BBik/Gha3wKRWiBGhno'
  + 'Op+r0lmgRga6zmQuneKSCvSa6mxXZtqjCHS9OQIqnVoR6HqFCZXikgZ0zXlcIp1aDeg+7MZjQdc96DSmPSpA1z6NSlSmFaBrDwwkpj0K'
  + 'QG/Vh7oKnVp/6GzQRhVYoMYf2qIcIbBAjTu0TYHNf4Ead+jxVLvRhV6SzX7cO7XO0HZtPe9OrTO03cP37tT6Qm+GT2jnTq0vdHfanWlB'
  + '2xYhfCvTntDWj9y1uOQJ3Z9+hxrQa7Leo2en1g/aYyaA4wI1ftAeH5xyXKDGDXpzKaj5LVDjBj281W79oL0mAbh1ap2g/d48eA2mnaD9'
  + 'Jmp5dWp9oD0XiXHad/tOR5Xns8kF2ndGi8/rgwe09xwtlxGPB7R7o3R8D+g5eUN7LFBjD62wIK5DncUeWmGJZ4fKoTn0JvHpHftpj+bQ'
  + 'IivDdGeHVlmuxHww3Z788cn8xY2hhVaF6c8MvSQdaONpj6bQWhdos5322J73oWn92S2hN7GLaJpOe7SEllt8fzgntN6Fji0XqLGDVrx0'
  + 't+ECNXbQitcLMywumUGvqRGM3bRHK2jRy9DYdWqtoFWvUmpWfDGCVr1UmF2n1gha+GKw/ZmgFa9AY/xkM4GWvmC30cuHCfSQlaFtBkQW'
  + '0NvaSMekU2sAnbtGPBYL1BhAz1d1aIsyTH3oy9TIx6CwWB96bAJkjA+9pAjQ9Tu1taFziAPaoJ3ZRn8AUQ6IytBq/dg7p7gtNHTXhEkX'
  + 'GXq6xoGuXJBpA//fQx0VVaH7JlT6qNBrigVdtVNbEToHO6Drzoj4+NUQi7QQAA00ARpooAnQQBOggQaaAA00ARpooAnQQBOggQaaAA00'
  + 'ARpooAnQQBOggQaaAA00ARpooAnQQBOggQaaAA00ARpooAnQZ8hvUTaMaD4oPc8AAAAASUVORK5CYII=';

/** @type {Section} */
const M1_SECTION = {
  type: 'section',
  id: 's1',
  blocks: [
    { type: 'heading', id: 'h1', level: 1, label: 'Hero', heading: 'Welcome' },
    { type: 'paragraph', id: 'p1', text: 'Start with a shape. See how it fits on a wide or compact page.' },
    {
      type: 'figure', id: 'img', label: 'Figure', src: FIGURE_SRC,
      alt: 'A triangle centered on a plain background.', caption: 'A study in simple shapes.',
    },
    { type: 'action', id: 'a1', label: 'Return to the top', href: '#s1' },
  ],
  layout: {
    mode: 'place',
    grid: { row: 'token:row.m', gap: 'token:gap.m' },
    frames: {
      wide: {
        cols: 24, ref: true,
        places: {
          h1: { area: [1, 2, 4, 12] },
          p1: { area: [4, 2, 7, 12] },
          img: { area: [4, 14, 8, 22], focal: [0.5, 0.4] },
          a1: { area: [8, 2, 10, 8] },
        },
      },
      compact: {
        cols: 8, pin: { by: 'owner', reason: 'Stack the blocks in reading order.' },
        places: {
          h1: { area: [1, 1, 3, 9] },
          p1: { area: [3, 1, 6, 9] },
          img: { area: [6, 1, 12, 9], focal: [0.5, 0.5] },
          a1: { area: [12, 1, 14, 9] },
        },
      },
    },
    relations: [],
  },
};

/** The canonical starting section for a fresh M1 draft. */
export function createM1Page() {
  return structuredClone(M1_SECTION);
}

/** @param {unknown} value */
const hasText = (value) => typeof value === 'string' && trimSpace(value) !== '';
/** @param {unknown} value @returns {value is object} */
const isObject = (value) => value !== null && typeof value === 'object' && !isList(value);

/** A list's own items from 0 to its length, a hole as undefined; none for anything but a list. @param {unknown} value
 * @returns {unknown[]} */
function itemsOf(value) {
  const length = ownLength(value), data = ownData(value);
  /** @type {unknown[]} */ const items = [];
  for (let i = 0; data && i < length; i++) push(items, data[i]);
  return items;
}

/** @typedef {{ id: unknown, record: Record<string, unknown> }} Read */
/** @typedef {Record<string, unknown>} Places */

/**
 * Findings for the starting section of J01–J04 and A01, in stable order. The section is copied as own data once,
 * and that copy is what is checked.
 * @param {unknown} section
 * @returns {Finding[]}
 */
export function validateM1Page(section) {
  const data = copyOwn(section);
  if (!isObject(data)) return validateSection(data);
  const root = ownRecord(data);
  if (!isList(root.blocks)) return [{ code: 'blocks', path: 'blocks', message: 'blocks is a list' }];

  /** @type {Finding[]} */
  const findings = [];
  /** @type {AddFinding} */
  const add = (code, path, message) => push(findings, { code, path, message });
  const ids = construct(SavedSet, []), blocks = itemsOf(root.blocks);
  /** @type {Read[]} */ const reads = [];
  for (let index = 0; index < blocks.length; index++) {
    const block = blocks[index], record = ownRecord(block), id = record.id;
    if (!isObject(block) || !hasText(id) || holds(ids, id)) {
      add('block-id', `blocks.${index}.id`, 'each block needs a unique, nonempty id');
    } else apply(setAdd, ids, [id]);
    push(reads, { id, record });
  }
  if (findings.length) return findings;

  if (root.id !== 's1') add('m1-section-id', 'id', 'the M1 section has id "s1"');
  const named = checkBlocks(reads, add);
  const seamFindings = validateSection(data);
  if (seamFindings.length) {
    for (let i = 0; i < seamFindings.length; i++) push(findings, seamFindings[i]);
    return findings;
  }
  const frames = ownRecord(ownRecord(root.layout).frames);
  for (let i = 0; i < FRAME_COLS.length; i++) {
    const name = FRAME_COLS[i].name, start = findings.length;
    checkFrame(name, FRAME_COLS[i].cols, frames[name], reads, named[2], add);
    if (name === 'wide' && findings.length === start) checkJourneyEdits(frames[name], named[0], named[2], add);
  }
  return findings;
}

const FRAME_COLS = [{ __proto__: null, name: 'wide', cols: 24 }, { __proto__: null, name: 'compact', cols: 8 }];
const KINDS = ['heading', 'paragraph', 'figure', 'action'];

/** @param {Read[]} reads @param {AddFinding} add */
function checkBlocks(reads, add) {
  let previous = -1;
  /** @type {(Read | undefined)[]} */ const found = [];
  /** @type {string[]} */ const paths = [];
  /** @type {(Record<string, unknown> | undefined)[]} */ const records = [];
  for (let k = 0; k < KINDS.length; k++) {
    const kind = KINDS[k];
    let index = -1;
    for (let i = 0; index < 0 && i < reads.length; i++) if (reads[i].record.type === kind) index = i;
    push(paths, `blocks.${index}`);
    push(found, index < 0 ? undefined : reads[index]);
    push(records, found[k]?.record);
    if (index === -1) {
      add('m1-missing-block', 'blocks', `the M1 section needs a ${kind} block`);
    } else {
      if (index < previous) add('m1-reading-order', paths[k], `${kind} is out of M1 reading order`);
      if (index > previous) previous = index;
    }
  }
  const hero = records[0], paragraph = records[1], figure = records[2], action = records[3];
  if (hero && (hero.label !== 'Hero' || hero.heading !== 'Welcome' || hero.level !== 1)) {
    add('m1-hero', paths[0], 'the Hero is a level-one heading that reads "Welcome"');
  }
  if (paragraph && !hasText(paragraph.text)) add('m1-paragraph', paths[1], 'the paragraph needs text');
  if (figure && (figure.label !== 'Figure' || !hasText(figure.src) || !hasText(figure.alt))) {
    add('m1-figure', paths[2], 'the Figure needs its accessible label, image source and alt text');
  }
  if (action && (!hasText(action.label) || !hasText(action.href))) {
    add('m1-action', paths[3], 'the action needs a label and destination');
  }
  return found;
}

/** A place's own area, empty where it has none. @param {unknown} place */
const areaOf = (place) => itemsOf(ownRecord(place).area);

/** @param {any[]} a @param {any[]} b */
const overlaps = (a, b) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];

/**
 * @param {string} name @param {number} cols @param {unknown} value
 * @param {Read[]} reads @param {Read | undefined} figure @param {AddFinding} add
 */
function checkFrame(name, cols, value, reads, figure, add) {
  const path = `layout.frames.${name}`, frame = ownRecord(value);
  if (!value) return add('m1-missing-frame', path, `the M1 section needs the ${name} frame`);
  if (frame.cols !== cols) add('m1-frame-cols', `${path}.cols`, `${name} has ${cols} columns`);
  if (name === 'wide' && frame.ref !== true) add('m1-wide-ref', `${path}.ref`, 'wide is the reference frame');
  if (!isPinned(value)) return add('m1-unpinned-frame', path, `${name} needs pinned places`);
  if (name === 'compact' && !frame.pin) add('m1-unpinned-frame', `${path}.pin`, 'compact needs pin metadata');

  /** @type {Places} */ const places = ownRecord(frame.places);
  /** @type {string[]} */ const placed = [];
  for (let i = 0; i < reads.length; i++) {
    const id = /** @type {string} */ (reads[i].id);
    if (apply(hasOwn, undefined, [places, id])) push(placed, id);
    else add('m1-missing-place', `${path}.places.${id}`, `${name} needs a place for ${id}`);
  }
  for (let index = 0; index < placed.length; index++) {
    const id = placed[index], area = areaOf(places[id]);
    if (id === figure?.id && !ownRecord(places[id]).focal) {
      add('m1-focal', `${path}.places.${id}.focal`, 'the figure needs a focal point in each frame');
    }
    for (let j = index + 1; j < placed.length; j++) {
      const other = placed[j];
      if (overlaps(area, areaOf(places[other]))) {
        add('m1-overlap', `${path}.places.${other}.area`, `${id} and ${other} overlap in ${name}`);
      }
    }
  }
}

/** Wide's edits, after checkFrame found it has 24 columns. @param {unknown} value @param {Read | undefined} hero
 * @param {Read | undefined} figure @param {AddFinding} add */
function checkJourneyEdits(value, hero, figure, add) {
  /** @type {Places} */ const places = ownRecord(ownRecord(value).places);
  const names = apply(keysOf, undefined, [places]);
  const edits = [
    { block: hero, startBy: 1, endBy: 1, journey: 'J01 and J02' },
    { block: figure, startBy: 0, endBy: 2, journey: 'J03' },
  ];
  for (let e = 0; e < edits.length; e++) {
    const edit = edits[e];
    if (!edit.block) continue;
    const id = /** @type {string} */ (edit.block.id), area = /** @type {any[]} */ (areaOf(places[id]));
    const target = [area[0], area[1] + edit.startBy, area[2], area[3] + edit.endBy];
    let blocked = target[3] > 25;
    for (let i = 0; !blocked && i < names.length; i++) {
      blocked = names[i] !== id && overlaps(target, areaOf(places[names[i]]));
    }
    const path = `layout.frames.wide.places.${id}.area`;
    if (blocked) add('m1-edit-room', path, `${edit.journey} needs room for the edit in wide`);
  }
}
