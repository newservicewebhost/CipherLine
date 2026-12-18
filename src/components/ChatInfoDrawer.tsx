import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  Archive,
  ArchiveRestore,
  BadgeCheck,
  Ban,
  Bell,
  BellOff,
  Briefcase,
  Camera,
  Check,
  Clock,
  Copy,
  CreditCard,
  Download,
  Eraser,
  ExternalLink,
  FileText,
  Flag,
  Globe,
  Image as ImageIcon,
  Link2,
  Loader2,
  Lock,
  LockOpen,
  LogOut,
  MapPin,
  Megaphone,
  Pause,
  Pencil,
  Pin,
  Play,
  QrCode,
  RefreshCw,
  Shield,
  ShieldCheck,
  ShieldOff,
  Timer,
  Trash2,
  UserMinus,
  UserPlus,
  Volume2,
  X,
} from 'lucide-react';
import { getHasLockedFolderPin, setLockedFolderPin } from '../lib/appLock';
import {
  addMemberToGroup,
  blockUser,
  clearChatHistoryForUser,
  compressAvatarToDataUrl,
  createOrResetGroupInviteLink,
  deleteChatFromInbox,
  fetchDiscoverableUsers,
  getCachedGroupInviteUrl,
  leaveGroupChat,
  loadChunkedAttachmentDataUrl,
  removeGroupMember,
  revokeGroupInviteLink,
  toggleArchiveInbox,
  toggleGroupAnnouncementsMode,
  toggleLockInbox,
  toggleMuteInbox,
  togglePinInbox,
  unblockUser,
  updateChatDisappearingTimer,
  updateGroupDetails,
  updateGroupMemberRole,
} from '../lib/chatService';
import { computeSafetyNumber, type IdentityKeyBundle } from '../lib/crypto';
import { sanitizeSafePaymentUrl } from '../lib/monetizationService';
import type {
  ChatMember,
  ChatMeta,
  DecryptedMessage,
  DirectoryUser,
  InboxItem,
  UserEntitlement,
} from '../lib/types';
import { Avatar } from './Avatar';
import { ReportModal } from './ReportModal';

interface BookingPrefillPreset {
  title: string;
  amountUsd: number;
  kind: 'invoice' | 'booking' | 'product_order' | 'paid_call';
  note?: string;
}

interface ChatInfoDrawerProps {
  currentUser: DirectoryUser;
  myKeys: IdentityKeyBundle;
  chatMeta: ChatMeta | null;
  inboxItem: InboxItem | undefined;
  members: ChatMember[];
  messages: DecryptedMessage[];
  roomKey: CryptoKey | null;
  isBlockedPeer?: boolean;
  peerEntitlement?: UserEntitlement | null;
  onRequestBookingOrPayment?: (preset?: BookingPrefillPreset) => void;
  onClose: () => void;
  onChatRemoved: () => void;
}

const TIMER_OPTIONS = [
  { label: 'Off', seconds: 0 },
  { label: '30s', seconds: 30 },
  { label: '5m', seconds: 300 },
  { label: '1h', seconds: 3600 },
  { label: '24h', seconds: 86400 },
  { label: '7d', seconds: 604800 },
];

export function ChatInfoDrawer({
  currentUser,
  myKeys,
  chatMeta,
  inboxItem,
  members,
  messages,
  roomKey,
  isBlockedPeer = false,
  peerEntitlement = null,
  onRequestBookingOrPayment,
  onClose,
  onChatRemoved,
}: ChatInfoDrawerProps) {
  const [safetyBlocks, setSafetyBlocks] = useState<string[]>([]);
  const [showAddMember, setShowAddMember] = useState(false);
  const [showReportModal, setShowReportModal] = useState(false);
  const [directoryUsers, setDirectoryUsers] = useState<DirectoryUser[]>([]);
  const [busyUid, setBusyUid] = useState<string | null>(null);
  const [sharedTab, setSharedTab] = useState<'media' | 'docs' | 'links'>('media');

  const [editingGroup, setEditingGroup] = useState(false);
  const [groupTitle, setGroupTitle] = useState(chatMeta?.title || inboxItem?.title || '');
  const [groupDesc, setGroupDesc] = useState(chatMeta?.description || '');
  const [savingGroup, setSavingGroup] = useState(false);
  const [togglingAnnouncements, setTogglingAnnouncements] = useState(false);
  const [blockingPeer, setBlockingPeer] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [clearingChat, setClearingChat] = useState(false);
  const [confirmExit, setConfirmExit] = useState(false);
  const [exitingChat, setExitingChat] = useState(false);
  const [inviteUrl, setInviteUrl] = useState('');
  const [inviteBusy, setInviteBusy] = useState(false);
  const [inviteCopied, setInviteCopied] = useState(false);
  const [inviteError, setInviteError] = useState('');
  const [togglingLock, setTogglingLock] = useState(false);
  const [showLockPinSetup, setShowLockPinSetup] = useState(false);
  const [lockPinDraft, setLockPinDraft] = useState('');
  const [lockPinError, setLockPinError] = useState('');
  const [resolvedMediaUrls, setResolvedMediaUrls] = useState<Record<string, string>>({});
  const [mediaLightbox, setMediaLightbox] = useState<{ src: string; name: string } | null>(null);
  const [loadingMediaId, setLoadingMediaId] = useState<string | null>(null);
  const [playingAudioId, setPlayingAudioId] = useState<string | null>(null);
  const [downloadingDocId, setDownloadingDocId] = useState<string | null>(null);
  const [showVerifyCodeModal, setShowVerifyCodeModal] = useState(false);
  const groupAvatarInputRef = useRef<HTMLInputElement | null>(null);
  const sharedAudioRef = useRef<HTMLAudioElement | null>(null);

  const isGroup = (inboxItem?.type || chatMeta?.type) === 'group';
  const isSelfNotes = chatMeta?.chatId === `notes_${currentUser.uid}`;
  const myMember = members.find((m) => m.uid === currentUser.uid);
  const isAdmin = myMember?.role === 'admin';
  const disappearingSeconds = chatMeta?.disappearingSeconds ?? inboxItem?.disappearingSeconds ?? 0;
  const clearedAtMs = inboxItem?.clearedAtMs ?? 0;

  useEffect(() => {
    setGroupTitle(chatMeta?.title || inboxItem?.title || '');
    setGroupDesc(chatMeta?.description || '');
    setEditingGroup(false);
    setConfirmClear(false);
    setConfirmExit(false);
    setShowLockPinSetup(false);
    setLockPinDraft('');
    setLockPinError('');
  }, [chatMeta?.chatId, chatMeta?.title, chatMeta?.description, inboxItem?.title]);

  useEffect(() => {
    if (!chatMeta?.chatId || !chatMeta.activeInviteCode) {
      setInviteUrl('');
      setInviteCopied(false);
      setInviteError('');
      return;
    }
    const cached = getCachedGroupInviteUrl(chatMeta.chatId);
    if (cached && cached.inviteCode === chatMeta.activeInviteCode) {
      setInviteUrl(cached.url);
    } else {
      setInviteUrl('');
    }
    setInviteCopied(false);
    setInviteError('');
  }, [chatMeta?.chatId, chatMeta?.activeInviteCode]);

  useEffect(() => {
    const jwks = members.map((m) => m.publicKeyJwk);
    if (jwks.length === 0) return;
    computeSafetyNumber(jwks).then(setSafetyBlocks);
  }, [members]);

  useEffect(() => {
    return () => {
      sharedAudioRef.current?.pause();
      sharedAudioRef.current = null;
    };
  }, [chatMeta?.chatId]);

  const resolveAttachmentUrl = async (msg: DecryptedMessage): Promise<string> => {
    if (msg.payload.dataUrl) return msg.payload.dataUrl;
    if (resolvedMediaUrls[msg.messageId]) return resolvedMediaUrls[msg.messageId];
    if (!roomKey) return '';
    const loaded = await loadChunkedAttachmentDataUrl(msg.chatId, msg.messageId, roomKey);
    if (loaded) {
      setResolvedMediaUrls((prev) => ({ ...prev, [msg.messageId]: loaded }));
    }
    return loaded;
  };

  const handleOpenMediaPreview = async (m: DecryptedMessage) => {
    if (loadingMediaId) return;
    setLoadingMediaId(m.messageId);
    try {
      const src = await resolveAttachmentUrl(m);
      if (src) {
        setMediaLightbox({ src, name: m.payload.fileName || 'Shared Photo' });
      }
    } finally {
      setLoadingMediaId(null);
    }
  };

  const handleToggleSharedAudio = async (att: DecryptedMessage) => {
    if (playingAudioId === att.messageId) {
      sharedAudioRef.current?.pause();
      setPlayingAudioId(null);
      return;
    }
    setLoadingMediaId(att.messageId);
    try {
      const src = await resolveAttachmentUrl(att);
      if (!src) return;
      sharedAudioRef.current?.pause();
      const audio = new Audio(src);
      audio.onended = () => setPlayingAudioId(null);
      audio.onerror = () => setPlayingAudioId(null);
      sharedAudioRef.current = audio;
      setPlayingAudioId(att.messageId);
      await audio.play().catch(() => setPlayingAudioId(null));
    } finally {
      setLoadingMediaId(null);
    }
  };

  const handleDownloadSharedDoc = async (att: DecryptedMessage) => {
    if (downloadingDocId) return;
    setDownloadingDocId(att.messageId);
    try {
      const src = await resolveAttachmentUrl(att);
      if (!src) return;
      const a = document.createElement('a');
      a.href = src;
      a.download = att.payload.fileName || (att.kind === 'audio' ? 'voice-note.webm' : 'document');
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    } finally {
      setDownloadingDocId(null);
    }
  };

  useEffect(() => {
    if (!showAddMember) return;
    fetchDiscoverableUsers(currentUser.uid).then(setDirectoryUsers);
  }, [showAddMember, currentUser.uid]);

  const visibleMessages = useMemo(
    () => messages.filter((m) => m.createdAtMs > clearedAtMs),
    [messages, clearedAtMs],
  );

  const sharedMedia = useMemo(
    () =>
      visibleMessages.filter(
        (m) => m.kind === 'image' && !m.isDeleted && !m.viewOnce,
      ),
    [visibleMessages],
  );

  const sharedDocs = useMemo(
    () =>
      visibleMessages.filter(
        (m) => (m.kind === 'file' || m.kind === 'audio') && !m.isDeleted && !m.viewOnce,
      ),
    [visibleMessages],
  );

  const sharedLinks = useMemo(() => {
    const items: { id: string; url: string; domain: string; sender: string }[] = [];
    for (const m of visibleMessages) {
      if (m.isDeleted || m.viewOnce || !m.payload.text) continue;
      const matches = m.payload.text.match(/https?:\/\/[^\s<>"']+/gi);
      if (!matches) continue;
      for (const url of matches) {
        let domain = url;
        try {
          domain = new URL(url).hostname;
        } catch {
          // keep url
        }
        items.push({ id: `${m.messageId}-${items.length}`, url, domain, sender: m.senderName });
      }
    }
    return items.reverse();
  }, [visibleMessages]);

  const candidateAdds = useMemo(() => {
    const existing = new Set(members.map((m) => m.uid));
    return directoryUsers.filter((u) => !existing.has(u.uid));
  }, [directoryUsers, members]);

  const handleAddMember = async (u: DirectoryUser) => {
    if (!chatMeta || !roomKey) return;
    setBusyUid(u.uid);
    try {
      await addMemberToGroup(chatMeta, u, roomKey, currentUser.uid, myKeys);
      setShowAddMember(false);
    } finally {
      setBusyUid(null);
    }
  };

  const handleRemoveMember = async (uid: string) => {
    if (!chatMeta) return;
    setBusyUid(uid);
    try {
      await removeGroupMember(chatMeta, uid);
    } finally {
      setBusyUid(null);
    }
  };

  const handleToggleMemberRole = async (m: ChatMember) => {
    if (!chatMeta) return;
    setBusyUid(m.uid);
    try {
      await updateGroupMemberRole(
        chatMeta.chatId,
        m.uid,
        m.role === 'admin' ? 'member' : 'admin',
      );
    } finally {
      setBusyUid(null);
    }
  };

  const handleGroupAvatarChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !chatMeta) return;
    setSavingGroup(true);
    try {
      const compressed = await compressAvatarToDataUrl(file);
      await updateGroupDetails(
        chatMeta.chatId,
        chatMeta.title || inboxItem?.title || 'Group',
        chatMeta.description || '',
        members.map((m) => m.uid),
        compressed,
      );
    } finally {
      setSavingGroup(false);
    }
  };

  const handleSaveGroupDetails = async (e: FormEvent) => {
    e.preventDefault();
    if (!chatMeta || !groupTitle.trim() || savingGroup) return;
    setSavingGroup(true);
    try {
      await updateGroupDetails(
        chatMeta.chatId,
        groupTitle,
        groupDesc,
        members.map((m) => m.uid),
      );
      setEditingGroup(false);
    } finally {
      setSavingGroup(false);
    }
  };

  const handleClearChat = async () => {
    const targetId = chatMeta?.chatId || inboxItem?.chatId;
    if (!targetId || clearingChat) return;
    setClearingChat(true);
    try {
      await clearChatHistoryForUser(currentUser.uid, targetId);
      setConfirmClear(false);
    } finally {
      setClearingChat(false);
    }
  };

  const handleLeaveOrRemoveChat = async () => {
    const targetId = chatMeta?.chatId || inboxItem?.chatId;
    if (!targetId || exitingChat) return;
    setExitingChat(true);
    try {
      if (isGroup && chatMeta) {
        await leaveGroupChat(
          chatMeta,
          currentUser.uid,
          currentUser.displayName,
          roomKey,
          members.map((m) => m.uid),
        );
      } else {
        await deleteChatFromInbox(currentUser.uid, targetId);
      }
      onChatRemoved();
    } finally {
      setExitingChat(false);
      setConfirmExit(false);
    }
  };

  const handleGenerateOrResetInvite = async () => {
    if (!chatMeta || !roomKey || inviteBusy) return;
    setInviteBusy(true);
    setInviteError('');
    try {
      const res = await createOrResetGroupInviteLink({
        chat: chatMeta,
        roomKey,
        adminUid: currentUser.uid,
        adminName: currentUser.displayName,
        myKeys,
        previousInviteCode: chatMeta.activeInviteCode,
      });
      setInviteUrl(res.url);
      setInviteCopied(false);
    } catch (err) {
      setInviteError(err instanceof Error ? err.message : 'Could not create invite link.');
    } finally {
      setInviteBusy(false);
    }
  };

  const handleRevokeInvite = async () => {
    if (!chatMeta || !chatMeta.activeInviteCode || inviteBusy) return;
    setInviteBusy(true);
    setInviteError('');
    try {
      await revokeGroupInviteLink(chatMeta.chatId, chatMeta.activeInviteCode);
      setInviteUrl('');
      setInviteCopied(false);
    } catch (err) {
      setInviteError(err instanceof Error ? err.message : 'Could not revoke invite link.');
    } finally {
      setInviteBusy(false);
    }
  };

  const handleCopyInvite = async () => {
    if (!inviteUrl) return;
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setInviteCopied(true);
      window.setTimeout(() => setInviteCopied(false), 2000);
    } catch {
      setInviteError('Clipboard permission blocked. Copy the link text manually.');
    }
  };

  const handleToggleLockChat = async () => {
    if (!inboxItem || togglingLock) return;
    if (inboxItem.isLocked) {
      setTogglingLock(true);
      try {
        await toggleLockInbox(currentUser.uid, inboxItem.chatId, false);
      } finally {
        setTogglingLock(false);
      }
      return;
    }

    if (!getHasLockedFolderPin()) {
      setShowLockPinSetup(true);
      setLockPinDraft('');
      setLockPinError('');
      return;
    }

    setTogglingLock(true);
    try {
      await toggleLockInbox(currentUser.uid, inboxItem.chatId, true);
    } finally {
      setTogglingLock(false);
    }
  };

  const handleConfirmLockWithNewPin = async (e: FormEvent) => {
    e.preventDefault();
    if (!inboxItem || togglingLock) return;
    setTogglingLock(true);
    setLockPinError('');
    try {
      await setLockedFolderPin(lockPinDraft);
      await toggleLockInbox(currentUser.uid, inboxItem.chatId, true);
      setShowLockPinSetup(false);
      setLockPinDraft('');
    } catch (err) {
      setLockPinError(err instanceof Error ? err.message : 'Enter a 4 to 8 digit PIN.');
    } finally {
      setTogglingLock(false);
    }
  };

  return (
    <aside className="w-full xl:w-[350px] h-full cl-surface border-l cl-border flex flex-col shrink-0 shadow-2xl xl:shadow-none">
      <div className="h-[64px] px-4 border-b cl-border flex items-center justify-between shrink-0">
        <h3 className="font-display text-sm font-bold cl-text">
          {isGroup ? 'Group Info' : 'Contact Info'}
        </h3>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close details"
          className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl cl-text-muted hover:cl-text hover:bg-black/5 dark:hover:bg-white/[0.06]"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <input
        ref={groupAvatarInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={handleGroupAvatarChange}
      />
      <div className="flex-1 overflow-y-auto p-5 space-y-6">
        {/* Identity Header */}
        <div className="flex flex-col items-center text-center space-y-2.5 pb-5 border-b cl-border">
          <div className="relative">
            <Avatar
              src={inboxItem?.avatarUrl || chatMeta?.avatarUrl}
              name={inboxItem?.title || chatMeta?.title || 'Chat'}
              size="xl"
              isGroup={isGroup}
            />
            {isGroup && isAdmin && (
              <button
                type="button"
                disabled={savingGroup}
                onClick={() => groupAvatarInputRef.current?.click()}
                aria-label="Change group icon"
                title="Change group icon"
                className="absolute -bottom-1 -right-1 w-8 h-8 rounded-full cl-accent-bg border-2 border-[var(--cl-surface)] flex items-center justify-center shadow-md"
              >
                <Camera className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {editingGroup && isGroup ? (
            <form onSubmit={handleSaveGroupDetails} className="w-full space-y-2.5 pt-1 text-left">
              <input
                type="text"
                value={groupTitle}
                onChange={(e) => setGroupTitle(e.target.value)}
                maxLength={100}
                placeholder="Group name"
                className="w-full min-h-[38px] cl-surface-2 border cl-border focus:border-emerald-500/60 rounded-xl px-3 text-sm cl-text focus:outline-none"
              />
              <input
                type="text"
                value={groupDesc}
                onChange={(e) => setGroupDesc(e.target.value)}
                maxLength={300}
                placeholder="Group description"
                className="w-full min-h-[38px] cl-surface-2 border cl-border focus:border-emerald-500/60 rounded-xl px-3 text-xs cl-text focus:outline-none"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditingGroup(false)}
                  className="min-h-[34px] px-3 rounded-lg border cl-border text-xs cl-text-muted"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingGroup || !groupTitle.trim()}
                  className="min-h-[34px] px-3.5 rounded-lg cl-accent-bg text-xs font-medium"
                >
                  {savingGroup ? 'Saving...' : 'Save'}
                </button>
              </div>
            </form>
          ) : (
            <>
              <div className="flex items-center justify-center gap-1.5">
                <h4 className="font-display text-base font-bold cl-text">
                  {inboxItem?.title || chatMeta?.title || 'Encrypted Chat'}
                </h4>
                {!isGroup && peerEntitlement?.verifiedBusiness && (
                  <BadgeCheck
                    className="w-4 h-4 cl-accent-text shrink-0"
                    aria-label="Verified Business"
                  />
                )}
                {isGroup && isAdmin && (
                  <button
                    type="button"
                    onClick={() => setEditingGroup(true)}
                    aria-label="Edit group info"
                    className="p-1 rounded-lg cl-text-muted hover:cl-accent-text hover:bg-black/5 dark:hover:bg-white/[0.06]"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
              <p className="text-xs cl-text-muted">
                {isGroup
                  ? `${members.length} participants · Group chat`
                  : 'ECDH P-256 + AES-GCM-256'}
              </p>
              {chatMeta?.description && (
                <p className="text-xs cl-text-muted leading-relaxed max-w-xs">
                  {chatMeta.description}
                </p>
              )}
            </>
          )}

          {inboxItem && (
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              <button
                type="button"
                onClick={() =>
                  togglePinInbox(currentUser.uid, inboxItem.chatId, !inboxItem.isPinned)
                }
                className="min-h-[36px] px-3 py-1.5 rounded-xl cl-surface-2 border cl-border hover:opacity-85 text-xs font-medium cl-text flex items-center gap-1.5 whitespace-nowrap"
              >
                <Pin className="w-3.5 h-3.5 cl-accent-text" />
                {inboxItem.isPinned ? 'Unpin' : 'Pin'}
              </button>
              <button
                type="button"
                onClick={() =>
                  toggleMuteInbox(currentUser.uid, inboxItem.chatId, !inboxItem.isMuted)
                }
                className="min-h-[36px] px-3 py-1.5 rounded-xl cl-surface-2 border cl-border hover:opacity-85 text-xs font-medium cl-text flex items-center gap-1.5 whitespace-nowrap"
              >
                {inboxItem.isMuted ? (
                  <>
                    <Bell className="w-3.5 h-3.5 cl-accent-text" />
                    Unmute
                  </>
                ) : (
                  <>
                    <BellOff className="w-3.5 h-3.5 cl-text-muted" />
                    Mute
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() =>
                  toggleArchiveInbox(currentUser.uid, inboxItem.chatId, !inboxItem.isArchived)
                }
                className="min-h-[36px] px-3 py-1.5 rounded-xl cl-surface-2 border cl-border hover:opacity-85 text-xs font-medium cl-text flex items-center gap-1.5 whitespace-nowrap"
              >
                {inboxItem.isArchived ? (
                  <>
                    <ArchiveRestore className="w-3.5 h-3.5 cl-accent-text" />
                    Unarchive
                  </>
                ) : (
                  <>
                    <Archive className="w-3.5 h-3.5 cl-text-muted" />
                    Archive
                  </>
                )}
              </button>
            </div>
          )}
        </div>

        {/* Business Storefront & Creator Hub */}
        {!isGroup &&
          peerEntitlement &&
          (peerEntitlement.verifiedBusiness ||
            Boolean(peerEntitlement.businessName) ||
            Boolean(peerEntitlement.businessCatalogSummary) ||
            (peerEntitlement.businessCatalogItems?.length ?? 0) > 0 ||
            Boolean(peerEntitlement.creatorBio) ||
            peerEntitlement.bookingRateUsd > 0 ||
            (peerEntitlement.creatorPaidCallRateUsd ?? 0) > 0) && (() => {
            const safeSite = sanitizeSafePaymentUrl(peerEntitlement.businessWebsite || '');
            const catalogItems = peerEntitlement.businessCatalogItems || [];
            const paidCallRate = peerEntitlement.creatorPaidCallRateUsd ?? 0;
            return (
              <div className="space-y-3 pb-5 border-b cl-border">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-semibold cl-text">
                    <Briefcase className="w-3.5 h-3.5 cl-accent-text" />
                    <span>Business &amp; Creator Storefront</span>
                  </div>
                  {peerEntitlement.verifiedBusiness && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md cl-accent-soft border border-[var(--cl-accent)]/30 text-[10px] font-semibold cl-accent-text">
                      <BadgeCheck className="w-3 h-3" />
                      Verified
                    </span>
                  )}
                </div>

                {peerEntitlement.awayEnabled && (
                  <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/25 text-[11px] text-amber-700 dark:text-amber-300 space-y-0.5">
                    <p className="font-semibold">Availability Notice</p>
                    <p className="leading-relaxed">
                      {peerEntitlement.awayText || 'Currently away — replies may take longer.'}
                    </p>
                  </div>
                )}

                <div className="p-3 rounded-xl cl-surface-2 border cl-border space-y-2.5 text-xs">
                  <div>
                    <p className="font-semibold cl-text">
                      {peerEntitlement.businessName || inboxItem?.title || 'Creator Business'}
                    </p>
                    {peerEntitlement.businessCategory && (
                      <p className="text-[11px] cl-text-muted">
                        {peerEntitlement.businessCategory}
                      </p>
                    )}
                  </div>

                  {(peerEntitlement.businessDescription || peerEntitlement.creatorBio) && (
                    <p className="cl-text-muted leading-relaxed">
                      {peerEntitlement.businessDescription || peerEntitlement.creatorBio}
                    </p>
                  )}

                  {catalogItems.length > 0 ? (
                    <div className="pt-2 border-t cl-border space-y-2">
                      <p className="text-[10px] font-semibold uppercase tracking-wide cl-text-subtle">
                        Product &amp; Service Catalog ({catalogItems.length})
                      </p>
                      <div className="space-y-1.5">
                        {catalogItems.map((item) => (
                          <div
                            key={item.id}
                            className="p-2.5 rounded-lg cl-surface border cl-border flex items-start justify-between gap-2"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <p className="text-xs font-semibold cl-text truncate">{item.title}</p>
                                {!item.inStock && (
                                  <span className="text-[10px] text-amber-600 dark:text-amber-400 font-medium">
                                    Paused
                                  </span>
                                )}
                              </div>
                              {item.description && (
                                <p className="text-[11px] cl-text-muted line-clamp-2 mt-0.5">
                                  {item.description}
                                </p>
                              )}
                              <p className="text-xs font-bold font-mono tabular-nums cl-accent-text mt-1">
                                ${item.priceUsd.toFixed(2)}
                              </p>
                            </div>
                            {onRequestBookingOrPayment && item.inStock && (
                              <button
                                type="button"
                                onClick={() =>
                                  onRequestBookingOrPayment({
                                    title: item.title,
                                    amountUsd: item.priceUsd,
                                    kind: 'product_order',
                                    note: item.description,
                                  })
                                }
                                className="min-h-[30px] px-2.5 rounded-lg cl-accent-soft border border-[var(--cl-accent)]/30 text-[11px] font-semibold cl-accent-text hover:opacity-85 shrink-0"
                              >
                                Order
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : (
                    peerEntitlement.businessCatalogSummary && (
                      <div className="pt-1.5 border-t cl-border">
                        <p className="text-[10px] font-semibold uppercase tracking-wide cl-text-subtle">
                          Services &amp; Catalog
                        </p>
                        <p className="cl-text mt-0.5">{peerEntitlement.businessCatalogSummary}</p>
                      </div>
                    )
                  )}

                  <div className="space-y-1 pt-1 text-[11px] cl-text-muted">
                    {peerEntitlement.businessHours && (
                      <p className="flex items-center gap-1.5">
                        <Clock className="w-3 h-3 cl-accent-text shrink-0" />
                        <span>{peerEntitlement.businessHours}</span>
                      </p>
                    )}
                    {peerEntitlement.businessAddress && (
                      <p className="flex items-center gap-1.5">
                        <MapPin className="w-3 h-3 cl-accent-text shrink-0" />
                        <span>{peerEntitlement.businessAddress}</span>
                      </p>
                    )}
                    {peerEntitlement.businessEmail && (
                      <p className="truncate font-mono text-[11px]">
                        {peerEntitlement.businessEmail}
                      </p>
                    )}
                    {safeSite && (
                      <a
                        href={safeSite}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-center gap-1.5 cl-accent-text hover:underline truncate"
                      >
                        <Globe className="w-3 h-3 shrink-0" />
                        <span className="truncate">{safeSite}</span>
                        <ExternalLink className="w-3 h-3 shrink-0" />
                      </a>
                    )}
                  </div>

                  <div className="pt-2 border-t cl-border space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <p className="text-[10px] cl-text-subtle">Standard Session / Rate</p>
                        <p className="text-sm font-bold font-mono tabular-nums cl-text">
                          {peerEntitlement.bookingRateUsd > 0
                            ? `$${peerEntitlement.bookingRateUsd.toFixed(2)}`
                            : 'Custom Quote'}
                        </p>
                      </div>
                      {onRequestBookingOrPayment && (
                        <button
                          type="button"
                          onClick={() =>
                            onRequestBookingOrPayment({
                              title: `Consultation / Booking with ${peerEntitlement.businessName || inboxItem?.title || 'Business'}`,
                              amountUsd: peerEntitlement.bookingRateUsd > 0 ? peerEntitlement.bookingRateUsd : 25,
                              kind: 'booking',
                            })
                          }
                          className="min-h-[34px] px-3 rounded-lg cl-accent-bg text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap"
                        >
                          <CreditCard className="w-3.5 h-3.5" />
                          <span>Book / Pay</span>
                        </button>
                      )}
                    </div>

                    {paidCallRate > 0 && onRequestBookingOrPayment && (
                      <button
                        type="button"
                        onClick={() =>
                          onRequestBookingOrPayment({
                            title: `Paid 1:1 Call with ${peerEntitlement.businessName || inboxItem?.title || 'Creator'}`,
                            amountUsd: paidCallRate,
                            kind: 'paid_call',
                          })
                        }
                        className="w-full min-h-[34px] px-3 rounded-lg cl-surface border cl-border hover:opacity-85 text-xs font-semibold cl-text flex items-center justify-between gap-2"
                      >
                        <span>Request Paid 1:1 Call</span>
                        <span className="font-mono tabular-nums cl-accent-text">
                          ${paidCallRate.toFixed(2)}
                        </span>
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })()}

        {/* Media, Links & Docs */}
        <div className="space-y-3 pb-5 border-b cl-border">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold cl-text">Media, links and docs</span>
            <span className="text-[11px] font-mono tabular-nums cl-text-subtle">
              {sharedMedia.length + sharedDocs.length + sharedLinks.length}
            </span>
          </div>

          <div className="grid grid-cols-3 gap-1 p-1 cl-surface-2 rounded-xl border cl-border">
            {(
              [
                { id: 'media', label: `Media (${sharedMedia.length})` },
                { id: 'docs', label: `Docs (${sharedDocs.length})` },
                { id: 'links', label: `Links (${sharedLinks.length})` },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setSharedTab(t.id)}
                className={`min-h-[30px] px-1.5 rounded-lg text-[11px] font-medium transition-colors tabular-nums ${
                  sharedTab === t.id ? 'cl-surface cl-text shadow-sm' : 'cl-text-muted'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {sharedTab === 'media' && (
            sharedMedia.length === 0 ? (
              <p className="text-xs cl-text-subtle">No photos shared in this chat yet.</p>
            ) : (
              <div className="grid grid-cols-3 gap-1.5">
                {sharedMedia.slice(-9).reverse().map((m) => {
                  const thumbUrl = m.payload.dataUrl || resolvedMediaUrls[m.messageId] || '';
                  return (
                    <button
                      key={m.messageId}
                      type="button"
                      onClick={() => handleOpenMediaPreview(m)}
                      aria-label={`View ${m.payload.fileName || 'shared photo'}`}
                      className="aspect-square rounded-lg cl-surface-2 border cl-border overflow-hidden flex items-center justify-center hover:opacity-85 transition-opacity relative group"
                    >
                      {loadingMediaId === m.messageId ? (
                        <Loader2 className="w-4 h-4 animate-spin cl-accent-text" />
                      ) : thumbUrl ? (
                        <img
                          src={thumbUrl}
                          alt={m.payload.fileName || 'Media'}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <ImageIcon className="w-4 h-4 cl-text-subtle group-hover:cl-accent-text transition-colors" />
                      )}
                    </button>
                  );
                })}
              </div>
            )
          )}

          {sharedTab === 'docs' && (
            sharedDocs.length === 0 ? (
              <p className="text-xs cl-text-subtle">No files or voice notes shared yet.</p>
            ) : (
              <div className="space-y-1.5 max-h-56 overflow-y-auto">
                {sharedDocs.slice(-8).reverse().map((att) => (
                  <div
                    key={att.messageId}
                    className="flex items-center gap-2.5 p-2 rounded-xl cl-surface-2 border cl-border"
                  >
                    {att.kind === 'audio' ? (
                      <button
                        type="button"
                        onClick={() => handleToggleSharedAudio(att)}
                        aria-label={playingAudioId === att.messageId ? 'Pause voice note' : 'Play voice note'}
                        className="w-8 h-8 rounded-lg cl-accent-bg flex items-center justify-center shrink-0"
                      >
                        {loadingMediaId === att.messageId ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : playingAudioId === att.messageId ? (
                          <Pause className="w-3.5 h-3.5" />
                        ) : (
                          <Play className="w-3.5 h-3.5 ml-0.5" />
                        )}
                      </button>
                    ) : (
                      <div className="w-8 h-8 rounded-lg cl-accent-soft flex items-center justify-center shrink-0">
                        <FileText className="w-4 h-4 cl-accent-text" />
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="text-xs cl-text font-medium truncate">
                        {att.payload.fileName || (att.kind === 'audio' ? 'Voice Note' : 'Document')}
                      </p>
                      <p className="text-[11px] font-mono tabular-nums cl-text-subtle flex items-center gap-1.5">
                        {att.kind === 'audio' && <Volume2 className="w-3 h-3 cl-accent-text shrink-0" />}
                        <span>{new Date(att.createdAtMs).toLocaleDateString()}</span>
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={downloadingDocId === att.messageId}
                      onClick={() => handleDownloadSharedDoc(att)}
                      aria-label={`Download ${att.payload.fileName || 'file'}`}
                      className="min-h-[32px] min-w-[32px] rounded-lg cl-surface border cl-border hover:opacity-85 cl-accent-text flex items-center justify-center shrink-0"
                    >
                      {downloadingDocId === att.messageId ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Download className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                ))}
              </div>
            )
          )}

          {sharedTab === 'links' && (
            sharedLinks.length === 0 ? (
              <p className="text-xs cl-text-subtle">No links shared in this chat yet.</p>
            ) : (
              <div className="space-y-1.5 max-h-48 overflow-y-auto">
                {sharedLinks.slice(0, 10).map((lnk) => (
                  <a
                    key={lnk.id}
                    href={lnk.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center justify-between gap-2.5 p-2 rounded-xl cl-surface-2 hover:opacity-85 border cl-border transition-opacity"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-medium cl-accent-text truncate">{lnk.domain}</p>
                      <p className="text-[11px] cl-text-muted truncate">{lnk.url}</p>
                    </div>
                    <ExternalLink className="w-3.5 h-3.5 cl-text-muted shrink-0" />
                  </a>
                ))}
              </div>
            )
          )}
        </div>

        {/* Disappearing Messages */}
        <div className="space-y-2.5 pb-5 border-b cl-border">
          <div className="flex items-center gap-2 text-xs font-semibold cl-text">
            <Timer className="w-4 h-4 cl-accent-text" />
            <span>Disappearing Messages</span>
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            {TIMER_OPTIONS.map((opt) => (
              <button
                key={opt.seconds}
                type="button"
                onClick={() => {
                  if (!chatMeta || !roomKey) return;
                  updateChatDisappearingTimer(
                    chatMeta.chatId,
                    opt.seconds,
                    members.map((m) => m.uid),
                    roomKey,
                    currentUser.uid,
                    currentUser.displayName,
                  );
                }}
                className={`min-h-[34px] px-2 rounded-lg text-xs font-medium border flex items-center justify-center gap-1 transition-colors ${
                  disappearingSeconds === opt.seconds
                    ? 'cl-accent-soft border-emerald-500/40'
                    : 'cl-surface-2 cl-border cl-text-muted'
                }`}
              >
                {disappearingSeconds === opt.seconds && <Check className="w-3 h-3" />}
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Group Permissions: Announcements Mode */}
        {isGroup && chatMeta && (
          <div className="space-y-2.5 pb-5 border-b cl-border">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold cl-text">
                <Megaphone className="w-4 h-4 cl-accent-text" />
                <span>Group Permissions</span>
              </div>
              {chatMeta.announcementsOnly && (
                <span className="text-[11px] font-medium cl-accent-text">Admins only</span>
              )}
            </div>
            {isAdmin ? (
              <label className="flex items-center justify-between gap-3 p-3 rounded-xl cl-surface-2 border cl-border cursor-pointer">
                <div className="min-w-0">
                  <p className="text-xs font-medium cl-text">Only admins can send messages</p>
                  <p className="text-[11px] cl-text-muted">
                    Turn on announcements mode for this group
                  </p>
                </div>
                <input
                  type="checkbox"
                  disabled={togglingAnnouncements}
                  checked={Boolean(chatMeta.announcementsOnly)}
                  onChange={async (e) => {
                    setTogglingAnnouncements(true);
                    try {
                      await toggleGroupAnnouncementsMode({
                        chatId: chatMeta.chatId,
                        announcementsOnly: e.target.checked,
                        senderId: currentUser.uid,
                        senderName: currentUser.displayName,
                        roomKey,
                      });
                    } finally {
                      setTogglingAnnouncements(false);
                    }
                  }}
                  className="w-4 h-4 accent-[var(--cl-accent)] rounded shrink-0"
                />
              </label>
            ) : (
              <p className="text-xs cl-text-muted leading-relaxed">
                {chatMeta.announcementsOnly
                  ? 'Only group admins can send messages or pin items in this group.'
                  : 'All group members can send messages.'}
              </p>
            )}
          </div>
        )}

        {/* Group Invite Link */}
        {isGroup && isAdmin && chatMeta && roomKey && (
          <div className="space-y-2.5 pb-5 border-b cl-border">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold cl-text">
                <Link2 className="w-4 h-4 cl-accent-text" />
                <span>Invite to Group via Link</span>
              </div>
              {chatMeta.activeInviteCode && (
                <span className="text-[11px] font-medium cl-accent-text">Active</span>
              )}
            </div>
            <p className="text-xs cl-text-muted leading-relaxed">
              Anyone with this encrypted link can join this group directly. You can reset or revoke
              it anytime.
            </p>

            {!chatMeta.activeInviteCode ? (
              <button
                type="button"
                disabled={inviteBusy}
                onClick={handleGenerateOrResetInvite}
                className="w-full min-h-[38px] px-3 rounded-xl cl-accent-soft border border-emerald-500/35 text-xs font-semibold flex items-center justify-center gap-1.5"
              >
                <Link2 className="w-3.5 h-3.5" />
                <span>{inviteBusy ? 'Creating link...' : 'Generate Invite Link'}</span>
              </button>
            ) : (
              <div className="space-y-2">
                {inviteUrl ? (
                  <div className="p-2.5 rounded-xl cl-surface-2 border cl-border space-y-2">
                    <p className="text-[11px] font-mono cl-text-muted break-all line-clamp-2 select-all">
                      {inviteUrl}
                    </p>
                    <button
                      type="button"
                      onClick={handleCopyInvite}
                      className="w-full min-h-[34px] px-3 rounded-lg cl-accent-bg text-xs font-semibold flex items-center justify-center gap-1.5"
                    >
                      {inviteCopied ? (
                        <>
                          <Check className="w-3.5 h-3.5" />
                          <span>Invite Link Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          <span>Copy Invite Link</span>
                        </>
                      )}
                    </button>
                  </div>
                ) : (
                  <div className="p-2.5 rounded-xl cl-surface-2 border cl-border">
                    <p className="text-[11px] cl-text-muted leading-relaxed">
                      An invite link is active (created on another browser or device). Reset it to
                      generate a fresh link here, or revoke it.
                    </p>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    disabled={inviteBusy}
                    onClick={handleGenerateOrResetInvite}
                    className="min-h-[34px] px-2.5 rounded-lg cl-surface-2 border cl-border hover:opacity-85 text-xs font-medium cl-text flex items-center justify-center gap-1.5"
                  >
                    <RefreshCw className="w-3 h-3 cl-accent-text" />
                    <span>Reset Link</span>
                  </button>
                  <button
                    type="button"
                    disabled={inviteBusy}
                    onClick={handleRevokeInvite}
                    className="min-h-[34px] px-2.5 rounded-lg border border-rose-500/30 bg-rose-500/10 hover:bg-rose-500/15 text-xs font-medium text-rose-600 dark:text-rose-300 flex items-center justify-center gap-1.5"
                  >
                    <X className="w-3 h-3" />
                    <span>Revoke</span>
                  </button>
                </div>
              </div>
            )}

            {inviteError && (
              <p className="text-[11px] text-rose-500 dark:text-rose-400">{inviteError}</p>
            )}
          </div>
        )}

        {/* Group Members */}
        {isGroup && (
          <div className="space-y-3 pb-5 border-b cl-border">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold cl-text">
                Participants ({members.length})
              </span>
              {isAdmin && (
                <button
                  type="button"
                  onClick={() => setShowAddMember((v) => !v)}
                  className="min-h-[32px] px-2.5 rounded-lg cl-accent-soft text-xs font-medium flex items-center gap-1.5"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  Add
                </button>
              )}
            </div>

            {showAddMember && (
              <div className="p-2.5 rounded-xl cl-surface-2 border cl-border space-y-2">
                <p className="text-[11px] cl-text-muted">Select contact to add:</p>
                {candidateAdds.length === 0 ? (
                  <p className="text-xs cl-text-subtle py-1">No additional contacts available.</p>
                ) : (
                  candidateAdds.map((cand) => (
                    <button
                      key={cand.uid}
                      type="button"
                      disabled={busyUid === cand.uid}
                      onClick={() => handleAddMember(cand)}
                      className="w-full min-h-[38px] px-2.5 py-1.5 rounded-lg flex items-center justify-between text-xs cl-text hover:bg-black/5 dark:hover:bg-white/[0.05]"
                    >
                      <span className="truncate">{cand.displayName}</span>
                      <span className="cl-accent-text shrink-0 font-semibold">Add</span>
                    </button>
                  ))
                )}
              </div>
            )}

            <div className="space-y-2">
              {members.map((m) => (
                <div
                  key={m.uid}
                  className="flex items-center justify-between gap-2.5 py-1.5"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Avatar src={m.avatarUrl} name={m.displayName} size="sm" />
                    <div className="min-w-0">
                      <p className="text-xs font-medium cl-text truncate">
                        {m.displayName}
                        {m.uid === currentUser.uid ? ' (You)' : ''}
                      </p>
                      <p className="text-[11px] cl-text-subtle capitalize">{m.role}</p>
                    </div>
                  </div>
                  {isAdmin && m.uid !== currentUser.uid && (
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        disabled={busyUid === m.uid}
                        onClick={() => handleToggleMemberRole(m)}
                        title={m.role === 'admin' ? 'Dismiss as admin' : 'Make group admin'}
                        aria-label={m.role === 'admin' ? 'Dismiss as admin' : 'Make group admin'}
                        className="min-h-[32px] min-w-[32px] flex items-center justify-center rounded-lg cl-text-muted hover:cl-accent-text"
                      >
                        {m.role === 'admin' ? (
                          <ShieldOff className="w-3.5 h-3.5" />
                        ) : (
                          <Shield className="w-3.5 h-3.5" />
                        )}
                      </button>
                      <button
                        type="button"
                        disabled={busyUid === m.uid}
                        onClick={() => handleRemoveMember(m.uid)}
                        title="Remove member"
                        aria-label="Remove member"
                        className="min-h-[32px] min-w-[32px] flex items-center justify-center rounded-lg cl-text-muted hover:text-rose-500"
                      >
                        <UserMinus className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Safety Number */}
        <div className="space-y-2.5 pb-5 border-b cl-border">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-semibold cl-text">
              <ShieldCheck className="w-4 h-4 cl-accent-text" />
              <span>Encryption &amp; Safety Number</span>
            </div>
            {safetyBlocks.length > 0 && (
              <button
                type="button"
                onClick={() => setShowVerifyCodeModal(true)}
                className="min-h-[28px] px-2.5 rounded-lg cl-accent-soft border border-[var(--cl-accent)]/35 cl-accent-text text-[11px] font-semibold flex items-center gap-1"
              >
                <QrCode className="w-3 h-3" />
                <span>Verify</span>
              </button>
            )}
          </div>
          <p className="text-xs cl-text-muted leading-relaxed">
            Compare these cryptographic blocks with your contact to confirm end-to-end encryption.
          </p>
          <div className="grid grid-cols-4 gap-1.5 p-3 rounded-xl cl-surface-2 border cl-border font-mono tabular-nums text-xs cl-accent-text text-center">
            {safetyBlocks.map((block, idx) => (
              <span key={idx}>{block}</span>
            ))}
          </div>
        </div>

        {/* Lock Chat + Clear Chat (available for all chats including Saved Notes) */}
        <div className="pt-1 space-y-2.5">
          {inboxItem && (
            showLockPinSetup ? (
              <form
                onSubmit={handleConfirmLockWithNewPin}
                className="p-3 rounded-xl border border-emerald-500/35 cl-accent-soft space-y-2.5"
              >
                <div className="flex items-center gap-2 text-xs font-semibold cl-text">
                  <Lock className="w-3.5 h-3.5 cl-accent-text" />
                  <span>Set Locked Chats PIN (4–8 digits)</span>
                </div>
                <p className="text-[11px] cl-text-muted">
                  This chat will move into your hidden Locked Chats folder protected by this PIN.
                </p>
                <input
                  type="password"
                  inputMode="numeric"
                  maxLength={8}
                  value={lockPinDraft}
                  onChange={(e) => setLockPinDraft(e.target.value.replace(/\D/g, ''))}
                  placeholder="Enter 4–8 digit PIN"
                  autoFocus
                  className="w-full min-h-[38px] cl-surface border cl-border rounded-lg px-3 text-xs font-mono tracking-widest cl-text focus:outline-none focus:border-emerald-500"
                />
                {lockPinError && (
                  <p className="text-[11px] text-rose-500 dark:text-rose-400">{lockPinError}</p>
                )}
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowLockPinSetup(false)}
                    className="min-h-[32px] px-3 rounded-lg cl-surface border cl-border text-xs cl-text-muted"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={togglingLock || lockPinDraft.length < 4}
                    className="min-h-[32px] px-3.5 rounded-lg cl-accent-bg text-xs font-semibold disabled:opacity-50"
                  >
                    {togglingLock ? 'Locking...' : 'Set PIN & Lock'}
                  </button>
                </div>
              </form>
            ) : (
              <button
                type="button"
                disabled={togglingLock}
                onClick={handleToggleLockChat}
                className="w-full min-h-[42px] px-3.5 rounded-xl border cl-border cl-surface-2 hover:opacity-85 text-xs font-semibold cl-text flex items-center justify-center gap-2 transition-opacity"
              >
                {inboxItem.isLocked ? (
                  <>
                    <LockOpen className="w-4 h-4 cl-accent-text" />
                    <span>{togglingLock ? 'Unlocking...' : 'Unlock Chat'}</span>
                  </>
                ) : (
                  <>
                    <Lock className="w-4 h-4 cl-accent-text" />
                    <span>{togglingLock ? 'Locking...' : 'Lock Chat'}</span>
                  </>
                )}
              </button>
            )
          )}

          {confirmClear ? (
            <div className="p-3 rounded-xl border border-amber-500/35 bg-amber-500/10 space-y-2.5">
              <p className="text-xs font-medium text-amber-700 dark:text-amber-200">
                Clear all messages in this chat for you? Other participants will keep their copy.
              </p>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmClear(false)}
                  className="min-h-[34px] px-3 rounded-lg cl-surface border cl-border text-xs font-medium cl-text"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={clearingChat}
                  onClick={handleClearChat}
                  className="min-h-[34px] px-3.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-xs font-semibold"
                >
                  {clearingChat ? 'Clearing...' : 'Clear Chat'}
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmClear(true)}
              className="w-full min-h-[42px] px-3.5 rounded-xl border cl-border cl-surface-2 hover:opacity-85 text-xs font-semibold cl-text flex items-center justify-center gap-2 transition-opacity"
            >
              <Eraser className="w-4 h-4 cl-text-muted" />
              <span>Clear Chat</span>
            </button>
          )}

          {/* Block Contact / Leave Group / Remove Chat */}
          {!isSelfNotes && (
            <>
              {!isGroup && inboxItem?.peerUid && inboxItem.peerUid !== currentUser.uid && (
                <button
                  type="button"
                  disabled={blockingPeer}
                  onClick={async () => {
                    const targetUid = inboxItem.peerUid;
                    if (!targetUid) return;
                    setBlockingPeer(true);
                    try {
                      if (isBlockedPeer) {
                        await unblockUser(currentUser.uid, targetUid);
                      } else {
                        await blockUser(currentUser.uid, {
                          uid: targetUid,
                          displayName: inboxItem.title || chatMeta?.title || 'Contact',
                          avatarUrl: inboxItem.avatarUrl || '',
                        });
                      }
                    } finally {
                      setBlockingPeer(false);
                    }
                  }}
                  className={`w-full min-h-[42px] px-3.5 rounded-xl border text-xs font-semibold flex items-center justify-center gap-2 transition-colors ${
                    isBlockedPeer
                      ? 'cl-surface-2 cl-border cl-accent-text hover:opacity-85'
                      : 'border-rose-500/30 bg-rose-500/10 hover:bg-rose-500/15 text-rose-600 dark:text-rose-300'
                  }`}
                >
                  <Ban className="w-4 h-4" />
                  <span>
                    {blockingPeer
                      ? 'Updating...'
                      : isBlockedPeer
                        ? `Unblock ${inboxItem.title || 'Contact'}`
                        : `Block ${inboxItem.title || 'Contact'}`}
                  </span>
                </button>
              )}
              {confirmExit ? (
                <div className="p-3 rounded-xl border border-rose-500/35 bg-rose-500/10 space-y-2.5">
                  <p className="text-xs font-medium text-rose-600 dark:text-rose-200">
                    {isGroup
                      ? 'Leave this group and remove it from your chat list?'
                      : 'Remove this conversation from your chat list?'}
                  </p>
                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setConfirmExit(false)}
                      className="min-h-[34px] px-3 rounded-lg cl-surface border cl-border text-xs font-medium cl-text"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={exitingChat}
                      onClick={handleLeaveOrRemoveChat}
                      className="min-h-[34px] px-3.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold"
                    >
                      {exitingChat
                        ? 'Working...'
                        : isGroup
                          ? 'Leave Group'
                          : 'Remove Chat'}
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmExit(true)}
                  className="w-full min-h-[42px] px-3.5 rounded-xl border border-rose-500/30 bg-rose-500/10 hover:bg-rose-500/15 text-xs font-semibold text-rose-600 dark:text-rose-300 flex items-center justify-center gap-2 transition-colors"
                >
                  {isGroup ? <LogOut className="w-4 h-4" /> : <Trash2 className="w-4 h-4" />}
                  <span>{isGroup ? 'Leave Group' : 'Remove from Chats'}</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => setShowReportModal(true)}
                className="w-full min-h-[40px] px-3.5 rounded-xl border border-amber-500/30 bg-amber-500/10 hover:bg-amber-500/15 text-xs font-semibold text-amber-700 dark:text-amber-300 flex items-center justify-center gap-2 transition-colors"
              >
                <Flag className="w-4 h-4" />
                <span>
                  Report {inboxItem?.title || chatMeta?.title || (isGroup ? 'Group' : 'Contact')}
                </span>
              </button>
            </>
          )}
        </div>
      </div>

      {showReportModal && (
        <ReportModal
          reporterUid={currentUser.uid}
          reporterName={currentUser.displayName}
          targetType={isGroup ? 'group' : 'user'}
          targetId={
            isGroup
              ? chatMeta?.chatId || inboxItem?.chatId || ''
              : inboxItem?.peerUid || chatMeta?.chatId || ''
          }
          targetTitle={inboxItem?.title || chatMeta?.title || (isGroup ? 'Group' : 'Contact')}
          onClose={() => setShowReportModal(false)}
        />
      )}

      {/* Media Lightbox Preview Modal */}
      {mediaLightbox && (
        <div
          className="fixed inset-0 z-50 bg-black/90 backdrop-blur-sm flex flex-col items-center justify-center p-4"
          onClick={() => setMediaLightbox(null)}
        >
          <div className="w-full max-w-3xl flex items-center justify-between pb-3 text-slate-200 gap-3">
            <span className="text-sm font-medium truncate">{mediaLightbox.name}</span>
            <div className="flex items-center gap-1.5 shrink-0">
              <a
                href={mediaLightbox.src}
                download={mediaLightbox.name || 'shared-photo.jpg'}
                onClick={(e) => e.stopPropagation()}
                className="min-h-[38px] px-3 flex items-center gap-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-medium"
              >
                <Download className="w-4 h-4" />
                <span>Save</span>
              </a>
              <button
                type="button"
                onClick={() => setMediaLightbox(null)}
                aria-label="Close media preview"
                className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg hover:bg-white/10"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>
          <img
            src={mediaLightbox.src}
            alt={mediaLightbox.name}
            referrerPolicy="no-referrer"
            className="max-h-[82vh] max-w-full rounded-xl object-contain border border-white/10"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}

      {/* Verify Security Code Modal (QR Pattern + 60-Digit Key Matrix) */}
      {showVerifyCodeModal && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setShowVerifyCodeModal(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md cl-surface border cl-border rounded-t-3xl sm:rounded-2xl overflow-hidden shadow-2xl"
          >
            <div className="px-5 py-4 border-b cl-border flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 cl-accent-text" />
                <h3 className="font-display text-sm font-bold cl-text">Verify Security Code</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowVerifyCodeModal(false)}
                aria-label="Close verify modal"
                className="min-h-[36px] min-w-[36px] rounded-lg cl-text-muted hover:cl-text flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] space-y-4 text-center">
              <div className="mx-auto w-44 h-44 p-3 rounded-2xl bg-white border border-black/10 shadow-sm grid grid-cols-11 gap-0.5">
                {Array.from({ length: 121 }).map((_, idx) => {
                  const row = Math.floor(idx / 11);
                  const col = idx % 11;
                  const isCornerFinder =
                    (row < 3 && col < 3) || (row < 3 && col > 7) || (row > 7 && col < 3);
                  const seedStr = safetyBlocks.join('') || '0123456789';
                  const charCode = seedStr.charCodeAt(idx % seedStr.length) || 0;
                  const filled = isCornerFinder || ((charCode + row * 7 + col * 13) % 2 === 0);
                  return (
                    <span
                      key={idx}
                      className={`rounded-[1px] ${filled ? 'bg-[#111B21]' : 'bg-white'}`}
                    />
                  );
                })}
              </div>

              <div className="grid grid-cols-4 gap-2 p-3.5 rounded-xl cl-surface-2 border cl-border font-mono tabular-nums text-xs cl-accent-text">
                {safetyBlocks.map((block, idx) => (
                  <span key={idx}>{block}</span>
                ))}
              </div>

              <p className="text-xs cl-text-muted leading-relaxed">
                Your messages and calls with{' '}
                <span className="font-semibold cl-text">
                  {inboxItem?.title || chatMeta?.title || 'this chat'}
                </span>{' '}
                are secured with end-to-end encryption. Match the 60-digit code above on both
                devices to verify.
              </p>
            </div>
          </div>
        </div>
      )}
    </aside>
  );
}
