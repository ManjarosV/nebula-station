import fs from 'node:fs';
import { createRequire } from 'node:module';
import { isWindows as IS_WINDOWS } from '../../platform/index.js';
import {
  AC_LINE_ONLINE,
  BATTERY_FLAG_NO_BATTERY,
  BATTERY_FLAG_UNKNOWN,
  MAX_BATTERY_PERCENT,
} from '../constants/system.js';

const require = createRequire(import.meta.url);
let getSystemPowerStatus = null;

const bindGetSystemPowerStatus = () => {
  if (getSystemPowerStatus) return getSystemPowerStatus;
  if (!IS_WINDOWS) return null;
  const koffi = require('koffi');
  const powerStatusStruct = koffi.struct('SYSTEM_POWER_STATUS', {
    ACLineStatus: 'uint8',
    BatteryFlag: 'uint8',
    BatteryLifePercent: 'uint8',
    SystemStatusFlag: 'uint8',
    BatteryLifeTime: 'uint32',
    BatteryFullLifeTime: 'uint32',
  });
  getSystemPowerStatus = koffi
    .load('kernel32.dll')
    .func('__stdcall', 'GetSystemPowerStatus', 'bool', [
      koffi.out(koffi.pointer(powerStatusStruct)),
    ]);
  return getSystemPowerStatus;
};

export const mapPowerStatusToBattery = (powerStatus) => {
  const hasNoBattery =
    powerStatus.BatteryFlag === BATTERY_FLAG_NO_BATTERY ||
    powerStatus.BatteryFlag === BATTERY_FLAG_UNKNOWN ||
    powerStatus.BatteryLifePercent > MAX_BATTERY_PERCENT;
  if (hasNoBattery) return null;
  return {
    level: powerStatus.BatteryLifePercent,
    charging: powerStatus.ACLineStatus === AC_LINE_ONLINE,
  };
};

const readLinuxBattery = () => {
  try {
    const base = '/sys/class/power_supply';
    const entries = fs.existsSync(base) ? fs.readdirSync(base) : [];
    const bat = entries.find((name) => /^BAT/i.test(name));
    if (!bat) return null;
    const dir = `${base}/${bat}`;
    const read = (name) => {
      try { return fs.readFileSync(`${dir}/${name}`, 'utf8').trim(); } catch { return ''; }
    };
    const capRaw = read('capacity');
    const status = read('status').toLowerCase();
    if (capRaw === '') return null;
    const level = Math.max(0, Math.min(100, Number(capRaw)));
    if (!Number.isFinite(level)) return null;
    return { level, charging: status === 'charging' || status === 'full' };
  } catch {
    return null;
  }
};

export const readBatteryStatus = () => {
  if (!IS_WINDOWS) return readLinuxBattery();
  try {
    const fn = bindGetSystemPowerStatus();
    if (!fn) return null;
    const powerStatus = {};
    if (!fn(powerStatus)) return null;
    return mapPowerStatusToBattery(powerStatus);
  } catch {
    return null;
  }
};
