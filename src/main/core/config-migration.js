import { CUSTOM_AVATAR_PREFIX } from '../constants/app.js';
import fs from 'node:fs';
import path from 'node:path';

const MERGED_SECTIONS = [
  'killCombo',
  'homeCombo',
  'optimize',
  'trophies',
  'appearance',
  'authWindow',
];

const mergeWithDefaults = (savedConfig, defaultConfig) => {
  const mergedSections = Object.fromEntries(
    MERGED_SECTIONS.map((section) => [
      section,
      { ...defaultConfig[section], ...(savedConfig[section] ?? {}) },
    ]),
  );
  return {
    ...defaultConfig,
    ...savedConfig,
    ...mergedSections,
    systems: Array.isArray(savedConfig.systems) ? savedConfig.systems : defaultConfig.systems,
  };
};

const isWindowsExe = (exe) => typeof exe === 'string' && /\.exe$/i.test(exe.trim());

const resolveMaybe = (baseDir, exe) => {
  if (!exe || typeof exe !== 'string') return '';
  const t = exe.trim();
  if (!t) return '';
  return path.isAbsolute(t) ? t : path.join(baseDir, t);
};

const mergeEmulatorsForLinux = (savedEmulators, catalogEmulators, baseDir) => {
  const saved = Array.isArray(savedEmulators) ? savedEmulators : [];
  const merged = catalogEmulators.map((cat) => {
    const prev = saved.find((e) => e && e.id === cat.id);
    if (!prev) return { ...cat };
    // Preserve a custom exe if it exists on disk (user configured) and is not a stale windows default
    const prevExe = typeof prev.exe === 'string' ? prev.exe : '';
    const prevResolved = resolveMaybe(baseDir, prevExe);
    const prevExists = prevResolved && fs.existsSync(prevResolved);
    const prevIsCustom = prevExists && prevExe !== cat.exe;
    // If previous exe is a windows .exe but we're on linux, prefer catalog linux exe
    const keepExe = prevIsCustom ? prevExe : (isWindowsExe(prevExe) ? cat.exe : (prevExe || cat.exe));
    // If the kept exe is the catalog one but user had a real existing custom path, keep custom
    const finalExe = (prevIsCustom ? prevExe : keepExe);
    return {
      ...cat,
      ...prev,
      // force catalog identity/args/name defaults for linux (args may differ on linux)
      id: cat.id,
      name: cat.name,
      args: (prevIsCustom && prev.args && !isWindowsExe(prevExe)) ? prev.args : cat.args,
      exe: finalExe,
    };
  });
  // Drop emulators not in linux catalog (windows-only ones) - this is intentional per user request
  return merged;
};

const syncCatalogSystems = (systems, catalog, baseDir) => {
  let hasChanged = false;
  const systemsById = new Map((Array.isArray(systems) ? systems : []).map((s) => [s.id, s]));
  const nextSystems = catalog.map((catalogSystem) => {
    const savedSystem = systemsById.get(catalogSystem.id);
    if (!savedSystem) {
      hasChanged = true;
      return { ...catalogSystem };
    }
    const mergedEmus = mergeEmulatorsForLinux(savedSystem.emulators, catalogSystem.emulators, baseDir);
    const oldEmus = Array.isArray(savedSystem.emulators) ? savedSystem.emulators : [];
    const emusChanged = JSON.stringify(mergedEmus) !== JSON.stringify(oldEmus);
    // also refresh metadata from catalog (extensions/gameFiles/thumbnailsRepo/defaultEmulator) but keep user prefs
    const next = {
      ...catalogSystem,
      ...savedSystem,
      // catalog-owned fields (linux-correct)
      name: catalogSystem.name,
      shortName: catalogSystem.shortName,
      color: catalogSystem.color,
      extensions: catalogSystem.extensions,
      gameFiles: catalogSystem.gameFiles,
      thumbnailsRepo: catalogSystem.thumbnailsRepo,
      bios: catalogSystem.bios,
      // user-owned preferences
      enabled: typeof savedSystem.enabled === 'boolean' ? savedSystem.enabled : catalogSystem.enabled,
      romDirs: Array.isArray(savedSystem.romDirs) && savedSystem.romDirs.length ? savedSystem.romDirs : catalogSystem.romDirs,
      defaultEmulator: catalogSystem.emulators.some((e) => e.id === savedSystem.defaultEmulator)
        ? savedSystem.defaultEmulator
        : catalogSystem.defaultEmulator,
      emulators: mergedEmus,
    };
    if (emusChanged || JSON.stringify(next) !== JSON.stringify(savedSystem)) hasChanged = true;
    return next;
  });
  // Keep pc system from saved if present and not in catalog (handled by caller) but drop unknown non-catalog systems
  // (intentional: removes windows-only leftovers)
  const catalogIds = new Set(catalog.map((s) => s.id));
  for (const s of (Array.isArray(systems) ? systems : [])) {
    if (!catalogIds.has(s.id) && s.id === 'pc') {
      // keep pc if not in catalog (caller will ensure)
    } else if (!catalogIds.has(s.id)) {
      hasChanged = true; // dropped
    }
  }
  return { systems: nextSystems, hasChanged };
};

const isMissingBundledAvatar = (avatar, avatarFileNames) =>
  Boolean(avatar) && !avatar.startsWith(CUSTOM_AVATAR_PREFIX) && !avatarFileNames.includes(avatar);

const pickFallbackAvatar = (defaultAvatar, avatarFileNames) =>
  avatarFileNames.includes(defaultAvatar) ? defaultAvatar : (avatarFileNames[0] ?? '');

export const migrateConfig = ({
  savedConfig,
  defaultConfig,
  catalogSystems,
  pcSystem,
  avatarFileNames,
  baseDir,
}) => {
  if (!savedConfig) return { config: defaultConfig, hasChanged: true };

  const mergedConfig = mergeWithDefaults(savedConfig, defaultConfig);
  // Ensure pc system is in catalog for sync purposes
  const catalogWithPc = catalogSystems.some((s) => s.id === pcSystem.id)
    ? catalogSystems
    : [...catalogSystems, pcSystem];
  const catalogResult = syncCatalogSystems(mergedConfig.systems, catalogWithPc, baseDir || process.cwd());
  const hasStaleAvatar = isMissingBundledAvatar(mergedConfig.avatar, avatarFileNames);
  const hasPcSystem = catalogResult.systems.some((system) => system.id === pcSystem.id);

  const config = {
    ...mergedConfig,
    avatar: hasStaleAvatar
      ? pickFallbackAvatar(defaultConfig.avatar, avatarFileNames)
      : mergedConfig.avatar,
    systems: hasPcSystem ? catalogResult.systems : [...catalogResult.systems, pcSystem],
  };

  return { config, hasChanged: catalogResult.hasChanged || hasStaleAvatar || !hasPcSystem };
};
