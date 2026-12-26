import fs from 'node:fs';
import path from 'node:path';
import { getConfig } from '../core/config-store.js';
import { resolveDataPath } from '../core/app-paths.js';
import { clearGeneratedPcWallpaper, findPcWallpaperFile, isGeneratedPcWallpaper, removePcWallpapers } from './pc-wallpaper.js';

const REQUEST_TIMEOUT_MS = 9000;
const MIN_IMAGE_BYTES = 12000;
const MAX_IMAGE_BYTES = 12 * 1024 * 1024;
const STEAM_CDN = 'https://cdn.cloudflare.steamstatic.com/steam/apps';

const OFFICIAL_WALLPAPERS = [
  {
    test: /cyberpunk/i,
    urls: [
      'https://cdn-l-cyberpunk.cdprojektred.com/cyberpunk2077/nightcity/Cyberpunk2077_Above_it_all_RGB@2x.jpg',
      'https://cdn-l-cyberpunk.cdprojektred.com/cyberpunk2077/nightcity/Cyberpunk2077_Immerse_Yourself_RGB@2x.jpg',
      `${STEAM_CDN}/1091500/page_bg_generated_v6b.jpg`,
    ],
  },
  {
    test: /genshin/i,
    urls: [
      'https://hoyo.global/wp-content/uploads/2023/08/Secret-Summer-Paradise-official-wallpaper-genshin-1.jpg',
      'https://hoyo.global/wp-content/uploads/2023/08/Shadows-Motion-official-desktop-wallpaper-genshin-1.jpg',
      'https://fastcdn.hoyoverse.com/content-v2/plat/124031/5d2ba4371115d26de4c574b28311aed8_3702783840924272019.jpeg',
    ],
  },
  {
    test: /minecraft/i,
    urls: [
      'https://cdn2.steamgriddb.com/hero/8ca070cc4740aa9ef3c4b9d7f3e3f09a.png',
      `${STEAM_CDN}/1672970/library_hero.jpg`,
    ],
  },
];

export const WALLPAPER_SOURCES = [
  {
    id: 'auto',
    label: 'Automatico (recomendado)',
    desc: 'Tenta arte oficial, depois Steam e por fim SteamGridDB (se houver chave).',
    needsKey: false,
  },
  {
    id: 'steam',
    label: 'Steam (oficial)',
    desc: 'Busca o jogo na loja Steam e baixa hero/header oficial. Sem chave.',
    needsKey: false,
  },
  {
    id: 'steamgriddb',
    label: 'SteamGridDB',
    desc: 'Busca artes em steamgriddb.com (heroes/grids). Requer API key gratuita.',
    needsKey: true,
  },
  {
    id: 'none',
    label: 'Nenhuma (desligado)',
    desc: 'Nao baixa wallpapers da internet.',
    needsKey: false,
  },
];

const normalizeSource = (value) => {
  const v = String(value || 'auto').trim().toLowerCase();
  return WALLPAPER_SOURCES.some((s) => s.id === v) ? v : 'auto';
};

const withTimeout = async (url, options = {}) => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
};

const downloadBuffer = async (url, options) => {
  const response = await withTimeout(url, options);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const contentType = String(response.headers.get('content-type') || '').toLowerCase();
  if (contentType && !contentType.startsWith('image/')) {
    throw new Error(`content-type inesperado: ${contentType}`);
  }
  const arrayBuffer = await response.arrayBuffer();
  const size = arrayBuffer.byteLength;
  if (size < MIN_IMAGE_BYTES) throw new Error(`imagem pequena demais (${size}b)`);
  if (size > MAX_IMAGE_BYTES) throw new Error(`imagem grande demais (${size}b)`);
  return Buffer.from(arrayBuffer);
};

const saveBufferAsWallpaper = (gameId, url, buffer) => {
  const dir = resolveDataPath('backgrounds', 'pc');
  fs.mkdirSync(dir, { recursive: true });
  let ext = path.extname(new URL(url).pathname || '').toLowerCase();
  if (ext === '.jpeg') ext = '.jpg';
  if (!['.jpg', '.png', '.webp'].includes(ext)) ext = '.jpg';
  removePcWallpapers(gameId);
  const file = path.join(dir, `${gameId}${ext}`);
  fs.writeFileSync(file, buffer);
  clearGeneratedPcWallpaper(gameId);
  return file;
};

const tryUrls = async (gameId, urls, options) => {
  for (const url of urls) {
    if (!url) continue;
    try {
      const buffer = await downloadBuffer(url, options);
      saveBufferAsWallpaper(gameId, url, buffer);
      console.log(`[wallpaper] OK ${gameId} <- ${url}`);
      return true;
    } catch (err) {
      console.warn(`[wallpaper] falha ${url}: ${err?.message || err}`);
    }
  }
  return false;
};

const searchSteamAppId = async (title) => {
  const clean = String(title || '').replace(/[™®©]/g, '').replace(/\s+/g, ' ').trim();
  if (!clean) return null;
  const url = `https://store.steampowered.com/api/storesearch/?term=${encodeURIComponent(clean)}&l=english&cc=us`;
  const response = await withTimeout(url, {
    headers: { 'User-Agent': 'Mozilla/5.0 NebulaStation/1.0', Accept: 'application/json' },
  });
  if (!response.ok) throw new Error(`Steam search HTTP ${response.status}`);
  const data = await response.json();
  const items = Array.isArray(data?.items) ? data.items : [];
  const want = clean.toLowerCase();
  const exact = items.find((it) => String(it?.name || '').toLowerCase() === want);
  const best = exact || items[0];
  const id = best?.id;
  return id ? String(id) : null;
};

const steamUrlsForAppId = (appId) => ([
  `${STEAM_CDN}/${appId}/library_hero.jpg`,
  `${STEAM_CDN}/${appId}/library_hero_2x.jpg`,
  `${STEAM_CDN}/${appId}/page_bg_generated_v6b.jpg`,
  `${STEAM_CDN}/${appId}/header.jpg`,
]);

const trySteam = async (game) => {
  const appId = await searchSteamAppId(game.title);
  if (!appId) {
    console.log(`[wallpaper] steam: sem match para "${game.title}"`);
    return false;
  }
  return await tryUrls(game.id, steamUrlsForAppId(appId), {
    headers: { 'User-Agent': 'Mozilla/5.0 NebulaStation/1.0' },
  });
};

const trySteamGridDb = async (game, apiKey) => {
  const key = String(apiKey || '').trim();
  if (!key) {
    console.log('[wallpaper] steamgriddb: chave vazia, pulando');
    return false;
  }
  const term = String(game.title || '').replace(/[™®©]/g, '').trim();
  if (!term) return false;
  const searchUrl = `https://www.steamgriddb.com/api/v2/search/autocomplete/${encodeURIComponent(term)}`;
  const headers = { Authorization: `Bearer ${key}`, Accept: 'application/json', 'User-Agent': 'Mozilla/5.0 NebulaStation/1.0' };
  const searchResp = await withTimeout(searchUrl, { headers });
  if (!searchResp.ok) throw new Error(`SGDB search HTTP ${searchResp.status}`);
  const searchData = await searchResp.json();
  const match = Array.isArray(searchData?.data) ? searchData.data[0] : null;
  const gameId = match?.id;
  if (!gameId) {
    console.log(`[wallpaper] steamgriddb: sem match para "${game.title}"`);
    return false;
  }
  for (const kind of ['heroes', 'grids']) {
    const artUrl = `https://www.steamgriddb.com/api/v2/${kind}/game/${gameId}?dimensions=1920x620,3840x1240,1920x1080,1280x720&styles=alternate,blurred,material`;
    const artResp = await withTimeout(artUrl, { headers });
    if (!artResp.ok) continue;
    const artData = await artResp.json();
    const items = Array.isArray(artData?.data) ? artData.data : [];
    // Prefer highest resolution (4K first) when available.
    const sorted = [...items].sort((a, b) => ((b?.width || 0) * (b?.height || 0)) - ((a?.width || 0) * (a?.height || 0)));
    const urls = sorted.map((it) => it?.url).filter(Boolean).slice(0, 6);
    if (await tryUrls(game.id, urls, { headers: { 'User-Agent': 'Mozilla/5.0 NebulaStation/1.0' } })) return true;
  }
  return false;
};

const tryOfficial = async (game) => {
  const curated = OFFICIAL_WALLPAPERS.find((entry) => entry.test.test(game.title));
  if (!curated) return false;
  return await tryUrls(game.id, curated.urls, { headers: { 'User-Agent': 'Mozilla/5.0 NebulaStation/1.0' } });
};

export const downloadPcWallpaper = async (game, options = {}) => {
  if (!game?.id || !game?.title) return false;
  const force = options.force === true;
  const config = getConfig();
  const source = normalizeSource(options.source ?? config.wallpaperSource ?? 'auto');
  if (source === 'none' && !force) return false;

  const existing = findPcWallpaperFile(game.id);
  if (existing && !force && !isGeneratedPcWallpaper(game.id)) return false;

  console.log(`[wallpaper] buscando "${game.title}" (source=${source}, force=${force})`);
  try {
    if (await tryOfficial(game)) return true;

    if (source === 'steam') return await trySteam(game);
    if (source === 'steamgriddb') return await trySteamGridDb(game, config.steamGridDbKey);
    if (source === 'none') return false;

    if (await trySteam(game)) return true;
    if (String(config.steamGridDbKey || '').trim()) {
      if (await trySteamGridDb(game, config.steamGridDbKey)) return true;
    }
    return false;
  } catch (error) {
    console.error(`[wallpaper] erro ao buscar "${game.title}":`, error?.message || error);
    return false;
  }
};

export const downloadAllPcWallpapers = async (games, options = {}) => {
  let changed = 0;
  const list = Array.isArray(games) ? games : [];
  for (const game of list) {
    if (await downloadPcWallpaper(game, options)) changed += 1;
  }
  console.log(`[wallpaper] lote concluido: ${changed}/${list.length} atualizados`);
  return changed;
};

export const getWallpaperSourceOptions = () => WALLPAPER_SOURCES.map((s) => ({ ...s }));
