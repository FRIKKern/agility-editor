/** @import { Finding } from '../model/types.js' */

/** An op that is refused: `code` says why, `findings` holds the seam 1 faults it would have made. */
export class OpRefused extends Error {
  /**
   * @param {string} code
   * @param {string} message
   * @param {Finding[]} [findings]
   */
  constructor(code, message, findings = []) {
    super(message);
    this.name = 'OpRefused';
    this.code = code;
    this.findings = findings;
  }
}

export const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
