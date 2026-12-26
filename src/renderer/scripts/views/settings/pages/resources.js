import { settingActionRow } from '../setting-rows.js';
import { invokeMain } from '../../../core/api.js';

const RESOURCES = [
  { label: 'DuckStation (PS1) - site oficial', desc: 'Emulador de PlayStation 1', url: 'https://www.duckstation.org/' },
  { label: 'PCSX2 (PS2) - site oficial', desc: 'Emulador de PlayStation 2', url: 'https://pcsx2.net/' },
  { label: 'PPSSPP (PSP) - site oficial', desc: 'Emulador de PSP', url: 'https://www.ppsspp.org/' },
  { label: 'Dolphin (GC/Wii) - site oficial', desc: 'Emulador de GameCube e Wii', url: 'https://dolphin-emu.org/' },
  { label: 'melonDS (NDS) - site oficial', desc: 'Emulador de Nintendo DS', url: 'https://melonds.kuribo64.net/' },
  { label: 'mGBA (GBA) - site oficial', desc: 'Emulador de Game Boy Advance', url: 'https://mgba.io/' },
  { label: 'Azahar (3DS) - site oficial', desc: 'Emulador de Nintendo 3DS', url: 'https://azahar-emu.org/' },
  { label: 'RMG (N64) - projeto', desc: "Rosalie's Mupen GUI (Nintendo 64)", url: 'https://github.com/Rosalie241/RMG' },
  { label: 'Flycast (Dreamcast) - projeto', desc: 'Emulador de Dreamcast/arcade Sega', url: 'https://github.com/flyinghead/flycast' },
  { label: 'Snes9x (SNES) - site oficial', desc: 'Emulador de Super Nintendo', url: 'https://www.snes9x.com/' },
  { label: 'Mesen2 (NES/GB) - site oficial', desc: 'Emulador multi-sistema (NES/GB/GBC etc.)', url: 'https://www.mesen.ca/' },
  { label: 'SameBoy (GB/GBC) - site oficial', desc: 'Emulador de Game Boy / Color', url: 'https://sameboy.github.io/' },
  { label: 'ares (multi-sistema) - site oficial', desc: 'Emulador multi-sistema (inclui Mega Drive)', url: 'https://ares-emu.net/' },
  { label: 'Mednafen - site oficial', desc: 'Emulador multi-sistema (inclui Saturn)', url: 'https://mednafen.github.io/' },
  { label: 'RetroAchievements', desc: 'Conquistas para jogos retro (conta e compatibilidade)', url: 'https://retroachievements.org/' },
  { label: 'ROMs Homebrew / Jogos livres (PDRoms)', desc: 'Homebrew e jogos gratuitos/legalmente distribuidos', url: 'https://pdroms.de/' },
  { label: 'Homebrew (GameBrew)', desc: 'Catalogo de homebrew por plataforma', url: 'https://www.gamebrew.org/' },
  { label: 'Guia: como fazer dump das suas ROMs (ripping.guide)', desc: 'Guia comunitario para backup legal dos seus jogos', url: 'https://ripping.guide/' },
];

const ROOMS = [
  { label: 'RetroArch Netplay Lobby (salas)', desc: 'Lista de salas online para jogos com RetroArch/netplay', url: 'https://lobby.libretro.com/' },
  { label: 'Fightcade (salas arcade/netplay)', desc: 'Plataforma para netplay em jogos de arcade (FBNeo)', url: 'https://www.fightcade.com/' },
  { label: 'Dolphin Netplay (guia oficial)', desc: 'Como hospedar/entrar em sessões netplay no Dolphin', url: 'https://dolphin-emu.org/docs/guides/netplay-guide/' },
  { label: 'PPSSPP Multiplayer (Ad-Hoc)', desc: 'Guia oficial para jogar PSP em rede (Ad-Hoc/servidores)', url: 'https://www.ppsspp.org/docs/multiplayer/adhoc/' },
  { label: 'Slippi (Melee netplay)', desc: 'Netplay para Super Smash Bros. Melee (com Dolphin/Slippi)', url: 'https://slippi.gg/' },
  { label: 'Flycast Dojo (netplay)', desc: 'Versão do Flycast focada em netplay/rollback para arcade/DC', url: 'https://github.com/blueminder/flycast-dojo' },
];

export const buildResourcesRows = () => `
  <p class="set-subtitle">Recursos legais e uteis</p>
  <div class="card" style="padding:12px 14px; margin:8px 0 12px 0; line-height:1.45; opacity:.92;">
    Aqui ficam apenas links <b>legais/uteis</b> (sites oficiais de emuladores, homebrew/jogos livres, guias de dump dos seus proprios jogos e salas/netplay).
    O Nebula nao inclui catalogo de ROMs pirateadas.
  </div>
  ${RESOURCES.map((item) =>
    settingActionRow({
      action: 'openResourceUrl',
      label: item.label,
      desc: item.desc,
      value: 'Abrir',
      args: { url: item.url },
    }),
  ).join('')}
  <p class="set-subtitle" style="margin-top:18px;">Salas / Netplay (rooms)</p>
  <div class="card" style="padding:12px 14px; margin:8px 0 12px 0; line-height:1.45; opacity:.92;">
    Acesso rapido a sites/listas de salas para jogar online pelos emuladores (netplay). As salas dependem do emulador/jogo e de configuracao correta.
  </div>
  ${ROOMS.map((item) =>
    settingActionRow({
      action: 'openResourceUrl',
      label: item.label,
      desc: item.desc,
      value: 'Abrir',
      args: { url: item.url },
    }),
  ).join('')}
`;

export const openResourceUrl = async (url) => {
  const ok = await invokeMain('url:open', url).catch(() => false);
  if (!ok) console.warn('Nao foi possivel abrir a URL:', url);
  return ok;
};

