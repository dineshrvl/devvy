import { defineTool, type OptionSpec, type RunContext } from '~/core/types';

type Fn = 'runEngine' | 'runCommand' | 'runParse';
const run = (name: Fn) => async (ctx: RunContext) => (await import('./_httpTimingRun'))[name](ctx);

const urls: OptionSpec = { id: 'urls', label: 'URLs (one per line, up to 5 to compare)', kind: 'text', multiline: true, default: 'https://example.com' };
const repeats: OptionSpec = { id: 'repeats', label: 'Runs per URL', kind: 'number', default: 10, min: 1, max: 50 };
const follow: OptionSpec = { id: 'follow', label: 'Follow redirects', kind: 'toggle', default: true };
const http: OptionSpec = { id: 'http', label: 'HTTP version', kind: 'select', default: 'default', choices: [{ value: 'default', label: 'curl\'s default' }, { value: '1.1', label: 'HTTP/1.1' }, { value: '2', label: 'HTTP/2' }, { value: '3', label: 'HTTP/3 (if curl has it)' }] };
const method: OptionSpec = { id: 'method', label: 'Method', kind: 'select', default: 'GET', choices: [{ value: 'GET', label: 'GET' }, { value: 'HEAD', label: 'HEAD' }] };
const PHASES = 'DNS lookup, TCP connect, TLS handshake, time to first byte, content transfer and total';
const STATS = 'min, average, median, 95th percentile, max, standard deviation and jitter (mean |difference| between consecutive runs)';
const SAMPLE = 'time_namelookup=0.012\ntime_connect=0.031\ntime_appconnect=0.072\ntime_pretransfer=0.072\ntime_starttransfer=0.141\ntime_total=0.143\nhttp_code=200\nurl_effective=https://example.com/\n\ntime_namelookup=0.002\ntime_connect=0.024\ntime_appconnect=0.061\ntime_pretransfer=0.061\ntime_starttransfer=0.122\ntime_total=0.125\nhttp_code=200\nurl_effective=https://example.com/';

export default defineTool({
  id: 'http-timing', name: 'HTTP Timing (curl)', category: 'api', icon: 'Timer',
  description: `Time HTTP requests the way curl measures them: ${PHASES}, over many runs, with statistics, jitter and a waterfall.`,
  keywords: ['curl', 'curl -w', 'write-out', 'ttfb', 'time to first byte', 'response time', 'httpstat', 'waterfall', 'jitter', 'dns time', 'tls handshake', 'latency', 'network'],
  help: { summary: `Uses curl's own -w (write-out) variables (time_namelookup, time_connect, time_appconnect, time_pretransfer, time_starttransfer, time_total and more) for ${PHASES}, and works out ${STATS}.` },
  modes: [
    { id: 'http-timing-run', name: 'Time URLs', runsOn: 'backend', description: 'Run curl on this computer against one or more URLs, many times, and compare their timings.',
      help: { summary: 'Runs the curl installed on this computer once per run (a new connection each time), reads its -w output, and shows statistics, a waterfall and every run.',
        notes: ['Runs from this computer through the Devvy engine (desktop app or VS Code), never on the public website.', 'Only http and https URLs. curl is started without a shell and with -q, so a .curlrc cannot change the measurement; proxy settings in the environment apply, as they would to curl.', 'At most 5 URLs and 50 runs each, with a time limit per run.'] },
      keywords: ['curl timing', 'measure url', 'compare urls'],
      options: [urls, repeats, method, follow, http, { id: 'maxTime', label: 'Time limit per run', kind: 'number', default: 30, min: 1, max: 120, unit: 's' }],
      run: run('runEngine') },
    { id: 'curl-timing-command', name: 'Build the curl command', description: 'The curl command that prints every timing, repeated, for Linux, macOS or Windows PowerShell.',
      help: { summary: 'Writes the command to run in a terminal; paste what it prints into "Paste curl output".', notes: ['On Windows use curl.exe: in Windows PowerShell 5.1, curl is another name for Invoke-WebRequest.', 'The %{json} format needs curl 7.70 or later; the line format works with older curl.'] },
      keywords: ['curl format', 'curl-format.txt', 'curl loop'],
      options: [urls, repeats, { id: 'shell', label: 'Shell', kind: 'select', default: 'bash', choices: [{ value: 'bash', label: 'Linux / macOS (bash, zsh)' }, { value: 'powershell', label: 'Windows (PowerShell, curl.exe)' }] },
        { id: 'format', label: 'Output format', kind: 'select', default: 'lines', choices: [{ value: 'lines', label: 'name=value lines (any curl)' }, { value: 'json', label: '%{json} (curl 7.70+)' }] }, method, follow, http],
      run: run('runCommand') },
    { id: 'curl-timing-parser', name: 'Paste curl output', description: 'Statistics, jitter and a waterfall from curl -w output: %{json} objects or name=value lines, many runs and URLs.',
      help: { summary: `Reads curl -w output (from "Build the curl command", %{json}, or a curl-format.txt with labels) and shows ${STATS} for each URL.`, notes: ['A new run starts where a variable name comes again. Failed runs (HTTP code 000) are listed but left out of the statistics.'] },
      keywords: ['curl output parser', 'curl json', 'time_total'],
      inputs: [{ id: 'src', kind: 'code', label: 'curl -w output', sample: SAMPLE }],
      run: run('runParse') },
  ],
});
