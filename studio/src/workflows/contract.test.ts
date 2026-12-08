// @vitest-environment node
/**
 * Workflow catalogue: every tool mode, run the way a workflow runs it outside the app (Node, no
 * page: the command-line runner and scheduled runs) on sample input of its declared input kind.
 * See docs/workflows-contract.md.
 *
 * A mode is workflow-ready when it produces output, or turns the sample down with a message
 * written for people (a missing setting, "this PDF has no form fields"). It is not ready when it
 * needs device features (a page, canvas, Web Audio, WebCodecs), or is a screen without modes.
 * Anything else (a TypeError, "x is not defined" for something other than the page) is a crash
 * and fails this test.
 */
import { describe, expect, it } from 'vitest';
import { allTools } from '~/core/registry';
import { runMode, withDefaults } from '~/core/runner';
import type { InputSpec, Mode, Output } from '~/core/types';
import { api } from '~/platform/api';
import { installNodeDom } from '~/platform/nodeDom';
import { sampleInputs } from './contract.samples';

// What the runner and the headless API install: XML (Office files, SVG) works without a page.
installNodeDom();

export type IoKind = 'none' | 'text' | 'json' | 'number' | 'table' | 'file' | 'files';

/** The input kind a mode declares, from its inputs. */
export function inputKind(mode: Mode): IoKind {
  const ins = mode.inputs ?? [];
  if (!ins.length) return 'none';
  const files = ins.filter((i): i is Extract<InputSpec, { kind: 'file' }> => i.kind === 'file');
  if (!files.length) return ins.some((i) => i.kind === 'code' && i.language === 'json') ? 'json' : 'text';
  return files.length > 1 || files.some((f) => f.multiple) ? 'files' : 'file';
}

/** The output kind of a result, in workflow terms (what travels on the edge). */
export function outputKind(o: Output): IoKind {
  switch (o.kind) {
    case 'code': return o.language === 'json' ? 'json' : 'text';
    case 'html': return 'text';
    case 'kv': return o.hero && o.rows.length && /^-?\d+(\.\d+)?$/.test(o.rows[0].value) ? 'number' : 'json';
    case 'table': return 'table';
    case 'image': case 'media': return 'file';
    case 'files': return o.files.length === 1 ? 'file' : 'files';
    case 'multi': return o.parts.length ? outputKind(o.parts[0].output) : 'none';
  }
}

/** Errors that mean "this needs the app on a device", not a bug. */
const NEEDS_DEVICE = [
  /needs the Devvy app: it runs when the workflow runs in the app/, // NeedsAppError (platform/page.ts): HTML parsing and sanitising
  /\b(document|window|Image|OffscreenCanvas|createImageBitmap) is not defined/,
  /could not be read as an image|file could not be decoded/i,
  /Web Audio API is not available/, /WebCodecs|cannot decode the video|cannot draw on video|cannot be encoded on this device/i,
  /This browser cannot/,
];

type Verdict = { id: string; tool: string; ready: boolean; reason: string; input: IoKind; output?: IoKind };

async function classify(): Promise<Verdict[]> {
  const out: Verdict[] = [];
  for (const tool of allTools()) {
    if (!tool.modes?.length) { out.push({ id: tool.id, tool: tool.id, ready: false, reason: 'viewer-only', input: 'none' }); continue; }
    for (const mode of tool.modes) {
      const base = { id: mode.id, tool: tool.id, input: inputKind(mode) };
      if (mode.runsOn === 'backend') { out.push({ ...base, ready: true, reason: 'ready (needs the engine; not run here)' }); continue; }
      const s = await sampleInputs(mode);
      const ctl = new AbortController();
      const r = await Promise.race([
        runMode(mode, { input: s.input, files: s.files, opt: withDefaults(mode) }, [], api, ctl.signal),
        new Promise<{ error: string }>((res) => setTimeout(() => res({ error: 'timed out after 20 s' }), 20_000)),
      ]);
      ctl.abort();
      if ('output' in r && r.output) out.push({ ...base, ready: true, reason: 'ready', output: outputKind(r.output) });
      else if (!r.error) out.push({ ...base, ready: true, reason: 'ready (sample needs a setting)' });
      else if (NEEDS_DEVICE.some((re) => re.test(r.error!))) out.push({ ...base, ready: false, reason: 'needs-device' });
      else if (/TypeError|is not defined|is not a function|is not iterable|is not a constructor|Cannot (read|set) propert|undefined|timed out/.test(r.error)) out.push({ ...base, ready: false, reason: `crash: ${r.error.split('\n')[0].slice(0, 120)}` });
      else out.push({ ...base, ready: true, reason: `ready (sample turned down: ${r.error.split('\n')[0].slice(0, 100)})` });
    }
  }
  return out;
}

describe('workflow catalogue', () => {
  it('every tool mode is either workflow-ready or not ready for a stated reason, and none crashes', async () => {
    const all = await classify();
    const crashes = all.filter((v) => v.reason.startsWith('crash'));
    expect(crashes.map((v) => `${v.tool}/${v.id}: ${v.reason}`)).toEqual([]);
    const count = (f: (v: Verdict) => boolean) => all.filter(f).length;
    const summary = {
      ready: count((v) => v.ready), notReady: count((v) => !v.ready),
      needsDevice: count((v) => v.reason === 'needs-device'), viewerOnly: count((v) => v.reason === 'viewer-only'),
      backend: count((v) => v.reason.startsWith('ready (needs the engine')),
    };
    // CONTRACT_REPORT=<file>: write every verdict and the counts there (for docs/workflows-contract.md).
    if (process.env.CONTRACT_REPORT) (await import('node:fs')).writeFileSync(process.env.CONTRACT_REPORT, JSON.stringify({ summary, all }, null, 1));
    // Text tools are the core of workflows: most must stay ready.
    expect(summary.ready).toBeGreaterThan(350);
  }, 600_000);

  it('derives input and output kinds', () => {
    expect(inputKind({ id: 'x', name: 'x', run: () => ({ kind: 'code', value: '' }) })).toBe('none');
    expect(inputKind({ id: 'x', name: 'x', inputs: [{ id: 'a', kind: 'code', language: 'json' }], run: () => ({ kind: 'code', value: '' }) })).toBe('json');
    expect(inputKind({ id: 'x', name: 'x', inputs: [{ id: 'a', kind: 'file', multiple: true }], run: () => ({ kind: 'code', value: '' }) })).toBe('files');
    expect(outputKind({ kind: 'table', columns: [], rows: [] })).toBe('table');
    expect(outputKind({ kind: 'kv', hero: true, rows: [{ label: 'n', value: '42' }] })).toBe('number');
  });
});
