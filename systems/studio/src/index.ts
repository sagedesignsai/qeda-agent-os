/**
 * @qeda/system-studio
 *
 * Showcase Studio domain system. Desktop code imports this package; the
 * package itself depends only on `@qeda/*` shared libraries.
 */

export const SYSTEM_STUDIO_PACKAGE = '@qeda/system-studio' as const;

export {
  bindStudioHost,
  getStudioHost,
  isStudioHostBound,
  registerStudioHandlers,
  registerStudioCompositionHandlers,
  registerStudioPrimitivePackHandlers,
  registerStudioProceduralScoreHandlers,
  registerStudioCopilotHandlers,
  registerStudioVoiceoverCopilotHandlers,
} from './main.js';
export type { StudioHost, StudioSqlDatabase, StudioWindowLike } from './main.js';
