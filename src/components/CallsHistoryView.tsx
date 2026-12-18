import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Heart,
  Info,
  Link2,
  Phone,
  PhoneCall,
  PhoneIncoming,
  PhoneMissed,
  PhoneOutgoing,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  UserPlus,
  Video,
  X,
} from 'lucide-react';
import {
  buildCallLinkUrl,
  clearAllCallHistory,
  createShareableCallLink,
  deleteCallLog,
  deleteReceivedCallSignal,
  fetchDiscoverableUsers,
  fetchMyCallLinks,
  parseCallLinkInput,
  revokeCallLink,
} from '../lib/chatService';
import type { IdentityKeyBundle } from '../lib/crypto';
import type { CallLink, CallLog, CallSignal, DirectoryUser, InboxItem } from '../lib/types';
import { Avatar } from './Avatar';

interface CallsHistoryViewProps {
  callLogs: CallLog[];
  callSignals: CallSignal[];
  inbox: InboxItem[];
  currentUid: string;
  currentUser: DirectoryUser;
  myKeys: IdentityKeyBundle;
  blockedUids?: Set<string>;
  enableLinks?: boolean;
  enableVoiceCalls?: boolean;
  enableVideoCalls?: boolean;
  onAdminBlockedNotice?: (message: string) => void;
  onStartCallForChat: (chatId: string, callType: 'voice' | 'video') => void;
  onStartCallForUser: (user: DirectoryUser, callType: 'voice' | 'video') => void;
  onJoinCallLink: (linkId: string) => Promise<void>;
}

interface MergedCallEntry {
  id: string;
  callId: string;
  source: 'log' | 'signal';
  logId?: string;
  chatId: string;
  peerName: string;
  peerAvatar: string;
  callType: 'voice' | 'video';
  direction: 'outgoing' | 'incoming';
  status: string;
  durationSec: number;
  createdAtMs: number;
}

function formatCallDuration(sec: number): string {
  if (!sec || sec <= 0) return '';
  if (sec < 60) return `${sec}s`;
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function formatCallTimestamp(ms: number): string {
  if (!ms) return '';
  const d = new Date(ms);
  const now = new Date();
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  const timeStr = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  if (sameDay) return timeStr;
  return `${d.toLocaleDateString([], { month: 'short', day: 'numeric' })} · ${timeStr}`;
}

export function CallsHistoryView({
  callLogs,
  callSignals,
  inbox,
  currentUid,
  currentUser,
  myKeys,
  blockedUids,
  enableLinks = true,
  enableVoiceCalls = true,
  enableVideoCalls = true,
  onAdminBlockedNotice,
  onStartCallForChat,
  onStartCallForUser,
  onJoinCallLink,
}: CallsHistoryViewProps) {
  const [searchTerm, setSearchTerm] = useState('');
  const [logFilter, setLogFilter] = useState<'all' | 'missed'>('all');
  const [showNewCallPicker, setShowNewCallPicker] = useState(false);
  const [directoryUsers, setDirectoryUsers] = useState<DirectoryUser[]>([]);
  const [loadingDirectory, setLoadingDirectory] = useState(false);
  const [pickerSearch, setPickerSearch] = useState('');
  const [confirmClear, setConfirmClear] = useState(false);
  const [clearingHistory, setClearingHistory] = useState(false);

  // Shareable Call Links state
  const [callLinks, setCallLinks] = useState<CallLink[]>([]);
  const [showCallLinkModal, setShowCallLinkModal] = useState(false);
  const [linkCallType, setLinkCallType] = useState<'voice' | 'video'>('video');
  const [linkTitle, setLinkTitle] = useState('');
  const [creatingLink, setCreatingLink] = useState(false);
  const [copiedLinkId, setCopiedLinkId] = useState<string | null>(null);
  const [joinLinkInput, setJoinLinkInput] = useState('');
  const [joinLinkError, setJoinLinkError] = useState('');
  const [joiningLink, setJoiningLink] = useState(false);
  const [selectedCallEntry, setSelectedCallEntry] = useState<MergedCallEntry | null>(null);

  useEffect(() => {
    fetchMyCallLinks(currentUid)
      .then(setCallLinks)
      .catch(() => {});
  }, [currentUid]);

  useEffect(() => {
    if (!showNewCallPicker) return;
    setLoadingDirectory(true);
    fetchDiscoverableUsers(currentUid)
      .then(setDirectoryUsers)
      .catch(() => {})
      .finally(() => setLoadingDirectory(false));
  }, [showNewCallPicker, currentUid]);

  const chatById = useMemo(() => {
    const map = new Map<string, InboxItem>();
    for (const item of inbox) {
      map.set(item.chatId, item);
    }
    return map;
  }, [inbox]);

  const isChatPeerBlocked = (chatId: string): boolean => {
    if (!blockedUids || blockedUids.size === 0) return false;
    const item = chatById.get(chatId);
    return Boolean(item?.type === 'direct' && item.peerUid && blockedUids.has(item.peerUid));
  };

  const mergedEntries = useMemo<MergedCallEntry[]>(() => {
    const entries: MergedCallEntry[] = [];
    const seenCallIds = new Set<string>();

    for (const log of callLogs) {
      seenCallIds.add(log.callId);
      entries.push({
        id: `log-${log.logId}`,
        callId: log.callId,
        source: 'log',
        logId: log.logId,
        chatId: log.chatId,
        peerName: log.peerName,
        peerAvatar: log.peerAvatar,
        callType: log.callType,
        direction: log.direction,
        status: log.status,
        durationSec: log.durationSec || 0,
        createdAtMs: log.createdAt ? log.createdAt.toMillis() : 0,
      });
    }

    for (const sig of callSignals) {
      if (seenCallIds.has(sig.callId)) continue;
      entries.push({
        id: `sig-${sig.callId}`,
        callId: sig.callId,
        source: 'signal',
        chatId: sig.chatId,
        peerName: sig.callerName || sig.chatTitle || 'Encrypted Call',
        peerAvatar: sig.callerAvatar || '',
        callType: sig.callType,
        direction: 'incoming',
        status: sig.status,
        durationSec: 0,
        createdAtMs: sig.createdAt ? sig.createdAt.toMillis() : 0,
      });
    }

    return entries.sort((a, b) => b.createdAtMs - a.createdAtMs);
  }, [callLogs, callSignals]);

  const favoriteChats = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return inbox
      .filter((c) => Boolean(c.isFavorite) && !c.isLocked && c.peerUid !== currentUid)
      .filter((c) => !(c.type === 'direct' && c.peerUid && blockedUids?.has(c.peerUid)))
      .filter((c) => !q || c.title.toLowerCase().includes(q));
  }, [inbox, currentUid, blockedUids, searchTerm]);

  const callableChats = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return inbox
      .filter((c) => c.peerUid !== currentUid)
      .filter((c) => !(c.type === 'direct' && c.peerUid && blockedUids?.has(c.peerUid)))
      .filter((c) => !q || c.title.toLowerCase().includes(q));
  }, [inbox, currentUid, blockedUids, searchTerm]);

  const filteredLogs = useMemo(() => {
    const list =
      logFilter === 'missed'
        ? mergedEntries.filter((s) => s.status === 'missed' || s.status === 'declined')
        : mergedEntries;
    const q = searchTerm.trim().toLowerCase();
    if (!q) return list;
    return list.filter((s) => s.peerName.toLowerCase().includes(q));
  }, [mergedEntries, logFilter, searchTerm]);

  const filteredDirectory = useMemo(() => {
    const q = pickerSearch.trim().toLowerCase();
    return directoryUsers
      .filter((u) => !blockedUids?.has(u.uid))
      .filter(
        (u) =>
          !q ||
          u.displayName.toLowerCase().includes(q) ||
          u.handle.toLowerCase().includes(q),
      );
  }, [directoryUsers, blockedUids, pickerSearch]);

  const missedCount = useMemo(
    () => mergedEntries.filter((s) => s.status === 'missed' || s.status === 'declined').length,
    [mergedEntries],
  );

  const signalIdSet = useMemo(
    () => new Set(callSignals.map((s) => s.callId)),
    [callSignals],
  );

  const handleDeleteEntry = async (entry: MergedCallEntry) => {
    if (entry.source === 'log' && entry.logId) {
      await deleteCallLog(currentUid, entry.logId);
    }
    if (signalIdSet.has(entry.callId)) {
      await deleteReceivedCallSignal(currentUid, entry.callId);
    }
  };

  const handleClearAll = async () => {
    if (clearingHistory) return;
    setClearingHistory(true);
    try {
      await clearAllCallHistory(
        currentUid,
        callLogs.map((l) => l.logId),
        callSignals.map((s) => s.callId),
      );
      setConfirmClear(false);
    } finally {
      setClearingHistory(false);
    }
  };

  const handleCreateCallLink = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!enableLinks) {
      onAdminBlockedNotice?.('Shareable links are currently paused by an administrator.');
      return;
    }
    if (linkCallType === 'voice' && !enableVoiceCalls) {
      onAdminBlockedNotice?.('Voice calls are currently paused by an administrator.');
      return;
    }
    if (linkCallType === 'video' && !enableVideoCalls) {
      onAdminBlockedNotice?.('Video calls are currently paused by an administrator.');
      return;
    }
    if (creatingLink) return;
    setCreatingLink(true);
    try {
      const res = await createShareableCallLink({
        currentUser,
        myKeys,
        callType: linkCallType,
        title: linkTitle,
      });
      setCallLinks((prev) => [res.link, ...prev]);
      setShowCallLinkModal(false);
      setLinkTitle('');
      try {
        await navigator.clipboard.writeText(res.url);
        setCopiedLinkId(res.link.linkId);
        setTimeout(() => setCopiedLinkId(null), 1800);
      } catch {
        // ignore clipboard denial
      }
    } finally {
      setCreatingLink(false);
    }
  };

  const handleCopyCallLink = async (linkId: string) => {
    try {
      await navigator.clipboard.writeText(buildCallLinkUrl(linkId));
      setCopiedLinkId(linkId);
      setTimeout(() => setCopiedLinkId(null), 1600);
    } catch {
      // ignore
    }
  };

  const handleRevokeCallLink = async (linkId: string) => {
    await revokeCallLink(linkId);
    setCallLinks((prev) => prev.filter((l) => l.linkId !== linkId));
  };

  const handleJoinByInput = async (e: React.FormEvent) => {
    e.preventDefault();
    if (joiningLink) return;
    setJoinLinkError('');
    const parsed = parseCallLinkInput(joinLinkInput);
    if (!parsed) {
      setJoinLinkError('Paste a valid CipherLine call link or code.');
      return;
    }
    setJoiningLink(true);
    try {
      await onJoinCallLink(parsed);
      setJoinLinkInput('');
    } catch (err) {
      setJoinLinkError(err instanceof Error ? err.message : 'Unable to join call link.');
    } finally {
      setJoiningLink(false);
    }
  };

  return (
    <div className="flex-1 h-full overflow-y-auto cl-canvas p-4 sm:p-8">
      <div className="max-w-3xl mx-auto space-y-6 pb-8">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b cl-border">
          <div>
            <h1 className="font-display text-2xl sm:text-[28px] font-bold tracking-tight cl-text">
              Calls
            </h1>
            <p className="text-sm cl-text-muted mt-1">
              One-tap encrypted voice &amp; video calls with any contact, group, or call link.
            </p>
          </div>
          <div className="flex items-center gap-2 self-start shrink-0">
            <button
              type="button"
              onClick={() => {
                if (!enableLinks) {
                  onAdminBlockedNotice?.('Shareable call links are paused by an administrator.');
                  return;
                }
                setShowCallLinkModal(true);
              }}
              className={`min-h-[44px] px-3.5 rounded-xl cl-surface border cl-border text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap ${
                enableLinks ? 'hover:opacity-85 cl-text' : 'opacity-50 cl-text-muted'
              }`}
            >
              <Link2 className="w-4 h-4 cl-accent-text" />
              <span>Call Link</span>
            </button>
            <button
              type="button"
              onClick={() => {
                if (!enableVoiceCalls && !enableVideoCalls) {
                  onAdminBlockedNotice?.('Voice and video calls are currently paused by an administrator.');
                  return;
                }
                setShowNewCallPicker(true);
              }}
              className="min-h-[44px] px-4 rounded-xl cl-accent-bg text-xs font-semibold flex items-center gap-2 whitespace-nowrap shadow-sm disabled:opacity-50"
            >
              <UserPlus className="w-4 h-4" />
              <span>New Call</span>
            </button>
          </div>
        </div>

        {/* Favorites Quick-Dial Strip */}
        {favoriteChats.length > 0 && (
          <div className="space-y-2.5">
            <div className="flex items-center gap-1.5 text-xs font-semibold cl-text-muted">
              <Heart className="w-3.5 h-3.5 text-rose-500 dark:text-rose-400 fill-current" />
              <span>Favorites</span>
            </div>
            <div className="flex items-center gap-2.5 overflow-x-auto no-scrollbar pb-1">
              {favoriteChats.map((fav) => (
                <div
                  key={fav.chatId}
                  className="min-w-[178px] max-w-[210px] cl-surface border cl-border rounded-2xl p-3 flex items-center justify-between gap-2.5 shrink-0 shadow-xs"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Avatar
                      src={fav.avatarUrl}
                      name={fav.title}
                      size="sm"
                      isGroup={fav.type === 'group'}
                    />
                    <span className="text-xs font-semibold cl-text truncate">{fav.title}</span>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => onStartCallForChat(fav.chatId, 'voice')}
                      aria-label={`Voice call ${fav.title}`}
                      className="min-h-[34px] min-w-[34px] rounded-lg cl-surface-2 border cl-border cl-accent-text hover:opacity-85 flex items-center justify-center"
                    >
                      <Phone className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onStartCallForChat(fav.chatId, 'video')}
                      aria-label={`Video call ${fav.title}`}
                      className="min-h-[34px] min-w-[34px] rounded-lg cl-accent-bg flex items-center justify-center"
                    >
                      <Video className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Shareable Call Links & Join Card */}
        <div className="cl-surface border cl-border rounded-2xl p-4 space-y-3.5 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-full cl-accent-soft flex items-center justify-center shrink-0">
                <Link2 className="w-5 h-5 cl-accent-text" />
              </div>
              <div>
                <h2 className="text-sm font-bold cl-text">Shareable Call Links</h2>
                <p className="text-xs cl-text-muted">
                  Create a link anyone on CipherLine can tap to join your encrypted call
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                if (!enableLinks) {
                  onAdminBlockedNotice?.('Shareable call links are paused by an administrator.');
                  return;
                }
                setShowCallLinkModal(true);
              }}
              className={`min-h-[36px] px-3 rounded-xl cl-accent-soft border border-[var(--cl-accent)]/35 cl-accent-text text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap ${
                enableLinks ? '' : 'opacity-50'
              }`}
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Create link</span>
            </button>
          </div>

          <form onSubmit={handleJoinByInput} className="flex items-center gap-2">
            <input
              type="text"
              value={joinLinkInput}
              onChange={(e) => {
                setJoinLinkError('');
                setJoinLinkInput(e.target.value);
              }}
              placeholder="Paste call link or cl_ code to join..."
              className="flex-1 min-h-[40px] cl-surface-2 border cl-border focus:border-[var(--cl-accent)] rounded-xl px-3 text-xs cl-text placeholder:text-slate-500 focus:outline-none"
            />
            <button
              type="submit"
              disabled={joiningLink || !joinLinkInput.trim()}
              className="min-h-[40px] px-4 rounded-xl cl-accent-bg disabled:opacity-45 text-xs font-semibold whitespace-nowrap"
            >
              {joiningLink ? 'Joining...' : 'Join'}
            </button>
          </form>
          {joinLinkError && (
            <p className="text-xs text-rose-500 dark:text-rose-400">{joinLinkError}</p>
          )}

          {callLinks.length > 0 && (
            <div className="divide-y cl-border border cl-border rounded-xl cl-surface-2 overflow-hidden">
              {callLinks.map((link) => (
                <div
                  key={link.linkId}
                  className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-8 h-8 rounded-lg cl-accent-soft flex items-center justify-center shrink-0">
                      {link.callType === 'video' ? (
                        <Video className="w-4 h-4 cl-accent-text" />
                      ) : (
                        <Phone className="w-4 h-4 cl-accent-text" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-semibold cl-text truncate">{link.title}</p>
                      <p className="text-[11px] cl-text-muted capitalize">
                        {link.callType} link · {link.linkId}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleCopyCallLink(link.linkId)}
                      className="min-h-[34px] px-2.5 rounded-lg cl-surface border cl-border text-xs font-medium cl-text flex items-center gap-1 hover:opacity-85"
                    >
                      {copiedLinkId === link.linkId ? (
                        <>
                          <Check className="w-3.5 h-3.5 cl-accent-text" />
                          <span>Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5 cl-accent-text" />
                          <span>Copy</span>
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => onJoinCallLink(link.linkId)}
                      className="min-h-[34px] px-3 rounded-lg cl-accent-bg text-xs font-semibold"
                    >
                      Start
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRevokeCallLink(link.linkId)}
                      aria-label={`Revoke call link ${link.title}`}
                      className="min-h-[34px] min-w-[34px] rounded-lg cl-text-muted hover:text-rose-500 flex items-center justify-center"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Search & Filter Controls */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 cl-text-subtle absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search contacts, groups, or call history..."
              className="w-full min-h-[42px] cl-surface border cl-border focus:border-[var(--cl-accent)] rounded-xl pl-10 pr-3 text-[15px] sm:text-sm cl-text placeholder:text-slate-500 focus:outline-none"
            />
          </div>

          <div className="flex items-center p-1 rounded-xl cl-surface border cl-border shrink-0 self-start sm:self-auto">
            <button
              type="button"
              onClick={() => setLogFilter('all')}
              className={`min-h-[34px] px-3 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                logFilter === 'all' ? 'cl-accent-bg' : 'cl-text-muted hover:cl-text'
              }`}
            >
              All Calls
            </button>
            <button
              type="button"
              onClick={() => setLogFilter('missed')}
              className={`min-h-[34px] px-3 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                logFilter === 'missed'
                  ? 'cl-accent-bg'
                  : 'cl-text-muted hover:cl-text'
              }`}
            >
              Missed{missedCount > 0 ? ` (${missedCount})` : ''}
            </button>
          </div>
        </div>

        {/* Recent Call History */}
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-xs font-semibold cl-text-muted">
              {logFilter === 'missed' ? 'Missed & Declined Calls' : 'Recent Call History'}
            </h2>

            {mergedEntries.length > 0 && (
              confirmClear ? (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setConfirmClear(false)}
                    className="min-h-[30px] px-2.5 rounded-lg cl-surface border cl-border text-[11px] font-medium cl-text"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={clearingHistory}
                    onClick={handleClearAll}
                    className="min-h-[30px] px-2.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-semibold"
                  >
                    {clearingHistory ? 'Clearing...' : 'Clear All'}
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmClear(true)}
                  className="text-xs font-medium text-rose-600 dark:text-rose-300 hover:opacity-80 flex items-center gap-1"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Clear Log</span>
                </button>
              )
            )}
          </div>

          {filteredLogs.length === 0 ? (
            <div className="p-6 rounded-2xl cl-surface border cl-border text-center text-sm cl-text-muted shadow-xs">
              {logFilter === 'missed' ? 'No missed calls.' : 'No recent call logs yet.'}
            </div>
          ) : (
            <div className="cl-surface border cl-border rounded-2xl divide-y cl-border shadow-xs">
              {filteredLogs.map((entry) => {
                const isMissedOrDeclined =
                  entry.status === 'missed' || entry.status === 'declined';
                const blockedPeer = isChatPeerBlocked(entry.chatId);
                const durationLabel = formatCallDuration(entry.durationSec);
                const timeLabel = formatCallTimestamp(entry.createdAtMs);
                return (
                  <div
                    key={entry.id}
                    className="px-4 py-3 flex items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <Avatar src={entry.peerAvatar} name={entry.peerName} size="md" />
                      <div className="min-w-0">
                        <p
                          className={`text-sm font-semibold truncate ${
                            isMissedOrDeclined
                              ? 'text-rose-600 dark:text-rose-300'
                              : 'cl-text'
                          }`}
                        >
                          {entry.peerName}
                        </p>
                        <p className="text-xs cl-text-muted flex items-center gap-1.5 flex-wrap">
                          {isMissedOrDeclined ? (
                            <PhoneMissed className="w-3.5 h-3.5 text-rose-500 dark:text-rose-400 shrink-0" />
                          ) : entry.direction === 'outgoing' ? (
                            <PhoneOutgoing className="w-3.5 h-3.5 cl-accent-text shrink-0" />
                          ) : (
                            <PhoneIncoming className="w-3.5 h-3.5 cl-accent-text shrink-0" />
                          )}
                          <span className="capitalize">
                            {entry.direction} {entry.callType} · {entry.status}
                          </span>
                          {durationLabel && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono tabular-nums">{durationLabel}</span>
                            </>
                          )}
                          {timeLabel && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono tabular-nums">{timeLabel}</span>
                            </>
                          )}
                          {blockedPeer && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-rose-500 dark:text-rose-300 font-medium">
                                Blocked
                              </span>
                            </>
                          )}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => setSelectedCallEntry(entry)}
                        aria-label={`Call info for ${entry.peerName}`}
                        title="Call details"
                        className="min-h-[42px] min-w-[42px] rounded-xl cl-surface-2 border cl-border hover:bg-black/5 dark:hover:bg-white/[0.06] cl-text-muted hover:cl-text flex items-center justify-center transition-colors"
                      >
                        <Info className="w-4 h-4" />
                      </button>
                      {!blockedPeer && (
                        <>
                          <button
                            type="button"
                            onClick={() => onStartCallForChat(entry.chatId, 'voice')}
                            aria-label={`Voice call ${entry.peerName}`}
                            className="min-h-[42px] min-w-[42px] rounded-xl cl-surface-2 border cl-border hover:bg-black/5 dark:hover:bg-white/[0.06] cl-accent-text flex items-center justify-center transition-colors"
                          >
                            <Phone className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onStartCallForChat(entry.chatId, 'video')}
                            aria-label={`Video call ${entry.peerName}`}
                            className="min-h-[42px] min-w-[42px] rounded-xl cl-surface-2 border cl-border hover:bg-black/5 dark:hover:bg-white/[0.06] cl-accent-text flex items-center justify-center transition-colors"
                          >
                            <Video className="w-4 h-4" />
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        onClick={() => handleDeleteEntry(entry)}
                        aria-label={`Delete call entry for ${entry.peerName}`}
                        title="Delete entry"
                        className="min-h-[42px] min-w-[42px] rounded-xl cl-text-muted hover:text-rose-500 dark:hover:text-rose-300 hover:bg-black/5 dark:hover:bg-white/[0.06] flex items-center justify-center transition-colors"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Quick Dial from Active Chats */}
        <div className="space-y-3">
          <h2 className="text-xs font-semibold cl-text-muted">Quick Dial Conversations</h2>
          {callableChats.length === 0 ? (
            <div className="p-6 rounded-2xl cl-surface border cl-border text-center space-y-3 shadow-xs">
              <p className="text-sm cl-text-muted">
                {searchTerm.trim()
                  ? 'No contacts or groups match your search.'
                  : 'No active chat threads yet. Tap "New Call" above to call anyone in the directory.'}
              </p>
            </div>
          ) : (
            <div className="cl-surface border cl-border rounded-2xl divide-y cl-border shadow-xs">
              {callableChats.map((chat) => (
                <div
                  key={chat.chatId}
                  className="px-4 py-3 flex items-center justify-between gap-3 hover:bg-black/[0.02] dark:hover:bg-white/[0.02] transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <Avatar
                      src={chat.avatarUrl}
                      name={chat.title}
                      size="md"
                      isGroup={chat.type === 'group'}
                    />
                    <div className="min-w-0">
                      <p className="text-sm font-semibold cl-text truncate">{chat.title}</p>
                      <p className="text-xs cl-text-muted">
                        {chat.type === 'group' ? 'Group call' : 'End-to-end encrypted'}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => onStartCallForChat(chat.chatId, 'voice')}
                      aria-label={`Voice call ${chat.title}`}
                      className="min-h-[42px] min-w-[42px] px-3 rounded-xl cl-surface-2 hover:bg-black/5 dark:hover:bg-white/[0.08] border cl-border cl-accent-text flex items-center justify-center gap-1.5 text-xs font-semibold transition-colors"
                    >
                      <Phone className="w-4 h-4" />
                      <span className="hidden sm:inline">Voice</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onStartCallForChat(chat.chatId, 'video')}
                      aria-label={`Video call ${chat.title}`}
                      className="min-h-[42px] min-w-[42px] px-3 rounded-xl cl-accent-bg flex items-center justify-center gap-1.5 text-xs font-semibold shadow-xs transition-colors"
                    >
                      <Video className="w-4 h-4" />
                      <span className="hidden sm:inline">Video</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* New Call Contact Picker Modal (Bottom sheet on mobile, centered on desktop) */}
      {showNewCallPicker && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setShowNewCallPicker(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md cl-surface border cl-border rounded-t-3xl sm:rounded-2xl overflow-hidden flex flex-col max-h-[85dvh] shadow-2xl"
          >
            <div className="px-5 py-4 border-b cl-border flex items-center justify-between">
              <div className="flex items-center gap-2">
                <PhoneCall className="w-4 h-4 cl-accent-text" />
                <h3 className="font-display text-sm font-bold cl-text">Start Encrypted Call</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowNewCallPicker(false)}
                className="min-h-[38px] min-w-[38px] rounded-lg cl-text-muted hover:cl-text flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 border-b cl-border">
              <div className="relative">
                <Search className="w-4 h-4 cl-text-subtle absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={pickerSearch}
                  onChange={(e) => setPickerSearch(e.target.value)}
                  placeholder="Search people by name or @handle..."
                  autoFocus
                  className="w-full min-h-[40px] cl-surface-2 border cl-border focus:border-[var(--cl-accent)] rounded-xl pl-9 pr-3 text-[15px] sm:text-sm cl-text placeholder:text-slate-500 focus:outline-none"
                />
              </div>
            </div>

            <div className="flex-1 overflow-y-auto divide-y cl-border pb-[env(safe-area-inset-bottom)]">
              {loadingDirectory ? (
                <p className="p-6 text-center text-xs cl-text-muted">Loading directory...</p>
              ) : filteredDirectory.length === 0 ? (
                <p className="p-6 text-center text-xs cl-text-muted">No contacts found.</p>
              ) : (
                filteredDirectory.map((user) => (
                  <div
                    key={user.uid}
                    className="px-4 py-3 flex items-center justify-between gap-3 hover:bg-black/[0.03] dark:hover:bg-white/[0.03]"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <Avatar
                        src={user.avatarUrl}
                        name={user.displayName}
                        size="md"
                        isOnline={user.isOnline}
                      />
                      <div className="min-w-0">
                        <p className="text-sm font-semibold cl-text truncate">
                          {user.displayName}
                        </p>
                        <p className="text-xs cl-text-muted truncate">@{user.handle}</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setShowNewCallPicker(false);
                          onStartCallForUser(user, 'voice');
                        }}
                        aria-label={`Voice call ${user.displayName}`}
                        className="min-h-[42px] min-w-[42px] rounded-xl cl-surface-2 border cl-border cl-accent-text hover:bg-black/5 dark:hover:bg-white/[0.08] flex items-center justify-center"
                      >
                        <Phone className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setShowNewCallPicker(false);
                          onStartCallForUser(user, 'video');
                        }}
                        aria-label={`Video call ${user.displayName}`}
                        className="min-h-[42px] min-w-[42px] rounded-xl cl-accent-bg flex items-center justify-center shadow-xs"
                      >
                        <Video className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Create Shareable Call Link Modal */}
      {showCallLinkModal && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setShowCallLinkModal(false)}
        >
          <form
            onSubmit={handleCreateCallLink}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm cl-surface border cl-border rounded-2xl p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Link2 className="w-4 h-4 cl-accent-text" />
                <h3 className="font-display text-sm font-bold cl-text">Create Call Link</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowCallLinkModal(false)}
                className="min-h-[34px] min-w-[34px] rounded-lg cl-text-muted hover:cl-text flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2 p-1 rounded-xl cl-surface-2 border cl-border">
              <button
                type="button"
                onClick={() => setLinkCallType('video')}
                className={`min-h-[38px] rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                  linkCallType === 'video' ? 'cl-accent-bg' : 'cl-text-muted hover:cl-text'
                }`}
              >
                <Video className="w-3.5 h-3.5" />
                <span>Video Call</span>
              </button>
              <button
                type="button"
                onClick={() => setLinkCallType('voice')}
                className={`min-h-[38px] rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                  linkCallType === 'voice' ? 'cl-accent-bg' : 'cl-text-muted hover:cl-text'
                }`}
              >
                <Phone className="w-3.5 h-3.5" />
                <span>Voice Call</span>
              </button>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium cl-text-muted">Call room title (optional)</label>
              <input
                type="text"
                value={linkTitle}
                onChange={(e) => setLinkTitle(e.target.value.slice(0, 80))}
                placeholder={`${currentUser.displayName}'s ${linkCallType === 'video' ? 'Video' : 'Voice'} Call`}
                autoFocus
                className="w-full min-h-[42px] cl-surface-2 border cl-border focus:border-[var(--cl-accent)] rounded-xl px-3 text-sm cl-text focus:outline-none"
              />
            </div>

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowCallLinkModal(false)}
                className="min-h-[40px] px-4 rounded-xl cl-surface-2 border cl-border text-xs font-medium cl-text"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={creatingLink}
                className="min-h-[40px] px-4 rounded-xl cl-accent-bg disabled:opacity-50 text-xs font-semibold"
              >
                {creatingLink ? 'Creating...' : 'Create & Copy Link'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* WhatsApp Call Info Modal */}
      {selectedCallEntry && (() => {
        const entry = selectedCallEntry;
        const isMissedOrDeclined = entry.status === 'missed' || entry.status === 'declined';
        const blockedPeer = isChatPeerBlocked(entry.chatId);
        const durationLabel = formatCallDuration(entry.durationSec);
        return (
          <div
            className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
            onClick={() => setSelectedCallEntry(null)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-md cl-surface border cl-border rounded-t-3xl sm:rounded-2xl overflow-hidden shadow-2xl"
            >
              <div className="px-5 py-4 border-b cl-border flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Info className="w-4 h-4 cl-accent-text" />
                  <h3 className="font-display text-sm font-bold cl-text">Call Info</h3>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedCallEntry(null)}
                  aria-label="Close call info"
                  className="min-h-[36px] min-w-[36px] rounded-lg cl-text-muted hover:cl-text flex items-center justify-center"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] space-y-5">
                <div className="flex items-center gap-3.5">
                  <Avatar src={entry.peerAvatar} name={entry.peerName} size="lg" />
                  <div className="min-w-0 flex-1">
                    <h4 className="font-display text-base font-bold cl-text truncate">
                      {entry.peerName}
                    </h4>
                    <p className="text-xs cl-text-muted capitalize">
                      {entry.direction} {entry.callType} call
                    </p>
                  </div>
                </div>

                <div className="rounded-xl cl-surface-2 border cl-border p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="cl-text-muted">Status</span>
                    <span
                      className={`font-semibold capitalize ${
                        isMissedOrDeclined ? 'text-rose-500 dark:text-rose-300' : 'cl-accent-text'
                      }`}
                    >
                      {entry.status}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="cl-text-muted">Time</span>
                    <span className="font-mono tabular-nums cl-text">
                      {entry.createdAtMs ? new Date(entry.createdAtMs).toLocaleString() : 'Recent'}
                    </span>
                  </div>
                  {durationLabel && (
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="cl-text-muted">Duration</span>
                      <span className="font-mono tabular-nums cl-text font-semibold">
                        {durationLabel}
                      </span>
                    </div>
                  )}
                </div>

                <div className="rounded-xl cl-accent-soft border border-[var(--cl-accent)]/30 p-3 flex items-start gap-2.5">
                  <ShieldCheck className="w-4 h-4 cl-accent-text shrink-0 mt-0.5" />
                  <div className="space-y-0.5">
                    <p className="text-xs font-semibold cl-text">End-to-end encrypted</p>
                    <p className="text-[11px] cl-text-muted leading-relaxed">
                      Audio and video media streams use DTLS-SRTP encryption so only you and the
                      participants can hear or see this call.
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  {!blockedPeer && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedCallEntry(null);
                          onStartCallForChat(entry.chatId, 'voice');
                        }}
                        className="flex-1 min-h-[42px] px-3 rounded-xl cl-surface-2 border cl-border hover:opacity-85 text-xs font-semibold cl-text flex items-center justify-center gap-1.5"
                      >
                        <Phone className="w-4 h-4 cl-accent-text" />
                        <span>Voice Call</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedCallEntry(null);
                          onStartCallForChat(entry.chatId, 'video');
                        }}
                        className="flex-1 min-h-[42px] px-3 rounded-xl cl-accent-bg text-xs font-semibold flex items-center justify-center gap-1.5"
                      >
                        <Video className="w-4 h-4" />
                        <span>Video Call</span>
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={async () => {
                      await handleDeleteEntry(entry);
                      setSelectedCallEntry(null);
                    }}
                    aria-label="Delete call log"
                    title="Delete entry"
                    className="min-h-[42px] min-w-[42px] px-3 rounded-xl border border-rose-500/30 bg-rose-500/10 hover:bg-rose-500/15 text-rose-600 dark:text-rose-300 flex items-center justify-center"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
