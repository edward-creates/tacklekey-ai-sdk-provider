import { rm } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';

await rm(new URL('../dist/', import.meta.url), { recursive: true, force: true });
const tsc = spawnSync('tsc', ['-p', 'tsconfig.build.json'], {
  cwd: new URL('../', import.meta.url),
  encoding: 'utf8',
  stdio: 'inherit',
});
if (tsc.error) throw tsc.error;
if (tsc.status !== 0) process.exit(tsc.status ?? 1);
