// For a measurement, never merged (scripts/trace-scroll.mjs). What starts top-row.js's `fit`, and who writes what to
// the page while it scrolls. The rounds it is in are traced, and give no times to compare with the untraced ones.

/** Runs in the page, before its own code. */
function why() {
  if (window.top !== window) return;
  const page = /** @type {any} */ (window);
  /** @type {Record<string, number>} */ let writes = {};
  let on = false;
  const count = (what) => { writes[what] = (writes[what] ?? 0) + 1; };
  const name = (one) => (one?.nodeType !== 1 ? one?.nodeName ?? 'nothing' : one.localName
    + (one.id ? `#${one.id}` : '') + (one.dataset?.slot ? `[${one.dataset.slot}]` : '')
    + (one.classList[0] ? `.${one.classList[0]}` : ''));
  // The page's own files that led here, nearest first.
  const from = (skip = 0) => [...(new Error().stack ?? '').matchAll(/([\w.-]+\.m?js)(?:\?[^:)\s]*)?:(\d+):\d+/g)]
    .slice(skip, skip + 4).map(([, file, line]) => `${file}:${line}`).join(' < ');

  /** What started it, from what the browser hands it. */
  const starter = (told) => {
    const [first] = told, list = Array.isArray(first) ? first : [];
    if (list[0] instanceof MutationRecord) {
      const said = list.some(({ attributeName }) => ['data-hang', 'data-own'].includes(attributeName));
      return `${said ? 'said' : 'bar'}-watch: ${[...new Set(list.map(({ target, attributeName: what }) =>
        `${what} on ${name(target)}, now ${JSON.stringify(target.getAttribute(what))}`))].join(', ')}`;
    }
    if (list[0] instanceof ResizeObserverEntry) {
      // From the entry itself: asking the element would make the browser lay out what waits, and take the blame.
      return `size-watch: ${list.map(({ target, borderBoxSize: [box] }) =>
        `${name(target)} now ${Math.round(box.inlineSize * 10) / 10}x${Math.round(box.blockSize * 10) / 10}`)
        .join(', ')}`;
    }
    if (first instanceof Event) return `the window's ${first.type}`;
    // The first is `fit` itself, in top-row.js.
    return `a call: ${from(1) || 'a timer or a microtask'}`;
  };
  /** Each copy's `fit` goes through here (TAG in trace-scroll.mjs). */
  page.tellFit = (told, run) => {
    if (!on) return run();
    const who = starter(told);
    count(`FIT ${who}`);
    performance.mark(`fit from ${who}`);
    try { return run(); } finally { performance.mark('fit done'); }
  };

  // Attributes and inline style by the calls that can be wrapped, with who called, and whether it was another value.
  const wrap = (proto, call, read) => {
    const real = proto[call];
    proto[call] = function (...args) {
      if (!on) return real.apply(this, args);
      const was = read(this, args[0]), out = real.apply(this, args), changed = was !== read(this, args[0]);
      count(`${call} ${args[0]}${this.nodeType ? ` on ${name(this)}` : ''}, ${changed ? 'changed' : 'the same again'}`
        + `, by ${from() || 'the test'}`);
      return out;
    };
  };
  for (const call of ['setAttribute', 'removeAttribute', 'toggleAttribute']) {
    wrap(Element.prototype, call, (one, what) => one.getAttribute(what));
  }
  for (const call of ['setProperty', 'removeProperty']) {
    wrap(CSSStyleDeclaration.prototype, call, (one, what) => one.getPropertyValue(what));
  }
  // And every change there was, whoever made it. For inline style: which properties.
  const parts = (text) => new Set((text ?? '').split(';').map((one) => one.trim()).filter(Boolean));
  const watch = new MutationObserver((list) => {
    if (!on) return;
    list.forEach(({ type, target, attributeName: what, oldValue }, i) => {
      if (type !== 'attributes') return count(`CHANGED ${type} of ${name(target)}`);
      const after = list.slice(i + 1).find((one) => one.target === target && one.attributeName === what);
      const now = after ? after.oldValue : /** @type {Element} */ (target).getAttribute(what);
      const same = now === oldValue ? ', the same again' : '';
      if (what !== 'style') return count(`CHANGED ${what} on ${name(target)}${same}`);
      const was = parts(oldValue), is = parts(now);
      const props = [...new Set([...[...was].filter((one) => !is.has(one)), ...[...is].filter((one) => !was.has(one))]
        .map((one) => one.split(':')[0]))].sort().join(' ');
      count(`CHANGED style on ${name(target)}: ${props || 'the same again'}`);
    });
  });
  page.whyStart = () => {
    writes = {};
    watch.observe(document, { subtree: true, childList: true, characterData: true, attributes: true,
      attributeOldValue: true });
    on = true;
  };
  page.whyStop = () => {
    on = false;
    watch.disconnect();
    return writes;
  };
}

export const WHY = `(${why})();`;
