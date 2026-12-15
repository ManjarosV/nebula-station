import { invokeMain } from '../../../core/api.js';
import { getState } from '../../../core/store.js';
import { ICONS } from '../../../ui/icons.js';
import { openConfirm } from '../../../ui/modal.js';
import { showToast } from '../../../ui/toast.js';
import { buildCoverProgressText } from '../settings-helpers.js';

const WALLPAPER_SOURCE_OPTIONS = [
  { v: 'auto', l: 'Automatico (Steam + SGDB)' },
  { v: 'steam', l: 'Steam (oficial)' },
  { v: 'steamgriddb', l: 'SteamGridDB (API key)' },
  { v: 'none', l: 'Nenhuma (desligado)' },
];

const fetchCovers = async (isForced, title) => {
  const count = await invokeMain('covers:fetch', null, isForced);
  showToast(title, `${count} jogos na fila.`, { kind: 'cover' });
};

const clearCoverCache = async () => {
  const isConfirmed = await openConfirm(
    'Limpar cache?',
    'As capas baixadas serao apagadas. Imagens manuais sao mantidas.',
    { ok: 'Limpar' },
  );
  if (!isConfirmed) return;
  await invokeMain('covers:clear');
  showToast('Cache de capas limpo', '', { kind: 'coverClear' });
};

const downloadPcWallpapersNow = async (force) => {
  const result = await invokeMain('pcgames:downloadWallpapers', null);
  const changed = Number(result?.changed || 0);
  const count = Number(result?.count || 0);
  showToast(
    changed > 0 ? 'Wallpapers de PC atualizados' : 'Nenhum wallpaper novo encontrado',
    `${changed}/${count} jogo(s) de PC com imagem baixada.`,
    { kind: changed > 0 ? 'cover' : 'coverClear', ms: 3200 },
  );
};

export const buildCoversRows = (context) => {
  const config = context.getDraft();
  const source = config.wallpaperSource || 'auto';
  const needsKey = source === 'steamgriddb' || (source === 'auto' && !String(config.steamGridDbKey || '').trim());
  return [
    { type: 'title', label: 'Capas' },
    {
      type: 'toggle',
      label: 'Baixar capas automaticamente',
      desc: 'Busca capas e imagens de fundo no libretro-thumbnails (requer internet).',
      get: () => config.coverDownload,
      set: (value) => {
        config.coverDownload = value;
      },
      run: () => {
        config.coverDownload = !config.coverDownload;
        context.changed();
      },
    },
    {
      type: 'button',
      icon: ICONS.image,
      label: 'Baixar capas faltantes agora',
      desc: 'Aplica ao acervo atual.',
      run: () => fetchCovers(false, 'Buscando capas'),
    },
    {
      type: 'button',
      icon: ICONS.refresh,
      label: 'Forcar redownload de todas as capas',
      desc: 'Substitui as capas baixadas automaticamente.',
      run: () => fetchCovers(true, 'Redownload iniciado'),
    },
    {
      type: 'button',
      icon: ICONS.trash,
      label: 'Limpar cache de capas',
      desc: 'Libera espaco. Imagens manuais nao sao afetadas.',
      run: clearCoverCache,
    },
    { type: 'info', label: 'Status', right: buildCoverProgressText(getState().coverProgress) },
    { type: 'section', label: 'Wallpapers de jogos (PC)' },
    {
      type: 'select',
      icon: ICONS.image,
      label: 'Fonte de wallpaper (PC)',
      desc: 'Escolha de onde a interface baixa o wallpaper/fundo dos jogos de PC.',
      options: WALLPAPER_SOURCE_OPTIONS,
      get: () => config.wallpaperSource || 'auto',
      set: (value) => {
        config.wallpaperSource = value;
        context.changed();
      },
    },
    {
      type: 'text',
      icon: ICONS.search,
      label: 'SteamGridDB API key (opcional)',
      desc: source === 'steamgriddb'
        ? 'Obrigatoria para a fonte SteamGridDB. Crie uma chave gratis em steamgriddb.com/profile/preferences/api.'
        : 'Opcional. Se preencher, o modo Automatico tambem tenta SteamGridDB. Chave gratis em steamgriddb.com/profile/preferences/api.',
      get: () => config.steamGridDbKey || '',
      set: (value) => {
        config.steamGridDbKey = String(value || '').trim();
        context.changed();
      },
    },
    {
      type: 'button',
      icon: ICONS.download,
      label: 'Baixar wallpapers de PC agora',
      desc: 'Busca wallpaper para os jogos de PC detectados usando a fonte selecionada.',
      run: downloadPcWallpapersNow,
    },
    { type: 'section', label: 'Imagens manuais' },
    {
      type: 'button',
      icon: ICONS.folder,
      label: 'Abrir pasta de capas manuais',
      desc: 'Salve como data/covers/<sistema>/<nome do arquivo da ROM>.png (ou .jpg). Tem prioridade sobre o download.',
      run: () => invokeMain('data:open', 'covers'),
    },
    {
      type: 'button',
      icon: ICONS.folder,
      label: 'Abrir pasta de fundos manuais',
      desc: 'data/backgrounds/<sistema>/<nome do arquivo da ROM>.png - usada como fundo da tela inicial.',
      run: () => invokeMain('data:open', 'backgrounds'),
    },
    {
      type: 'button',
      icon: ICONS.folder,
      label: 'Abrir pasta de wallpapers de PC',
      desc: 'data/backgrounds/pc/<id>.jpg|png|webp - wallpapers baixados/manual dos jogos de PC.',
      run: () => invokeMain('data:open', 'backgrounds/pc'),
    },
  ];
};
