import { useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  Ban,
  CircleDot,
  Keyboard,
  Link2,
  Lock,
  Megaphone,
  MessageSquare,
  MessageSquarePlus,
  Moon,
  Phone,
  ShieldCheck,
  Store,
  Sun,
  UserCircle2,
  Users,
  Video,
  Wrench,
  X,
} from 'lucide-react';
import { AdminPanelView } from './components/AdminPanelView';
import { AppLockScreen } from './components/AppLockScreen';
import { AuthGate } from './components/AuthGate';
import { Avatar } from './components/Avatar';
import { BroadcastModal } from './components/BroadcastModal';
import { CallOverlay } from './components/CallOverlay';
import { CallsHistoryView } from './components/CallsHistoryView';
import { ChatInfoDrawer } from './components/ChatInfoDrawer';
import { ChatListPane } from './components/ChatListPane';
import { CommunitiesView } from './components/CommunitiesView';
import { ConversationPane } from './components/ConversationPane';
import { ErrorBoundary } from './components/ErrorBoundary';
import { GlobalSearchModal } from './components/GlobalSearchModal';
import { MonetizationModal, type MonetizationModalTab } from './components/MonetizationModal';
import { NewChatModal } from './components/NewChatModal';
import { OfflineIndicator } from './components/OfflineIndicator';
import { ProfileSettingsView } from './components/ProfileSettingsView';
import { ReportModal } from './components/ReportModal';
import { StatusView } from './components/StatusView';
import {
  checkAdminMembership,
  DEFAULT_PLATFORM_CONFIG,
  subscribeMyUserControl,
  subscribePlatformConfig,
} from './lib/adminService';
import {
  createCallLog,
  createOrGetDirectChat,
  decryptMessageDoc,
  ensureSelfNotesChat,
  fetchCallLinkPreview,
  fetchGroupInvitePreview,
  initializeUserAndKeys,
  joinCallLinkRoom,
  joinGroupViaInviteLink,
  loadChunkedAttachmentDataUrl,
  loadUserPreferences,
  markChatReadReceipt,
  markInboxRead,
  parseCallLinkInput,
  parseGroupInviteInput,
  purgeExpiredMessages,
  saveUserPreferences,
  sendEncryptedMessage,
  unwrapChatRoomKey,
  updateCallLogResult,
  updateCustomChatLists,
  updateOnlineStatus,
} from './lib/chatService';
import { getAppLockConfig, type AppLockConfig } from './lib/appLock';
import { decryptTextString, type IdentityKeyBundle } from './lib/crypto';
import { auth, db, handleFirestoreError, OperationType } from './lib/firebase';
import { showBackgroundNotification, updateAppUnreadBadge } from './lib/notifications';
import { syncDocumentSeo } from './lib/seo';
import {
  applyThemePreferences,
  getStoredAccent,
  getStoredTheme,
  type ThemeMode,
} from './lib/theme';
import {
  DEFAULT_MONETIZATION_CONFIG,
  fetchServerCheckoutSupport,
  getEffectiveMaxAttachmentMb,
  getEffectiveMaxGroupMembers,
  subscribeMonetizationConfig,
  subscribeMyOrders,
  subscribeOrgWorkspaces,
  subscribeUserEntitlement,
  verifyStripeSessionAndRecord,
} from './lib/monetizationService';
import type {
  AdminMember,
  BlockedUser,
  BroadcastList,
  CallLink,
  CallLog,
  CallSession,
  CallSignal,
  Channel,
  ChatMember,
  ChatMeta,
  Community,
  DecryptedMessage,
  DeviceSession,
  DirectoryUser,
  EncryptedMessageDoc,
  EventRsvp,
  GroupInvite,
  InboxItem,
  KeyVault,
  MessageReaction,
  MonetizationConfig,
  MonetizationOrder,
  OrgWorkspace,
  PlatformConfig,
  PollVote,
  RemoteParticipantState,
  StarredMessage,
  StatusPost,
  TypingStatus,
  UserControl,
  UserEntitlement,
  UserPreferences,
} from './lib/types';
import {
  answerOrJoinRtcCall,
  playNotificationChime,
  startOutgoingRtcCall,
  startRingtone,
  stopRingtone,
  updateCallStatus,
  type ActiveRtcHandle,
} from './lib/webrtc';

type NavTab = 'chats' | 'updates' | 'communities' | 'calls' | 'profile' | 'admin';

function MessengerApp() {
  const [authReady, setAuthReady] = useState(false);
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [myKeys, setMyKeys] = useState<IdentityKeyBundle | null>(null);
  const [pendingVault, setPendingVault] = useState<KeyVault | null>(null);
  const [currentDirectoryUser, setCurrentDirectoryUser] = useState<DirectoryUser | null>(null);
  const [themeMode, setThemeMode] = useState<ThemeMode>(() => getStoredTheme());

  const [navTab, setNavTab] = useState<NavTab>('chats');
  const [adminMember, setAdminMember] = useState<AdminMember | null>(null);
  const [platformConfig, setPlatformConfig] = useState<PlatformConfig>(DEFAULT_PLATFORM_CONFIG);
  const [monetizationConfig, setMonetizationConfig] = useState<MonetizationConfig>(
    DEFAULT_MONETIZATION_CONFIG,
  );
  const [myEntitlement, setMyEntitlement] = useState<UserEntitlement | null>(null);
  const [peerEntitlement, setPeerEntitlement] = useState<UserEntitlement | null>(null);
  const [myOrders, setMyOrders] = useState<MonetizationOrder[]>([]);
  const [orgWorkspaces, setOrgWorkspaces] = useState<OrgWorkspace[]>([]);
  const [stripeConfigured, setStripeConfigured] = useState(false);
  const [monetizationModalTab, setMonetizationModalTab] = useState<MonetizationModalTab | null>(
    null,
  );
  const [monetizationBusinessSubTab, setMonetizationBusinessSubTab] = useState<
    'profile' | 'catalog' | 'automation' | 'crm'
  >('profile');
  const [openPaymentModalTick, setOpenPaymentModalTick] = useState(0);
  const [paymentPrefill, setPaymentPrefill] = useState<{
    title: string;
    amountUsd: number;
    kind: 'invoice' | 'booking' | 'product_order' | 'paid_call';
    note?: string;
  } | null>(null);
  const [myUserControl, setMyUserControl] = useState<UserControl | null>(null);
  const [dismissedAnnouncementKey, setDismissedAnnouncementKey] = useState('');
  const [supportReportOpen, setSupportReportOpen] = useState(false);
  const [adminNoticeToast, setAdminNoticeToast] = useState('');
  const [foregroundToast, setForegroundToast] = useState<{
    chatId: string;
    title: string;
    body: string;
    avatarUrl?: string;
    isGroup?: boolean;
  } | null>(null);
  const foregroundToastTimerRef = useRef<number | null>(null);

  const [inbox, setInbox] = useState<InboxItem[]>([]);
  const [decryptedPreviews, setDecryptedPreviews] = useState<Record<string, string>>({});
  const [devices, setDevices] = useState<DeviceSession[]>([]);
  const [callSignals, setCallSignals] = useState<CallSignal[]>([]);
  const [callLogs, setCallLogs] = useState<CallLog[]>([]);
  const [blockedUsers, setBlockedUsers] = useState<BlockedUser[]>([]);
  const [broadcasts, setBroadcasts] = useState<BroadcastList[]>([]);
  const [statuses, setStatuses] = useState<StatusPost[]>([]);
  const [channels, setChannels] = useState<Channel[]>([]);
  const [communities, setCommunities] = useState<Community[]>([]);
  const [directoryUsers, setDirectoryUsers] = useState<DirectoryUser[]>([]);
  const [starredIds, setStarredIds] = useState<Record<string, boolean>>({});
  const [userPrefs, setUserPrefs] = useState<UserPreferences>({
    readReceipts: true,
    showOnlineStatus: true,
    defaultDisappearingSeconds: 0,
    customLists: [],
  });
  const [readReceipts, setReadReceipts] = useState(true);
  const [showOnlineStatus, setShowOnlineStatus] = useState(true);
  const [defaultDisappearingSeconds, setDefaultDisappearingSeconds] = useState(0);
  const [customLists, setCustomLists] = useState<string[]>([]);
  const [callsSeenAtMs, setCallsSeenAtMs] = useState<number>(() => {
    try {
      return Number(localStorage.getItem('cl_calls_seen_at') || '0') || 0;
    } catch {
      return 0;
    }
  });
  const [onlineStatusByUid, setOnlineStatusByUid] = useState<Record<string, boolean>>({});
  const [lastSeenByUid, setLastSeenByUid] = useState<Record<string, number>>({});

  const [activeChatId, setActiveChatId] = useState<string | null>(null);
  const [activeChatMeta, setActiveChatMeta] = useState<ChatMeta | null>(null);
  const [activeMembers, setActiveMembers] = useState<ChatMember[]>([]);
  const [activeRoomKey, setActiveRoomKey] = useState<CryptoKey | null>(null);
  const [rawMessages, setRawMessages] = useState<EncryptedMessageDoc[]>([]);
  const [messages, setMessages] = useState<DecryptedMessage[]>([]);
  const [reactions, setReactions] = useState<MessageReaction[]>([]);
  const [pollVotes, setPollVotes] = useState<PollVote[]>([]);
  const [eventRsvps, setEventRsvps] = useState<EventRsvp[]>([]);
  const [typingUsers, setTypingUsers] = useState<TypingStatus[]>([]);
  const [activeChatOngoingCall, setActiveChatOngoingCall] = useState<CallSession | null>(null);

  const [showInfoDrawer, setShowInfoDrawer] = useState(false);
  const [newChatModal, setNewChatModal] = useState<'direct' | 'group' | null>(null);
  const [showBroadcastModal, setShowBroadcastModal] = useState(false);
  const [showGlobalSearch, setShowGlobalSearch] = useState(false);
  const [showShortcutsModal, setShowShortcutsModal] = useState(false);
  const [globalSearchQuery, setGlobalSearchQuery] = useState('');
  const [focusMessageId, setFocusMessageId] = useState<string | null>(null);
  const [externalReplyTo, setExternalReplyTo] = useState<DecryptedMessage | null>(null);

  const showAdminNotice = (msg: string) => {
    setAdminNoticeToast(msg);
    window.setTimeout(() => {
      setAdminNoticeToast((prev) => (prev === msg ? '' : prev));
    }, 3600);
  };

  // URL-launched E2EE Group Invite Join modal state
  const [pendingInviteCreds, setPendingInviteCreds] = useState<{
    inviteCode: string;
    privateKeyD: string;
  } | null>(() =>
    typeof window !== 'undefined' ? parseGroupInviteInput(window.location.href) : null,
  );
  const [pendingInvitePreview, setPendingInvitePreview] = useState<GroupInvite | null>(null);
  const [pendingInviteError, setPendingInviteError] = useState('');
  const [loadingInvitePreview, setLoadingInvitePreview] = useState(false);
  const [joiningInvite, setJoiningInvite] = useState(false);

  // URL-launched Shareable Call Link Join modal state
  const [pendingCallLinkId, setPendingCallLinkId] = useState<string | null>(() =>
    typeof window !== 'undefined' ? parseCallLinkInput(window.location.href) : null,
  );
  const [pendingCallLinkPreview, setPendingCallLinkPreview] = useState<CallLink | null>(null);
  const [pendingCallLinkError, setPendingCallLinkError] = useState('');
  const [loadingCallLinkPreview, setLoadingCallLinkPreview] = useState(false);
  const [joiningCallLink, setJoiningCallLink] = useState(false);

  // Privacy Screen Lock state
  const [appLockCfg, setAppLockCfg] = useState<AppLockConfig>(() => getAppLockConfig());
  const [isAppLocked, setIsAppLocked] = useState<boolean>(() => getAppLockConfig().enabled);

  useEffect(() => {
    if ((pendingInviteCreds || pendingCallLinkId) && typeof window !== 'undefined') {
      window.history.replaceState({}, '', window.location.pathname);
    }
  }, []);

  useEffect(() => {
    const onHashChange = () => {
      const linkCode = parseCallLinkInput(window.location.href);
      if (linkCode) {
        setPendingCallLinkId(linkCode);
        window.history.replaceState({}, '', window.location.pathname);
      }
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  useEffect(() => {
    const syncAppLock = (ev: Event) => {
      const detail = (ev as CustomEvent<AppLockConfig>).detail || getAppLockConfig();
      setAppLockCfg(detail);
      if (!detail.enabled) {
        setIsAppLocked(false);
      }
    };
    window.addEventListener('cipherline-applock-change', syncAppLock);
    return () => window.removeEventListener('cipherline-applock-change', syncAppLock);
  }, []);

  useEffect(() => {
    if (!appLockCfg.enabled || isAppLocked || !authUser || !myKeys) return;

    const onVisibility = () => {
      if (appLockCfg.autoLockMs === -1 && document.visibilityState === 'hidden') {
        setIsAppLocked(true);
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    let timer: number | null = null;
    const resetIdleTimer = () => {
      if (appLockCfg.autoLockMs <= 0) return;
      if (timer !== null) window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        setIsAppLocked(true);
      }, appLockCfg.autoLockMs);
    };

    if (appLockCfg.autoLockMs > 0) {
      resetIdleTimer();
      window.addEventListener('pointerdown', resetIdleTimer, { passive: true });
      window.addEventListener('keydown', resetIdleTimer);
    }

    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      if (timer !== null) window.clearTimeout(timer);
      window.removeEventListener('pointerdown', resetIdleTimer);
      window.removeEventListener('keydown', resetIdleTimer);
    };
  }, [appLockCfg, isAppLocked, authUser, myKeys]);

  useEffect(() => {
    const syncTheme = (ev: Event) => {
      const detail = (ev as CustomEvent<{ mode: ThemeMode }>).detail;
      if (detail?.mode) setThemeMode(detail.mode);
    };
    window.addEventListener('cipherline-theme-change', syncTheme);
    return () => window.removeEventListener('cipherline-theme-change', syncTheme);
  }, []);

  // Global Ctrl+K / Cmd+K Quick Switcher & '?' Keyboard Shortcuts Modal
  useEffect(() => {
    if (!authUser || !myKeys || !currentDirectoryUser || isAppLocked) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setGlobalSearchQuery('');
        setShowGlobalSearch((prev) => !prev);
        return;
      }
      if (e.key === 'Escape' && showShortcutsModal) {
        setShowShortcutsModal(false);
        return;
      }
      const target = e.target as HTMLElement | null;
      const isEditable =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);
      if (!isEditable && !e.ctrlKey && !e.metaKey && !e.altKey && e.key === '?') {
        e.preventDefault();
        setShowShortcutsModal((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [authUser, myKeys, currentDirectoryUser, isAppLocked, showShortcutsModal]);

  const toggleQuickTheme = () => {
    const next: ThemeMode = themeMode === 'dark' ? 'light' : 'dark';
    setThemeMode(next);
    applyThemePreferences(next, getStoredAccent());
  };

  // Room keys and decryption caches across chats for instant rendering & preview decryption
  const roomKeyCacheRef = useRef<Record<string, CryptoKey>>({});
  const decryptedMsgCacheRef = useRef<Record<string, DecryptedMessage>>({});
  const decryptedPreviewCacheRef = useRef<Record<string, string>>({});
  const prevUnreadMapRef = useRef<Record<string, number>>({});
  const activeChatIdRef = useRef<string | null>(null);
  useEffect(() => {
    activeChatIdRef.current = activeChatId;
  }, [activeChatId]);

  useEffect(() => {
    const onOpenChat = (ev: Event) => {
      const targetChatId = (ev as CustomEvent<string>).detail;
      if (!targetChatId) return;
      setNavTab('chats');
      setActiveChatId(targetChatId);
      setShowInfoDrawer(false);
      setForegroundToast(null);
    };
    window.addEventListener('cipherline-open-chat', onOpenChat);
    return () => window.removeEventListener('cipherline-open-chat', onOpenChat);
  }, []);

  const triggerForegroundToast = (toast: {
    chatId: string;
    title: string;
    body: string;
    avatarUrl?: string;
    isGroup?: boolean;
  }) => {
    if (foregroundToastTimerRef.current !== null) {
      window.clearTimeout(foregroundToastTimerRef.current);
    }
    setForegroundToast(toast);
    foregroundToastTimerRef.current = window.setTimeout(() => {
      setForegroundToast(null);
    }, 4500);
  };

  // Active WebRTC Call state (1-to-1 and N-way Group Mesh)
  const callConnectedAtRef = useRef<number | null>(null);
  const callLoggedEndRef = useRef<string | null>(null);
  const [activeCall, setActiveCall] = useState<{
    handle: ActiveRtcHandle;
    myName: string;
    myAvatar: string;
    peerName: string;
    peerAvatar: string;
    peerUids: string[];
    isGroup: boolean;
    callType: 'voice' | 'video';
    status: CallSession['status'];
    isOutgoing?: boolean;
    fallbackNotice: string | null;
    remotePeers: RemoteParticipantState[];
  } | null>(null);

  // 1. Auth & E2EE Key Setup Gate
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      setAuthUser(user);
      setMyKeys(null);
      setPendingVault(null);
      setCurrentDirectoryUser(null);
      setAdminMember(null);
      setMyUserControl(null);
      setActiveChatId(null);
      setInbox([]);
      roomKeyCacheRef.current = {};
      decryptedMsgCacheRef.current = {};
      decryptedPreviewCacheRef.current = {};

      if (!user) {
        setNavTab('chats');
        setAuthReady(true);
        return;
      }

      checkAdminMembership(user)
        .then((adm) => {
          setAdminMember(adm);
        })
        .catch(() => {});

      try {
        const res = await initializeUserAndKeys(user);
        if (res.status === 'needs_passphrase') {
          setPendingVault(res.vault);
        } else {
          setMyKeys(res.keys);
          await ensureSelfNotesChat(user, res.keys);
        }
      } catch (err) {
        console.error('Key setup error:', err);
      } finally {
        setAuthReady(true);
      }
    });
    return unsub;
  }, []);

  // Subscribe to global platformConfig, monetizationConfig & current user moderation/entitlement state
  useEffect(() => {
    const unsubConfig = subscribePlatformConfig(setPlatformConfig);
    const unsubMonetization = subscribeMonetizationConfig(setMonetizationConfig);
    fetchServerCheckoutSupport()
      .then((res) => setStripeConfigured(res.stripeConfigured))
      .catch(() => {});

    if (!authUser) {
      setMyUserControl(null);
      setMyEntitlement(null);
      setMyOrders([]);
      setOrgWorkspaces([]);
      return () => {
        unsubConfig();
        unsubMonetization();
      };
    }
    const unsubControl = subscribeMyUserControl(authUser.uid, setMyUserControl);
    const unsubEntitlement = subscribeUserEntitlement(authUser.uid, setMyEntitlement);
    const unsubOrders = subscribeMyOrders(authUser.uid, setMyOrders);
    const unsubOrgs = subscribeOrgWorkspaces(authUser.uid, setOrgWorkspaces);
    return () => {
      unsubConfig();
      unsubMonetization();
      unsubControl();
      unsubEntitlement();
      unsubOrders();
      unsubOrgs();
    };
  }, [authUser]);

  // Verify Stripe Checkout return URL params when present
  useEffect(() => {
    if (!authUser || !currentDirectoryUser) return;
    const params = new URLSearchParams(window.location.search);
    const checkoutOrder = params.get('checkout_order');
    const checkoutSessionId = params.get('checkout_session_id');
    if (!checkoutOrder && !checkoutSessionId) return;

    params.delete('checkout_order');
    params.delete('checkout_session_id');
    const cleanSearch = params.toString();
    window.history.replaceState(
      {},
      '',
      `${window.location.pathname}${cleanSearch ? `?${cleanSearch}` : ''}${window.location.hash}`,
    );

    if (checkoutOrder && checkoutSessionId) {
      verifyStripeSessionAndRecord({
        orderId: checkoutOrder,
        sessionId: checkoutSessionId,
        isAdmin: Boolean(adminMember),
        actorUid: authUser.uid,
        actorName: currentDirectoryUser.displayName,
      })
        .then((res) => {
          showAdminNotice(
            res.activated
              ? 'Stripe checkout verified and activated!'
              : res.paid
                ? 'Stripe payment received! Your order is recorded and activating shortly.'
                : 'Stripe payment confirmation pending.',
          );
          setMonetizationModalTab('plans');
        })
        .catch(() => {});
    } else if (params.get('checkout_cancelled') === '1') {
      showAdminNotice('Card checkout was cancelled.');
    }
  }, [authUser, currentDirectoryUser, adminMember]);

  // Presence lifecycle wired to showOnlineStatus privacy setting
  useEffect(() => {
    if (!authUser || !myKeys) return;
    updateOnlineStatus(authUser.uid, showOnlineStatus && document.visibilityState === 'visible');
    const onVisibility = () => {
      updateOnlineStatus(
        authUser.uid,
        showOnlineStatus && document.visibilityState === 'visible',
      );
    };
    const onUnload = () => {
      updateOnlineStatus(authUser.uid, false);
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('beforeunload', onUnload);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('beforeunload', onUnload);
    };
  }, [authUser, myKeys, showOnlineStatus]);

  // 2. Subscribe to own directory profile, inbox, devices, and call signals
  useEffect(() => {
    if (!authReady || !authUser || !myKeys) return;
    const uid = authUser.uid;

    const unsubDir = onSnapshot(
      doc(db, 'userDirectory', uid),
      (snap) => {
        if (snap.exists()) setCurrentDirectoryUser(snap.data() as DirectoryUser);
      },
      (err) => handleFirestoreError(err, OperationType.GET, `userDirectory/${uid}`),
    );

    const unsubInbox = onSnapshot(
      query(
        collection(db, 'users', uid, 'inbox'),
        where('ownerId', '==', uid),
        limit(50),
      ),
      async (snap) => {
        const items = snap.docs.map((d) => d.data() as InboxItem);
        setInbox(items);

        const soundOk = localStorage.getItem('cl_sound_enabled') !== 'false';
        let shouldChime = false;
        let totalUnreadCount = 0;
        const nextUnread: Record<string, number> = {};
        const newlyUnreadChats: InboxItem[] = [];
        for (const item of items) {
          const count = item.unreadCount || 0;
          if (!item.isLocked) {
            totalUnreadCount += count;
          }
          nextUnread[item.chatId] = count;
          const prevCount = prevUnreadMapRef.current[item.chatId];
          const isNewUnread = prevCount !== undefined && count > prevCount;
          if (
            soundOk &&
            !item.isMuted &&
            !item.isLocked &&
            isNewUnread &&
            item.chatId !== activeChatIdRef.current
          ) {
            shouldChime = true;
          }
          if (!item.isMuted && !item.isLocked && isNewUnread && item.chatId !== activeChatIdRef.current) {
            newlyUnreadChats.push(item);
          }
        }
        prevUnreadMapRef.current = nextUnread;
        updateAppUnreadBadge(totalUnreadCount);
        if (shouldChime) playNotificationChime();

        // Decrypt previews in parallel using cached or fetched room key + plaintext cache
        const decryptedMapForBatch: Record<string, string> = {};
        await Promise.all(
          items.map(async (item) => {
            if (!item.lastMessageCiphertext || !item.lastMessageIv) {
              const emptyLabel = item.clearedAtMs ? 'Chat cleared' : '';
              decryptedMapForBatch[item.chatId] = emptyLabel;
              return;
            }
            const cacheKey = `${item.chatId}:${item.lastMessageCiphertext}:${item.lastMessageIv}`;
            const cachedPlain = decryptedPreviewCacheRef.current[cacheKey];
            if (cachedPlain !== undefined) {
              decryptedMapForBatch[item.chatId] = cachedPlain;
              return;
            }
            try {
              let rk = roomKeyCacheRef.current[item.chatId];
              if (!rk) {
                const memberSnap = await getDocs(
                  query(
                    collection(db, 'chats', item.chatId, 'members'),
                    where('uid', '==', uid),
                    limit(1),
                  ),
                );
                if (!memberSnap.empty) {
                  rk = await unwrapChatRoomKey(memberSnap.docs[0].data() as ChatMember, myKeys);
                  roomKeyCacheRef.current[item.chatId] = rk;
                }
              }
              if (rk) {
                const plain = await decryptTextString(
                  rk,
                  item.lastMessageCiphertext,
                  item.lastMessageIv,
                );
                decryptedPreviewCacheRef.current[cacheKey] = plain;
                decryptedMapForBatch[item.chatId] = plain;
              }
            } catch {
              // Keep encrypted fallback preview
            }
          }),
        );
        if (Object.keys(decryptedMapForBatch).length > 0) {
          setDecryptedPreviews((prev) => {
            let changed = false;
            const next = { ...prev };
            for (const [cid, val] of Object.entries(decryptedMapForBatch)) {
              if (next[cid] !== val) {
                next[cid] = val;
                changed = true;
              }
            }
            return changed ? next : prev;
          });
        }

        if (newlyUnreadChats.length > 0) {
          const latestItem = newlyUnreadChats[0];
          const plainBody =
            decryptedMapForBatch[latestItem.chatId] ||
            (latestItem.type === 'group' ? 'New encrypted group message' : 'New encrypted message');
          if (document.hidden) {
            showBackgroundNotification(
              latestItem.title || 'New message on CipherLine',
              plainBody,
              `cipherline-msg-${latestItem.chatId}`,
              false,
              { chatId: latestItem.chatId, vibrate: true },
            );
          } else {
            triggerForegroundToast({
              chatId: latestItem.chatId,
              title: latestItem.title || 'New message',
              body: plainBody,
              avatarUrl: latestItem.avatarUrl,
              isGroup: latestItem.type === 'group',
            });
          }
        }
      },
      (err) => handleFirestoreError(err, OperationType.LIST, `users/${uid}/inbox`),
    );

    const unsubDevices = onSnapshot(
      query(
        collection(db, 'users', uid, 'devices'),
        where('ownerId', '==', uid),
        limit(20),
      ),
      (snap) => {
        setDevices(snap.docs.map((d) => d.data() as DeviceSession));
      },
      (err) => handleFirestoreError(err, OperationType.LIST, `users/${uid}/devices`),
    );

    const unsubCalls = onSnapshot(
      query(
        collection(db, 'users', uid, 'callSignals'),
        where('calleeId', '==', uid),
        limit(20),
      ),
      (snap) => {
        const sorted = snap.docs
          .map((d) => d.data() as CallSignal)
          .sort((a, b) => (b.createdAt?.toMillis() ?? 0) - (a.createdAt?.toMillis() ?? 0));
        setCallSignals(sorted);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, `users/${uid}/callSignals`),
    );

    const unsubStatuses = onSnapshot(
      query(collection(db, 'statuses'), where('expiresAtMs', '>', 0), limit(60)),
      (snap) => {
        setStatuses(snap.docs.map((d) => d.data() as StatusPost));
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'statuses'),
    );

    const unsubChannels = onSnapshot(
      query(
        collection(db, 'channels'),
        where('followerCount', '>=', 0),
        limit(50),
      ),
      (snap) => {
        const list = snap.docs
          .map((d) => d.data() as Channel)
          .sort((a, b) => (b.followerCount || 0) - (a.followerCount || 0));
        setChannels(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'channels'),
    );

    const unsubCommunities = onSnapshot(
      query(
        collection(db, 'communities'),
        where('memberUids', 'array-contains', uid),
        limit(50),
      ),
      (snap) => {
        const list = snap.docs
          .map((d) => d.data() as Community)
          .sort((a, b) => (b.updatedAt?.toMillis() ?? 0) - (a.updatedAt?.toMillis() ?? 0));
        setCommunities(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'communities'),
    );

    const unsubStarred = onSnapshot(
      query(
        collection(db, 'users', uid, 'starred'),
        where('ownerId', '==', uid),
        limit(50),
      ),
      (snap) => {
        const map: Record<string, boolean> = {};
        snap.docs.forEach((d) => {
          const item = d.data() as StarredMessage;
          map[item.messageId] = true;
        });
        setStarredIds(map);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, `users/${uid}/starred`),
    );

    const unsubBlocked = onSnapshot(
      query(
        collection(db, 'users', uid, 'blocked'),
        where('ownerId', '==', uid),
        limit(50),
      ),
      (snap) => {
        setBlockedUsers(snap.docs.map((d) => d.data() as BlockedUser));
      },
      (err) => handleFirestoreError(err, OperationType.LIST, `users/${uid}/blocked`),
    );

    const unsubCallLogs = onSnapshot(
      query(
        collection(db, 'users', uid, 'callLogs'),
        where('ownerId', '==', uid),
        limit(50),
      ),
      (snap) => {
        const sorted = snap.docs
          .map((d) => d.data() as CallLog)
          .sort((a, b) => (b.createdAt?.toMillis() ?? 0) - (a.createdAt?.toMillis() ?? 0));
        setCallLogs(sorted);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, `users/${uid}/callLogs`),
    );

    loadUserPreferences(uid)
      .then((prefs) => {
        setUserPrefs(prefs);
        setReadReceipts(prefs.readReceipts);
        setShowOnlineStatus(prefs.showOnlineStatus ?? true);
        setDefaultDisappearingSeconds(prefs.defaultDisappearingSeconds || 0);
        setCustomLists(prefs.customLists || []);
      })
      .catch(() => {});

    const unsubPrefs = onSnapshot(
      doc(db, 'users', uid, 'private', 'preferences'),
      (snap) => {
        if (snap.exists()) {
          const prefs = snap.data() as UserPreferences;
          setUserPrefs(prefs);
          setReadReceipts(prefs.readReceipts);
          setShowOnlineStatus(prefs.showOnlineStatus ?? true);
          setDefaultDisappearingSeconds(prefs.defaultDisappearingSeconds || 0);
          setCustomLists(prefs.customLists || []);
        }
      },
      () => {},
    );

    const unsubBroadcasts = onSnapshot(
      query(
        collection(db, 'users', uid, 'broadcasts'),
        where('ownerId', '==', uid),
        limit(30),
      ),
      (snap) => {
        const sorted = snap.docs
          .map((d) => d.data() as BroadcastList)
          .sort((a, b) => (b.lastBroadcastAtMs || 0) - (a.lastBroadcastAtMs || 0));
        setBroadcasts(sorted);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, `users/${uid}/broadcasts`),
    );

    return () => {
      unsubDir();
      unsubInbox();
      unsubDevices();
      unsubCalls();
      unsubStatuses();
      unsubChannels();
      unsubCommunities();
      unsubStarred();
      unsubBlocked();
      unsubCallLogs();
      unsubPrefs();
      unsubBroadcasts();
    };
  }, [authReady, authUser, myKeys]);

  // Load Group Invite preview when signed in with an invite link
  useEffect(() => {
    if (!authUser || !myKeys || !currentDirectoryUser || !pendingInviteCreds) return;
    let active = true;
    setLoadingInvitePreview(true);
    setPendingInviteError('');
    setPendingInvitePreview(null);
    fetchGroupInvitePreview(pendingInviteCreds.inviteCode)
      .then((preview) => {
        if (!active) return;
        if (!preview) {
          setPendingInviteError('This group invite link could not be found or has expired.');
          return;
        }
        if (preview.revoked) {
          setPendingInviteError('This group invite link was revoked by a group admin.');
          return;
        }
        setPendingInvitePreview(preview);
      })
      .catch((err) => {
        if (active) {
          setPendingInviteError(
            err instanceof Error ? err.message : 'Unable to load group invite details.',
          );
        }
      })
      .finally(() => {
        if (active) setLoadingInvitePreview(false);
      });
    return () => {
      active = false;
    };
  }, [authUser, myKeys, currentDirectoryUser, pendingInviteCreds]);

  // Load Shareable Call Link preview when launched with #callLink=...
  useEffect(() => {
    if (!authUser || !myKeys || !currentDirectoryUser || !pendingCallLinkId) return;
    let active = true;
    setLoadingCallLinkPreview(true);
    setPendingCallLinkError('');
    setPendingCallLinkPreview(null);
    fetchCallLinkPreview(pendingCallLinkId)
      .then((preview) => {
        if (!active) return;
        if (!preview) {
          setPendingCallLinkError('This call link could not be found or has expired.');
          return;
        }
        if (preview.revoked) {
          setPendingCallLinkError('This call link was revoked by the host.');
          return;
        }
        setPendingCallLinkPreview(preview);
      })
      .catch((err) => {
        if (active) {
          setPendingCallLinkError(
            err instanceof Error ? err.message : 'Unable to load call link.',
          );
        }
      })
      .finally(() => {
        if (active) setLoadingCallLinkPreview(false);
      });
    return () => {
      active = false;
    };
  }, [authUser, myKeys, currentDirectoryUser, pendingCallLinkId]);

  // Refresh discoverable user directory & online/last-seen status
  useEffect(() => {
    if (!authUser || !myKeys) return;

    const unsub = onSnapshot(
      query(collection(db, 'userDirectory'), where('discoverable', '==', true), limit(50)),
      (snap) => {
        const onlineMap: Record<string, boolean> = {};
        const seenMap: Record<string, number> = {};
        const users: DirectoryUser[] = [];
        snap.docs.forEach((d) => {
          const data = d.data() as DirectoryUser;
          users.push(data);
          onlineMap[data.uid] = data.isOnline;
          if (data.lastSeen) {
            seenMap[data.uid] = data.lastSeen.toMillis();
          }
        });
        setDirectoryUsers(users);
        setOnlineStatusByUid(onlineMap);
        setLastSeenByUid(seenMap);
      },
      () => {},
    );
    return unsub;
  }, [authUser, myKeys]);

  useEffect(() => {
    if (!authUser || !myKeys || !currentDirectoryUser) return;
    const labels: Record<NavTab, string> = {
      chats: 'Chats',
      updates: 'Updates & Channels',
      communities: 'Communities',
      calls: 'Calls',
      profile: 'Settings',
      admin: 'Admin',
    };
    syncDocumentSeo({
      title: `${labels[navTab]} · CipherLine — Encrypted Messaging, HD Video Calls & Channels`,
      description:
        'Send end-to-end encrypted messages, studio voice notes, HD video calls, broadcast channels, and in-chat payments across desktop and mobile with CipherLine.',
    });
  }, [navTab, authUser, myKeys, currentDirectoryUser]);

  useEffect(() => {
    if (navTab === 'calls') {
      const now = Date.now();
      setCallsSeenAtMs(now);
      try {
        localStorage.setItem('cl_calls_seen_at', String(now));
      } catch {
        // ignore
      }
    }
  }, [navTab]);

  // 3. Active Chat Subscriptions
  useEffect(() => {
    if (!authReady || !authUser || !myKeys || !activeChatId) {
      setActiveChatMeta(null);
      setActiveMembers([]);
      setActiveRoomKey(null);
      setRawMessages([]);
      setMessages([]);
      setReactions([]);
      setPollVotes([]);
      setEventRsvps([]);
      setTypingUsers([]);
      setActiveChatOngoingCall(null);
      return;
    }

    // Reuse cached room key immediately for zero-latency chat switching
    setActiveRoomKey(roomKeyCacheRef.current[activeChatId] || null);
    setRawMessages([]);
    setMessages([]);
    markInboxRead(authUser.uid, activeChatId);

    const unsubMeta = onSnapshot(
      doc(db, 'chats', activeChatId),
      (snap) => {
        if (snap.exists()) setActiveChatMeta(snap.data() as ChatMeta);
      },
      (err) => handleFirestoreError(err, OperationType.GET, `chats/${activeChatId}`),
    );

    const unsubMembers = onSnapshot(
      query(collection(db, 'chats', activeChatId, 'members'), limit(50)),
      async (snap) => {
        const list = snap.docs.map((d) => d.data() as ChatMember);
        setActiveMembers(list);
        const me = list.find((m) => m.uid === authUser.uid);
        if (me) {
          try {
            const rk = await unwrapChatRoomKey(me, myKeys);
            roomKeyCacheRef.current[activeChatId] = rk;
            setActiveRoomKey(rk);
          } catch (e) {
            console.error('Failed to unwrap room key:', e);
          }
        }
      },
      (err) => handleFirestoreError(err, OperationType.LIST, `chats/${activeChatId}/members`),
    );

    const unsubMsgs = onSnapshot(
      query(
        collection(db, 'chats', activeChatId, 'messages'),
        orderBy('createdAt', 'desc'),
        limit(120),
      ),
      (snap) => {
        const docs = snap.docs.map((d) => d.data() as EncryptedMessageDoc).reverse();
        setRawMessages(docs);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, `chats/${activeChatId}/messages`),
    );

    const unsubReactions = onSnapshot(
      query(collection(db, 'chats', activeChatId, 'reactions'), limit(200)),
      (snap) => {
        setReactions(snap.docs.map((d) => d.data() as MessageReaction));
      },
      (err) => handleFirestoreError(err, OperationType.LIST, `chats/${activeChatId}/reactions`),
    );

    const unsubPollVotes = onSnapshot(
      query(collection(db, 'chats', activeChatId, 'pollVotes'), limit(200)),
      (snap) => {
        setPollVotes(snap.docs.map((d) => d.data() as PollVote));
      },
      (err) => handleFirestoreError(err, OperationType.LIST, `chats/${activeChatId}/pollVotes`),
    );

    const unsubTyping = onSnapshot(
      query(collection(db, 'chats', activeChatId, 'typing'), limit(20)),
      (snap) => {
        setTypingUsers(snap.docs.map((d) => d.data() as TypingStatus));
      },
      () => {},
    );

    const unsubOngoingCalls = onSnapshot(
      query(
        collection(db, 'chats', activeChatId, 'calls'),
        where('status', 'in', ['ringing', 'active']),
        limit(3),
      ),
      (snap) => {
        const recent = snap.docs
          .map((d) => d.data() as CallSession)
          .sort((a, b) => (b.createdAt?.toMillis() ?? 0) - (a.createdAt?.toMillis() ?? 0));
        // Ignore stale calls older than 2 hours
        const fresh = recent.find((c) => {
          const ageMs = Date.now() - (c.updatedAt?.toMillis() ?? c.createdAt?.toMillis() ?? Date.now());
          return ageMs < 2 * 3600 * 1000;
        });
        setActiveChatOngoingCall(fresh || null);
      },
      () => {},
    );

    const unsubEventRsvps = onSnapshot(
      query(collection(db, 'chats', activeChatId, 'eventRsvps'), limit(200)),
      (snap) => {
        setEventRsvps(snap.docs.map((d) => d.data() as EventRsvp));
      },
      (err) => handleFirestoreError(err, OperationType.LIST, `chats/${activeChatId}/eventRsvps`),
    );

    return () => {
      unsubMeta();
      unsubMembers();
      unsubMsgs();
      unsubReactions();
      unsubPollVotes();
      unsubTyping();
      unsubOngoingCalls();
      unsubEventRsvps();
    };
  }, [authReady, authUser, myKeys, activeChatId]);

  // Decrypt active chat messages whenever rawMessages or activeRoomKey updates (using cache for 0ms hits)
  useEffect(() => {
    let cancelled = false;
    if (!activeRoomKey || rawMessages.length === 0) {
      if (rawMessages.length === 0) setMessages([]);
      return;
    }

    Promise.all(
      rawMessages.map(async (m) => {
        const tsKey = m.createdAt ? m.createdAt.toMillis() : 'pending';
        const openedKey = Array.isArray(m.viewOnceOpenedBy) ? m.viewOnceOpenedBy.join(',') : '';
        const cacheKey = `${m.messageId}:${m.ciphertext}:${m.isDeleted ? 1 : 0}:${openedKey}:${tsKey}`;
        const cached = decryptedMsgCacheRef.current[cacheKey];
        if (cached) return cached;
        const decrypted = await decryptMessageDoc(m, activeRoomKey);
        if (!decrypted.decryptionError && m.createdAt) {
          decryptedMsgCacheRef.current[cacheKey] = decrypted;
        }
        return decrypted;
      }),
    ).then((decrypted) => {
      if (cancelled) return;
      const now = Date.now();
      const expired = decrypted.filter((m) => m.expiresAtMs > 0 && m.expiresAtMs <= now);
      if (expired.length > 0 && activeChatId) {
        purgeExpiredMessages(activeChatId, expired);
      }
      setMessages(decrypted);
    });

    return () => {
      cancelled = true;
    };
  }, [rawMessages, activeRoomKey, activeChatId]);

  // Publish real read receipt timestamp when viewing an active chat with incoming messages
  useEffect(() => {
    if (!authUser || !activeChatId || !readReceipts || isAppLocked) return;
    const myMember = activeMembers.find((m) => m.uid === authUser.uid);
    if (!myMember) return;
    const incomingMsgs = messages.filter((m) => m.senderId !== authUser.uid && !m.isDeleted);
    const latestIncomingMs = incomingMsgs.reduce(
      (max, m) => (m.createdAtMs > max ? m.createdAtMs : max),
      0,
    );
    const latestTargetMs = Math.max(latestIncomingMs, Date.now());
    if (latestIncomingMs > (myMember.lastReadAtMs || 0)) {
      markChatReadReceipt(activeChatId, authUser.uid, latestTargetMs);
      markInboxRead(authUser.uid, activeChatId);
    }
  }, [authUser, activeChatId, readReceipts, isAppLocked, messages, activeMembers]);

  const blockedUidSet = useMemo(
    () => new Set(blockedUsers.map((b) => b.blockedUid)),
    [blockedUsers],
  );

  const knownContactUids = useMemo(
    () => new Set(inbox.map((i) => i.peerUid).filter(Boolean)),
    [inbox],
  );

  // Incoming ringing signal + ringtone (ignore calls from blocked contacts & respect Silence Unknown Callers)
  const incomingSignal = useMemo(
    () =>
      callSignals.find((s) => s.status === 'ringing' && !blockedUidSet.has(s.callerId)) || null,
    [callSignals, blockedUidSet],
  );

  const isUnknownCallerSilenced = Boolean(
    incomingSignal &&
      userPrefs.silenceUnknownCallers &&
      !knownContactUids.has(incomingSignal.callerId),
  );

  useEffect(() => {
    if (incomingSignal && !activeCall) {
      if (isUnknownCallerSilenced) {
        stopRingtone();
        showAdminNotice(`Silenced call from unknown caller: ${incomingSignal.callerName}`);
      } else {
        startRingtone();
        if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
          try {
            navigator.vibrate([220, 120, 220]);
          } catch {
            // ignore
          }
        }
        showBackgroundNotification(
          `Incoming ${incomingSignal.callType} call`,
          `${incomingSignal.callerName} is calling you on CipherLine`,
          `cipherline-call-${incomingSignal.callId}`,
          false,
          {
            chatId: incomingSignal.chatId,
            requireInteraction: true,
            vibrate: true,
          },
        );
      }
    } else {
      stopRingtone();
    }
    return () => stopRingtone();
  }, [incomingSignal?.callId, Boolean(activeCall), isUnknownCallerSilenced]);

  // Track when active call connects (remote peer joins or session active)
  useEffect(() => {
    if (!activeCall || !authUser) {
      callConnectedAtRef.current = null;
      return;
    }
    const isConnected =
      activeCall.status === 'active' ||
      activeCall.remotePeers.some((p) => p.connectionState === 'connected');
    if (isConnected && !callConnectedAtRef.current) {
      callConnectedAtRef.current = Date.now();
      updateCallLogResult(authUser.uid, activeCall.handle.callId, 'completed', 0);
    }
  }, [activeCall?.handle.callId, activeCall?.status, activeCall?.remotePeers, authUser]);

  // Cleanup active call when remote ends or declines
  useEffect(() => {
    if (!activeCall) return;
    if (activeCall.status === 'ended' || activeCall.status === 'declined') {
      if (authUser && callLoggedEndRef.current !== activeCall.handle.callId) {
        callLoggedEndRef.current = activeCall.handle.callId;
        const durationSec = callConnectedAtRef.current
          ? Math.max(1, Math.round((Date.now() - callConnectedAtRef.current) / 1000))
          : 0;
        const finalStatus =
          activeCall.status === 'declined'
            ? 'declined'
            : callConnectedAtRef.current
              ? 'completed'
              : activeCall.isOutgoing
                ? 'cancelled'
                : 'completed';
        updateCallLogResult(authUser.uid, activeCall.handle.callId, finalStatus, durationSec);
      }
      const timer = window.setTimeout(() => {
        activeCall.handle.cleanup();
        setActiveCall(null);
      }, 900);
      return () => clearTimeout(timer);
    }
  }, [activeCall?.status, authUser]);

  const activeInboxItem = useMemo(
    () => inbox.find((i) => i.chatId === activeChatId),
    [inbox, activeChatId],
  );

  const activePeerUid = useMemo(() => {
    if (!activeInboxItem || activeInboxItem.type !== 'direct') return null;
    if (activeInboxItem.peerUid) return activeInboxItem.peerUid;
    return activeMembers.find((m) => m.uid !== authUser?.uid)?.uid || null;
  }, [activeInboxItem, activeMembers, authUser?.uid]);

  useEffect(() => {
    if (!activePeerUid) {
      setPeerEntitlement(null);
      return;
    }
    return subscribeUserEntitlement(activePeerUid, setPeerEntitlement);
  }, [activePeerUid]);

  const isActivePeerBlocked = useMemo(
    () => Boolean(activeInboxItem?.peerUid && blockedUidSet.has(activeInboxItem.peerUid)),
    [activeInboxItem?.peerUid, blockedUidSet],
  );

  const handleStartCallForChat = async (targetChatId: string, callType: 'voice' | 'video') => {
    if (!currentDirectoryUser || !authUser) return;
    if (callType === 'voice' && !platformConfig.enableVoiceCalls) {
      showAdminNotice('Voice calls are currently paused by an administrator.');
      return;
    }
    if (callType === 'video' && !platformConfig.enableVideoCalls) {
      showAdminNotice('Video calls are currently paused by an administrator.');
      return;
    }
    const item = inbox.find((i) => i.chatId === targetChatId);
    if (item?.type === 'direct' && item.peerUid && blockedUidSet.has(item.peerUid)) {
      return;
    }
    const membersSnap = await getDocs(
      query(collection(db, 'chats', targetChatId, 'members'), limit(50)),
    );
    const memberDocs = membersSnap.docs.map((d) => d.data() as ChatMember);
    const peerUids = memberDocs.map((m) => m.uid).filter((u) => u !== authUser.uid);
    if (peerUids.length === 0) return;

    const isGroup = item?.type === 'group' || memberDocs.length > 2;
    const { handle, fallbackNotice } = await startOutgoingRtcCall({
      chatId: targetChatId,
      chatTitle: item?.title || 'Encrypted Call',
      callerId: currentDirectoryUser.uid,
      callerName: currentDirectoryUser.displayName,
      callerAvatar: currentDirectoryUser.avatarUrl,
      peerUids,
      isGroup,
      callType,
      onPeersChange: (remotePeers) => {
        setActiveCall((prev) => (prev ? { ...prev, remotePeers } : prev));
      },
      onStatusChange: (status) => {
        setActiveCall((prev) => (prev ? { ...prev, status } : prev));
      },
    });

    callConnectedAtRef.current = null;
    callLoggedEndRef.current = null;
    createCallLog({
      ownerId: authUser.uid,
      callId: handle.callId,
      chatId: targetChatId,
      peerName: item?.title || 'Encrypted Call',
      peerAvatar: item?.avatarUrl || '',
      callType,
      direction: 'outgoing',
      status: 'cancelled',
      durationSec: 0,
    });

    setActiveCall({
      handle,
      myName: currentDirectoryUser.displayName,
      myAvatar: currentDirectoryUser.avatarUrl,
      peerName: item?.title || 'Encrypted Call',
      peerAvatar: item?.avatarUrl || '',
      peerUids,
      isGroup,
      callType,
      status: 'ringing',
      isOutgoing: true,
      fallbackNotice,
      remotePeers: [],
    });
  };

  const handleStartCallForUser = async (peer: DirectoryUser, callType: 'voice' | 'video') => {
    if (!currentDirectoryUser || !myKeys || blockedUidSet.has(peer.uid)) return;
    const targetChatId = await createOrGetDirectChat(currentDirectoryUser, peer, myKeys);
    await handleStartCallForChat(targetChatId, callType);
  };

  const handleAcceptIncoming = async () => {
    if (!incomingSignal || !authUser || !currentDirectoryUser) return;
    stopRingtone();
    const matchingInbox = inbox.find((i) => i.chatId === incomingSignal.chatId);
    const isGroup = matchingInbox?.type === 'group';
    const { handle, fallbackNotice } = await answerOrJoinRtcCall({
      chatId: incomingSignal.chatId,
      callId: incomingSignal.callId,
      myUid: authUser.uid,
      myName: currentDirectoryUser.displayName,
      myAvatar: currentDirectoryUser.avatarUrl,
      isGroup,
      callType: incomingSignal.callType,
      onPeersChange: (remotePeers) => {
        setActiveCall((prev) => (prev ? { ...prev, remotePeers } : prev));
      },
      onStatusChange: (status) => {
        setActiveCall((prev) => (prev ? { ...prev, status } : prev));
      },
    });

    const peerName = isGroup ? incomingSignal.chatTitle : incomingSignal.callerName;
    const peerAvatar = isGroup ? matchingInbox?.avatarUrl || '' : incomingSignal.callerAvatar;
    callConnectedAtRef.current = Date.now();
    callLoggedEndRef.current = null;
    createCallLog({
      ownerId: authUser.uid,
      callId: incomingSignal.callId,
      chatId: incomingSignal.chatId,
      peerName,
      peerAvatar,
      callType: incomingSignal.callType,
      direction: 'incoming',
      status: 'completed',
      durationSec: 0,
    });

    setActiveCall({
      handle,
      myName: currentDirectoryUser.displayName,
      myAvatar: currentDirectoryUser.avatarUrl,
      peerName,
      peerAvatar,
      peerUids: [authUser.uid, incomingSignal.callerId],
      isGroup,
      callType: incomingSignal.callType,
      status: 'active',
      isOutgoing: false,
      fallbackNotice,
      remotePeers: [],
    });
  };

  const handleJoinOngoingCall = async (call: CallSession) => {
    if (!authUser || !currentDirectoryUser || activeCall) return;
    stopRingtone();
    const matchingInbox = inbox.find((i) => i.chatId === call.chatId);
    const isGroup = matchingInbox?.type === 'group' || activeMembers.length > 2;
    const { handle, fallbackNotice } = await answerOrJoinRtcCall({
      chatId: call.chatId,
      callId: call.callId,
      myUid: authUser.uid,
      myName: currentDirectoryUser.displayName,
      myAvatar: currentDirectoryUser.avatarUrl,
      isGroup,
      callType: call.callType,
      onPeersChange: (remotePeers) => {
        setActiveCall((prev) => (prev ? { ...prev, remotePeers } : prev));
      },
      onStatusChange: (status) => {
        setActiveCall((prev) => (prev ? { ...prev, status } : prev));
      },
    });

    const peerName = matchingInbox?.title || call.callerName;
    const peerAvatar = matchingInbox?.avatarUrl || '';
    callConnectedAtRef.current = Date.now();
    callLoggedEndRef.current = null;
    createCallLog({
      ownerId: authUser.uid,
      callId: call.callId,
      chatId: call.chatId,
      peerName,
      peerAvatar,
      callType: call.callType,
      direction: 'incoming',
      status: 'completed',
      durationSec: 0,
    });

    setActiveCall({
      handle,
      myName: currentDirectoryUser.displayName,
      myAvatar: currentDirectoryUser.avatarUrl,
      peerName,
      peerAvatar,
      peerUids: activeMembers.map((m) => m.uid),
      isGroup,
      callType: call.callType,
      status: 'active',
      isOutgoing: false,
      fallbackNotice,
      remotePeers: [],
    });
  };

  const handleDeclineIncoming = async () => {
    if (!incomingSignal || !authUser) return;
    stopRingtone();
    const matchingInbox = inbox.find((i) => i.chatId === incomingSignal.chatId);
    const isGroup = matchingInbox?.type === 'group';
    createCallLog({
      ownerId: authUser.uid,
      callId: incomingSignal.callId,
      chatId: incomingSignal.chatId,
      peerName: isGroup ? incomingSignal.chatTitle : incomingSignal.callerName,
      peerAvatar: isGroup ? matchingInbox?.avatarUrl || '' : incomingSignal.callerAvatar,
      callType: incomingSignal.callType,
      direction: 'incoming',
      status: 'declined',
      durationSec: 0,
    });
    if (isGroup) {
      try {
        await updateDoc(doc(db, 'users', authUser.uid, 'callSignals', incomingSignal.callId), {
          status: 'declined',
          updatedAt: serverTimestamp(),
        });
      } catch {
        // Ignore missing signal
      }
    } else {
      await updateCallStatus(incomingSignal.chatId, incomingSignal.callId, 'declined', [authUser.uid]);
    }
  };

  const handleEndActiveCall = async () => {
    if (!activeCall) return;
    const { handle, peerUids, status, isOutgoing } = activeCall;
    if (authUser && callLoggedEndRef.current !== handle.callId) {
      callLoggedEndRef.current = handle.callId;
      const durationSec = callConnectedAtRef.current
        ? Math.max(1, Math.round((Date.now() - callConnectedAtRef.current) / 1000))
        : 0;
      const finalStatus =
        status === 'declined'
          ? 'declined'
          : callConnectedAtRef.current
            ? 'completed'
            : isOutgoing
              ? 'cancelled'
              : 'completed';
      await updateCallLogResult(authUser.uid, handle.callId, finalStatus, durationSec);
    }
    await handle.leaveCall(peerUids);
    handle.cleanup();
    setActiveCall(null);
  };

  const ensureRoomKeyForChat = async (targetChatId: string): Promise<CryptoKey> => {
    const cached = roomKeyCacheRef.current[targetChatId];
    if (cached) return cached;
    if (!authUser || !myKeys) {
      throw new Error('Missing encryption identity.');
    }
    const memberSnap = await getDoc(doc(db, 'chats', targetChatId, 'members', authUser.uid));
    if (!memberSnap.exists()) {
      throw new Error('You are not a member of the target chat.');
    }
    const rk = await unwrapChatRoomKey(memberSnap.data() as ChatMember, myKeys);
    roomKeyCacheRef.current[targetChatId] = rk;
    return rk;
  };

  const handleDeclineIncomingWithMessage = async (replyText: string) => {
    if (!incomingSignal || !authUser || !currentDirectoryUser || !myKeys) return;
    const trimmed = replyText.trim();
    if (!trimmed) {
      await handleDeclineIncoming();
      return;
    }
    try {
      const targetChatId = incomingSignal.chatId;
      const targetRoomKey = await ensureRoomKeyForChat(targetChatId);
      const membersSnap = await getDocs(
        query(collection(db, 'chats', targetChatId, 'members'), limit(50)),
      );
      const memberUids = membersSnap.docs.map((d) => (d.data() as ChatMember).uid);
      const targetInbox = inbox.find((i) => i.chatId === targetChatId);
      await sendEncryptedMessage({
        chatId: targetChatId,
        senderId: currentDirectoryUser.uid,
        senderName: currentDirectoryUser.displayName,
        kind: 'text',
        payload: { text: trimmed },
        roomKey: targetRoomKey,
        memberUids: memberUids.length > 0 ? memberUids : [authUser.uid, incomingSignal.callerId],
        disappearingSeconds: targetInbox?.disappearingSeconds ?? 0,
      });
      showAdminNotice('Quick reply sent.');
    } catch (err) {
      console.error('Quick reply while declining failed:', err);
    } finally {
      await handleDeclineIncoming();
    }
  };

  const handleReplyToStatus = async (
    authorUid: string,
    statusPreview: string,
    replyText: string,
  ) => {
    if (!currentDirectoryUser || !myKeys) return;
    const peerSnap = await getDoc(doc(db, 'userDirectory', authorUid));
    if (!peerSnap.exists()) return;
    const peer = peerSnap.data() as DirectoryUser;
    const targetChatId = await createOrGetDirectChat(currentDirectoryUser, peer, myKeys);
    const targetRoomKey = await ensureRoomKeyForChat(targetChatId);

    await sendEncryptedMessage({
      chatId: targetChatId,
      senderId: currentDirectoryUser.uid,
      senderName: currentDirectoryUser.displayName,
      kind: 'text',
      payload: {
        text: `Status reply ("${statusPreview.slice(0, 60)}"): ${replyText}`,
      },
      roomKey: targetRoomKey,
      memberUids: [currentDirectoryUser.uid, peer.uid],
      disappearingSeconds: 0,
    });

    setNavTab('chats');
    setActiveChatId(targetChatId);
    setShowInfoDrawer(false);
  };

  const handleForwardMessage = async (targetChatId: string, msg: DecryptedMessage) => {
    await handleForwardMessages([targetChatId], [msg]);
  };

  const handleForwardMessages = async (targetChatIds: string[], msgs: DecryptedMessage[]) => {
    if (!currentDirectoryUser || !myKeys || targetChatIds.length === 0 || msgs.length === 0) return;

    const preparedPayloads = await Promise.all(
      msgs
        .filter((m) => !m.isDeleted && !m.viewOnce)
        .map(async (msg) => {
          const {
            replySenderName: _rsn,
            replySenderId: _rsi,
            replyKind: _rk,
            replySnippet: _rs,
            editedAtMs: _ed,
            ...cleanBase
          } = msg.payload;
          const nextCount = (msg.payload.forwardCount || (msg.payload.forwarded ? 1 : 0)) + 1;
          const nextPayload: typeof cleanBase = {
            ...cleanBase,
            forwarded: true,
            forwardCount: nextCount,
          };
          if (msg.chunkCount > 0 && !nextPayload.dataUrl && activeRoomKey) {
            nextPayload.dataUrl = await loadChunkedAttachmentDataUrl(
              msg.chatId,
              msg.messageId,
              activeRoomKey,
            );
          }
          return {
            kind: msg.kind === 'system' ? ('text' as const) : msg.kind,
            payload: nextPayload,
          };
        }),
    );

    if (preparedPayloads.length === 0) return;

    await Promise.all(
      targetChatIds.map(async (targetChatId) => {
        const targetRoomKey = await ensureRoomKeyForChat(targetChatId);
        const membersSnap = await getDocs(
          query(collection(db, 'chats', targetChatId, 'members'), limit(50)),
        );
        const memberUids = membersSnap.docs.map((d) => (d.data() as ChatMember).uid);
        const targetInbox = inbox.find((i) => i.chatId === targetChatId);
        for (const item of preparedPayloads) {
          await sendEncryptedMessage({
            chatId: targetChatId,
            senderId: currentDirectoryUser.uid,
            senderName: currentDirectoryUser.displayName,
            kind: item.kind,
            payload: item.payload,
            roomKey: targetRoomKey,
            memberUids,
            disappearingSeconds: targetInbox?.disappearingSeconds ?? 0,
          });
        }
      }),
    );
  };

  const handleReplyPrivately = async (msg: DecryptedMessage) => {
    if (!currentDirectoryUser || !myKeys || msg.senderId === currentDirectoryUser.uid) return;
    const peerSnap = await getDoc(doc(db, 'userDirectory', msg.senderId));
    if (!peerSnap.exists()) return;
    const peer = peerSnap.data() as DirectoryUser;
    const directChatId = await createOrGetDirectChat(currentDirectoryUser, peer, myKeys);
    setExternalReplyTo(msg);
    setNavTab('chats');
    setActiveChatId(directChatId);
    setShowInfoDrawer(false);
  };

  const handleMessageContact = async (contactUid: string) => {
    if (!currentDirectoryUser || !myKeys) return;
    if (contactUid === currentDirectoryUser.uid) {
      setNavTab('chats');
      setActiveChatId(`notes_${currentDirectoryUser.uid}`);
      setShowInfoDrawer(false);
      return;
    }
    const peerSnap = await getDoc(doc(db, 'userDirectory', contactUid));
    if (!peerSnap.exists()) return;
    const peer = peerSnap.data() as DirectoryUser;
    const chatId = await createOrGetDirectChat(currentDirectoryUser, peer, myKeys);
    setNavTab('chats');
    setActiveChatId(chatId);
    setShowInfoDrawer(false);
  };

  const handleJoinCallLink = async (linkId: string) => {
    if (!authUser || !currentDirectoryUser || !myKeys || activeCall) return;
    if (!platformConfig.enableLinks) {
      showAdminNotice('Shareable call links are currently paused by an administrator.');
      return;
    }
    stopRingtone();
    const link = await joinCallLinkRoom({
      linkId,
      currentUser: currentDirectoryUser,
      myKeys,
    });
    if (link.callType === 'voice' && !platformConfig.enableVoiceCalls) {
      showAdminNotice('Voice calls are currently paused by an administrator.');
      return;
    }
    if (link.callType === 'video' && !platformConfig.enableVideoCalls) {
      showAdminNotice('Video calls are currently paused by an administrator.');
      return;
    }
    const membersSnap = await getDocs(
      query(collection(db, 'chats', link.chatId, 'members'), limit(50)),
    );
    const peerUids = membersSnap.docs.map((d) => (d.data() as ChatMember).uid);
    const { handle, fallbackNotice } = await answerOrJoinRtcCall({
      chatId: link.chatId,
      callId: link.callId,
      myUid: authUser.uid,
      myName: currentDirectoryUser.displayName,
      myAvatar: currentDirectoryUser.avatarUrl,
      isGroup: true,
      callType: link.callType,
      onPeersChange: (remotePeers) => {
        setActiveCall((prev) => (prev ? { ...prev, remotePeers } : prev));
      },
      onStatusChange: (status) => {
        setActiveCall((prev) => (prev ? { ...prev, status } : prev));
      },
    });

    callConnectedAtRef.current = Date.now();
    callLoggedEndRef.current = null;
    createCallLog({
      ownerId: authUser.uid,
      callId: link.callId,
      chatId: link.chatId,
      peerName: link.title,
      peerAvatar: link.createdByAvatar || '',
      callType: link.callType,
      direction: link.createdBy === authUser.uid ? 'outgoing' : 'incoming',
      status: 'completed',
      durationSec: 0,
    });

    setActiveCall({
      handle,
      myName: currentDirectoryUser.displayName,
      myAvatar: currentDirectoryUser.avatarUrl,
      peerName: link.title,
      peerAvatar: link.createdByAvatar || '',
      peerUids,
      isGroup: true,
      callType: link.callType,
      status: 'active',
      isOutgoing: link.createdBy === authUser.uid,
      fallbackNotice,
      remotePeers: [],
    });
  };

  const handleConfirmUrlCallLinkJoin = async () => {
    if (!pendingCallLinkId || joiningCallLink) return;
    setJoiningCallLink(true);
    setPendingCallLinkError('');
    try {
      await handleJoinCallLink(pendingCallLinkId);
      setPendingCallLinkId(null);
      setPendingCallLinkPreview(null);
    } catch (err) {
      setPendingCallLinkError(err instanceof Error ? err.message : 'Unable to join call.');
    } finally {
      setJoiningCallLink(false);
    }
  };

  const openMonetizationModal = (
    tab: MonetizationModalTab = 'plans',
    businessSubTab?: 'profile' | 'catalog' | 'automation' | 'crm',
  ) => {
    if (businessSubTab) {
      setMonetizationBusinessSubTab(businessSubTab);
    } else if (tab === 'business') {
      setMonetizationBusinessSubTab('profile');
    }
    setMonetizationModalTab(tab);
  };

  const handleSaveUserPreferences = async (next: UserPreferences) => {
    if (!authUser) return;
    setUserPrefs(next);
    setReadReceipts(next.readReceipts);
    setShowOnlineStatus(next.showOnlineStatus ?? true);
    setDefaultDisappearingSeconds(next.defaultDisappearingSeconds || 0);
    if (next.customLists) {
      setCustomLists(next.customLists);
    }
    await saveUserPreferences(authUser.uid, next);
  };

  const handleUpdateCustomLists = async (lists: string[]) => {
    if (!authUser) return;
    setCustomLists(lists);
    await updateCustomChatLists(
      authUser.uid,
      {
        ...userPrefs,
        readReceipts,
        showOnlineStatus,
        defaultDisappearingSeconds,
        customLists,
      },
      lists,
    );
  };

  const handleConfirmUrlInviteJoin = async () => {
    if (!currentDirectoryUser || !myKeys || !pendingInviteCreds || joiningInvite) return;
    setJoiningInvite(true);
    setPendingInviteError('');
    try {
      const chatId = await joinGroupViaInviteLink({
        inviteCode: pendingInviteCreds.inviteCode,
        privateKeyD: pendingInviteCreds.privateKeyD,
        currentUser: currentDirectoryUser,
        myKeys,
      });
      setPendingInviteCreds(null);
      setPendingInvitePreview(null);
      setNavTab('chats');
      setActiveChatId(chatId);
      setShowInfoDrawer(false);
    } catch (err) {
      setPendingInviteError(err instanceof Error ? err.message : 'Failed to join encrypted group.');
    } finally {
      setJoiningInvite(false);
    }
  };

  if (!authReady) {
    return (
      <div className="min-h-[100dvh] cl-canvas flex items-center justify-center p-6">
        <div className="flex flex-col items-center gap-3">
          <img
            src="/pwa-192x192.png"
            alt="CipherLine Logo"
            referrerPolicy="no-referrer"
            className="w-12 h-12 rounded-2xl object-cover border cl-border shadow-lg"
          />
          <p className="text-xs font-mono cl-text-muted">Initializing CipherLine encryption keys...</p>
        </div>
      </div>
    );
  }

  if (!authUser || !myKeys || !currentDirectoryUser) {
    return (
      <AuthGate
        user={authUser}
        pendingVault={pendingVault}
        onUnlocked={async (keys) => {
          setPendingVault(null);
          setMyKeys(keys);
          if (authUser) {
            await ensureSelfNotesChat(authUser, keys);
          }
        }}
      />
    );
  }

  if (authUser && myUserControl?.suspended && !adminMember) {
    return (
      <div className="min-h-[100dvh] cl-canvas cl-text flex items-center justify-center p-6">
        <div className="max-w-md w-full cl-surface border border-rose-500/35 rounded-2xl p-6 sm:p-8 text-center space-y-4 shadow-2xl">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-rose-500/15 text-rose-500 flex items-center justify-center">
            <Ban className="w-7 h-7" />
          </div>
          <div className="space-y-2">
            <h1 className="font-display text-xl font-bold cl-text">Account Suspended</h1>
            <p className="text-sm cl-text-muted leading-relaxed">
              {myUserControl.suspensionReason ||
                'Your access to CipherLine has been temporarily suspended by an administrator.'}
            </p>
            {platformConfig.supportEmail && (
              <p className="text-xs cl-text-subtle">
                Support contact: <span className="font-mono">{platformConfig.supportEmail}</span>
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={() => signOut(auth)}
            className="w-full min-h-[44px] rounded-xl cl-surface-2 border cl-border text-sm font-semibold cl-text hover:opacity-85"
          >
            Sign Out
          </button>
        </div>
      </div>
    );
  }

  if (authUser && platformConfig.maintenanceMode && !adminMember) {
    return (
      <div className="min-h-[100dvh] cl-canvas cl-text flex items-center justify-center p-6">
        <div className="max-w-md w-full cl-surface border border-amber-500/35 rounded-2xl p-6 sm:p-8 text-center space-y-4 shadow-2xl">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-amber-500/15 text-amber-500 flex items-center justify-center">
            <Wrench className="w-7 h-7" />
          </div>
          <div className="space-y-2">
            <h1 className="font-display text-xl font-bold cl-text">Scheduled Maintenance</h1>
            <p className="text-sm cl-text-muted leading-relaxed">
              {platformConfig.maintenanceMessage ||
                'CipherLine is undergoing quick maintenance. Please check back shortly.'}
            </p>
            {platformConfig.supportEmail && (
              <p className="text-xs cl-text-subtle">
                Support contact: <span className="font-mono">{platformConfig.supportEmail}</span>
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={() => signOut(auth)}
            className="w-full min-h-[44px] rounded-xl cl-surface-2 border cl-border text-sm font-semibold cl-text hover:opacity-85"
          >
            Sign Out
          </button>
        </div>
      </div>
    );
  }

  const totalUnread = inbox.reduce((sum, i) => sum + (i.isLocked ? 0 : i.unreadCount || 0), 0);
  const viewedStatusesMap = (() => {
    try {
      return JSON.parse(localStorage.getItem('cl_viewed_statuses') || '{}') as Record<
        string,
        boolean
      >;
    } catch {
      return {} as Record<string, boolean>;
    }
  })();
  const hasUnseenUpdates = statuses.some(
    (s) =>
      s.uid !== currentDirectoryUser.uid &&
      s.expiresAtMs > Date.now() &&
      !blockedUidSet.has(s.uid) &&
      !viewedStatusesMap[s.statusId],
  );
  const communityChatIds = new Set(
    communities.flatMap((c) => [c.announcementChatId, ...c.linkedChatIds]),
  );
  const communitiesUnread = inbox.reduce(
    (sum, i) => (communityChatIds.has(i.chatId) ? sum + (i.unreadCount || 0) : sum),
    0,
  );
  const missedCallsBadge = callLogs.filter(
    (log) =>
      (log.status === 'missed' || log.status === 'declined') &&
      log.direction === 'incoming' &&
      (log.createdAt?.toMillis() ?? 0) > callsSeenAtMs,
  ).length;
  const showingMobileConversation = navTab === 'chats' && Boolean(activeChatId);
  const announcementKey = `${platformConfig.announcementTitle}|${platformConfig.announcementBody}`;
  const showAnnouncementBanner =
    platformConfig.announcementEnabled &&
    Boolean(platformConfig.announcementTitle || platformConfig.announcementBody) &&
    dismissedAnnouncementKey !== announcementKey;
  const effectiveMaxAttachmentMb = getEffectiveMaxAttachmentMb(
    platformConfig,
    monetizationConfig,
    myEntitlement,
    Boolean(adminMember),
  );
  const effectiveMaxGroupMembers = getEffectiveMaxGroupMembers(
    platformConfig,
    monetizationConfig,
    myEntitlement,
    Boolean(adminMember),
  );
  const activeWorkspace = orgWorkspaces.find((o) => o.status === 'active') || null;

  return (
    <div className="h-[100dvh] w-full overflow-hidden cl-canvas cl-text flex flex-col">
      {activeWorkspace && (
        <div className="shrink-0 cl-surface border-b cl-border px-4 py-1.5 flex items-center justify-between gap-3 z-40">
          <div className="flex items-center gap-2 min-w-0">
            <span
              className="w-2.5 h-2.5 rounded-sm shrink-0"
              style={{ backgroundColor: activeWorkspace.brandColor || '#00a884' }}
            />
            <p className="text-[11px] font-semibold cl-text truncate">
              {activeWorkspace.name}
            </p>
            {activeWorkspace.tagline && (
              <span className="text-[11px] cl-text-muted truncate hidden sm:inline">
                · {activeWorkspace.tagline}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={() => setMonetizationModalTab('workspaces')}
            className="text-[11px] font-semibold cl-accent-text hover:underline whitespace-nowrap shrink-0"
          >
            Team Workspace
          </button>
        </div>
      )}
      {showAnnouncementBanner && (
        <div className="shrink-0 cl-accent-soft border-b border-[var(--cl-accent)]/30 px-4 py-2 flex items-center justify-between gap-3 z-40">
          <div className="flex items-center gap-2.5 min-w-0">
            <Megaphone className="w-4 h-4 cl-accent-text shrink-0" />
            <p className="text-xs cl-text truncate">
              {platformConfig.announcementTitle && (
                <strong className="font-semibold mr-1.5">{platformConfig.announcementTitle}:</strong>
              )}
              <span>{platformConfig.announcementBody}</span>
            </p>
          </div>
          <button
            type="button"
            onClick={() => setDismissedAnnouncementKey(announcementKey)}
            aria-label="Dismiss announcement"
            className="min-h-[28px] min-w-[28px] rounded-lg hover:bg-black/10 dark:hover:bg-white/10 flex items-center justify-center shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {adminNoticeToast && (
        <div className="fixed top-4 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-xl cl-surface border border-amber-500/40 shadow-2xl flex items-center gap-2 text-xs font-medium text-amber-700 dark:text-amber-300">
          <ShieldCheck className="w-4 h-4 shrink-0" />
          <span>{adminNoticeToast}</span>
        </div>
      )}

      {foregroundToast && !isAppLocked && (
        <div className="fixed top-4 right-4 left-4 sm:left-auto sm:w-88 z-50 cl-toast-slide">
          <div className="cl-surface-glass border cl-border rounded-2xl shadow-2xl p-3 flex items-center gap-3">
            <button
              type="button"
              onClick={() => {
                setNavTab('chats');
                setActiveChatId(foregroundToast.chatId);
                setShowInfoDrawer(false);
                setForegroundToast(null);
              }}
              className="flex-1 min-w-0 flex items-center gap-3 text-left"
            >
              <Avatar
                src={foregroundToast.avatarUrl}
                name={foregroundToast.title}
                size="md"
                isGroup={foregroundToast.isGroup}
              />
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-bold cl-text truncate">{foregroundToast.title}</p>
                  <span className="text-[10px] font-semibold cl-accent-text shrink-0">Tap to open</span>
                </div>
                <p className="text-xs cl-text-muted truncate mt-0.5">{foregroundToast.body}</p>
              </div>
            </button>
            <button
              type="button"
              onClick={() => setForegroundToast(null)}
              aria-label="Dismiss notification"
              className="min-h-[32px] min-w-[32px] rounded-lg cl-text-muted hover:cl-text flex items-center justify-center shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      <div className="flex-1 min-h-0 w-full overflow-hidden flex flex-col md:flex-row">
        {/* Desktop & Tablet Slim Navigation Rail */}
        <nav
          aria-label="Primary navigation"
          className="hidden md:flex flex-col items-center justify-between w-[68px] py-4 cl-surface border-r cl-border shrink-0"
        >
        <div className="flex flex-col items-center gap-3.5">
          <button
            type="button"
            onClick={() => setNavTab('chats')}
            className="w-10 h-10 rounded-xl overflow-hidden border cl-border shadow-sm"
            title="CipherLine"
          >
            <img
              src="/pwa-192x192.png"
              alt="CipherLine Logo"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
          </button>

          <div className="w-8 h-px border-t cl-border" />

          <button
            type="button"
            onClick={() => setNavTab('chats')}
            title="Chats"
            aria-label="Chats"
            className={`relative min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center transition-colors ${
              navTab === 'chats'
                ? 'cl-accent-soft font-semibold'
                : 'cl-text-muted hover:bg-black/5 dark:hover:bg-white/[0.06]'
            }`}
          >
            <MessageSquare className="w-5 h-5" />
            {totalUnread > 0 && (
              <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full cl-accent-bg text-[10px] font-mono tabular-nums font-semibold flex items-center justify-center">
                {totalUnread > 99 ? '99+' : totalUnread}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setNavTab('updates')}
            title="Updates & Channels"
            aria-label="Updates & Channels"
            className={`relative min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center transition-colors ${
              navTab === 'updates'
                ? 'cl-accent-soft font-semibold'
                : 'cl-text-muted hover:bg-black/5 dark:hover:bg-white/[0.06]'
            }`}
          >
            <CircleDot className="w-5 h-5" />
            {hasUnseenUpdates && (
              <span className="absolute top-1.5 right-1.5 w-2.5 h-2.5 rounded-full cl-accent-bg ring-2 ring-[var(--cl-surface)]" />
            )}
          </button>

          <button
            type="button"
            onClick={() => setNavTab('communities')}
            title="Communities"
            aria-label="Communities"
            className={`relative min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center transition-colors ${
              navTab === 'communities'
                ? 'cl-accent-soft font-semibold'
                : 'cl-text-muted hover:bg-black/5 dark:hover:bg-white/[0.06]'
            }`}
          >
            <Users className="w-5 h-5" />
            {communitiesUnread > 0 && (
              <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full cl-accent-bg text-[10px] font-mono tabular-nums font-semibold flex items-center justify-center">
                {communitiesUnread > 99 ? '99+' : communitiesUnread}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setNavTab('calls')}
            title="Calls"
            aria-label="Calls"
            className={`relative min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center transition-colors ${
              navTab === 'calls'
                ? 'cl-accent-soft font-semibold'
                : 'cl-text-muted hover:bg-black/5 dark:hover:bg-white/[0.06]'
            }`}
          >
            <Phone className="w-5 h-5" />
            {missedCallsBadge > 0 && (
              <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-white text-[10px] font-mono tabular-nums font-semibold flex items-center justify-center">
                {missedCallsBadge > 99 ? '99+' : missedCallsBadge}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setMonetizationModalTab('plans')}
            title="Plans, Store & Billing"
            aria-label="Plans, Store & Billing"
            className="min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center transition-colors cl-text-muted hover:bg-black/5 dark:hover:bg-white/[0.06]"
          >
            <Store className="w-5 h-5" />
          </button>

          <button
            type="button"
            onClick={() => setNavTab('profile')}
            title="Settings"
            aria-label="Settings"
            className={`min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center transition-colors ${
              navTab === 'profile'
                ? 'cl-accent-soft font-semibold'
                : 'cl-text-muted hover:bg-black/5 dark:hover:bg-white/[0.06]'
            }`}
          >
            <UserCircle2 className="w-5 h-5" />
          </button>

          {adminMember && (
            <button
              type="button"
              onClick={() => setNavTab('admin')}
              title="Admin Panel"
              aria-label="Admin Panel"
              className={`min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center transition-colors ${
                navTab === 'admin'
                  ? 'cl-accent-soft font-semibold'
                  : 'cl-text-muted hover:bg-black/5 dark:hover:bg-white/[0.06]'
              }`}
            >
              <ShieldCheck className="w-5 h-5" />
            </button>
          )}
        </div>

        <div className="flex flex-col items-center gap-3">
          {appLockCfg.enabled && (
            <button
              type="button"
              onClick={() => setIsAppLocked(true)}
              title="Lock CipherLine screen"
              aria-label="Lock CipherLine screen"
              className="min-h-[40px] min-w-[40px] rounded-xl cl-surface-2 border cl-border cl-accent-text hover:opacity-85 flex items-center justify-center transition-opacity"
            >
              <Lock className="w-4 h-4" />
            </button>
          )}
          <button
            type="button"
            onClick={toggleQuickTheme}
            title={themeMode === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
            aria-label="Toggle color theme"
            className="min-h-[40px] min-w-[40px] rounded-xl cl-surface-2 border cl-border cl-text-muted hover:cl-text flex items-center justify-center transition-colors"
          >
            {themeMode === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>

          <button
            type="button"
            onClick={() => setNavTab('profile')}
            title={currentDirectoryUser.displayName}
            className="rounded-full hover:opacity-90 transition-opacity"
          >
            <Avatar
              src={currentDirectoryUser.avatarUrl}
              name={currentDirectoryUser.displayName}
              size="md"
              isOnline
            />
          </button>
        </div>
      </nav>

      {/* Main Content Workspace */}
      <main
        className={`flex-1 flex min-w-0 min-h-0 overflow-hidden ${
          showingMobileConversation ? 'pb-0' : 'pb-[calc(64px+env(safe-area-inset-bottom))]'
        } md:pb-0`}
      >
        {navTab === 'chats' && (
          <>
            {/* Chat List Column */}
            <div
              className={`${
                showingMobileConversation ? 'hidden md:block' : 'block'
              } w-full md:w-[300px] lg:w-[356px] xl:w-[390px] h-full shrink-0`}
            >
              <ChatListPane
                currentUid={currentDirectoryUser.uid}
                inbox={inbox}
                decryptedPreviews={decryptedPreviews}
                activeChatId={activeChatId}
                onlineStatusByUid={onlineStatusByUid}
                readReceipts={readReceipts}
                customLists={customLists}
                onUpdateCustomLists={handleUpdateCustomLists}
                onSelectChat={(id) => {
                  setActiveChatId(id);
                  setShowInfoDrawer(false);
                }}
                onSelectMessage={(chatId, messageId) => {
                  setNavTab('chats');
                  setActiveChatId(chatId);
                  setShowInfoDrawer(false);
                  setFocusMessageId(messageId);
                }}
                onOpenShortcuts={() => setShowShortcutsModal(true)}
                onOpenNewChat={() => setNewChatModal('direct')}
                onOpenNewGroup={() => {
                  if (!platformConfig.enableGroups) {
                    showAdminNotice('Group creation is currently paused by an administrator.');
                    return;
                  }
                  setNewChatModal('group');
                }}
                onOpenBroadcasts={() => setShowBroadcastModal(true)}
                onOpenGlobalSearch={(initialQuery = '') => {
                  setGlobalSearchQuery(initialQuery);
                  setShowGlobalSearch(true);
                }}
              />
            </div>

            {/* Active Conversation Area */}
            <div
              className={`${
                showingMobileConversation ? 'flex' : 'hidden md:flex'
              } flex-1 min-w-0 h-full`}
            >
              {activeChatId ? (
                <>
                  <div className="flex-1 min-w-0 h-full">
                    <ConversationPane
                      currentUser={currentDirectoryUser}
                      chatId={activeChatId}
                      inboxItem={activeInboxItem}
                      allInbox={inbox}
                      chatMeta={activeChatMeta}
                      members={activeMembers}
                      messages={messages}
                      reactions={reactions}
                      pollVotes={pollVotes}
                      eventRsvps={eventRsvps}
                      typingUsers={typingUsers}
                      starredIds={starredIds}
                      readReceipts={readReceipts}
                      roomKey={activeRoomKey}
                      onlineStatusByUid={onlineStatusByUid}
                      lastSeenByUid={lastSeenByUid}
                      blockedUids={blockedUidSet}
                      isBlockedPeer={isActivePeerBlocked}
                      isGloballyMuted={Boolean(myUserControl?.mutedGlobally)}
                      isAdmin={Boolean(adminMember)}
                      platformConfig={platformConfig}
                      monetizationConfig={monetizationConfig}
                      myEntitlement={myEntitlement}
                      peerEntitlement={peerEntitlement}
                      userPrefs={userPrefs}
                      onSavePreferences={handleSaveUserPreferences}
                      stripeConfigured={stripeConfigured}
                      maxAttachmentMbOverride={effectiveMaxAttachmentMb}
                      openPaymentModalTick={openPaymentModalTick}
                      paymentPrefill={paymentPrefill}
                      onOpenMonetization={openMonetizationModal}
                      focusMessageId={focusMessageId}
                      onFocusMessageHandled={() => setFocusMessageId(null)}
                      onMessageContact={handleMessageContact}
                      ongoingCall={
                        activeChatOngoingCall &&
                        (!activeCall || activeCall.handle.callId !== activeChatOngoingCall.callId)
                          ? activeChatOngoingCall
                          : null
                      }
                      onJoinOngoingCall={handleJoinOngoingCall}
                      onBackMobile={() => {
                        setActiveChatId(null);
                        setShowInfoDrawer(false);
                      }}
                      onStartCall={(type) => handleStartCallForChat(activeChatId, type)}
                      onToggleInfoDrawer={() => setShowInfoDrawer((v) => !v)}
                      onForwardMessage={handleForwardMessage}
                      onForwardMessages={handleForwardMessages}
                      onReplyPrivately={handleReplyPrivately}
                      initialReplyTo={externalReplyTo}
                      onConsumeInitialReply={() => setExternalReplyTo(null)}
                    />
                  </div>
                  {showInfoDrawer && (
                    <div
                      onClick={() => setShowInfoDrawer(false)}
                      className="fixed inset-0 z-40 xl:static xl:z-auto flex justify-end bg-black/55 backdrop-blur-xs xl:backdrop-blur-none xl:bg-transparent"
                    >
                      <div onClick={(e) => e.stopPropagation()} className="h-full w-full max-w-[360px] xl:w-auto">
                        <ChatInfoDrawer
                          currentUser={currentDirectoryUser}
                          myKeys={myKeys}
                          chatMeta={activeChatMeta}
                          inboxItem={activeInboxItem}
                          members={activeMembers}
                          messages={messages}
                          roomKey={activeRoomKey}
                          isBlockedPeer={isActivePeerBlocked}
                          peerEntitlement={peerEntitlement}
                          onRequestBookingOrPayment={(preset) => {
                            setShowInfoDrawer(false);
                            setPaymentPrefill(preset ?? null);
                            setOpenPaymentModalTick((t) => t + 1);
                          }}
                          onClose={() => setShowInfoDrawer(false)}
                          onChatRemoved={() => {
                            setShowInfoDrawer(false);
                            setActiveChatId(null);
                          }}
                        />
                      </div>
                    </div>
                  )}
                </>
              ) : (
                <div className="flex-1 h-full flex flex-col items-center justify-center p-8 text-center cl-canvas relative overflow-hidden">
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 opacity-45"
                    style={{
                      background:
                        'radial-gradient(50% 45% at 50% 42%, var(--cl-accent-soft), transparent 72%)',
                    }}
                  />
                  <div className="relative z-10 max-w-md space-y-6">
                    <div className="w-20 h-20 mx-auto rounded-3xl cl-surface border cl-border p-1.5 shadow-xl">
                      <img
                        src="/pwa-192x192.png"
                        alt="CipherLine Logo"
                        referrerPolicy="no-referrer"
                        className="w-full h-full rounded-2xl object-cover"
                      />
                    </div>
                    <div className="space-y-2.5">
                      <h2 className="font-display text-2xl sm:text-3xl font-bold cl-text [text-wrap:balance]">
                        CipherLine Everywhere
                      </h2>
                      <p className="text-sm cl-text-muted leading-relaxed">
                        Select a conversation on the left or launch a new encrypted direct chat or
                        group room. Messages, voice notes, files, and calls sync live across phones,
                        tablets, and desktops.
                      </p>
                    </div>
                    <div className="flex items-center justify-center gap-3 pt-1">
                      <button
                        type="button"
                        onClick={() => setNewChatModal('direct')}
                        className="min-h-[44px] px-5 py-2.5 rounded-xl cl-accent-bg text-sm font-semibold flex items-center gap-2 transition-colors whitespace-nowrap shadow-lg"
                      >
                        <MessageSquarePlus className="w-4 h-4" />
                        New Chat
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (!platformConfig.enableGroups) {
                            showAdminNotice('Group creation is currently paused by an administrator.');
                            return;
                          }
                          setNewChatModal('group');
                        }}
                        className="min-h-[44px] px-5 py-2.5 rounded-xl cl-surface border cl-border hover:opacity-85 cl-text text-sm font-medium flex items-center gap-2 transition-opacity whitespace-nowrap"
                      >
                        <Users className="w-4 h-4 cl-accent-text" />
                        New Group
                      </button>
                    </div>
                    <div className="pt-3 flex items-center justify-center gap-2 text-xs cl-text-subtle">
                      <Lock className="w-3.5 h-3.5 cl-accent-text" />
                      <span className="font-mono">Key fingerprint: {myKeys.fingerprint}</span>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </>
        )}

        {navTab === 'updates' && (
          <StatusView
            currentUser={currentDirectoryUser}
            statuses={statuses}
            channels={channels}
            blockedUids={blockedUidSet}
            enableStatuses={platformConfig.enableStatuses}
            isGloballyMuted={Boolean(myUserControl?.mutedGlobally)}
            isAdmin={Boolean(adminMember)}
            monetizationConfig={monetizationConfig}
            stripeConfigured={stripeConfigured}
            onReplyToStatus={handleReplyToStatus}
            onOpenChatWithUid={async (targetUid) => {
              const peer = directoryUsers.find((u) => u.uid === targetUid);
              if (peer) {
                const cid = await createOrGetDirectChat(currentDirectoryUser, peer, myKeys);
                setNavTab('chats');
                setActiveChatId(cid);
                setShowInfoDrawer(false);
              }
            }}
            onOpenMonetization={openMonetizationModal}
          />
        )}

        {navTab === 'communities' && (
          <CommunitiesView
            currentUser={currentDirectoryUser}
            myKeys={myKeys}
            communities={communities}
            inbox={inbox}
            directory={directoryUsers.filter(
              (u) => u.uid !== currentDirectoryUser.uid && !blockedUidSet.has(u.uid),
            )}
            enableGroups={platformConfig.enableGroups}
            onOpenChat={(chatId) => {
              setNavTab('chats');
              setActiveChatId(chatId);
              setShowInfoDrawer(false);
            }}
          />
        )}

        {navTab === 'calls' && (
          <CallsHistoryView
            callLogs={callLogs}
            callSignals={callSignals}
            inbox={inbox}
            currentUid={currentDirectoryUser.uid}
            currentUser={currentDirectoryUser}
            myKeys={myKeys}
            blockedUids={blockedUidSet}
            enableLinks={platformConfig.enableLinks}
            enableVoiceCalls={platformConfig.enableVoiceCalls}
            enableVideoCalls={platformConfig.enableVideoCalls}
            onAdminBlockedNotice={showAdminNotice}
            onStartCallForChat={handleStartCallForChat}
            onStartCallForUser={handleStartCallForUser}
            onJoinCallLink={handleJoinCallLink}
          />
        )}

        {navTab === 'profile' && (
          <ProfileSettingsView
            currentUser={currentDirectoryUser}
            myKeys={myKeys}
            devices={devices}
            blockedUsers={blockedUsers}
            inbox={inbox}
            broadcasts={broadcasts}
            adminMember={adminMember}
            platformConfig={platformConfig}
            entitlement={myEntitlement}
            monetizationConfig={monetizationConfig}
            orgs={orgWorkspaces}
            ensureRoomKeyForChat={ensureRoomKeyForChat}
            onOpenBroadcasts={() => setShowBroadcastModal(true)}
            onJumpToChat={(chatId) => {
              setNavTab('chats');
              setActiveChatId(chatId);
              setShowInfoDrawer(false);
            }}
            onOpenAdminPanel={() => setNavTab('admin')}
            onOpenMonetization={openMonetizationModal}
            onOpenSupportReport={() => setSupportReportOpen(true)}
            onOpenShortcuts={() => setShowShortcutsModal(true)}
            onLockNow={() => setIsAppLocked(true)}
            onSignOut={() => signOut(auth)}
          />
        )}

        {navTab === 'admin' && adminMember && (
          <AdminPanelView
            currentUser={currentDirectoryUser}
            currentEmail={authUser.email || ''}
            adminMember={adminMember}
            platformConfig={platformConfig}
            monetizationConfig={monetizationConfig}
            onStartDirectChatWithUser={async (peer) => {
              const chatId = await createOrGetDirectChat(currentDirectoryUser, peer, myKeys);
              setNavTab('chats');
              setActiveChatId(chatId);
              setShowInfoDrawer(false);
            }}
          />
        )}
      </main>
      </div>

      {/* Mobile Bottom Tab Navigation (WhatsApp 2025 Chats · Updates · Communities · Calls · Settings) */}
      {!showingMobileConversation && (
        <nav
          aria-label="Mobile navigation"
          className="md:hidden fixed bottom-0 left-0 right-0 min-h-[64px] pb-[env(safe-area-inset-bottom)] z-30 cl-surface-glass border-t cl-border flex items-center justify-around px-1"
        >
          <button
            type="button"
            onClick={() => setNavTab('chats')}
            className={`relative flex-1 h-16 flex flex-col items-center justify-center gap-1 text-[10px] font-medium transition-colors ${
              navTab === 'chats' ? 'cl-accent-text font-semibold' : 'cl-text-muted'
            }`}
          >
            <div className="relative">
              <MessageSquare className="w-5 h-5" />
              {totalUnread > 0 && (
                <span className="absolute -top-1.5 -right-2.5 min-w-[16px] h-4 px-1 rounded-full cl-accent-bg text-[9px] font-mono tabular-nums font-bold flex items-center justify-center">
                  {totalUnread > 9 ? '9+' : totalUnread}
                </span>
              )}
            </div>
            <span>Chats</span>
          </button>
          <button
            type="button"
            onClick={() => setNavTab('updates')}
            className={`relative flex-1 h-16 flex flex-col items-center justify-center gap-1 text-[10px] font-medium transition-colors ${
              navTab === 'updates' ? 'cl-accent-text font-semibold' : 'cl-text-muted'
            }`}
          >
            <div className="relative">
              <CircleDot className="w-5 h-5" />
              {hasUnseenUpdates && (
                <span className="absolute -top-0.5 -right-1 w-2 h-2 rounded-full cl-accent-bg" />
              )}
            </div>
            <span>Updates</span>
          </button>
          <button
            type="button"
            onClick={() => setNavTab('communities')}
            className={`relative flex-1 h-16 flex flex-col items-center justify-center gap-1 text-[10px] font-medium transition-colors ${
              navTab === 'communities' ? 'cl-accent-text font-semibold' : 'cl-text-muted'
            }`}
          >
            <div className="relative">
              <Users className="w-5 h-5" />
              {communitiesUnread > 0 && (
                <span className="absolute -top-1.5 -right-2.5 min-w-[16px] h-4 px-1 rounded-full cl-accent-bg text-[9px] font-mono tabular-nums font-bold flex items-center justify-center">
                  {communitiesUnread > 9 ? '9+' : communitiesUnread}
                </span>
              )}
            </div>
            <span className="truncate max-w-[68px]">Communities</span>
          </button>
          <button
            type="button"
            onClick={() => setNavTab('calls')}
            className={`relative flex-1 h-16 flex flex-col items-center justify-center gap-1 text-[10px] font-medium transition-colors ${
              navTab === 'calls' ? 'cl-accent-text font-semibold' : 'cl-text-muted'
            }`}
          >
            <div className="relative">
              <Phone className="w-5 h-5" />
              {missedCallsBadge > 0 && (
                <span className="absolute -top-1.5 -right-2.5 min-w-[16px] h-4 px-1 rounded-full bg-rose-500 text-white text-[9px] font-mono tabular-nums font-bold flex items-center justify-center">
                  {missedCallsBadge > 9 ? '9+' : missedCallsBadge}
                </span>
              )}
            </div>
            <span>Calls</span>
          </button>
          <button
            type="button"
            onClick={() => setNavTab('profile')}
            className={`flex-1 h-16 flex flex-col items-center justify-center gap-1 text-[10px] font-medium transition-colors ${
              navTab === 'profile' ? 'cl-accent-text font-semibold' : 'cl-text-muted'
            }`}
          >
            <UserCircle2 className="w-5 h-5" />
            <span>Settings</span>
          </button>
          {adminMember && (
            <button
              type="button"
              onClick={() => setNavTab('admin')}
              className={`flex-1 h-16 flex flex-col items-center justify-center gap-1 text-[10px] font-medium transition-colors ${
                navTab === 'admin' ? 'cl-accent-text font-semibold' : 'cl-text-muted'
              }`}
            >
              <ShieldCheck className="w-5 h-5" />
              <span>Admin</span>
            </button>
          )}
        </nav>
      )}

      {/* New Chat / Group Modal */}
      {newChatModal && (
        <NewChatModal
          mode={newChatModal}
          currentUser={currentDirectoryUser}
          myKeys={myKeys}
          blockedUids={blockedUidSet}
          defaultDisappearingSeconds={defaultDisappearingSeconds}
          maxGroupMembers={effectiveMaxGroupMembers}
          onClose={() => setNewChatModal(null)}
          onChatCreated={(chatId) => {
            setNewChatModal(null);
            setNavTab('chats');
            setActiveChatId(chatId);
          }}
        />
      )}

      {/* Monetization Plans, Business Storefront, Stickers, Channel Boost & Team Workspaces */}
      <MonetizationModal
        open={monetizationModalTab !== null}
        initialTab={monetizationModalTab || 'plans'}
        initialBusinessSubTab={monetizationBusinessSubTab}
        onClose={() => setMonetizationModalTab(null)}
        currentUser={currentDirectoryUser}
        isAdmin={Boolean(adminMember)}
        platformConfig={platformConfig}
        monetizationConfig={monetizationConfig}
        entitlement={myEntitlement}
        orders={myOrders}
        channels={channels}
        orgs={orgWorkspaces}
        stripeConfigured={stripeConfigured}
        inbox={inbox}
        customLists={customLists}
        userPrefs={userPrefs}
        onSavePreferences={handleSaveUserPreferences}
        onUpdateCustomLists={handleUpdateCustomLists}
        onOpenChannelStudio={() => {
          setMonetizationModalTab(null);
          setNavTab('updates');
        }}
        onNotify={showAdminNotice}
      />

      {supportReportOpen && (
        <ReportModal
          reporterUid={currentDirectoryUser.uid}
          reporterName={currentDirectoryUser.displayName}
          targetType="support"
          targetId="platform_support"
          targetTitle="CipherLine Support & Safety Team"
          onClose={() => setSupportReportOpen(false)}
        />
      )}

      {/* Broadcast Lists Manager & Dispatch Modal */}
      {showBroadcastModal && (
        <BroadcastModal
          currentUser={currentDirectoryUser}
          myKeys={myKeys}
          broadcasts={broadcasts}
          blockedUids={blockedUidSet}
          ensureRoomKeyForChat={ensureRoomKeyForChat}
          onClose={() => setShowBroadcastModal(false)}
        />
      )}

      {/* WebRTC Incoming & Active Call Overlay */}
      <CallOverlay
        incomingSignal={incomingSignal}
        activeCall={activeCall}
        onAcceptIncoming={handleAcceptIncoming}
        onDeclineIncoming={handleDeclineIncoming}
        onDeclineWithMessage={handleDeclineIncomingWithMessage}
        onEndActiveCall={handleEndActiveCall}
      />

      {/* Keyboard Shortcuts & Slash Commands Modal */}
      {showShortcutsModal && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setShowShortcutsModal(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg cl-surface border cl-border rounded-2xl p-5 sm:p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl cl-accent-soft flex items-center justify-center">
                  <Keyboard className="w-4 h-4 cl-accent-text" />
                </div>
                <div>
                  <h3 className="font-display text-base font-bold cl-text">
                    Keyboard Shortcuts &amp; Commands
                  </h3>
                  <p className="text-xs cl-text-muted">Navigate CipherLine desktop &amp; composer faster</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowShortcutsModal(false)}
                aria-label="Close shortcuts"
                className="min-h-[36px] min-w-[36px] rounded-xl cl-surface-2 border cl-border flex items-center justify-center cl-text-muted hover:cl-text"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid sm:grid-cols-2 gap-2.5">
              {[
                { keys: '⌘ / Ctrl + K', label: 'Global chat & message search' },
                { keys: '↑ (empty input)', label: 'Edit your last sent message' },
                { keys: '/poll  /event  /pay', label: 'Launch composer slash actions' },
                { keys: '@name', label: 'Mention member in group chats' },
                { keys: 'Double-click msg', label: 'Quick react with ❤️' },
                { keys: 'Enter / Shift+Enter', label: 'Send message or insert new line' },
                { keys: 'Esc', label: 'Cancel reply, edit or close modal' },
                { keys: '?', label: 'Open or close this shortcuts guide' },
              ].map((item) => (
                <div
                  key={item.keys}
                  className="p-3 rounded-xl cl-surface-2 border cl-border flex items-center justify-between gap-3"
                >
                  <span className="text-xs cl-text-muted">{item.label}</span>
                  <kbd className="px-2 py-1 rounded-lg cl-surface border cl-border font-mono text-[11px] font-semibold cl-text whitespace-nowrap shrink-0">
                    {item.keys}
                  </kbd>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Offline Connectivity Banner */}
      <OfflineIndicator />

      {/* Privacy Screen Lock Overlay */}
      {isAppLocked && appLockCfg.enabled && (
        <AppLockScreen
          displayName={currentDirectoryUser.displayName}
          avatarUrl={currentDirectoryUser.avatarUrl}
          onUnlock={() => setIsAppLocked(false)}
          onSignOut={() => {
            setIsAppLocked(false);
            signOut(auth);
          }}
        />
      )}

      {/* Global Search & Ctrl+K Quick Switcher */}
      {showGlobalSearch && (
        <GlobalSearchModal
          initialQuery={globalSearchQuery}
          inbox={inbox}
          decryptedPreviews={decryptedPreviews}
          currentUid={currentDirectoryUser.uid}
          ensureRoomKeyForChat={ensureRoomKeyForChat}
          onSelectChat={(chatId) => {
            setNavTab('chats');
            setActiveChatId(chatId);
            setShowInfoDrawer(false);
          }}
          onSelectMessage={(chatId, messageId) => {
            setNavTab('chats');
            setActiveChatId(chatId);
            setShowInfoDrawer(false);
            setFocusMessageId(messageId);
          }}
          onClose={() => setShowGlobalSearch(false)}
        />
      )}

      {/* URL Group Invite Join Modal */}
      {pendingInviteCreds && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => {
            if (joiningInvite) return;
            setPendingInviteCreds(null);
            setPendingInvitePreview(null);
            setPendingInviteError('');
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm cl-surface border cl-border rounded-2xl p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Link2 className="w-4 h-4 cl-accent-text" />
                <h3 className="font-display text-sm font-bold cl-text">Group Invite Link</h3>
              </div>
              <button
                type="button"
                disabled={joiningInvite}
                onClick={() => {
                  setPendingInviteCreds(null);
                  setPendingInvitePreview(null);
                  setPendingInviteError('');
                }}
                aria-label="Close invite modal"
                className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-xl cl-text-muted hover:cl-text"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {loadingInvitePreview ? (
              <p className="text-xs cl-text-muted py-6 text-center">
                Verifying encrypted group invite...
              </p>
            ) : pendingInvitePreview ? (
              <div className="space-y-4">
                <div className="flex items-center gap-3 p-3 rounded-xl cl-surface-2 border cl-border">
                  <Avatar
                    src={pendingInvitePreview.avatarUrl}
                    name={pendingInvitePreview.title}
                    size="lg"
                    isGroup
                  />
                  <div className="min-w-0">
                    <p className="text-sm font-bold cl-text truncate">
                      {pendingInvitePreview.title}
                    </p>
                    <p className="text-xs cl-text-muted truncate">
                      {pendingInvitePreview.memberCount} member
                      {pendingInvitePreview.memberCount === 1 ? '' : 's'} · Invited by{' '}
                      {pendingInvitePreview.createdByName}
                    </p>
                    {pendingInvitePreview.description && (
                      <p className="text-[11px] cl-text-subtle mt-1 line-clamp-2">
                        {pendingInvitePreview.description}
                      </p>
                    )}
                  </div>
                </div>

                {pendingInviteError && (
                  <p className="text-xs text-rose-500 dark:text-rose-400">{pendingInviteError}</p>
                )}

                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    disabled={joiningInvite}
                    onClick={() => {
                      setPendingInviteCreds(null);
                      setPendingInvitePreview(null);
                      setPendingInviteError('');
                    }}
                    className="min-h-[40px] px-4 rounded-xl cl-surface-2 border cl-border text-xs font-medium cl-text"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={joiningInvite}
                    onClick={handleConfirmUrlInviteJoin}
                    className="min-h-[40px] px-4 rounded-xl cl-accent-bg text-xs font-semibold disabled:opacity-50"
                  >
                    {joiningInvite ? 'Joining...' : 'Join Encrypted Group'}
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <p className="text-xs text-rose-500 dark:text-rose-400">
                  {pendingInviteError || 'Unable to verify this invite link.'}
                </p>
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => {
                      setPendingInviteCreds(null);
                      setPendingInvitePreview(null);
                      setPendingInviteError('');
                    }}
                    className="min-h-[38px] px-4 rounded-xl cl-surface-2 border cl-border text-xs font-medium cl-text"
                  >
                    Dismiss
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* URL Shareable Call Link Join Modal */}
      {pendingCallLinkId && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => {
            if (joiningCallLink) return;
            setPendingCallLinkId(null);
            setPendingCallLinkPreview(null);
            setPendingCallLinkError('');
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm cl-surface border cl-border rounded-2xl p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                {pendingCallLinkPreview?.callType === 'voice' ? (
                  <Phone className="w-4 h-4 cl-accent-text" />
                ) : (
                  <Video className="w-4 h-4 cl-accent-text" />
                )}
                <h3 className="font-display text-sm font-bold cl-text">Encrypted Call Link</h3>
              </div>
              <button
                type="button"
                disabled={joiningCallLink}
                onClick={() => {
                  setPendingCallLinkId(null);
                  setPendingCallLinkPreview(null);
                  setPendingCallLinkError('');
                }}
                aria-label="Close call link modal"
                className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-xl cl-text-muted hover:cl-text"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {loadingCallLinkPreview ? (
              <p className="text-xs cl-text-muted py-6 text-center">
                Checking encrypted call link...
              </p>
            ) : pendingCallLinkPreview ? (
              <div className="space-y-4">
                <div className="flex items-center gap-3 p-3 rounded-xl cl-surface-2 border cl-border">
                  <Avatar
                    src={pendingCallLinkPreview.createdByAvatar}
                    name={pendingCallLinkPreview.createdByName}
                    size="lg"
                  />
                  <div className="min-w-0">
                    <p className="text-sm font-bold cl-text truncate">
                      {pendingCallLinkPreview.title}
                    </p>
                    <p className="text-xs cl-text-muted capitalize truncate">
                      {pendingCallLinkPreview.callType} call · Host: {pendingCallLinkPreview.createdByName}
                    </p>
                  </div>
                </div>

                {pendingCallLinkError && (
                  <p className="text-xs text-rose-500 dark:text-rose-400">
                    {pendingCallLinkError}
                  </p>
                )}

                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    disabled={joiningCallLink}
                    onClick={() => {
                      setPendingCallLinkId(null);
                      setPendingCallLinkPreview(null);
                      setPendingCallLinkError('');
                    }}
                    className="min-h-[40px] px-4 rounded-xl cl-surface-2 border cl-border text-xs font-medium cl-text"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={joiningCallLink}
                    onClick={handleConfirmUrlCallLinkJoin}
                    className="min-h-[40px] px-4 rounded-xl cl-accent-bg text-xs font-semibold disabled:opacity-50 flex items-center gap-1.5"
                  >
                    {pendingCallLinkPreview.callType === 'voice' ? (
                      <Phone className="w-3.5 h-3.5" />
                    ) : (
                      <Video className="w-3.5 h-3.5" />
                    )}
                    <span>{joiningCallLink ? 'Connecting...' : 'Join Call'}</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <p className="text-xs text-rose-500 dark:text-rose-400">
                  {pendingCallLinkError || 'Unable to verify this call link.'}
                </p>
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => {
                      setPendingCallLinkId(null);
                      setPendingCallLinkPreview(null);
                      setPendingCallLinkError('');
                    }}
                    className="min-h-[38px] px-4 rounded-xl cl-surface-2 border cl-border text-xs font-medium cl-text"
                  >
                    Dismiss
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <MessengerApp />
    </ErrorBoundary>
  );
}
