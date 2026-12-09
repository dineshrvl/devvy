const $ = (id) => document.getElementById(id);
const fg = $('fg');
const bg = $('bg');
const sample = $('sample');
const result = $('result');
function applyTheme(t) {
    for (const [k, v] of Object.entries(t.tokens))
        document.documentElement.style.setProperty(`--${k}`, v);
}
async function check() {
    sample.style.color = fg.value;
    sample.style.background = bg.value;
    const devvy = window.devvy;
    if (!devvy) {
        result.textContent = 'Open this tool in Devvy to check the contrast.';
        return;
    }
    const reply = await devvy.run({ inputs: { foreground: fg.value, background: bg.value } });
    if (reply.error) {
        result.textContent = reply.error;
        return;
    }
    result.textContent = String(reply.outputs?.ratio ?? '');
    devvy.output(reply.outputs ?? {});
}
async function start() {
    const devvy = window.devvy;
    if (devvy) {
        applyTheme(await devvy.theme());
        devvy.on('theme', applyTheme);
        const { inputs } = await devvy.getInputs();
        if (/^#[0-9a-f]{6}$/i.test(inputs.foreground ?? ''))
            fg.value = inputs.foreground;
        if (/^#[0-9a-f]{6}$/i.test(inputs.background ?? ''))
            bg.value = inputs.background;
        devvy.on('inputs', (d) => { if (d?.inputs?.foreground)
            fg.value = d.inputs.foreground; if (d?.inputs?.background)
            bg.value = d.inputs.background; void check(); });
    }
    fg.addEventListener('input', () => void check());
    bg.addEventListener('input', () => void check());
    await check();
}
void start();
export {};
