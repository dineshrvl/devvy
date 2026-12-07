import { toolStep } from './tool';
import { inputStep, outputStep, valueStep, zipStep } from './io';
import { dedupeStep, filterStep, mapStep, mergeJsonStep, parseStep, pickStep, sortStep, splitStep, stringifyStep, joinStep, toTableStep } from './transform';
import { delayStep, expectStep, forEachStep, ifStep, mergeStep, stopStep, subWorkflowStep, switchStep } from './control';
import { httpStep, savedRequestStep } from './http';
import { jsStep, pythonStep, shellStep } from './code';
import { aiStep } from './ai';
import { sshExecStep, sshFileStep } from './ssh';
import type { StepKind } from './types';

export * from './types';

export const STEP_KINDS: StepKind[] = [
  inputStep, outputStep, valueStep,
  httpStep, savedRequestStep,
  jsStep, pythonStep, shellStep,
  aiStep,
  sshExecStep, sshFileStep,
  pickStep, filterStep, mapStep, sortStep, dedupeStep, joinStep, splitStep, mergeJsonStep, parseStep, stringifyStep, toTableStep, zipStep,
  ifStep, switchStep, expectStep, forEachStep, mergeStep, delayStep, stopStep, subWorkflowStep,
  toolStep,
];

const byKind = new Map(STEP_KINDS.map((k) => [k.kind, k]));
export const getKind = (kind: string): StepKind | undefined => byKind.get(kind);

export const GROUPS: { id: StepKind['group']; label: string }[] = [
  { id: 'input-output', label: 'Inputs and outputs' },
  { id: 'api', label: 'API' },
  { id: 'code', label: 'Code' },
  { id: 'ai', label: 'AI' },
  { id: 'remote', label: 'Servers (SSH)' },
  { id: 'transform', label: 'Transform' },
  { id: 'control', label: 'Control' },
  { id: 'tool', label: 'Tools' },
];
