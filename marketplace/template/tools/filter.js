// The body of an async function. It receives `input` (the text), `options` (by id) and `vars`
// (non-secret variables), and returns the output: a string, or any value to show it as JSON.
const word = options.ignoreCase ? String(options.word).toLowerCase() : String(options.word);
return input
  .split('\n')
  .filter((line) => (options.ignoreCase ? line.toLowerCase() : line).includes(word))
  .join('\n');
