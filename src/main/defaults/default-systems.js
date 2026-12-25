import { buildPcSystem } from './pc-system.js';
import { buildSystemCatalog } from './system-catalog.js';

// Keep defaults aligned with the Linux-focused system catalog.
export const buildDefaultSystems = () => [
  ...buildSystemCatalog(),
  buildPcSystem(),
];
