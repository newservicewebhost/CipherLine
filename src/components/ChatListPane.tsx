import { useEffect, useMemo, useState } from 'react';
import {
  Archive,
  ArchiveRestore,
  ArrowLeft,
  Bell,
  BellOff,
  Camera,
  CheckCheck,
  ChevronDown,
  FileText,
  FolderPlus,
  Heart,
  Keyboard,
  Lock,
  MailOpen,
  MapPin,
  Megaphone,
  MessageSquarePlus,
  Mic,
  MoreVertical,
  Pin,
  PinOff,
  Plus,
  Search,
  Star,
  Timer,
  Trash2,
  Unlock,
  Users,
  X,
} from 'lucide-react';
import {
  getNotificationPermissionState,
  requestBrowserNotificationPermission,
  type NotificationStatus,
} from '../lib/notifications';
import {
  getHasLockedFolderPin,
  setLockedFolderPin,
  verifyLockedFolderPin,
} from '../lib/appLock';
import {
  deleteChatFromInbox,
  fetchStarredMessages,
  markInboxRead,
  markInboxUnread,
  toggleArchiveInbox,
  toggleFavoriteInbox,
  toggleLockInbox,
  toggleMuteInbox,
  togglePinInbox,
  unstarMessageById,
  updateInboxListTags,
} from '../lib/chatService';
import { getAllChatDrafts } from '../lib/drafts';
import type { InboxItem, StarredMessage } from '../lib/types';
import { Avatar } from './Avatar';
import { PWAInstallButton } from './PWAInstallButton';

export type ChatFilter = 'all' | 'unread' | 'favorites' | 'groups' | 'ephemeral' | `list:${string}`;

interface ChatListPaneProps {
  currentUid: string;
  inbox: InboxItem[];
  decryptedPreviews: Record<string, string>;
  activeChatId: string | null;
  onlineStatusByUid: Record<string, boolean>;
  readReceipts: boolean;
  customLists?: string[];
  onUpdateCustomLists?: (lists: string[]) => Promise<void> | void;
  onSelectChat: (chatId: string) => void;
  onSelectMessage?: (chatId: string, messageId: string) => void;
  onOpenNewChat: () => void;
  onOpenNewGroup: () => void;
  onOpenBroadcasts?: () => void;
  onOpenGlobalSearch?: (initialQuery?: string) => void;
  onOpenShortcuts?: () => void;
}

function formatInboxTime(ts: InboxItem['lastMessageAt']): string {
  if (!ts) return '';
  const date = ts.toDate();
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfDate = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const diffDays = Math.round((startOfToday - startOfDate) / 86400000);

  if (diffDays === 0) {
    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }
  if (diffDays === 1) {
    return 'Yesterday';
  }
  if (diffDays > 1 && diffDays < 7) {
    return date.toLocaleDateString([], { weekday: 'short' });
  }
  return date.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

export function ChatListPane({
  currentUid,
  inbox,
  decryptedPreviews,
  activeChatId,
  onlineStatusByUid,
  readReceipts,
  customLists = [],
  onUpdateCustomLists,
  onSelectChat,
  onSelectMessage,
  onOpenNewChat,
  onOpenNewGroup,
  onOpenBroadcasts,
  onOpenGlobalSearch,
  onOpenShortcuts,
}: ChatListPaneProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [filter, setFilter] = useState<ChatFilter>('all');
  const [showArchived, setShowArchived] = useState(false);
  const [showLocked, setShowLocked] = useState(false);
  const [lockedUnlocked, setLockedUnlocked] = useState(false);
  const [pinModal, setPinModal] = useState<{
    mode: 'unlock' | 'setup';
    chatIdToLock?: string;
  } | null>(null);
  const [pinValue, setPinValue] = useState('');
  const [pinError, setPinError] = useState('');
  const [pinBusy, setPinBusy] = useState(false);
  const [menuChatId, setMenuChatId] = useState<string | null>(null);
  const [showHeaderMenu, setShowHeaderMenu] = useState(false);
  const [markingAllRead, setMarkingAllRead] = useState(false);
  const [showStarredModal, setShowStarredModal] = useState(false);
  const [starredList, setStarredList] = useState<StarredMessage[]>([]);
  const [loadingStarred, setLoadingStarred] = useState(false);
  const [starredFilter, setStarredFilter] = useState('');
  const [showListsModal, setShowListsModal] = useState(false);
  const [newListName, setNewListName] = useState('');
  const [listsBusy, setListsBusy] = useState(false);
  const [listsError, setListsError] = useState('');
  const [drafts, setDrafts] = useState<Record<string, string>>(() => getAllChatDrafts());
  const [notifPerm, setNotifPerm] = useState<NotificationStatus>(() =>
    getNotificationPermissionState(),
  );
  const [notifBannerDismissed, setNotifBannerDismissed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('cl_notif_banner_dismissed') === 'true';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    const syncDrafts = () => setDrafts(getAllChatDrafts());
    window.addEventListener('cipherline-drafts-change', syncDrafts);
    window.addEventListener('storage', syncDrafts);
    return () => {
      window.removeEventListener('cipherline-drafts-change', syncDrafts);
      window.removeEventListener('storage', syncDrafts);
    };
  }, []);

  useEffect(() => {
    if (!menuChatId && !showHeaderMenu) return;
    const close = () => {
      setMenuChatId(null);
      setShowHeaderMenu(false);
    };
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, [menuChatId, showHeaderMenu]);

  const handleOpenStarredModal = async () => {
    setShowHeaderMenu(false);
    setShowStarredModal(true);
    setStarredFilter('');
    setLoadingStarred(true);
    try {
      const items = await fetchStarredMessages(currentUid);
      setStarredList(items);
    } catch {
      setStarredList([]);
    } finally {
      setLoadingStarred(false);
    }
  };

  const handleMarkAllRead = async () => {
    if (markingAllRead) return;
    const unreadItems = inbox.filter((i) => !i.isLocked && i.unreadCount > 0);
    setShowHeaderMenu(false);
    if (unreadItems.length === 0) return;
    setMarkingAllRead(true);
    try {
      await Promise.all(unreadItems.map((i) => markInboxRead(currentUid, i.chatId)));
    } finally {
      setMarkingAllRead(false);
    }
  };

  const archivedCount = useMemo(
    () => inbox.filter((i) => Boolean(i.isArchived) && !i.isLocked).length,
    [inbox],
  );

  const lockedCount = useMemo(
    () => inbox.filter((i) => Boolean(i.isLocked)).length,
    [inbox],
  );

  useEffect(() => {
    if (showArchived && archivedCount === 0) {
      setShowArchived(false);
    }
  }, [showArchived, archivedCount]);

  useEffect(() => {
    if (showLocked && lockedCount === 0) {
      setShowLocked(false);
      setLockedUnlocked(false);
    }
  }, [showLocked, lockedCount]);

  const unreadChatCount = useMemo(
    () => inbox.filter((i) => !i.isArchived && !i.isLocked && i.unreadCount > 0).length,
    [inbox],
  );

  const favoriteChatCount = useMemo(
    () => inbox.filter((i) => !i.isLocked && Boolean(i.isFavorite)).length,
    [inbox],
  );

  useEffect(() => {
    if (filter.startsWith('list:')) {
      const name = filter.slice(5);
      if (!customLists.includes(name)) {
        setFilter('all');
      }
    }
  }, [filter, customLists]);

  const handleCreateCustomList = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onUpdateCustomLists || listsBusy) return;
    const trimmed = newListName.trim().slice(0, 28);
    if (!trimmed) return;
    if (customLists.some((l) => l.toLowerCase() === trimmed.toLowerCase())) {
      setListsError('A list with that name already exists.');
      return;
    }
    if (customLists.length >= 12) {
      setListsError('Maximum of 12 custom lists reached.');
      return;
    }
    setListsBusy(true);
    setListsError('');
    try {
      await onUpdateCustomLists([...customLists, trimmed]);
      setNewListName('');
    } catch (err) {
      setListsError(err instanceof Error ? err.message : 'Failed to create list.');
    } finally {
      setListsBusy(false);
    }
  };

  const handleDeleteCustomList = async (listName: string) => {
    if (!onUpdateCustomLists || listsBusy) return;
    setListsBusy(true);
    setListsError('');
    try {
      const next = customLists.filter((l) => l !== listName);
      await onUpdateCustomLists(next);
      // Clean tag from local inbox docs that carry it
      const tagged = inbox.filter((i) => i.listTags?.includes(listName));
      for (const item of tagged) {
        await updateInboxListTags(
          currentUid,
          item.chatId,
          (item.listTags || []).filter((t) => t !== listName),
        );
      }
    } catch (err) {
      setListsError(err instanceof Error ? err.message : 'Failed to remove list.');
    } finally {
      setListsBusy(false);
    }
  };

  const handleToggleChatListTag = async (item: InboxItem, listName: string) => {
    const existing = item.listTags || [];
    const next = existing.includes(listName)
      ? existing.filter((t) => t !== listName)
      : [...existing, listName];
    await updateInboxListTags(currentUid, item.chatId, next);
  };

  const filteredChats = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return [...inbox]
      .sort((a, b) => {
        if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
        const aMs = a.lastMessageAt?.toMillis() ?? 0;
        const bMs = b.lastMessageAt?.toMillis() ?? 0;
        return bMs - aMs;
      })
      .filter((item) => {
        if (showLocked) {
          if (!item.isLocked) return false;
        } else {
          if (item.isLocked) return false;
          if (!q) {
            if (showArchived) return Boolean(item.isArchived);
            if (item.isArchived) return false;
          }
        }
        if (filter === 'unread' && item.unreadCount === 0) return false;
        if (filter === 'favorites' && !item.isFavorite) return false;
        if (filter === 'groups' && item.type !== 'group') return false;
        if (filter === 'ephemeral' && item.disappearingSeconds <= 0) return false;
        if (filter.startsWith('list:')) {
          const listName = filter.slice(5);
          if (!item.listTags?.includes(listName)) return false;
        }
        if (!q) return true;
        const preview = (decryptedPreviews[item.chatId] || '').toLowerCase();
        return item.title.toLowerCase().includes(q) || preview.includes(q);
      });
  }, [inbox, searchQuery, filter, showArchived, showLocked, decryptedPreviews]);

  const openLockedFolder = () => {
    setShowArchived(false);
    if (lockedUnlocked) {
      setShowLocked(true);
      return;
    }
    setPinValue('');
    setPinError('');
    setPinModal({ mode: getHasLockedFolderPin() ? 'unlock' : 'setup' });
  };

  const handleToggleLockChat = async (item: InboxItem) => {
    if (item.isLocked) {
      await toggleLockInbox(currentUid, item.chatId, false);
      return;
    }
    if (!getHasLockedFolderPin()) {
      setPinValue('');
      setPinError('');
      setPinModal({ mode: 'setup', chatIdToLock: item.chatId });
      return;
    }
    await toggleLockInbox(currentUid, item.chatId, true);
  };

  const handlePinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pinModal || pinBusy) return;
    const clean = pinValue.trim();
    if (!/^\d{4,8}$/.test(clean)) {
      setPinError('Enter a 4 to 8 digit PIN.');
      return;
    }
    setPinBusy(true);
    setPinError('');
    try {
      if (pinModal.mode === 'setup') {
        await setLockedFolderPin(clean);
        if (pinModal.chatIdToLock) {
          await toggleLockInbox(currentUid, pinModal.chatIdToLock, true);
        } else {
          setLockedUnlocked(true);
          setShowLocked(true);
        }
        setPinModal(null);
      } else {
        const ok = await verifyLockedFolderPin(clean);
        if (!ok) {
          setPinError('Incorrect PIN. Try again.');
          return;
        }
        setLockedUnlocked(true);
        setShowLocked(true);
        setPinModal(null);
      }
    } catch (err) {
      setPinError(err instanceof Error ? err.message : 'Failed to verify PIN.');
    } finally {
      setPinBusy(false);
    }
  };

  return (
    <section className="flex flex-col h-full cl-surface border-r cl-border relative">
      {/* Header */}
      <div className="px-4 pt-4 pb-3 border-b cl-border space-y-3">
        <div className="flex items-center justify-between gap-2 relative">
          <h2 className="font-display text-xl font-bold tracking-tight cl-text">Chats</h2>
          <div className="flex items-center gap-1.5">
            <PWAInstallButton compact />
            <button
              type="button"
              onClick={onOpenNewChat}
              title="New Direct Chat"
              aria-label="New Direct Chat"
              className="min-h-[40px] min-w-[40px] px-3 flex items-center justify-center gap-1.5 rounded-xl cl-accent-bg text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
            >
              <MessageSquarePlus className="w-4 h-4" />
              <span>New</span>
            </button>

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setMenuChatId(null);
                setShowHeaderMenu((v) => !v);
              }}
              aria-label="More chat actions"
              title="More options"
              className="min-h-[40px] min-w-[38px] flex items-center justify-center rounded-xl cl-surface-2 border cl-border cl-text hover:opacity-85 transition-opacity shrink-0"
            >
              <MoreVertical className="w-4 h-4" />
            </button>
          </div>

          {showHeaderMenu && (
            <div
              onClick={(e) => e.stopPropagation()}
              className="absolute right-0 top-12 z-40 w-56 cl-surface border cl-border rounded-2xl p-1.5 shadow-2xl space-y-0.5"
            >
              <button
                type="button"
                onClick={() => {
                  setShowHeaderMenu(false);
                  onOpenNewGroup();
                }}
                className="w-full min-h-[38px] px-3 rounded-xl flex items-center gap-2.5 text-xs cl-text hover:bg-black/5 dark:hover:bg-white/[0.06]"
              >
                <Users className="w-4 h-4 cl-accent-text" />
                <span>New encrypted group</span>
              </button>
              {onOpenBroadcasts && (
                <button
                  type="button"
                  onClick={() => {
                    setShowHeaderMenu(false);
                    onOpenBroadcasts();
                  }}
                  className="w-full min-h-[38px] px-3 rounded-xl flex items-center gap-2.5 text-xs cl-text hover:bg-black/5 dark:hover:bg-white/[0.06]"
                >
                  <Megaphone className="w-4 h-4 cl-accent-text" />
                  <span>Broadcast lists</span>
                </button>
              )}
              <button
                type="button"
                onClick={handleOpenStarredModal}
                className="w-full min-h-[38px] px-3 rounded-xl flex items-center gap-2.5 text-xs cl-text hover:bg-black/5 dark:hover:bg-white/[0.06]"
              >
                <Star className="w-4 h-4 text-amber-500 dark:text-amber-400" />
                <span>Starred messages</span>
              </button>
              {onUpdateCustomLists && (
                <button
                  type="button"
                  onClick={() => {
                    setShowHeaderMenu(false);
                    setListsError('');
                    setShowListsModal(true);
                  }}
                  className="w-full min-h-[38px] px-3 rounded-xl flex items-center gap-2.5 text-xs cl-text hover:bg-black/5 dark:hover:bg-white/[0.06]"
                >
                  <FolderPlus className="w-4 h-4 cl-accent-text" />
                  <span>Custom chat lists</span>
                </button>
              )}
              {unreadChatCount > 0 && (
                <button
                  type="button"
                  onClick={handleMarkAllRead}
                  disabled={markingAllRead}
                  className="w-full min-h-[38px] px-3 rounded-xl flex items-center justify-between gap-2 text-xs cl-text hover:bg-black/5 dark:hover:bg-white/[0.06]"
                >
                  <span className="flex items-center gap-2.5">
                    <CheckCheck className="w-4 h-4 cl-accent-text" />
                    <span>Mark all read</span>
                  </span>
                  <span className="text-[11px] font-mono tabular-nums cl-accent-text font-semibold">
                    {unreadChatCount}
                  </span>
                </button>
              )}
              {onOpenShortcuts && (
                <button
                  type="button"
                  onClick={() => {
                    setShowHeaderMenu(false);
                    onOpenShortcuts();
                  }}
                  className="w-full min-h-[38px] px-3 rounded-xl flex items-center gap-2.5 text-xs cl-text hover:bg-black/5 dark:hover:bg-white/[0.06] border-t cl-border mt-1 pt-1"
                >
                  <Keyboard className="w-4 h-4 cl-text-muted" />
                  <span>Keyboard shortcuts</span>
                </button>
              )}
            </div>
          )}
        </div>

        {/* Search */}
        <div className="relative">
          <Search className="w-4 h-4 cl-text-subtle absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape' && searchQuery) {
                e.preventDefault();
                setSearchQuery('');
              }
            }}
            placeholder="Search or start new chat"
            className="w-full min-h-[42px] cl-surface-2 border cl-border focus:border-emerald-500/50 rounded-xl pl-9 pr-14 text-[15px] sm:text-sm cl-text placeholder:text-slate-500 focus:outline-none"
          />
          {searchQuery ? (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Clear search"
              className="absolute right-2 top-1/2 -translate-y-1/2 min-h-[28px] min-w-[28px] flex items-center justify-center rounded-lg cl-text-muted hover:cl-text"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          ) : (
            onOpenGlobalSearch && (
              <button
                type="button"
                onClick={() => onOpenGlobalSearch('')}
                title="Search all messages (Ctrl+K)"
                aria-label="Search all messages"
                className="hidden sm:flex items-center justify-center absolute right-2 top-1/2 -translate-y-1/2 h-6 px-1.5 rounded-md cl-surface border cl-border text-[10px] font-mono cl-text-muted hover:cl-text"
              >
                ⌘K
              </button>
            )
          )}
        </div>

        {/* WhatsApp Filter Pill Chips + Favorites & Custom Lists */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
          {(
            [
              { id: 'all', label: 'All' },
              {
                id: 'unread',
                label: unreadChatCount > 0 ? `Unread ${unreadChatCount}` : 'Unread',
              },
              {
                id: 'favorites',
                label: favoriteChatCount > 0 ? `Favorites ${favoriteChatCount}` : 'Favorites',
              },
              { id: 'groups', label: 'Groups' },
              { id: 'ephemeral', label: 'Timed' },
              ...customLists.map((listName) => ({
                id: `list:${listName}` as ChatFilter,
                label: listName,
              })),
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`min-h-[32px] px-3 py-1 text-xs rounded-full border transition-colors whitespace-nowrap tabular-nums shrink-0 flex items-center gap-1 ${
                filter === tab.id
                  ? 'cl-accent-soft border-[var(--cl-accent)]/35 font-semibold'
                  : 'cl-surface-2 cl-border cl-text-muted hover:cl-text font-medium'
              }`}
            >
              {tab.id === 'favorites' && (
                <Heart className="w-3 h-3 text-rose-500 dark:text-rose-400 shrink-0" />
              )}
              <span>{tab.label}</span>
            </button>
          ))}
          {onUpdateCustomLists && (
            <button
              type="button"
              onClick={() => {
                setListsError('');
                setShowListsModal(true);
              }}
              title="Manage custom chat lists"
              aria-label="Manage custom chat lists"
              className="min-h-[32px] px-2.5 py-1 text-xs font-medium rounded-full border border-dashed cl-border cl-accent-text hover:bg-black/5 dark:hover:bg-white/[0.06] whitespace-nowrap shrink-0 flex items-center gap-1"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>List</span>
            </button>
          )}
        </div>
      </div>

      {/* 1-Tap Browser Notification Opt-In Prompt */}
      {notifPerm === 'default' && !notifBannerDismissed && (
        <div className="px-4 py-2.5 cl-accent-soft border-b cl-border flex items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-full cl-accent-bg flex items-center justify-center shrink-0">
              <Bell className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-semibold cl-text truncate">Turn on message &amp; call alerts</p>
              <p className="text-[11px] cl-text-muted truncate">
                Get instant notifications when CipherLine is in the background
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={async () => {
                const res = await requestBrowserNotificationPermission();
                setNotifPerm(res);
              }}
              className="min-h-[30px] px-2.5 rounded-lg cl-accent-bg text-[11px] font-semibold whitespace-nowrap"
            >
              Enable
            </button>
            <button
              type="button"
              onClick={() => {
                setNotifBannerDismissed(true);
                try {
                  localStorage.setItem('cl_notif_banner_dismissed', 'true');
                } catch {
                  // ignore
                }
              }}
              aria-label="Dismiss notification prompt"
              className="min-h-[30px] min-w-[28px] rounded-lg cl-text-muted hover:cl-text flex items-center justify-center"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Locked Chats View Header / Folder Banner & Archived Folder */}
      {showLocked ? (
        <div className="px-4 py-2.5 cl-surface-2 border-b cl-border flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setShowLocked(false)}
            className="flex items-center gap-2 text-xs font-semibold cl-text hover:opacity-80"
          >
            <ArrowLeft className="w-4 h-4 cl-accent-text" />
            <span>Locked Chats ({lockedCount})</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setLockedUnlocked(false);
              setShowLocked(false);
            }}
            className="min-h-[28px] px-2.5 rounded-lg cl-surface border cl-border text-[11px] font-semibold cl-accent-text flex items-center gap-1"
          >
            <Lock className="w-3 h-3" />
            <span>Lock</span>
          </button>
        </div>
      ) : (
        <>
          {lockedCount > 0 && !searchQuery && !showArchived && (
            <button
              type="button"
              onClick={openLockedFolder}
              className="w-full px-4 py-2.5 border-b cl-border hover:bg-black/[0.03] dark:hover:bg-white/[0.03] flex items-center justify-between gap-3 text-left transition-colors"
            >
              <span className="flex items-center gap-2.5 text-xs font-semibold cl-text">
                <Lock className="w-4 h-4 cl-accent-text" />
                <span>Locked Chats</span>
              </span>
              <span className="text-xs font-mono tabular-nums cl-accent-text font-semibold">
                {lockedCount}
              </span>
            </button>
          )}
          {showArchived ? (
            <div className="px-4 py-2.5 cl-surface-2 border-b cl-border flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setShowArchived(false)}
                className="flex items-center gap-2 text-xs font-semibold cl-text hover:opacity-80"
              >
                <ArrowLeft className="w-4 h-4 cl-accent-text" />
                <span>Back to Chats</span>
              </button>
              <span className="text-[11px] font-mono tabular-nums cl-text-muted">
                {archivedCount} archived
              </span>
            </div>
          ) : (
            archivedCount > 0 &&
            !searchQuery && (
              <button
                type="button"
                onClick={() => setShowArchived(true)}
                className="w-full px-4 py-2.5 border-b cl-border hover:bg-black/[0.03] dark:hover:bg-white/[0.03] flex items-center justify-between gap-3 text-left transition-colors"
              >
                <span className="flex items-center gap-2.5 text-xs font-semibold cl-text">
                  <Archive className="w-4 h-4 cl-accent-text" />
                  <span>Archived</span>
                </span>
                <span className="text-xs font-mono tabular-nums cl-accent-text font-semibold">
                  {archivedCount}
                </span>
              </button>
            )
          )}
        </>
      )}

      {/* Cross-Chat Encrypted Message Search Prompt */}
      {onOpenGlobalSearch && searchQuery.trim().length >= 2 && (
        <button
          type="button"
          onClick={() => onOpenGlobalSearch(searchQuery.trim())}
          className="w-full px-4 py-2.5 cl-accent-soft border-b cl-border flex items-center justify-between gap-2 text-left text-xs font-medium hover:opacity-90 transition-opacity"
        >
          <span className="flex items-center gap-2 truncate">
            <Search className="w-3.5 h-3.5 cl-accent-text shrink-0" />
            <span className="truncate">
              Search all encrypted messages for &ldquo;{searchQuery.trim()}&rdquo;
            </span>
          </span>
          <span className="text-[11px] font-mono cl-accent-text shrink-0">Open</span>
        </button>
      )}

      {/* Chat List */}
      <div className="flex-1 overflow-y-auto divide-y cl-border">
        {filteredChats.length === 0 ? (
          <div className="px-6 py-12 text-center space-y-3">
            <div className="w-11 h-11 rounded-full cl-surface-2 border cl-border flex items-center justify-center mx-auto">
              <Lock className="w-5 h-5 cl-accent-text" />
            </div>
            <div className="space-y-1">
              <p className="text-sm font-medium cl-text">
                {searchQuery ? 'No matching chats' : 'No conversations in this view'}
              </p>
              <p className="text-xs cl-text-muted">
                Start an end-to-end encrypted direct chat or group room.
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2">
              {(searchQuery || filter !== 'all' || showArchived) && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setFilter('all');
                    setShowArchived(false);
                  }}
                  className="min-h-[40px] px-4 py-2 rounded-xl cl-surface-2 border cl-border cl-text text-xs font-semibold hover:opacity-85 transition-opacity"
                >
                  Show All Chats
                </button>
              )}
              <button
                type="button"
                onClick={onOpenNewChat}
                className="min-h-[40px] px-4 py-2 rounded-xl cl-accent-bg text-xs font-semibold transition-colors"
              >
                Start Encrypted Chat
              </button>
            </div>
          </div>
        ) : (
          filteredChats.map((item) => {
            const isActive = item.chatId === activeChatId;
            const draftText = drafts[item.chatId] || '';
            const isCleared = Boolean(item.clearedAtMs && !item.lastMessageCiphertext);
            const preview =
              decryptedPreviews[item.chatId] ||
              (isCleared ? 'Chat cleared' : 'End-to-end encrypted');
            const isOnline = item.peerUid ? Boolean(onlineStatusByUid[item.peerUid]) : false;
            const lastFromMe = !isCleared && item.lastSenderId === currentUid;
            const menuOpen = menuChatId === item.chatId;

            return (
              <div
                key={item.chatId}
                onContextMenu={(e) => {
                  e.preventDefault();
                  setMenuChatId((prev) => (prev === item.chatId ? null : item.chatId));
                }}
                className={`group relative w-full min-h-[72px] px-3.5 sm:px-4 py-3 flex items-center gap-3 transition-colors ${
                  isActive
                    ? 'cl-accent-soft'
                    : 'hover:bg-black/[0.03] dark:hover:bg-white/[0.03]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onSelectChat(item.chatId)}
                  className="flex items-center gap-3 flex-1 min-w-0 text-left"
                >
                  <Avatar
                    src={item.avatarUrl}
                    name={item.title}
                    size="lg"
                    isGroup={item.type === 'group'}
                    isOnline={isOnline}
                  />

                  <div className="flex-1 min-w-0 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="text-sm font-semibold cl-text truncate">
                          {item.title}
                        </span>
                        {item.isFavorite && (
                          <Heart
                            aria-label="Favorite chat"
                            className="w-3 h-3 text-rose-500 dark:text-rose-400 fill-current shrink-0"
                          />
                        )}
                        {item.disappearingSeconds > 0 && (
                          <Timer
                            aria-label="Disappearing messages active"
                            className="w-3.5 h-3.5 cl-accent-text shrink-0"
                          />
                        )}
                        {item.listTags && item.listTags.length > 0 && (
                          <span className="hidden sm:inline text-[11px] cl-accent-text font-medium truncate">
                            · {item.listTags.join(' · ')}
                          </span>
                        )}
                      </div>
                      <span
                        className={`text-[11px] font-mono tabular-nums shrink-0 ${
                          item.unreadCount > 0 ? 'cl-accent-text font-semibold' : 'cl-text-subtle'
                        }`}
                      >
                        {formatInboxTime(item.lastMessageAt)}
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1 min-w-0">
                          {!draftText && lastFromMe && (
                            <CheckCheck
                              className={`w-3.5 h-3.5 shrink-0 ${
                                readReceipts ? 'text-sky-500 dark:text-sky-400' : 'cl-text-subtle'
                              }`}
                            />
                          )}
                          {!draftText && /^Voice message/i.test(preview) && (
                            <Mic className="w-3.5 h-3.5 cl-accent-text shrink-0" />
                          )}
                          {!draftText && /^Photo/i.test(preview) && (
                            <Camera className="w-3.5 h-3.5 cl-text-muted shrink-0" />
                          )}
                          {!draftText && /^Shared Location/i.test(preview) && (
                            <MapPin className="w-3.5 h-3.5 cl-text-muted shrink-0" />
                          )}
                          {!draftText && /^(Document|Attachment|File)/i.test(preview) && (
                            <FileText className="w-3.5 h-3.5 cl-text-muted shrink-0" />
                          )}
                          <p
                            className={`text-xs truncate ${
                              item.unreadCount > 0 ? 'cl-text font-medium' : 'cl-text-muted'
                            }`}
                          >
                            {draftText ? (
                              <>
                                <span className="text-rose-500 dark:text-rose-400 font-semibold">
                                  Draft:{' '}
                                </span>
                                {draftText}
                              </>
                            ) : (
                              preview
                            )}
                          </p>
                        </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {item.isMuted && <BellOff className="w-3 h-3 cl-text-subtle" />}
                        {item.isPinned && <Pin className="w-3 h-3 cl-text-subtle" />}
                        {item.unreadCount > 0 && (
                          <span className="min-w-[20px] h-5 px-1.5 rounded-full cl-accent-bg text-[11px] font-mono tabular-nums font-semibold flex items-center justify-center">
                            {item.unreadCount > 99 ? '99+' : item.unreadCount}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                </button>

                {/* Row Quick Menu Trigger */}
                <button
                  type="button"
                  aria-label={`Chat options for ${item.title}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    setMenuChatId((prev) => (prev === item.chatId ? null : item.chatId));
                  }}
                  className="opacity-100 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 min-h-[34px] min-w-[30px] rounded-lg flex items-center justify-center cl-text-muted hover:cl-text hover:bg-black/5 dark:hover:bg-white/[0.08] transition-opacity shrink-0"
                >
                  <ChevronDown className="w-4 h-4" />
                </button>

                {menuOpen && (
                  <div
                    onClick={(e) => e.stopPropagation()}
                    className="absolute right-4 top-12 z-30 w-52 cl-surface border cl-border rounded-xl p-1.5 shadow-2xl space-y-0.5 max-h-[70vh] overflow-y-auto"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setMenuChatId(null);
                        toggleFavoriteInbox(currentUid, item.chatId, !item.isFavorite);
                      }}
                      className="w-full min-h-[38px] px-2.5 rounded-lg flex items-center gap-2.5 text-xs cl-text hover:bg-black/5 dark:hover:bg-white/[0.06]"
                    >
                      <Heart
                        className={`w-3.5 h-3.5 ${
                          item.isFavorite
                            ? 'text-rose-500 dark:text-rose-400 fill-current'
                            : 'cl-accent-text'
                        }`}
                      />
                      <span>{item.isFavorite ? 'Remove favorite' : 'Add to favorites'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMenuChatId(null);
                        togglePinInbox(currentUid, item.chatId, !item.isPinned);
                      }}
                      className="w-full min-h-[38px] px-2.5 rounded-lg flex items-center gap-2.5 text-xs cl-text hover:bg-black/5 dark:hover:bg-white/[0.06]"
                    >
                      {item.isPinned ? (
                        <>
                          <PinOff className="w-3.5 h-3.5 cl-text-muted" />
                          <span>Unpin chat</span>
                        </>
                      ) : (
                        <>
                          <Pin className="w-3.5 h-3.5 cl-accent-text" />
                          <span>Pin chat</span>
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMenuChatId(null);
                        toggleMuteInbox(currentUid, item.chatId, !item.isMuted);
                      }}
                      className="w-full min-h-[38px] px-2.5 rounded-lg flex items-center gap-2.5 text-xs cl-text hover:bg-black/5 dark:hover:bg-white/[0.06]"
                    >
                      {item.isMuted ? (
                        <>
                          <Bell className="w-3.5 h-3.5 cl-accent-text" />
                          <span>Unmute notifications</span>
                        </>
                      ) : (
                        <>
                          <BellOff className="w-3.5 h-3.5 cl-text-muted" />
                          <span>Mute notifications</span>
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMenuChatId(null);
                        if (item.unreadCount > 0) {
                          markInboxRead(currentUid, item.chatId);
                        } else {
                          markInboxUnread(currentUid, item.chatId);
                        }
                      }}
                      className="w-full min-h-[38px] px-2.5 rounded-lg flex items-center gap-2.5 text-xs cl-text hover:bg-black/5 dark:hover:bg-white/[0.06]"
                    >
                      <MailOpen className="w-3.5 h-3.5 cl-accent-text" />
                      <span>{item.unreadCount > 0 ? 'Mark as read' : 'Mark as unread'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMenuChatId(null);
                        toggleArchiveInbox(currentUid, item.chatId, !item.isArchived);
                      }}
                      className="w-full min-h-[38px] px-2.5 rounded-lg flex items-center gap-2.5 text-xs cl-text hover:bg-black/5 dark:hover:bg-white/[0.06]"
                    >
                      {item.isArchived ? (
                        <>
                          <ArchiveRestore className="w-3.5 h-3.5 cl-accent-text" />
                          <span>Unarchive chat</span>
                        </>
                      ) : (
                        <>
                          <Archive className="w-3.5 h-3.5 cl-accent-text" />
                          <span>Archive chat</span>
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMenuChatId(null);
                        handleToggleLockChat(item);
                      }}
                      className="w-full min-h-[38px] px-2.5 rounded-lg flex items-center gap-2.5 text-xs cl-text hover:bg-black/5 dark:hover:bg-white/[0.06]"
                    >
                      {item.isLocked ? (
                        <>
                          <Unlock className="w-3.5 h-3.5 cl-accent-text" />
                          <span>Unlock chat</span>
                        </>
                      ) : (
                        <>
                          <Lock className="w-3.5 h-3.5 cl-accent-text" />
                          <span>Lock chat</span>
                        </>
                      )}
                    </button>

                    {onUpdateCustomLists && (
                      <div className="pt-1 mt-1 border-t cl-border space-y-0.5">
                        <div className="px-2.5 py-1 flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider cl-text-muted">
                          <span>Lists</span>
                          <button
                            type="button"
                            onClick={() => {
                              setMenuChatId(null);
                              setListsError('');
                              setShowListsModal(true);
                            }}
                            className="cl-accent-text hover:underline normal-case tracking-normal"
                          >
                            Manage
                          </button>
                        </div>
                        {customLists.length === 0 ? (
                          <button
                            type="button"
                            onClick={() => {
                              setMenuChatId(null);
                              setListsError('');
                              setShowListsModal(true);
                            }}
                            className="w-full min-h-[34px] px-2.5 rounded-lg flex items-center gap-2 text-xs cl-accent-text hover:bg-black/5 dark:hover:bg-white/[0.06]"
                          >
                            <FolderPlus className="w-3.5 h-3.5" />
                            <span>Create custom list...</span>
                          </button>
                        ) : (
                          customLists.map((listName) => {
                            const assigned = Boolean(item.listTags?.includes(listName));
                            return (
                              <button
                                key={listName}
                                type="button"
                                onClick={() => handleToggleChatListTag(item, listName)}
                                className="w-full min-h-[34px] px-2.5 rounded-lg flex items-center justify-between gap-2 text-xs cl-text hover:bg-black/5 dark:hover:bg-white/[0.06]"
                              >
                                <span className="truncate">{listName}</span>
                                <span
                                  className={`text-[11px] font-semibold ${
                                    assigned ? 'cl-accent-text' : 'cl-text-subtle'
                                  }`}
                                >
                                  {assigned ? 'Added' : 'Add'}
                                </span>
                              </button>
                            );
                          })
                        )}
                      </div>
                    )}

                    {item.chatId !== `notes_${currentUid}` && (
                      <button
                        type="button"
                        onClick={() => {
                          setMenuChatId(null);
                          deleteChatFromInbox(currentUid, item.chatId);
                        }}
                        className="w-full min-h-[38px] px-2.5 rounded-lg flex items-center gap-2.5 text-xs text-rose-600 dark:text-rose-300 hover:bg-rose-500/10"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Remove from list</span>
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Mobile Floating New Chat FAB respecting safe area */}
      <button
        type="button"
        onClick={onOpenNewChat}
        aria-label="New Chat"
        className="md:hidden fixed bottom-[calc(78px+env(safe-area-inset-bottom))] right-4 z-20 w-14 h-14 rounded-2xl cl-accent-bg shadow-2xl flex items-center justify-center active:scale-95 transition-transform"
      >
        <MessageSquarePlus className="w-6 h-6" />
      </button>

      {/* Locked Chats PIN Unlock / Setup Modal */}
      {pinModal && (
        <div
          onClick={() => setPinModal(null)}
          className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <form
            onSubmit={handlePinSubmit}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm cl-surface border cl-border rounded-2xl p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl cl-accent-soft flex items-center justify-center">
                  <Lock className="w-4 h-4 cl-accent-text" />
                </div>
                <div>
                  <h3 className="font-display text-sm font-bold cl-text">
                    {pinModal.mode === 'setup' ? 'Set Locked Chats PIN' : 'Unlock Locked Chats'}
                  </h3>
                  <p className="text-[11px] cl-text-muted">
                    {pinModal.mode === 'setup'
                      ? 'Protect hidden conversations with a 4–8 digit PIN'
                      : 'Enter your 4–8 digit PIN to view locked chats'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPinModal(null)}
                aria-label="Close PIN modal"
                className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg cl-text-muted hover:cl-text"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <input
              type="password"
              inputMode="numeric"
              pattern="[0-9]*"
              autoFocus
              value={pinValue}
              onChange={(e) => {
                setPinError('');
                setPinValue(e.target.value.replace(/\D/g, '').slice(0, 8));
              }}
              placeholder="Enter 4–8 digit PIN"
              className="w-full min-h-[44px] cl-surface-2 border cl-border focus:border-emerald-500/60 rounded-xl px-3.5 text-center font-mono tracking-[0.35em] text-base cl-text focus:outline-none"
            />

            {pinError && <p className="text-xs text-rose-500 dark:text-rose-400">{pinError}</p>}

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setPinModal(null)}
                className="min-h-[40px] px-4 rounded-xl cl-surface-2 border cl-border text-xs font-medium cl-text"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={pinBusy || pinValue.length < 4}
                className="min-h-[40px] px-4 rounded-xl cl-accent-bg disabled:opacity-45 text-xs font-semibold"
              >
                {pinBusy
                  ? 'Checking...'
                  : pinModal.mode === 'setup'
                    ? 'Save PIN & Lock'
                    : 'Unlock Folder'}
              </button>
            </div>
          </form>
        </div>
      )}
      {/* Manage Custom Chat Lists Modal */}
      {showListsModal && (
        <div
          onClick={() => setShowListsModal(false)}
          className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm cl-surface border cl-border rounded-2xl p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl cl-accent-soft flex items-center justify-center">
                  <FolderPlus className="w-4 h-4 cl-accent-text" />
                </div>
                <div>
                  <h3 className="font-display text-sm font-bold cl-text">Custom Chat Lists</h3>
                  <p className="text-[11px] cl-text-muted">
                    Organize chats with quick tabs like Work, Family, or VIPs
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowListsModal(false)}
                aria-label="Close custom lists modal"
                className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg cl-text-muted hover:cl-text"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateCustomList} className="flex items-center gap-2">
              <input
                type="text"
                value={newListName}
                onChange={(e) => {
                  setListsError('');
                  setNewListName(e.target.value.slice(0, 28));
                }}
                placeholder="New list name (e.g. Work)"
                autoFocus
                className="flex-1 min-h-[42px] cl-surface-2 border cl-border focus:border-emerald-500/60 rounded-xl px-3 text-sm cl-text focus:outline-none"
              />
              <button
                type="submit"
                disabled={listsBusy || !newListName.trim()}
                className="min-h-[42px] px-4 rounded-xl cl-accent-bg disabled:opacity-45 text-xs font-semibold whitespace-nowrap"
              >
                Add
              </button>
            </form>

            {listsError && <p className="text-xs text-rose-500 dark:text-rose-400">{listsError}</p>}

            <div className="max-h-56 overflow-y-auto divide-y cl-border border cl-border rounded-xl cl-surface-2">
              {customLists.length === 0 ? (
                <p className="p-4 text-center text-xs cl-text-muted">
                  No custom lists yet. Add one above to filter chats effortlessly.
                </p>
              ) : (
                customLists.map((listName) => {
                  const count = inbox.filter((i) => i.listTags?.includes(listName)).length;
                  return (
                    <div
                      key={listName}
                      className="px-3 py-2.5 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-semibold cl-text truncate">{listName}</p>
                        <p className="text-[11px] cl-text-muted tabular-nums">
                          {count} {count === 1 ? 'chat' : 'chats'}
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={listsBusy}
                        onClick={() => handleDeleteCustomList(listName)}
                        aria-label={`Delete list ${listName}`}
                        className="min-h-[34px] min-w-[34px] rounded-lg flex items-center justify-center text-rose-500 hover:bg-rose-500/10"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}
      {/* Starred Messages Quick Modal */}
      {showStarredModal && (
        <div
          onClick={() => setShowStarredModal(false)}
          className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md cl-surface border cl-border rounded-2xl p-5 space-y-4 shadow-2xl max-h-[85dvh] flex flex-col"
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-amber-500/15 flex items-center justify-center">
                  <Star className="w-4 h-4 text-amber-500 dark:text-amber-400" />
                </div>
                <div>
                  <h3 className="font-display text-sm font-bold cl-text">
                    Starred Messages ({starredList.length})
                  </h3>
                  <p className="text-[11px] cl-text-muted">
                    Tap any message to jump right to it in chat
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowStarredModal(false)}
                aria-label="Close starred messages"
                className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg cl-text-muted hover:cl-text"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {starredList.length > 0 && (
              <div className="relative">
                <Search className="w-3.5 h-3.5 cl-text-subtle absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={starredFilter}
                  onChange={(e) => setStarredFilter(e.target.value)}
                  placeholder="Filter starred messages..."
                  className="w-full min-h-[38px] cl-surface-2 border cl-border rounded-xl pl-8 pr-3 text-xs cl-text focus:outline-none"
                />
              </div>
            )}

            <div className="flex-1 overflow-y-auto divide-y cl-border border cl-border rounded-xl cl-surface-2 min-h-[140px]">
              {loadingStarred ? (
                <p className="p-6 text-center text-xs cl-text-muted">Loading starred messages...</p>
              ) : starredList.filter((item) => {
                  const q = starredFilter.trim().toLowerCase();
                  if (!q) return true;
                  return (
                    item.previewText.toLowerCase().includes(q) ||
                    item.senderName.toLowerCase().includes(q) ||
                    item.chatTitle.toLowerCase().includes(q)
                  );
                }).length === 0 ? (
                <div className="p-6 text-center space-y-1">
                  <p className="text-xs font-medium cl-text">No starred messages found</p>
                  <p className="text-[11px] cl-text-muted">
                    Tap any message inside a chat and pick Star to save it here.
                  </p>
                </div>
              ) : (
                starredList
                  .filter((item) => {
                    const q = starredFilter.trim().toLowerCase();
                    if (!q) return true;
                    return (
                      item.previewText.toLowerCase().includes(q) ||
                      item.senderName.toLowerCase().includes(q) ||
                      item.chatTitle.toLowerCase().includes(q)
                    );
                  })
                  .map((item) => (
                    <div
                      key={item.messageId}
                      className="px-3.5 py-2.5 flex items-center justify-between gap-2.5 hover:bg-black/[0.03] dark:hover:bg-white/[0.03]"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setShowStarredModal(false);
                          if (onSelectMessage) {
                            onSelectMessage(item.chatId, item.messageId);
                          } else {
                            onSelectChat(item.chatId);
                          }
                        }}
                        className="flex-1 min-w-0 text-left"
                      >
                        <p className="text-xs font-semibold cl-accent-text truncate">
                          {item.senderName} · {item.chatTitle}
                        </p>
                        <p className="text-xs cl-text line-clamp-2 mt-0.5">{item.previewText}</p>
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          setStarredList((prev) =>
                            prev.filter((x) => x.messageId !== item.messageId),
                          );
                          await unstarMessageById(currentUid, item.messageId);
                        }}
                        aria-label="Remove star"
                        className="min-h-[34px] min-w-[34px] rounded-lg cl-text-muted hover:text-rose-500 flex items-center justify-center shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
