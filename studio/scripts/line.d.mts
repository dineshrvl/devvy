import type { Plugin } from 'vite';
export function buildLine(env?: Record<string, string | undefined>): 'commercial' | 'oss';
export function lineDefine(env?: Record<string, string | undefined>): Record<string, string>;
export function linePlugin(env?: Record<string, string | undefined>): Plugin;
export const OSS_SCHEMAS: string;
