import { useCallback, useEffect, useState } from 'react';
import {
  Eraser,
  FileText,
  HardDrive,
  Image as ImageIcon,
  Loader2,
  Mic,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';
import {
  clearChatHistoryForUser,
  clearLocalMediaAndDraftCaches,
  collectStorageBreakdown,
  type ChatStorageStats,
} from '../lib/chatService';
import type { InboxItem } from '../lib/types';
import { Avatar } from './Avatar';

interface StorageManagerModalProps {
  currentUid: string;
  inbox: InboxItem[];
  ensureRoomKeyForChat: (chatId: string) => Promise<CryptoKey>;
  onClose: () => void;
}

function formatBytes(bytes: number): string {
  if (bytes <= 0) return '0 KB';
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(kb >= 100 ? 0 : 1)} KB`;
  const mb = kb / 1024;
  return `${mb.toFixed(mb >= 100 ? 0 : 2)} MB`;
}

export function StorageManagerModal({
  currentUid,
  inbox,
  ensureRoomKeyForChat,
  onClose,
}: StorageManagerModalProps) {
  const [loading, setLoading] = useState(true);
  const [chats, setChats] = useState<ChatStorageStats[]>([]);
  const [totalRemoteBytes, setTotalRemoteBytes] = useState(0);
  const [localCacheBytes, setLocalCacheBytes] = useState(0);
  const [wallpaperCacheBytes, setWallpaperCacheBytes] = useState(0);
  const [draftBytes, setDraftBytes] = useState(0);
  const [clearingChatId, setClearingChatId] = useState<string | null>(null);
  const [clearedBanner, setClearedBanner] = useState('');

  const scanStorage = useCallback(async () => {
    setLoading(true);
    try {
      const res = await collectStorageBreakdown({
        inbox,
        ensureRoomKey: ensureRoomKeyForChat,
      });
      setChats(res.chats);
      setTotalRemoteBytes(res.totalRemoteBytes);
      setLocalCacheBytes(res.localCacheBytes);
      setWallpaperCacheBytes(res.wallpaperCacheBytes);
      setDraftBytes(res.draftBytes);
    } finally {
      setLoading(false);
    }
  }, [inbox, ensureRoomKeyForChat]);

  useEffect(() => {
    scanStorage();
  }, [scanStorage]);

  const handleClearChat = async (stat: ChatStorageStats) => {
    if (clearingChatId) return;
    setClearingChatId(stat.chatId);
    setClearedBanner('');
    try {
      await clearChatHistoryForUser(currentUid, stat.chatId);
      setClearedBanner(`Cleared history for "${stat.title}".`);
      setChats((prev) =>
        prev.map((c) =>
          c.chatId === stat.chatId
            ? {
                ...c,
                messageCount: 0,
                photoCount: 0,
                audioCount: 0,
                fileCount: 0,
                estimatedBytes: 0,
              }
            : c,
        ),
      );
      setTotalRemoteBytes((prev) => Math.max(0, prev - stat.estimatedBytes));
    } finally {
      setClearingChatId(null);
    }
  };

  const handleClearLocalCaches = async () => {
    clearLocalMediaAndDraftCaches();
    setClearedBanner('Cleared local chat wallpapers and unsent message drafts.');
    await scanStorage();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg cl-surface border cl-border rounded-t-3xl sm:rounded-2xl overflow-hidden flex flex-col max-h-[88dvh] shadow-2xl"
      >
        <div className="px-5 py-4 border-b cl-border flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <HardDrive className="w-4 h-4 cl-accent-text" />
            <h3 className="font-display text-sm font-bold cl-text">Storage &amp; Data Usage</h3>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={scanStorage}
              disabled={loading}
              aria-label="Rescan storage"
              title="Rescan storage"
              className="min-h-[36px] min-w-[36px] rounded-lg cl-text-muted hover:cl-text flex items-center justify-center disabled:opacity-40"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close storage manager"
              className="min-h-[36px] min-w-[36px] rounded-lg cl-text-muted hover:cl-text flex items-center justify-center"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-5 space-y-4 overflow-y-auto flex-1">
          {/* Summary metrics */}
          <div className="grid grid-cols-2 gap-3">
            <div className="p-3.5 rounded-xl cl-surface-2 border cl-border">
              <p className="text-[11px] font-medium cl-text-muted">Encrypted Chat Media</p>
              <p className="font-display text-lg font-bold cl-text tabular-nums mt-0.5">
                {loading ? 'Scanning...' : formatBytes(totalRemoteBytes)}
              </p>
              <p className="text-[11px] cl-text-subtle mt-0.5 tabular-nums">
                Across {chats.length} conversation{chats.length === 1 ? '' : 's'}
              </p>
            </div>
            <div className="p-3.5 rounded-xl cl-surface-2 border cl-border">
              <p className="text-[11px] font-medium cl-text-muted">On-Device Cache</p>
              <p className="font-display text-lg font-bold cl-text tabular-nums mt-0.5">
                {loading ? '...' : formatBytes(localCacheBytes)}
              </p>
              <p className="text-[11px] cl-text-subtle mt-0.5 tabular-nums">
                Wallpapers {formatBytes(wallpaperCacheBytes)} · Drafts {formatBytes(draftBytes)}
              </p>
            </div>
          </div>

          <div className="flex items-center justify-between gap-3 p-3 rounded-xl cl-surface-2 border cl-border">
            <div className="min-w-0">
              <p className="text-xs font-semibold cl-text">Local Wallpaper &amp; Draft Cache</p>
              <p className="text-[11px] cl-text-muted">
                Free browser storage without deleting encrypted cloud chats
              </p>
            </div>
            <button
              type="button"
              onClick={handleClearLocalCaches}
              disabled={wallpaperCacheBytes + draftBytes === 0}
              className="min-h-[38px] px-3 rounded-xl cl-surface border cl-border hover:opacity-85 disabled:opacity-40 text-xs font-semibold cl-accent-text flex items-center gap-1.5 shrink-0"
            >
              <Eraser className="w-3.5 h-3.5" />
              <span>Clear Cache</span>
            </button>
          </div>

          {clearedBanner && (
            <p className="text-xs cl-accent-text font-medium">{clearedBanner}</p>
          )}

          {/* Per-Chat Storage List */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold cl-text-muted">Storage by Conversation</p>
              <span className="text-[11px] cl-text-subtle">Sorted by size</span>
            </div>

            {loading ? (
              <div className="py-10 flex flex-col items-center justify-center gap-2 cl-text-muted">
                <Loader2 className="w-5 h-5 animate-spin cl-accent-text" />
                <span className="text-xs">Calculating encrypted storage usage...</span>
              </div>
            ) : chats.length === 0 ? (
              <p className="text-xs cl-text-muted py-6 text-center">
                No active conversations found.
              </p>
            ) : (
              <div className="divide-y cl-border rounded-xl cl-surface-2 border cl-border overflow-hidden">
                {chats.map((stat) => (
                  <div
                    key={stat.chatId}
                    className="p-3 flex items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <Avatar
                        src={stat.avatarUrl}
                        name={stat.title}
                        size="sm"
                        isGroup={stat.type === 'group'}
                      />
                      <div className="min-w-0">
                        <p className="text-xs font-semibold cl-text truncate">{stat.title}</p>
                        <div className="flex items-center gap-2 text-[11px] cl-text-muted tabular-nums flex-wrap mt-0.5">
                          <span>{stat.messageCount} msgs</span>
                          {stat.photoCount > 0 && (
                            <span className="inline-flex items-center gap-0.5">
                              · <ImageIcon className="w-3 h-3" /> {stat.photoCount}
                            </span>
                          )}
                          {stat.audioCount > 0 && (
                            <span className="inline-flex items-center gap-0.5">
                              · <Mic className="w-3 h-3" /> {stat.audioCount}
                            </span>
                          )}
                          {stat.fileCount > 0 && (
                            <span className="inline-flex items-center gap-0.5">
                              · <FileText className="w-3 h-3" /> {stat.fileCount}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-xs font-mono tabular-nums cl-text-muted">
                        {formatBytes(stat.estimatedBytes)}
                      </span>
                      {stat.messageCount > 0 && (
                        <button
                          type="button"
                          disabled={clearingChatId === stat.chatId}
                          onClick={() => handleClearChat(stat)}
                          title={`Clear ${stat.title}`}
                          aria-label={`Clear ${stat.title}`}
                          className="min-h-[34px] min-w-[34px] rounded-lg cl-surface border cl-border text-rose-500 dark:text-rose-400 hover:opacity-85 disabled:opacity-40 flex items-center justify-center"
                        >
                          {clearingChatId === stat.chatId ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Trash2 className="w-3.5 h-3.5" />
                          )}
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="px-5 py-3.5 pb-[max(0.875rem,env(safe-area-inset-bottom))] border-t cl-border flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] px-5 rounded-xl cl-accent-bg text-xs font-semibold"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
