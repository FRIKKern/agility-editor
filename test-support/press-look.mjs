// For a measurement, never merged. What press-recorder.mjs asks about the panel's room, what was drawn where the mouse
// is pressed, and where typed words went.

/** Runs in the page, after press-recorder.mjs. */
export function looks() {
  if (window.top !== window) return;
  const page = /** @type {any} */ (window), { box, tag, ms, px, keep, note, LABEL } = page.pressKit;
  const labelBox = page.pressLabel = () => box(document.querySelector(LABEL));
  // What the author has seen: where the label stood, and how far the page was scrolled, frame by frame.
  const drawn = [];
  page.pressWatch = () => {
    requestAnimationFrame(page.pressWatch);
    setTimeout(() => keep(drawn, 300, { ms: ms(), y: px(scrollY), label: labelBox() }));
  };
  /** What was drawn where the mouse is pressed: the label still, or how long ago it was. */
  page.pressSpot = ({ clientX: x, clientY: y }) => {
    if (!drawn.length) return undefined;
    const holds = ({ label }) => {
      const [left, top, width, high] = label.split(',').map(Number);
      return x >= left && x <= left + width && y >= top && y <= top + high;
    };
    const last = drawn.at(-1), there = drawn.findLast(holds), few = drawn.slice(-4);
    return { drawnHere: holds(last), goneMs: holds(last) ? 0 : there && px(ms() - there.ms),
      frameMs: px(ms() - last.ms), jump: px(labelBox().split(',')[1] - last.label.split(',')[1]),
      scrolling: few.some((each) => each.y !== last.y), moving: few.some((each) => each.label !== last.label) };
  };
  page.pressDrawn = () => drawn;
  page.pressAsked = () => note('asked', { label: labelBox() });
  page.pressGrew = (row) => note('grown', row);
  /** Whether the panel has grown, and what decides it, reckoned as inspector-sheet-room.js does. Sets nothing. */
  page.pressRoom = (link) => {
    const sheet = /** @type {HTMLElement} */ (document.querySelector('.inspector'));
    const editor = /** @type {Element} */ (document.querySelector('bp-agility'));
    const style = getComputedStyle(sheet), own = parseFloat(sheet.style.maxHeight) || 0, cap = px(innerHeight * 0.38);
    const canvas = editor.querySelector('[data-slot$=canvas]:not([hidden])') ?? editor;
    const end = canvas.getBoundingClientRect().bottom + (parseFloat(getComputedStyle(editor).paddingBottom) || 0);
    const by = own ? px(sheet.offsetHeight - cap) : 0;
    return { y: px(scrollY), last: document.documentElement.scrollHeight - innerHeight, cap, own, by, grown: by > 1,
      open: sheet.hasAttribute('data-open') && style.visibility === 'visible', label: labelBox(),
      room: Math.floor(innerHeight - end - (parseFloat(style.marginTop) || 0)),
      bar: parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0,
      link: px(document.querySelector(link).getBoundingClientRect().top) };
  };
  /** Where words that were typed are now: `letters` of them, from their end, when the first ones are gone. */
  page.pressWords = (word) => {
    const blocks = [...document.querySelectorAll('bp-agility [data-slot=agility-block]')]
      .map((one) => /** @type {HTMLElement} */ (one).dataset.blockId).join();
    for (let from = 0; from < word.length - 1; from++) {
      const part = word.slice(from), places = [];
      for (const one of document.querySelectorAll('input, textarea')) {
        if (/** @type {any} */ (one).value.includes(part)) places.push(one);
      }
      const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      while (walk.nextNode()) {
        const one = walk.currentNode.parentElement;
        if (!one?.closest('script, style') && walk.currentNode.nodeValue?.includes(part)) places.push(one);
      }
      if (!places.length) continue;
      const label = places.some((one) => one.matches(LABEL));
      return { where: label ? 'the label' : places.some((one) => one.closest('bp-agility')) ? 'the page' : 'elsewhere',
        letters: part.length, focus: tag(document.activeElement), blocks, places: places.slice(0, 4)
          .map((one) => `${one.closest('[data-block-id]')?.getAttribute('data-block-id') ?? ''} ${tag(one)}`) };
    }
    return { where: 'nowhere', letters: 0, places: [], focus: tag(document.activeElement), blocks };
  };
}
