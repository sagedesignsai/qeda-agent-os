/**
 * Binds desktop chat chrome into Motion.
 */

import { bindMotionRendererHost } from '@qeda/system-motion/host';
import { MessageList } from '@/components/chat/MessageList';

export function ensureMotionRendererHost(): void {
  bindMotionRendererHost({ MessageList });
}
