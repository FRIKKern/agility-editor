import { createTextEditing, matchesShortcut, paint, text, truncate, widthOf } from 'tui';
import { blockText, fieldTypes, newField } from './bindings.js';
import { styleOf } from './palette.js';
import { bindingField, fieldLabel } from './project.js';

/** @typedef {import('tui').Key} Key */
/** @typedef {import('tui').Frame} Frame */
/** @typedef {import('tui').Rect} Rect */
/** @typedef {import('./bindings.js').State} State */
/** @typedef {ReturnType<typeof import('./project.js').projectFrame>['boxes'][number]} Box */
/** @typedef {ReturnType<typeof import('./palette.js').paletteFor>} Palette */
/** @typedef {{ x: number, y: number, columns: number, run: () => void }} Action */

/** @typedef {import('./bindings.js').Bind | (() => import('./bindings.js').Add)} FieldEdit */
/** @param {(label: string, op: FieldEdit) => boolean} commit */
export function createInspector(commit) {
  const editing = createTextEditing();
  /** @type {'element' | 'fields' | 'new'} */ let panel = 'element';
  let index = 0, draft = { value: '', cursor: 0 };
  /** @type {Action[]} */ let actions = [];
  const close = () => { panel = 'element'; };
  const openNew = () => { panel = 'new'; draft = { value: '', cursor: 0 }; };
  const openFields = () => { panel = 'fields'; index = 0; };
  const connect = (/** @type {string} */ id, /** @type {string} */ field) => {
    if (commit('Bound field', { op: 'bind-field', id, field })) close();
  };
  const submit = (/** @type {Box['block']} */ block) => {
    if (commit('Added field', () => newField(block, draft.value.trim()))) close();
  };
  const choices = (/** @type {State} */ state, /** @type {Box['block']} */ block) => {
    const types = fieldTypes(block);
    return state.schema.fields.filter(({ type }) => types.includes(type));
  };

  return {
    close,
    /** @param {Key} key @param {State} state @param {Box['block'] | undefined} block */
    key(key, state, block) {
      if (!block || !fieldTypes(block).length) return false;
      if (panel === 'new') {
        if (key.name === 'escape') close();
        else if (key.name === 'enter' && key.alone) submit(block);
        else {
          const edited = editing.edit(draft, key);
          if (edited) draft = edited;
        }
        return !matchesShortcut(key, 'ctrl+c');
      }
      if (!key.ctrl && !key.alt && key.name === 'char' && key.text === 'n') return openNew(), true;
      if (panel === 'element') {
        if (key.name === 'char' && key.text === 'b' && !key.ctrl && !key.alt) return openFields(), true;
        return false;
      }
      const fields = choices(state, block);
      if (key.name === 'escape') close();
      else if (key.name === 'up') index = Math.max(0, index - 1);
      else if (key.name === 'down') index = Math.min(index + 1, fields.length);
      else if (key.name === 'enter' && key.alone) {
        if (fields[index]) connect(block.id, fields[index].name);
        else openNew();
      }
      return !matchesShortcut(key, 'ctrl+c');
    },
    /** @param {number} x @param {number} y */
    click(x, y) {
      const action = actions.find((entry) => y === entry.y && x >= entry.x && x < entry.x + entry.columns);
      action?.run();
      return Boolean(action);
    },
    /** @param {Frame} frame @param {Rect} rect @param {Palette} p @param {State} state @param {Box} [box] */
    draw(frame, rect, p, state, box) {
      actions = [];
      paint(frame, rect, styleOf(p.ink, p.panel));
      const x = rect.x + 2, end = rect.y + rect.rows, width = Math.max(0, rect.columns - 4);
      let y = rect.y + 1;
      const line = (/** @type {string} */ value, ink = p.ink, ground = p.panel, bold = false) => {
        text(frame, x, y++, truncate(value, width), styleOf(ink, ground, bold), rect);
      };
      const button = (/** @type {string} */ label, /** @type {() => void} */ run, active = false) => {
        if (y < end) actions.push({ x, y, columns: width, run });
        line(` ${label} `.padEnd(width), active ? p.sheet : p.ink, active ? p.ring : p.raised, active);
      };
      line('INSPECTOR', p.muted, p.panel, true);
      y++;
      if (!box) return line('Select an element', p.muted);
      const { block, area, placed } = box;
      line(blockText(block).replace(/\s+/g, ' '), p.ink, p.panel, true);
      line(`${block.type}  ·  ${block.id}`, p.muted);
      y++;
      line('GRID AREA', p.muted, p.panel, true);
      const [r0, c0, r1, c1] = area;
      line(`Row  ${r0} → ${r1}   Col  ${c0} → ${c1}`);
      line(placed ? `Span ${c1 - c0} × ${r1 - r0}` : 'Stacked after placed elements', p.muted);
      y++;
      line('FIELD BINDING', p.muted, p.panel, true);
      const field = bindingField(block);
      line(field ? `<-> ${fieldLabel(field)}` : 'Unbound', field ? p.link : p.muted);
      y++;
      if (!fieldTypes(block).length) return;
      if (panel === 'new') {
        line('New field name', p.ink, p.panel, true);
        const offset = Math.max(0, draft.cursor - Math.max(0, width - 3));
        line(` ${draft.value.slice(offset)}`.padEnd(width), p.ink, p.raised);
        const caret = Math.min(width - 1, 1 + widthOf(draft.value.slice(offset, draft.cursor)));
        if (y - 1 < end && width > 2) frame.cursor = { x: x + caret, y: y - 1 };
        button('Enter Create & bind', () => submit(block));
        line('Esc Cancel', p.muted);
        return;
      }
      if (panel === 'fields') {
        const fields = choices(state, block);
        const visibleFields = Math.max(1, end - y - 2);
        const start = Math.max(0, Math.min(index - visibleFields + 1, fields.length - visibleFields + 1));
        fields.slice(start, start + visibleFields).forEach(({ name }, i) => {
          button(fieldLabel(name), () => connect(block.id, name), start + i === index);
        });
        button('+ New field', openNew, index === fields.length);
        line('↑↓ Choose   Enter Bind', p.muted);
        return;
      }
      button('b  Choose field', openFields);
      button('+ New field  [n]', openNew);
    },
  };
}
