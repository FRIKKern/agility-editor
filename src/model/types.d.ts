// The editor's model of a section and its `place` layout, mirroring docs/SEAMS.md seam 1 (v1). Declarations only.

/** A child block. Its position in Section.blocks is its reading order. */
export interface Block {
  type: string;
  id: string;
  content?: unknown;
  [field: string]: unknown;
}

/** [rowStart, colStart, rowEnd, colEnd]: CSS grid lines, 1-based, content columns only, ends exclusive. */
export type Area = [number, number, number, number];

export interface Place {
  area: Area;
  z?: number;
  /** [x, y], each in 0..1. */
  focal?: [number, number];
}

export interface Pin {
  by: string;
  reason: string;
}

/** A frame with `places` is pinned and wins; one without is derived from the reference frame plus relations. */
export interface Frame {
  cols: number;
  ref?: boolean;
  pin?: Pin;
  places?: Record<string, Place>;
}

export type Edge = 'top' | 'bottom' | 'left' | 'right';

/** `lead` names one block; `align` names 2+ blocks and an edge. */
export interface Relation {
  rel: 'lead' | 'align';
  block?: string;
  blocks?: string[];
  edge?: Edge;
}

export interface PlaceLayout {
  mode: 'place';
  /** Token names such as `token:row.m`, never values. */
  grid: { row: string; gap: string };
  frames: Record<string, Frame>;
  relations: Relation[];
}

export interface Section {
  type: 'section';
  id: string;
  blocks: Block[];
  layout: PlaceLayout;
  [field: string]: unknown;
}

/** One Validate finding: a code, a dotted path into the section, and a plain message. */
export interface Finding {
  code: string;
  path: string;
  message: string;
}
