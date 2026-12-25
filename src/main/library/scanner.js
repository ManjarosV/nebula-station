import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isWindows } from '../../platform/index.js';
import { DATA_FILES } from '../constants/app.js';
import { MAX_ROM_SCAN_DEPTH, TITLE_LOCALE } from '../constants/library.js';
import { resolveDataPath } from '../core/app-paths.js';
import { getConfig, resolveConfigPath, toPortablePath } from '../core/config-store.js';
import { readJsonFileOrDefault, writeJsonFile } from '../core/json-file.js';
import { listPcLibraryEntries } from './pc-games.js';
import { readPlaylistReferences } from './playlist-references.js';
import {
  calculateGameId,
  findRegion,
  formatGameTitle,
  removeInvalidFilenameCharacters,
} from './rom-titles.js';
import { readFolderGame } from './sfo.js';

export const normalizeExtensions = (extensions) =>
  new Set(
    (extensions ?? []).map((extension) =>
      (extension.startsWith('.') ? extension : `.${extension}`).toLowerCase(),
    ),
  );

const normalizeDirKey = (dir) => path.resolve(String(dir || '')).trim().toLowerCase();

// Aliases por sistema para auto-descoberta de pastas comuns de ROMs.
// Conservador: só nomes que mapeiam claramente para o sistema.
const SYSTEM_DIR_ALIASES = {
  psx: ['psx', 'ps1', 'psone', 'playstation', 'sony playstation', 'sony - playstation'],
  ps2: ['ps2', 'playstation2', 'playstation 2', 'sony playstation 2', 'sony - playstation 2'],
  ps3: ['ps3', 'playstation3', 'playstation 3', 'sony playstation 3', 'sony - playstation 3'],
  psp: ['psp', 'playstation portable', 'sony psp', 'sony - playstation portable'],
  psvita: ['psvita', 'vita', 'ps vita', 'playstation vita', 'sony - playstation vita'],
  nds: ['nds', 'ds', 'nintendo ds', 'nintendo - nintendo ds'],
  '3ds': ['3ds', 'nintendo 3ds', 'nintendo - nintendo 3ds'],
  gba: ['gba', 'gameboy advance', 'game boy advance', 'nintendo - game boy advance'],
  gbc: ['gbc', 'gameboy color', 'game boy color', 'nintendo - game boy color'],
  gb: ['gb', 'gameboy', 'game boy', 'nintendo - game boy'],
  nes: ['nes', 'famicom', 'nintendo - nintendo entertainment system'],
  snes: ['snes', 'sfc', 'super nintendo', 'nintendo - super nintendo entertainment system'],
  n64: ['n64', 'nintendo 64', 'nintendo - nintendo 64'],
  gc: ['gc', 'gamecube', 'ngc', 'nintendo gamecube', 'nintendo - gamecube'],
  wii: ['wii', 'nintendo wii', 'nintendo - wii'],
  wiiu: ['wiiu', 'wii u', 'nintendo wii u', 'nintendo - wii u'],
  switch: ['switch', 'nsw', 'nintendo switch', 'nintendo - nintendo switch'],
  genesis: ['genesis', 'megadrive', 'mega drive', 'md', 'sega - mega drive - genesis'],
  dreamcast: ['dreamcast', 'dc', 'sega - dreamcast'],
  saturn: ['saturn', 'sega saturn', 'sega - saturn'],
  sms: ['sms', 'master system', 'sega - master system - mark iii'],
  gg: ['gg', 'game gear', 'sega - game gear'],
  pce: ['pce', 'pcengine', 'pc engine', 'turbografx', 'turbografx-16', 'nec - pc engine - turbografx 16'],
  neogeo: ['neogeo', 'neo geo', 'snk - neo geo'],
  mame: ['mame', 'arcade'],
};

const getSystemAliases = (system) => {
  const base = [
    system?.id,
    system?.shortName,
    system?.name,
    ...(SYSTEM_DIR_ALIASES[system?.id] || []),
  ];
  const out = new Set();
  for (const value of base) {
    const normalized = String(value || '').trim().toLowerCase();
    if (normalized) out.add(normalized);
  }
  return out;
};

const listExistingFixedDrives = () => {
  if (!isWindows) return [];
  const drives = [];
  for (let code = 67; code <= 90; code += 1) {
    // C..Z
    const letter = String.fromCharCode(code);
    const root = `${letter}:\\`;
    try {
      if (fsSync.existsSync(root)) drives.push(root);
    } catch {
      // ignora
    }
  }
  return drives;
};

const safeReaddir = (dir) => {
  try {
    return fsSync.readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
};

const isDir = (dir) => {
  try {
    return fsSync.statSync(dir).isDirectory();
  } catch {
    return false;
  }
};

const collectRomBaseCandidates = () => {
  const home = os.homedir();
  const bases = new Set();
  const add = (dir) => {
    if (!dir) return;
    try {
      if (isDir(dir)) bases.add(path.resolve(dir));
    } catch {
      // ignora
    }
  };

  // Home comuns
  add(path.join(home, 'ROMs'));
  add(path.join(home, 'Roms'));
  add(path.join(home, 'roms'));
  add(path.join(home, 'Documents', 'ROMs'));
  add(path.join(home, 'Documents', 'roms'));
  add(path.join(home, 'Emulation', 'roms'));
  add(path.join(home, 'EmulationStation', 'roms'));
  add(path.join(home, '.emulationstation', 'roms'));

  // Raízes de drives fixos (candidatos conhecidos, sem varredura cega)
  for (const root of listExistingFixedDrives()) {
    add(path.join(root, 'ROMs'));
    add(path.join(root, 'Roms'));
    add(path.join(root, 'roms'));
    add(path.join(root, 'Emulation', 'roms'));
    add(path.join(root, 'EmulationStation', 'roms'));
    add(path.join(root, 'EmuDeck', 'EmulationStation-DE', 'ROMs'));
    add(path.join(root, 'RetroBat', 'roms'));
    add(path.join(root, 'Games', 'ROMs'));
    add(path.join(root, 'Games', 'roms'));
    add(path.join(root, 'Jogos', 'ROMs'));
    add(path.join(root, 'Jogos', 'roms'));
  }

  // RetroArch comum (Windows)
  const appData = process.env.APPDATA || path.join(home, 'AppData', 'Roaming');
  add(path.join(appData, 'RetroArch', 'downloads'));

  return [...bases];
};

const collectCommonRomDirsForSystem = (system, romBases) => {
  const aliases = getSystemAliases(system);
  if (!aliases.size) return [];
  const found = [];
  for (const base of romBases) {
    // Caso 1: a própria base tem nome do sistema (raro, mas seguro)
    const baseName = path.basename(base).toLowerCase();
    if (aliases.has(baseName)) {
      found.push(base);
      continue;
    }
    // Caso 2: subpasta direta cujo nome bate com alias do sistema
    for (const entry of safeReaddir(base)) {
      if (!entry.isDirectory()) continue;
      const name = entry.name.toLowerCase();
      if (aliases.has(name)) {
        found.push(path.join(base, entry.name));
      }
    }
  }
  return found;
};

const resolveRomDirs = (system) => {
  const dirs = [];
  const seen = new Set();
  const add = (dir, { mustExist = true } = {}) => {
    if (!dir) return;
    const resolved = path.resolve(dir);
    const key = normalizeDirKey(resolved);
    if (!key || seen.has(key)) return;
    if (mustExist && !isDir(resolved)) return;
    seen.add(key);
    dirs.push(resolved);
  };

  // 1) Pastas configuradas (comportamento original) — sempre respeitadas.
  for (const romDir of system.romDirs ?? []) {
    add(resolveConfigPath(romDir), { mustExist: true });
  }

  // 2) Auto-descoberta em locais comuns (somente leitura de caminhos conhecidos).
  //    Não varre o disco inteiro; só testa candidatos e subpastas de 1 nível.
  const romBases = collectRomBaseCandidates();
  for (const dir of collectCommonRomDirsForSystem(system, romBases)) {
    add(dir, { mustExist: true });
  }

  return dirs;
};

const listRomFiles = async ({ dir, extensions, gameFileNames, depth }) => {
  let entries;
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  const files = [];
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (depth > 0) {
        files.push(
          ...(await listRomFiles({ dir: fullPath, extensions, gameFileNames, depth: depth - 1 })),
        );
      }
      continue;
    }
    const isRom =
      extensions.has(path.extname(entry.name).toLowerCase()) ||
      gameFileNames.has(entry.name.toLowerCase());
    if (isRom) files.push(fullPath);
  }
  return files;
};

const listReferencedFiles = async (files) => {
  const referencedFiles = new Set();
  for (const file of files) {
    for (const reference of await readPlaylistReferences(file)) {
      referencedFiles.add(reference.toLowerCase());
    }
  }
  return referencedFiles;
};

const buildRomEntry = async ({ system, file, gameFileNames }) => {
  const folderGame = gameFileNames.has(path.basename(file).toLowerCase())
    ? await readFolderGame(file)
    : null;
  const baseName = folderGame
    ? removeInvalidFilenameCharacters(folderGame.title)
    : path.basename(file, path.extname(file));
  const fileStats = await fs.stat(file).catch(() => null);
  const portablePath = toPortablePath(file);
  return {
    id: calculateGameId(`${system.id}|${portablePath.toLowerCase()}`),
    system: system.id,
    path: portablePath,
    file: folderGame ? folderGame.folder : path.basename(file),
    base: baseName,
    title: folderGame ? folderGame.title : formatGameTitle(baseName),
    region: findRegion(baseName),
    size: fileStats ? fileStats.size : 0,
    added: fileStats ? Math.round(fileStats.birthtimeMs || fileStats.mtimeMs) : 0,
  };
};

const listSystemGames = async (system) => {
  if (system.native) return listPcLibraryEntries();
  const extensions = normalizeExtensions(system.extensions);
  const gameFileNames = new Set((system.gameFiles ?? []).map((name) => name.toLowerCase()));
  const files = [];
  for (const romDir of resolveRomDirs(system)) {
    files.push(
      ...(await listRomFiles({
        dir: romDir,
        extensions,
        gameFileNames,
        depth: MAX_ROM_SCAN_DEPTH,
      })),
    );
  }
  const referencedFiles = await listReferencedFiles(files);
  const games = [];
  for (const file of files) {
    if (referencedFiles.has(file.toLowerCase())) continue;
    games.push(await buildRomEntry({ system, file, gameFileNames }));
  }
  return games;
};

const compareGameTitles = (firstGame, secondGame) =>
  firstGame.title.localeCompare(secondGame.title, TITLE_LOCALE, { sensitivity: 'base' });

export const scanLibrary = async (now = Date.now()) => {
  const games = [];
  for (const system of getConfig().systems) {
    if (system.enabled === false) continue;
    games.push(...(await listSystemGames(system)));
  }
  const sortedGames = [...games].sort(compareGameTitles);
  writeJsonFile(resolveDataPath(DATA_FILES.library), { scannedAt: now, games: sortedGames });
  return sortedGames;
};

const isExistingGamePath = (game) => {
  const raw = String(game?.path || game?.romPath || game?.file || '').trim();
  if (!raw) return true; // keep entries without path (shouldn't happen)
  try {
    return fsSync.existsSync(path.resolve(raw));
  } catch {
    return false;
  }
};

export const loadCachedLibrary = () => {
  const games = readJsonFileOrDefault(resolveDataPath(DATA_FILES.library), { games: [] }).games ?? [];
  // Drop stale entries whose target file no longer exists (uninstalled/removed from disk).
  return Array.isArray(games) ? games.filter(isExistingGamePath) : [];
};
