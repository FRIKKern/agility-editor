// The plant: each way chrome can stop being the contract agents drive.
export const markup = `
  <div onclick="publish()">Publish</div>
  <span role="button">Undo</span>
  <button
    type="button">Save</button>
  <div><input data-slot="input"></div>
  <ui-button><button data-slot="button" type="button"></button></ui-button>
`;
export const made = () => document.createElement('input');
const XHTML = 'http://www.w3.org/1999/xhtml';
export const bare = () => document.createElementNS(XHTML, 'button');
export const loose = () => {
  const box = document.createElement('div');
  const field = document.createElementNS(XHTML, 'input');
  field.dataset.slot = 'input';
  box.append(field);
  return box;
};
// A real slot, then two that borrow its names from another block: a parameter host, and no data-slot of its own.
export function real(doc) {
  const host = doc.createElement('ui-input');
  const button = doc.createElementNS(XHTML, 'button');
  button.dataset.slot = 'button';
  host.append(button);
}
export const addTo = (host, doc) => { const b = doc.createElementNS(XHTML, 'button'); b.dataset.slot = 'button'; host.append(b); };
export function borrow(doc, nav) {
  const button = doc.createElementNS(XHTML, 'button');
  nav.append(button);
}
