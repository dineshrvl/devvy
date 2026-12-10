import { describe, expect, it } from 'vitest';
import { findEntry } from '~/core/registry';
import { CATEGORIES } from '~/core/types';
import checklist from '../../../catalogue/checklist.json';
import { LEGACY_SCREENS, savableLegacyId, screenForSavedTool } from './_ids';
import office from './office';
import api from './api';
import devops from './devops';
import data from './data';
import others from './others';

const screens = [...office, ...api, ...devops, ...data, ...others];

describe('devvy v1 screens', () => {
  it('registers every carried-over screen once', () => {
    const ids = screens.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
    // JSON Path Extract became the second mode of JSON Path; its saved id still maps to that mode.
    expect([...ids].sort()).toEqual(LEGACY_SCREENS.map((s) => s.id).filter((id) => id !== 'json-path-extract').sort());
  });

  it.each(screens.map((s) => [s.id, s] as const))('%s resolves from the registry with a view', (id, screen) => {
    const entry = findEntry(id);
    expect(entry, `${id} is not in the registry`).toBeDefined();
    expect(entry!.tool).toBe(screen);
    // A screen is either one view, or modes that open with a view of their own (Data Generator also has a plain mock JSON mode).
    if (entry!.tool.modes) expect(typeof entry!.tool.modes[0].view).toBe('function');
    else expect(typeof entry!.tool.view).toBe('function');
    expect(CATEGORIES.some((c) => c.id === entry!.tool.category)).toBe(true);
    expect(entry!.tool.description.length).toBeGreaterThan(20);
    expect(entry!.tool.keywords?.length).toBeGreaterThan(0);
    expect(entry!.tool.icon).toBeTruthy();
  });

  it('uses no id owned by the catalogue', () => {
    const taken = new Set(checklist as string[]);
    expect(screens.map((s) => s.id).filter((id) => taken.has(id))).toEqual([]);
  });

  it('puts screens in the categories they were assigned', () => {
    const cat = (id: string) => findEntry(id)!.tool.category;
    expect(cat('sheet-vue')).toBe('office');
    for (const id of ['rest-api-tester', 'grpc-tester', 'openapi-to-tests', 'swagger-payload-builder', 'ui-recorder']) expect(cat(id)).toBe('api');
    for (const id of ['docker-ui', 'kafka-topic-viewer', 'filebeat-viewer', 's3-visualizer', 'cron-manager', 'shell-executor', 'code-executor', 'vector-viewer']) expect(cat(id)).toBe('devops');
    for (const id of ['smart-json-diff', 'json-compare', 'json-filter', 'json-aggregator', 'json-path-finder', 'json-path-extract', 'data-generator', 'data-compare', 'code-compare']) expect(cat(id)).toBe('data');
    expect(cat('markdown-visualizer')).toBe('text');
    expect(cat('ssl-cert-generator')).toBe('security');
    expect(cat('repayment-calculator')).toBe('utilities');
  });

  it('marks backend use as it really is', () => {
    const by = (id: string) => screens.find((s) => s.id === id)!;
    // cannot do anything without the backend
    expect(screens.filter((s) => s.needsBackend).map((s) => s.id).sort()).toEqual(['docker-ui', 's3-visualizer', 'shell-executor']);
    // work without it, and send data to it when it is running
    const optional = ['rest-api-tester', 'grpc-tester', 'openapi-to-tests', 'swagger-payload-builder', 'kafka-topic-viewer', 'filebeat-viewer', 'cron-manager', 'code-executor', 'vector-viewer', 'devvy-connections', 'sheet-vue', 'markdown-visualizer', 'repayment-calculator'];
    expect(screens.filter((s) => s.usesBackendWhenAvailable).map((s) => s.id).sort()).toEqual([...optional].sort());
    for (const id of ['grpc-tester', 'cron-manager']) { expect(by(id).needsBackend).toBeFalsy(); expect(by(id).usesBackendWhenAvailable).toBe(true); }
    for (const s of screens) expect(!!s.needsBackend && !!s.usesBackendWhenAvailable).toBe(false);
  });

  it('says that the Kafka screen can write to a topic', () => {
    const k = screens.find((s) => s.id === 'kafka-topic-viewer')!;
    expect(k.description).toMatch(/produce \(write\) a record to a topic/);
    expect(k.description).toMatch(/confirmation that names the topic/);
    expect(k.keywords).toContain('produce');
    expect(k.help!.summary).toMatch(/not read-only: Produce writes a record/);
    expect(k.help!.steps!.join('\n')).toMatch(/nothing is sent until you confirm/);
    expect(k.help!.notes!.join('\n')).toMatch(/Produce writes to the cluster/);
  });

  it('says that S3 credentials go in the request body, not the URL', () => {
    const notes = screens.find((s) => s.id === 's3-visualizer')!.help!.notes!.join('\n');
    expect(notes).toMatch(/in the request body only, never in the request URL/);
    expect(notes).not.toMatch(/asks once per session/);
  });

  it('labels no tool premium: every tool is free', () => {
    expect(screens.filter((s) => s.tier === 'premium').map((s) => s.id)).toEqual([]);
  });

  it('maps saved-item tool ids to screens in both directions', () => {
    expect(screenForSavedTool('markdown-preview')).toBe('markdown-visualizer');
    expect(screenForSavedTool('api-tester')).toBe('rest-api-tester');
    expect(screenForSavedTool('repayment-calculator')).toBe('repayment-calculator');
    expect(screenForSavedTool('json-beautifier')).toBeUndefined();
    expect(savableLegacyId('markdown-visualizer')).toBe('markdown-preview');
    expect(savableLegacyId('devvy-connections')).toBeUndefined();
    expect(findEntry('ai-assistant')?.tool.id).toBe('devvy-connections');
    expect(savableLegacyId('json')).toBeUndefined();
    for (const s of LEGACY_SCREENS) { const e = findEntry(screenForSavedTool(s.legacyId)!); expect(e?.mode?.id === s.id || e?.tool.id === s.id, s.id).toBe(true); }
  });
});
