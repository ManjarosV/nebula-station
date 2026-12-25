import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { getConfig, resolveConfigPath } from '../core/config-store.js';
import { calculateGameId } from './rom-titles.js';
import { discoverSteamGames } from './steam-scanner.js';
import { discoverInstalledPcGames } from './pc-game-discovery.js';
import { createPcGame, listPcGames } from './pc-games.js';
import { isWindows as IS_WINDOWS } from '../../platform/index.js';

const runExecFile = promisify(execFile);
const SCAN_INTERVAL_MS = 60_000;

const AUXILIARY_PATTERN = /^(unins\d*|uninstall|setup|install|update|updater|patch|patcher|crashpad|crash|redist|vcredist|dxsetup|directx|bootstrapper|launcher|helper|service|report|readme|license|debug|tools?)/i;
const AUXILIARY_SEGMENTS = ['crashpad','redist','__installer','installer','installers','redistributable','vcredist','directx','tools','support','easyanticheat','battleye'];
const SUPPORTED_EXECUTABLE_EXTENSIONS = new Set(['.exe', '.bat', '.cmd', '.com', '.msi', '.lnk', '.url']);

const toWindowsPath = (filePath) => filePath.replace(/\//g, '\\');
const quotePowerShellLiteral = (value) => `'${String(value).replace(/'/g, "''")}'`;

const runPowerShell = async (script) => {
  if (!IS_WINDOWS) return '';
  const { stdout } = await runExecFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true, timeout: 10000, maxBuffer: 512 * 1024 });
  return String(stdout || '').trim();
};

const parseUrlShortcut = (content) => {
  for (const line of content.split(/\r?\n/)) {
    const m = line.match(/^URL=(.+)$/i);
    if (m) return m[1].trim();
  }
  return '';
};

const parseDesktopFile = (content) => {
  const lines = content.split(/\r?\n/);
  let inDesktopEntry = false;
  let type = '';
  let name = '';
  let exec = '';
  let icon = '';
  let hidden = false;
  let noDisplay = false;
  let categories = '';
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    if (trimmed.startsWith('[')) { inDesktopEntry = trimmed.toLowerCase() === '[desktop entry]'; continue; }
    if (!inDesktopEntry) continue;
    const idx = trimmed.indexOf('=');
    if (idx === -1) continue;
    const key = trimmed.slice(0, idx).trim().toLowerCase();
    const value = trimmed.slice(idx + 1).trim();
    if (key === 'type') type = value;
    else if (key === 'name' && !name) name = value;
    else if (key === 'exec') exec = value;
    else if (key === 'icon') icon = value;
    else if (key === 'hidden') hidden = value.toLowerCase() === 'true';
    else if (key === 'nodisplay') noDisplay = value.toLowerCase() === 'true';
    else if (key === 'categories') categories = value;
  }
  if (type && type.toLowerCase() !== 'application') return null;
  if (hidden || noDisplay) return null;
  // strip field codes like %f %U etc
  const cleanedExec = exec.replace(/\s%[fFuUdDnNickvm]/g, '').trim();
  if (!cleanedExec) return null;
  const isGame = /game/i.test(categories);
  return { name, exec: cleanedExec, icon, isGame };
};

const isAuxiliaryExe = (target) => {
  if (isUriTarget(target)) return false;
  const base = path.basename(target, path.extname(target)).toLowerCase();
  if (AUXILIARY_PATTERN.test(base)) return true;
  return target.split(/[\\/]+/).some((segment) => AUXILIARY_SEGMENTS.includes(segment.toLowerCase()));
};

const isUriTarget = (value) => /^[a-z][a-z0-9+.-]*:\/\//i.test(String(value || '').trim());

const readShortcutTarget = async (shortcutPath) => {
  const ext = path.extname(shortcutPath).toLowerCase();
  if (ext === '.url') {
    try { return parseUrlShortcut(fs.readFileSync(shortcutPath, 'utf8')); } catch { return ''; }
  }
  if (ext === '.desktop') {
    try {
      const parsed = parseDesktopFile(fs.readFileSync(shortcutPath, 'utf8'));
      return parsed?.exec || '';
    } catch { return ''; }
  }
  if (ext !== '.lnk' || !IS_WINDOWS) return '';
  try {
    const script = [
      "$ErrorActionPreference = 'SilentlyContinue'",
      `$s = (New-Object -ComObject WScript.Shell).CreateShortcut(${quotePowerShellLiteral(toWindowsPath(shortcutPath))})`,
      '$s.TargetPath',
    ].join('; ');
    return await runPowerShell(script);
  } catch { return ''; }
};

const readDesktopName = async (shortcutPath) => {
  const ext = path.extname(shortcutPath).toLowerCase();
  if (ext === '.desktop') {
    try { return parseDesktopFile(fs.readFileSync(shortcutPath, 'utf8'))?.name || ''; } catch { return ''; }
  }
  return '';
};

const collectShortcutFiles = (dir) => {
  const output = [];
  const stack = [dir];
  const allowed = new Set(IS_WINDOWS ? ['.lnk', '.url'] : ['.desktop']);
  while (stack.length > 0) {
    const current = stack.pop();
    let entries = [];
    try { entries = fs.readdirSync(current, { withFileTypes: true }); } catch { continue; }
    for (const entry of entries) {
      const fullPath = path.join(current, entry.name);
      if (entry.isDirectory()) { stack.push(fullPath); continue; }
      if (allowed.has(path.extname(entry.name).toLowerCase())) output.push(fullPath);
    }
  }
  return output;
};

const listLinuxDesktopDirs = () => {
  const home = os.homedir();
  const dirs = [
    path.join(home, '.local', 'share', 'applications'),
    path.join(home, '.local', 'share', 'flatpak', 'exports', 'share', 'applications'),
    '/usr/share/applications',
    '/usr/local/share/applications',
    '/var/lib/flatpak/exports/share/applications',
    '/var/lib/snapd/desktop/applications',
  ];
  // also include user desktop
  const desktop = path.join(home, 'Desktop');
  dirs.push(desktop);
  return [...new Set(dirs)].filter((dir) => {
    try { return fs.statSync(dir).isDirectory(); } catch { return false; }
  });
};

const listWindowsShortcutDirs = () => {
  const dirs = [
    path.join(os.homedir(), 'Desktop'),
    path.join(process.env.APPDATA || '', 'Microsoft', 'Windows', 'Start Menu', 'Programs'),
    path.join(process.env.ProgramData || 'C:\\ProgramData', 'Microsoft', 'Windows', 'Start Menu', 'Programs'),
  ];
  const config = getConfig();
  for (const extra of config.shortcutFolders || []) {
    const resolved = resolveConfigPath(extra);
    if (resolved) dirs.push(resolved);
  }
  return [...new Set(dirs.filter(Boolean))].filter((dir) => {
    try { return fs.statSync(dir).isDirectory(); } catch { return false; }
  });
};

const resolveShortcutDirs = () => (IS_WINDOWS ? listWindowsShortcutDirs() : listLinuxDesktopDirs());

const isSteamLike = (target) => /^(steam|heroic|lutris|bottles):\/\//i.test(String(target || '').trim()) || /steam\.exe$/i.test(String(target || ''));

export const createShortcutScanner = ({ createPcGame: createPcGameArg, readFileIcon, rescanLibrary }) => {
  const createPcGameFn = createPcGameArg || createPcGame;
  let timer = null;
  let watchers = [];
  let scanning = false;
  let pending = false;

  const scan = async () => {
    if (scanning) { pending = true; return; }
    scanning = true;
    pending = false;
    let changed = false;
    try {
      const existing = new Set(listPcGamesAsTargets());

      // 1) Shortcut/desktop files
      if (IS_WINDOWS) {
        for (const dir of resolveShortcutDirs()) {
          for (const shortcutPath of collectShortcutFiles(dir)) {
            const resolved = await readShortcutTarget(shortcutPath);
            if (!resolved) continue;
            if (!isUriTarget(resolved)) {
              const ext = path.extname(String(resolved)).toLowerCase();
              if (ext && !SUPPORTED_EXECUTABLE_EXTENSIONS.has(ext)) continue;
            }
            if (isAuxiliaryExe(resolved)) continue;
            const key = String(resolved).toLowerCase();
            if (existing.has(key)) continue;
            const desktopName = await readDesktopName(shortcutPath);
            const title = desktopName || path.basename(shortcutPath, path.extname(shortcutPath)).replace(/\.lnk$/i, '').replace(/\.url$/i, '');
            const result = await createPcGameFn(resolved, title, readFileIcon);
            if (result?.ok) { existing.add(key); changed = true; }
          }
        }
      } else {
        for (const dir of resolveShortcutDirs()) {
          for (const shortcutPath of collectShortcutFiles(dir)) {
            let parsed = null;
            try { parsed = parseDesktopFile(fs.readFileSync(shortcutPath, 'utf8')); } catch { parsed = null; }
            const target = parsed?.exec || '';
            const iconPath = parsed?.icon || '';
            if (!target || isAuxiliaryExe(target)) continue;
            if (!isUriTarget(target) && !fs.existsSync(target)) continue;
            const key = String(target).toLowerCase();
            if (existing.has(key)) continue;
            const title = parsed?.name || path.basename(shortcutPath, path.extname(shortcutPath));
            const result = await createPcGameFn(target, title, readFileIcon, undefined, { iconPath, source: 'linux-desktop' });
            if (result?.ok) { existing.add(key); changed = true; }
          }
        }
      }

      // 2) Steam libraries (best-effort)
      try {
        for (const g of discoverSteamGames()) {
          const target = g.exe;
          if (!target) continue;
          const key = String(target).toLowerCase();
          if (existing.has(key)) continue;
          if (!isUriTarget(target) && !fs.existsSync(target)) continue;
          const result = await createPcGameFn(target, g.title || path.basename(target), readFileIcon, undefined, { iconPath: g.iconPath || '', source: g.source || 'steam' });
          if (result?.ok) { existing.add(key); changed = true; }
        }
      } catch (e) { console.error('Steam scan failed', e); }

      // 3) Broader installed games discovery (Windows registry / Linux common dirs)
      try {
        const discovered = discoverInstalledPcGames({ maxDepth: 3, maxRoots: 12 });
        for (const g of discovered.games || []) {
          const target = g.exe;
          if (!target || isAuxiliaryExe(target)) continue;
          const key = String(target).toLowerCase();
          if (existing.has(key)) continue;
          if (!isUriTarget(target) && !fs.existsSync(target)) continue;
          const result = await createPcGameFn(target, g.title || path.basename(target, path.extname(target)), readFileIcon, undefined, { iconPath: g.iconPath || '', source: g.source || '' });
          if (result?.ok) { existing.add(key); changed = true; }
        }
        for (const w of discovered.warnings || []) console.warn('pc-game-discovery:', w);
      } catch (e) { console.error('PC game discovery failed', e); }
    } catch (err) {
      console.error('Shortcut scan failed', err);
    } finally {
      scanning = false;
      if (changed) {
        try { await rescanLibrary(); } catch (e) { console.error('Rescan after shortcut scan failed', e); }
      }
      if (pending) void scan();
    }
  };

  const start = () => {
    if (timer) return;
    void scan();
    timer = setInterval(() => { void scan(); }, SCAN_INTERVAL_MS);
    // watch dirs (best-effort)
    for (const dir of resolveShortcutDirs()) {
      try { watchers.push(fs.watch(dir, { persistent: false }, () => { void scan(); })); } catch { /* ignore */ }
    }
  };

  const stop = () => {
    clearInterval(timer); timer = null;
    for (const w of watchers) { try { w.close(); } catch {} }
    watchers = [];
  };

  return { scan, start, stop };
};

function listPcGamesAsTargets() {
  try {
    return listPcGames()
      .map((g) => {
        const exe = g?.exe;
        if (!exe) return null;
        if (isUriTarget(exe)) return String(exe).toLowerCase();
        const resolved = resolveConfigPath(exe);
        return resolved ? resolved.toLowerCase() : String(exe).toLowerCase();
      })
      .filter(Boolean);
  } catch {
    return [];
  }
}
