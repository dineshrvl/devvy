/** Entry point of runner.mjs (npm run build:runner). See cli.ts. */
import { main } from './cli';

main(process.argv.slice(2)).then(
  (code) => { process.exitCode = code; },
  (e) => { process.stderr.write(`${(e as Error)?.stack ?? e}\n`); process.exitCode = 1; },
);
