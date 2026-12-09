// No server: Devvy runs this file in its sandboxed worker (no network, no access to the app, a few
// seconds at most). Define `run`; it gets { inputs, options } and returns { outputs } or { error }.
async function run({ inputs, options }) {
  const title = String(inputs.title ?? '');
  if (!title.trim()) return { error: 'Type a title.' };
  const sep = typeof options.separator === 'string' && options.separator ? options.separator : '-';
  let slug = title.normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]+/g, ' ').trim().split(/\s+/).join(sep);
  if (options.lowercase !== false) slug = slug.toLowerCase();
  return { outputs: { slug } };
}
