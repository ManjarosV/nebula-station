/* BootOrchestrator: original console-like wake/intro/overlay choreography.
   Uses one monotonic clock, never clones PlayStation assets, and keeps the
   current session alive while the control-center layer is open. */

import { invokeMain } from '../core/api.js';
import { runCommand } from '../core/commands.js';
import { queryOne } from '../core/dom.js';
import { saveConfig } from '../core/persistence.js';
import { getState, updateState } from '../core/store.js';
import { activateFocused, focusElement } from '../navigation/spatial-navigation.js';
import { hideConsoleTransition } from '../ui/console-transition.js';
import { playSound } from '../ui/sound.js';
import { showToast } from '../ui/toast.js';
import { BOOT_STATES, canFinishBoot, createBootStateMachine } from './boot-state-machine.js';
import { createShaderPreparation, PREP_STATE } from './shader-preparation.js';

const S = BOOT_STATES;
const monotonic = () =>
  typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now();
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const easeOutCubic = (value) => 1 - Math.pow(1 - value, 3);
const easeInOutCubic = (value) =>
  value < 0.5 ? 4 * value * value * value : 1 - Math.pow(-2 * value + 2, 3) / 2;

const SESSION_PARTICLE_COUNT = 128;

/* One-shot particle burst: abrupt steps first, a smooth glide into a full stop. */
const buildSessionParticles = () => {
  const host = queryOne('.si-bokeh');
  if (!host) return;
  let seed = 0x5eed1234;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const reachX = Math.max(80, Math.round((globalThis.innerWidth || 1920) * 0.2));
  const reachY = Math.max(80, Math.round((globalThis.innerHeight || 1080) * 0.2));
  const fragment = document.createDocumentFragment();
  for (let index = 0; index < SESSION_PARTICLE_COUNT; index += 1) {
    const particle = document.createElement('i');
    const size = 3 + Math.floor(random() * 9);
    const hue = 252 + Math.floor(random() * 46);
    particle.style.setProperty('--x', `${(random() * 100).toFixed(2)}%`);
    particle.style.setProperty('--y', `${(random() * 100).toFixed(2)}%`);
    particle.style.setProperty('--dx', `${Math.round((random() * 2 - 1) * reachX)}px`);
    particle.style.setProperty('--dy', `${Math.round((random() * 2 - 1) * reachY)}px`);
    particle.style.setProperty('--size', `${size}px`);
    particle.style.setProperty('--hue', String(hue));
    particle.style.setProperty('--alpha', (0.45 + random() * 0.5).toFixed(2));
    particle.style.setProperty('--delay', `${Math.round(random() * 280)}ms`);
    particle.style.setProperty('--dur', `${1050 + Math.round(random() * 520)}ms`);
    fragment.appendChild(particle);
  }
  host.replaceChildren(fragment);
};

/* The logo is a one-shot CSS animation; replay it on every boot/wake. */
const restartSessionMark = () => {
  const mark = queryOne('.si-mark');
  if (!mark) return;
  mark.style.animation = 'none';
  void mark.offsetWidth;
  mark.style.removeProperty('animation');
};

const triggerScreenBurst = (originEl) => {
  const reduce = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches
    || document.body.classList.contains('no-motion');
  if (reduce) return;
  const host = document.createElement('div');
  host.className = 'si-screen-burst';
  host.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:140;overflow:visible;';
  const cx = originEl ? (originEl.getBoundingClientRect().left + originEl.getBoundingClientRect().width / 2) : (window.innerWidth / 2);
  const cy = originEl ? (originEl.getBoundingClientRect().top + originEl.getBoundingClientRect().height / 2) : (window.innerHeight / 2);
  const count = 36;
  const frag = document.createDocumentFragment();
  for (let i = 0; i < count; i += 1) {
    const p = document.createElement('span');
    const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.45;
    const dist = 120 + Math.random() * 320;
    const tx = Math.cos(angle) * dist;
    const ty = Math.sin(angle) * dist * 0.7;
    const size = 5 + Math.random() * 11;
    const dur = 700 + Math.random() * 600;
    const delay = Math.random() * 60;
    const hue = 255 + Math.floor(Math.random() * 45);
    const light = 78 + Math.floor(Math.random() * 12);
    p.style.cssText = [
      'position:absolute',
      `left:${cx}px`,
      `top:${cy}px`,
      `width:${size.toFixed(1)}px`,
      `height:${size.toFixed(1)}px`,
      `margin:${(-size / 2).toFixed(1)}px 0 0 ${(-size / 2).toFixed(1)}px`,
      'border-radius:50%',
      `background:radial-gradient(circle at 30% 30%, #fff, hsla(${hue},100%,${light}%,0.98) 45%, hsla(${hue},100%,70%,0.0) 75%)`,
      `box-shadow:0 0 16px 5px hsla(${hue},100%,88%,1), 0 0 40px 14px hsla(${hue},100%,70%,0.95), 0 0 90px 28px hsla(${hue},100%,62%,0.65), 0 0 140px 44px rgba(140,70,255,0.35)`,
      'pointer-events:none',
      `--tx:${tx.toFixed(1)}px`,
      `--ty:${ty.toFixed(1)}px`,
      `animation:si-burst-fly ${dur.toFixed(0)}ms cubic-bezier(.16,.84,.44,1) ${delay.toFixed(0)}ms forwards`,
    ].join(';');
    frag.appendChild(p);
  }
  host.appendChild(frag);
  const ring = document.createElement('span');
  ring.style.cssText = [
    'position:absolute', `left:${cx}px`, `top:${cy}px`,
    'width:24px','height:24px','margin:-12px 0 0 -12px','border-radius:50%',
    'border:2px solid rgba(235,215,255,0.98)',
    'box-shadow:0 0 30px 10px rgba(210,170,255,0.95), 0 0 70px 26px rgba(160,100,255,0.75), 0 0 140px 50px rgba(140,70,255,0.5), inset 0 0 24px rgba(220,185,255,0.65)',
    'pointer-events:none',
    'animation:si-burst-ring 900ms cubic-bezier(.12,.7,.2,1) forwards',
  ].join(';');
  host.appendChild(ring);
  const core = document.createElement('span');
  core.style.cssText = [
    'position:absolute', `left:${cx}px`, `top:${cy}px`,
    'width:10px','height:10px','margin:-5px 0 0 -5px','border-radius:50%',
    'background:radial-gradient(circle, #fff 0%, rgba(220,185,255,0.95) 40%, rgba(160,100,255,0.0) 75%)',
    'box-shadow:0 0 40px 18px rgba(230,210,255,1), 0 0 100px 45px rgba(170,110,255,0.85), 0 0 180px 80px rgba(140,70,255,0.55)',
    'pointer-events:none',
    'animation:si-burst-ring 700ms cubic-bezier(.1,.6,.2,1) forwards',
  ].join(';');
  host.appendChild(core);
  document.body.appendChild(host);
  setTimeout(() => { host.remove(); }, 1700);
};

const triggerIntroBurst = () => {
  if (globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches) return;
  const stage = queryOne('#session-intro .si-stage') || queryOne('#session-intro');
  if (!stage) return;
  const reduce = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches
    || document.body.classList.contains('no-motion');
  if (reduce) return;
  stage.querySelectorAll('.si-burst').forEach((n) => n.remove());
  const count = 44;
  const frag = document.createDocumentFragment();
  for (let i = 0; i < count; i += 1) {
    const p = document.createElement('span');
    p.className = 'si-burst';
    const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.4;
    const dist = 110 + Math.random() * 260;
    const tx = Math.cos(angle) * dist;
    const ty = Math.sin(angle) * dist * 0.75;
    const size = 5 + Math.random() * 10;
    const dur = 650 + Math.random() * 550;
    const delay = Math.random() * 70;
    const hue = 255 + Math.floor(Math.random() * 45);
    const light = 78 + Math.floor(Math.random() * 12);
    p.style.cssText = [
      'position:absolute',
      'left:50%',
      'top:46%',
      `width:${size.toFixed(1)}px`,
      `height:${size.toFixed(1)}px`,
      `margin:${(-size / 2).toFixed(1)}px 0 0 ${(-size / 2).toFixed(1)}px`,
      'border-radius:50%',
      `background:radial-gradient(circle at 30% 30%, #fff, hsla(${hue},100%,${light}%,0.98) 45%, hsla(${hue},100%,70%,0.0) 75%)`,
      `box-shadow:0 0 16px 5px hsla(${hue},100%,88%,1), 0 0 40px 14px hsla(${hue},100%,70%,0.95), 0 0 90px 28px hsla(${hue},100%,62%,0.65), 0 0 140px 44px rgba(140,70,255,0.35)`,
      'pointer-events:none',
      'z-index:6',
      `--tx:${tx.toFixed(1)}px`,
      `--ty:${ty.toFixed(1)}px`,
      `animation:si-burst-fly ${dur.toFixed(0)}ms cubic-bezier(.16,.84,.44,1) ${delay.toFixed(0)}ms forwards`,
    ].join(';');
    frag.appendChild(p);
  }
  stage.appendChild(frag);
  // central flash ring
  const ring = document.createElement('span');
  ring.className = 'si-burst si-burst-ring';
  ring.style.cssText = [
    'position:absolute','left:50%','top:46%','width:24px','height:24px',
    'margin:-12px 0 0 -12px','border-radius:50%',
    'border:2px solid rgba(235,215,255,0.98)',
    'box-shadow:0 0 30px 10px rgba(210,170,255,0.95), 0 0 70px 26px rgba(160,100,255,0.75), 0 0 140px 50px rgba(140,70,255,0.5), inset 0 0 24px rgba(220,185,255,0.65)',
    'pointer-events:none','z-index:6',
    'animation:si-burst-ring 900ms cubic-bezier(.12,.7,.2,1) forwards',
  ].join(';');
  stage.appendChild(ring);
  // second inner glow pulse
  const core = document.createElement('span');
  core.className = 'si-burst';
  core.style.cssText = [
    'position:absolute','left:50%','top:46%','width:10px','height:10px',
    'margin:-5px 0 0 -5px','border-radius:50%',
    'background:radial-gradient(circle, #fff 0%, rgba(220,185,255,0.95) 40%, rgba(160,100,255,0.0) 75%)',
    'box-shadow:0 0 40px 18px rgba(230,210,255,1), 0 0 100px 45px rgba(170,110,255,0.85), 0 0 180px 80px rgba(140,70,255,0.55)',
    'pointer-events:none','z-index:6',
    'animation:si-burst-ring 700ms cubic-bezier(.1,.6,.2,1) forwards',
  ].join(';');
  stage.appendChild(core);
  setTimeout(() => { stage.querySelectorAll('.si-burst').forEach((n) => n.remove()); }, 1600);
};

const GPU_CACHE_KEY = 'ps5es:gpu-context';

const readGraphicsContext = () => {
  let gpu;
  try {
    /* Probing WebGL during the intro forces a GPU process round-trip. Cache the
       answer and release the probe context so later frames stay on the compositor. */
    gpu = localStorage.getItem(GPU_CACHE_KEY) || 'unknown';
    if (gpu === 'unknown') {
      const canvas = document.createElement('canvas');
      const gl = canvas.getContext('webgl') || canvas.getContext('experimental-webgl');
      if (gl) {
        const info = gl.getExtension('WEBGL_debug_renderer_info');
        gpu = String(
          info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
        );
        gl.getExtension('WEBGL_lose_context')?.loseContext();
      }
      if (gpu !== 'unknown') localStorage.setItem(GPU_CACHE_KEY, gpu);
    }
  } catch {
    gpu = 'unknown';
  }
  const state = getState();
  return {
    version: state.version || '0',
    backend: 'webgl',
    gpu: String(gpu || 'unknown'),
    driver: navigator.userAgent || 'unknown',
    resolution: `${screen.width}x${screen.height}`,
    resourceHash: `${state.games.length}:${state.config?.avatar || ''}`,
  };
};

export const createBootOrchestrator = ({
  machine = createBootStateMachine({ now: monotonic }),
  preparation = createShaderPreparation({ progressDelayMs: 900, now: monotonic }),
  playCue = (name) => playSound(name),
  announce = (message) => {
    const region = queryOne('#sr-status');
    if (region) region.textContent = message;
  },
  onFirstRunComplete = (config) => saveConfig({ ...config, firstRunIntroSeen: true }),
  onLibraryReady = () => {},
  onWelcomeReady = () => {},
} = {}) => {
  let introResolve = null;
  let introSkipRequested = false;
  let bootToken = 0;
  let introPlaying = false;
  let welcomeDismissing = false;
  let preparationStarted = false;
  let preparationPromise = null;
  let libraryReadyHandler = onLibraryReady;
  let welcomeReadyHandler = onWelcomeReady;

  const el = (selector) => queryOne(selector);
  const reducedMotion = () => getState().config?.appearance?.motion === false;
  const bootScale = () => {
    const cfg = getState().config || {};
    if (cfg.appearance?.motion === false) return 0;
    const raw = Number(cfg.bootDurationMs);
    if (Number.isFinite(raw) && raw <= 0) return 0;
    const base = Number.isFinite(raw) && raw > 0 ? raw : 1800;
    return Math.max(0.25, Math.min(2, base / 1800));
  };
  const duration = (ms) => {
    if (reducedMotion()) return Math.min(ms, 80);
    const scale = bootScale();
    if (scale === 0) return 0;
    return Math.round(ms * scale);
  };
  const show = (selector) => el(selector)?.classList.remove('hidden');
  const hide = (selector) => el(selector)?.classList.add('hidden');
  const phase = (selector, name) => {
    const node = el(selector);
    if (!node) return;
    node.dataset.phase = name;
    show(selector);
  };

  const frameSequence = ({ ms, onFrame }) => {
    const token = ++bootToken;
    const total = duration(ms);
    return new Promise((resolve) => {
      const started = monotonic();
      let finished = false;
      const finish = () => {
        if (finished) return;
        finished = true;
        clearTimeout(watchdog);
        resolve();
      };
      const step = () => {
        if (token !== bootToken) return finish();
        const elapsed = monotonic() - started;
        const progress = Math.min(1, elapsed / total);
        onFrame?.(progress, easeOutCubic(progress), easeInOutCubic(progress));
        if (progress < 1 && total > 0) requestAnimationFrame(step);
        else finish();
      };
      /* rAF pauses in a hidden window; never leave boot stalled there. */
      const watchdog = setTimeout(() => {
        if (token !== bootToken || !document.hidden) return;
        onFrame?.(1, 1, 1);
        finish();
      }, total + 400);
      step();
    });
  };

  /* Preparation is deliberately silent: it runs before any view is built, so
     there is nothing to report to the user and no panel to flash on boot. */
  const setProgressPanel = () => {
    el('#prep-panel')?.classList.add('hidden');
  };

  const startPreparation = () => {
    if (preparationStarted) return preparationPromise;
    preparationStarted = true;
    performance.mark?.('ps5es:graphics-prep-start');
    /* main.js starts us before the first view; apply the saved timing here too. */
    const prepConfig = getState().config || {};
    preparation.setProgressDelay?.(prepConfig.preparationProgressDelayMs ?? 900);
    preparation.setMinDuration?.(prepConfig.preparationMinMs ?? 0);
    preparation.setTasks([
      {
        id: 'ui-symbols',
        label: 'Símbolos da interface',
        priority: 3,
        run: async () => {
          const svg = el('#shell-mark')?.outerHTML;
          if (!svg) return;
          const image = new Image();
          image.src = `data:image/svg+xml,${encodeURIComponent(svg)}`;
          if (image.decode) await image.decode();
        },
        fallback: async () => {},
      },
      {
        id: 'game-art',
        label: 'Arte da biblioteca',
        priority: 2,
        run: async () => {
          const game = getState().games.find((item) => item.cover || item.snap);
          const source = game?.snap || game?.cover;
          if (!source || /^https?:\/\//i.test(String(source))) return;
          const image = new Image();
          image.decoding = 'async';
          image.src = source;
          if (image.decode) await image.decode().catch(() => {});
        },
        fallback: async () => {},
      },
      {
        id: 'fonts',
        label: 'Tipografia',
        priority: 1,
        run: async () => {
          if (document.fonts?.ready) await document.fonts.ready;
        },
        fallback: async () => {},
      },
    ]);
    preparationPromise = preparation.start(readGraphicsContext()).then((result) => {
      setProgressPanel();
      return result;
    });
    return preparationPromise;
  };

  /* Called by main.js before the first view is constructed. */
  const prepareGraphics = () => startPreparation();

  const waitForPreparation = async () => {
    const prepConfig = getState().config || {};
    const fastBoot = (prepConfig.bootDurationMs ?? 0) === 0 && (prepConfig.preparationMinMs ?? 0) === 0;
    if (fastBoot) return; // warm-up runs in background; never delay boot
    /* Never let a stuck task hold the console forever, but respect the full
       preparation window (including the shader settling time) when it is healthy. */
    const deadline = monotonic() + 4000;
    while (preparation.progress().state === PREP_STATE.RUNNING) {
      setProgressPanel();
      if (monotonic() >= deadline) {
        preparation.cancel?.();
        break;
      }
      await wait(reducedMotion() ? 20 : 50);
    }
    setProgressPanel();
  };

  const fadeOutScene = async (selector, ms) => {
    const scene = el(selector);
    scene?.classList.add('leaving');
    await wait(duration(ms));
    hide(selector);
    scene?.classList.remove('leaving');
  };

  const finishBoot = async () => {
    if (machine.state() === S.SYSTEM_INITIALIZING) machine.send('INIT_DONE');
    if (!canFinishBoot(machine.state())) {
      console.warn('[boot] finishBoot recovery from unexpected state:', machine.state());
      machine.reset(S.USER_SESSION_READY);
    }
    if (machine.state() === S.SHADER_PREPARATION && !machine.send('PREP_DONE')) {
      machine.reset(S.USER_SESSION_READY);
    }
    updateState({ isBooting: false });
    playCue('sessionReady');
    const state = getState();
    if (state.config?.showWelcome || state.consoleMode) {
      updateState({ isWelcomeVisible: true });
      welcomeReadyHandler();
      show('#welcome');
      hide('#prep-panel');
      void fadeOutScene('#session-intro', 900);
      announce('Sessão pronta. Clique, pressione qualquer tecla ou use o botão de sistema para continuar.');
    } else {
      hide('#prep-panel');
      enterLibrary({ fadeBoot: true });
    }
  };

  const enterLibrary = ({ fadeBoot = false } = {}) => {
    const current = machine.state();
    if (current !== S.USER_SESSION_READY && current !== S.HOME_TRANSITION) return;
    machine.send('ENTER');
    updateState({ isWelcomeVisible: false });
    runCommand('focusFirstHomeGame');
    runCommand('layoutHome', true);
    runCommand('updateHomeHero', true);
    document.body.classList.remove('home-enter');
    void el('#app')?.offsetWidth;
    document.body.classList.add('home-enter');
    if (fadeBoot) void fadeOutScene('#session-intro', 900);
    else hide('#session-intro');
    setTimeout(() => document.body.classList.remove('home-enter'), duration(2600));
    announce('Biblioteca de jogos pronta.');
    setTimeout(() => libraryReadyHandler(), 10);
  };

  const runFirstRunIntro = async () => {
    introPlaying = true;
    introSkipRequested = false;
    introBurstFired = false;
    phase('#first-run-intro', 'symbol');
    playCue('boot');
    await frameSequence({
      ms: 350,
      onFrame: (progress, eased) => el('#first-run-intro')?.style.setProperty('--reveal', String(eased)),
    });
    phase('#first-run-intro', 'converge');
    await frameSequence({
      ms: 1050,
      onFrame: (progress) => {
        el('#first-run-intro')?.style.setProperty('--converge', String(easeInOutCubic(progress)));
      },
    });
    phase('#first-run-intro', 'warm');
    await frameSequence({
      ms: 700,
      onFrame: (progress) => el('#first-run-intro')?.style.setProperty('--warm', String(easeInOutCubic(progress))),
    });
    phase('#first-run-intro', 'console');
    await frameSequence({
      ms: 1200,
      onFrame: (progress) => {
        el('#first-run-intro')?.style.setProperty('--arrive', String(easeOutCubic(progress)));
      },
    });
    phase('#first-run-intro', 'await');
    announce('Clique, pressione qualquer tecla ou use o botão de sistema para continuar.');
    await new Promise((resolve) => {
      if (introSkipRequested) {
        introSkipRequested = false;
        resolve();
        return;
      }
      introResolve = resolve;
    });
    introResolve = null;
    el('#first-run-intro')?.classList.add('leaving');
    playCue('sessionReady');
    await wait(duration(220));
    hide('#first-run-intro');
    el('#first-run-intro')?.classList.remove('leaving');
    introPlaying = false;
    await onFirstRunComplete(getState().config || {});
  };

  let introBurstFired = false;
  const acknowledgeIntro = () => {
    if (!introPlaying) return false;
    if (!introBurstFired) {
      introBurstFired = true;
      triggerIntroBurst();
    }
    if (!introResolve) {
      introSkipRequested = true;
      return true;
    }
    const resolve = introResolve;
    introResolve = null;
    resolve();
    return true;
  };

  const runNormalBoot = async ({ wake = false } = {}) => {
    const config = getState().config || {};
    bootToken += 1;
    buildSessionParticles();
    restartSessionMark();
    if (machine.state() === S.RESTING) machine.send('WAKE');
    else if (machine.state() === S.OFF) machine.send('BOOT');
    if (wake) {
      phase('#session-intro', 'wake');
      playCue('sessionReady');
      prepareGraphics();
      await frameSequence({
        ms: Math.min(500, Math.max(160, config.wakeDurationMs ?? 260)),
        onFrame: (progress) => {
          el('#session-intro')?.style.setProperty('--boot', String(easeInOutCubic(progress)));
        },
      });
      if (!machine.send('INTRO_DONE')) return;
      machine.send('INIT_DONE');
    } else {
      phase('#session-intro', 'enter');
      playCue('boot');
      prepareGraphics();
      await frameSequence({
        ms: Math.min(3000, Math.max(1500, config.bootDurationMs ?? 1800)),
        onFrame: (progress) => {
          el('#session-intro')?.style.setProperty('--boot', String(easeInOutCubic(progress)));
        },
      });
      phase('#session-intro', 'initializing');
      if (!machine.send('INTRO_DONE')) return;
      machine.send('INIT_DONE');
    }
    machine.setCritical(true);
    await waitForPreparation();
    machine.setCritical(false);
    await finishBoot();
  };

  const dismissWelcome = () => {
    if (welcomeDismissing) return true;
    if (machine.state() !== S.USER_SESSION_READY) return false;
    if (!getState().isWelcomeVisible) {
      enterLibrary();
      return true;
    }
    welcomeDismissing = true;
    updateState({ isWelcomeVisible: false });
    playCue('select');
    triggerScreenBurst();
    const welcome = el('#welcome');
    welcome?.classList.add('leaving');
    /* Build the home row underneath the profile so the reveal never snaps. */
    enterLibrary();
    setTimeout(() => {
      welcome?.classList.add('out');
      welcome?.classList.remove('leaving');
    }, duration(180));
    setTimeout(() => {
      welcome?.classList.add('hidden');
      welcome?.classList.remove('out');
      welcomeDismissing = false;
    }, duration(1280));
    return true;
  };

  const leaveOverlayForPanel = () => {
    updateState({ isOverlayOpen: false });
    void closeControlCenterVisual();
  };

  const overlayActions = [
    ['resume', 'Retomar jogo', () => resumeFromOverlay({ notifyMain: true })],
    ['library', 'Biblioteca', () => goHomeFromOverlay()],
    ['settings', 'Configurações', () => {
      leaveOverlayForPanel();
      runCommand('openSettings');
    }],
    ['controls', 'Controles', () => {
      leaveOverlayForPanel();
      runCommand('openSettings', 'controls');
    }],
    ['savestate', 'Salvar estado', () => showToast(
      'Salvar estado indisponível',
      'Este emulador não expõe salvamento rápido para esta sessão.',
      { kind: 'info' },
    )],
    ['exit', 'Sair do jogo', () => exitGameFromOverlay()],
    ['power', 'Energia', () => runCommand('openPowerMenu')],
  ];

  const bindOverlayActions = () => {
    const panel = el('#control-center-overlay');
    if (!panel || panel.dataset.bound) return;
    panel.dataset.bound = 'true';
    panel.querySelectorAll('[data-cca]').forEach((button) => {
      button.addEventListener('click', () => {
        const action = overlayActions.find(([name]) => name === button.dataset.cca);
        action?.[2]();
      });
    });
  };

  const controlOverlayActive = () =>
    machine.state() === S.CONTROL_CENTER_OPENING || machine.state() === S.CONTROL_CENTER_OVERLAY;

  const revealControlCenter = () => {
    /* The launch handoff veil sits above the control center; reveal the shell. */
    hideConsoleTransition();
    updateState({ isOverlayOpen: true });
    bindOverlayActions();
    const overlay = el('#control-center-overlay');
    show('#control-center-overlay');
    void overlay?.offsetWidth;
    overlay?.classList.add('active');
    playCue('overlayOpen');
    const first = el('#control-center-overlay [data-cca="resume"]');
    if (first) focusElement(first, { silent: true, noScroll: true });
    announce('Centro de controle aberto. Retomar jogo selecionado.');
  };

  const openControlCenter = () => {
    if (!controlOverlayActive() && !machine.send('PS_SHORT')) return false;
    /* Repeated PS presses must never replay a queued resume after this open. */
    machine.clearPending();
    revealControlCenter();
    if (machine.state() === S.CONTROL_CENTER_OPENING) machine.send('OPENED');
    machine.clearPending();
    return true;
  };

  const closeControlCenterVisual = async ({ immediate = false } = {}) => {
    const overlay = el('#control-center-overlay');
    overlay?.classList.remove('active');
    if (immediate) {
      hide('#control-center-overlay');
      return;
    }
    await wait(duration(150));
    hide('#control-center-overlay');
  };

  const resumeFromOverlay = ({ notifyMain = false } = {}) => {
    const state = machine.state();
    const alreadyResumed = state === S.GAME_RESUME || state === S.IN_GAME;
    if (
      !alreadyResumed &&
      state !== S.CONTROL_CENTER_OVERLAY &&
      state !== S.CONTROL_CENTER_OPENING
    ) {
      return false;
    }
    machine.clearPending();
    if (!alreadyResumed) {
      machine.send(state === S.CONTROL_CENTER_OPENING ? 'CANCEL' : 'PS_SHORT');
      machine.clearPending();
    }
    playCue('overlayClose');
    updateState({ isOverlayOpen: false });
    void closeControlCenterVisual({ immediate: alreadyResumed });
    if (machine.state() === S.GAME_RESUME) {
      machine.send('RESUMED');
      machine.clearPending();
    }
    if (notifyMain) invokeMain('game:resume');
    announce('Jogo retomado.');
    return true;
  };

  const exitGameFromOverlay = () => {
    machine.send('GAME_EXIT');
    playCue('overlayClose');
    updateState({ isOverlayOpen: false, isGameRunning: false });
    void closeControlCenterVisual();
    invokeMain('game:kill');
    runCommand('refreshHome');
    announce('Jogo fechado. Biblioteca pronta.');
  };

  const goHomeFromOverlay = () => {
    machine.send('HOME');
    playCue('overlayClose');
    const overlay = el('#control-center-overlay');
    overlay?.classList.add('to-library');
    updateState({ isOverlayOpen: false });
    runCommand('setView', 'library');
    setTimeout(() => {
      void closeControlCenterVisual();
      overlay?.classList.remove('to-library');
      invokeMain('game:kill');
      machine.send('ENTER');
      runCommand('refreshLibrary');
      const first = el('.gcard');
      if (first) focusElement(first, { silent: true, noScroll: true });
      announce('Biblioteca aberta.');
    }, duration(220));
  };

  const handleButton = (button, isRepeat) => {
    if (isRepeat) return false;
    if (acknowledgeIntro()) return true;
    /* A burst of PS presses can leave the flag and the machine out of sync;
       reconcile here so directional/face buttons never get stranded. */
    if (machine.state() === S.IN_GAME && getState().isOverlayOpen) {
      updateState({ isOverlayOpen: false });
      void closeControlCenterVisual({ immediate: true });
    } else if (controlOverlayActive() && !getState().isOverlayOpen) {
      revealControlCenter();
    }
    const state = machine.state();
    const confirm = button === 'a' || button === 'guide';
    if (state === S.BOOT_INTRO || state === S.WAKE_INTRO || state === S.SYSTEM_INITIALIZING || state === S.SHADER_PREPARATION) {
      if (confirm || button === 'b') machine.send('SKIP');
      return true;
    }
    if (state === S.USER_SESSION_READY) return dismissWelcome();
    if (state === S.IN_GAME) {
      if (button === 'guide') {
        invokeMain('game:overlay');
        return true;
      }
      return false;
    }
    if (state === S.CONTROL_CENTER_OVERLAY || state === S.CONTROL_CENTER_OPENING) {
      if (button === 'a') {
        activateFocused();
        return true;
      }
      if (button === 'guide' || button === 'b') {
        return resumeFromOverlay({ notifyMain: true });
      }
      return false;
    }
    return false;
  };

  const handlePsLong = () => {
    const state = machine.state();
    if (
      state === S.BOOT_INTRO ||
      state === S.WAKE_INTRO ||
      state === S.SYSTEM_INITIALIZING ||
      state === S.SHADER_PREPARATION
    ) {
      return false;
    }
    const wasOverlay =
      state === S.CONTROL_CENTER_OVERLAY || state === S.CONTROL_CENTER_OPENING;
    if (wasOverlay) {
      machine.clearPending();
      machine.send(state === S.CONTROL_CENTER_OPENING ? 'CANCEL' : 'PS_SHORT');
      machine.clearPending();
      if (machine.state() === S.GAME_RESUME) {
        machine.send('RESUMED');
        machine.clearPending();
      }
    }
    updateState({ isOverlayOpen: false });
    void closeControlCenterVisual({ immediate: true });
    hideConsoleTransition();
    void runCommand('openPowerMenu').then((choice) => {
      /* A cancelled power menu still has to hand the game back to the player. */
      if (getState().isGameRunning && choice !== 'off' && choice !== 'quit') {
        invokeMain('game:resume');
      }
    });
    announce('Menu de energia aberto.');
    return true;
  };

  const markInGame = () => {
    if (machine.state() === S.GAME_LIBRARY || machine.state() === S.USER_SESSION_READY) {
      machine.send('LAUNCH');
    }
  };

  const markGameExited = () => {
    if (machine.state() !== S.OFF && machine.state() !== S.GAME_LIBRARY) machine.send('GAME_EXIT');
    updateState({ isOverlayOpen: false });
    hide('#control-center-overlay');
  };

  const replayFirstRunIntro = async () => {
    machine.reset(S.OFF);
    runCommand('setView', 'home');
    updateState({ isWelcomeVisible: false, isBooting: true, isOverlayOpen: false });
    await runFirstRunIntro();
    await runNormalBoot();
  };

  const handleVisibility = () => {
    if (document.hidden && machine.state() === S.GAME_LIBRARY) machine.send('SLEEP');
    else if (!document.hidden && machine.state() === S.RESTING) void runNormalBoot({ wake: true });
  };

  const bindSceneControls = () => {
    el('#prep-cancel')?.addEventListener('click', () => {
      if (preparation.progress().state !== PREP_STATE.RUNNING) return;
      preparation.cancel();
      setProgressPanel();
      announce('Preparação cancelada. Continuando com os recursos disponíveis.');
    });
    el('.fri-system-btn')?.addEventListener('click', () => acknowledgeIntro());
    el('#first-run-intro')?.addEventListener('pointerdown', () => acknowledgeIntro());
    el('#session-intro')?.addEventListener('pointerdown', () => {
      triggerScreenBurst(el('#session-intro'));
    }, { passive: true });
    document.addEventListener(
      'keydown',
      (event) => {
        if (acknowledgeIntro()) event.preventDefault();
      },
      true,
    );
  };

  return {
    machine,
    preparation,
    prepareGraphics,
    setHandlers: (handlers = {}) => {
      if (typeof handlers.onLibraryReady === 'function') {
        libraryReadyHandler = handlers.onLibraryReady;
      }
      if (typeof handlers.onWelcomeReady === 'function') {
        welcomeReadyHandler = handlers.onWelcomeReady;
      }
    },
    start: async () => {
      bindOverlayActions();
      bindSceneControls();
      document.addEventListener('visibilitychange', handleVisibility);
      document.body.classList.add('ready');
      const config = getState().config || {};
      preparation.setProgressDelay?.(config.preparationProgressDelayMs ?? 900);
      preparation.setMinDuration?.(config.preparationMinMs ?? 1200);
      if (!config.firstRunIntroSeen) {
        await runFirstRunIntro();
        await runNormalBoot();
      } else {
        await runNormalBoot();
      }
    },
    handleButton,
    handlePsLong,
    dismissWelcome,
    openControlCenter,
    resumeFromOverlay,
    goHomeFromOverlay,
    replayFirstRunIntro,
    markInGame,
    markGameExited,
    state: () => machine.state(),
  };
};

export const bootOrchestrator = createBootOrchestrator();
