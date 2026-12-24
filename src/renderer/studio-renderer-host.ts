/**
 * Binds desktop chrome and Motion/Trace frame backends into Studio.
 */

import { bindStudioRendererHost } from '@qeda/system-studio/host';
import { setMotionProgramFrameBackend } from '@qeda/system-studio/renderer';
import { setTraceProgramFrameSvg } from '@qeda/system-studio/renderer';
import { ActiveProjectNotice } from '@/components/projects/ActiveProjectNotice';
import { ProjectFileBrowserDialog } from '@/components/projects/ProjectFileBrowserDialog';
import { AssetSearchDialog } from '@/components/resources/AssetSearchDialog';
import { traceProgramFrameSvg } from '@/lib/trace/program-frame';

export function ensureStudioRendererHost(): void {
  bindStudioRendererHost({
    ActiveProjectNotice,
    ProjectFileBrowserDialog,
    AssetSearchDialog,
  });
  setTraceProgramFrameSvg(traceProgramFrameSvg);
  // Motion's R3F host pulls three.js; load it only when a frame is requested
  // so Studio unit tests that never rasterize Motion programs stay in jsdom.
  setMotionProgramFrameBackend({
    renderFrame: async (request) => {
      const { getBrowserMotionProgramFrameBackend } = await import(
        './studio-motion-backend.js'
      );
      return getBrowserMotionProgramFrameBackend().renderFrame(request);
    },
  });
}
