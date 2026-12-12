import { invokeMain } from '../../core/api.js';
import { runCommand } from '../../core/commands.js';
import { buildGamesById } from '../../core/selectors.js';
import { getState, updateState } from '../../core/store.js';
import { getFocusedElement } from '../../navigation/spatial-navigation.js';
import { showToast } from '../../ui/toast.js';

export const formatFoundGamesText = (count) =>
  `${count} ${count === 1 ? 'jogo encontrado' : 'jogos encontrados'}.`;

export const setGames = (games, isSilent) => {
  const nextGames = games || [];
  updateState({ games: nextGames, gamesById: buildGamesById(nextGames) });
  if (isSilent) return;
  runCommand('refreshHome');
  runCommand('refreshLibrary');
  const { view } = getState();
  if (view === 'collections') {
    const focused = getFocusedElement();
    runCommand('renderCollections', focused && focused.dataset.id);
  }
  if (view === 'settings') runCommand('renderSettings');
};

export const updateGameArt = ({ id, cover, snap }) => {
  const { games } = getState();
  if (!games.some((game) => game.id === id)) return false;
  const nextGames = games.map((game) => (game.id === id ? { ...game, cover, snap } : game));
  updateState({ games: nextGames, gamesById: buildGamesById(nextGames) });
  return true;
};

export const rescanLibrary = async () => {
  showToast('Buscando jogos…', 'Procurando jogos de PC instalados e ROMs nas pastas configuradas.', { kind: 'scan', ms: 2600 });
  const result = await invokeMain('library:scanAll');
  const games = Array.isArray(result) ? result : (result?.games || []);
  const addedPc = Number(result?.addedPc || 0);
  setGames(games);
  const pcNote = addedPc > 0 ? ` • ${addedPc} novo${addedPc === 1 ? '' : 's'} de PC` : '';
  showToast('Biblioteca atualizada', `${formatFoundGamesText(games.length)}${pcNote}`, { kind: 'library', ms: 2600 });
};
