// Edition tool: the build puts this file into devvy-tool.json as script.code.
// It receives input (the text), options (by id) and vars (the active environment's variables).
let lines = input.split('\n').map((l) => l.trim()).filter(Boolean);
if (options.dedupe) lines = [...new Set(lines)];
if (options.sort) lines.sort((a, b) => a.localeCompare(b));
return lines.join('\n');
