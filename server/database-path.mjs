import { chmodSync, constants, copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

function userDatabaseDirectory({ platform, home, dataHome, localAppData }) {
  if (platform === 'darwin') return join(home, 'Library', 'Application Support', 'Notewii Local');
  if (platform === 'win32') return join(localAppData || join(home, 'AppData', 'Local'), 'Notewii Local');
  const xdgHome = dataHome && dataHome.startsWith('/') ? dataHome : join(home, '.local', 'share');
  return join(xdgHome, 'notewii-local');
}

export function prepareDatabasePath({
  projectRoot,
  explicitPath = process.env.NOTEWII_DB_PATH,
  platform = process.platform,
  home = homedir(),
  dataHome = process.env.XDG_DATA_HOME,
  localAppData = process.env.LOCALAPPDATA,
  includeSeed = true,
} = {}) {
  const databasePath = explicitPath
    ? resolve(explicitPath)
    : join(userDatabaseDirectory({ platform, home, dataHome, localAppData }), 'notewii.rl');
  mkdirSync(dirname(databasePath), { recursive: true, mode: 0o700 });

  if (!explicitPath) {
    const seedPath = resolve(projectRoot, 'data', 'notewii.rl');
    if (includeSeed) {
      try {
        copyFileSync(seedPath, databasePath, constants.COPYFILE_EXCL);
      } catch (error) {
        if (error.code !== 'EEXIST') throw error;
      }
    }
    if (platform !== 'win32') {
      chmodSync(dirname(databasePath), 0o700);
      if (existsSync(databasePath)) chmodSync(databasePath, 0o600);
    }
  }

  return databasePath;
}
