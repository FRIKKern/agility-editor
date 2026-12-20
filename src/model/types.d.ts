// The editor's model of a section and its `place` layout: the client mirror of docs/SEAMS.md seam 1 (v1, signed).
// Declarations only. Areas are [rowStart, colStart, rowEnd, colEnd] on grid lines, 1-based, ends exclusive.

export type Area = [number, number, number, number];

export interface Block {
  type: string;
  id: string;
  content?: unknown;
  [key: string]: unknown;
}

export interface Place {
  area: Area;
  z?: number;
  /** Per frame, each value in 0..1. */
  focal?: [number, number];
}

export interface Pin {
  by: string;
  reason: string;
}

/** A frame with `places` is pinned and always wins; one with none is derived from the reference frame. */
export interface Frame {
  cols: number;
  ref?: boolean;
  pin?: Pin;
  places?: Record<string, Place>;
}

/** v1 vocabulary: `lead` names one block, `align` names 2+ blocks and an edge. */
export interface Relation {
  rel: 'lead' | 'align';
  block?: string;
  blocks?: string[];
  edge?: 'top' | 'bottom' | 'left' | 'right';
}

export interface PlaceLayout {
  mode: 'place';
  /** Article starters opt into fitted tracks. An unmarked layout keeps its authored grid. */
  article?: boolean;
  /** A separate Compact composition stays independent even when its order matches the article. */
  compactOrder?: 'article' | 'separate';
  /** Token names, never values, e.g. "token:row.m". */
  grid: { row: string; gap: string };
  /** Names now: wide, compact. Reserved: page, mail, cell. */
  frames: Record<string, Frame>;
  relations: Relation[];
}

export interface Section {
  type: 'section';
  id: string;
  /** Omission keeps the wide gutters. Independent of the active frame. */
  variant?: 'wide' | 'inset';
  /** Absolute reader-facing page URL, when known. */
  pageUrl?: string;
  /** The site's colour pairs, checked in light and dark (src/model/site-styles.js). Omission: none declared. */
  siteStyles?: SiteStyles;
  /** Their order is the reading order on every surface. */
  blocks: Block[];
  layout: PlaceLayout;
  [key: string]: unknown;
}

/** normal: text 7:1, large: large text 4.5:1, ui: controls 3:1, ring: focus rings 3:1. */
export type SiteStyleKind = 'normal' | 'large' | 'ui' | 'ring';

export interface SiteStylePair {
  kind: SiteStyleKind;
  light: { fg: string; bg: string };
  dark: { fg: string; bg: string };
  /** Raises the kind's floor, never lowers it. */
  min?: number;
}

export interface SiteStyles {
  skins: { pairs: SiteStylePair[] }[];
}

export interface Finding {
  code: string;
  path: string;
  message: string;
}
