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
