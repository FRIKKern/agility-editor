// How a page's words sit in their blocks, read in the page (an expression for `evaluate`). A word is "past" when it
// runs over its block's edge, "hyphenated" when it splits across lines with a hyphen drawn at each split, and
// "broken" when a split has none. A drawn hyphen is a box of its own at the end of its line: a line of the word with
// two boxes ends in one. `hyphenates` says whether this Chrome can hyphenate English at all (a Linux Chrome may not
// have the dictionary).

/** @param {string} root a selector for the element whose blocks are read @param {string} [blocks] its blocks */
export const wordFit = (root, blocks = '[data-slot=agility-block]') => `(() => {
  const canvas = document.querySelector(${JSON.stringify(root)});
  const past = [], broken = [], hyphenated = [];
  for (const block of canvas.querySelectorAll(${JSON.stringify(blocks)})) {
    const { left, right } = block.getBoundingClientRect();
    const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      for (const word of walker.currentNode.data.matchAll(/\\S+/g)) {
        const range = document.createRange();
        range.setStart(walker.currentNode, word.index);
        range.setEnd(walker.currentNode, word.index + word[0].length);
        const boxes = [...range.getClientRects()].filter((box) => box.width > 0.5);
        if (boxes.some((box) => box.right > right + 0.5 || box.left < left - 0.5)) past.push(word[0]);
        const lines = new Map();
        for (const box of boxes) lines.set(Math.round(box.top), (lines.get(Math.round(box.top)) ?? 0) + 1);
        const counts = [...lines.values()];
        if (counts.length < 2) continue;
        (counts.slice(0, -1).every((count) => count > 1) ? hyphenated : broken).push(word[0]);
      }
    }
  }
  const probe = document.body.appendChild(document.createElement('div'));
  probe.lang = 'en';
  probe.style.cssText = 'position:absolute;visibility:hidden;width:4ch;font-size:16px;hyphens:auto';
  probe.textContent = 'hyphenation';
  const tall = probe.offsetHeight;
  probe.style.hyphens = 'manual';
  const hyphenates = tall > probe.offsetHeight;
  probe.remove();
  return { past, broken, hyphenated, hyphenates,
    sideways: document.documentElement.scrollWidth - document.documentElement.clientWidth };
})()`;
