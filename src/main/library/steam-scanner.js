import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { isWindows as IS_WINDOWS } from '../../platform/index.js';


const AUXILIARY_NAME =
  /^(unins\d*|uninstall|setup|install|update|updater|patch|patcher|crash|crashpad|crashhandler|unitycrashhandler|redist|vcredist|dxsetup|directx|bootstrapper|launcher|helper|service|report|readme|license|debug|tools?)/i;
const AUXILIARY_DIR =
  /(_commonredist|redistributable|redistribute|__installer|third[-_]?party|vcredist|dotnet|crashpad|support|tools)/i;
const AUXILIARY_SUFFIX =
  /(launcher|crashhandler|crashpad|unins\d*|uninstall|installer|updater|patcher|bootstrapper|helper|service)$/i;

const isDirectory = (dir) => {
  try { return fs.statSync(dir).isDirectory(); } catch { return false; }
};

const unescapeVdf = (value) => value.replace(/\\\\/g, '\\').replace(/\\"/g, '"');

const escapeRegexKey = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const readVdfString = (content, key) => {
  const match = content.match(new RegExp(`"${escapeRegexKey(key)}"\\s*"([^"]*)"`, 'i'));
  return match ? unescapeVdf(match[1]) : '';
};

const parseLibraryFolders = (content) => {
  const paths = [];
  const block = /"(\d+)"\s*\{([^{}]*(?:\{[^{}]*\}[^{}]*)*)\}/gs;
  for (const match of content.matchAll(block)) {
    const raw = readVdfString(match[2], 'path');
    if (raw) paths.push(path.normalize(raw));
  }
  if (paths.length > 0) return paths;
  for (const match of content.matchAll(/"path"\s*"([^"]+)"/gi)) {
    paths.push(path.normalize(unescapeVdf(match[1])));
  }
  return paths;
};

const readWindowsRegistrySteamRoots = () => {
  if (!IS_WINDOWS) return [];
  const roots = [];
  const queries = [
    ['HKCU\\Software\\Valve\\Steam', 'SteamPath'],
    ['HKCU\\Software\\Valve\\Steam', 'InstallPath'],
    ['HKLM\\SOFTWARE\\WOW6432Node\\Valve\\Steam', 'InstallPath'],
    ['HKLM\\SOFTWARE\\Valve\\Steam', 'InstallPath'],
  ];
  for (const [key, valueName] of queries) {
    try {
      const output = execFileSync('reg', ['query', key, '/v', valueName], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
        timeout: 2000,
      });
      const match = output.match(/REG_(?:SZ|EXPAND_SZ)\s+(.+)\s*$/im);
      if (match?.[1]) roots.push(path.normalize(match[1].trim()));
    } catch {
      // Registry key missing or reg.exe unavailable.
    }
  }
  return roots;
};

const steamRoots = () => {
  const home = os.homedir();
  const roots = [];
  if (IS_WINDOWS) {
    const pf86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
    const pf = process.env.ProgramFiles || 'C:\\Program Files';
    const local = process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');
    roots.push(
      path.join(pf86, 'Steam'),
      path.join(pf, 'Steam'),
      path.join(local, 'Steam'),
      ...readWindowsRegistrySteamRoots(),
    );
  } else {
    // Linux common locations (native + Flatpak + Snap)
    roots.push(
      path.join(home, '.steam', 'steam'),
      path.join(home, '.steam', 'root'),
      path.join(home, '.local', 'share', 'Steam'),
      path.join(home, '.var', 'app', 'com.valvesoftware.Steam', '.local', 'share', 'Steam'),
      path.join(home, '.var', 'app', 'com.valvesoftware.Steam', '.steam', 'steam'),
      path.join(home, 'snap', 'steam', 'common', '.local', 'share', 'Steam'),
      '/usr/share/steam',
    );
  }
  return [...new Set(roots.filter(isDirectory))];
};

const parseLibraryFoldersFile = (file) => {
  if (!fs.existsSync(file)) return [];
  try { return parseLibraryFolders(fs.readFileSync(file, 'utf8')); } catch { return []; }
};

const isSteamAuxiliary = (file) => {
  if (!file) return true;
  const normalized = file.toLowerCase();
  const base = path.basename(normalized, path.extname(normalized));
  if (AUXILIARY_NAME.test(base) || AUXILIARY_SUFFIX.test(base)) return true;
  const segments = normalized.split(/[\\/]+/);
  return segments.some((segment) => AUXILIARY_DIR.test(segment));
};

const scoreSteamExe = (file, installDir, gameName) => {
  const lower = file.toLowerCase();
  const base = path.basename(lower, '.exe');
  if (isSteamAuxiliary(lower)) return -1;
  let score = 0;
  const install = (installDir || '').toLowerCase();
  const name = (gameName || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
  const compact = base.replace(/[^a-z0-9]+/g, '');
  if (install && lower.includes(install)) score += 60;
  if (name && compact.includes(name)) score += 80;
  if (compact === name) score += 40;
  if (base.includes('win64') || lower.includes('x64')) score += 10;
  if (base.includes('shipping')) score += 5;
  if (lower.includes('binaries')) score += 5;
  try {
    const size = fs.statSync(file).size;
    score += Math.min(40, Math.floor(size / (1024 * 1024 * 10)));
  } catch { /* ignore */ }
  return score;
};

const pickSteamExecutableWindows = (gameDir, gameName) => {
  const root = path.join(gameDir);
  const installDir = path.basename(gameDir);
  const queue = [{ dir: root, depth: 0 }];
  let best = null;
  let bestScore = -1;
  while (queue.length) {
    const { dir, depth } = queue.shift();
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { continue; }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        const lower = entry.name.toLowerCase();
        if (depth < 3 && !AUXILIARY_DIR.test(lower)) queue.push({ dir: full, depth: depth + 1 });
        continue;
      }
      if (!entry.isFile()) continue;
      if (!entry.name.toLowerCase().endsWith('.exe')) continue;
      const score = scoreSteamExe(full, installDir, gameName);
      if (score > bestScore) { bestScore = score; best = full; }
    }
  }
  return bestScore >= 20 ? best : null;
};

const isExecutableFile = (file) => {
  try {
    const st = fs.statSync(file);
    if (!st.isFile()) return false;
    if (IS_WINDOWS) return file.toLowerCase().endsWith('.exe');
    // Linux: must have execute bit
    return (st.mode & 0o111) !== 0;
  } catch { return false; }
};

const pickSteamExecutableLinux = (gameDir, gameName) => {
  const installDir = path.basename(gameDir).toLowerCase();
  const name = (gameName || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
  const queue = [{ dir: gameDir, depth: 0 }];
  let best = null;
  let bestScore = -1;
  while (queue.length) {
    const { dir, depth } = queue.shift();
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { continue; }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        const lower = entry.name.toLowerCase();
        if (depth < 2 && !AUXILIARY_DIR.test(lower)) queue.push({ dir: full, depth: depth + 1 });
        continue;
      }
      if (!entry.isFile()) continue;
      const lower = entry.name.toLowerCase();
      if (lower.endsWith('.so') || lower.endsWith('.dll') || lower.endsWith('.txt')) continue;
      if (!isExecutableFile(full)) continue;
      if (isSteamAuxiliary(lower)) continue;
      let score = 0;
      const compact = lower.replace(/[^a-z0-9]+/g, '');
      if (name && compact.includes(name)) score += 80;
      if (installDir && compact.includes(installDir.replace(/[^a-z0-9]+/g, ''))) score += 60;
      if (lower.endsWith('.sh')) score -= 10;
      try { score += Math.min(40, Math.floor(fs.statSync(full).size / (1024 * 1024 * 10))); } catch {}
      if (score > bestScore) { bestScore = score; best = full; }
    }
  }
  return bestScore >= 20 ? best : null;
};

const pickSteamExecutable = (gameDir, gameName) =>
  IS_WINDOWS ? pickSteamExecutableWindows(gameDir, gameName) : pickSteamExecutableLinux(gameDir, gameName);

const parseAppManifest = (content) => ({
  name: readVdfString(content, 'name'),
  installDir: readVdfString(content, 'installdir'),
  appId: readVdfString(content, 'appid'),
});

export const discoverSteamGames = () => {
  const games = [];
  const seen = new Set();
  for (const root of steamRoots()) {
    const steamApps = path.join(root, 'steamapps');
    const libraryFile = path.join(steamApps, 'libraryfolders.vdf');
    const libraries = [steamApps, ...parseLibraryFoldersFile(libraryFile).map((p) => path.join(p, 'steamapps'))]
      .filter((dir, index, list) => dir && list.indexOf(dir) === index && isDirectory(dir));

    for (const appsDir of libraries) {
      let manifests = [];
      try {
        manifests = fs
          .readdirSync(appsDir)
          .filter((name) => /^appmanifest_\d+\.acf$/i.test(name))
          .map((name) => path.join(appsDir, name));
      } catch { continue; }

      for (const manifestPath of manifests) {
        let content = '';
        try { content = fs.readFileSync(manifestPath, 'utf8'); } catch { continue; }
        const { name, installDir, appId } = parseAppManifest(content);
        if (!name || !installDir) continue;
        const gameDir = path.join(appsDir, 'common', installDir);
        if (!isDirectory(gameDir) || isSteamAuxiliary(gameDir)) continue;

        // On Linux, prefer steam://rungameid for reliability (handles Proton/wrappers)
        let exe = pickSteamExecutable(gameDir, name);
        let launchOptions = null;
        if (!IS_WINDOWS && appId) {
          // Use steam protocol as the most reliable launcher on Linux
          exe = `steam://rungameid/${appId}`;
          launchOptions = { type: 'steam-uri', appId };
        }
        if (!exe) continue;
        const key = exe.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        games.push({ title: name, exe, launchOptions, appId: appId || null, installDir: gameDir });
      }
    }
  }
  return games;
};
