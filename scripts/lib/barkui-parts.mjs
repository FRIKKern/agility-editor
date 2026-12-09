// The BarkUI parts the standalone editor page loads. dev.mjs serves them and dev.test.mjs checks each one is served,
// so a panel that needs a new part adds it here once. `select` and `text-field` are for the field binding panel.
export const PARTS = [
  'button', 'segmented-control', 'select', 'toolbar', 'text-field', 'textarea', 'popover', 'checkbox', 'dialog',
];
