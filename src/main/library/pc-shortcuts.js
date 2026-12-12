import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { getConfig, resolveConfigPath } from '../core/config-store.js';
import { calculateGameId } from './rom-titles.js';
import { createPcGame, listPcGames } from './pc-games.js';
import { ensurePcGameArt } from './pc-wallpaper.js';
import { downloadPcWallpaper } from './pc-art-network.js';
import { discoverSteamGames } from './steam-scanner.js';
import { discoverInstalledPcGames } from './pc-game-discovery.js';

const runExecFile = promisify(execFile);
const SCAN_INTERVAL_MS = 60_000;

const AUXILIARY_PATTERN =
  /^(unins\d*|uninstall|setup|install|update|updater|patch|patcher|crashpad|crash|redist|vcredist|dxsetup|directx|bootstrapper|launcher|helper|service|report|readme|license|debug|tools?)/i;
const AUXILIARY_SEGMENTS = [
  'crashpad',
  'redist',
  '__installer',
  'thirdparty',
  'third-party',
  'vcredist',
  'dotnet',
  'uninstall',
];

const isAuxiliary = (value) => {
  const name = path.basename(String(value || ''), path.extname(String(value || '')));
  if (!name || AUXILIARY_PATTERN.test(name)) return true;
  const normalized = String(value || '').toLowerCase();
  return AUXILIARY_SEGMENTS.some((segment) => normalized.includes(segment));
};

const resolveShortcutDirs = () => {
  const config = getConfig();
  const configured = String(config.pcShortcutsDir || '').trim();
  const dirs = new Set();
  const add = (dir) => {
    if (!dir) return;
    try {
      if (fs.statSync(dir).isDirectory()) dirs.add(path.resolve(dir));
    } catch {
      // diretório inacessível/ausente: ignora sem quebrar a varredura
    }
  };

  if (configured) add(path.resolve(resolveConfigPath(configured)));

  // Fontes padrão (Desktop + Start Menu) — só adiciona se existirem.
  const home = os.homedir();
  const appData = process.env.APPDATA || path.join(home, 'AppData', 'Roaming');
  const programData = process.env.ProgramData || 'C:\\ProgramData';
  add(path.join(home, 'Desktop'));
  add(path.join(appData, 'Microsoft', 'Windows', 'Start Menu', 'Programs'));
  add(path.join(programData, 'Microsoft', 'Windows', 'Start Menu', 'Programs'));

  return [...dirs];
};

const readLnkTarget = async (lnkPath) => {
  // Resolve .lnk via WScript.Shell (COM). Sem dependência nativa.
  // Retorna caminho absoluto do alvo ou null.
  const script = [
    "$ErrorActionPreference='SilentlyContinue';",
    "$s = New-Object -ComObject WScript.Shell;",
    `$lnk = $s.CreateShortcut('${String(lnkPath).replace(/'/g, "''")}');`,
    "if ($null -ne $lnk -and $lnk.TargetPath) { Write-Output $lnk.TargetPath }",
  ].join(' ');
  try {
    const { stdout } = await runExecFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script],
      { windowsHide: true, timeout: 8000, maxBuffer: 1024 * 64 },
    );
    const target = String(stdout || '').trim();
    if (!target) return null;
    const resolved = path.resolve(target);
    if (!fs.existsSync(resolved)) return null;
    return resolved;
  } catch {
    return null;
  }
};

const titleFromFile = (filePath) => {
  const base = path.basename(String(filePath || ''), path.extname(String(filePath || '')));
  return base.replace(/[._-]+/g, ' ').replace(/\s+/g, ' ').trim();
};

const isSafeExe = (exePath) => {
  const lower = String(exePath || '').toLowerCase();
  if (!lower.endsWith('.exe')) return false;
  if (isAuxiliary(lower)) return false;
  try {
    const stat = fs.statSync(exePath);
    if (!stat.isFile()) return false;
  } catch {
    return false;
  }
  return true;
};

const normalizeKey = (value) => path.resolve(String(value || '')).toLowerCase();

export const createShortcutScanner = ({ readFileIcon, onAdded, rescanLibrary, sendToRenderer } = {}) => {
  let isScanning = false;
  let timer = null;
  let watchers = [];

  const scan = async () => {
    if (isScanning) return [];
    isScanning = true;
    const added = [];
    try {
      const config = getConfig();
      const autoDetectLaunchers = config.steamAutoDetect !== false;

      const known = new Set(listPcGames().map((g) => normalizeKey(g.exe || g.path || '')));
      const knownIds = new Set(listPcGames().map((g) => g.id));

      const candidates = [];

      // 1) Detecção automática (Steam + Epic/GOG/Ubisoft/EA/Riot/Battle.net + Xbox quando disponível)
      if (autoDetectLaunchers) {
        try {
          const discovered = await discoverInstalledPcGames({ includeSteam: true, includeOtherLaunchers: true });
          for (const g of discovered) {
            if (g?.exe && g?.title) candidates.push({ exe: g.exe, title: g.title, source: g.source || 'auto' });
          }
        } catch (error) {
          console.warn('PC game discovery failed:', error?.message || error);
        }
        // Complemento: scanner Steam dedicado (cobre casos que o discovery principal perder)
        try {
          for (const g of discoverSteamGames()) {
            if (g?.exe && g?.title) candidates.push({ exe: g.exe, title: g.title, source: 'steam' });
          }
        } catch (error) {
          console.warn('Steam scan failed:', error?.message || error);
        }
      }

      // 2) Atalhos .lnk (pasta configurada + Desktop + Start Menu) — fonte explícita/manual
      for (const dir of resolveShortcutDirs()) {
        let entries = [];
        try {
          entries = fs.readdirSync(dir, { withFileTypes: true });
        } catch {
          continue;
        }
        for (const entry of entries) {
          if (!entry.isFile()) continue;
          const lower = entry.name.toLowerCase();
          if (lower.endsWith('.url')) continue;
          let exe = null;
          let title = null;
          const full = path.join(dir, entry.name);
          if (lower.endsWith('.lnk')) {
            try {
              exe = await readLnkTarget(full);
            } catch {
              exe = null;
            }
            title = titleFromFile(entry.name);
          } else if (lower.endsWith('.exe')) {
            exe = full;
            title = titleFromFile(entry.name);
          } else {
            continue;
          }
          if (!exe || !isSafeExe(exe)) continue;
          candidates.push({ exe, title: title || titleFromFile(exe), source: 'shortcut' });
        }
      }

      // 3) Dedup + criação
      const seenExe = new Set();
      for (const cand of candidates) {
        const exe = path.resolve(String(cand.exe || ''));
        if (!exe || !isSafeExe(exe)) continue;
        const key = normalizeKey(exe);
        if (seenExe.has(key) || known.has(key)) continue;
        seenExe.add(key);

        const title = String(cand.title || '').trim() || titleFromFile(exe);
        if (!title) continue;
        const id = calculateGameId(title);
        if (knownIds.has(id)) continue;

        let result;
        try {
          result = await createPcGame(exe, title, readFileIcon);
        } catch (error) {
          console.warn('Auto-import PC game failed:', title, error?.message || error);
          continue;
        }
        if (!result?.ok) continue;
        known.add(key);
        knownIds.add(result.id);

        try {
          await ensurePcGameArt({ id: result.id, exe }, readFileIcon);
        } catch {
          // arte não deve bloquear a importação
        }
        try {
          await downloadPcWallpaper({ id: result.id, title, exe });
        } catch {
          // wallpaper não deve bloquear a importação
        }
        added.push({ id: result.id, title, exe });
      }

      if (added.length) {
        try {
          if (typeof rescanLibrary === 'function') await rescanLibrary();
        } catch {
          // rescan não deve quebrar a varredura
        }
        try {
          if (typeof sendToRenderer === 'function') sendToRenderer('pcgames:discovered', added);
        } catch {
          // notificação não deve quebrar a varredura
        }
        try {
          await onAdded?.(added);
        } catch {
          // callback não deve quebrar a varredura
        }
      }
      return added;
    } finally {
      isScanning = false;
    }
  };

  const start = () => {
    void scan();
    timer = setInterval(() => void scan(), SCAN_INTERVAL_MS);
    const rewatch = () => {
      for (const watcher of watchers) watcher.close();
      watchers = [];
      for (const dir of resolveShortcutDirs()) {
        try {
          const watcher = fs.watch(dir, { persistent: false }, () => void scan());
          watchers.push(watcher);
        } catch {
          // A pasta pode não existir ainda; a varredura periódica cobre isso.
        }
      }
    };
    rewatch();
    return rewatch;
  };

  const stop = () => {
    clearInterval(timer);
    timer = null;
    for (const watcher of watchers) watcher.close();
    watchers = [];
  };

  return { scan, start, stop };
};
