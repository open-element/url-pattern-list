import {spawnSync} from 'node:child_process';
import {globSync} from 'node:fs';
import {join} from 'node:path';

// Discover suites from source so a missing compiled test also fails the run.
const suites = globSync('**/*_test.ts', {cwd: 'src/test'}).sort();
if (suites.length === 0) {
  throw new Error('No *_test.ts suites found in src/test');
}
const files = suites.map((suite) =>
  join('test', suite.replace(/\.ts$/, '.js')),
);
const result = spawnSync(
  process.execPath,
  ['--enable-source-maps', '--test', '--test-reporter=spec', ...files],
  {stdio: 'inherit'},
);
if (result.error) {
  throw result.error;
}
process.exitCode = result.status ?? 1;
