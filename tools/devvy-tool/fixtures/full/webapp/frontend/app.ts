// The page's code, vanilla TypeScript. Build it with `npx tsc -p frontend` (writes app.js; the built
// file is committed so the template works without a build step).
//
// Inside Devvy the page gets `window.devvy`, the bridge API (docs/guide/onboard-a-tool.md):
//   devvy.getInputs()          -> { inputs, options }   the values from the tool's input panel
//   devvy.run({ inputs, ... }) -> { outputs } | { error } runs the tool's backend through Devvy
//   devvy.output(outputs)      shows outputs in Devvy's output panel (Copy, Download)
//   devvy.theme()              -> { mode, tokens }      Devvy's colours, to match its look
//   devvy.on(event, callback)  'inputs' | 'theme' | 'progress'
interface Reply { outputs?: Record<string, unknown>; error?: string }
interface Theme { mode: 'dark' | 'light'; tokens: Record<string, string> }
interface Bridge {
  getInputs(): Promise<{ inputs: Record<string, string>; options: Record<string, unknown> }>;
  run(req: { inputs: Record<string, string>; options?: Record<string, unknown> }): Promise<Reply>;
  output(outputs: Record<string, unknown>): void;
  theme(): Promise<Theme>;
  on(event: 'inputs' | 'theme' | 'progress', cb: (data: any) => void): void;
}
declare global { interface Window { devvy?: Bridge } }

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const fg = $<HTMLInputElement>('fg');
const bg = $<HTMLInputElement>('bg');
const sample = $<HTMLParagraphElement>('sample');
const result = $<HTMLParagraphElement>('result');

function applyTheme(t: Theme) {
  for (const [k, v] of Object.entries(t.tokens)) document.documentElement.style.setProperty(`--${k}`, v);
}

async function check() {
  sample.style.color = fg.value;
  sample.style.background = bg.value;
  const devvy = window.devvy;
  if (!devvy) { result.textContent = 'Open this tool in Devvy to check the contrast.'; return; }
  const reply = await devvy.run({ inputs: { foreground: fg.value, background: bg.value } });
  if (reply.error) { result.textContent = reply.error; return; }
  result.textContent = String(reply.outputs?.ratio ?? '');
  devvy.output(reply.outputs ?? {});
}

async function start() {
  const devvy = window.devvy;
  if (devvy) {
    applyTheme(await devvy.theme());
    devvy.on('theme', applyTheme);
    const { inputs } = await devvy.getInputs();
    if (/^#[0-9a-f]{6}$/i.test(inputs.foreground ?? '')) fg.value = inputs.foreground;
    if (/^#[0-9a-f]{6}$/i.test(inputs.background ?? '')) bg.value = inputs.background;
    devvy.on('inputs', (d) => { if (d?.inputs?.foreground) fg.value = d.inputs.foreground; if (d?.inputs?.background) bg.value = d.inputs.background; void check(); });
  }
  fg.addEventListener('input', () => void check());
  bg.addEventListener('input', () => void check());
  await check();
}

void start();
export {};
