/**
 * Jest setup: bind Studio renderer backends used by Showcase tests.
 * Main-process stores bind through src shims + ensureStudioHost().
 */

import { setTraceProgramFrameSvg } from '../../systems/studio/src/lib/primitives/trace/frame-backend';
import { traceProgramFrameSvg } from '../../src/lib/trace/program-frame';
import { bindStudioRendererHost } from '../../systems/studio/src/renderer/host';
import { ActiveProjectNotice } from '../../src/components/projects/ActiveProjectNotice';
import { ProjectFileBrowserDialog } from '../../src/components/projects/ProjectFileBrowserDialog';
import { AssetSearchDialog } from '../../src/components/resources/AssetSearchDialog';

if (typeof window !== 'undefined' && !(window as any).electron) {
  (window as any).electron = {
    ipc: {
      invoke: async () => [],
      on: () => () => undefined,
    },
  };
}

bindStudioRendererHost({
  ActiveProjectNotice,
  ProjectFileBrowserDialog,
  AssetSearchDialog,
});
setTraceProgramFrameSvg(traceProgramFrameSvg);
