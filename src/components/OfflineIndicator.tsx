import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-[calc(74px+env(safe-area-inset-bottom))] md:bottom-4 left-1/2 -translate-x-1/2 md:left-24 md:translate-x-0 z-40 flex items-center gap-2 rounded-xl cl-surface-glass border border-amber-500/40 px-3.5 py-2 text-xs font-semibold text-amber-600 dark:text-amber-300 shadow-lg whitespace-nowrap"
    >
      <WifiOff className="w-3.5 h-3.5 shrink-0" />
      <span>Offline — Cached chats available; reconnecting...</span>
    </div>
  );
}
