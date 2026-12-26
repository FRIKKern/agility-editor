// What is on the screen, as text beside each picture: every visible control with its name, state and place. The trial
// uses it to find where to click by the words an author reads.
const deep = `
  const all = [];
  const walk = (root) => { for (const el of root.querySelectorAll('*')) { all.push(el);
    if (el.shadowRoot) walk(el.shadowRoot); } };
  walk(document);
  const tidy = (s) => (s ?? '').replace(/\\s+/g, ' ').trim();
  const byId = (el, ids) => ids.split(' ')
    .map((i) => tidy(el.getRootNode().getElementById?.(i)?.textContent)).join(' ');
  const name = (el) => tidy(el.getAttribute('aria-label')
    || (el.getAttribute('aria-labelledby') && byId(el, el.getAttribute('aria-labelledby')))
    || (el.labels?.length && [...el.labels].map((l) => l.textContent).join(' '))
    || el.innerText || el.textContent || el.getAttribute('placeholder') || el.getAttribute('title')
    || el.getAttribute('alt'));
  const seen = (el) => { const r = el.getBoundingClientRect();
    return r.width > 1 && r.height > 1 && el.checkVisibility({ opacityProperty: true, visibilityProperty: true }); };
`;
const USE = `a[href],button,input,select,textarea,summary,[role=button],[role=tab],[role=menuitem],[role=option],`
  + `[role=radio],[role=checkbox],[role=switch],[role=combobox],[role=textbox],[contenteditable=true],[tabindex]`;

/** Every visible control, one line each; ones outside the window are marked. */
export const CONTROLS = `(() => { ${deep}
  let now = document.activeElement;
  while (now?.shadowRoot?.activeElement) now = now.shadowRoot.activeElement;
  return all.filter((el) => el.matches('${USE}') && seen(el)).map((el) => {
    const r = el.getBoundingClientRect();
    const out = r.bottom < 0 || r.top > innerHeight || r.right < 0 || r.left > innerWidth;
    const marks = [el === now && 'FOCUS', el.disabled && 'disabled',
      el.getAttribute('aria-disabled') === 'true' && 'off',
      el.getAttribute('aria-expanded') === 'true' && 'open', el.getAttribute('aria-pressed') === 'true' && 'pressed',
      el.getAttribute('aria-selected') === 'true' && 'selected', el.checked && 'checked',
      out && 'outside the window'].filter(Boolean);
    const value = 'value' in el && el.localName !== 'button'
      ? ' = ' + JSON.stringify(String(el.value).slice(0, 80)) : '';
    return (el.getAttribute('role') || el.localName) + ' "' + name(el).slice(0, 90) + '"' + value + ' @'
      + [r.left, r.top, r.width, r.height].map(Math.round).join(',')
      + (marks.length ? ' [' + marks.join(', ') + ']' : '');
  }).join('\\n'); })()`;

/** Where the words `want` are: an exact name first, then a start, then a part; the smallest match wins.
 * @param {string} want @param {{ nth?: number, role?: string, any?: boolean }} how */
export const find = (want, { nth = 0, role = '', any = false } = {}) => `(() => { ${deep}
  const want = ${JSON.stringify(want.toLowerCase())}, role = ${JSON.stringify(role)};
  const pool = all.filter((el) => seen(el) && (!role || (el.getAttribute('role') || el.localName) === role));
  const area = (el) => { const r = el.getBoundingClientRect(); return r.width * r.height; };
  const tests = [(n) => n === want, (n) => n.startsWith(want), (n) => n.includes(want)];
  for (const set of ${any} ? [pool] : [pool.filter((el) => el.matches('${USE}')), pool]) for (const ok of tests) {
    let hits = set.filter((el) => ok(name(el).toLowerCase()));
    hits = hits.filter((el) => !hits.some((o) => o !== el && el.contains(o)));
    const el = hits.at(${nth});
    if (!el) continue;
    let r = el.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    const under = el.closest('[popover]') && !el.contains(hit);
    if (under || r.top < 60 || r.bottom > innerHeight - 40) { el.scrollIntoView({ block: 'center' });
      r = el.getBoundingClientRect(); }
    const x = r.left + r.width / 2, y = r.top + r.height / 2;
    let top = document.elementFromPoint(x, y); while (top?.shadowRoot?.elementFromPoint(x, y) && top !==
      top.shadowRoot.elementFromPoint(x, y)) top = top.shadowRoot.elementFromPoint(x, y);
    const clear = !!top && (el.contains(top) || top.contains(el)
      || !!el.labels && [...el.labels].some((l) => l.contains(top)));
    return { x, y, left: r.left, top: r.top, width: r.width, height: r.height, count: hits.length,
      name: name(el).slice(0, 80),
      covered: clear ? '' : (top ? name(top).slice(0, 60) || top.localName : 'nothing') };
  }
  return null; })()`;

/** Where the words `want` stand in the page's own text, as a rectangle on the screen. `nth` picks a later one.
 * @param {string} want */
export const textAt = (want, nth = 0) => `(() => { ${deep}
  const roots = [document, ...all.filter((el) => el.shadowRoot).map((el) => el.shadowRoot)];
  let left = ${nth};
  for (const root of roots) { const walk2 = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let n = walk2.nextNode(); n; n = walk2.nextNode()) { const i = n.data.indexOf(${JSON.stringify(want)});
      if (i < 0 || !n.parentElement || !n.parentElement.closest('[data-block-id]') || !seen(n.parentElement)) continue;
      if (left--) continue;
      const range = document.createRange(); range.setStart(n, i); range.setEnd(n, i + ${want.length});
      const r = range.getClientRects()[0]; if (!r) continue;
      return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, high: innerHeight }; } }
  return null; })()`;
