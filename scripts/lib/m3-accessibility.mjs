// Read /live in AX child order, not the order Chrome happens to return its nodes. Match each spoken
// text run or image back to the block by backend DOM id. A caption belongs to its picture's block.
import { ok } from 'node:assert/strict';
import { axProperty } from '../../judge/browser/ax-said.mjs';
import { rgbHex } from '../../judge/browser/measure.mjs';
import { contrastRatio, hexColour } from '../../judge/lib/colour.mjs';
import { productBlocks } from '../../test-support/heading-anchor-page.mjs';
import { richLetterSection } from '../../test-support/rich-letter-page.mjs';
import { START_IMAGE, startPage } from './start-page.mjs';

export function corpus() {
  const letter = richLetterSection();
  // As in STRESS-1, serve local pictures and finish the open link. Explicitly mark only the captioned
  // illustration decorative for publication. The original tests the editor's missing-description warning.
  for (const block of letter.blocks) {
    if (block.type === 'image') block.src = START_IMAGE;
    if (block.id === 'pic') block.decorative = true;
    if (block.id === 'soon') block.href = '#';
  }
  const lamp = startPage();
  lamp.blocks = productBlocks();
  for (const frame of Object.values(lamp.layout.frames)) frame.places = {};
  return [startPage(), letter, lamp];
}

export async function readerOrder(tab, nodes) {
  const { root } = await tab.send('DOM.getDocument', { depth: -1 });
  const owner = new Map();
  function index(node, id) {
    const attrs = node.attributes ?? [];
    for (let i = 0; i < attrs.length; i += 2) if (attrs[i] === 'data-block') id = attrs[i + 1];
    if (node.nodeName === 'FIGURE') {
      const image = node.children.find((n) => n.nodeName === 'IMG');
      if (image) id = image.attributes[image.attributes.indexOf('data-block') + 1];
    }
    if (id) owner.set(node.backendNodeId, id);
    for (const child of node.children ?? []) index(child, id);
  }
  index(root, null);
  const byId = new Map(nodes.map((n) => [n.nodeId, n]));
  const ids = [], images = [], links = [], words = [], semantic = [];
  function visit(node) {
    const role = node.role.value, name = node.name?.value?.trim();
    if (!node.ignored && ['heading', 'link', 'image', 'StaticText'].includes(role)) {
      const id = owner.get(node.backendDOMNodeId);
      ok(id, 'unmapped ' + role + ' ' + name);
      if (ids.at(-1) !== id) ids.push(id);
      if (role === 'StaticText') words.push(name);
      if (role === 'heading') semantic.push({ id, type: role, heading: name, level: axProperty(node, 'level') });
      if (role === 'image') {
        images.push([id, name]);
        semantic.push({ id, type: role, alt: name });
      }
      if (role === 'link') {
        links.push([id, name]);
        semantic.push({ id, type: role, label: name });
      }
    }
    for (const child of node.childIds ?? []) visit(byId.get(child));
  }
  for (const node of nodes) if (!node.parentId) visit(node);
  return { ids, images, links, words, semantic };
}

// As in the M2 canvas proof, sample rendered text nodes, including nested runs and captions.
// Reject paint we cannot grade, including transparency over an unknown background.
/** @param {Window & typeof globalThis} view */
function textSamples(view, selector) {
  const doc = view.document;
  const walker = doc.createTreeWalker(doc.querySelector(selector), view.NodeFilter.SHOW_TEXT);
  const range = doc.createRange(), samples = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node.textContent.trim(), el = node.parentElement;
    range.selectNodeContents(node);
    if (!text || !range.getClientRects().length || view.getComputedStyle(el).visibility !== 'visible') continue;
    const style = view.getComputedStyle(el);
    let bg;
    for (let ancestor = el; ancestor; ancestor = ancestor.parentElement) {
      const paint = view.getComputedStyle(ancestor);
      if (paint.opacity !== '1' || (!bg && paint.backgroundImage !== 'none')) throw new Error('Unknown paint: ' + text);
      if (!bg && paint.backgroundColor !== 'rgba(0, 0, 0, 0)') bg = paint.backgroundColor;
    }
    const pt = parseFloat(style.fontSize) * 0.75;
    const large = pt >= 18 || (pt >= 14 && Number(style.fontWeight) >= 700);
    samples.push({ text, fg: style.color, bg, min: large ? 4.5 : 7 });
  }
  return samples;
}

export async function checkContrast(tab, selector) {
  const samples = await tab.evaluate(`(${textSamples})(window, ${JSON.stringify(selector)})`);
  ok(samples.length, 'no visible text in ' + selector);
  for (const { text, fg, bg, min } of samples) {
    const ink = rgbHex(fg), paper = rgbHex(bg);
    ok(hexColour(ink) && hexColour(paper), 'ungraded pair ' + fg + ' on ' + bg + ': ' + text);
    const ratio = contrastRatio(ink, paper);
    ok(ratio >= min, `${text}: ${ratio} below ${min}:1 (${ink} on ${paper})`);
  }
  return samples.length;
}

// BarkUI's outline is transparent. The first two shadows paint the edge and gap (reversed when inset).
export async function checkRing(tab, id) {
  const shadow = await tab.evaluate(`document.activeElement.matches(':focus-visible')
    && getComputedStyle(document.activeElement).boxShadow`);
  const [first, second] = String(shadow).match(/rgb\([^)]+\)/g) ?? [];
  const edge = rgbHex(first), gap = rgbHex(second);
  ok(hexColour(edge) && hexColour(gap) && contrastRatio(edge, gap) >= 3, id + ' focus ring: ' + shadow);
}
