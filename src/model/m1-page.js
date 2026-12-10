import { isPinned, validateSection } from './place.js';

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

const hasText = (value) => typeof value === 'string' && value.trim().length > 0;
const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

/**
 * Findings for the starting section of J01–J04 and A01, in stable order.
 * @param {any} section
 * @returns {Finding[]}
 */
export function validateM1Page(section) {
  if (!isObject(section)) return validateSection(section);
  if (!Array.isArray(section.blocks)) return [{ code: 'blocks', path: 'blocks', message: 'blocks is a list' }];

  /** @type {Finding[]} */
  const findings = [];
  /** @type {AddFinding} */
  const add = (code, path, message) => { findings.push({ code, path, message }); };
  const ids = new Set();
  for (const [index, block] of section.blocks.entries()) {
    if (!isObject(block) || !hasText(block.id) || ids.has(block.id)) {
      add('block-id', `blocks.${index}.id`, 'each block needs a unique, nonempty id');
    } else ids.add(block.id);
  }
  if (findings.length) return findings;

  if (section.id !== 's1') add('m1-section-id', 'id', 'the M1 section has id "s1"');
  const { hero, figure } = checkBlocks(section.blocks, add);
  const seamFindings = validateSection(section);
  if (seamFindings.length) return [...findings, ...seamFindings];

  for (const [name, cols] of Object.entries({ wide: 24, compact: 8 })) {
    const start = findings.length;
    const frame = section.layout.frames[name];
    checkFrame(name, cols, frame, section.blocks, figure, add);
    if (name === 'wide' && findings.length === start) checkJourneyEdits(frame, hero, figure, add);
  }
  return findings;
}

/** @param {Block[]} blocks @param {AddFinding} add */
function checkBlocks(blocks, add) {
  let previous = -1;
  const [hero, paragraph, figure, action] = ['heading', 'paragraph', 'figure', 'action'].map((kind) => {
    const index = blocks.findIndex((block) => block.type === kind);
    const path = `blocks.${index}`;
    if (index === -1) {
      add('m1-missing-block', 'blocks', `the M1 section needs a ${kind} block`);
    } else {
      if (index < previous) add('m1-reading-order', path, `${kind} is out of M1 reading order`);
      previous = Math.max(previous, index);
    }
    return { block: blocks[index], path };
  });

  if (hero.block && (hero.block.label !== 'Hero' || hero.block.heading !== 'Welcome' || hero.block.level !== 1)) {
    add('m1-hero', hero.path, 'the Hero is a level-one heading that reads "Welcome"');
  }
  if (paragraph.block && !hasText(paragraph.block.text)) {
    add('m1-paragraph', paragraph.path, 'the paragraph needs text');
  }
  if (figure.block && (figure.block.label !== 'Figure' || !hasText(figure.block.src) || !hasText(figure.block.alt))) {
    add('m1-figure', figure.path, 'the Figure needs its accessible label, image source and alt text');
  }
  if (action.block && (!hasText(action.block.label) || !hasText(action.block.href))) {
    add('m1-action', action.path, 'the action needs a label and destination');
  }
  return { hero: hero.block, figure: figure.block };
}

/** @param {Area} a @param {Area} b */
function overlaps(a, b) {
  return a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
}

/**
 * @param {string} name @param {number} cols @param {Frame | undefined} frame
 * @param {Block[]} blocks @param {Block | undefined} figure @param {AddFinding} add
 */
function checkFrame(name, cols, frame, blocks, figure, add) {
  const path = `layout.frames.${name}`;
  if (!frame) return add('m1-missing-frame', path, `the M1 section needs the ${name} frame`);
  if (frame.cols !== cols) add('m1-frame-cols', `${path}.cols`, `${name} has ${cols} columns`);
  if (name === 'wide' && frame.ref !== true) add('m1-wide-ref', `${path}.ref`, 'wide is the reference frame');
  if (!isPinned(frame)) return add('m1-unpinned-frame', path, `${name} needs pinned places`);
  if (name === 'compact' && !frame.pin) add('m1-unpinned-frame', `${path}.pin`, 'compact needs pin metadata');

  const placed = blocks.filter(({ id }) => {
    if (Object.hasOwn(frame.places, id)) return true;
    add('m1-missing-place', `${path}.places.${id}`, `${name} needs a place for ${id}`);
    return false;
  });
  for (const [index, { id }] of placed.entries()) {
    const place = frame.places[id];
    if (id === figure?.id && !place.focal) {
      add('m1-focal', `${path}.places.${id}.focal`, 'the figure needs a focal point in each frame');
    }
    for (const { id: other } of placed.slice(index + 1)) {
      if (overlaps(place.area, frame.places[other].area)) {
        add('m1-overlap', `${path}.places.${other}.area`, `${id} and ${other} overlap in ${name}`);
      }
    }
  }
}

/** @param {Frame} frame @param {Block} hero @param {Block} figure @param {AddFinding} add */
function checkJourneyEdits(frame, hero, figure, add) {
  const edits = [
    { block: hero, startBy: 1, endBy: 1, journey: 'J01 and J02' },
    { block: figure, startBy: 0, endBy: 2, journey: 'J03' },
  ];
  for (const { block, startBy, endBy, journey } of edits) {
    if (!block) continue;
    const { id } = block;
    const [top, left, bottom, right] = frame.places[id].area;
    /** @type {Area} */
    const target = [top, left + startBy, bottom, right + endBy];
    if (target[3] > frame.cols + 1
      || Object.entries(frame.places).some(([other, place]) => other !== id && overlaps(target, place.area))) {
      add('m1-edit-room', `layout.frames.wide.places.${id}.area`, `${journey} needs room for the edit in wide`);
    }
  }
}
