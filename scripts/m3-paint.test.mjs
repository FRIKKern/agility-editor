import { equal, rejects, throws } from 'node:assert/strict';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { contrastRatio } from '../judge/lib/colour.mjs';
import { ratio, readPaint } from './lib/m3-paint.mjs';

const white = 'rgb(255, 255, 255)', black = 'rgb(0, 0, 0)', faint = 'rgba(0, 0, 0, 0.05)';

test('A11Y-1 grades the painted ink and edge, keeping solid pairs exact', () => {
  equal(ratio(black, white, 'solid'), 21);
  equal(ratio('#abc', '#234', 'hex'), contrastRatio('#abc', '#234'));
  equal(ratio(faint, white, 'edge'), contrastRatio('#f2f2f2', '#fff'));
  equal(ratio('rgba(255, 255, 255, 0.5)', black, 'ink'), contrastRatio('#808080', '#000'));
  equal(ratio('rgba(10, 90, 70, 0)', black, 'invisible'), 1);
});

test('A11Y-1 paints two fills nearest first on light and dark, rounding only the final pixels', () => {
  const red = 'rgba(255, 0, 0, 0.5)', blue = 'rgba(0, 0, 255, 0.5)';
  equal(ratio(black, [red, blue, white], 'light'), contrastRatio('#000', '#bf4080'));
  equal(ratio('rgba(255, 255, 255, 0.5)', [red, blue, black], 'dark'), contrastRatio('#bf809f', '#800040'));
  throws(() => ratio(black, [red, blue], 'missing'), /no solid ground.*missing/);
  throws(() => ratio(black, [], 'empty'), /no solid ground/);
  throws(() => ratio(black, ['unknown', white], 'unknown'), /ungraded/);
});

// Run the serialized inspection on an input and a control sharing a synthetic ground.
function sample() {
  const layer = (backgroundColor, parentElement = null) => ({
    backgroundColor, parentElement, opacity: '1', backgroundImage: 'none', dataset: { slot: 'sample' },
    backgroundSize: 'auto', backgroundRepeat: 'repeat',
    visibility: 'visible', matches: () => false, getClientRects: () => [1], checkVisibility: () => true,
  });
  const ground = layer(white), wash = layer(faint, ground);
  const field = { ...layer(white, wash), color: black, value: 'words', closest: () => null };
  /** Text nodes for the walker, none unless a test puts some in. */ const words = [];
  const indicator = { ...layer(white, ground), dataset: { slot: 'segmented-control-indicator' },
    boxShadow: black + ' 0px 0px 0px 1px inset' };
  const controls = [indicator];
  const root = { querySelectorAll: s => s === 'input, textarea' ? [field] : s.includes('button') ? controls : [] };
  const document = {
    body: {}, getAnimations: () => [], querySelector: () => root,
    createTreeWalker: () => {
      const left = [...words];
      return { nextNode: () => left.shift() ?? null };
    },
    createRange: () => ({ selectNodeContents() {}, getClientRects: () => [1] }),
    createElement: () => ({ getContext: () => ({}) }),
  };
  const window = { document, NodeFilter: {}, getComputedStyle: el => el };
  const tab = { evaluate: async code => structuredClone(await runInNewContext(code, { window, document })) };
  return { ground, field, indicator, controls, words, layer, read: () => readPaint(tab, 'main') };
}

test('A11Y-1 takes the faint inset edge even when a solid outer shadow follows', async () => {
  const { indicator, read } = sample();
  equal((await read()).boundary, 21);
  indicator.boxShadow = faint + ' 0px 0px 0px 1px inset, ' + black + ' 0px 0px 2px 1px';
  await rejects(read(), /selection: 1\.119.* below 3:1/);
});

test('A11Y-1 grades a translucent border over its fill against the outside', async () => {
  const { ground, indicator, read } = sample();
  ground.backgroundColor = black;
  indicator.dataset.slot = 'button';
  Object.assign(indicator, { textContent: 'button', backgroundClip: 'border-box' });
  for (const side of ['Top', 'Bottom', 'Left', 'Right']) {
    indicator['border' + side + 'Width'] = '1px';
    indicator['border' + side + 'Color'] = 'rgba(0, 0, 0, 0.5)';
  }
  equal((await read()).boundary, contrastRatio('#808080', '#000'));
});

test('A11Y-1 looks behind two washes, rejecting missing ground, unknown images and ancestor opacity', async () => {
  const { field, ground, read } = sample();
  field.backgroundColor = faint;
  equal((await read()).text, contrastRatio('#000', '#e6e6e6'));
  ground.backgroundColor = faint;
  await rejects(read(), /no solid ground/);
  ground.backgroundImage = 'url(unknown)';
  await rejects(read(), /Unknown paint/);
  ground.backgroundImage = 'none';
  ground.backgroundColor = white;
  field.backgroundColor = white;
  ground.opacity = '0.5';
  await rejects(read(), /Unknown paint/);
});

test("A11Y-1 takes Terminal's edge shadows with and without the dot by the edited row, and nothing else", async () => {
  const { field, ground, read } = sample();
  field.backgroundColor = faint;
  Object.assign(ground, { fontSize: '16px', matches: s => s === 'pre[data-slot=agility-tui-frame]' });
  const shades = ', linear-gradient(a), linear-gradient(b), radial-gradient(c), radial-gradient(d), none';
  const paint = (image, size, edges = '24px 100%, 24px 100%, 8px 100%, 8px 100%') => {
    Object.assign(ground, { backgroundImage: image + shades, backgroundSize: size + ', ' + edges + ', auto' });
    return read();
  };
  const words = contrastRatio('#000', '#e6e6e6');
  equal((await paint('none', 'auto')).text, words);
  equal((await paint('radial-gradient(dot)', '9.6px 9.6px')).text, words);
  await rejects(paint('radial-gradient(dot)', '40px 40px'), /Unknown paint/, 'wider than a character');
  await rejects(paint('radial-gradient(dot)', 'auto'), /Unknown paint/, 'over the whole frame');
  await rejects(paint('url(unknown)', 'auto'), /Unknown paint/);
  await rejects(paint('none', 'auto', '100% 100%, 24px 100%, 8px 100%, 8px 100%'), /Unknown paint/);
});

test('A11Y-1 still measures the quiet words in + Block: 4.5:1, and 7:1 for every other word', async () => {
  const under = 'rgb(119, 119, 119)', over = 'rgb(118, 118, 118)';
  const { ground, field, words, layer, read } = sample();
  // Find a block, before anything is typed.
  Object.assign(field, { value: '', placeholder: 'Find a block', color: over,
    closest: (s) => s === '[data-slot=agility-block-palette]' ? {} : null });
  // A heading, and the name of a block.
  const heading = { ...layer(white, ground), color: over, closest: () => null,
    matches: (s) => s.startsWith('[data-slot=agility-block-palette] :is(h3') };
  const name = { ...layer(white, ground), color: black, closest: () => null };
  words.push({ textContent: 'Text', parentElement: heading }, { textContent: 'Hero', parentElement: name });
  const { quiet, text } = await read();
  equal(quiet, contrastRatio('#767676', '#fff'));
  equal(text, 21);
  field.color = under;
  await rejects(read(), /quiet: Find a block: 4\.47.* below 4\.5:1/);
  field.color = over; heading.color = under;
  await rejects(read(), /quiet: Text: 4\.47.* below 4\.5:1/);
  heading.color = over; name.color = over;
  await rejects(read(), /paint: Hero: 4\.54.* below 7:1/);
});

test('a panel button has a ground, while a field or a button outside still needs a 3:1 edge', async () => {
  const { indicator, controls, read } = sample();
  controls.push({ ...indicator, dataset: { ...indicator.dataset } });
  const pale = 'rgb(244, 244, 244)';
  Object.assign(indicator, { backgroundColor: pale, textContent: 'Apply', borderTopColor: 'rgba(0, 0, 0, 0)',
    matches: (s) => s.includes('agility-block-inspector') });
  indicator.dataset.slot = 'button';
  await read();
  indicator.backgroundColor = white;
  await rejects(read(), /no button ground/);
  indicator.backgroundColor = pale;
  indicator.dataset.slot = 'input';
  await rejects(read(), /below 3:1/);
  indicator.dataset.slot = 'button';
  indicator.matches = () => false;
  await rejects(read(), /below 3:1/);
});
