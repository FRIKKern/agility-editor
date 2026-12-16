import { barUndo, mountUndoKeys } from '../chrome/bar.js';
import { createChromeButton } from '../chrome/button.js';
import { bootStandalone } from '../chrome/standalone-shell.js';
import { mountViewport } from '../chrome/viewport-mount.js';
import { splitPassage } from '../ops/passage.js';
import { writeAt } from './canvas-input.js';
import { BpAgility } from './bp-agility.js';

const editor = document.querySelector('bp-agility');
if (editor instanceof BpAgility) {
  mountUndoKeys(document, () => barUndo(editor), () => barUndo(editor, 'redo'));
  await bootStandalone(editor, [{ id: 'willow', mount({ editor }) {
    const tools = editor.querySelector('[data-slot=agility-bar]');
    const sizes = document.createElement('details');
    const summary = document.createElement('summary');
    summary.textContent = 'View';
    sizes.append(summary);
    tools.append(sizes);
    mountViewport(editor, { parent: sizes });
    // Initially fit the actual device. Picking a width explicitly pins it until Fit is chosen.
    const fit = () => {
      editor.removeAttribute('frame');
      editor.removeAttribute('data-pinned');
    };
    const auto = createChromeButton(document, 'Fit', () => { fit(); sizes.open = false; });
    auto.setDisabled(false);
    sizes.append(auto.host);
    sizes.addEventListener('click', e => {
      if (e.target instanceof Element && e.target.closest('ui-segmented-control-item'))
        editor.dataset.pinned = '';
    }, true);
    const canvas = editor.querySelector('[data-slot=agility-canvas]');
    const edit = createChromeButton(document, 'Write', () => {
      const selected = canvas.querySelector('[data-selected]');
      if (!selected) return;
      writeAt(canvas, selected);
    });
    edit.setDisabled(false);
    edit.host.dataset.write = '';
    const done = createChromeButton(document, 'Done', () => {
      const box = canvas.querySelector('textarea');
      box?.blur();
    });
    done.setDisabled(false);
    done.host.dataset.finish = '';
    done.host.addEventListener('pointerdown', e => e.preventDefault());
    tools.prepend(edit.host, done.host);
    document.querySelector('header.vikja').addEventListener('click', e => {
      if (!(e.target instanceof Element)) return;
      const link = e.target.closest('a');
      if (!link || link.hash === '#top') return;
      const key = link.hash.slice(1);
      const target = key === 'breakfast' ? [...canvas.querySelectorAll('[data-passage] p')]
        .find(p => p.textContent.startsWith('Breakfast')) : canvas.querySelector('[data-block-id="' + key + '"]');
      if (target) { e.preventDefault(); target.scrollIntoView({ block: 'center' }); }
    });
    paperCuts(editor, canvas);
    directWriting(editor, canvas);
    placeTools(editor, canvas, tools);
    document.addEventListener('click', event => {
      if (event.target instanceof Element && !event.target.closest('bp-agility,[data-cut],ui-popover-content'))
        editor.select([]);
    });
    editor.addEventListener('bp-agility:select', () => { sizes.open = false; });
    return () => { if (!editor.hasAttribute('data-pinned')) fit(); };
  } }]);
}

// Prefer the header. If it would cover text, dock below instead, giving selected words priority.
function placeTools(editor, canvas, tools) {
  function position() {
    const bar = tools.getBoundingClientRect();
    if (!bar.height) return;
    const edge = bar.height + 12;
    const limit = Math.max(edge, Math.min(innerHeight, canvas.getBoundingClientRect().bottom));
    let top = 0, bottom = 0;
    for (const block of canvas.querySelectorAll('[data-block-id]')) {
      const r = block.getBoundingClientRect();
      if (r.right <= bar.left || r.left >= bar.right) continue;
      const priority = block.hasAttribute('data-selected') ? 2 : 1;
      if (r.top < edge && r.bottom > 0) top = Math.max(top, priority);
      if (r.bottom > limit - edge && r.top < limit) bottom = Math.max(bottom, priority);
    }
    tools.toggleAttribute('data-low', top > bottom);
    tools.style.bottom = top > bottom ? innerHeight - limit + 12 + 'px' : '';
  }
  const observer = new ResizeObserver(position);
  observer.observe(tools);
  observer.observe(canvas);
  editor.addEventListener('bp-agility:select', () => requestAnimationFrame(position));
  window.addEventListener('scroll', position, { passive: true });
  window.addEventListener('resize', position);
}

function directWriting(editor, canvas) {
  // One click selects for moving, as in the other canvas. A second click places the caret.
  // A printable key on a selection also starts writing without an inspector or mode switch.
  let press;
  canvas.addEventListener('pointerdown', e => {
    const node = e.target.closest('[data-block-id]');
    press = null;
    // Leave touch to native panning and tap focus. The canvas normally selects and starts
    // a grid drag on pointerdown, before the browser can distinguish a swipe from a tap.
    if (e.pointerType === 'touch' && !e.target.closest('textarea')) e.stopPropagation();
    if (!e.isPrimary) return;
    if (canvas.querySelector('textarea') || !node || e.button || e.shiftKey || e.target.closest('[data-resize]'))
      return;
    const p = e.target.closest('p,h1,h2');
    if (!p) return;
    const range = document.caretRangeFromPoint?.(e.clientX, e.clientY);
    let offset = p.textContent.length;
    if (range && p.contains(range.endContainer)) {
      range.setStart(p, 0);
      offset = range.toString().length;
    }
    press = { p, node, offset, again: node.hasAttribute('data-selected'), x: e.clientX, y: e.clientY };
  }, true);
  canvas.addEventListener('pointermove', e => {
    if (press && Math.hypot(e.clientX - press.x, e.clientY - press.y) >= 4) press = null;
  });
  canvas.addEventListener('pointercancel', () => { press = null; });
  function placeCaret() {
    if (!press?.again || !press.p.isConnected || editor.selected.length !== 1) return;
    const { p, offset } = press;
    press = null;
    writeAt(canvas, p);
    p.querySelector('textarea')?.setSelectionRange(offset, offset);
  }
  canvas.addEventListener('pointerup', e => { if (e.pointerType !== 'touch') placeCaret(); });
  canvas.addEventListener('click', e => { if (e.pointerType === 'touch') placeCaret(); });
  canvas.addEventListener('keydown', e => {
    if (e.defaultPrevented || e.isComposing || e.ctrlKey || e.altKey || e.metaKey || e.key.length !== 1
      || e.key === ' ' || editor.selected.length !== 1 || !e.target.matches('[data-selected]')) return;
    const p = press?.node === e.target ? press.p : e.target.querySelector('p,h1,h2');
    if (!p) return;
    writeAt(canvas, p);
    const box = p.querySelector('textarea');
    if (!box) return;
    e.preventDefault();
    const pos = press?.p === p ? press.offset : box.value.length;
    box.setRangeText(e.key, pos, pos, 'end');
    box.dispatchEvent(new Event('input', { bubbles: true }));
  });
  // Commit the writing session before stepping through history. The shell serializes draft saves.
  function travel(redo) {
    const box = canvas.querySelector('textarea');
    if (!box) return;
    box.blur();
    let completed = false;
    const pending = new MutationObserver(run);
    pending.observe(editor, { attributes: true, attributeFilter: ['readonly'] });
    function run() {
      if (editor.readOnly || completed) return;
      completed = true;
      pending.disconnect();
      if (!editor.hasAttribute('draft-unsaved')) redo ? editor.redo() : editor.undo();
    }
    window.setTimeout(run);
  }
  canvas.addEventListener('keydown', e => {
    if (!e.target.matches('textarea') || e.isComposing || e.altKey || !(e.ctrlKey || e.metaKey)
        || e.key.toLowerCase() !== 'z') return;
    e.preventDefault();
    travel(e.shiftKey);
  });
  editor.addEventListener('pointerdown', e => {
    const button = e.target.closest('ui-button[aria-label=Undo],ui-button[aria-label=Redo]');
    if (!button || !canvas.querySelector('textarea')) return;
    e.preventDefault();
  });
  editor.addEventListener('click', e => {
    const button = e.target.closest('ui-button[aria-label=Undo],ui-button[aria-label=Redo]');
    if (!button || !canvas.querySelector('textarea')) return;
    e.stopImmediatePropagation();
    travel(button.getAttribute('aria-label') === 'Redo');
  }, true);
}

function paperCuts(editor, canvas) {
  const layer = document.createElement('div');
  layer.id = 'cuts';
  editor.append(layer);
  function position() {
    layer.replaceChildren();
    for (const root of canvas.querySelectorAll('[data-block-id] > [data-passage]')) {
      const owner = root.closest('[data-block-id]');
      const id = owner.dataset.blockId;
      for (let at = 1; at < root.children.length; at++) {
        const p = root.children[at];
        const cut = createChromeButton(document, 'Split before paragraph ' + (at + 1), () => {
          if (editor.readOnly || !root.isConnected || canvas.querySelector('textarea')) return;
          const key = 'passage-' + crypto.randomUUID();
          const ops = splitPassage(editor.section, id, at, key);
          if (ops.length && editor.apply(ops, 'Split passage')) editor.focusBlock(key);
        });
        cut.setDisabled(false);
        cut.slot.textContent = '✂';
        cut.slot.title = cut.host.getAttribute('aria-label');
        cut.host.dataset.cut = String(at);
        cut.host.toggleAttribute('data-active', owner.hasAttribute('data-selected'));
        const r = p.getBoundingClientRect();
        Object.assign(cut.host.style, { left: Math.max(1, r.left - 40) + 'px', top: r.top + scrollY - 12 + 'px' });
        cut.host.style.setProperty('--line', r.width + 'px');
        layer.append(cut.host);
      }
    }
  }
  const observer = new MutationObserver(position);
  observer.observe(canvas, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-selected'] });
  new ResizeObserver(position).observe(canvas);
  window.addEventListener('resize', position);
  document.addEventListener('pointermove', e => {
    if (e.buttons) return;
    for (const cut of layer.querySelectorAll('ui-button')) {
      const r = cut.getBoundingClientRect();
      const line = parseFloat(getComputedStyle(cut).getPropertyValue('--line'));
      cut.toggleAttribute('data-near', Math.abs(e.clientY - (r.top + r.height / 2)) <= 18
        && e.clientX >= r.left - 12 && e.clientX <= r.right + line);
    }
  });
}
