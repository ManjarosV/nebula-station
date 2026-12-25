import { CUSTOM_AVATAR_PREFIX } from '../constants/app.js';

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

const isWindowsExePath = (value = '') => /\.exe$/i.test(String(value)) || String(value).includes('\\');

const withMissingCatalogEmulators = (systems, catalogSystems) => {
  let hasChanged = false;
  const nextSystems = systems.map((system) => {
    const catalogSystem = catalogSystems.find((candidate) => candidate.id === system.id);
    if (!catalogSystem) return system;
    const missingEmulators = catalogSystem.emulators.filter(
      (emulator) => !system.emulators.some((existing) => existing.id === emulator.id),
    );
    let emulators = missingEmulators.length ? [...system.emulators, ...missingEmulators] : system.emulators;
    if (missingEmulators.length) hasChanged = true;

    // On Linux, heal legacy Windows-only emulator paths and drop obsolete Windows-only entries.
    if (process.platform !== 'win32') {
      const beforeLen = emulators.length;
      emulators = emulators.filter((emulator) => {
        const inCatalog = catalogSystem.emulators.some((candidate) => candidate.id === emulator.id);
        // Keep catalog emulators and any custom non-Windows emulator the user may have added.
        return inCatalog || !isWindowsExePath(emulator.exe);
      });
      if (emulators.length !== beforeLen) hasChanged = true;

      emulators = emulators.map((emulator) => {
        const catalogEmu = catalogSystem.emulators.find((candidate) => candidate.id === emulator.id);
        if (!catalogEmu) return emulator;
        if (!isWindowsExePath(emulator.exe) && emulator.exe === catalogEmu.exe) return emulator;
        // Sync catalog emulator to Linux-safe default path/args.
        if (isWindowsExePath(emulator.exe) || (catalogEmu && emulator.exe !== catalogEmu.exe && isWindowsExePath(catalogEmu.exe) === false && isWindowsExePath(emulator.exe))) {
          hasChanged = true;
          return { ...emulator, name: catalogEmu.name, exe: catalogEmu.exe, args: emulator.args && !emulator.args.includes('\\') ? emulator.args : catalogEmu.args };
        }
        return emulator;
      });
      // Ensure defaultEmulator points to an existing emulator.
      if (emulators.length && !emulators.some((e) => e.id === system.defaultEmulator)) {
        hasChanged = true;
        const nextDefault = catalogSystem.defaultEmulator && emulators.some((e) => e.id === catalogSystem.defaultEmulator)
          ? catalogSystem.defaultEmulator
          : emulators[0].id;
        return { ...system, emulators, defaultEmulator: nextDefault };
      }
    }

    if (!hasChanged && emulators === system.emulators) return system;
    return { ...system, emulators };
  });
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
}) => {
  if (!savedConfig) return { config: defaultConfig, hasChanged: true };

  const mergedConfig = mergeWithDefaults(savedConfig, defaultConfig);
  const catalogResult = withMissingCatalogEmulators(mergedConfig.systems, catalogSystems);
  const hasStaleAvatar = isMissingBundledAvatar(mergedConfig.avatar, avatarFileNames);
  const isPcLike = (system) =>
    system?.id === pcSystem.id ||
    system?.id === 'windows' ||
    system?.native === true ||
    (typeof system?.name === 'string' && /PC\s*\(Windows\)/i.test(system.name));
  const hasPcSystem = catalogResult.systems.some((system) => system.id === pcSystem.id);

  let pcSystemNormalized = false;
  const baseSystems = hasPcSystem ? catalogResult.systems : [...catalogResult.systems, pcSystem];
  const normalizedSystems = [];
  let seenPc = false;
  for (const system of baseSystems) {
    if (!isPcLike(system)) {
      normalizedSystems.push(system);
      continue;
    }
    // merge any legacy "windows"/PC entry into the single canonical PC system
    if (seenPc) { pcSystemNormalized = true; continue; }
    seenPc = true;
    const next = {
      ...system,
      id: pcSystem.id,
      native: true,
      bios: false,
      name: pcSystem.name,
      shortName: pcSystem.shortName,
      color: pcSystem.color,
      extensions: Array.isArray(system.extensions) ? system.extensions : pcSystem.extensions,
    };
    if (JSON.stringify(next) !== JSON.stringify(system)) pcSystemNormalized = true;
    normalizedSystems.push(next);
  }
  if (!seenPc) {
    normalizedSystems.push(pcSystem);
    pcSystemNormalized = true;
  }

  // Fast boot: migrate untouched legacy defaults (1800/1200) to instant boot.
  const legacyBootDefaults = mergedConfig.bootDurationMs === 1800 && mergedConfig.preparationMinMs === 1200;
  const config = {
    ...mergedConfig,
    avatar: hasStaleAvatar
      ? pickFallbackAvatar(defaultConfig.avatar, avatarFileNames)
      : mergedConfig.avatar,
    systems: normalizedSystems,
    ...(legacyBootDefaults ? { bootDurationMs: 0, preparationMinMs: 0 } : {}),
  };

  return { config, hasChanged: catalogResult.hasChanged || hasStaleAvatar || !hasPcSystem || pcSystemNormalized || legacyBootDefaults };
};
