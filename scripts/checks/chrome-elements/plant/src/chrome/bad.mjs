// The plant: every way chrome can stop being the contract agents drive.
export const markup = `
  <div onclick="publish()">Publish</div>
  <span role="button">Undo</span>
  <button>Save</button>
  <ui-button data-slot="button"></ui-button>
`;
export function wire(el) {
  el.addEventListener('click', () => {});
  return document.createElement('input');
}
