// What the bar shows of the history and the page's status: Undo and Redo with their titles, the frames, and what
// holds Publish request back.

/** @typedef {ReturnType<typeof import('./controller.js').createController>} Controller */
/** @typedef {{ readOnly: boolean, hasAttribute(name: string): boolean, canRedo(): boolean, redoTitle(): string }}
 *  Host */

/** Why Publish request waits: a draft that didn't save, or the proof. @param {Host} host @param {Controller} ctrl */
export function publishBlock(host, ctrl) {
  return host.hasAttribute('draft-unsaved') ? 'Save the draft first' : ctrl.proofBlock();
}

/** The bar's state. @param {Host} host @param {Controller} ctrl */
export function chromeState(host, ctrl) {
  return {
    frame: ctrl.activeFrame(),
    frames: ctrl.availableFrames(),
    canUndo: ctrl.canUndo(),
    undoTitle: ctrl.undoTitle(), canRedo: host.canRedo(), redoTitle: host.redoTitle(),
    proofBlock: publishBlock(host, ctrl),
    readOnly: host.readOnly,
  };
}
