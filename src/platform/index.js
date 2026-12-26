import { execFile, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { promisify } from 'node:util';
import { shell } from 'electron';

const execFileAsync = promisify(execFile);
const require = createRequire(import.meta.url);

export const isWindows = process.platform === 'win32';
export const isLinux = process.platform === 'linux';
export const isMac = process.platform === 'darwin';

export const isWayland = () =>
  Boolean(process.env.WAYLAND_DISPLAY) || process.env.XDG_SESSION_TYPE === 'wayland';

export const optionalRequire = (name) => {
  try {
    return require(name);
  } catch {
    return null;
  }
};

const run = async (cmd, args = [], timeout = 5000) => {
  try {
    await execFileAsync(cmd, args, { timeout });
    return true;
  } catch {
    return false;
  }
};

const isSafeExternalUrl = (value) => {
  try {
    const url = new URL(String(value || ''));
    return ['http:', 'https:', 'mailto:'].includes(url.protocol);
  } catch {
    return false;
  }
};

export const openExternal = async (url) => {
  const target = String(url || '').trim();
  if (!target || !isSafeExternalUrl(target)) return false;

  if (isLinux) {
    // Prefer native openers; shell.openExternal can fail on some distros/sandboxes.
    if (await run('xdg-open', [target])) return true;
    if (await run('gio', ['open', target])) return true;
    if (await run('kde-open5', [target])) return true;
    if (await run('kde-open', [target])) return true;
  }

  try {
    await shell.openExternal(target);
    return true;
  } catch {
    return false;
  }
};

export const windowOptions = (overrides = {}) => ({
  frame: false,
  backgroundColor: '#0b1020',
  ...overrides,
});

const slugify = (value) =>
  String(value || 'app')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'app';

const escapeDesktopExec = (value) => String(value || '').replace(/(["`$\\])/g, '\\$1');

const resolveAutostartDir = () => {
  const configHome = process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config');
  return path.join(configHome, 'autostart');
};

const autostartPath = (appName) => path.join(resolveAutostartDir(), `${slugify(appName)}.desktop`);

const resolveLinuxExecPath = (execPath) => {
  // AppImage path changes per mount/run; keep autostart pointing to the real AppImage.
  if (process.env.APPIMAGE && fs.existsSync(process.env.APPIMAGE)) return process.env.APPIMAGE;
  return execPath;
};

export const setAutostart = ({ appName, execPath, enabled }) => {
  const file = autostartPath(appName);

  if (!enabled) {
    try {
      fs.rmSync(file, { force: true });
    } catch {
      /* ignore */
    }
    return { ok: true, enabled: false, path: file };
  }

  const targetExec = resolveLinuxExecPath(execPath);
  if (!targetExec) return { ok: false, enabled: false, path: file, error: 'Exec path ausente.' };

  const dir = path.dirname(file);
  fs.mkdirSync(dir, { recursive: true });

  const desktop = [
    '[Desktop Entry]',
    'Type=Application',
    'Version=1.0',
    `Name=${String(appName || 'App')}`,
    `Comment=Iniciar ${String(appName || 'App')} automaticamente`,
    `Exec="${escapeDesktopExec(targetExec)}"`,
    `TryExec=${targetExec}`,
    'X-GNOME-Autostart-enabled=true',
    'StartupNotify=false',
    'NoDisplay=false',
    'Terminal=false',
    'Categories=Game;Utility;',
  ].join('\n') + '\n';

  fs.writeFileSync(file, desktop, { encoding: 'utf8', mode: 0o644 });
  return { ok: true, enabled: true, path: file };
};

export const getAutostartEnabled = (appName) => {
  try {
    return fs.existsSync(autostartPath(appName));
  } catch {
    return false;
  }
};

export const hasCmd = (cmd) => {
  if (!cmd) return false;
  const probe = isWindows ? 'where' : 'which';
  try {
    execFileSync(probe, [cmd], { stdio: 'ignore', timeout: 1200 });
    return true;
  } catch {
    if (isWindows) return false;
  }

  // Fallback for minimal Linux environments without `which`.
  try {
    execFileSync('sh', ['-lc', `command -v ${String(cmd).replace(/[^a-zA-Z0-9._-]/g, '')}`], {
      stdio: 'ignore',
      timeout: 1200,
    });
    return true;
  } catch {
    return false;
  }
};

export const runCmd = (cmd, args = [], opts = {}) => {
  try {
    return execFileSync(cmd, args, {
      encoding: 'utf8',
      timeout: opts.timeout ?? 1500,
      stdio: ['ignore', 'pipe', 'ignore'],
      ...opts,
    }).trim();
  } catch {
    return '';
  }
};

export const runCmdOk = (cmd, args = [], opts = {}) => {
  try {
    execFileSync(cmd, args, {
      encoding: 'utf8',
      timeout: opts.timeout ?? 1500,
      stdio: ['ignore', 'pipe', 'ignore'],
      ...opts,
    });
    return true;
  } catch {
    return false;
  }
};

/**
 * Workarounds para a "tela roxa"/tela preta no Linux (Chromium/Electron).
 * Deve ser chamado antes de app.whenReady().
 */
export const applyLinuxGpuFixes = (app) => {
  if (!isLinux || !app?.commandLine) return { applied: false, reason: 'not-linux' };

  const disableGpu = process.env.NEBULA_DISABLE_GPU === '1';
  const disableCompositing = process.env.NEBULA_DISABLE_GPU_COMPOSITING === '1';
  const forceX11 = process.env.NEBULA_FORCE_X11 === '1';

  // Evita crash do processo GPU/sandbox em alguns drivers Mesa/NVIDIA/VM.
  app.commandLine.appendSwitch('disable-gpu-sandbox');
  app.commandLine.appendSwitch('disable-dev-shm-usage');

  // Em alguns AppImages/distros o sandbox do Chromium falha e pode resultar em tela roxa/preta.
  // Use somente se necessário: NEBULA_NO_SANDBOX=1
  if (process.env.NEBULA_NO_SANDBOX === '1') {
    app.commandLine.appendSwitch('no-sandbox');
  }

  // Compositor/VA-API quebrado gera tela roxa/preta em alguns ambientes.
  if (disableCompositing || process.env.NEBULA_SAFE_MODE === '1') {
    app.commandLine.appendSwitch('disable-gpu-compositing');
  }

  // Fallback extremo: desabilita aceleração de hardware completamente.
  if (disableGpu || process.env.NEBULA_SAFE_MODE === '1') {
    app.disableHardwareAcceleration?.();
  }

  // Sessões Wayland com drivers problemáticos podem travar na inicialização.
  if (forceX11 && isWayland()) {
    app.commandLine.appendSwitch('ozone-platform', 'x11');
  }

  return {
    applied: true,
    wayland: isWayland(),
    disableGpu,
    disableCompositing,
    forceX11,
  };
};
