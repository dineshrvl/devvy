/**
 * Docker, S3, Cron, Shell and Connections screens mounted in jsdom with the network stubbed:
 * the states they show and what they send. Editors are stubbed; layout is not checked here.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement, type ComponentType } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import axios from 'axios';
import type { ToolViewProps } from '~/core/types';
import { useStore } from '~/state/store';
import { CONNECTION_KEYS, setKeepSecrets, writeConnections } from '@/lib/connections';
import { mergeJobs } from '@/tools/CronManager';
import devops from './devops';

vi.mock('~/core/registry', () => ({ findEntry: () => undefined, getTool: () => undefined, allTools: () => [], allEntries: () => [], searchEntries: () => [], registerTools: () => {} }));
vi.mock('~/workbench/monaco', () => ({ monaco: {} }));
vi.mock('@monaco-editor/react', () => {
  const Stub = (p: { value?: string }) => createElement('textarea', { 'data-testid': 'editor', defaultValue: p.value ?? '' });
  return { default: Stub, Editor: Stub, DiffEditor: Stub, loader: { config: () => {} }, useMonaco: () => null };
});
vi.mock('axios', () => {
  const ax: any = vi.fn();
  for (const m of ['get', 'post', 'put', 'patch', 'delete', 'request']) ax[m] = vi.fn();
  ax.interceptors = { request: { use: vi.fn() }, response: { use: vi.fn() } };
  ax.isAxiosError = () => false;
  ax.isCancel = () => false;
  ax.create = () => ax;
  return { default: ax };
});

const ax = axios as any;
const ok = (data: unknown) => Promise.resolve({ data, status: 200, headers: {} });
const serverError = (detail: string) => Promise.reject({ response: { status: 500, data: { detail } }, message: 'Request failed with status code 500' });
const unreachable = () => Promise.reject({ code: 'ERR_NETWORK', message: 'Network Error' });

let root: Root | null = null;
let host: HTMLElement | null = null;
const wait = (ms = 30) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });

async function mount(id: string, tabId = `t-${id}`) {
  const screen = devops.find((s) => s.id === id)!;
  const View = (await screen.view!()).default as ComponentType<ToolViewProps>;
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => { root!.render(createElement(View, { tabId, fullscreen: false })); });
  await wait();
  return host;
}
const text = () => host!.textContent ?? '';
const button = (label: string) => [...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === label || b.getAttribute('aria-label') === label) as HTMLButtonElement | undefined;
const click = async (el: Element | undefined) => { expect(el).toBeTruthy(); await act(async () => { (el as HTMLElement).click(); }); await wait(); };
const diskText = () => Array.from({ length: localStorage.length }, (_, i) => localStorage.getItem(localStorage.key(i)!)).join('\n');

beforeAll(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  (globalThis as any).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
  Element.prototype.scrollIntoView ??= () => {};
  (Element.prototype as any).hasPointerCapture ??= () => false;
  window.matchMedia ??= ((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} })) as any;
});
beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  setKeepSecrets(false);
  for (const k of Object.values(CONNECTION_KEYS)) writeConnections(k, k === CONNECTION_KEYS.llm ? {} : []);
  localStorage.clear();
  for (const m of ['get', 'post', 'put', 'patch', 'delete']) ax[m].mockImplementation(() => ok({}));
  vi.stubGlobal('fetch', vi.fn(() => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({}) })));
  useStore.setState({ envs: [{ id: 'default', name: 'Default', vars: [{ key: 'aws_secret', value: 'resolved-secret', secret: true }] }], activeEnvId: 'default' });
});
afterEach(async () => {
  if (root) await act(async () => { root!.unmount(); });
  host?.remove();
  root = null; host = null;
  vi.unstubAllGlobals();
});

describe('Docker UI', () => {
  it('says Docker is not running when the daemon cannot be reached', async () => {
    ax.get.mockImplementation(() => serverError("Error while fetching server API version: ('Connection aborted.', FileNotFoundError(2, 'No such file or directory'))"));
    await mount('docker-ui');
    expect(text()).toContain('Docker is not running');
    expect(text()).toContain('Start Docker Desktop');
    expect(text()).toContain('Try again');
  });
  it('says Docker was not found, with how to install it, and asks for no lists (#34)', async () => {
    ax.get.mockImplementation((url: string) => (url === '/api/docker/status'
      ? ok({ available: false, problem: 'missing', detail: 'No docker command on the PATH and no Docker socket on this computer.' })
      : serverError('should not be asked')));
    await mount('docker-ui');
    expect(text()).toContain('Docker not found');
    expect(text()).toContain('Install Docker Desktop');
    expect(host!.querySelector('a[href="https://docs.docker.com/get-docker/"]')).toBeTruthy();
    expect(ax.get.mock.calls.map((c: unknown[]) => c[0])).toEqual(['/api/docker/status']);
    // Installing Docker and choosing Try again shows the lists.
    ax.get.mockImplementation((url: string) => ok(url === '/api/docker/status' ? { available: true } : url.endsWith('/containers') ? { containers: [] } : { images: [] }));
    await click(button('Try again'));
    expect(text()).not.toContain('Docker not found');
    expect(text()).toContain('No containers');
  });
  it('still works with a backend that has no status route', async () => {
    ax.get.mockImplementation((url: string) => (url === '/api/docker/status'
      ? Promise.reject({ response: { status: 404, data: { detail: 'Not Found' } }, message: 'Request failed with status code 404' })
      : ok(url.endsWith('/containers') ? { containers: [{ id: 'abc', name: 'web', image: 'nginx', state: 'running' }] } : { images: [] })));
    await mount('docker-ui');
    expect(text()).toContain('web');
  });
  it('says the backend is not running when nothing answers', async () => {
    ax.get.mockImplementation(unreachable);
    await mount('docker-ui');
    expect(text()).toContain('The Devvy backend is not running');
  });
  it('lists containers and asks before removing one', async () => {
    ax.get.mockImplementation((url: string) => ok(url.endsWith('/containers')
      ? { containers: [{ id: 'abc123def4567890', name: 'web', image: 'nginx:1.27', state: 'running', created: '2025-01-01T00:00:00Z' }, { id: 'ffff00001111', name: 'db', image: 'postgres:16', state: 'exited', created: '2025-01-01T00:00:00Z' }] }
      : url.endsWith('/images') ? { images: [{ id: 'sha256:0123456789abcdef', tags: ['nginx:1.27'], size: 1048576 }] } : { logs: 'line one\nline two' }));
    await mount('docker-ui');
    expect(text()).toContain('web');
    expect(text()).toContain('Running 1');
    expect(text()).toContain('Stopped 1');
    await click([...host!.querySelectorAll('button[aria-label="Remove"]')][0]);
    expect(document.body.textContent).toContain('Remove this container?');
    expect(ax.delete).not.toHaveBeenCalled();
    await click(button('Remove container'));
    expect(ax.delete).toHaveBeenCalledWith('/api/docker/containers/abc123def4567890');
  });
});

describe('S3 Visualizer', () => {
  it('asks for credentials when no profile exists', async () => {
    await mount('s3-visualizer');
    expect(text()).toContain('No S3 credentials yet');
    expect(ax.post).not.toHaveBeenCalled();
  });
  it('lists buckets with the secret taken from a variable, and stores no secret', async () => {
    writeConnections(CONNECTION_KEYS.s3, [{ id: 'p1', name: 'prod', accessKeyId: 'AKIAEXAMPLE', secretAccessKey: '{{aws_secret}}', region: 'eu-west-1', endpoint: '' }]);
    ax.post.mockImplementation((url: string) => ok(url.endsWith('list-buckets') ? { buckets: [{ name: 'assets', creationDate: '2024-01-01T00:00:00Z' }] } : { objects: [{ key: 'a.txt', name: 'a.txt', size: 3, lastModified: '2025-01-01T00:00:00Z', isFolder: false }, { key: 'logs/', name: 'logs', isFolder: true }] }));
    await mount('s3-visualizer');
    expect(ax.post).toHaveBeenCalledWith('/api/s3/list-buckets', { endpoint: null, accessKeyId: 'AKIAEXAMPLE', secretAccessKey: 'resolved-secret', region: 'eu-west-1' });
    expect(text()).toContain('assets');
    await click([...host!.querySelectorAll('button')].find((b) => b.textContent === 'assets'));
    expect(ax.post).toHaveBeenCalledWith('/api/s3/list-objects', expect.objectContaining({ bucket: 'assets', prefix: '', secretAccessKey: 'resolved-secret' }));
    expect(text()).toContain('a.txt');
    expect(text()).toContain('1 folder, 1 object');
    await wait(500);
    // (the app's own store keeps the variable; the tab state and the profile must not hold its value)
    expect(localStorage.getItem('devvy:legacy:t-s3-visualizer')).toContain('"bucket":"assets"');
    expect(localStorage.getItem('devvy:legacy:t-s3-visualizer')! + localStorage.getItem('s3_profiles')!).not.toContain('resolved-secret');
  });
  it('explains rejected credentials', async () => {
    writeConnections(CONNECTION_KEYS.s3, [{ id: 'p1', name: 'prod', accessKeyId: 'AK', secretAccessKey: 'typed-secret', region: 'us-east-1' }]);
    ax.post.mockImplementation(() => serverError('An error occurred (InvalidAccessKeyId) when calling the ListBuckets operation'));
    await mount('s3-visualizer');
    expect(text()).toContain('The credentials were rejected');
    expect(text()).toContain('InvalidAccessKeyId');
    expect(diskText()).not.toContain('typed-secret');
  });
  it('reports an undefined variable instead of sending the request', async () => {
    writeConnections(CONNECTION_KEYS.s3, [{ id: 'p1', name: 'prod', accessKeyId: 'AK', secretAccessKey: '{{nope}}', region: 'us-east-1' }]);
    await mount('s3-visualizer');
    expect(ax.post).not.toHaveBeenCalled();
    expect(text()).toContain('{{nope}}');
  });

  const openBucket = async () => {
    writeConnections(CONNECTION_KEYS.s3, [{ id: 'p1', name: 'prod', accessKeyId: 'AKIAEXAMPLE', secretAccessKey: '{{aws_secret}}', region: 'eu-west-1', endpoint: '' }]);
    ax.post.mockImplementation((url: string) => ok(url.endsWith('list-buckets') ? { buckets: [{ name: 'assets', creationDate: '2024-01-01T00:00:00Z' }] } : url.endsWith('list-objects') ? { objects: [] } : { message: 'File uploaded', key: 'a.txt' }));
    await mount('s3-visualizer', `t-s3-${Math.random()}`);
    await click([...host!.querySelectorAll('button')].find((b) => b.textContent === 'assets'));
  };
  const chooseFile = async () => {
    const input = host!.querySelector('input[type="file"]') as HTMLInputElement;
    Object.defineProperty(input, 'files', { configurable: true, value: [new File(['hello'], 'a.txt', { type: 'text/plain' })] });
    await act(async () => { input.dispatchEvent(new Event('change', { bubbles: true })); });
    await wait(80);
  };
  it('uploads with the credentials in the form body and nothing in the URL', async () => {
    await openBucket();
    await chooseFile();
    const call = ax.post.mock.calls.find((c: any[]) => c[0] === '/api/s3/upload');
    expect(call).toBeTruthy();
    const [url, body, config] = call;
    expect(url).toBe('/api/s3/upload');
    expect(url).not.toContain('?');
    expect(config?.params).toBeUndefined();
    expect(JSON.stringify(config ?? {})).not.toContain('resolved-secret');
    expect(body).toBeInstanceOf(FormData);
    expect(JSON.parse(String(body.get('config')))).toEqual({ endpoint: null, accessKeyId: 'AKIAEXAMPLE', secretAccessKey: 'resolved-secret', region: 'eu-west-1' });
    expect(body.get('bucket')).toBe('assets');
    expect(body.get('prefix')).toBe('');
    expect((body.get('file') as File).name).toBe('a.txt');
    // no S3 request of the session carried anything in a query string
    for (const c of ax.post.mock.calls) { expect(String(c[0])).not.toContain('?'); expect(c[2]?.params).toBeUndefined(); }
    expect(document.body.textContent).not.toContain('credentials in the request URL');
  });
});

describe('S3 Visualizer with an outdated backend', () => {
  it('refuses to upload rather than put the credentials in the URL', async () => {
    // an old backend: its upload route declares the credentials as query parameters
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ paths: { '/api/s3/upload': { post: { parameters: [{ name: 'config', in: 'query' }, { name: 'bucket', in: 'query' }, { name: 'prefix', in: 'query' }] } } } }) })));
    vi.resetModules();
    const fresh = (await import('./devops')).default.find((s) => s.id === 's3-visualizer')!;
    const View = (await fresh.view!()).default as ComponentType<ToolViewProps>;
    const conn = await import('@/lib/connections');
    const store = (await import('~/state/store')).useStore;
    store.setState({ envs: [{ id: 'default', name: 'Default', vars: [{ key: 'aws_secret', value: 'resolved-secret', secret: true }] }], activeEnvId: 'default' });
    conn.writeConnections(conn.CONNECTION_KEYS.s3, [{ id: 'p1', name: 'prod', accessKeyId: 'AKIAEXAMPLE', secretAccessKey: '{{aws_secret}}', region: 'eu-west-1', endpoint: '' }]);
    const ax2 = (await import('axios')).default as any;
    ax2.post.mockImplementation((url: string) => ok(url.endsWith('list-buckets') ? { buckets: [{ name: 'assets', creationDate: '2024-01-01T00:00:00Z' }] } : { objects: [] }));
    host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host);
    await act(async () => { root!.render(createElement(View, { tabId: 't-s3-old', fullscreen: false })); });
    await wait();
    await click([...host!.querySelectorAll('button')].find((b) => b.textContent === 'assets'));
    const input = host!.querySelector('input[type="file"]') as HTMLInputElement;
    Object.defineProperty(input, 'files', { configurable: true, value: [new File(['hello'], 'a.txt')] });
    await act(async () => { input.dispatchEvent(new Event('change', { bubbles: true })); });
    await wait(80);
    expect(ax2.post.mock.calls.filter((c: any[]) => String(c[0]).includes('/s3/upload'))).toEqual([]);
  });
});

describe('Cron Manager', () => {
  it('merges tab jobs with backend jobs', () => {
    const merged = mergeJobs([{ id: 'a', name: 'A', expression: '* * * * *', command: 'x' }, { id: 'local-1', name: 'L', expression: '* * * * *', command: 'y' }],
      [{ id: 'a', name: 'A2', expression: '0 * * * *', command: 'x', enabled: false, description: null }, { id: 'b', name: 'B', expression: '0 0 * * *', command: 'z', enabled: true }]);
    expect(merged.map((j: any) => [j.id, j.name, j.onBackend])).toEqual([['a', 'A2', true], ['local-1', 'L', false], ['b', 'B', true]]);
    expect(merged[0].description).toBe('');
  });
  it('is usable without the backend and says schedules run in the desktop app', async () => {
    ax.get.mockImplementation(unreachable);
    await mount('cron-manager');
    expect(text()).toContain('Schedules run in the desktop app');
    expect(text()).toContain('Backend not running');
    await click(button('New job'));
    expect(text()).toContain('Every 5 minutes');
    expect(text()).toContain('Next runs');
  });
  it('the Cron Manager help describes the real scheduler: saved in SQLite, kept across restarts', () => {
    const t = devops.find((x) => x.id === 'cron-manager')!;
    const text = [t.description, t.help!.summary, ...t.help!.steps!, ...t.help!.notes!].join(' ');
    expect(text).toContain('SQLite');
    expect(text).toContain('survive restarts');
    expect(text).not.toMatch(/memory only|has no scheduler|does not run anything|Nothing is executed/i);
  });
  it('shows jobs the backend holds', async () => {
    ax.get.mockImplementation(() => ok({ jobs: [{ id: 'j1', name: 'Nightly', expression: '0 2 * * *', command: '/opt/backup.sh', enabled: true, description: null }] }));
    await mount('cron-manager');
    expect(text()).toContain('Nightly');
    expect(text()).toContain('At 02:00');
    expect(text()).toContain('Backend connected');
    expect(text()).toContain('does not run them');
  });
  it('lists workflow schedules with their status and runs one now on the engine', async () => {
    const jobs = [
      { id: 'j1', name: 'Nightly', kind: 'command', trigger: 'cron', expression: '0 2 * * *', command: '/opt/backup.sh', enabled: true, description: null, lastStatus: 'done' },
      { id: 'w1', name: 'Weather report', kind: 'workflow', trigger: 'interval', intervalMinutes: 15, expression: '', workflowName: 'Weather', enabled: true, nextRun: '2030-01-01T00:00:00Z', lastStatus: 'failed' },
    ];
    ax.get.mockImplementation((url: string) => ok(
      url.endsWith('/cron/status') ? { executes: true, scheduler: true, pro: true, node: { ok: true }, workflows: true, enabled: 2, total: 2 }
        : url.includes('/runs') ? { runs: [{ id: 'r1', scheduleId: 'w1', status: 'failed', trigger: 'schedule', startedAt: '2026-01-01T00:00:00Z', ms: 1200, error: 'Step get failed' }] }
          : { jobs }));
    ax.post.mockImplementation(() => ok({ id: 'r2', status: 'running' }));
    await mount('cron-manager');
    expect(text()).toContain('Jobs run on this computer');
    expect(text()).toContain('Weather report');
    expect(text()).toContain('Every 15 minutes');
    expect(text()).toContain('Workflow: Weather');
    await click([...document.querySelectorAll('[role="button"]')].find((b) => b.textContent?.includes('Weather report')));
    expect(text()).toContain('Change the schedule, inputs and webhook from the workflow');
    expect(text()).toContain('Step get failed');
    await click([...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Run now'));
    expect(ax.post).toHaveBeenCalledWith('/api/cron/w1/run', {});
    await click(button('Pause'));
    expect(ax.patch).toHaveBeenCalledWith('/api/cron/w1/toggle');
    expect(ax.put).not.toHaveBeenCalled();
  });
});

describe('Shell Script Executor', () => {
  it('warns where scripts run and does not persist secret env values', async () => {
    localStorage.setItem('devvy:legacy:t-shell', JSON.stringify({ tabId: 't-shell', id: 'shell-executor', name: 'Shell', data: { script: 'echo $API_TOKEN', envVars: [{ key: 'API_TOKEN', value: 'plain-old-secret' }, { key: 'STAGE', value: 'dev' }] } }));
    await mount('shell-executor', 't-shell');
    expect(text()).toContain('Scripts run on this machine');
    await wait(400); // the form saves to the tab
    await wait(600); // the Adapter writes the tab (updates made inside one act() only land when it ends)
    const stored = JSON.parse(localStorage.getItem('devvy:legacy:t-shell')!);
    expect(stored.data.envVars).toEqual([{ enabled: true, key: 'API_TOKEN', value: '' }, { enabled: true, key: 'STAGE', value: 'dev' }]);
    expect(diskText()).not.toContain('plain-old-secret');
  });
  it('runs with resolved variables and shows stdout, stderr and the exit code', async () => {
    localStorage.setItem('devvy:legacy:t-shell2', JSON.stringify({ tabId: 't-shell2', id: 'shell-executor', name: 'Shell', data: { script: 'echo {{aws_secret}}', workingDir: '/tmp', envVars: [{ key: 'STAGE', value: 'dev' }] } }));
    ax.post.mockImplementation(() => ok({ output: 'hello\n--- STDERR ---\nwarned', exitCode: 3, executionTime: 0.42 }));
    await mount('shell-executor', 't-shell2');
    await click(button('Run'));
    expect(ax.post).toHaveBeenCalledWith('/api/execute-script', { script: 'echo resolved-secret', workingDir: '/tmp', env: { STAGE: 'dev' }, runId: expect.any(String) }, expect.anything());
    expect(text()).toContain('exit 3');
    expect(text()).toContain('420 ms');
    expect(text()).toContain('hello');
    expect(text()).not.toContain('--- STDERR ---');
  });
  it('Stop ends the running script on the backend, by its run id', async () => {
    localStorage.setItem('devvy:legacy:t-shell4', JSON.stringify({ tabId: 't-shell4', id: 'shell-executor', name: 'Shell', data: { script: 'sleep 100' } }));
    let finish: (v: unknown) => void = () => {};
    ax.post.mockImplementation((url: string) => (url === '/api/execute-script'
      ? new Promise((r) => { finish = r; })
      : ok({ stopped: true })));
    await mount('shell-executor', 't-shell4');
    await click(button('Run'));
    const runId = ax.post.mock.calls[0][1].runId;
    expect(runId).toBeTruthy();
    await click(button('Stop'));
    expect(ax.post).toHaveBeenCalledWith('/api/execute-script/stop', { runId }, expect.anything());
    await act(async () => { finish({ data: { output: 'partial', exitCode: -9, executionTime: 1.2, stopped: true } }); });
    await wait();
    expect(text()).toContain('stopped');
    expect(text()).toContain('The script and the processes it started were ended');
    expect(text()).not.toContain('exit -9');
  });
  it('names undefined {{variables}} and offers the environment that defines them', async () => {
    localStorage.setItem('devvy:legacy:t-shell5', JSON.stringify({ tabId: 't-shell5', id: 'shell-executor', name: 'Shell', data: { script: 'curl {{host}}' } }));
    await mount('shell-executor', 't-shell5');
    // The module registry may have been reset by an earlier test: use the store the screen sees.
    const store = (await import('~/state/store')).useStore;
    await act(async () => { store.setState({ envs: [{ id: 'default', name: 'Default', vars: [] }, { id: 'stage', name: 'Staging', vars: [{ key: 'host', value: 'stage.test' }] }], activeEnvId: 'default' }); });
    await click(button('Run'));
    expect(ax.post).not.toHaveBeenCalled();
    expect(text()).toContain('Not defined in the active environment');
    await click([...document.querySelectorAll('button')].find((b) => b.textContent === 'Switch to Staging'));
    expect(store.getState().activeEnvId).toBe('stage');
  });
  it('asks before running a destructive-looking script', async () => {
    localStorage.setItem('devvy:legacy:t-shell3', JSON.stringify({ tabId: 't-shell3', id: 'shell-executor', name: 'Shell', data: { script: 'rm -rf /' } }));
    await mount('shell-executor', 't-shell3');
    await click(button('Run'));
    expect(document.body.textContent).toContain('Run this script?');
    expect(ax.post).not.toHaveBeenCalled();
    await click(button('Cancel'));
    expect(ax.post).not.toHaveBeenCalled();
  });
});

describe('Connections', () => {
  it('lists every connection type and says where secrets are kept', async () => {
    await mount('devvy-connections');
    for (const name of ['LLM provider', 'Git repositories', 'Kafka', 'Filebeat', 'Vector', 'Data sources', 'Code execution hosts', 'S3 profiles']) expect(text()).toContain(name);
    expect(text()).toContain('stay in memory only');
    expect(text()).toContain('Export without secrets');
  });
});
