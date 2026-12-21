// Brotli of little-endian advances and pair adjustments from type-metrics.extract, in type-law order.
// Regenerate with scripts/type-font-proof.mjs --extract after both font roots, splitting every 95 lines.
// No CSS widths, outlines or rendered output.
import { brotliDecompressSync } from 'node:zlib';
import first from './type-data-1.mjs';
import second from './type-data-2.mjs';
import third from './type-data-3.mjs';

export const units = brotliDecompressSync(Buffer.from(first + second + third, 'base64'));
