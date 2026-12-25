import { execFile, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { shell } from 'electron';

const execFileAsync = promisify(execFile);

export const isWindows = process.platform === 'win32';
export const isLinux = process.platform === 'linux';
export const isMac = process.platform === 'darwin';
export const isWayland = Boolean(process.env.WAYLAND_DISPLAY) || process.env.XDG_SESSION_TYPE === 'wayland';

export const optionalRequire = (name) => {
  try {
    // eslint-disable-next-line global-require, import/no-dynamic-require
    return typeof require === 'function' ? require(name) : null;
  } catch {
    return null;
  }
};

const run = async (cmd, args = []) => {
  try {
    await execFileAsync(cmd, args, { timeout: 5000 });
    return true;
  } catch {
    return false;
  }
};

export const openExternal = async (url) => {
  const target = String(url || '');
  if (!target) return false;
  if (isLinux) {
    if (await run('xdg-open', [target])) return true;
    if (await run('gio', ['open', target])) return true;
  }
  await shell.openExternal(target);
  return true;
};

export const windowOptions = (overrides = {}) => ({
  frame: false,
  backgroundColor: '#0b1020',
  ...overrides,
});

const slugify = (value) => String(value || 'app')
  .toLowerCase()
  .replace(/[^a-z0-9]+/g, '-')
  .replace(/^-+|-+$/g, '') || 'app';

const autostartPath = (appName) => path.join(os.homedir(), '.config', 'autostart', `${slugify(appName)}.desktop`);

export const setAutostart = ({ appName, execPath, enabled }) => {
  const file = autostartPath(appName);
  if (!enabled) {
    try { fs.rmSync(file, { force: true }); } catch { /* ignore */ }
    return { ok: true, enabled: false, path: file };
  }
  const dir = path.dirname(file);
  fs.mkdirSync(dir, { recursive: true });
  const desktop = [
    '[Desktop Entry]',
    'Type=Application',
    `Name=${appName}`,
    `Exec=${execPath}`,
    'X-GNOME-Autostart-enabled=true',
    'NoDisplay=false',
    'Terminal=false',
  ].join('\n') + '\n';
  fs.writeFileSync(file, desktop, 'utf8');
  return { ok: true, enabled: true, path: file };
};

export const getAutostartEnabled = (appName) => {
  try { return fs.existsSync(autostartPath(appName)); } catch { return false; }
};


export const hasCmd = (cmd) => {
  if (!cmd) return false;
  const probe = isWindows ? 'where' : 'which';
  try { execFileSync(probe, [cmd], { stdio: 'ignore' }); return true; } catch { return false; }
};

export const runCmd = (cmd, args = [], opts = {}) => {
  try {
    return execFileSync(cmd, args, { encoding: 'utf8', timeout: opts.timeout ?? 1500, stdio: ['ignore', 'pipe', 'ignore'], ...opts }).trim();
  } catch {
    return '';
  }
};

export const runCmdOk = (cmd, args = [], opts = {}) => {
  try { execFileSync(cmd, args, { encoding: 'utf8', timeout: opts.timeout ?? 1500, stdio: ['ignore', 'pipe', 'ignore'], ...opts }); return true; }
  catch { return false; }
};
