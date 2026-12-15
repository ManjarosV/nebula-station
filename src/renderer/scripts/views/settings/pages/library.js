import { invokeMain } from '../../../core/api.js';
import { runCommand } from '../../../core/commands.js';
import { cloneJson } from '../../../core/dom.js';
import { getState } from '../../../core/store.js';
import { ICONS } from '../../../ui/icons.js';
import { openConfirm } from '../../../ui/modal.js';
import { showToast } from '../../../ui/toast.js';
import { countGamesBySystem } from '../settings-helpers.js';

const restoreDefaultSystems = async (context) => {
  const isConfirmed = await openConfirm(
    'Restaurar sistemas?',
    'Suas alterações em sistemas e emuladores serão perdidas.',
    { ok: 'Restaurar' },
  );
  if (!isConfirmed) return;
  context.getDraft().systems = cloneJson(getState().defaultSystems);
  await context.refreshExists();
  context.changed(true);
};

export const buildLibraryRows = (context) => {
  const { games, config } = getState();
  const counts = countGamesBySystem(games);
  return [
    { type: 'title', label: 'Biblioteca' },
    { type: 'info', label: 'Total de jogos', right: String(games.length) },
    ...context.getDraft().systems.map((system) => ({
      type: 'info',
      label: system.name,
      swatch: system.color,
      right: `${counts[system.id] || 0} jogos`,
    })),
    { type: 'section', label: 'Detectar jogos' },
    {
      type: 'button',
      style: 'action',
      icon: ICONS.refresh,
      label: 'Escanear e detectar jogos novos',
      desc: 'Procura jogos de PC instalados (Steam e outros launchers/atalhos) e jogos retro (ROMs nas pastas configuradas e em pastas comuns de emuladores). Novos jogos entram na biblioteca automaticamente.',
      run: async () => {
        await runCommand('rescanLibrary');
      },
    },
    {
      type: 'toggle',
      label: 'Detectar jogos instalados automaticamente',
      desc: 'Lê bibliotecas da Steam e de outros launchers (Epic, GOG, Ubisoft, EA, Riot, Battle.net, Xbox) e importa jogos instalados, com ícone e wallpaper. Fontes ausentes são ignoradas.',
      get: () => config.steamAutoDetect !== false,
      set: (value) => {
        config.steamAutoDetect = value;
      },
    },
    {
      type: 'path',
      kind: 'folder',
      label: 'Pasta extra de atalhos de PC',
      desc: 'Pasta opcional para atalhos (.lnk/.exe). Desktop e Menu Iniciar já são verificados automaticamente.',
      get: () => config.pcShortcutsDir || '',
      set: (value) => {
        config.pcShortcutsDir = value || '';
      },
      noCheck: true,
    },
    {
      type: 'button',
      icon: ICONS.trash,
      label: 'Limpar lista de jogos removidos',
      desc: 'Se você removeu um jogo do launcher e quer que a detecção automática o encontre de novo, limpe essa lista e escaneie.',
      run: async () => {
        const count = await invokeMain('pcgames:removedCount').catch(() => 0);
        const isConfirmed = await openConfirm(
          'Limpar lista de removidos?',
          count
            ? `${count} jogo(s) removido(s) poderão ser detectados novamente no próximo scan.`
            : 'Nenhum jogo está marcado como removido. Mesmo assim, deseja limpar a lista?',
          { ok: 'Limpar' },
        );
        if (!isConfirmed) return;
        await invokeMain('pcgames:clearRemoved');
        showToast('Lista de removidos limpa', 'Execute um scan para redetectar.', { kind: 'collectionRemove' });
      },
    },
    { type: 'section', label: 'Ações' },
    {
      type: 'button',
      icon: ICONS.folder,
      label: 'Abrir pasta de dados do launcher',
      desc: 'config.json, histórico, cache de capas.',
      run: () => invokeMain('data:open'),
    },
    {
      type: 'button',
      style: 'danger',
      icon: ICONS.trash,
      label: 'Restaurar configuração padrão de sistemas',
      desc: 'Volta os 5 sistemas e 7 emuladores originais.',
      run: () => restoreDefaultSystems(context),
    },
  ];
};
