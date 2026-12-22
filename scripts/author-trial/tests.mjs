export const both = ['frame-dialog', 'frame-focus', 'frame-height', 'frame-layout', 'frame', 'link-focus', 'preview-panel']
  .map((name) => `src/chrome/mail-${name}.test.mjs`);
export const tests = both;
export const words = false;
