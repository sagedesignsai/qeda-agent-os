import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App';
import { syncInstalledPrimitivePacks } from '@/lib/studio/primitives/pack-sync';
import { ensureStudioRendererHost } from './studio-renderer-host';
import { ensureMotionRendererHost } from './motion-renderer-host';

ensureStudioRendererHost();
ensureMotionRendererHost();

const container = document.getElementById('root') as HTMLElement;
const root = createRoot(container);

window.electron.ipc.on('studio:primitive-packs-changed', () => {
  syncInstalledPrimitivePacks().catch((error: unknown) =>
    console.error('[studio] Failed to re-sync primitive packs.', error),
  );
});

// The registry is read synchronously while rendering, so installed packs must be applied first.
async function bootstrap() {
  try {
    await syncInstalledPrimitivePacks();
  } catch (error) {
    console.error('[studio] Failed to load installed primitive packs.', error);
  }
  root.render(<App />);
}

void bootstrap();
