import { spawn } from 'node:child_process';
import { chmodSync, copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = fileURLToPath(new URL('../', import.meta.url));
const requestedArgs = process.argv.slice(2);
const unknownArgs = requestedArgs.filter((argument) => argument !== '--demo');

if (unknownArgs.length > 0) {
  console.error(`Unknown dev option: ${unknownArgs.join(' ')}\nUsage: npm run dev [-- --demo]`);
  process.exitCode = 2;
} else {
  const demoMode = requestedArgs.includes('--demo');
  let demoDirectory;

  if (demoMode && process.env.NOTEWII_DB_PATH) {
    console.error('Unset NOTEWII_DB_PATH before using --demo; demo mode always uses a fresh disposable database.');
    process.exitCode = 2;
  } else {
    try {
      const env = {
        ...process.env,
        NOTEWII_DEMO_MODE: demoMode ? '1' : '0',
        VITE_NOTEWII_DEMO_MODE: demoMode ? 'true' : 'false',
      };

      if (demoMode) {
        demoDirectory = mkdtempSync(join(tmpdir(), 'notewii-demo-'));
        const databasePath = join(demoDirectory, 'notewii.rl');
        copyFileSync(join(projectRoot, 'data', 'notewii.rl'), databasePath);
        chmodSync(databasePath, 0o600);
        env.NOTEWII_DB_PATH = databasePath;
        console.log('Starting a fresh demo workspace. Its database will be removed when the dev server stops.');
      } else {
        console.log('Starting your local workspace. New workspaces are empty and persist across restarts.');
      }

      const npmCli = process.env.npm_execpath;
      const command = npmCli ? process.execPath : (process.platform === 'win32' ? 'npm.cmd' : 'npm');
      const args = npmCli ? [npmCli, 'run', 'dev:servers'] : ['run', 'dev:servers'];
      const child = spawn(command, args, {
        cwd: projectRoot,
        env,
        stdio: 'inherit',
        shell: process.platform === 'win32' && !npmCli,
      });

      for (const signal of ['SIGINT', 'SIGTERM']) {
        process.once(signal, () => {
          if (child.exitCode === null && child.signalCode === null) child.kill(signal);
        });
      }

      const outcome = await new Promise((resolve) => {
        child.once('error', (error) => resolve({ error }));
        child.once('exit', (code, signal) => resolve({ code, signal }));
      });

      if (outcome.error) {
        console.error(`Could not start the dev servers: ${outcome.error.message}`);
        process.exitCode = 1;
      } else {
        process.exitCode = outcome.code ?? (outcome.signal === 'SIGINT' ? 130 : 1);
      }
    } catch (error) {
      console.error(`Could not prepare the dev workspace: ${error.message}`);
      process.exitCode = 1;
    } finally {
      if (demoDirectory) rmSync(demoDirectory, { recursive: true, force: true });
    }
  }
}
