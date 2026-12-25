import { execFileSync } from 'node:child_process';
import { isLinux, isWindows, hasCmd, optionalRequire } from '../../platform/index.js';

const koffi = isWindows ? optionalRequire('koffi') : null;
const now = () => Date.now();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const safeExec = (cmd, args, timeout = 1500) => {
  try { return execFileSync(cmd, args, { encoding: 'utf8', timeout, stdio: ['ignore', 'pipe', 'ignore'] }); }
  catch { return null; }
};

// ---------------- Linux (PipeWire / PulseAudio) ----------------
// Strategy: prefer pactl (works on PulseAudio and PipeWire-Pulse, default on Arch),
// fall back to pw-dump (native PipeWire) when pactl is missing.

const parsePactlSinkInputs = (text) => {
  const blocks = String(text || '').split(/\n(?=Sink Input #)/g);
  const items = [];
  for (const block of blocks) {
    if (!block.includes('Sink Input #')) continue;
    const props = {};
    const propRe = /^\s*([a-zA-Z0-9_.-]+)\s*=\s*"?([^"\n]*)"?\s*$/gm;
    let m;
    while ((m = propRe.exec(block))) props[m[1]] = m[2];
    const idMatch = block.match(/Sink Input #(\d+)/);
    const corked = /Corked:\s*yes/i.test(block);
    const muted = /Mute:\s*yes/i.test(block);
    const pid = Number(props['application.process.id'] || props['application.process.host.id'] || 0) || 0;
    items.push({ id: idMatch ? Number(idMatch[1]) : 0, pid, corked, muted, props });
  }
  return items;
};

const listLinuxSinkInputsPactl = () => {
  const out = safeExec('pactl', ['list', 'sink-inputs']);
  if (out == null) return null;
  return parsePactlSinkInputs(out);
};

const listLinuxNodesPwDump = () => {
  const out = safeExec('pw-dump', [], 2000);
  if (!out) return null;
  try {
    const data = JSON.parse(out);
    const items = [];
    for (const obj of data) {
      if (obj?.type !== 'PipeWire:Interface:Node') continue;
      const props = obj.info?.props || {};
      const mediaClass = String(props['media.class'] || '');
      if (!mediaClass.startsWith('Stream/Output/Audio')) continue;
      const pid = Number(props['application.process.id'] || 0) || 0;
      const running = obj.info?.state === 'running';
      const muted = Boolean(props['muted'] || props['node.muted']);
      items.push({ pid, corked: !running, muted, props });
    }
    return items;
  } catch {
    return null;
  }
};

const linuxAudioSnapshot = () => {
  if (hasCmd('pactl')) {
    const inputs = listLinuxSinkInputsPactl();
    if (inputs) return { source: 'pactl', inputs };
    // pactl exists but failed (e.g. pulse socket not ready) - try pw-dump
  }
  if (hasCmd('pw-dump')) {
    const inputs = listLinuxNodesPwDump();
    if (inputs) return { source: 'pw-dump', inputs };
  }
  return { source: null, inputs: null };
};

const waitForLinuxGameAudio = async (options = {}) => {
  const {
    timeoutMs = 25000,
    pollMs = 400,
    sustainMs = 1200,
    pids = null,
  } = options;
  const pidSet = Array.isArray(pids) && pids.length ? new Set(pids.map(Number).filter(Boolean)) : null;

  const first = linuxAudioSnapshot();
  if (!first.source) {
    return { detected: false, reason: 'audio-monitor-unavailable-linux-no-backend' };
  }

  const started = now();
  let firstActiveAt = 0;
  while (now() - started < timeoutMs) {
    const snap = linuxAudioSnapshot();
    const inputs = snap.inputs;
    if (inputs == null) {
      // backend temporarily unavailable; keep waiting until timeout
      await sleep(pollMs);
      continue;
    }
    const active = inputs.filter((it) => !it.corked && !it.muted && (!pidSet || pidSet.has(it.pid)));
    const anyActive = active.length > 0;
    // Fallback: if we don't know the PID, accept any active non-corked sink-input/stream.
    const fallbackActive = !pidSet ? inputs.some((it) => !it.corked && !it.muted) : false;
    const ok = pidSet ? anyActive : fallbackActive;
    if (ok) {
      if (!firstActiveAt) firstActiveAt = now();
      if (now() - firstActiveAt >= sustainMs) {
        const match = (pidSet ? active[0] : inputs.find((it) => !it.corked && !it.muted)) || null;
        return { detected: true, reason: 'audio-active', source: snap.source, pid: match?.pid || 0 };
      }
    } else {
      firstActiveAt = 0;
    }
    await sleep(pollMs);
  }
  return { detected: false, reason: 'audio-timeout', source: first.source };
};

// ---------------- Windows (WASAPI via koffi, unchanged) ----------------
function withWinAudio() {
  const k = koffi;
  const STGM_READ = 0;
  const CLSCTX_ALL = 23;
  const AUDCLNT_S_NO_CURRENT_POSITION = 0x000D000D;
  const DEVICE_STATE_ACTIVE = 0x00000001;
  const eRender = 0;
  const eConsole = 0;

  const ole32 = k.load('ole32.dll');
  const avrt = k.load('avrt.dll');
  ole32.CoInitializeEx('void', ['void *', 'uint32'])(null, 0);

  const makeGuid = (s) => {
    const hex = s.replace(/[{}-]/g, '');
    return {
      Data1: parseInt(hex.slice(0, 8), 16),
      Data2: parseInt(hex.slice(8, 12), 16),
      Data3: parseInt(hex.slice(12, 16), 16),
      Data4: Buffer.from(hex.slice(16, 32), 'hex'),
    };
  };

  const CLSID_MM_DEVICE_ENUMERATOR = makeGuid('{BCDE0395-E52F-467C-8E3D-C4579291692E}');
  const IID_MM_DEVICE_ENUMERATOR = makeGuid('{A95664D2-9614-4F35-A746-DE8DB63617E6}');
  const IID_AUDIO_METER = makeGuid('{C02216F6-8C67-4B5B-9D00-D008E73E0064}');
  const GUID_NULL = makeGuid('{00000000-0000-0000-0000-000000000000}');

  const objVt = (n) => k.proto(`void * __stdcall(void *this, ${n})`);
  const IUnknown = {
    QueryInterface: objVt('void **riid, void **ppv'),
    AddRef: objVt(''),
    Release: objVt(''),
  };
  const IMMDeviceEnumerator = k.Interface('IMMDeviceEnumerator', IUnknown, {
    EnumAudioEndpoints: objVt('int dataFlow, uint32 stateMask, void **ppDevices'),
    GetDefaultAudioEndpoint: objVt('int dataFlow, int role, void **ppEndpoint'),
    GetDevice: objVt('void *pwstrId, void **ppDevice'),
    RegisterEndpointNotificationCallback: objVt('void *pClient'),
    UnregisterEndpointNotificationCallback: objVt('void *pClient'),
  });
  const IMMDevice = k.Interface('IMMDevice', IUnknown, {
    Activate: objVt('void *iid, uint32 clsCtx, void *activationParams, void **ppInterface'),
    OpenPropertyStore: objVt('uint32 stgmAccess, void **ppProperties'),
    GetId: objVt('void **ppstrId'),
    GetState: objVt('uint32 *pdwState'),
  });
  const IAudioMeterInformation = k.Interface('IAudioMeterInformation', IUnknown, {
    GetPeakValue: objVt('float *pfPeak'),
  });

  const CoCreateInstance = ole32.func('int32 __stdcall CoCreateInstance(void *rclsid, void *pUnkOuter, uint32 dwClsContext, void *riid, void **ppv)');
  const AvSetMmThreadCharacteristicsW = avrt.func('void * __stdcall AvSetMmThreadCharacteristicsW(const uint16 *taskName, uint32 *taskIndex)');
  const AvRevertMmThreadCharacteristics = avrt.func('int __stdcall AvRevertMmThreadCharacteristics(void *avrtHandle)');
  const getPeak = k.func('int __stdcall GetPeakValue(void *this, float *pfPeak)');

  return { CoCreateInstance, AvSetMmThreadCharacteristicsW, AvRevertMmThreadCharacteristics, getPeak, CLSID_MM_DEVICE_ENUMERATOR, IID_MM_DEVICE_ENUMERATOR, IID_AUDIO_METER, GUID_NULL, IMMDeviceEnumerator, IMMDevice, IAudioMeterInformation, CLSCTX_ALL, DEVICE_STATE_ACTIVE, eRender, eConsole, STGM_READ, AUDCLNT_S_NO_CURRENT_POSITION };
}

const waitForWindowsGameAudio = async (options = {}) => {
  if (!koffi) return { detected: false, reason: 'audio-monitor-unavailable' };
  const { timeoutMs = 25000, pollMs = 400, sustainMs = 1200, threshold = 0.01 } = options;
  const w = withWinAudio();
  const enumPtr = [null];
  let hr = w.CoCreateInstance(w.CLSID_MM_DEVICE_ENUMERATOR, null, w.CLSCTX_ALL, w.IID_MM_DEVICE_ENUMERATOR, enumPtr);
  if (hr !== 0 || !enumPtr[0]) return { detected: false, reason: 'audio-monitor-unavailable' };
  const enumerator = koffi.cast(enumPtr[0], w.IMMDeviceEnumerator);
  const endpointPtr = [null];
  hr = enumerator.GetDefaultAudioEndpoint(w.eRender, w.eConsole, endpointPtr);
  if (hr !== 0 || !endpointPtr[0]) return { detected: false, reason: 'audio-monitor-unavailable' };
  const device = koffi.cast(endpointPtr[0], w.IMMDevice);
  const meterPtr = [null];
  hr = device.Activate(w.IID_AUDIO_METER, w.CLSCTX_ALL, null, meterPtr);
  if (hr !== 0 || !meterPtr[0]) return { detected: false, reason: 'audio-monitor-unavailable' };
  const meter = koffi.cast(meterPtr[0], w.IAudioMeterInformation);

  const started = now();
  let firstActiveAt = 0;
  while (now() - started < timeoutMs) {
    const peakBuf = [0];
    try {
      const r = w.getPeak(meter, peakBuf);
      const peak = peakBuf[0] || 0;
      const active = r === 0 && peak >= threshold;
      if (active) {
        if (!firstActiveAt) firstActiveAt = now();
        if (now() - firstActiveAt >= sustainMs) return { detected: true, reason: 'audio-active', peak };
      } else {
        firstActiveAt = 0;
      }
    } catch {
      // keep polling
    }
    await sleep(pollMs);
  }
  return { detected: false, reason: 'audio-timeout' };
};

export const waitForGameAudio = async (options = {}) => {
  if (isWindows) return waitForWindowsGameAudio(options);
  if (isLinux) return waitForLinuxGameAudio(options);
  return { detected: false, reason: 'audio-monitor-unsupported-platform' };
};
