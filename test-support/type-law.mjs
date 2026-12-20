// Literal held-out results in face/style order. Columns after the cap are invitation median and maximum,
// printable maximum, Unicode maximum and dense maximum. These are unhinted advances, not browser geometry.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { sweep } from './type-dense.mjs';
import { probe } from './type-proof.mjs';
import { readable } from './type-wrap.mjs';

const expected = [
  ['DejaVu Sans', 0, 'regular', 52.5, 65, 65, 71, 64, 63],
  ['DejaVu Sans', 0, 'semibold', 54.5, 65, 65, 72, 67, 65],
  ['DejaVu Sans', 0, 'bold', 54.5, 65, 65, 72, 67, 65],
  ['DejaVu Sans', 0, 'italic', 52.5, 65, 65, 71, 64, 63],
  ['DejaVu Sans', 0, 'eyebrow', 65.5, 65, 65, 75, 73, 73],
  ['Liberation Sans', 0, 'regular', 52.5, 65, 65, 76, 55, 62],
  ['Liberation Sans', 0, 'semibold', 56.5, 65, 65, 68, 53, 57],
  ['Liberation Sans', 0, 'bold', 56.5, 65, 65, 68, 53, 57],
  ['Liberation Sans', 0, 'italic', 52.5, 65, 65, 76, 55, 62],
  ['Liberation Sans', 0, 'eyebrow', 74, 65, 65, 74, 67, 68],
  ['Liberation Serif', 0, 'regular', 53, 65, 65, 73, 57, 61],
  ['Liberation Serif', 0, 'semibold', 56.5, 65, 65, 71, 51, 57],
  ['Liberation Serif', 0, 'bold', 56.5, 65, 65, 71, 51, 57],
  ['Liberation Serif', 0, 'italic', 53, 65, 65, 73, 51, 61],
  ['Liberation Serif', 0, 'eyebrow', 82.5, 65, 65, 74, 64, 70],
  ['Noto Sans', 0, 'regular', 54, 65, 65, 78, 62, 61],
  ['Noto Sans', 0, 'semibold', 58, 65, 65, 73, 55, 61],
  ['Noto Sans', 0, 'bold', 58, 65, 65, 73, 55, 61],
  ['Noto Sans', 0, 'italic', 53, 65, 65, 77, 60, 63],
  ['Noto Sans', 0, 'eyebrow', 68.5, 65, 65, 74, 73, 73],
  ['Noto Serif', 0, 'regular', 56, 65, 65, 77, 54, 61],
  ['Noto Serif', 0, 'semibold', 60, 65, 65, 71, 54, 57],
  ['Noto Serif', 0, 'bold', 60, 65, 65, 71, 54, 57],
  ['Noto Serif', 0, 'italic', 54.5, 65, 65, 76, 54, 61],
  ['Noto Serif', 0, 'eyebrow', 75, 65, 65, 74, 68, 69],
  ['Arial', 0, 'regular', 52.5, 65, 65, 76, 55, 62],
  ['Arial', 0, 'semibold', 56.5, 65, 65, 68, 53, 57],
  ['Arial', 0, 'bold', 56.5, 65, 65, 68, 53, 57],
  ['Arial', 0, 'italic', 52.5, 65, 65, 76, 55, 62],
  ['Arial', 0, 'eyebrow', 74, 65, 65, 74, 67, 68],
  ['Helvetica', 0, 'regular', 52.5, 65, 65, 76, 76, 62],
  ['Helvetica', 0, 'semibold', 56.5, 65, 65, 68, 76, 57],
  ['Helvetica', 0, 'bold', 56.5, 65, 65, 68, 76, 57],
  ['Helvetica', 0, 'italic', 52.5, 65, 65, 76, 76, 62],
  ['Helvetica', 0, 'eyebrow', 74, 65, 65, 74, 73, 68],
  ['Verdana', 0, 'regular', 53, 65, 65, 73, 61, 63],
  ['Verdana', 0, 'semibold', 53, 65, 65, 71, 68, 67],
  ['Verdana', 0, 'bold', 53, 65, 65, 71, 68, 67],
  ['Verdana', 0, 'italic', 53, 65, 65, 73, 61, 63],
  ['Verdana', 0, 'eyebrow', 65, 65, 65, 76, 74, 71],
  ['SF', 17, 'regular', 49.5, 65, 65, 73, 63, 69],
  ['SF', 17, 'semibold', 48.5, 65, 65, 73, 64, 72],
  ['SF', 17, 'bold', 48.5, 65, 65, 73, 66, 73],
  ['SF', 17, 'italic', 49.5, 65, 65, 73, 62, 68],
  ['SF', 17, 'eyebrow', 61.5, 65, 65, 76, 75, 71],
  ['SF', 28, 'regular', 44, 65, 65, 80, 73, 75],
  ['SF', 28, 'semibold', 44.5, 65, 65, 80, 69, 75],
  ['SF', 28, 'bold', 44.5, 65, 65, 79, 68, 77],
  ['SF', 28, 'italic', 44, 65, 65, 80, 75, 75],
  ['SF', 28, 'eyebrow', 58, 65, 65, 78, 77, 73],
];

export const labels = expected.map(([name, optical, style]) => ({ name, optical, style }));

export function verify(files, stack, full = false) {
  equal(files.length, 50);
  equal(new Set(labels.map(row => JSON.stringify(row))).size, 50);
  return files.map((face, i) => {
    const { name, style, optical, cap, actual, pairs } = probe(face);
    const [unicode, dense] = sweep(face, files, stack, full);
    const max = Math.max(actual.max, pairs.max, unicode.max, dense.max);
    const row = [name, optical, style, cap, actual.typical, actual.max, pairs.max, unicode.max, dense.max];
    ok(readable(actual) && max <= 80, row.join(' '));
    deepEqual(row, expected[i]);
    return { name, optical, style, typical: actual.typical, max };
  });
}
