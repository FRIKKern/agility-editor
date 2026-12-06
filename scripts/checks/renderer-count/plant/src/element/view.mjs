export function define() {
  customElements.define('x-view', class extends HTMLElement {});
  const el = document.createElement('div');
  el.contentEditable = 'true';
  return el;
}
