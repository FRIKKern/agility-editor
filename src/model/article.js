// The pinned BarkUI Ember background in sRGB for a standalone article. The contrast test checks
// these channels against tokens.css. A host can override the paper without changing its controls.
const channels = [253, 252, 251];
export const LIGHT_PAPER = '#' + channels.map(c => c.toString(16)).join('');
export const SERIF = 'Iowan Old Style, Charter, Georgia, Noto Serif, Liberation Serif, Times New Roman, serif';
