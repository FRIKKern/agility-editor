// The page half of paper-editor-trial.mjs, as the text the browser runs. `mount` puts the element where the canvas's
// text box goes: inside the paragraph's own <p>.
export const PAGE = String.raw`function install(id, vocabulary) {
  const node = () => document.querySelector('[data-block-id="' + id + '"]');
  const host = () => node().querySelector('p');
  const lines = (root) => {
    const range = document.createRange();
    range.selectNodeContents(root);
    const rows = [];
    for (const r of range.getClientRects()) {
      if (!r.width || rows.some((row) => Math.abs(row.top - r.top) < 4)) continue;
      rows.push({ top: Math.round(r.top * 10) / 10, left: Math.round(r.left * 10) / 10 });
    }
    return rows;
  };
  const style = document.createElement('style');
  style.textContent = 'bp-paper-editor, bp-paper-canvas { display: block }'
    + 'bp-paper-editor p, bp-paper-canvas p { margin: 0; font: inherit }'
    + '.ProseMirror { outline: none }';
  document.head.append(style);
  const T = window.trial = { ops: [], keys: [], events: [] };
  for (const name of ['bp-op', 'bp-canvas-ops']) {
    addEventListener(name, (ev) => T.ops.push(...(ev.detail.ops ?? [ev.detail])), true);
  }
  for (const name of ['bp-error', 'bp-canvas-link-request', 'bp-canvas-mount-failed', 'bp-slash-insert']) {
    addEventListener(name, (ev) => T.events.push([name, ev.detail]), true);
  }
  // What a host's own listener on the block still sees, and whether the editor already took the key.
  addEventListener('keydown', (ev) => {
    if (T.el?.contains(ev.target)) T.keys.push([ev.key, ev.defaultPrevented ? 'taken' : 'free']);
  });
  T.mount = async (kind, content, stored, allowed = vocabulary) => {
    T.el?.remove();
    const p = host();
    T.shown ??= p.innerHTML;
    p.innerHTML = '';
    const words = (value) => value.filter((run) => run.text).map(({ text, italic, href }) => {
      const leaf = { type: 'text', value: text };
      const inner = italic ? { type: 'em', children: [leaf] } : leaf;
      return href ? { type: 'link', href, children: [inner] } : inner;
    });
    for (const { text, italic, href } of content) {
      const a = href && document.createElement('a'), em = italic && document.createElement('em');
      if (a) a.href = href;
      const inside = em || a;
      if (em && a) a.append(em);
      if (inside) { inside.append(text); p.append(a || em); } else p.append(text);
    }
    const before = { lines: lines(p), height: p.getBoundingClientRect().height };
    Object.assign(T, { ops: [], keys: [], events: [] });
    const block = { id, type: 'paragraph', content: stored ?? words(content) };
    const el = T.el = document.createElement(kind);
    if (kind === 'bp-paper-canvas') {
      el.setAttribute('helpers', 'off');
      el.setAttribute('mention-trigger', 'off');
      el.setAttribute('data-vocabulary', JSON.stringify(allowed));
      el.blocks = [block];
    } else el.block = block;
    const start = performance.now();
    p.replaceChildren(el);
    const ms = Math.round((performance.now() - start) * 10) / 10;
    await document.fonts.ready;
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    const after = { lines: lines(el), height: p.getBoundingClientRect().height };
    return { ms, before, after };
  };
  T.words = () => [...T.el.querySelectorAll('.ProseMirror > *')].map((n) => n.innerText);
  T.html = () => T.el.querySelector('.ProseMirror')?.innerHTML;
  T.caret = () => {
    const s = getSelection(), body = T.el.querySelector('.ProseMirror');
    if (!s.rangeCount || !body.contains(s.anchorNode)) return null;
    const range = document.createRange();
    range.setStart(body, 0);
    range.setEnd(s.focusNode, s.focusOffset);
    return { at: range.toString().length, selected: s.toString() };
  };
  T.select = (from, to = from) => {
    const walk = document.createTreeWalker(T.el.querySelector('.ProseMirror'), NodeFilter.SHOW_TEXT);
    const find = (at) => {
      walk.currentNode = walk.root;
      for (let n = walk.nextNode(); n; n = walk.nextNode()) {
        if (at <= n.length) return [n, at];
        at -= n.length;
      }
      throw new Error('no such offset');
    };
    const a = find(from), b = find(to);
    getSelection().setBaseAndExtent(...a, ...b);
  };
  T.note = () => T.el.querySelector('[data-bp-paste-notice]')?.textContent ?? '';
  T.paste = (html, text, file = '') => {
    const data = new DataTransfer();
    data.setData('text/html', html);
    data.setData('text/plain', text);
    if (file) data.items.add(new File(['x'], 'copied', { type: file }));
    T.el.querySelector('.ProseMirror')
      .dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  };
  T.drop = (file) => {
    const data = new DataTransfer(), to = T.el.querySelector('.ProseMirror p');
    data.items.add(new File(['x'], 'dragged', { type: file }));
    const r = to.getBoundingClientRect(), at = { clientX: r.left + 40, clientY: r.top + r.height / 2 };
    for (const type of ['dragover', 'drop']) {
      to.dispatchEvent(new DragEvent(type, { dataTransfer: data, bubbles: true, cancelable: true, ...at }));
    }
  };
  T.chrome = () => [...document.querySelectorAll('[class^="bp-"]')].filter((n) => n.checkVisibility()
    && n.getBoundingClientRect().height && !n.matches('.bp-paper-editor-body'))
    .map((n) => [n.className, n.textContent.trim().slice(0, 60)]);
}`;
