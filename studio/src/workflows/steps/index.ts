import { toolStep } from './tool';
import { inputStep, outputStep, valueStep, zipStep } from './io';
import { dedupeStep, filterStep, jsStep, mapStep, mergeJsonStep, parseStep, pickStep, sortStep, splitStep, stringifyStep, joinStep, toTableStep } from './transform';
import { delayStep, forEachStep, ifStep, mergeStep, stopStep, subWorkflowStep, switchStep } from './control';
import { httpStep, savedRequestStep } from './http';
import type { StepKind } from './types';

export * from './types';

export const STEP_KINDS: StepKind[] = [
  inputStep, outputStep, valueStep,
  httpStep, savedRequestStep,
  jsStep, pickStep, filterStep, mapStep, sortStep, dedupeStep, joinStep, splitStep, mergeJsonStep, parseStep, stringifyStep, toTableStep, zipStep,
  ifStep, switchStep, forEachStep, mergeStep, delayStep, stopStep, subWorkflowStep,
  toolStep,
];

const byKind = new Map(STEP_KINDS.map((k) => [k.kind, k]));
export const getKind = (kind: string): StepKind | undefined => byKind.get(kind);

export const GROUPS: { id: StepKind['group']; label: string }[] = [
  { id: 'input-output', label: 'Inputs and outputs' },
  { id: 'api', label: 'API' },
  { id: 'transform', label: 'Transform' },
  { id: 'control', label: 'Control' },
  { id: 'tool', label: 'Tools' },
];
