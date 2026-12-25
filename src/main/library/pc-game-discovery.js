import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { discoverSteamGames } from './steam-scanner.js';
import { isWindows as IS_WINDOWS } from '../../platform/index.js';


const EXE_BLOCK =
  /(unins\d*|uninstall|setup|install|update|updater|patch|patcher|crashpad|crashhandler|unitycrashhandler64?|crashreport|redist|vcredist|dxsetup|directx|bootstrapper|helper|service|reporter|overlay|webhelper|cefprocess|eac_launcher|easyanticheat|battleye|beservice|vc_redist)/i;
const DIR_BLOCK = /(_commonredist|redist|redistributable|__installer|support|third[-_]?party|vcredist|dotnet|directx|crashpad)/i;
const NAME_BLOCK =
  /^(uninstall|unins\d*|setup|install(er)?|update(r)?|patch(er)?|launcher|config(uration)?|settings|crash\s*report(er)?|unitycrashhandler(64)?|easyanticheat.*|battleye.*|.*redist.*|.*vc_?redist.*|dxsetup|webhelper|overlay)$/i;
const SYSTEM_DIR_BLOCK = /\\(windows|windows defender|microsoft\.net|common files|windowsapps)\\/i;

const isSafeExe = (exe) => {
  if (!exe) return false;
  const lowered = String(exe).toLowerCase();
  if (lowered.includes('\0')) return false;
  if (lowered.startsWith('steam://')) return true;
  if (IS_WINDOWS) {
    if (!lowered.endsWith('.exe')) return false;
    if (SYSTEM_DIR_BLOCK.test(lowered)) return false;
    const base = path.basename(lowered, '.exe');
    if (!base || NAME_BLOCK.test(base) || EXE_BLOCK.test(base)) return false;
    const dir = path.dirname(lowered);
    if (DIR_BLOCK.test(dir)) return false;
    return true;
  }
  // Linux: allow executable files or .desktop targets (resolved earlier)
  const base = path.basename(lowered);
  if (NAME_BLOCK.test(base) || EXE_BLOCK.test(base)) return false;
  return true;
};

const realKey = (filePath) => {
  try { return fs.realpathSync.native(filePath).toLowerCase(); } catch {
    try { return path.resolve(filePath).toLowerCase(); } catch { return String(filePath || '').toLowerCase(); }
  }
};

const readJsonSafe = (filePath) => { try { return JSON.parse(fs.readFileSync(filePath, 'utf8')); } catch { return null; } };
const listDirSafe = (dir) => { try { return fs.readdirSync(dir, { withFileTypes: true }); } catch { return []; } };
const statSafe = (filePath) => { try { return fs.statSync(filePath); } catch { return null; } };
const existsDir = (dir) => { const st = statSafe(dir); return Boolean(st && st.isDirectory()); };

const normalizeTitle = (value) => String(value || '').replace(/[""]/g, '"').replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim();
const titleFromExe = (exe) => {
  if (String(exe).startsWith('steam://')) return 'Steam Game';
  const base = path.basename(exe, IS_WINDOWS ? '.exe' : '');
  return normalizeTitle(base.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[-.]+/g, ' ')) || base;
};

const pushGame = (out, seen, game) => {
  const exe = typeof game?.exe === 'string' ? game.exe.trim() : '';
  if (!isSafeExe(exe)) return;
  const isUri = exe.startsWith('steam://');
  if (!isUri) {
    const st = statSafe(exe);
    if (!st || !st.isFile()) return;
    if (!IS_WINDOWS) {
      // ensure executable bit or at least a file we can run via xdg-open/steam
      // allow if it's a known binary; don't hard-fail on bit for now
    }
  }
  const key = isUri ? exe.toLowerCase() : realKey(exe);
  if (seen.has(key)) return;
  const title = normalizeTitle(game.title) || titleFromExe(exe);
  if (!title || title.length < 2) return;
  seen.add(key);
  out.push({ title, exe: isUri ? exe : path.resolve(exe), source: game.source || 'pc', ...(game.launchOptions ? { launchOptions: game.launchOptions } : {}) });
};

// ---------------- Windows discovery (kept compact) ----------------
const runReg = (args) => {
  if (!IS_WINDOWS) return '';
  try {
    return execFileSync('reg.exe', args, { encoding: 'utf8', windowsHide: true, timeout: 5000, stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 1024 * 1024 });
  } catch { return ''; }
};
const parseRegValues = (text) => {
  const out = {};
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.trim();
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
    if (line.toLowerCase().startsWith(key.toLowerCase() + '\\')) names.push(line);
  }
  return names;
};
const readRegKeyAll = (key) => parseRegValues(runReg(['query', key]));

const pickExeFromDir = (dir, preferredNames = []) => {
  if (!existsDir(dir)) return null;
  const preferredLower = preferredNames.map((n) => String(n || '').toLowerCase()).filter(Boolean);
  const entries = listDirSafe(dir);
  const files = entries.filter((e) => e.isFile() && e.name.toLowerCase().endsWith('.exe')).map((e) => path.join(dir, e.name));
  for (const pref of preferredLower) {
    const hit = files.find((f) => path.basename(f).toLowerCase() === pref || path.basename(f).toLowerCase() === pref + '.exe');
    if (hit && isSafeExe(hit)) return hit;
  }
  const candidates = files.filter((f) => isSafeExe(f));
  if (!candidates.length) return null;
  const folder = path.basename(dir).toLowerCase().replace(/[^a-z0-9]/g, '');
  const scored = candidates.map((f) => {
    const base = path.basename(f, '.exe').toLowerCase().replace(/[^a-z0-9]/g, '');
    let score = 0;
    if (base === folder) score += 100;
    if (folder && (base.includes(folder) || folder.includes(base))) score += 40;
    try { score += Math.min(20, Math.floor(fs.statSync(f).size / (20 * 1024 * 1024))); } catch {}
    return { f, score };
  }).sort((a, b) => b.score - a.score);
  return scored[0]?.f || null;
};
const pickExeDeep = (root, maxDepth = 2) => {
  const hit = pickExeFromDir(root);
  if (hit || maxDepth <= 0) return hit;
  const preferred = ['bin', 'binaries', 'win64', 'win32', 'x64', 'x86', 'game', 'retail', 'shipping'];
  const entries = listDirSafe(root).filter((e) => e.isDirectory() && !DIR_BLOCK.test(e.name) && !e.name.startsWith('.'));
  entries.sort((a, b) => {
    const ap = preferred.indexOf(a.name.toLowerCase());
    const bp = preferred.indexOf(b.name.toLowerCase());
    return (ap === -1 ? 999 : ap) - (bp === -1 ? 999 : bp);
  });
  for (const entry of entries) {
    const found = pickExeDeep(path.join(root, entry.name), maxDepth - 1);
    if (found) return found;
  }
  return null;
};

const discoverEpicGames = (out, seen) => {
  if (!IS_WINDOWS) return;
  const manifestDir = path.join(process.env.PROGRAMDATA || 'C:\\ProgramData', 'Epic', 'EpicGamesLauncher', 'Data', 'Manifests');
  for (const entry of listDirSafe(manifestDir).filter((e) => e.isFile() && e.name.toLowerCase().endsWith('.item'))) {
    const manifest = readJsonSafe(path.join(manifestDir, entry.name));
    if (!manifest || manifest.bIsIncompleteInstall) continue;
    if (manifest.MainGameAppName && manifest.AppName && manifest.MainGameAppName !== manifest.AppName) continue;
    const installLocation = typeof manifest.InstallLocation === 'string' ? manifest.InstallLocation : '';
    const launchExe = typeof manifest.LaunchExecutable === 'string' ? manifest.LaunchExecutable : '';
    const displayName = normalizeTitle(manifest.DisplayName || manifest.AppName || '');
    if (!installLocation || !existsDir(installLocation)) continue;
    let exe = launchExe ? path.join(installLocation, launchExe) : null;
    if (!exe || !isSafeExe(exe) || !statSafe(exe)?.isFile()) exe = pickExeDeep(installLocation, 2);
    if (exe) pushGame(out, seen, { title: displayName || titleFromExe(exe), exe, source: 'epic' });
  }
};

const discoverGogGames = (out, seen) => {
  if (!IS_WINDOWS) return;
  const roots = ['HKLM\\SOFTWARE\\WOW6432Node\\GOG.com\\Games', 'HKLM\\SOFTWARE\\GOG.com\\Games', 'HKCU\\SOFTWARE\\GOG.com\\Games'];
  const seenKeys = new Set();
  for (const root of roots) {
    for (const subkey of listRegSubkeys(root)) {
      if (seenKeys.has(subkey.toLowerCase())) continue;
      seenKeys.add(subkey.toLowerCase());
      const values = readRegKeyAll(subkey);
      const gameName = normalizeTitle(values.gameName || values.name || '');
      const installPath = values.path || values.installPath || '';
      let exe = values.exe || '';
      if (exe && installPath && !path.isAbsolute(exe)) exe = path.join(installPath, exe);
      if ((!exe || !isSafeExe(exe) || !statSafe(exe)?.isFile()) && installPath) exe = pickExeDeep(installPath, 2);
      if (exe) pushGame(out, seen, { title: gameName || titleFromExe(exe), exe, source: 'gog' });
    }
  }
};

const discoverUbisoftGames = (out, seen) => {
  if (!IS_WINDOWS) return;
  const root = 'HKLM\\SOFTWARE\\WOW6432Node\\Ubisoft\\Launcher\\Installs';
  for (const subkey of listRegSubkeys(root)) {
    const values = readRegKeyAll(subkey);
    const installDir = values.InstallDir || values.InstallLocation || '';
    if (!installDir || !existsDir(installDir)) continue;
    const exe = pickExeDeep(installDir, 2);
    if (exe) pushGame(out, seen, { title: normalizeTitle(path.basename(installDir)) || titleFromExe(exe), exe, source: 'ubisoft' });
  }
};

const discoverEaGames = (out, seen) => {
  if (!IS_WINDOWS) return;
  // EA Desktop manifests (best-effort)
  const dataDir = path.join(process.env.LOCALAPPDATA || '', 'Electronic Arts', 'EA Desktop');
  if (!existsDir(dataDir)) return;
  // fallback: scan common install dirs
  const roots = [path.join(process.env.ProgramFiles || 'C:\\Program Files', 'EA Games'), path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'EA Games')];
  for (const root of roots) {
    for (const entry of listDirSafe(root).filter((e) => e.isDirectory())) {
      const exe = pickExeDeep(path.join(root, entry.name), 2);
      if (exe) pushGame(out, seen, { title: normalizeTitle(entry.name) || titleFromExe(exe), exe, source: 'ea' });
    }
  }
};

const discoverRiotGames = (out, seen) => {
  if (!IS_WINDOWS) return;
  const root = path.join(process.env.PROGRAMDATA || 'C:\\ProgramData', 'Riot Games', 'RiotClientInstalls.json');
  const data = readJsonSafe(root);
  const assoc = data?.associated_client || data?.rc_default || data;
  if (assoc && typeof assoc === 'object') {
    for (const [product, clientPath] of Object.entries(assoc)) {
      if (typeof clientPath !== 'string' || !clientPath.toLowerCase().endsWith('.exe')) continue;
      // Riot client is a launcher; still useful as an entry
      if (statSafe(clientPath)?.isFile()) pushGame(out, seen, { title: normalizeTitle(product) || 'Riot Client', exe: clientPath, source: 'riot' });
    }
  }
};

const discoverBattleNetGames = (out, seen) => {
  if (!IS_WINDOWS) return;
  const config = path.join(process.env.PROGRAMDATA || 'C:\\ProgramData', 'Battle.net', 'Agent', 'product.db');
  // product.db is protobuf; skip complex parsing. Fallback to common dirs.
  const roots = [path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Battle.net'), path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Battle.net')];
  // Not very useful; real parsing would be needed. Leave as no-op to avoid junk.
  void config; void roots;
};

const discoverStartMenuShortcuts = (out, seen) => {
  if (!IS_WINDOWS) return;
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
        if (!entry.isFile() || !entry.name.toLowerCase().endsWith('.lnk')) continue;
        const base = path.basename(entry.name, '.lnk');
        if (BLOCK_NAME.test(base)) continue;
        lnkEntries.push({ full, base });
        if (lnkEntries.length >= 400) break;
      }
      if (lnkEntries.length >= 400) break;
    }
  }
  if (!lnkEntries.length) return;
  // Resolve .lnk targets via PowerShell (batch)
  const chunkSize = 80;
  for (let i = 0; i < lnkEntries.length; i += chunkSize) {
    const chunk = lnkEntries.slice(i, i + chunkSize);
    const jsonIn = JSON.stringify(chunk.map((e) => e.full));
    const script = ["$ErrorActionPreference='SilentlyContinue';", "$items = @'", jsonIn, "'@ | ConvertFrom-Json;", "$sh = New-Object -ComObject WScript.Shell;", "$out = @();", "foreach ($p in $items) { try { $s = $sh.CreateShortcut($p); $out += [pscustomobject]@{ p=$p; t=[string]$s.TargetPath } } catch { $out += [pscustomobject]@{ p=$p; t='' } } }", "$out | ConvertTo-Json -Compress"].join(' ');
    try {
      const raw = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { encoding: 'utf8', windowsHide: true, timeout: 15000, stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 4 * 1024 * 1024 });
      const parsed = JSON.parse(String(raw || '[]').trim() || '[]');
      const arr = Array.isArray(parsed) ? parsed : [parsed];
      const map = new Map();
      for (const item of arr) if (item && typeof item.p === 'string') map.set(item.p, typeof item.t === 'string' ? item.t.trim() : '');
      for (const entry of chunk) {
        const target = map.get(entry.full);
        if (!target || !isSafeExe(target)) continue;
        const tl = target.toLowerCase();
        if (tl.includes('\\windows\\') || tl.includes('\\system32\\')) continue;
        if (!statSafe(target)?.isFile()) continue;
        pushGame(out, seen, { title: normalizeTitle(entry.base) || titleFromExe(target), exe: target, source: 'start-menu' });
      }
    } catch { /* best-effort */ }
  }
};

// ---------------- Linux discovery ----------------
const parseDesktopFile = (filePath) => {
  try {
    const content = fs.readFileSync(filePath, 'utf8');
    const lines = content.split(/\r?\n/);
    let inDesktop = false;
    const data = {};
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      if (trimmed.startsWith('[')) { inDesktop = trimmed.toLowerCase() === '[desktop entry]'; continue; }
      if (!inDesktop) continue;
      const eq = trimmed.indexOf('=');
      if (eq <= 0) continue;
      const key = trimmed.slice(0, eq).trim();
      const value = trimmed.slice(eq + 1).trim();
      if (!(key in data)) data[key] = value;
    }
    return data;
  } catch { return null; }
};

const isGameDesktopEntry = (data) => {
  if (!data) return false;
  const type = (data.Type || '').toLowerCase();
  if (type && type !== 'application') return false;
  const noDisplay = (data.NoDisplay || '').toLowerCase() === 'true';
  const hidden = (data.Hidden || '').toLowerCase() === 'true';
  if (noDisplay || hidden) return false;
  const categories = (data.Categories || '').toLowerCase();
  const keywords = (data.Keywords || '').toLowerCase();
  // Accept Game category, or Steam/Lutris/Heroic entries
  const isGame = categories.split(';').includes('game') || /game/.test(categories);
  const isLauncherGame = /steam|lutris|heroic|bottles|retroarch/.test(keywords) || /steam|lutris|heroic/.test((data.Exec || '').toLowerCase());
  return isGame || isLauncherGame;
};

const resolveDesktopExec = (execLine) => {
  if (!execLine) return null;
  // Remove field codes like %f %F %u %U etc
  let cmd = execLine.replace(/\s+%[fFuUdDnNickvm]/g, '').trim();
  // Handle env prefix
  if (cmd.startsWith('env ')) {
    // keep as-is but we can't exec "env ..." as a single exe; return null to use command launch
    return { command: cmd };
  }
  // quoted executable
  const m = cmd.match(/^"([^"]+)"(?:\s+(.*))?$/) || cmd.match(/^'([^']+)'(?:\s+(.*))?$/);
  if (m) {
    const exe = m[1];
    const args = m[2] ? m[2].split(/\s+/).filter(Boolean) : [];
    return { exe, args };
  }
  const parts = cmd.split(/\s+/);
  const exe = parts[0];
  const args = parts.slice(1);
  return { exe, args };
};

const discoverLinuxDesktopGames = (out, seen) => {
  const home = os.homedir();
  const dirs = [
    path.join(home, '.local', 'share', 'applications'),
    path.join(home, '.local', 'share', 'flatpak', 'exports', 'share', 'applications'),
    '/usr/share/applications',
    '/usr/local/share/applications',
    '/var/lib/flatpak/exports/share/applications',
    path.join(home, '.var', 'app', 'com.heroicgameslauncher.hgl', 'config', 'heroic', 'sideload_apps'),
  ];
  const seenFiles = new Set();
  for (const dir of dirs) {
    if (!existsDir(dir)) continue;
    for (const entry of listDirSafe(dir)) {
      if (!entry.isFile() || !entry.name.toLowerCase().endsWith('.desktop')) continue;
      const full = path.join(dir, entry.name);
      const key = realKey(full);
      if (seenFiles.has(key)) continue;
      seenFiles.add(key);
      const data = parseDesktopFile(full);
      if (!isGameDesktopEntry(data)) continue;
      const name = normalizeTitle(data.Name || path.basename(entry.name, '.desktop'));
      const exec = resolveDesktopExec(data.Exec || '');
      if (!exec) continue;
      if (exec.command) {
        // store as a command-style entry
        pushGame(out, seen, { title: name, exe: exec.command, source: 'linux-desktop', launchOptions: { type: 'command', command: exec.command } });
        continue;
      }
      let exe = exec.exe;
      if (!exe) continue;
      // If it's not an absolute path, try to resolve via which
      if (!path.isAbsolute(exe) && !exe.includes('/')) {
        try {
          exe = execFileSync('which', [exe], { encoding: 'utf8', timeout: 1000, stdio: ['ignore', 'pipe', 'ignore'] }).trim().split(/\r?\n/)[0] || exe;
        } catch { /* keep as-is */ }
      }
      if (!exe) continue;
      // Skip obvious non-game utilities
      const base = path.basename(exe).toLowerCase();
      if (['steam', 'lutris', 'heroic', 'bottles'].includes(base) && !/game/.test((data.Categories || '').toLowerCase())) {
        // allow steam game desktop entries but not the store client itself unless categorized as game
      }
      pushGame(out, seen, { title: name, exe, source: 'linux-desktop', launchOptions: exec.args?.length ? { type: 'exec-args', args: exec.args } : undefined });
    }
  }
};

const discoverHeroicLinux = (out, seen) => {
  const home = os.homedir();
  // Heroic stores installed games in config JSONs
  const roots = [
    path.join(home, '.config', 'heroic'),
    path.join(home, '.var', 'app', 'com.heroicgameslauncher.hgl', 'config', 'heroic'),
  ];
  for (const root of roots) {
    const gog = readJsonSafe(path.join(root, 'gog_store', 'installed.json'));
    const installed = Array.isArray(gog?.installed) ? gog.installed : [];
    for (const game of installed) {
      const installPath = game?.install_path;
      const exe = game?.executable ? path.join(installPath || '', game.executable) : null;
      const title = normalizeTitle(game?.appName || game?.name || path.basename(installPath || ''));
      if (exe && statSafe(exe)?.isFile()) pushGame(out, seen, { title, exe, source: 'heroic-gog' });
      else if (installPath && existsDir(installPath)) {
        // fallback: register with heroic launch hint
        const appName = game?.app_name || game?.appName;
        if (appName) pushGame(out, seen, { title, exe: `heroic://launch/gog/${appName}`, source: 'heroic-gog', launchOptions: { type: 'heroic-uri' } });
      }
    }
    // Legendary (Epic) library
    const legendary = readJsonSafe(path.join(root, 'legendaryConfig', 'legendary', 'installed.json'));
    if (legendary && typeof legendary === 'object') {
      for (const [appName, game] of Object.entries(legendary)) {
        const title = normalizeTitle(game?.title || appName);
        const installPath = game?.install_path;
        if (installPath && existsDir(installPath)) {
          pushGame(out, seen, { title, exe: `heroic://launch/legendary/${appName}`, source: 'heroic-epic', launchOptions: { type: 'heroic-uri' } });
        }
      }
    }
  }
};

const discoverLutrisLinux = (out, seen) => {
  // Lutris desktop shortcuts / installed games DB (best-effort, no sqlite dep)
  const home = os.homedir();
  const pgaDb = path.join(home, '.local', 'share', 'lutris', 'pga.db');
  // Without sqlite native module, skip DB parsing. Users can add via .desktop or shortcuts dir.
  void pgaDb;
};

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
      for (const game of discoverSteamGames()) pushGame(out, seen, { ...game, source: game.source || 'steam' });
    });
  }

  if (includeOtherLaunchers) {
    if (IS_WINDOWS) {
      runSource('epic', () => discoverEpicGames(out, seen));
      runSource('gog', () => discoverGogGames(out, seen));
      runSource('ubisoft', () => discoverUbisoftGames(out, seen));
      runSource('ea', () => discoverEaGames(out, seen));
      runSource('riot', () => discoverRiotGames(out, seen));
      runSource('battlenet', () => discoverBattleNetGames(out, seen));
      runSource('start-menu', () => discoverStartMenuShortcuts(out, seen));
    } else {
      runSource('linux-desktop', () => discoverLinuxDesktopGames(out, seen));
      runSource('heroic', () => discoverHeroicLinux(out, seen));
      runSource('lutris', () => discoverLutrisLinux(out, seen));
    }
  }

  out.sort((a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: 'base' }));
  return { games: out, warnings, sources };
};

export const discoverInstalledPcGamesFlat = (options = {}) => discoverInstalledPcGames(options).games;
