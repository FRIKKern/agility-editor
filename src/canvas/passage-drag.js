import { canCut, columns, joinPassages } from '../ops/passage.js';
import { buildPassage } from './passage.js';

const inside = (r, x, y, pad = 0) => x >= r.left - pad && x < r.right + pad && y >= r.top - pad && y < r.bottom + pad;
const clamp = (value, max) => Math.max(6, Math.min(value, max - 6));

// One proposal per captured press. Measure the real paragraphs before any projection. Never hit-test
// against a reflowed preview or a snapped grid coordinate.
export function passageDrag(canvas, source, { section, frame }, event) {
  const id = source.dataset.blockId, block = section.blocks.find(item => item.id === id);
  if (!canCut(block)) return;
  const origin = source.getBoundingClientRect();
  const targets = [...canvas.querySelectorAll('[data-block-id]')].flatMap(node => {
    const key = node.dataset.blockId, other = section.blocks.find(item => item.id === key);
    if (node === source || !canCut(other)) return [];
    const rect = node.querySelector('[data-passage]').getBoundingClientRect();
    return [{ rect, key, node, other, earlier: section.blocks.indexOf(block) < section.blocks.indexOf(other) }];
  });
  if (!targets.length) return;
  const doc = canvas.ownerDocument, win = doc.defaultView;
  const viewport = () => [win.scrollX, win.scrollY, win.innerWidth, win.innerHeight].join();
  const initial = viewport();
  let offer, ready, side;
  const chip = doc.createElement('div'), marker = doc.createElement('div');
  const ghost = buildPassage(doc, block), preview = doc.createElement('div');
  function mount(node, role, parent = doc.body) {
    node.dataset.willowDrag = role;
    node.inert = true;
    node.setAttribute('aria-hidden', 'true');
    parent.append(node);
  }
  function reset() {
    offer?.node.removeAttribute('data-receiving');
    for (const node of [preview, marker, chip]) node.remove();
    preview.removeAttribute('style');
    preview.removeAttribute('data-compact');
    offer = ready = side = null;
  }
  function remove() {
    reset();
    ghost.remove();
    canvas.removeAttribute('data-moving');
    source.removeAttribute('data-moving-from');
  }
  function show(target, before, x) {
    const { rect } = target;
    const y = before ? rect.top - 12 : rect.bottom - 12;
    if (y < 0 || y > win.innerHeight) return;
    const width = 130;
    // An offer cannot arm under the hand. Leave lateral travel from the approach point.
    const left = clamp(x > win.innerWidth / 2 ? x - width - 36 : x + 36, win.innerWidth - width);
    if (x >= left && x <= left + width) return;
    mount(marker, 'rule');
    mount(chip, 'join');
    chip.textContent = before ? 'Join before' : 'Join after';
    Object.assign(marker.style, { top: y + 'px', left: rect.left + 'px', width: rect.width + 'px' });
    Object.assign(chip.style, { left: left + 'px', top: clamp(y - 16, win.innerHeight - 32) + 'px' });
    offer = { ...target, before, hit: chip.getBoundingClientRect() };
  }
  function project() {
    const { other, before, node } = offer;
    const incoming = buildPassage(doc, block), receiver = buildPassage(doc, other);
    incoming.dataset.incoming = '';
    preview.replaceChildren(...(before ? [incoming, receiver] : [receiver, incoming]));
    // Project in the receiver's actual grid track. Subsequent rows make room for all the incoming text.
    mount(preview, 'order', node);
    node.dataset.receiving = '';
    // If the proposed order runs below the fold, borrow the vacated column. Keep the
    // receiver and the drop target in place so moving into the preview never arms a new hit area.
    const { rect } = offer;
    if (origin.top === rect.top && preview.getBoundingClientRect().bottom > win.innerHeight) {
      const left = Math.min(origin.left, rect.left), right = Math.max(origin.right, rect.right);
      preview.style.marginLeft = left - rect.left + 'px';
      preview.style.width = right - left + 'px';
      preview.dataset.compact = '';
      // Keep the next row below the fixed Join target even if the wider preview gets shorter.
      preview.style.marginBottom = Math.max(0, rect.height - preview.getBoundingClientRect().height) + 'px';
    }
    ghost.hidden = marker.hidden = true;
    chip.textContent = 'Release to join';
    chip.dataset.armed = '';
    ready = true;
  }
  function update(ev) {
    const { clientX: x, clientY: y } = ev;
    if (initial !== viewport()) { remove(); return; }
    if (!ghost.isConnected) {
      mount(ghost, 'ghost');
      source.dataset.movingFrom = '';
      canvas.dataset.moving = '';
      ghost.style.width = origin.width + 'px';
    }
    ghost.style.left = origin.left + x - event.clientX + 'px';
    ghost.style.top = origin.top + y - event.clientY + 'px';
    if (offer && inside(offer.hit, x, y)) {
      if (!ready) project();
      return;
    }
    if (ready) reset();
    ghost.hidden = marker.hidden = false;
    delete chip.dataset.armed;
    const beside = t => frame === 'wide' && Math.abs(origin.top - t.rect.top) > 10
      && (t.earlier ? x < t.rect.left + t.rect.width * .32 : x > t.rect.left + t.rect.width * .68)
      && columns(section, id, t.key).length;
    // A horizontal pull at the source's own height is also a request for a column.
    const lateral = inside(origin, x, y, 16) && Math.abs(x - event.clientX) > 80
      && targets.find(t => beside(t) && (t.earlier ? x < event.clientX : x > event.clientX));
    const target = targets.find(t => inside(t.rect, x, y, 32)) || lateral;
    if (target) {
      const { rect, key } = target;
      if (beside(target)) {
        reset();
        mount(marker, 'columns');
        marker.textContent = 'Two columns';
        side = { key, x, y };
        Object.assign(marker.style, { left: rect.left + 'px', top: rect.top + 'px', width: rect.width + 'px',
          height: rect.height + 'px' });
        return;
      }
      const before = y < rect.top + rect.height / 2;
      if (offer?.key === key && offer.before === before) return;
      reset();
      marker.style.height = '';
      marker.textContent = '';
      show(target, before, x);
    } else if (!offer || !inside(offer.rect, x, y, 80)) reset();
  }
  function drop({ clientX: x, clientY: y }) {
    if (initial !== viewport()) return {};
    if (ready && inside(offer.hit, x, y))
      return { ops: joinPassages(section, id, offer.key, offer.before), label: 'Join passages' };
    if (side && Math.hypot(x - side.x, y - side.y) < 12)
      return { ops: columns(section, id, side.key), label: 'Two columns' };
    // A miss near another passage must never leave unreadable overlapping text.
    return targets.some(t => inside(t.rect, x, y, 80)) || frame === 'compact' ? {} : null;
  }
  return { update, remove, drop };
}
