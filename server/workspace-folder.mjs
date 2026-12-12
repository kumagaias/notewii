import { execFile } from 'node:child_process';
import { realpathSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, join, relative, sep } from 'node:path';

// The folder a workspace page points to. The agent can read and change files in it, so only the
// person picks one (typed, or in the system's folder dialog), and places that hold everything
// they own, settings, credentials or Notewii's own database are refused.

const DIALOG_TIMEOUT_MS = 5 * 60_000;

const contains = (parent, child) => { const path = relative(parent, child); return path === '' || (path !== '..' && !path.startsWith(`..${sep}`) && !isAbsolute(path)); };

/** The real path of a usable folder; throws a TypeError that says what to change. */
export function checkFolder(input, { home = homedir(), dataDirectory = null } = {}) {
  if (typeof input !== 'string' || !input.trim() || input.length > 1024 || input.includes('\0')) throw new TypeError('Give the absolute path of a folder.');
  const typed = input.trim();
  const expanded = typed === '~' || typed.startsWith('~/') ? join(home, typed.slice(1)) : typed;
  if (!isAbsolute(expanded)) throw new TypeError('Give the absolute path of a folder, such as /Users/you/project.');
  let folder;
  try {
    folder = realpathSync.native(expanded);
    if (!statSync(folder).isDirectory()) throw new Error('not a folder');
  } catch {
    throw new TypeError('No folder was found at this path.');
  }
  const realHome = realpathSync.native(home);
  if (contains(folder, realHome)) throw new TypeError('This folder holds your whole home folder. Choose a project folder inside it.');
  const inHome = contains(realHome, folder) ? relative(realHome, folder) : '';
  if (inHome.startsWith('.') || inHome.split(sep)[0] === 'Library') throw new TypeError('This folder holds settings or credentials. Choose a project folder.');
  if (dataDirectory) {
    const data = realpathSync.native(dataDirectory);
    if (contains(folder, data) || contains(data, folder)) throw new TypeError("This folder holds Notewii's own data. Choose a project folder.");
  }
  return folder;
}

/** Show the system's folder dialog. Resolves to a path, or null when the person cancels. Fixed command, no shell. */
export function chooseFolder({ platform = process.platform, execFileImpl = execFile } = {}) {
  const dialogs = {
    darwin: ['osascript', ['-e', 'tell me to activate', '-e', 'POSIX path of (choose folder with prompt "Choose a workspace folder for Notewii")']],
    linux: ['zenity', ['--file-selection', '--directory', '--title=Choose a workspace folder for Notewii']],
  };
  const unavailable = () => Object.assign(new Error('The folder dialog is not available here. Type the path instead.'), { status: 409 });
  if (!dialogs[platform]) return Promise.reject(unavailable());
  const [command, args] = dialogs[platform];
  return new Promise((resolve, reject) => {
    execFileImpl(command, args, { timeout: DIALOG_TIMEOUT_MS }, (error, stdout) => {
      if (!error) resolve(stdout.trim() || null);
      else if (error.code === 1) resolve(null);
      else reject(unavailable());
    });
  });
}
