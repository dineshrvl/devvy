import { afterEach, describe, expect, it } from 'vitest';
import { allEntries, allTools, findEntry, getTool, isBuiltInTool, searchEntries, setSurfaceFilter } from './registry';
import { MOBILE, MOBILE_GROUPS, modeOnMobile, mobileDecision, onMobile } from './mobile';
import { resolveIcon } from '~/components/ui';
import { icons } from 'lucide-react';

const builtIn = () => allTools().filter((t) => isBuiltInTool(t.id));

describe('mobile catalogue (core/mobile.ts)', () => {
  afterEach(() => setSurfaceFilter(null));

  it('has a decision, with a reason, for every built-in tool', () => {
    const missing = builtIn().filter((t) => !MOBILE[t.id]).map((t) => t.id);
    expect(missing, 'Add these to core/mobile.ts with on/off and why').toEqual([]);
    for (const [id, d] of Object.entries(MOBILE)) expect(d.why.length, id).toBeGreaterThan(8);
  });

  it('lists no tool that does not exist', () => {
    const ids = new Set(builtIn().map((t) => t.id));
    expect(Object.keys(MOBILE).filter((id) => !ids.has(id))).toEqual([]);
  });

  it('turns off every tool that needs the engine, and every mode that does', () => {
    for (const t of builtIn()) {
      if (t.needsBackend) expect(onMobile(t), t.id).toBe(false);
      for (const m of t.modes ?? []) if (m.runsOn === 'backend') expect(modeOnMobile(t, m), m.id).toBe(false);
    }
  });

  it('names only real modes in modesOff', () => {
    for (const [id, d] of Object.entries(MOBILE)) {
      const modes = new Set((getTool(id)?.modes ?? []).map((m) => m.id));
      for (const m of d.modesOff ?? []) expect(modes.has(m), `${id}: ${m}`).toBe(true);
    }
  });

  it('keeps infrastructure and DevOps off, and nothing else but the engine and folder tools', () => {
    // The SSH helpers that run on the device are the one exception.
    const sshOffline = ['ssh-commands', 'ssh-config', 'ssh-keys', 'ssh-host-files'];
    for (const t of builtIn()) if (['devops', 'workflows', 'my-tools'].includes(t.category)) expect(onMobile(t), t.id).toBe(sshOffline.includes(t.id));
    for (const id of ['ssh-runner', 'sftp-browser', 'ssh-diagnostics']) expect(mobileDecision(getTool(id)!).on, id).toBe(false);
    for (const id of ['kafka-topic-viewer', 'grpc-tester', 'docker-ui', 'database-studio', 'network-simulators', 'workflows', 'shell-executor']) {
      expect(mobileDecision(getTool(id)!).on, id).toBe(false);
    }
    const offOutsideInfra = builtIn().filter((t) => !onMobile(t) && !t.needsBackend && !['devops', 'workflows', 'my-tools', 'api'].includes(t.category)).map((t) => t.id).sort();
    // The data science editors (pandas cells, SQL) need a keyboard, a large screen and a big download.
    expect(offOutsideInfra).toEqual(['batch-file-tools', 'database-studio', 'dataframe-studio', 'folder-analysis', 'sql-on-files'].filter((id) => !getTool(id)?.needsBackend).sort());
  });

  it('keeps the developer tools that are handy on a phone on', () => {
    for (const id of ['json-tools', 'yaml-xml', 'encoders', 'jwt-tools', 'hashing', 'id-generators', 'regex-studio', 'diff-tool', 'colour-tools', 'timestamp-tools', 'cheatsheets', 'codes']) {
      expect(mobileDecision(getTool(id)!).on, id).toBe(true);
    }
  });

  it('keeps the everyday, document and creator tools on', () => {
    for (const id of ['pdf-workspace', 'pdf-organise', 'image-compressor', 'business-documents', 'social-images', 'codes', 'resume-builder', 'doc-scanner', 'card-maker', 'video-tools', 'word-viewer', 'excel-viewer', 'sheet-vue', 'powerpoint-viewer', 'pdf-form-filler']) {
      expect(mobileDecision(getTool(id)!).on, id).toBe(true);
    }
  });

  it('filters the registry: off tools and modes leave lists and search', () => {
    const before = allTools().length;
    setSurfaceFilter({ tool: onMobile, mode: modeOnMobile });
    const after = allTools();
    expect(after.length).toBeLessThan(before);
    expect(after.some((t) => t.id === 'kafka-topic-viewer')).toBe(false);
    expect(findEntry('pdf-protect')).toBeUndefined(); // engine-only mode of an "on" tool
    expect(findEntry('pdf-merge')).toBeDefined();
    expect(findEntry('camel-case')).toBeDefined();
    expect(searchEntries('kafka').some((e) => e.tool.id === 'kafka-topic-viewer')).toBe(false);
    expect(searchEntries('regex').some((e) => e.tool.id === 'regex-studio')).toBe(true);
    expect(allEntries().every((e) => onMobile(e.tool))).toBe(true);
    setSurfaceFilter(null);
    expect(allTools().length).toBe(before);
  });

  it('Home groups point at tools that are on, with real icons', () => {
    setSurfaceFilter({ tool: onMobile, mode: modeOnMobile });
    for (const g of MOBILE_GROUPS) {
      expect(g.items.length).toBeGreaterThan(5);
      for (const i of g.items) {
        expect(findEntry(i.slug), `${g.id}: ${i.slug}`).toBeDefined();
        expect((icons as Record<string, unknown>)[i.icon] ?? resolveIcon(i.icon), i.icon).toBeTruthy();
        expect((icons as Record<string, unknown>)[i.icon], `${i.slug}: icon ${i.icon}`).toBeDefined();
      }
    }
    expect(MOBILE_GROUPS.map((g) => g.name)).toEqual(['Documents', 'Office', 'Students', 'Business', 'Creators', 'Everyday', 'Developer']);
  });
});
