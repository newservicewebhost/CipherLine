import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  CornerDownLeft,
  FileText,
  Loader2,
  Lock,
  MapPin,
  MessageSquare,
  Search,
  Users,
  X,
} from 'lucide-react';
import { fetchChatMessagesForSearch } from '../lib/chatService';
import type { DecryptedMessage, InboxItem } from '../lib/types';
import { Avatar } from './Avatar';

interface GlobalSearchModalProps {
  initialQuery?: string;
  inbox: InboxItem[];
  decryptedPreviews: Record<string, string>;
  currentUid: string;
  ensureRoomKeyForChat: (chatId: string) => Promise<CryptoKey>;
  onSelectChat: (chatId: string) => void;
  onSelectMessage: (chatId: string, messageId: string) => void;
  onClose: () => void;
}

type SearchResultEntry =
  | {
      type: 'chat';
      id: string;
      chat: InboxItem;
      preview: string;
    }
  | {
      type: 'message';
      id: string;
      chat: InboxItem;
      message: DecryptedMessage;
      searchableText: string;
    };

function highlightMatch(text: string, query: string): ReactNode {
  const q = query.trim();
  if (!q) return text;
  const lower = text.toLowerCase();
  const idx = lower.indexOf(q.toLowerCase());
  if (idx === -1) return text;
  return (
    <>
      {text.slice(0, idx)}
      <mark className="bg-emerald-500/25 cl-accent-text rounded px-0.5 font-semibold">
        {text.slice(idx, idx + q.length)}
      </mark>
      {text.slice(idx + q.length)}
    </>
  );
}

function formatResultTime(ms: number): string {
  if (!ms) return '';
  const d = new Date(ms);
  const now = new Date();
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  if (sameDay) {
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }
  return d.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

function getMessageSearchableText(msg: DecryptedMessage): string {
  if (msg.kind === 'location') {
    const label = msg.payload.locationLabel?.trim();
    return label ? `Location: ${label}` : 'Shared location';
  }
  if (msg.kind === 'poll') {
    const opts = msg.payload.pollOptions?.join(' · ') || '';
    return `Poll: ${msg.payload.pollQuestion || msg.payload.text}${opts ? ` (${opts})` : ''}`;
  }
  if (msg.kind === 'file' || msg.kind === 'audio' || msg.kind === 'image') {
    return [msg.payload.fileName, msg.payload.text].filter(Boolean).join(' — ');
  }
  return msg.payload.text || '';
}

export function GlobalSearchModal({
  initialQuery = '',
  inbox,
  decryptedPreviews,
  currentUid,
  ensureRoomKeyForChat,
  onSelectChat,
  onSelectMessage,
  onClose,
}: GlobalSearchModalProps) {
  const [queryText, setQueryText] = useState(initialQuery);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [loadedVersion, setLoadedVersion] = useState(0);
  const [selectedIndex, setSelectedIndex] = useState(0);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const messageCacheRef = useRef<Record<string, DecryptedMessage[]>>({});
  const inFlightRef = useRef(false);

  const sortedInbox = useMemo(() => {
    return [...inbox]
      .filter((item) => !item.isLocked)
      .sort((a, b) => {
        if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
        return (b.lastMessageAt?.toMillis() ?? 0) - (a.lastMessageAt?.toMillis() ?? 0);
      });
  }, [inbox]);

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);

  // Load & decrypt recent messages across top 20 chats when query >= 2 chars
  useEffect(() => {
    const q = queryText.trim();
    if (q.length < 2) return;

    const candidates = sortedInbox
      .filter((item) => !(item.clearedAtMs && !item.lastMessageCiphertext))
      .slice(0, 20);
    const missing = candidates.filter((item) => !messageCacheRef.current[item.chatId]);
    if (missing.length === 0 || inFlightRef.current) return;

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      inFlightRef.current = true;
      setLoadingMessages(true);
      try {
        await Promise.all(
          missing.map(async (item) => {
            try {
              const rk = await ensureRoomKeyForChat(item.chatId);
              const list = await fetchChatMessagesForSearch(
                item.chatId,
                rk,
                item.clearedAtMs ?? 0,
              );
              if (!cancelled) {
                messageCacheRef.current[item.chatId] = list;
              }
            } catch {
              if (!cancelled) {
                messageCacheRef.current[item.chatId] = [];
              }
            }
          }),
        );
        if (!cancelled) {
          setLoadedVersion((v) => v + 1);
        }
      } finally {
        inFlightRef.current = false;
        if (!cancelled) {
          setLoadingMessages(false);
        }
      }
    }, 220);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [queryText, sortedInbox, ensureRoomKeyForChat]);

  const chatResults = useMemo<SearchResultEntry[]>(() => {
    const q = queryText.trim().toLowerCase();
    const list = sortedInbox.filter((item) => {
      if (!q) return !item.isArchived;
      const preview = (decryptedPreviews[item.chatId] || '').toLowerCase();
      return item.title.toLowerCase().includes(q) || preview.includes(q);
    });
    return list.slice(0, q ? 8 : 10).map((chat) => ({
      type: 'chat',
      id: `chat-${chat.chatId}`,
      chat,
      preview:
        decryptedPreviews[chat.chatId] ||
        (chat.clearedAtMs && !chat.lastMessageCiphertext
          ? 'Chat cleared'
          : 'End-to-end encrypted'),
    }));
  }, [queryText, sortedInbox, decryptedPreviews]);

  const messageResults = useMemo<SearchResultEntry[]>(() => {
    const q = queryText.trim().toLowerCase();
    if (q.length < 2) return [];
    const entries: SearchResultEntry[] = [];
    for (const chat of sortedInbox) {
      const msgs = messageCacheRef.current[chat.chatId];
      if (!msgs || msgs.length === 0) continue;
      for (const msg of msgs) {
        const text = getMessageSearchableText(msg);
        if (!text) continue;
        if (
          text.toLowerCase().includes(q) ||
          msg.senderName.toLowerCase().includes(q)
        ) {
          entries.push({
            type: 'message',
            id: `msg-${chat.chatId}-${msg.messageId}`,
            chat,
            message: msg,
            searchableText: text,
          });
        }
      }
    }
    entries.sort((a, b) => {
      if (a.type !== 'message' || b.type !== 'message') return 0;
      return b.message.createdAtMs - a.message.createdAtMs;
    });
    return entries.slice(0, 30);
  }, [queryText, sortedInbox, loadedVersion]);

  const combinedResults = useMemo(
    () => [...chatResults, ...messageResults],
    [chatResults, messageResults],
  );

  useEffect(() => {
    setSelectedIndex(0);
  }, [queryText, combinedResults.length]);

  const activateEntry = (entry: SearchResultEntry) => {
    if (entry.type === 'chat') {
      onSelectChat(entry.chat.chatId);
    } else {
      onSelectMessage(entry.chat.chatId, entry.message.messageId);
    }
    onClose();
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }
      if (combinedResults.length === 0) return;
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSelectedIndex((prev) => (prev + 1) % combinedResults.length);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSelectedIndex((prev) => (prev - 1 + combinedResults.length) % combinedResults.length);
      } else if (e.key === 'Enter') {
        const active = combinedResults[selectedIndex];
        if (active) {
          e.preventDefault();
          activateEntry(active);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [combinedResults, selectedIndex, onClose]);

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-start justify-center p-3 sm:p-6 pt-10 sm:pt-16"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Global search and quick switcher"
        className="w-full max-w-2xl cl-surface border cl-border rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[80dvh]"
      >
        {/* Search Input Header */}
        <div className="px-4 py-3 border-b cl-border flex items-center gap-3">
          <Search className="w-4 h-4 cl-accent-text shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={queryText}
            onChange={(e) => setQueryText(e.target.value)}
            placeholder="Jump to a chat or search encrypted messages..."
            className="flex-1 bg-transparent text-sm sm:text-base cl-text placeholder:text-slate-500 focus:outline-none"
          />
          {loadingMessages && <Loader2 className="w-4 h-4 cl-accent-text animate-spin shrink-0" />}
          {queryText && (
            <button
              type="button"
              onClick={() => setQueryText('')}
              aria-label="Clear search query"
              className="min-h-[30px] min-w-[30px] rounded-lg flex items-center justify-center cl-text-muted hover:cl-text hover:bg-black/5 dark:hover:bg-white/[0.06]"
            >
              <X className="w-4 h-4" />
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close global search"
            className="min-h-[30px] px-2 rounded-lg cl-surface-2 border cl-border text-[11px] font-mono cl-text-muted hover:cl-text"
          >
            Esc
          </button>
        </div>

        {/* Results Body */}
        <div className="flex-1 overflow-y-auto p-2.5 space-y-4">
          {combinedResults.length === 0 ? (
            <div className="py-12 px-6 text-center space-y-2.5">
              <div className="w-10 h-10 rounded-full cl-surface-2 border cl-border flex items-center justify-center mx-auto">
                <Lock className="w-4 h-4 cl-accent-text" />
              </div>
              <p className="text-sm font-medium cl-text">
                {loadingMessages
                  ? 'Decrypting recent messages...'
                  : queryText.trim().length === 1
                    ? 'Type at least 2 characters to search messages'
                    : 'No matching chats or messages'}
              </p>
              <p className="text-xs cl-text-muted">
                All searches decrypt locally on your device using your room keys.
              </p>
            </div>
          ) : (
            <>
              {chatResults.length > 0 && (
                <div className="space-y-1">
                  <div className="px-2.5 py-1 flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider cl-text-subtle">
                    <span>{queryText.trim() ? 'Matching Chats' : 'Recent Chats'}</span>
                    <span className="font-mono tabular-nums">{chatResults.length}</span>
                  </div>
                  {chatResults.map((entry, idx) => {
                    if (entry.type !== 'chat') return null;
                    const isSelected = idx === selectedIndex;
                    return (
                      <button
                        key={entry.id}
                        type="button"
                        onMouseEnter={() => setSelectedIndex(idx)}
                        onClick={() => activateEntry(entry)}
                        className={`w-full px-3 py-2.5 rounded-xl flex items-center gap-3 text-left transition-colors ${
                          isSelected
                            ? 'cl-accent-soft'
                            : 'hover:bg-black/[0.04] dark:hover:bg-white/[0.04]'
                        }`}
                      >
                        <Avatar
                          src={entry.chat.avatarUrl}
                          name={entry.chat.title}
                          size="md"
                          isGroup={entry.chat.type === 'group'}
                        />
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="text-sm font-semibold cl-text truncate">
                              {highlightMatch(entry.chat.title, queryText)}
                            </span>
                            {entry.chat.type === 'group' && (
                              <Users className="w-3.5 h-3.5 cl-text-subtle shrink-0" />
                            )}
                          </div>
                          <p className="text-xs cl-text-muted truncate">
                            {highlightMatch(entry.preview, queryText)}
                          </p>
                        </div>
                        {isSelected && (
                          <CornerDownLeft className="w-3.5 h-3.5 cl-accent-text shrink-0" />
                        )}
                      </button>
                    );
                  })}
                </div>
              )}

              {queryText.trim().length >= 2 && (
                <div className="space-y-1">
                  <div className="px-2.5 py-1 flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider cl-text-subtle">
                    <span>Encrypted Messages</span>
                    <span className="font-mono tabular-nums">
                      {loadingMessages ? '...' : messageResults.length}
                    </span>
                  </div>
                  {messageResults.length === 0 && !loadingMessages ? (
                    <p className="px-3 py-2 text-xs cl-text-subtle">
                      No recent messages matched &ldquo;{queryText.trim()}&rdquo;.
                    </p>
                  ) : (
                    messageResults.map((entry, mIdx) => {
                      if (entry.type !== 'message') return null;
                      const globalIdx = chatResults.length + mIdx;
                      const isSelected = globalIdx === selectedIndex;
                      const senderLabel =
                        entry.message.senderId === currentUid
                          ? 'You'
                          : entry.message.senderName;

                      return (
                        <button
                          key={entry.id}
                          type="button"
                          onMouseEnter={() => setSelectedIndex(globalIdx)}
                          onClick={() => activateEntry(entry)}
                          className={`w-full px-3 py-2.5 rounded-xl flex items-start gap-3 text-left transition-colors ${
                            isSelected
                              ? 'cl-accent-soft'
                              : 'hover:bg-black/[0.04] dark:hover:bg-white/[0.04]'
                          }`}
                        >
                          <div className="w-9 h-9 rounded-xl cl-surface-2 border cl-border flex items-center justify-center shrink-0 mt-0.5">
                            {entry.message.kind === 'location' ? (
                              <MapPin className="w-4 h-4 cl-accent-text" />
                            ) : entry.message.kind === 'file' ? (
                              <FileText className="w-4 h-4 cl-accent-text" />
                            ) : (
                              <MessageSquare className="w-4 h-4 cl-accent-text" />
                            )}
                          </div>
                          <div className="flex-1 min-w-0 space-y-0.5">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-semibold cl-text truncate">
                                {entry.chat.title}
                              </span>
                              <span className="text-[11px] font-mono tabular-nums cl-text-subtle shrink-0">
                                {formatResultTime(entry.message.createdAtMs)}
                              </span>
                            </div>
                            <p className="text-xs cl-text-muted line-clamp-2 break-words">
                              <span className="font-medium cl-text">{senderLabel}: </span>
                              {highlightMatch(entry.searchableText, queryText)}
                            </p>
                          </div>
                        </button>
                      );
                    })
                  )}
                </div>
              )}
            </>
          )}
        </div>

        {/* Keyboard Footer */}
        <div className="px-4 py-2 border-t cl-border cl-surface-2 flex items-center justify-between text-[11px] cl-text-subtle">
          <div className="flex items-center gap-3">
            <span>↑↓ Navigate</span>
            <span>↵ Open</span>
            <span>Esc Close</span>
          </div>
          <span className="hidden sm:inline font-mono">Ctrl+K / ⌘K</span>
        </div>
      </div>
    </div>
  );
}
