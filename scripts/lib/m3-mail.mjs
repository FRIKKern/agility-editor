// Read the document in the actual sandboxed mail frame, including the mail client's Canvas colour.
import { ok } from 'node:assert/strict';
import { keyboard, until } from '../../test-support/dev-editor-tab.mjs';
import { inMailFrame } from '../../test-support/mail-frame.mjs';
import { law } from './m3-accessibility.mjs';
import { mailPixels } from './m3-mail-pixels.mjs';
import { ratio } from './m3-paint.mjs';

const inspect = `(() => {
  const ground = document.createElement('span');
  ground.style.backgroundColor = 'Canvas';
  document.body.append(ground);
  const canvas = getComputedStyle(ground).backgroundColor;
  ground.remove();
  const words = [], walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = walk.nextNode(); node; node = walk.nextNode()) {
    const el = node.parentElement, s = getComputedStyle(el);
    if (!el.getClientRects().length || !node.textContent.trim() || s.visibility !== 'visible') continue;
    let bg = canvas;
    for (let at = el; at; at = at.parentElement) {
      const style = getComputedStyle(at);
      if (style.opacity !== '1' || style.backgroundImage !== 'none') throw Error('unknown mail paint');
      if (style.backgroundColor !== 'rgba(0, 0, 0, 0)') { bg = style.backgroundColor; break; }
    }
    words.push([s.color, bg, node.textContent.slice(0, 40)]);
  }
  return { words, links: [...document.links].map(a => a.innerText.trim()),
    alt: [...document.images].map(i => i.getAttribute('alt')) };
})()`;

export async function mailText(tab, row) {
  if (!await tab.evaluate("!!document.querySelector('#mail-preview iframe')?.srcdoc")) return;
  /** @type {{words:string[][], alt:string[], links:string[]}} */
  let reading;
  await until(async () => {
    try { reading = await inMailFrame(tab.port, inspect); } catch { return false; }
    return reading?.words?.length;
  }, 'mail frame words', 3000);
  ok(reading);
  for (const pair of reading.words) {
    const value = ratio(pair[0], pair[1], pair[2]);
    ok(value >= law.threshold.text, 'email ' + pair[2] + ' contrast ' + value);
    row.mail = Math.min(row.mail ?? Infinity, value);
    row.text = Math.min(row.text, value);
    row.samples++;
  }
  ok(reading.alt.every((v) => v === '' || v?.trim()), 'missing mail alt');
  ok(reading.links.every(Boolean), 'missing mail link name');
  return reading.links;
}

export async function mailContent(tab, row) {
  const links = await mailText(tab, row);
  const { press } = keyboard(tab);
  row.mailPixels = [];
  for (let i = 0; i < links.length; i++) {
    await press('Tab');
    const focused = await inMailFrame(tab.port, `(() => {
      const a = document.activeElement, s = getComputedStyle(a);
      return [a === document.links[${i}], a.matches(':focus-visible'), parseFloat(s.outlineWidth)];
    })()`);
    ok(focused[0] && focused[1] && focused[2] > 0, links[i] + ' email focus');
    const reading = await mailPixels(tab, i, links[i]);
    row.mailPixels.push(reading);
    row.text = Math.min(row.text, reading.text);
    row.focus = Math.min(row.focus, reading.focus);
    await inMailFrame(tab.port, `(() => {
      const a = document.links[${i}];
      // The sandbox forbids event handlers and popups. Use a same-document destination on the
      // already focused link, so only native activation can produce the expected :target.
      a.id = 'mail-stop-${i}';
      a.href = 'about:srcdoc#' + a.id;
      a.target = '_self';
    })()`);
    await press('Enter');
    await until(() => inMailFrame(tab.port, "document.links[" + i + "].matches(':target')"),
      links[i] + ' Enter', 1500);
  }
  row.mailLinks = links;
}
