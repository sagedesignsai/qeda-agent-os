/**
 * The Settings section rail, kept outside `SettingsDialog` so navigation
 * helpers (and tests) can name a section without importing the dialog itself.
 * Icons are values, so a `.ts` module is enough — no JSX here.
 */

import {
  BotIcon,
  BoxesIcon,
  CableIcon,
  CpuIcon,
  HardDriveIcon,
  PaletteIcon,
  MousePointerIcon,
  CircleIcon,
  TerminalIcon,
  ShieldCheckIcon,
  SparklesIcon,
} from 'lucide-react';

export const SECTIONS = [
  { id: 'models', label: 'AI & Models', icon: BotIcon },
  { id: 'integrations', label: 'Integrations', icon: CableIcon },
  { id: 'ollama', label: 'Ollama Local', icon: CircleIcon },
  { id: 'offline', label: 'Offline Models', icon: HardDriveIcon },
  { id: 'builder', label: 'Builder & MCP', icon: CpuIcon },
  { id: 'skills', label: 'Skills', icon: SparklesIcon },
  { id: 'approvals', label: 'Approvals', icon: ShieldCheckIcon },
  { id: 'terminal', label: 'Terminal', icon: TerminalIcon },
  { id: 'embeddings', label: 'Embeddings', icon: BoxesIcon },
  { id: 'computeruse', label: 'Computer Use', icon: MousePointerIcon },
  { id: 'appearance', label: 'Appearance', icon: PaletteIcon },
] as const;

export type SettingsSectionId = (typeof SECTIONS)[number]['id'];
