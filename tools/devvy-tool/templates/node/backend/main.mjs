import devvy from './devvy.mjs';

devvy.tool(async (inputs, options) => {
  const text = inputs.text;
  if (typeof text !== 'string') throw new Error("The input 'text' is required.");
  const words = (text.match(/\S+/g) ?? []).length;
  const speed = Number(options.wpm) > 0 ? Number(options.wpm) : 200;
  return {
    stats: {
      words,
      lines: text === '' ? 0 : text.split(/\r\n|\r|\n/).length,
      characters: [...text].length,
      readingSeconds: Math.round((words / speed) * 60),
    },
  };
});
