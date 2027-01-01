// How the small line by the selected words looks (format-line.js): its edge, its buttons and the box of an address.
/** In the dark BarkUI's border is all but the ground's own colour, so a stronger token is the edge there. */
const EDGE = 'light-dark(var(--ui-border), var(--bark-raised-muted-pressed, var(--ui-border)))';
const PANEL = 'box-sizing:border-box;background:var(--ui-background);color:var(--ui-foreground);'
  + `border:1px solid ${EDGE};border-radius:calc(2 * var(--ui-spacing));`;
export const ROW = PANEL + 'display:flex;align-items:center;height:34px;gap:0;padding:0;';
// Without BarkUI's fade: a button says what it does to the words at the same time as they change.
export const PRESS = 'display:grid;place-items:center;height:32px;min-height:32px;min-width:24px;'
  + 'box-sizing:border-box;padding:0;border:0;background:none;color:inherit;cursor:pointer;transition:none;'
  + 'border-radius:calc(1.5 * var(--ui-spacing));clip-path:none;outline-offset:-3px;font-size:1rem;';

/** The address and its button in one box. The frame that says where the keyboard is goes round all of it while the
 * address is written. A button has BarkUI's own. Under it is why an address isn't taken.
 * @param {Document} doc */
export function addressBox(doc) {
  const row = doc.createElement('div'), field = doc.createElement('ui-input'), input = doc.createElement('input');
  row.style.cssText = ROW + 'outline:none;outline-offset:-2px';
  field.style.cssText = 'display:contents';
  input.dataset.slot = 'input';
  input.type = 'url';
  input.placeholder = 'Paste a link';
  input.setAttribute('aria-label', 'Link address');
  input.style.cssText = 'flex:1;min-width:24px;width:0;height:32px;border:0;background:none;color:inherit;'
    + 'box-sizing:border-box;clip-path:none;box-shadow:none;outline:none';
  const framed = (/** @type {boolean} */ on) => () => {
    row.style.outline = on ? '2px solid var(--ui-ring-border)' : 'none';
  };
  input.addEventListener('focus', framed(true));
  input.addEventListener('blur', framed(false));
  field.append(input);
  const action = doc.createElement('ui-button'), save = doc.createElement('button');
  save.type = 'button';
  save.dataset.slot = 'button';
  save.style.cssText = PRESS + 'font-size:0.8125rem';
  action.append(save);
  row.append(field, action);
  const reason = doc.createElement('div');
  reason.setAttribute('role', 'alert');
  reason.style.cssText = PANEL + 'font:0.875rem/1.4 var(--ui-font-sans);overflow-wrap:anywhere';
  reason.hidden = true;
  return { row, input, save, reason,
    /** @param {boolean} two rows, the address over its button @param {boolean} narrow */
    lay(two, narrow) {
      const air = narrow ? '8px' : '12px';
      Object.assign(row.style, two ? { flexDirection: 'column', alignItems: 'stretch', height: '67px' }
        : { flexDirection: 'row', alignItems: 'center', height: '34px' });
      Object.assign(input.style, two ? { flex: 'none', width: '100%' } : { flex: '1', width: '0px' });
      input.style.padding = save.style.padding = `0px ${air}`;
      reason.style.padding = `4px ${air}`;
      save.style.width = two ? '100%' : '';
    } };
}
