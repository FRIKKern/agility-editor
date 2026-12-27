// Undo, Redo and the note about keys, wherever the page has them: on Agility's own page in the row at the top, in an
// app that embeds the editor in its bar.
export const UNDO_HOST = '[data-slot=toolbar] ui-button[aria-label=Undo]';
export const REDO_HOST = '[data-slot=toolbar] ui-button[aria-label=Redo]';
export const UNDO = `${UNDO_HOST} [data-slot=button]`, REDO = `${REDO_HOST} [data-slot=button]`;
export const NOTE = '[data-slot=agility-key-note]';
