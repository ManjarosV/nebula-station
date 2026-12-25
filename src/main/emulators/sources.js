const isLinux = process.platform === 'linux';

export const EMULATOR_SOURCES = {
  duckstation: {
    github: 'stenzek/duckstation',
    asset: isLinux ? /(linux|appimage).*(x64|amd64|x86_64).*(\.zip|\.AppImage|\.tar\.xz|\.tar\.gz)$/i : /windows-x64-release\.zip$/i,
    exe: isLinux ? /^(duckstation-qt|DuckStation-.*\.AppImage)$/i : /^duckstation-qt.*\.exe$/i,
    portable: ['portable.txt'],
  },
  pcsx2: {
    github: 'PCSX2/pcsx2',
    asset: isLinux ? /(linux|appimage).*(x64|amd64|x86_64).*(\.AppImage|\.tar\.xz|\.tar\.gz|\.zip)$/i : /windows-x64-Qt\.7z$/i,
    exe: isLinux ? /^(pcsx2-qt|PCSX2-.*\.AppImage)$/i : /^pcsx2-qt\.exe$/i,
    portable: ['portable.ini'],
  },
  ppsspp: {
    github: 'hrydgard/ppsspp',
    asset: isLinux ? /(linux|appimage).*(x64|amd64|x86_64).*(\.AppImage|\.zip|\.tar\.gz)$/i : /Windows-x64\.zip$/i,
    exe: isLinux ? /^(PPSSPPSDL|PPSSPPQt|PPSSPP-.*\.AppImage)$/i : /^PPSSPPWindows64\.exe$/i,
    portable: [],
  },
  melonds: {
    github: 'melonDS-emu/melonDS',
    asset: isLinux ? /(linux|ubuntu).*(x86_64|amd64).*(\.zip|\.AppImage|\.tar\.xz|\.tar\.gz)$/i : /windows-x86_64\.zip$/i,
    exe: isLinux ? /^(melonDS|melonDS-.*\.AppImage)$/i : /^melonDS\.exe$/i,
    portable: ['portable'],
  },
  dolphin: {
    github: 'dolphin-emu/dolphin',
    asset: isLinux ? /(linux|appimage|x86_64).*(\.AppImage|\.tar\.xz|\.tar\.gz|\.zip)$/i : /x64\.7z$/i,
    exe: isLinux ? /^(dolphin-emu|dolphin-emu-.*\.AppImage|Dolphin_.*\.AppImage)$/i : /^Dolphin\.exe$/i,
    portable: ['portable.txt'],
  },
  mgba: {
    github: 'mgba-emu/mgba',
    asset: isLinux ? /(linux|ubuntu|appimage).*(x64|x86_64|amd64).*(\.AppImage|\.tar\.xz|\.tar\.gz|\.7z|\.zip)$/i : /win64\.7z$/i,
    exe: isLinux ? /^(mGBA|mgba-qt|mGBA-.*\.AppImage)$/i : /^mGBA\.exe$/i,
    portable: ['portable.ini'],
  },
  mesen: {
    github: 'SourMesen/Mesen2',
    asset: isLinux ? /(linux|x64).*(\.AppImage|\.zip|\.tar\.gz)$/i : /Windows\.zip$/i,
    exe: isLinux ? /^(Mesen|Mesen2|Mesen.*\.AppImage)$/i : /^Mesen\.exe$/i,
    portable: ['settings.json'],
  },
  snes9x: {
    github: 'snes9xgit/snes9x',
    asset: isLinux ? /(linux|x86_64|appimage).*(\.AppImage|\.tar\.xz|\.tar\.gz|\.zip)$/i : /win32-x64\.zip$/i,
    exe: isLinux ? /^(snes9x-gtk|snes9x|Snes9x.*\.AppImage)$/i : /^snes9x-x64\.exe$/i,
    portable: ['portable.txt'],
  },
  ares: {
    github: 'ares-emulator/ares',
    asset: isLinux ? /(linux|ubuntu|x86_64).*(\.tar\.gz|\.zip|\.AppImage)$/i : /windows-x64\.zip$/i,
    exe: isLinux ? /^(ares|ares-.*\.AppImage)$/i : /^ares\.exe$/i,
    portable: [],
  },
  rmg: {
    github: 'Rosalie241/RMG',
    asset: isLinux ? /(Portable-Linux64|linux64|linux-x64).*(\.tar\.gz|\.AppImage|\.zip)$/i : /Portable-Windows64.*\.zip$/i,
    exe: isLinux ? /^(RMG|RosaliesMupenGui|RMG-.*\.AppImage)$/i : /^RMG\.exe$/i,
    portable: ['portable.txt', 'Config'],
  },
  flycast: {
    github: 'flyinghead/flycast',
    asset: isLinux ? /(linux|x86_64).*(\.zip|\.tar\.gz|\.AppImage)$/i : /win64\.zip$/i,
    exe: isLinux ? /^(flycast|flycast-x86_64|flycast.*\.AppImage)$/i : /^flycast\.exe$/i,
    portable: ['emu.cfg'],
  },
  cemu: {
    github: 'cemu-project/Cemu',
    asset: isLinux ? /(linux|ubuntu|appimage).*(x86_64|x64).*(\.AppImage|\.tar\.gz|\.zip)$/i : /windows-x64\.zip$/i,
    exe: isLinux ? /^(Cemu|Cemu_release|Cemu.*\.AppImage)$/i : /^Cemu\.exe$/i,
    portable: ['portable'],
  },
  azahar: {
    github: 'azahar-emu/azahar',
    asset: isLinux ? /(linux|x86_64|appimage).*(\.AppImage|\.tar\.gz|\.zip)$/i : /windows-msvc\.zip$/i,
    exe: isLinux ? /^(azahar|azahar-room|azahar.*\.AppImage)$/i : /^azahar\.exe$/i,
    portable: ['user'],
  },
  xemu: {
    github: 'xemu-project/xemu',
    asset: isLinux ? /(linux|x86_64|appimage).*(\.AppImage|\.tar\.gz|\.zip)$/i : /win-x86_64-release\.zip$/i,
    exe: isLinux ? /^(xemu|xemu-.*\.AppImage)$/i : /^xemu\.exe$/i,
    portable: ['xemu.toml'],
  },
  rpcs3: {
    github: 'RPCS3/rpcs3-binaries-linux',
    asset: isLinux ? /(linux64|appimage|x86_64).*(\.AppImage|\.tar\.gz|\.zip)$/i : /win64\.7z$/i,
    exe: isLinux ? /^(rpcs3|rpcs3-.*\.AppImage|RPCS3.*\.AppImage)$/i : /^rpcs3\.exe$/i,
    portable: ['portable.txt'],
  },
  shadps4: {
    github: 'shadps4-emu/shadPS4',
    asset: isLinux ? /(linux|qt|x86_64).*(\.zip|\.tar\.gz|\.AppImage)$/i : /win64-qt.*\.zip$/i,
    exe: isLinux ? /^(shadps4-qt|shadPS4|shadps4.*\.AppImage)$/i : /^shadPS4\.exe$/i,
    portable: ['user'],
  },
};

export const findEmulatorSource = (emulatorId) => EMULATOR_SOURCES[emulatorId] ?? null;

export const formatSourceLabel = (source) => {
  if (!source) return '';
  if (source.ra) return 'retroachievements.org';
  if (source.github) return `github.com/${source.github}`;
  if (source.page) return new URL(source.page).hostname;
  return '';
};
