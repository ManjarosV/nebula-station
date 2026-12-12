import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { discoverSteamGames } from './steam-scanner.js';

const EXE_BLOCK =
  /(unins\d*|uninstall|setup|install|update|updater|patch|patcher|crashpad|crashhandler|unitycrashhandler64?|crashreport|redist|vcredist|dxsetup|directx|bootstrapper|helper|service|reporter|overlay|webhelper|cefprocess|eac_launcher|easyanticheat|battleye|beservice|vc_redist)/i;
const DIR_BLOCK = /(_commonredist|redist|redistributable|__installer|support|third[-_]?party|vcredist|dotnet|directx|crashpad)/i;
const NAME_BLOCK =
  /^(uninstall|unins\d*|setup|install(er)?|update(r)?|patch(er)?|launcher|config(uration)?|settings|crash\s*report(er)?|unitycrashhandler(64)?|easyanticheat.*|battleye.*|.*redist.*|.*vc_?redist.*|dxsetup|webhelper|overlay)$/i;
const SYSTEM_DIR_BLOCK = /\\(windows|windows defender|microsoft\.net|common files|windowsapps)\\/i;

const isSafeExe = (exe) => {
  if (!exe) return false;
  const lowered = String(exe).toLowerCase();
  if (!lowered.endsWith('.exe')) return false;
  if (lowered.includes('\0')) return false;
  if (SYSTEM_DIR_BLOCK.test(lowered)) return false;
  const base = path.basename(lowered, '.exe');
  if (!base || NAME_BLOCK.test(base) || EXE_BLOCK.test(base)) return false;
  const dir = path.dirname(lowered);
  if (DIR_BLOCK.test(dir)) return false;
  return true;
};

const realKey = (filePath) => {
  try {
    return fs.realpathSync.native(filePath).toLowerCase();
  } catch {
    try {
      return path.resolve(filePath).toLowerCase();
    } catch {
      return String(filePath || '').toLowerCase();
    }
  }
};

const readJsonSafe = (filePath) => {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return null;
  }
};

const readTextSafe = (filePath) => {
  try {
    return fs.readFileSync(filePath, 'utf8');
  } catch {
    return null;
  }
};

const listDirSafe = (dir) => {
  try {
    return fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
};

const statSafe = (filePath) => {
  try {
    return fs.statSync(filePath);
  } catch {
    return null;
  }
};

const existsDir = (dir) => {
  const st = statSafe(dir);
  return Boolean(st && st.isDirectory());
};

const normalizeTitle = (value) => {
  const clean = String(value || '')
    .replace(/[™®©]/g, '')
    .replace(/[_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return clean;
};

const titleFromExe = (exe) => {
  const base = path.basename(exe, '.exe');
  return normalizeTitle(base.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[-.]+/g, ' ')) || base;
};

const pushGame = (out, seen, game, warnings) => {
  const exe = typeof game?.exe === 'string' ? game.exe.trim() : '';
  if (!isSafeExe(exe)) return;
  const st = statSafe(exe);
  if (!st || !st.isFile()) return;
  const key = realKey(exe);
  if (seen.has(key)) return;
  const title = normalizeTitle(game.title) || titleFromExe(exe);
  if (!title || title.length < 2) return;
  seen.add(key);
  out.push({ title, exe: path.resolve(exe), source: game.source || 'pc' });
};

const runReg = (args) => {
  try {
    return execFileSync('reg.exe', args, {
      encoding: 'utf8',
      windowsHide: true,
      timeout: 5000,
      stdio: ['ignore', 'pipe', 'ignore'],
      maxBuffer: 1024 * 1024,
    });
  } catch {
    return '';
  }
};

const parseRegValues = (text) => {
  const out = {};
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const m = line.match(/^(.*?)\s+REG_(?:SZ|EXPAND_SZ|DWORD|MULTI_SZ)\s+(.*)$/i);
    if (m) out[m[1].trim()] = m[2].trim();
  }
  return out;
};

const listRegSubkeys = (key) => {
  const text = runReg(['query', key]);
  const names = [];
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    if (line.toLowerCase().startsWith(key.toLowerCase() + '\\')) names.push(line);
  }
  return names;
};

const readRegKey = (key) => parseRegValues(runReg(['query', key, '/v', ''])); // not useful
const readRegKeyAll = (key) => parseRegValues(runReg(['query', key]));

const pickExeFromDir = (dir, preferredNames = []) => {
  if (!existsDir(dir)) return null;
  const preferredLower = preferredNames
    .map((n) => String(n || '').toLowerCase())
    .filter(Boolean);
  const entries = listDirSafe(dir);
  const files = entries
    .filter((e) => e.isFile() && e.name.toLowerCase().endsWith('.exe'))
    .map((e) => path.join(dir, e.name));
  for (const pref of preferredLower) {
    const hit = files.find((f) => path.basename(f).toLowerCase() === pref || path.basename(f).toLowerCase() === pref + '.exe');
    if (hit && isSafeExe(hit)) return hit;
  }
  const candidates = files.filter((f) => isSafeExe(f));
  if (!candidates.length) return null;
  // prefer exe whose name resembles folder name
  const folder = path.basename(dir).toLowerCase().replace(/[^a-z0-9]/g, '');
  const scored = candidates.map((f) => {
    const base = path.basename(f, '.exe').toLowerCase().replace(/[^a-z0-9]/g, '');
    let score = 0;
    if (base === folder) score += 100;
    if (folder && (base.includes(folder) || folder.includes(base))) score += 40;
    if (base.includes('game') || base.includes('play') || base.includes('start')) score += 10;
    if (base.includes('win64') || base.includes('x64')) score += 5;
    try { score += Math.min(20, Math.floor(fs.statSync(f).size / (20 * 1024 * 1024))); } catch {}
    return { f, score };
  });
  scored.sort((a, b) => b.score - a.score);
  return scored[0]?.f || null;
};

const pickExeDeep = (root, maxDepth = 2) => {
  const hit = pickExeFromDir(root);
  if (hit) return hit;
  if (maxDepth <= 0) return null;
  const entries = listDirSafe(root);
  // prefer common subdirs
  const preferred = ['bin', 'binaries', 'win64', 'win32', 'x64', 'x86', 'game', 'retail', 'shipping'];
  entries.sort((a, b) => {
    const ap = preferred.indexOf(a.name.toLowerCase());
    const bp = preferred.indexOf(b.name.toLowerCase());
    return (ap === -1 ? 999 : ap) - (bp === -1 ? 999 : bp);
  });
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    if (DIR_BLOCK.test(entry.name) || entry.name.startsWith('.')) continue;
    const found = pickExeDeep(path.join(root, entry.name), maxDepth - 1);
    if (found) return found;
  }
  return null;
};

const discoverEpicGames = (out, seen, warnings) => {
  const manifestDir = path.join(process.env.PROGRAMDATA || 'C:\\ProgramData', 'Epic', 'EpicGamesLauncher', 'Data', 'Manifests');
  const entries = listDirSafe(manifestDir).filter((e) => e.isFile() && e.name.toLowerCase().endsWith('.item'));
  for (const entry of entries) {
    const manifest = readJsonSafe(path.join(manifestDir, entry.name));
    if (!manifest || manifest.bIsIncompleteInstall) continue;
    // skip DLCs/addons: they usually have MainGameAppName different or no LaunchExecutable
    if (manifest.MainGameAppName && manifest.AppName && manifest.MainGameAppName !== manifest.AppName) continue;
    const installLocation = typeof manifest.InstallLocation === 'string' ? manifest.InstallLocation : '';
    const launchExe = typeof manifest.LaunchExecutable === 'string' ? manifest.LaunchExecutable : '';
    const displayName = normalizeTitle(manifest.DisplayName || manifest.AppName || '');
    if (!installLocation || !existsDir(installLocation)) continue;
    let exe = launchExe ? path.join(installLocation, launchExe) : null;
    if (!exe || !isSafeExe(exe) || !statSafe(exe)?.isFile()) {
      exe = pickExeDeep(installLocation, 2);
    }
    if (!exe) continue;
    pushGame(out, seen, { title: displayName || titleFromExe(exe), exe, source: 'epic' }, warnings);
  }
};

const discoverGogGames = (out, seen, warnings) => {
  const roots = [
    'HKLM\\SOFTWARE\\WOW6432Node\\GOG.com\\Games',
    'HKLM\\SOFTWARE\\GOG.com\\Games',
    'HKCU\\SOFTWARE\\GOG.com\\Games',
    'HKCU\\SOFTWARE\\WOW6432Node\\GOG.com\\Games',
  ];
  const seenKeys = new Set();
  for (const root of roots) {
    for (const subkey of listRegSubkeys(root)) {
      if (seenKeys.has(subkey.toLowerCase())) continue;
      seenKeys.add(subkey.toLowerCase());
      const values = readRegKeyAll(subkey);
      const gameName = normalizeTitle(values.gameName || values.name || '');
      const installPath = values.path || values.installPath || '';
      let exe = values.exe || values.launchCommand || '';
      if (exe && installPath && !path.isAbsolute(exe)) exe = path.join(installPath, exe);
      if ((!exe || !isSafeExe(exe) || !statSafe(exe)?.isFile()) && installPath) {
        exe = pickExeDeep(installPath, 2);
      }
      if (!exe) continue;
      pushGame(out, seen, { title: gameName || titleFromExe(exe), exe, source: 'gog' }, warnings);
    }
  }
};

const discoverUbisoftGames = (out, seen, warnings) => {
  const roots = [
    'HKLM\\SOFTWARE\\WOW6432Node\\Ubisoft\\Launcher\\Installs',
    'HKLM\\SOFTWARE\\Ubisoft\\Launcher\\Installs',
  ];
  const seenKeys = new Set();
  for (const root of roots) {
    for (const subkey of listRegSubkeys(root)) {
      if (seenKeys.has(subkey.toLowerCase())) continue;
      seenKeys.add(subkey.toLowerCase());
      const values = readRegKeyAll(subkey);
      const installDir = values.InstallDir || values.InstallLocation || '';
      if (!installDir || !existsDir(installDir)) continue;
      // try to resolve a friendly name from registry display name nearby or folder name
      const name = normalizeTitle(path.basename(installDir.replace(/[\\/]+$/, '')));
      const exe = pickExeDeep(installDir, 2);
      if (!exe) continue;
      pushGame(out, seen, { title: name || titleFromExe(exe), exe, source: 'ubisoft' }, warnings);
    }
  }
};

const discoverEaGames = (out, seen, warnings) => {
  // EA Desktop install success entries
  const roots = [
    'HKLM\\SOFTWARE\\Electronic Arts\\EA Desktop\\InstallSuccess',
    'HKLM\\SOFTWARE\\WOW6432Node\\Electronic Arts\\EA Desktop\\InstallSuccess',
    'HKLM\\SOFTWARE\\EA Games',
    'HKLM\\SOFTWARE\\WOW6432Node\\EA Games',
    'HKLM\\SOFTWARE\\Origin Games',
    'HKLM\\SOFTWARE\\WOW6432Node\\Origin Games',
  ];
  const seenKeys = new Set();
  for (const root of roots) {
    for (const subkey of listRegSubkeys(root)) {
      if (seenKeys.has(subkey.toLowerCase())) continue;
      seenKeys.add(subkey.toLowerCase());
      const values = readRegKeyAll(subkey);
      const installDir = values.InstallLocation || values.installDir || '';
      if (!installDir || !existsDir(installDir)) continue;
      const name = normalizeTitle(values.DisplayName || values.GameName || path.basename(installDir.replace(/[\\/]+$/, '')));
      const exe = pickExeDeep(installDir, 2);
      if (!exe) continue;
      pushGame(out, seen, { title: name || titleFromExe(exe), exe, source: 'ea' }, warnings);
    }
  }
};

const discoverRiotGames = (out, seen, warnings) => {
  const programData = process.env.PROGRAMDATA || 'C:\\ProgramData';
  const configPath = path.join(programData, 'Riot Games', 'RiotClientInstalls.json');
  const config = readJsonSafe(configPath);
  const assoc = config?.associated_client || config?.rc_default || null;
  const candidates = [];
  if (assoc && typeof assoc === 'object') {
    for (const [productPath, clientPath] of Object.entries(assoc)) {
      // productPath like "C:/Riot Games/League of Legends/"
      candidates.push({ installDir: productPath, clientPath });
    }
  }
  // also look at common Riot install dirs
  for (const root of ['C:\\Riot Games', 'D:\\Riot Games', path.join(process.env.LOCALAPPDATA || '', 'Riot Games')]) {
    if (existsDir(root)) {
      for (const entry of listDirSafe(root)) {
        if (entry.isDirectory()) candidates.push({ installDir: path.join(root, entry.name), clientPath: null });
      }
    }
  }
  const seenDirs = new Set();
  for (const cand of candidates) {
    const installDir = typeof cand.installDir === 'string' ? cand.installDir.replace(/\//g, '\\') : '';
    if (!installDir || !existsDir(installDir)) continue;
    const dirKey = realKey(installDir);
    if (seenDirs.has(dirKey)) continue;
    seenDirs.add(dirKey);
    // RiotClientServices.exe is the launcher, not the game; prefer actual game exe
    const exe = pickExeDeep(installDir, 3);
    if (!exe) continue;
    const base = path.basename(exe, '.exe').toLowerCase();
    if (base.includes('riotclient') || base.includes('uninstall')) continue;
    const name = normalizeTitle(path.basename(installDir.replace(/[\\/]+$/, '')));
    if (!name || /^riot games?$/i.test(name)) continue;
    pushGame(out, seen, { title: name || titleFromExe(exe), exe, source: 'riot' }, warnings);
  }
};

const discoverBattleNetGames = (out, seen, warnings) => {
  const appData = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
  const configPath = path.join(appData, 'Battle.net', 'Battle.net.config');
  const config = readJsonSafe(configPath);
  // Try known install roots from config, then common dirs
  const roots = new Set();
  const defaultPath = config?.Client?.Install?.DefaultInstallPath;
  if (typeof defaultPath === 'string') roots.add(defaultPath);
  // Also read product.db is protobuf (skip). Fall back to common dirs.
  for (const drive of ['C:', 'D:', 'E:', 'F:']) {
    for (const name of ['Program Files (x86)', 'Program Files', 'Games']) {
      roots.add(path.join(drive + '\\', name));
    }
  }
  // Battle.net games are usually in their own folders under these roots; detect by known folder+exe patterns via generic scan
  const known = [
    { dirNames: ['World of Warcraft'], exeNames: ['Wow.exe', 'WowClassic.exe'] },
    { dirNames: ['Overwatch'], exeNames: ['Overwatch.exe'] },
    { dirNames: ['Hearthstone'], exeNames: ['Hearthstone.exe'] },
    { dirNames: ['Diablo IV', 'Diablo IV'], exeNames: ['Diablo IV.exe'] },
    { dirNames: ['Diablo III'], exeNames: ['Diablo III64.exe', 'Diablo III.exe'] },
    { dirNames: ['StarCraft II'], exeNames: ['SC2_x64.exe'] },
    { dirNames: ['StarCraft'], exeNames: ['StarCraft.exe'] },
    { dirNames: ['Call of Duty'], exeNames: ['cod.exe', 'ModernWarfare.exe'] },
  ];
  for (const root of roots) {
    if (!existsDir(root)) continue;
    for (const game of known) {
      for (const dirName of game.dirNames) {
        const gameDir = path.join(root, dirName);
        if (!existsDir(gameDir)) continue;
        let exe = null;
        for (const en of game.exeNames) {
          const p = path.join(gameDir, en);
          if (statSafe(p)?.isFile()) { exe = p; break; }
        }
        if (!exe) exe = pickExeDeep(gameDir, 2);
        if (exe) pushGame(out, seen, { title: dirName, exe, source: 'battlenet' }, warnings);
      }
    }
  }
};

const readLnkTargetsBatch = (lnkPaths) => {
  // Resolve many .lnk files in a single PowerShell process (much faster than per-file spawn).
  const map = new Map();
  const chunkSize = 80;
  for (let i = 0; i < lnkPaths.length; i += chunkSize) {
    const chunk = lnkPaths.slice(i, i + chunkSize);
    const jsonIn = JSON.stringify(chunk);
    const script = [
      "$ErrorActionPreference='SilentlyContinue';",
      "$items = @'",
      jsonIn,
      "'@ | ConvertFrom-Json;",
      "$sh = New-Object -ComObject WScript.Shell;",
      "$out = @();",
      "foreach ($p in $items) { try { $s = $sh.CreateShortcut($p); $out += [pscustomobject]@{ p=$p; t=[string]$s.TargetPath } } catch { $out += [pscustomobject]@{ p=$p; t='' } } }",
      "$out | ConvertTo-Json -Compress",
    ].join(' ');
    try {
      const raw = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
        encoding: 'utf8',
        windowsHide: true,
        timeout: 15000,
        stdio: ['ignore', 'pipe', 'ignore'],
        maxBuffer: 4 * 1024 * 1024,
      });
      const parsed = JSON.parse(String(raw || '[]').trim() || '[]');
      const arr = Array.isArray(parsed) ? parsed : [parsed];
      for (const item of arr) {
        if (item && typeof item.p === 'string') map.set(item.p, typeof item.t === 'string' ? item.t.trim() : '');
      }
    } catch {
      // fall back: skip this chunk (source is best-effort)
    }
  }
  return map;
};

const discoverStartMenuShortcuts = (out, seen, warnings) => {
  const dirs = [
    path.join(process.env.PROGRAMDATA || 'C:\\ProgramData', 'Microsoft', 'Windows', 'Start Menu', 'Programs'),
    path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), 'Microsoft', 'Windows', 'Start Menu', 'Programs'),
  ];
  const BLOCK_NAME = /^(uninstall|desinstalar|remove|setup|config|settings|documentation|help|readme|license|website|visit|support|report|update|about|release notes)/i;
  const lnkEntries = [];
  for (const root of dirs) {
    if (!existsDir(root)) continue;
    const stack = [{ dir: root, depth: 0 }];
    while (stack.length) {
      const { dir, depth } = stack.pop();
      if (depth > 3) continue;
      for (const entry of listDirSafe(dir)) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) { stack.push({ dir: full, depth: depth + 1 }); continue; }
        if (!entry.isFile()) continue;
        if (!entry.name.toLowerCase().endsWith('.lnk')) continue;
        const base = path.basename(entry.name, '.lnk');
        if (BLOCK_NAME.test(base) || AUXILIARY_NAME_LIKE(base)) continue;
        lnkEntries.push({ full, base });
        if (lnkEntries.length >= 500) break;
      }
      if (lnkEntries.length >= 500) break;
    }
    if (lnkEntries.length >= 500) break;
  }
  if (lnkEntries.length === 0) return;
  const targets = readLnkTargetsBatch(lnkEntries.map((e) => e.full));
  for (const entry of lnkEntries) {
    const target = targets.get(entry.full);
    if (!target) continue;
    if (!isSafeExe(target)) continue;
    const targetLower = target.toLowerCase();
    if (targetLower.includes('\\windows\\') || targetLower.includes('\\system32\\')) continue;
    if (!statSafe(target)?.isFile()) continue;
    pushGame(out, seen, { title: normalizeTitle(entry.base) || titleFromExe(target), exe: target, source: 'start-menu' }, warnings);
  }
};

const AUXILIARY_NAME_LIKE = (name) => {
  const n = String(name || '').trim();
  if (!n) return true;
  return /^(unins\d*|uninstall|setup|install|update|updater|patch|crash|crashpad|unitycrashhandler|redist|vcredist|dxsetup|directx|bootstrapper|launcher|helper|service|report|readme|license|debug|tools?)$/i.test(n);
};

const normalizeForDedup = (exe) => realKey(exe);

export const discoverInstalledPcGames = (options = {}) => {
  const includeSteam = options.includeSteam !== false;
  const includeOtherLaunchers = options.includeOtherLaunchers !== false;
  const out = [];
  const seen = new Set();
  const warnings = [];
  const sources = [];

  const runSource = (name, fn) => {
    try {
      const before = out.length;
      fn();
      sources.push({ source: name, found: out.length - before, ok: true });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      warnings.push({ source: name, message });
      sources.push({ source: name, found: 0, ok: false, message });
    }
  };

  if (includeSteam) {
    runSource('steam', () => {
      for (const game of discoverSteamGames()) {
        pushGame(out, seen, { ...game, source: 'steam' }, warnings);
      }
    });
  }

  if (includeOtherLaunchers) {
    runSource('epic', () => discoverEpicGames(out, seen, warnings));
    runSource('gog', () => discoverGogGames(out, seen, warnings));
    runSource('ubisoft', () => discoverUbisoftGames(out, seen, warnings));
    runSource('ea', () => discoverEaGames(out, seen, warnings));
    runSource('riot', () => discoverRiotGames(out, seen, warnings));
    runSource('battlenet', () => discoverBattleNetGames(out, seen, warnings));
    runSource('start-menu', () => discoverStartMenuShortcuts(out, seen, warnings));
  }

  // stable sort: title
  out.sort((a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: 'base' }));
  return { games: out, warnings, sources };
};

export const discoverInstalledPcGamesFlat = (options = {}) => discoverInstalledPcGames(options).games;
