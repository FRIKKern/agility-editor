/** Keep the question, even when it changes places.
 * @param {{ all: import('./form-inspector.js').QuestionRow[] }} rows @param {HTMLElement} add */
export function questionFocus(rows, add) {
  const doc = add.ownerDocument, was = doc.activeElement;
  const old = rows.all.find(row => row.node.contains(was));
  if (!old) return;
  const box = was === old.ask.control.input ? 'ask' : was === old.example.control.input ? 'example' : null;
  const input = box && old[box].control.input;
  const start = input?.selectionStart, end = input?.selectionEnd, direction = input?.selectionDirection;
  if (input) input.readOnly = true; // Removing it must not apply on blur.
  const action = ['up', 'down', 'remove'].find(key => old[key].slot === was);
  // BarkUI makes the new buttons focusable after they are connected.
  return function back() {
    const shown = rows.all;
    queueMicrotask(() => {
      if (doc.activeElement !== doc.body || !add.isConnected) return;
      if (shown !== rows.all) return back();
      const row = old.id && shown.find(next => next.id === old.id);
      let target = add;
      if (row) {
        target = row[box ?? 'ask'].control.input;
        if (action) {
          const button = [row[action], row.up, row.down].find(b => !b.slot.hasAttribute('data-disabled'));
          if (button) target = button.slot;
        }
      }
      if (target.closest('[hidden], [inert], [disabled], [data-disabled], [readonly], [data-line]:not([data-open])'))
        return;
      target.focus();
      if (box && row) row[box].control.input.setSelectionRange(start, end, direction);
    });
  };
}
