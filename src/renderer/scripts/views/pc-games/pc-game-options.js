import { invokeMain } from '../../core/api.js';
import { runCommand } from '../../core/commands.js';
import { findGameStats } from '../../core/selectors.js';
import { getState } from '../../core/store.js';
import { ICONS } from '../../ui/icons.js';
import { openMenu } from '../../ui/modal.js';
import { playSound } from '../../ui/sound.js';
import { showToast } from '../../ui/toast.js';
import { managePcGame } from './pc-game-actions.js';

const countCollectionsWithGame = (collections, gameId) =>
  collections.filter((collection) => collection.games.includes(gameId)).length;

const buildOptionItems = (game) => {
  const state = getState();
  const isFavorite = findGameStats(state, game.id).favorite;
  const collectionCount = countCollectionsWithGame(state.collections, game.id);
  return [
    { label: 'Jogar', icon: ICONS.play, value: 'play' },
    {
      label: isFavorite ? 'Remover dos favoritos' : 'Adicionar aos favoritos',
      icon: ICONS.star,
      value: 'fav',
    },
    {
      label: 'Adicionar à coleção...',
      icon: ICONS.library,
      right: collectionCount ? `em ${collectionCount}` : null,
      value: 'collection',
    },
    { label: 'Renomear', icon: ICONS.edit || ICONS.gear, value: 'rename' },
    { label: 'Trocar miniaturas (SteamGridDB)', icon: ICONS.image, value: 'thumbs' },
    { label: 'Trocar ícone/capa (arquivo...)', icon: ICONS.image, value: 'coverManual' },
    { label: 'Trocar plano de fundo (arquivo...)', icon: ICONS.image, value: 'backgroundManual' },
    { label: 'Trocar executável (.exe)', icon: ICONS.folder, value: 'exe' },
    { label: 'Abrir pasta do jogo', icon: ICONS.folder, value: 'folder' },
    { label: 'Informações', icon: ICONS.info, value: 'info' },
    { label: 'Remover do launcher', icon: ICONS.trash, value: 'remove' },
  ];
};

const launchFromOptions = (game) => {
  const fromElement = getState().view === 'home' ? runCommand('getHomeTile', game.id) : null;
  runCommand('launchGame', game, fromElement);
};

const pickManualArt = async (game, { title, channel, successLabel }) => {
  const sourceFile = await runCommand('openFileBrowser', { mode: 'image', title });
  if (!sourceFile) return;
  const art = await invokeMain(channel, game.id, sourceFile);
  if (!art) return;
  await runCommand('refreshLibrary');
  runCommand('updateHomeHero', true);
  runCommand('updateLibraryArt', game.id);
  playSound('confirm');
  showToast(successLabel, game.title, {
    kind: 'cover',
    ms: 2200,
    sound: false,
    image: art.cover || art.snap || game.cover,
  });
};

const OPTION_HANDLERS = {
  play: (game) => runCommand('launchGame', game),
  fav: (game) => runCommand('toggleFavorite', game),
  collection: (game) => runCommand('openAddToCollectionMenu', game),
  folder: (game) => invokeMain('path:open', game.path, true),
  info: (game) => runCommand('openGameInfo', game),
  coverManual: (game) =>
    pickManualArt(game, {
      title: 'Escolha a capa do jogo',
      channel: 'games:setCover',
      successLabel: 'Capa atualizada',
    }),
  backgroundManual: (game) =>
    pickManualArt(game, {
      title: 'Escolha o ícone/plano de fundo do jogo',
      channel: 'games:setBackground',
      successLabel: 'Ícone atualizado',
    }),
};

export const openPcGameOptions = async (game) => {
  const choice = await openMenu({
    title: game.title,
    sub: `PC (Windows) • ${game.path}`,
    items: buildOptionItems(game),
  });
  if (!choice) return;
  const handleOption = OPTION_HANDLERS[choice];
  if (handleOption) {
    handleOption(game);
    return;
  }
  await managePcGame(game, choice);
};
