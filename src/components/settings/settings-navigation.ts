/**
 * Section navigation shared by the settings views.
 *
 * Two paths, one destination:
 *  - `useSettingsNavigation()` lets a mounted view jump to another section
 *    (e.g. the compact ChatGPT row in AI & Models → Integrations).
 *  - `openSettingsSection()` dispatches a window event so any surface outside
 *    the dialog (error actions, command palette entries) can open Settings on a
 *    specific card. `AppLayout` owns the dialog and listens for the event.
 *
 * Keeping this free of JSX means both the dialog and non-React callers can
 * import it without pulling in a component.
 */

import { createContext, useContext } from 'react';
import type { SettingsSectionId } from './settings-sections';

export interface SettingsNavigationValue {
  /** Switch sections, optionally focusing a stable element id afterwards. */
  goToSection: (
    section: SettingsSectionId,
    options?: { focusId?: string },
  ) => void;
}

export const SettingsNavigationContext =
  createContext<SettingsNavigationValue | null>(null);

export function useSettingsNavigation(): SettingsNavigationValue {
  const value = useContext(SettingsNavigationContext);
  if (!value) {
    throw new Error(
      'useSettingsNavigation must be used inside the Settings dialog.',
    );
  }
  return value;
}

export interface OpenSettingsDetail {
  section?: SettingsSectionId;
  focusId?: string;
}

/** Event name used to open Settings from outside the dialog. */
export const OPEN_SETTINGS_EVENT = 'qeda:open-settings';

export function openSettingsSection(
  section?: SettingsSectionId,
  focusId?: string,
): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent<OpenSettingsDetail>(OPEN_SETTINGS_EVENT, {
      detail: { section, focusId },
    }),
  );
}
