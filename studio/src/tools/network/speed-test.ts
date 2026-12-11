import { defineTool } from '~/core/types';

export default defineTool({
  id: 'speed-test', name: 'Internet Speed Test', category: 'utilities', icon: 'Gauge',
  description: 'Download and upload speed, latency, jitter and latency under load (bufferbloat) from this device, against a test server you choose.',
  keywords: ['speed test', 'internet speed', 'bandwidth', 'broadband', 'wifi speed', 'mbps', 'download speed', 'upload speed', 'latency', 'jitter', 'bufferbloat', 'network'],
  help: {
    summary: 'Measures your connection from this device: latency at idle, then download and upload with several parallel streams, and latency while each runs. The speed is the 90th percentile of one-second windows after a warm-up is discarded, as common speed tests report it.',
    steps: ['Pick a test server (Cloudflare\'s public endpoints by default, or your own) and press Start.', 'Watch the gauge and the graph. The result can be copied as text or saved as a picture, and stays in this browser\'s history (CSV export).'],
    notes: [
      'The test goes straight from this device to the server shown on the screen. Devvy\'s servers never take part, and results stay in this browser.',
      'A test moves a lot of data (hundreds of MB on a fast line): mind metered or mobile data.',
      '"Failed requests" counts small requests that failed or timed out: a rough sign of loss, not a packet-loss measurement.',
      'Inside the Devvy VS Code extension only the default server can be reached; the Devvy Net Perf extension tests any server.',
    ],
  },
  view: () => import('./_SpeedView'),
  savesState: true,
  aliases: [{ id: 'bufferbloat-test', name: 'Bufferbloat test', nameOnly: true, keywords: ['latency under load', 'loaded latency'] }],
});
