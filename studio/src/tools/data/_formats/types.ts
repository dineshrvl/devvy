import type { OptValues } from '~/core/types';
import type { DataFormat } from './meta';

/** One input: a dropped file or pasted text, with its bytes and (decoded once) its text. */
export interface Src { name: string; bytes: Uint8Array; text(): string }

/** Rows and columns. Cells are plain values: text, numbers, booleans, null (and bytes or dates from binary formats). */
export interface Table { columns: string[]; rows: unknown[][] }

/** What every reader gives and every writer takes: a document (tree) or a table. model.ts converts between them. */
export type Data = { kind: 'tree'; value: unknown } | { kind: 'table'; table: Table };

export interface Adapter {
  id: DataFormat;
  /** How sure the content is this format, 0 to 100 (0: it is not). Extension is checked separately. */
  detect?(s: Src): number;
  read?(s: Src, o: OptValues, notes: string[]): Promise<Data>;
  write?(d: Data, o: OptValues, notes: string[]): Promise<string | Uint8Array>;
}

export function makeSrc(name: string, bytes: Uint8Array): Src {
  let text: string | undefined;
  return { name, bytes, text: () => (text ??= new TextDecoder('utf-8').decode(bytes).replace(/^﻿/, '')) };
}
export const textSrc = (text: string, name = ''): Src => ({ name, bytes: new TextEncoder().encode(text), text: () => text });

/** Indentation option: '2', '4', 'tab' or '0' (compact). */
export const indentOf = (o: OptValues): number | string => (o.indent === 'tab' ? '\t' : o.indent === '0' ? 0 : Number(o.indent ?? 2) || 2);
