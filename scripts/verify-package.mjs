import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
assert.equal(pkg.name, '@tacklekey/ai-sdk-provider');
assert.equal(pkg.version, '0.1.0');
assert.equal(pkg.private, undefined);
assert.equal(pkg.publishConfig.access, 'public');
assert.equal(pkg.repository.url, 'git+https://github.com/edward-creates/tacklekey-ai-sdk-provider.git');

const temp = await mkdtemp(join(tmpdir(), 'tacklekey-ai-sdk-pack-'));
try {
  const pack = spawnSync('npm', ['pack', '--json', '--pack-destination', temp], {
    cwd: new URL('../', import.meta.url), encoding: 'utf8', stdio: 'pipe',
  });
  if (pack.status !== 0) throw new Error(pack.stderr || pack.stdout);
  const [artifact] = JSON.parse(pack.stdout);
  const names = artifact.files.map(file => file.path).sort();
  for (const required of ['LICENSE', 'NOTICE.md', 'README.md', '.env.example', 'dist/index.js', 'dist/index.d.ts']) {
    assert.ok(names.includes(required), `missing packed file: ${required}`);
  }
  assert.ok(names.every(name => !name.startsWith('.github/') && !name.startsWith('tests/')));
  process.stdout.write(JSON.stringify({ name: artifact.name, version: artifact.version, files: names.length }) + '\n');
} finally {
  await rm(temp, { recursive: true, force: true });
}
