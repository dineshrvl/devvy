/** Messages between the extension host and the Net Perf webview. */
import type { CurlRun } from '../../studio/src/tools/network/_curlTiming';
import type { Progress, SpeedResult } from '../../studio/src/tools/network/_speed';

export type View = 'speed' | 'timing';

export type ToWebview =
  | { type: 'init'; view: View; server: string; history: SpeedResult[]; repeats: number; urls?: string[]; autoRun?: View }
  | { type: 'show'; view: View; urls?: string[]; autoRun?: View }
  | { type: 'speed:progress'; p: Progress }
  | { type: 'speed:done'; result: SpeedResult; history: SpeedResult[] }
  | { type: 'speed:error'; message: string }
  | { type: 'timing:progress'; done: number; total: number }
  | { type: 'timing:done'; runs: CurlRun[]; engine: string }
  | { type: 'timing:error'; message: string }
  | { type: 'history'; history: SpeedResult[] };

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
  | { type: 'settings' };
