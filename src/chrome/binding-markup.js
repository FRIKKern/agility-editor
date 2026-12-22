import { NAME_REQUIRED } from './field-name-words.js';

// Fixed BarkUI slot markup. Document and schema values enter through DOM properties.
export const MARKUP = `
<section data-slot="agility-binding-panel" aria-label="Fill from a field" hidden>
  <p data-slot="agility-current-binding" aria-live="polite" aria-atomic="true" tabindex="-1"
    style="overflow-wrap:anywhere"
    ><span></span><span></span><span></span></p>
  <ui-field data-slot="field">
    <ui-field-label data-slot="field-label">Document field</ui-field-label>
    <ui-select data-slot="select" aria-label="Document field" disabled>
      <ui-select-trigger>
        <button data-slot="select-trigger" type="button" aria-label="Document field"
          style="min-inline-size:0;block-size:auto;min-block-size:calc(var(--ui-spacing)*9);
          padding-block:var(--ui-spacing)">
          <ui-select-value placeholder="Choose a field" style="min-inline-size:0;overflow-wrap:anywhere"
          ></ui-select-value>
        </button>
      </ui-select-trigger>
      <template>
        <ui-select-content style="box-sizing:border-box;inline-size:var(--anchor-width);overflow-wrap:anywhere"
        ></ui-select-content>
      </template>
    </ui-select>
  </ui-field>
  <div data-slot="agility-binding-actions"></div>
  <div data-slot="agility-field-creation" role="group" aria-label="New document field">
    <p data-slot="agility-field-moves" style="margin:0" hidden></p>
    <ui-field data-slot="field">
      <ui-field-label data-slot="field-label">Field name</ui-field-label>
      <ui-input>
        <input data-slot="input" aria-label="Field name" required>
      </ui-input>
      <ui-field-error data-slot="field-error">${NAME_REQUIRED}</ui-field-error>
    </ui-field>
    <ui-field data-slot="field">
      <ui-field-label data-slot="field-label">Field title</ui-field-label>
      <ui-input>
        <input data-slot="input" aria-label="Field title" maxlength="120" required>
      </ui-input>
    </ui-field>
    <ui-field data-slot="field">
      <ui-field-label data-slot="field-label">Field type</ui-field-label>
      <ui-select data-slot="select" aria-label="Field type" disabled>
        <ui-select-trigger>
          <button data-slot="select-trigger" type="button" aria-label="Field type">
            <ui-select-value placeholder="Choose a type"></ui-select-value>
          </button>
        </ui-select-trigger>
      </ui-select>
    </ui-field>
  </div>
</section>`;
