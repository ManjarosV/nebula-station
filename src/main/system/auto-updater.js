import { app, ipcMain } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { isWindows, openExternal } from '../../platform/index.js';

const RELEASE_URL = 'https://github.com/ManjarosV/nebula-station/releases/latest';

const state = {
  status: 'idle', // idle|checking|available|not-available|error|dev|disabled
  version: null,
  percent: 0,
  message: '',
  notes: '',
  releaseUrl: RELEASE_URL,
};

const emit = (send, patch) => {
  Object.assign(state, patch);
  try { send('update:status', { ...state }); } catch {}
};

let wired = false;
let updater = null;

const getUpdater = async () => {
  if (updater) return updater;
  const mod = await import('electron-updater');
  updater = mod?.autoUpdater ?? mod?.default?.autoUpdater ?? mod?.default ?? null;
  return updater;
};

export const initAutoUpdater = ({ sendToRenderer }) => {
  const send = typeof sendToRenderer === 'function' ? sendToRenderer : () => {};

  try {
    if (!app.isPackaged) {
      Object.assign(state, { status: 'dev', message: 'Auto-update desativado em dev.' });
      registerIpc(send);
      return;
    }

    registerIpc(send);

    const updateConfigPath = path.join(process.resourcesPath || '', 'app-update.yml');
    const hasUpdateConfig = !!process.resourcesPath && fs.existsSync(updateConfigPath);
    if (!hasUpdateConfig) {
      Object.assign(state, { status: 'disabled', message: 'Auto-update indisponível neste build (sem app-update.yml).' });
      return;
    }

    // Check-only: notify when a new release exists, never download/install automatically.
    setTimeout(async () => {
      try {
        const autoUpdater = await getUpdater();
        if (!autoUpdater || typeof autoUpdater.checkForUpdates !== 'function') {
          emit(send, { status: 'disabled', message: 'Auto-update indisponível neste build.' });
          return;
        }
        autoUpdater.autoDownload = false;
        autoUpdater.autoInstallOnAppQuit = false;
        autoUpdater.allowPrerelease = false;
        autoUpdater.allowDowngrade = false;

        if (!wired) {
          wired = true;
          autoUpdater.on('checking-for-update', () =>
            emit(send, { status: 'checking', message: 'Verificando atualizações...' }));
          autoUpdater.on('update-available', (info) =>
            emit(send, {
              status: 'available',
              version: info?.version ?? null,
              percent: 0,
              notes: typeof info?.releaseNotes === 'string' ? info.releaseNotes : '',
              message: `Nova versão ${info?.version ?? ''} disponível.`,
            }));
          autoUpdater.on('update-not-available', (info) =>
            emit(send, { status: 'not-available', version: info?.version ?? app.getVersion(), percent: 0, message: 'Você já está na versão mais recente.' }));
          autoUpdater.on('error', (err) =>
            emit(send, { status: 'error', message: err?.message || String(err) }));
        }

        await autoUpdater.checkForUpdates();
      } catch (err) {
        console.error('[auto-updater] check failed', err);
        emit(send, { status: 'error', message: err?.message || String(err) });
      }
    }, 8000);
  } catch (err) {
    console.error('[auto-updater] fatal init error', err);
    Object.assign(state, { status: 'disabled', message: 'Auto-update indisponível.' });
    try { registerIpc(send); } catch {}
  }
};

const registerIpc = (send) => {
  if (registerIpc.done) return;
  registerIpc.done = true;

  ipcMain.handle('update:status', () => ({ ...state }));

  ipcMain.handle('update:check', async () => {
    if (!app.isPackaged) return { ...state, status: 'dev' };
    if (!isWindows) {
      emit(send, { status: 'not-available', message: 'No Linux, atualize pelo pacote/release.', releaseUrl: RELEASE_URL });
      return { ...state };
    }
    try {
      const autoUpdater = await getUpdater();
      if (!autoUpdater || typeof autoUpdater.checkForUpdates !== 'function') return { ...state };
      emit(send, { status: 'checking', message: 'Verificando atualizações...' });
      await autoUpdater.checkForUpdates();
      return { ...state };
    } catch (err) {
      emit(send, { status: 'error', message: err?.message || String(err) });
      return { ...state };
    }
  });

  ipcMain.handle('update:open-release', async () => {
    const url = typeof state.releaseUrl === 'string' && state.releaseUrl ? state.releaseUrl : RELEASE_URL;
    await openExternal(url);
    return true;
  });
};
