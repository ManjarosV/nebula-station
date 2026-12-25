import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { COVER_IMAGE_EXTENSIONS, DATA_FILES } from '../constants/app.js';
import {
  PC_GAME_BINARY_DIRS,
  PC_GAME_GENERIC_NAMES,
  PC_GAME_INFO_TIMEOUT_MS,
  PC_SYSTEM_ID,
} from '../constants/library.js';
import { MESSAGES } from '../constants/messages.js';
import { resolveDataPath } from '../core/app-paths.js';
import { resolveConfigPath, toPortablePath } from '../core/config-store.js';
import { readJsonFileOrDefault, writeJsonFile } from '../core/json-file.js';
import { saveExeIcon } from './exe-icon.js';
import { calculateGameId } from './rom-titles.js';
import { markGameRemoved, unmarkGameRemoved, isRemovedGame } from './removed-games.js';
import { isWindows as IS_WINDOWS } from '../../platform/index.js';

const ICON_EXTENSIONS = ['.png', '.ico'];
const MIN_SUGGESTED_TITLE_LENGTH = 2;
const PRODUCT_INFO_SCRIPT =
  '$v=(Get-Item -LiteralPath $env:PD_EXE).VersionInfo; [Console]::OutputEncoding=[Text.Encoding]::UTF8; @($v.ProductName,$v.FileDescription) -join "`n"';
const execFileAsync = promisify(execFile);

const isUriTarget = (value) => /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(String(value || '').trim());
const resolveIconDir = () => resolveDataPath('cache', 'icons');
const pathExists = (filePath) => Boolean(filePath) && fs.existsSync(filePath);
const readFileSizeOrZero = (filePath) => {
  try { return fs.statSync(filePath).size; } catch { return 0; }
};
const listPcGames = () => readJsonFileOrDefault(resolveDataPath(DATA_FILES.pcGames), []);
const savePcGames = (pcGames) => writeJsonFile(resolveDataPath(DATA_FILES.pcGames), pcGames);

export { listPcGames, savePcGames };

export const calculatePcGameId = (exePath) => {
  const raw = String(exePath || '').trim();
  if (isUriTarget(raw)) {
    // Stable ID for URIs (steam://rungameid/12345, etc.)
    const norm = raw.toLowerCase().replace(/\/+$/, '');
    return calculateGameId(norm);
  }
  return calculateGameId(path.resolve(raw).toLowerCase());
};

export const getPcGameProductNames = async (exePath) => {
  if (!IS_WINDOWS || isUriTarget(exePath)) return [];
  try {
    const { stdout } = await execFileAsync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', PRODUCT_INFO_SCRIPT],
      {
        windowsHide: true,
        timeout: PC_GAME_INFO_TIMEOUT_MS,
        maxBuffer: 512 * 1024,
        env: { ...process.env, PD_EXE: String(exePath) },
      },
    );
    return String(stdout || '')
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
  } catch {
    return [];
  }
};

export const mapPcGameToLibraryEntry = (pcGame, { fullPath, sizeBytes }) => ({
  id: pcGame.id,
  system: PC_SYSTEM_ID,
  native: true,
  path: pcGame.exe,
  file: isUriTarget(pcGame.exe) ? pcGame.exe : path.basename(fullPath),
  base: isUriTarget(pcGame.exe) ? (pcGame.title || pcGame.exe) : path.basename(fullPath, path.extname(fullPath)),
  title: pcGame.title,
  region: '',
  size: sizeBytes,
  added: pcGame.added || 0,
  source: pcGame.source || '',
  launchOptions: pcGame.launchOptions || '',
});

export const listPcLibraryEntries = () => {
  const games = listPcGames();
  const kept = [];
  let pruned = false;

  for (const pcGame of games) {
    const raw = String(pcGame.exe || '').trim();
    if (isUriTarget(raw)) {
      kept.push(pcGame);
      continue;
    }
    const fullPath = resolveConfigPath(raw);
    if (!fs.existsSync(fullPath)) {
      // Jogo desinstalado/removido do PC: sai da interface.
      // Não marca como "removido pelo usuário" — se reinstalar, pode voltar.
      pruned = true;
      continue;
    }
    kept.push(pcGame);
  }

  if (pruned) savePcGames(kept);

  return kept.map((pcGame) => {
    const raw = String(pcGame.exe || '').trim();
    const isUri = isUriTarget(raw);
    const fullPath = isUri ? raw : resolveConfigPath(raw);
    return mapPcGameToLibraryEntry(pcGame, { fullPath, sizeBytes: isUri ? 0 : readFileSizeOrZero(fullPath) });
  });
};

export const buildFallbackTitle = (exePath) => {
  const raw = String(exePath || '').trim();
  if (isUriTarget(raw)) {
    try {
      const u = new URL(raw);
      if (u.protocol === 'steam:') return `Steam App ${u.pathname.replace(/^\/+/, '') || u.host || ''}`.trim();
      return u.hostname || raw;
    } catch {
      return raw;
    }
  }
  const folderName = path.basename(path.dirname(raw));
  const baseName = path.basename(raw, path.extname(raw));
  return PC_GAME_BINARY_DIRS.test(folderName) ? baseName : folderName || baseName;
};

export const pickSuggestedTitle = (candidates) =>
  candidates.find(
    (candidate) =>
      candidate &&
      candidate.length >= MIN_SUGGESTED_TITLE_LENGTH &&
      !PC_GAME_GENERIC_NAMES.test(candidate),
  ) ?? candidates.find(Boolean) ?? '';

export const suggestPcGameTitle = async (exePath) => {
  const fullPath = resolveConfigPath(exePath);
  if (isUriTarget(exePath)) return buildFallbackTitle(exePath);
  const fallbackTitle = buildFallbackTitle(fullPath);
  const productNames = await getPcGameProductNames(fullPath);
  return pickSuggestedTitle([...productNames, fallbackTitle]);
};

export const suggestPcGameInfo = async (exePath) => {
  const raw = String(exePath || '').trim();
  const fullPath = isUriTarget(raw) ? raw : resolveConfigPath(raw);
  const folderName = isUriTarget(raw) ? '' : path.basename(path.dirname(fullPath));
  const baseName = isUriTarget(raw) ? buildFallbackTitle(raw) : path.basename(fullPath, path.extname(fullPath));
  const title = await suggestPcGameTitle(raw);
  return { title, folderName, baseName };
};

export const savePcGameIcon = async (gameId, exePath, readFileIcon, iconHint = '') => {
  if (isUriTarget(exePath) && !iconHint) return null;
  try {
    return await saveExeIcon({
      exePath: isUriTarget(exePath) ? '' : resolveConfigPath(exePath),
      iconDir: resolveIconDir(),
      iconId: gameId,
      readFileIcon,
      iconHint,
    });
  } catch {
    return null;
  }
};

const normalizeCreateArgs = (args) => {
  if (args.length === 1 && typeof args[0] === 'object' && args[0] && !Array.isArray(args[0])) {
    const o = args[0];
    return { exe: o.exePath || o.exe, title: o.title || o.name || '', readFileIcon: o.readFileIcon, now: o.now || Date.now(), allowRemoved: Boolean(o.allowRemoved), source: o.source || '', launchOptions: o.launchOptions || '', iconHint: o.iconPath || o.iconHint || o.icon || '' };
  }
  const [exe, title, readFileIcon, now = Date.now(), opts = {}] = args;
  return { exe, title, readFileIcon, now, allowRemoved: Boolean(opts?.allowRemoved), source: opts?.source || '', launchOptions: opts?.launchOptions || '', iconHint: opts?.iconPath || opts?.iconHint || opts?.icon || '' };
};

export const createPcGame = async (...args) => {
  const { exe, title, readFileIcon, now, allowRemoved, source, launchOptions, iconHint } = normalizeCreateArgs(args);
  const raw = String(exe || '').trim();
  if (!raw) return { ok: false, error: MESSAGES.pcExecutableNotFound };
  const isUri = isUriTarget(raw);
  const exePath = isUri ? raw : resolveConfigPath(raw);
  if (!isUri && !fs.existsSync(exePath)) return { ok: false, error: MESSAGES.pcExecutableNotFound };
  const gameId = calculatePcGameId(exePath);
  const removed = isRemovedGame({ id: gameId, filePath: exePath });
  if (removed && !allowRemoved) return { ok: false, error: 'removed', removed: true, id: gameId };
  if (removed && allowRemoved) unmarkGameRemoved({ id: gameId, filePath: exePath });
  const pcGames = listPcGames();
  const existingGame = pcGames.find((pcGame) => pcGame.id === gameId);
  const entry = { id: gameId, title, exe: isUri ? exePath : toPortablePath(exePath), added: existingGame?.added || now };
  if (source) entry.source = source;
  if (launchOptions) entry.launchOptions = launchOptions;
  const nextGames = existingGame
    ? pcGames.map((pcGame) => (pcGame.id === gameId ? { ...pcGame, ...entry } : pcGame))
    : [...pcGames, entry];
  savePcGames(nextGames);
  const icon = await savePcGameIcon(gameId, exePath, readFileIcon, iconHint);
  return { ok: true, id: gameId, existed: Boolean(existingGame), icon };
};

export const updatePcGame = (gameId, patch) => {
  const pcGames = listPcGames();
  const pcGame = pcGames.find((candidate) => candidate.id === gameId);
  if (!pcGame) return null;
  const updatedGame = {
    ...pcGame,
    ...(patch.title ? { title: patch.title } : {}),
    ...(patch.exe ? { exe: isUriTarget(patch.exe) ? patch.exe : toPortablePath(resolveConfigPath(patch.exe)) } : {}),
  };
  savePcGames(pcGames.map((candidate) => (candidate.id === gameId ? updatedGame : candidate)));
  return updatedGame;
};

export const removePcGame = (gameId) => {
  const pcGames = listPcGames();
  const game = pcGames.find((g) => g.id === gameId) ?? null;
  savePcGames(pcGames.filter((pcGame) => pcGame.id !== gameId));
  // Marca como removido para o scanner automático não reimportar.
  if (game) markGameRemoved({ id: gameId, filePath: game.exe });
  const generatedFiles = [
    ...ICON_EXTENSIONS.map((extension) => path.join(resolveIconDir(), gameId + extension)),
    ...COVER_IMAGE_EXTENSIONS.flatMap((extension) => [
      resolveDataPath('cache', 'covers', PC_SYSTEM_ID, gameId + extension),
      resolveDataPath('backgrounds', PC_SYSTEM_ID, gameId + extension),
    ]),
  ];
  for (const file of generatedFiles) fs.rmSync(file, { force: true });
};

export const findPcGameIconFile = (gameId) =>
  ICON_EXTENSIONS.map((extension) => path.join(resolveIconDir(), gameId + extension)).find((file) =>
    fs.existsSync(file),
  ) ?? null;

export const isPcGameRemoved = (exePath) => {
  const raw = String(exePath || '').trim();
  const full = isUriTarget(raw) ? raw : resolveConfigPath(raw);
  const id = calculatePcGameId(full);
  return isRemovedGame({ id, filePath: full });
};

export const deletePcGame = removePcGame;

export const readPcGameInfo = async (exe) => {
  const raw = String(exe || '').trim();
  const exePath = isUriTarget(raw) ? raw : resolveConfigPath(raw);
  return {
    exe: exePath,
    suggestedTitle: await suggestPcGameTitle(raw),
    exists: isUriTarget(raw) || fs.existsSync(exePath),
  };
};
