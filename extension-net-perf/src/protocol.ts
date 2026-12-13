/** Messages between the extension host and the network panel's webview. */
import type { CurlRun } from '../../studio/src/tools/network/_curlTiming';
import type { Progress, SpeedResult } from '../../studio/src/tools/network/_speed';

export type View = 'speed' | 'timing' | 'dns' | 'tcp' | 'tls' | 'ws' | 'grpc' | 'throughput';
export type NetTool = Exclude<View, 'speed' | 'timing'>;

export type ToWebview =
  | { type: 'init'; view: View; server: string; history: SpeedResult[]; repeats: number; urls?: string[]; autoRun?: View }
  | { type: 'show'; view: View; urls?: string[]; autoRun?: View }
  | { type: 'speed:progress'; p: Progress }
  | { type: 'speed:done'; result: SpeedResult; history: SpeedResult[] }
  | { type: 'speed:error'; message: string }
  | { type: 'timing:progress'; done: number; total: number }
  | { type: 'timing:done'; runs: CurlRun[]; engine: string }
  | { type: 'timing:error'; message: string }
  | { type: 'history'; history: SpeedResult[] }
  | { type: 'net:progress'; tool: NetTool; done: number; total: number; text?: string }
  | { type: 'net:done'; tool: NetTool; result: unknown }
  | { type: 'net:error'; tool: NetTool; message: string }
  | { type: 'net:defaults'; dohResolvers: string[]; k6?: string };

export type FromWebview =
  | { type: 'ready' }
  | { type: 'speed:start' }
  | { type: 'speed:stop' }
  | { type: 'timing:run'; urls: string[]; repeats: number }
  | { type: 'timing:stop' }
  | { type: 'copy'; text: string }
  | { type: 'savePng'; dataUrl: string; name: string }
  | { type: 'saveText'; text: string; name: string }
  | { type: 'clearHistory' }
  | { type: 'settings' }
  | { type: 'net:run'; tool: NetTool; params: Record<string, unknown> }
  | { type: 'net:stop'; tool: NetTool }
  | { type: 'loadTest'; url: string };
