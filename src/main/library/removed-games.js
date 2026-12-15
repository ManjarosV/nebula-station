import fs from 'node:fs';
import path from 'node:path';
import { DATA_FILES } from '../constants/app.js';
import { resolveDataPath } from '../core/app-paths.js';
import { readJsonFileOrDefault, writeJsonFile } from '../core/json-file.js';

const FILE_NAME = 'removed.json';

const resolveFile = () => resolveDataPath(FILE_NAME);

const normalizeKey = (value) => String(value || '').trim().toLowerCase();
const normalizePath = (value) => {
  const raw = String(value || '').trim();
  if (!raw) return '';
  try {
    return fs.realpathSync.native(raw).toLowerCase();
  } catch {
    try {
      return path.resolve(raw).toLowerCase();
    } catch {
      return raw.toLowerCase();
    }
  }
};

export const removedKeyForPath = (filePath) => {
  const normalized = normalizePath(filePath);
  return normalized ? `path:${normalized}` : '';
};

export const removedKeyForId = (id) => {
  const normalized = normalizeKey(id);
  return normalized ? `id:${normalized}` : '';
};

const readState = () => {
  const data = readJsonFileOrDefault(resolveFile(), { keys: [] });
  const keys = Array.isArray(data?.keys) ? data.keys : [];
  return new Set(keys.map(normalizeKey).filter(Boolean));
};

const writeState = (set) => {
  const keys = [...set].filter(Boolean).sort();
  writeJsonFile(resolveFile(), { version: 1, keys });
};

export const isRemovedGame = ({ id, filePath }) => {
  const set = readState();
  const idKey = removedKeyForId(id);
  const pathKey = removedKeyForPath(filePath);
  return (idKey && set.has(idKey)) || (pathKey && set.has(pathKey));
};

export const markGameRemoved = ({ id, filePath, extraPaths = [] }) => {
  const set = readState();
  const keys = [removedKeyForId(id), removedKeyForPath(filePath), ...extraPaths.map(removedKeyForPath)];
  let changed = false;
  for (const key of keys) {
    if (key && !set.has(key)) {
      set.add(key);
      changed = true;
    }
  }
  if (changed) writeState(set);
  return changed;
};

export const unmarkGameRemoved = ({ id, filePath, extraPaths = [] }) => {
  const set = readState();
  const keys = [removedKeyForId(id), removedKeyForPath(filePath), ...extraPaths.map(removedKeyForPath)];
  let changed = false;
  for (const key of keys) {
    if (key && set.has(key)) {
      set.delete(key);
      changed = true;
    }
  }
  if (changed) writeState(set);
  return changed;
};

export const filterRemovedEntries = (entries, getId, getPath) => {
  const set = readState();
  return entries.filter((entry) => {
    const idKey = removedKeyForId(getId(entry));
    const pathKey = removedKeyForPath(getPath(entry));
    return !((idKey && set.has(idKey)) || (pathKey && set.has(pathKey)));
  });
};

export const removedKeySet = () => readState();

export const clearRemovedGames = () => {
  writeState(new Set());
  return { ok: true };
};

export const countRemovedGames = () => readState().size;
