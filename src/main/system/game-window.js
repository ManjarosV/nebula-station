import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';

import { isWindows as IS_WINDOWS, isLinux as IS_LINUX, isWayland } from '../../platform/index.js';
const require = createRequire(import.meta.url);

const runCmd = (cmd, args) => {
  try {
    return execFileSync(cmd, args, { encoding: 'utf8', timeout: 1500, stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return '';
  }
};

const hasCmd = (cmd) => {
  try { execFileSync('which', [cmd], { stdio: 'ignore', timeout: 800 }); return true; } catch { return false; }
};

let windowFunctions = null;

const bindWindowFunctions = () => {
  if (windowFunctions) return windowFunctions;
  if (!IS_WINDOWS) return null;
  const koffi = require('koffi');
  const SW_HIDE = 0;
  const SW_RESTORE = 9;
  const SW_SHOW = 5;
  const SW_MAXIMIZE = 3;
  const SM_CXSCREEN = 0;
  const SM_CYSCREEN = 1;
  const ASFW_ANY = 0xffffffff;
  const HWND_TOPMOST = BigInt(-1);
  const HWND_NOTOPMOST = BigInt(-2);
  const HWND_BOTTOM = BigInt(1);
  const SWP_NOMOVE = 0x0002;
  const SWP_NOSIZE = 0x0001;
  const SWP_SHOWWINDOW = 0x0040;
  const SWP_NOACTIVATE = 0x0010;
  const SWP_NOOWNERZORDER = 0x0200;
  const VK_F11 = 0x7a;
  const VK_MENU = 0x12;
  const KEYEVENTF_KEYUP = 0x0002;
  const SWP_FRAMECHANGED = 0x0020;
  const GWL_STYLE = -16;
  const WS_POPUP = -2147483648;
  const WS_VISIBLE = 0x10000000;
  const WS_CAPTION = 0x00c00000;
  const WS_THICKFRAME = 0x00040000;
  const WS_SYSMENU = 0x00080000;
  const WS_MINIMIZEBOX = 0x00020000;
  const WS_MAXIMIZEBOX = 0x00010000;
  const user32 = koffi.load('user32.dll');
  const kernel32 = koffi.load('kernel32.dll');
  const HWND = koffi.pointer('HWND', koffi.opaque());
  const EnumWindowsProc = koffi.proto('bool __stdcall EnumWindowsProc(HWND hwnd, long lParam)');
  const RECT = koffi.struct('RECT', {
    left: 'long',
    top: 'long',
    right: 'long',
    bottom: 'long',
  });
  windowFunctions = {
    SW_HIDE, SW_RESTORE, SW_SHOW, SW_MAXIMIZE, SM_CXSCREEN, SM_CYSCREEN, ASFW_ANY,
    HWND_TOPMOST, HWND_NOTOPMOST, HWND_BOTTOM, SWP_NOMOVE, SWP_NOSIZE, SWP_SHOWWINDOW,
    SWP_NOACTIVATE, SWP_NOOWNERZORDER, VK_F11, VK_MENU, KEYEVENTF_KEYUP, SWP_FRAMECHANGED,
    GWL_STYLE, WS_POPUP, WS_VISIBLE, WS_CAPTION, WS_THICKFRAME, WS_SYSMENU, WS_MINIMIZEBOX, WS_MAXIMIZEBOX,
    HWND, EnumWindowsProc, RECT,
    getCurrentThreadId: kernel32.func('__stdcall', 'GetCurrentThreadId', 'uint32', []),
    getSystemMetrics: user32.func('__stdcall', 'GetSystemMetrics', 'int', ['int']),
    getForegroundWindow: user32.func('__stdcall', 'GetForegroundWindow', HWND, []),
    getWindowRect: user32.func('__stdcall', 'GetWindowRect', 'bool', [HWND, `_Out_ ${RECT.name} *`]),
    getWindowThreadProcessId: user32.func('__stdcall', 'GetWindowThreadProcessId', 'uint32', [HWND, '_Out_ uint32 *']),
    isWindowVisible: user32.func('__stdcall', 'IsWindowVisible', 'bool', [HWND]),
    isIconic: user32.func('__stdcall', 'IsIconic', 'bool', [HWND]),
    showWindow: user32.func('__stdcall', 'ShowWindow', 'bool', [HWND, 'int']),
    bringWindowToTop: user32.func('__stdcall', 'BringWindowToTop', 'bool', [HWND]),
    setForegroundWindow: user32.func('__stdcall', 'SetForegroundWindow', 'bool', [HWND]),
    allowSetForegroundWindow: user32.func('__stdcall', 'AllowSetForegroundWindow', 'bool', ['uint32']),
    setActiveWindow: user32.func('__stdcall', 'SetActiveWindow', HWND, [HWND]),
    setFocus: user32.func('__stdcall', 'SetFocus', HWND, [HWND]),
    attachThreadInput: user32.func('__stdcall', 'AttachThreadInput', 'bool', ['uint32', 'uint32', 'bool']),
    keyEvent: user32.func('__stdcall', 'keybd_event', 'void', ['uint8', 'uint8', 'uint32', 'uintptr_t']),
    setWindowPos: user32.func('__stdcall', 'SetWindowPos', 'bool', [HWND, HWND, 'int', 'int', 'int', 'int', 'uint32']),
    enumWindows: user32.func('__stdcall', 'EnumWindows', 'bool', [koffi.pointer(EnumWindowsProc), 'long']),
    getWindowLong: user32.func('__stdcall', 'GetWindowLongPtrW', 'intptr_t', [HWND, 'int']),
    setWindowLong: user32.func('__stdcall', 'SetWindowLongPtrW', 'intptr_t', [HWND, 'int', 'intptr_t']),
    switchToThisWindow: user32.func('__stdcall', 'SwitchToThisWindow', 'void', [HWND, 'bool']),
    findWindow: user32.func('__stdcall', 'FindWindowA', HWND, ['string', 'string']),
    getWindowText: user32.func('__stdcall', 'GetWindowTextW', 'int', [HWND, 'void *', 'int']),
  };
  return windowFunctions;
};

const withKoffi = () => {
  if (!IS_WINDOWS) return null;
  const koffi = require('koffi');
  const f = bindWindowFunctions();
  return { koffi, f };
};

const forEachWindowSafe = (callback) => {
  const ctx = withKoffi();
  if (!ctx) return;
  const { koffi, f } = ctx;
  const enumCallback = koffi.register((hwnd) => {
    try { callback(hwnd); } catch { /* ignore */ }
    return true;
  }, koffi.pointer(f.EnumWindowsProc));
  try { f.enumWindows(enumCallback, 0); } finally { koffi.unregister(enumCallback); }
};

const findFirstWindowByProcessIds = (processIds) => {
  if (!IS_WINDOWS) return findLinuxWindowByPid(processIds);
  const wanted = new Set(processIds.filter(Boolean));
  if (wanted.size === 0) return null;
  const { f } = withKoffi();
  let match = null;
  forEachWindowSafe((hwnd) => {
    if (match || !f.isWindowVisible(hwnd)) return;
    const processId = [0];
    f.getWindowThreadProcessId(hwnd, processId);
    if (wanted.has(processId[0])) match = hwnd;
  });
  return match;
};

const findVisibleWindowByProcessId = (processId) => {
  if (!processId) return null;
  if (!IS_WINDOWS) return findLinuxWindowByPid([processId]);
  const { f } = withKoffi();
  let match = null;
  forEachWindowSafe((hwnd) => {
    if (match || !f.isWindowVisible(hwnd)) return;
    const windowProcessId = [0];
    f.getWindowThreadProcessId(hwnd, windowProcessId);
    if (windowProcessId[0] === processId) match = hwnd;
  });
  return match;
};

// ---- Linux (X11 best-effort) ----
const linuxHasXdotool = IS_LINUX ? hasCmd('xdotool') : false;
const linuxHasWmctrl = IS_LINUX ? hasCmd('wmctrl') : false;

const linuxHasSwaymsg = IS_LINUX && hasCmd('swaymsg');
const linuxHasHyprctl = IS_LINUX && hasCmd('hyprctl');
const linuxHasKdotool = IS_LINUX && hasCmd('kdotool');

const runCmdOk = (cmd, args) => {
  try {
    execFileSync(cmd, args, { encoding: 'utf8', timeout: 1500, stdio: ['ignore', 'pipe', 'ignore'] });
    return true;
  } catch {
    return false;
  }
};

const findLinuxWindowByPid = (processIds) => {
  const wanted = (processIds || []).filter(Boolean);
  if (!wanted.length) return null;
  // X11/XWayland path (xdotool works for XWayland windows too)
  if (linuxHasXdotool) {
    for (const pid of wanted) {
      const out = runCmd('xdotool', ['search', '--pid', String(pid)]).split(/\s+/).filter(Boolean);
      if (out[0]) return out[out.length - 1]; // window id string
    }
  }
  // Wayland compositor fallbacks: return a synthetic handle encoding the pid
  if (linuxHasSwaymsg || linuxHasHyprctl || linuxHasKdotool) {
    return `pid:${wanted[0]}`;
  }
  return null;
};

const linuxActivateWindow = (winId) => {
  if (!winId) return false;
  const pidHandle = String(winId).startsWith('pid:') ? Number(String(winId).slice(4)) : 0;
  // X11 / XWayland
  if (!String(winId).startsWith('pid:')) {
    if (linuxHasXdotool) {
      runCmd('xdotool', ['windowactivate', '--sync', String(winId)]);
      runCmd('xdotool', ['windowraise', String(winId)]);
      return true;
    }
    if (linuxHasWmctrl) { runCmd('wmctrl', ['-i', '-a', String(winId)]); return true; }
  }
  // Sway / wlroots
  if (linuxHasSwaymsg && pidHandle) {
    return runCmdOk('swaymsg', [`[pid="${pidHandle}"] focus`]);
  }
  // Hyprland
  if (linuxHasHyprctl && pidHandle) {
    // hyprctl dispatch focuswindow pid:<pid>
    return runCmdOk('hyprctl', ['dispatch', 'focuswindow', `pid:${pidHandle}`]);
  }
  // KDE Wayland
  if (linuxHasKdotool) {
    // kdotool can search by pid via --pid is not supported; best-effort activate by class not known.
    // try windowactivate on last active is not meaningful; skip.
  }
  return false;
};

const linuxFullscreenWindow = (winId, enable = true) => {
  if (!winId) return false;
  const pidHandle = String(winId).startsWith('pid:') ? Number(String(winId).slice(4)) : 0;
  // X11 / XWayland
  if (!String(winId).startsWith('pid:')) {
    if (linuxHasWmctrl) {
      runCmd('wmctrl', ['-i', '-r', String(winId), '-b', enable ? 'add,fullscreen' : 'remove,fullscreen']);
      return true;
    }
    if (linuxHasXdotool) {
      runCmd('xdotool', ['key', '--window', String(winId), 'F11']);
      return true;
    }
  }
  if (linuxHasSwaymsg && pidHandle) {
    return runCmdOk('swaymsg', [`[pid="${pidHandle}"] fullscreen enable`]);
  }
  if (linuxHasHyprctl && pidHandle) {
    // ensure focused then fullscreen
    runCmdOk('hyprctl', ['dispatch', 'focuswindow', `pid:${pidHandle}`]);
    return runCmdOk('hyprctl', ['dispatch', 'fullscreen', '0']);
  }
  return false;
};

const getWindowState = (hwnd) => {
  const { f } = withKoffi();
  const rect = {};
  const hasRect = f.getWindowRect(hwnd, rect);
  const width = hasRect ? rect.right - rect.left : 0;
  const height = hasRect ? rect.bottom - rect.top : 0;
  const screenWidth = f.getSystemMetrics(f.SM_CXSCREEN);
  const screenHeight = f.getSystemMetrics(f.SM_CYSCREEN);
  return {
    hwnd,
    minimized: f.isIconic(hwnd),
    width,
    height,
    coversScreen:
      hasRect &&
      rect.left <= 0 &&
      rect.top <= 0 &&
      width >= screenWidth - 8 &&
      height >= screenHeight - 8,
  };
};

export const getWindowStateForProcess = (processId) => {
  const hwnd = findVisibleWindowByProcessId(processId);
  if (!hwnd) return null;
  if (!IS_WINDOWS) return { hwnd, minimized: false, width: 0, height: 0, coversScreen: false, platform: 'linux', wayland: isWayland() };
  return getWindowState(hwnd);
};

export const findWindowByProcessIds = (processIds) => findFirstWindowByProcessIds(processIds);

export const hideWindowByHandle = (hwnd) => {
  if (!hwnd) return false;
  if (!IS_WINDOWS) {
    if (!String(hwnd).startsWith('pid:') && linuxHasXdotool) { runCmd('xdotool', ['windowminimize', String(hwnd)]); return true; }
    // Wayland: no generic minimize-by-pid; best-effort no-op
    return false;
  }
  return withKoffi().f.showWindow(hwnd, withKoffi().f.SW_HIDE);
};

export const showWindowByHandle = (hwnd) => {
  if (!hwnd) return false;
  if (!IS_WINDOWS) return linuxActivateWindow(hwnd);
  return withKoffi().f.showWindow(hwnd, withKoffi().f.SW_SHOW);
};

export const minimizeWindowByHandle = (hwnd) => {
  if (!hwnd) return false;
  if (!IS_WINDOWS) {
    if (!String(hwnd).startsWith('pid:') && linuxHasXdotool) { runCmd('xdotool', ['windowminimize', String(hwnd)]); return true; }
    return false;
  }
  return withKoffi().f.showWindow(hwnd, 6); // SW_MINIMIZE
};

export const restoreWindowByHandle = (hwnd) => {
  if (!hwnd) return false;
  if (!IS_WINDOWS) return linuxActivateWindow(hwnd);
  return withKoffi().f.showWindow(hwnd, withKoffi().f.SW_RESTORE);
};

export const maximizeWindowByHandle = (hwnd) => {
  if (!hwnd) return false;
  if (!IS_WINDOWS) {
    const id = String(hwnd);
    if (id.startsWith('pid:')) {
      // Wayland compositor path (sway/hyprland) or fallback focus; best-effort fullscreen.
      linuxFullscreenWindow(id, true);
      return linuxActivateWindow(id);
    }
    if (linuxHasWmctrl) { runCmd('wmctrl', ['-i', '-r', id, '-b', 'add,maximized_vert,maximized_horz']); return true; }
    if (linuxHasXdotool) { runCmd('xdotool', ['windowsize', id, '100%', '100%']); return true; }
    return false;
  }
  return withKoffi().f.showWindow(hwnd, withKoffi().f.SW_MAXIMIZE);
};

export const isGameWindowFullscreen = (hwnd) => {
  if (!hwnd) return false;
  if (!IS_WINDOWS) return false; // can't reliably detect on Linux without X11 hints; avoid blocking
  try { return getWindowState(hwnd).coversScreen; } catch { return false; }
};

export const forceBorderlessFullscreen = (hwnd) => {
  if (!hwnd || !IS_WINDOWS) return false;
  try {
    const { f } = withKoffi();
    const style = Number(f.getWindowLong(hwnd, f.GWL_STYLE));
    const clean = (style & ~f.WS_CAPTION & ~f.WS_THICKFRAME & ~f.WS_SYSMENU & ~f.WS_MINIMIZEBOX & ~f.WS_MAXIMIZEBOX) | f.WS_POPUP | f.WS_VISIBLE;
    f.setWindowLong(hwnd, f.GWL_STYLE, clean);
    const w = f.getSystemMetrics(f.SM_CXSCREEN);
    const h = f.getSystemMetrics(f.SM_CYSCREEN);
    f.setWindowPos(hwnd, f.HWND_TOPMOST, 0, 0, w, h, f.SWP_SHOWWINDOW | f.SWP_FRAMECHANGED);
    f.setWindowPos(hwnd, f.HWND_NOTOPMOST, 0, 0, w, h, f.SWP_SHOWWINDOW | f.SWP_FRAMECHANGED);
    return true;
  } catch (error) {
    console.error('Failed to force borderless fullscreen', error);
    return false;
  }
};

export const focusWindowByHandle = (hwnd) => {
  if (!hwnd) return false;
  if (!IS_WINDOWS) return linuxActivateWindow(hwnd);
  const { f } = withKoffi();
  let attached = false;
  let foregroundThread = 0;
  try {
    const foregroundWindow = f.getForegroundWindow();
    const currentThread = f.getCurrentThreadId();
    foregroundThread = foregroundWindow ? f.getWindowThreadProcessId(foregroundWindow, [0]) : 0;
    if (foregroundThread && foregroundThread !== currentThread) {
      attached = f.attachThreadInput(currentThread, foregroundThread, true);
    }
    f.allowSetForegroundWindow(f.ASFW_ANY);
    f.bringWindowToTop(hwnd);
    const flags = f.SWP_NOMOVE | f.SWP_NOSIZE | f.SWP_SHOWWINDOW;
    f.setWindowPos(hwnd, f.HWND_TOPMOST, 0, 0, 0, 0, flags);
    f.keyEvent(f.VK_MENU, 0, 0, null);
    f.setForegroundWindow(hwnd);
    f.keyEvent(f.VK_MENU, 0, f.KEYEVENTF_KEYUP, null);
    f.setActiveWindow(hwnd);
    f.setFocus(hwnd);
    f.switchToThisWindow(hwnd, true);
    const focused = isForegroundWindow(hwnd);
    f.setWindowPos(hwnd, f.HWND_NOTOPMOST, 0, 0, 0, 0, flags);
    return focused;
  } catch (error) {
    console.error('Failed to focus game window', error);
    return false;
  } finally {
    if (attached && foregroundThread) {
      try { f.attachThreadInput(f.getCurrentThreadId(), foregroundThread, false); } catch { /* ignore */ }
    }
  }
};

const findFocusedPidSway = (node) => {
  if (!node || typeof node !== 'object') return 0;
  if (node.focused && node.pid) return Number(node.pid);
  for (const k of ['nodes', 'floating_nodes']) {
    const arr = node[k];
    if (Array.isArray(arr)) { for (const c of arr) { const p = findFocusedPidSway(c); if (p) return p; } }
  }
  return 0;
};

export const isForegroundWindow = (hwnd) => {
  if (!hwnd) return false;
  if (!IS_WINDOWS) {
    const id = String(hwnd);
    if (id.startsWith('pid:')) {
      const pid = Number(id.slice(4));
      if (linuxHasSwaymsg) {
        try {
          const out = execFileSync('swaymsg', ['-t', 'get_tree'], { encoding: 'utf8', timeout: 1500, stdio: ['ignore','pipe','ignore'] });
          const focusedPid = findFocusedPidSway(JSON.parse(out));
          if (focusedPid) return focusedPid === pid;
        } catch { /* ignore */ }
      }
      if (linuxHasHyprctl) {
        try {
          const out = runCmd('hyprctl', ['activewindow', '-j']);
          const m = out.match(/"pid"\s*:\s*(\d+)/);
          if (m) return Number(m[1]) === pid;
        } catch { /* ignore */ }
      }
      return false; // pure Wayland without compositor query: can't confirm
    }
    if (!linuxHasXdotool) return false;
    const active = runCmd('xdotool', ['getactivewindow']);
    return Boolean(active) && active === String(id);
  }
  return withKoffi().f.getForegroundWindow() === hwnd;
};

export const setWindowBottomByHandle = (hwnd) => {
  if (!hwnd) return false;
  if (!IS_WINDOWS) return false;
  const { f } = withKoffi();
  return f.setWindowPos(hwnd, f.HWND_BOTTOM, 0, 0, 0, 0, f.SWP_NOMOVE | f.SWP_NOSIZE | f.SWP_NOACTIVATE);
};

export const focusWindows = () => {
  if (!IS_WINDOWS) return;
  const { f } = withKoffi();
  const candidates = [];
  forEachWindowSafe((hwnd) => {
    if (!f.isWindowVisible(hwnd)) return;
    const rect = {};
    if (!f.getWindowRect(hwnd, rect)) return;
    const width = rect.right - rect.left;
    const height = rect.bottom - rect.top;
    if (width < 200 || height < 120) return;
    candidates.push({ hwnd, area: width * height });
  });
  candidates.sort((a, b) => b.area - a.area);
  for (const candidate of candidates) {
    if (focusWindowByHandle(candidate.hwnd)) return;
  }
};

export const hideMainWindow = () => {
  // On Linux, hiding the Electron window is handled by Electron itself; no global hide needed.
  // On Windows this was a no-op placeholder in original too.
  return false;
};

export const requestGameWindowFullscreen = (hwnd) => {
  if (!hwnd) return false;
  if (!IS_WINDOWS) {
    // Best effort: ask wm to fullscreen
    if (linuxHasWmctrl) { runCmd('wmctrl', ['-i', '-r', String(hwnd), '-b', 'add,fullscreen']); return true; }
    if (linuxHasXdotool) { runCmd('xdotool', ['key', '--window', String(hwnd), 'F11']); return true; }
    return false;
  }
  try {
    const { f } = withKoffi();
    if (f.isIconic(hwnd)) f.showWindow(hwnd, f.SW_RESTORE);
    focusWindowByHandle(hwnd);
    // Send F11
    f.keyEvent(f.VK_F11, 0, 0, null);
    f.keyEvent(f.VK_F11, 0, f.KEYEVENTF_KEYUP, null);
    return true;
  } catch {
    return false;
  }
};

/*
 * API usada pelo index.js e pelo auth-window.js.
 * No Linux, esconder janelas / mandar para trás / barra de tarefas não fazem nada:
 * não há equivalente confiável em todos os compositores.
 */
const toIdList = (processIds) =>
  [...(processIds || [])].filter((pid) => Number.isInteger(pid) && pid > 0);

const windowArea = (f, hwnd) => {
  const rect = {};
  if (!f.getWindowRect(hwnd, rect)) return 0;
  return Math.max(0, rect.right - rect.left) * Math.max(0, rect.bottom - rect.top);
};

const windowProcessId = (f, hwnd) => {
  const processId = [0];
  f.getWindowThreadProcessId(hwnd, processId);
  return processId[0];
};

/* Maior janela pertencente ao jogo. */
export const findGameWindow = (processIds, { includeHidden = false } = {}) => {
  const ids = toIdList(processIds);
  if (!ids.length) return null;
  if (!IS_WINDOWS) return findLinuxWindowByPid(ids);
  const { f } = withKoffi();
  const wanted = new Set(ids);
  let best = null;
  let bestArea = 0;
  forEachWindowSafe((hwnd) => {
    if (!includeHidden && !f.isWindowVisible(hwnd)) return;
    if (!wanted.has(windowProcessId(f, hwnd))) return;
    const area = windowArea(f, hwnd);
    if (area > bestArea) {
      best = hwnd;
      bestArea = area;
    }
  });
  return best;
};

export const listVisibleWindows = () => {
  if (!IS_WINDOWS) return [];
  const { f } = withKoffi();
  const windows = [];
  forEachWindowSafe((hwnd) => {
    if (!f.isWindowVisible(hwnd) && !f.isIconic(hwnd)) return;
    const buffer = Buffer.alloc(1024);
    const length = f.getWindowText(hwnd, buffer, 512);
    const title = buffer.subarray(0, length * 2).toString('utf16le');
    windows.push({ hwnd, title, processId: windowProcessId(f, hwnd) });
  });
  return windows;
};

export const hideGameWindow = (hwnd) => IS_WINDOWS && hideWindowByHandle(hwnd);

export const showGameWindow = (hwnd) => restoreWindowByHandle(hwnd);

export const focusGameWindow = (hwnd) => {
  if (!hwnd) return false;
  if (IS_WINDOWS) {
    const { f } = withKoffi();
    if (f.isIconic(hwnd)) f.showWindow(hwnd, f.SW_RESTORE);
    f.showWindow(hwnd, f.SW_SHOW);
    const screenArea = f.getSystemMetrics(f.SM_CXSCREEN) * f.getSystemMetrics(f.SM_CYSCREEN);
    if (windowArea(f, hwnd) < screenArea * 0.95) f.showWindow(hwnd, f.SW_MAXIMIZE);
  }
  return focusWindowByHandle(hwnd);
};

const setTaskbar = (command) => {
  if (!IS_WINDOWS) return false;
  const { f } = withKoffi();
  const taskbar = f.findWindow('Shell_TrayWnd', null);
  return taskbar ? f.showWindow(taskbar, f[command]) : false;
};

export const hideWindowsTaskbar = () => setTaskbar('SW_HIDE');

export const showWindowsTaskbar = () => setTaskbar('SW_SHOW');

/* No Hyprland o dispatch "fullscreen" alterna: só envia se ainda não estiver em tela cheia. */
const isHyprlandFullscreen = (pid) => {
  try {
    const active = JSON.parse(runCmd('hyprctl', ['activewindow', '-j']));
    return active.pid === pid && Boolean(active.fullscreen);
  } catch {
    return false;
  }
};

export const forceGameFullscreen = (hwnd) => {
  if (!hwnd) return false;
  if (IS_WINDOWS) return forceBorderlessFullscreen(hwnd);
  const id = String(hwnd);
  if (id.startsWith('pid:') && linuxHasHyprctl && isHyprlandFullscreen(Number(id.slice(4)))) {
    return true;
  }
  return linuxFullscreenWindow(id, true);
};

/* Alternativa por F11, apenas no Windows. */
export const makeGameFullscreen = (hwnd) => IS_WINDOWS && requestGameWindowFullscreen(hwnd);

export const hideOtherGameWindows = (processIds, keepHwnd) => {
  if (!IS_WINDOWS) return;
  const { f } = withKoffi();
  const wanted = new Set(toIdList(processIds));
  forEachWindowSafe((hwnd) => {
    if (!f.isWindowVisible(hwnd) || String(hwnd) === String(keepHwnd)) return;
    if (wanted.has(windowProcessId(f, hwnd))) f.showWindow(hwnd, f.SW_HIDE);
  });
};

export const sendGameWindowToBack = (hwnd) => setWindowBottomByHandle(hwnd);

export const setWindowTopmost = (hwnd, topmost) => {
  if (!hwnd || !IS_WINDOWS) return false;
  const { f } = withKoffi();
  const flags = f.SWP_NOMOVE | f.SWP_NOSIZE | f.SWP_SHOWWINDOW;
  return f.setWindowPos(hwnd, topmost ? f.HWND_TOPMOST : f.HWND_NOTOPMOST, 0, 0, 0, 0, flags);
};
