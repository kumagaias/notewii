// Runs before `npm publish`: tests, a fresh build, then Gitleaks over the git history and
// over exactly the files the package ships. Any finding or failure stops the publish.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

function step(command, args) {
  console.log(`\n> ${command} ${args.join(' ')}`);
  const result = spawnSync(command, args, { stdio: 'inherit', shell: false });
  if (result.error?.code === 'ENOENT') {
    console.error(`${command} is not installed. Install it before publishing.`);
    process.exit(1);
  }
  if (result.status !== 0) process.exit(result.status ?? 1);
}

const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
step(npm, ['test']);
step(npm, ['run', 'build']);
step('gitleaks', ['git', '--redact', '--no-banner', '.']);

// Unpack the exact tarball npm would publish and scan it, so built and ignored files are covered too.
const directory = mkdtempSync(join(tmpdir(), 'notewii-publish-check-'));
try {
  step(npm, ['pack', '--ignore-scripts', '--pack-destination', directory]);
  const tarball = spawnSync('sh', ['-c', 'ls *.tgz'], { cwd: directory, encoding: 'utf8' }).stdout.trim();
  step('tar', ['-xzf', join(directory, tarball), '-C', directory]);
  step('gitleaks', ['dir', '--redact', '--no-banner', join(directory, 'package')]);
} finally {
  rmSync(directory, { recursive: true, force: true });
}
console.log('\nPublish checks passed: tests, build and Gitleaks found nothing.');
