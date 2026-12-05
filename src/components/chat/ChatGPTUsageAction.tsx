import { ExternalLinkIcon } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import type { AgentChatError } from '@/hooks/use-agent-chat';

export function ChatGPTUsageAction({
  action,
}: {
  action?: AgentChatError['action'];
}) {
  if (action !== 'manage-chatgpt-usage') return null;

  const openUsageSettings = async () => {
    try {
      await window.electron.ipc.invoke('chatgpt:open-usage');
    } catch (error) {
      toast.error(
        `Could not open ChatGPT usage settings: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  };

  return (
    <Button
      type="button"
      size="sm"
      className="w-fit"
      onClick={() => void openUsageSettings()}
    >
      Manage usage
      <ExternalLinkIcon className="ml-1 size-3.5" />
    </Button>
  );
}