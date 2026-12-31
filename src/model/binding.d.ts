import type { Block, Finding } from './types.js';

export interface FieldBinding {
  field: string;
  mode?: 'text' | 'rich' | 'media' | 'link' | 'value';
  fallback?: string;
}

export interface FieldSchema {
  /** A field name or an exact, dot-separated leaf path. */
  name: string;
  type: 'string' | 'text' | 'portableDoc' | 'image' | 'url' | 'boolean' | 'number';
  title: string;
  required?: boolean;
}

export interface DocSchema {
  type: string;
  fields: FieldSchema[];
}

export type BindingBlock = Block & { binding?: FieldBinding };
export type BindingSection = { blocks: BindingBlock[] };
export type DocValues = Record<string, unknown>;

export function fieldPath(field: unknown): string[] | undefined;
export function isRecord(value: unknown): value is DocValues;
export function isFieldType(type: unknown): type is FieldSchema['type'];
export function acceptsFieldValue(type: FieldSchema['type'], value: unknown): boolean;
export function bindingFinding(block: BindingBlock, schema: DocSchema, path: string): Finding | undefined;
export function validateBindings(section: BindingSection, doc: DocValues, schema: DocSchema): Finding[];
export function resolveBlockValue(block: BindingBlock, doc: DocValues): unknown;
export function projectBlock(block: BindingBlock, doc: DocValues, display?: boolean): BindingBlock;
export function projectSectionWithDoc<S extends BindingSection>(section: S, doc: DocValues): S;
