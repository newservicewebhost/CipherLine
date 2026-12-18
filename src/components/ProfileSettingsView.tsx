import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  Activity,
  Archive,
  BadgeCheck,
  Ban,
  Bell,
  Building2,
  Camera,
  Check,
  Copy,
  CreditCard,
  Crown,
  Download,
  Eye,
  FileJson,
  Flag,
  HardDrive,
  Image as ImageIcon,
  Keyboard,
  KeyRound,
  Laptop,
  Lock,
  LogOut,
  Megaphone,
  Moon,
  Palette,
  PhoneOff,
  QrCode,
  Radio,
  Search,
  Share2,
  Shield,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Star,
  Store,
  Sun,
  Tag,
  Trash2,
  UserCheck,
  Volume2,
  X,
  Zap,
} from 'lucide-react';
import {
  archiveAllInboxChats,
  buildAccountInfoReport,
  buildFullAccountBackup,
  compressAvatarToDataUrl,
  fetchStarredMessages,
  getDeviceId,
  loadUserPreferences,
  revokeDeviceSession,
  saveUserPreferences,
  unblockUser,
  unstarMessageById,
  updateProfileInfo,
  updateSyncPassphrase,
} from '../lib/chatService';
import { DEFAULT_PLATFORM_CONFIG } from '../lib/adminService';
import type { IdentityKeyBundle } from '../lib/crypto';
import {
  ACCENT_PRESETS,
  applyThemePreferences,
  getStoredAccent,
  getStoredChatTextSize,
  getStoredEnterToSend,
  getStoredTheme,
  setStoredChatTextSize,
  setStoredEnterToSend,
  type AccentId,
  type ChatTextSize,
  type ThemeMode,
} from '../lib/theme';
import {
  DEFAULT_MONETIZATION_CONFIG,
  getEffectiveMaxAttachmentMb,
  getEffectiveMaxGroupMembers,
  getEffectivePlanTier,
} from '../lib/monetizationService';
import type {
  AdminMember,
  BlockedUser,
  BroadcastList,
  CustomTurnSettings,
  DeviceSession,
  DirectoryUser,
  InboxItem,
  MonetizationConfig,
  OrgWorkspace,
  PlatformConfig,
  PrivacyVisibility,
  RtcConfigSummary,
  StarredMessage,
  UserEntitlement,
  UserPreferences,
} from '../lib/types';
import {
  getNotificationPermissionState,
  isNotificationsEnabled,
  requestBrowserNotificationPermission,
  setNotificationsEnabledPref,
  showBackgroundNotification,
  type NotificationStatus,
} from '../lib/notifications';
import {
  getCustomTurnSettings,
  loadRtcConfiguration,
  saveCustomTurnSettings,
  testIceConnectivity,
  type IceDiagnosticResult,
} from '../lib/webrtc';
import {
  disableAppLockPin,
  enableAppLockPin,
  getAppLockConfig,
  updateAppLockTimeout,
  type AppLockConfig,
} from '../lib/appLock';
import { Avatar } from './Avatar';
import type { MonetizationModalTab } from './MonetizationModal';
import { PWAInstallButton } from './PWAInstallButton';
import { StorageManagerModal } from './StorageManagerModal';

interface ProfileSettingsViewProps {
  currentUser: DirectoryUser;
  myKeys: IdentityKeyBundle;
  devices: DeviceSession[];
  blockedUsers: BlockedUser[];
  inbox: InboxItem[];
  broadcasts: BroadcastList[];
  adminMember?: AdminMember | null;
  platformConfig?: PlatformConfig;
  entitlement?: UserEntitlement | null;
  monetizationConfig?: MonetizationConfig;
  orgs?: OrgWorkspace[];
  ensureRoomKeyForChat: (chatId: string) => Promise<CryptoKey>;
  onOpenBroadcasts: () => void;
  onJumpToChat: (chatId: string) => void;
  onOpenAdminPanel?: () => void;
  onOpenMonetization?: (
    tab?: MonetizationModalTab,
    businessSubTab?: 'profile' | 'catalog' | 'automation' | 'crm',
  ) => void;
  onOpenSupportReport?: () => void;
  onOpenShortcuts?: () => void;
  onLockNow: () => void;
  onSignOut: () => void;
}

const ABOUT_PRESETS = [
  'Available',
  'Busy',
  'At work',
  'In a meeting',
  'Battery about to die',
  'Urgent calls only',
  'End-to-end encrypted',
];

const VISIBILITY_OPTIONS: { id: PrivacyVisibility; label: string }[] = [
  { id: 'everyone', label: 'Everyone' },
  { id: 'contacts', label: 'My contacts' },
  { id: 'nobody', label: 'Nobody' },
];

const DEFAULT_WALLPAPERS: { id: string; label: string; swatch: string; preview: string }[] = [
  {
    id: 'doodle',
    label: 'WhatsApp Doodle',
    swatch: '#00A884',
    preview: 'linear-gradient(135deg, #0b141a 0%, #10332b 55%, #00a884 100%)',
  },
  {
    id: 'weave',
    label: 'Cipher Weave',
    swatch: '#10b981',
    preview: 'linear-gradient(135deg, #064e3b 0%, #0f766e 60%, #10b981 100%)',
  },
  {
    id: 'obsidian',
    label: 'Obsidian Texture',
    swatch: '#1e293b',
    preview: 'linear-gradient(135deg, #090d16 0%, #1e293b 65%, #334155 100%)',
  },
  {
    id: 'emerald',
    label: 'Emerald Forest',
    swatch: '#059669',
    preview: 'linear-gradient(135deg, #022c22 0%, #065f46 55%, #059669 100%)',
  },
  {
    id: 'midnight',
    label: 'Midnight Indigo',
    swatch: '#4f46e5',
    preview: 'linear-gradient(135deg, #1e1b4b 0%, #3730a3 55%, #4f46e5 100%)',
  },
  {
    id: 'ocean',
    label: 'Ocean Teal',
    swatch: '#0891b2',
    preview: 'linear-gradient(135deg, #083344 0%, #155e75 55%, #0891b2 100%)',
  },
  {
    id: 'sunset',
    label: 'Warm Amber',
    swatch: '#d97706',
    preview: 'linear-gradient(135deg, #451a03 0%, #92400e 55%, #d97706 100%)',
  },
  {
    id: 'pure',
    label: 'Clean Canvas',
    swatch: '#64748b',
    preview: 'linear-gradient(135deg, #334155 0%, #64748b 60%, #94a3b8 100%)',
  },
];

type SettingsSectionFilter = 'all' | 'account' | 'privacy' | 'chats' | 'notifications' | 'network';

function buildVerificationGrid(seed: string): boolean[][] {
  const size = 11;
  const grid: boolean[][] = Array.from({ length: size }, () => Array(size).fill(false));
  const setSquare = (r0: number, c0: number) => {
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 3; c++) {
        grid[r0 + r][c0 + c] = !(r === 1 && c === 1);
      }
    }
  };
  setSquare(0, 0);
  setSquare(0, size - 3);
  setSquare(size - 3, 0);

  let hash = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      const inFinder =
        (r < 3 && c < 3) || (r < 3 && c >= size - 3) || (r >= size - 3 && c < 3);
      if (inFinder) continue;
      hash ^= (r * 31 + c * 17) & 0xff;
      hash = Math.imul(hash, 16777619);
      grid[r][c] = (hash & 1) === 1;
    }
  }
  return grid;
}

export function ProfileSettingsView({
  currentUser,
  myKeys,
  devices,
  blockedUsers,
  inbox,
  broadcasts,
  adminMember,
  platformConfig,
  entitlement = null,
  monetizationConfig = DEFAULT_MONETIZATION_CONFIG,
  orgs = [],
  ensureRoomKeyForChat,
  onOpenBroadcasts,
  onJumpToChat,
  onOpenAdminPanel,
  onOpenMonetization,
  onOpenSupportReport,
  onOpenShortcuts,
  onLockNow,
  onSignOut,
}: ProfileSettingsViewProps) {
  const currentDeviceId = getDeviceId();
  const [displayName, setDisplayName] = useState(currentUser.displayName);
  const [about, setAbout] = useState(currentUser.about);
  const [avatarUrl, setAvatarUrl] = useState(currentUser.avatarUrl);
  const [discoverable, setDiscoverable] = useState(currentUser.discoverable);
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileSaved, setProfileSaved] = useState(false);

  const [themeMode, setThemeMode] = useState<ThemeMode>(() => getStoredTheme());
  const [accentId, setAccentId] = useState<AccentId>(() => getStoredAccent());
  const [chatTextSize, setChatTextSize] = useState<ChatTextSize>(() => getStoredChatTextSize());
  const [enterToSend, setEnterToSend] = useState<boolean>(() => getStoredEnterToSend());

  const [prefs, setPrefs] = useState<UserPreferences>({
    readReceipts: true,
    showOnlineStatus: true,
    defaultDisappearingSeconds: 0,
    lastSeenVisibility: 'everyone',
    profilePhotoVisibility: 'everyone',
    aboutVisibility: 'everyone',
    groupsAddVisibility: 'everyone',
    statusPrivacy: 'contacts',
    silenceUnknownCallers: false,
    protectIpInCalls: false,
    securityNotifications: true,
    keepArchived: true,
    proShowBadge: true,
  });
  const [prefsSaved, setPrefsSaved] = useState(false);
  const [sectionFilter, setSectionFilter] = useState<SettingsSectionFilter>('all');
  const [defaultWallpaper, setDefaultWallpaper] = useState<string>(() => {
    try {
      return localStorage.getItem('cipherline_wallpaper') || 'doodle';
    } catch {
      return 'doodle';
    }
  });
  const [archivingAll, setArchivingAll] = useState(false);
  const [archiveAllNotice, setArchiveAllNotice] = useState('');
  const [accountReportNotice, setAccountReportNotice] = useState('');
  const [soundEnabled, setSoundEnabled] = useState<boolean>(() => {
    return localStorage.getItem('cl_sound_enabled') !== 'false';
  });
  const [notifPerm, setNotifPerm] = useState<NotificationStatus>(() =>
    getNotificationPermissionState(),
  );
  const [notifEnabled, setNotifEnabled] = useState<boolean>(() => isNotificationsEnabled());

  const [passphrase, setPassphrase] = useState('');
  const [savingVault, setSavingVault] = useState(false);
  const [vaultSaved, setVaultSaved] = useState(false);

  const [starred, setStarred] = useState<StarredMessage[]>([]);
  const [starredSearch, setStarredSearch] = useState('');
  const [copiedHandle, setCopiedHandle] = useState(false);
  const [copiedInvite, setCopiedInvite] = useState(false);
  const [copiedFingerprint, setCopiedFingerprint] = useState(false);
  const [showQrModal, setShowQrModal] = useState(false);

  // Phase 2: Call Network & TURN Relay diagnostics state
  const [rtcSummary, setRtcSummary] = useState<RtcConfigSummary | null>(null);
  const [customTurn, setCustomTurn] = useState<CustomTurnSettings>(() => getCustomTurnSettings());
  const [showTurnForm, setShowTurnForm] = useState(false);
  const [testingIce, setTestingIce] = useState(false);
  const [iceResult, setIceResult] = useState<IceDiagnosticResult | null>(null);
  const [turnSaved, setTurnSaved] = useState(false);

  // Phase 3: Privacy Screen Lock PIN state
  const [appLock, setAppLock] = useState<AppLockConfig>(() => getAppLockConfig());
  const [pinInput, setPinInput] = useState('');
  const [pinMsg, setPinMsg] = useState('');

  // Phase 7: Storage Manager & Full Backup Export
  const [showStorageModal, setShowStorageModal] = useState(false);
  const [exportingBackup, setExportingBackup] = useState(false);
  const [backupNotice, setBackupNotice] = useState('');

  const avatarInputRef = useRef<HTMLInputElement | null>(null);

  const qrGrid = useMemo(() => buildVerificationGrid(myKeys.fingerprint), [myKeys.fingerprint]);

  useEffect(() => {
    const onThemeEvent = (e: Event) => {
      const detail = (e as CustomEvent<{ mode: ThemeMode; accent: AccentId }>).detail;
      if (detail) {
        setThemeMode(detail.mode);
        setAccentId(detail.accent);
      }
    };
    window.addEventListener('cipherline-theme-change', onThemeEvent);
    return () => window.removeEventListener('cipherline-theme-change', onThemeEvent);
  }, []);

  useEffect(() => {
    setDisplayName(currentUser.displayName);
    setAbout(currentUser.about);
    setAvatarUrl(currentUser.avatarUrl);
    setDiscoverable(currentUser.discoverable);
  }, [currentUser]);

  useEffect(() => {
    loadUserPreferences(currentUser.uid).then(setPrefs).catch(() => {});
    fetchStarredMessages(currentUser.uid).then(setStarred).catch(() => {});
    loadRtcConfiguration()
      .then(({ summary }) => setRtcSummary(summary))
      .catch(() => {});
  }, [currentUser.uid]);

  const handleSetTheme = (nextMode: ThemeMode, nextAccent: AccentId) => {
    setThemeMode(nextMode);
    setAccentId(nextAccent);
    applyThemePreferences(nextMode, nextAccent);
  };

  const handleAvatarChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const compressed = await compressAvatarToDataUrl(file);
    setAvatarUrl(compressed);
    setSavingProfile(true);
    try {
      await updateProfileInfo(currentUser.uid, displayName, about, compressed, discoverable);
      setProfileSaved(true);
    } finally {
      setSavingProfile(false);
    }
  };

  const handleRemoveAvatar = async () => {
    setAvatarUrl('');
    setSavingProfile(true);
    try {
      await updateProfileInfo(currentUser.uid, displayName, about, '', discoverable);
      setProfileSaved(true);
    } finally {
      setSavingProfile(false);
    }
  };

  const handleSaveProfile = async (e: FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    setProfileSaved(false);
    try {
      await updateProfileInfo(currentUser.uid, displayName, about, avatarUrl, discoverable);
      setProfileSaved(true);
    } finally {
      setSavingProfile(false);
    }
  };

  const handleUpdatePrefs = async (next: UserPreferences) => {
    setPrefs(next);
    setPrefsSaved(false);
    await saveUserPreferences(currentUser.uid, next);
    setPrefsSaved(true);
  };

  const handleSavePassphrase = async (e: FormEvent) => {
    e.preventDefault();
    if (passphrase.trim().length < 6) return;
    setSavingVault(true);
    setVaultSaved(false);
    try {
      await updateSyncPassphrase(currentUser.uid, myKeys, passphrase.trim());
      setPassphrase('');
      setVaultSaved(true);
    } finally {
      setSavingVault(false);
    }
  };

  const copyHandle = async () => {
    try {
      await navigator.clipboard.writeText(`@${currentUser.handle}`);
      setCopiedHandle(true);
      setTimeout(() => setCopiedHandle(false), 2000);
    } catch {
      // ignore
    }
  };

  const copyInvite = async () => {
    try {
      await navigator.clipboard.writeText(
        `Message me securely on CipherLine — search @${currentUser.handle} at ${window.location.origin}`,
      );
      setCopiedInvite(true);
      setTimeout(() => setCopiedInvite(false), 2000);
    } catch {
      // ignore
    }
  };

  const handleToggleBrowserNotifications = async (checked: boolean) => {
    if (!checked) {
      setNotificationsEnabledPref(false);
      setNotifEnabled(false);
      return;
    }
    const perm =
      notifPerm === 'granted' ? 'granted' : await requestBrowserNotificationPermission();
    setNotifPerm(perm);
    if (perm === 'granted') {
      setNotificationsEnabledPref(true);
      setNotifEnabled(true);
      showBackgroundNotification(
        'CipherLine Notifications Active',
        'You will now receive alerts for new messages and incoming calls.',
        'cipherline-test-notif',
        true,
      );
    } else {
      setNotifEnabled(false);
    }
  };

  const copyFingerprint = async () => {
    try {
      await navigator.clipboard.writeText(myKeys.fingerprint);
      setCopiedFingerprint(true);
      setTimeout(() => setCopiedFingerprint(false), 2000);
    } catch {
      // ignore
    }
  };

  const handleRunIceTest = async () => {
    setTestingIce(true);
    try {
      const res = await testIceConnectivity();
      setIceResult(res);
    } finally {
      setTestingIce(false);
    }
  };

  const handleSaveCustomTurn = async (e: FormEvent) => {
    e.preventDefault();
    saveCustomTurnSettings(customTurn);
    setTurnSaved(true);
    setTimeout(() => setTurnSaved(false), 2000);
    const { summary } = await loadRtcConfiguration();
    setRtcSummary(summary);
  };

  const handleToggleProtectIpInCalls = async (nextVal: boolean) => {
    const nextTurn = { ...customTurn, forceRelay: nextVal };
    setCustomTurn(nextTurn);
    saveCustomTurnSettings(nextTurn);
    await handleUpdatePrefs({ ...prefs, protectIpInCalls: nextVal });
    const { summary } = await loadRtcConfiguration();
    setRtcSummary(summary);
  };

  const handleArchiveAllChats = async () => {
    if (archivingAll) return;
    setArchivingAll(true);
    setArchiveAllNotice('');
    try {
      const count = await archiveAllInboxChats(currentUser.uid, inbox);
      setArchiveAllNotice(
        count > 0
          ? `Archived ${count} conversation${count === 1 ? '' : 's'}.`
          : 'All eligible chats are already archived.',
      );
    } finally {
      setArchivingAll(false);
    }
  };

  const handleDownloadAccountInfoReport = () => {
    const json = buildAccountInfoReport({
      user: currentUser,
      prefs,
      devicesCount: devices.length,
      blockedCount: blockedUsers.length,
      chatsCount: inbox.length,
    });
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `cipherline-account-info-${currentUser.handle}-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    setAccountReportNotice('Account info report exported.');
    window.setTimeout(() => setAccountReportNotice(''), 2500);
  };

  const handleSetDefaultWallpaper = (wpId: string) => {
    setDefaultWallpaper(wpId);
    try {
      localStorage.setItem('cipherline_wallpaper', wpId);
    } catch {
      // ignore storage errors
    }
  };

  const handleDownloadFullBackup = async () => {
    if (exportingBackup) return;
    setExportingBackup(true);
    setBackupNotice('');
    try {
      const json = await buildFullAccountBackup({
        currentUser,
        inbox,
        starred,
        broadcasts,
        ensureRoomKey: ensureRoomKeyForChat,
      });
      const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `cipherline-backup-${currentUser.handle}-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      setBackupNotice(
        `Exported ${inbox.length} chats, ${starred.length} starred items, and ${broadcasts.length} broadcast lists.`,
      );
    } catch (err) {
      setBackupNotice(err instanceof Error ? err.message : 'Unable to export backup right now.');
    } finally {
      setExportingBackup(false);
    }
  };

  const filteredStarred = useMemo(() => {
    const q = starredSearch.trim().toLowerCase();
    if (!q) return starred;
    return starred.filter(
      (s) =>
        s.previewText.toLowerCase().includes(q) ||
        s.senderName.toLowerCase().includes(q) ||
        s.chatTitle.toLowerCase().includes(q),
    );
  }, [starred, starredSearch]);

  return (
    <div className="flex-1 h-full overflow-y-auto cl-canvas p-4 sm:p-8">
      <input
        ref={avatarInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={handleAvatarChange}
      />

      <div className="max-w-4xl mx-auto space-y-6 pb-8">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b cl-border">
          <div>
            <h1 className="font-display text-2xl sm:text-[28px] font-bold tracking-tight cl-text">
              Profile &amp; Settings
            </h1>
            <p className="text-sm cl-text-muted mt-0.5">
              Customize your profile, theme colors, privacy preferences, starred messages, and linked devices.
            </p>
          </div>
          <div className="flex items-center gap-2 self-start sm:self-auto flex-wrap">
            <button
              type="button"
              onClick={handleDownloadAccountInfoReport}
              className="min-h-[44px] px-3.5 py-2 rounded-xl cl-surface border cl-border hover:bg-black/5 dark:hover:bg-white/[0.06] text-xs font-semibold cl-text flex items-center gap-2 whitespace-nowrap transition-colors"
            >
              <FileJson className="w-4 h-4 cl-accent-text" />
              <span>Account Report</span>
            </button>
            <button
              type="button"
              onClick={() => setShowQrModal(true)}
              className="min-h-[44px] px-3.5 py-2 rounded-xl cl-surface border cl-border hover:bg-black/5 dark:hover:bg-white/[0.06] text-xs font-semibold cl-accent-text flex items-center gap-2 whitespace-nowrap transition-colors"
            >
              <QrCode className="w-4 h-4" />
              <span>My QR Code</span>
            </button>
            <button
              type="button"
              onClick={onSignOut}
              className="min-h-[44px] px-4 py-2 rounded-xl cl-surface border cl-border hover:bg-black/5 dark:hover:bg-white/[0.06] text-sm font-medium cl-text flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors"
            >
              <LogOut className="w-4 h-4 text-rose-500 dark:text-rose-400" />
              <span>Sign Out</span>
            </button>
          </div>
        </div>

        {accountReportNotice && (
          <div className="px-4 py-2.5 rounded-xl cl-accent-soft border border-[var(--cl-accent)]/35 text-xs font-semibold cl-accent-text">
            {accountReportNotice}
          </div>
        )}

        {/* WhatsApp Settings Section Filter Pills */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
          {(
            [
              { id: 'all', label: 'All Settings' },
              { id: 'account', label: 'Account & Security' },
              { id: 'privacy', label: 'Privacy' },
              { id: 'chats', label: 'Chats & Theme' },
              { id: 'notifications', label: 'Notifications' },
              { id: 'network', label: 'Calls & Storage' },
            ] as const
          ).map((sec) => (
            <button
              key={sec.id}
              type="button"
              onClick={() => setSectionFilter(sec.id)}
              className={`min-h-[34px] px-3.5 py-1.5 rounded-full border text-xs whitespace-nowrap shrink-0 transition-colors ${
                sectionFilter === sec.id
                  ? 'cl-accent-soft border-[var(--cl-accent)]/35 font-semibold'
                  : 'cl-surface cl-border cl-text-muted hover:cl-text font-medium'
              }`}
            >
              {sec.label}
            </button>
          ))}
        </div>

        {onOpenMonetization && (() => {
          const tier = getEffectivePlanTier(entitlement, Boolean(adminMember));
          const resolvedCfg = platformConfig ?? DEFAULT_PLATFORM_CONFIG;
          const maxMb = getEffectiveMaxAttachmentMb(
            resolvedCfg,
            monetizationConfig,
            entitlement,
            Boolean(adminMember),
          );
          const maxGroup = getEffectiveMaxGroupMembers(
            resolvedCfg,
            monetizationConfig,
            entitlement,
            Boolean(adminMember),
          );
          const activeOrg = orgs.find((o) => o.status === 'active') || orgs[0];
          const tierLabel =
            tier === 'enterprise'
              ? 'Enterprise'
              : tier === 'business'
                ? 'Business & Creator'
                : tier === 'pro'
                  ? 'CipherLine Pro'
                  : 'Free Starter';
          return (
            <div className="cl-surface border cl-border rounded-2xl p-4 sm:p-5 space-y-3.5 shadow-xs">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-start gap-3">
                  <div className="w-10 h-10 rounded-xl cl-accent-soft flex items-center justify-center shrink-0">
                    <Crown className="w-5 h-5 cl-accent-text" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <p className="text-sm font-bold cl-text">Plan: {tierLabel}</p>
                      {entitlement?.verifiedBusiness && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md cl-accent-soft border border-[var(--cl-accent)]/30 text-[10px] font-semibold cl-accent-text">
                          <BadgeCheck className="w-3 h-3" />
                          Verified Business
                        </span>
                      )}
                      {activeOrg && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md cl-surface-2 border cl-border text-[10px] font-semibold cl-text">
                          <Building2 className="w-3 h-3 cl-accent-text" />
                          {activeOrg.name}
                        </span>
                      )}
                    </div>
                    <p className="text-xs cl-text-muted mt-0.5 font-mono tabular-nums">
                      {maxMb} MB max upload · {maxGroup} members/group ·{' '}
                      {entitlement?.businessCatalogItems?.length || 0} catalog items ·{' '}
                      {prefs.customLists?.length || 0} CRM labels ·{' '}
                      {entitlement?.unlockedStickerPacks?.length || 0} sticker packs
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onOpenMonetization('plans')}
                  className="min-h-[40px] px-4 rounded-xl cl-accent-bg text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  <CreditCard className="w-3.5 h-3.5" />
                  <span>{tier === 'free' ? 'Upgrade Plan' : 'Manage Billing'}</span>
                </button>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 pt-2 border-t cl-border">
                <button
                  type="button"
                  onClick={() => onOpenMonetization('plans')}
                  className="min-h-[38px] px-3 rounded-xl cl-surface-2 border cl-border hover:opacity-85 text-xs font-medium cl-text flex items-center justify-center gap-1.5"
                >
                  <Crown className="w-3.5 h-3.5 cl-accent-text" />
                  <span>Pro &amp; Plans</span>
                </button>
                <button
                  type="button"
                  onClick={() => onOpenMonetization('business', 'catalog')}
                  className="min-h-[38px] px-3 rounded-xl cl-surface-2 border cl-border hover:opacity-85 text-xs font-medium cl-text flex items-center justify-center gap-1.5"
                >
                  <Store className="w-3.5 h-3.5 cl-accent-text" />
                  <span>Business &amp; Catalog</span>
                </button>
                <button
                  type="button"
                  onClick={() => onOpenMonetization('business', 'automation')}
                  className="min-h-[38px] px-3 rounded-xl cl-surface-2 border cl-border hover:opacity-85 text-xs font-medium cl-text flex items-center justify-center gap-1.5"
                >
                  <Zap className="w-3.5 h-3.5 cl-accent-text" />
                  <span>Automation &amp; Replies</span>
                </button>
                <button
                  type="button"
                  onClick={() => onOpenMonetization('business', 'crm')}
                  className="min-h-[38px] px-3 rounded-xl cl-surface-2 border cl-border hover:opacity-85 text-xs font-medium cl-text flex items-center justify-center gap-1.5"
                >
                  <Tag className="w-3.5 h-3.5 cl-accent-text" />
                  <span>CRM Chat Labels</span>
                </button>
                <button
                  type="button"
                  onClick={() => onOpenMonetization('channels')}
                  className="min-h-[38px] px-3 rounded-xl cl-surface-2 border cl-border hover:opacity-85 text-xs font-medium cl-text flex items-center justify-center gap-1.5"
                >
                  <Radio className="w-3.5 h-3.5 cl-accent-text" />
                  <span>Creator Studio</span>
                </button>
                <button
                  type="button"
                  onClick={() => onOpenMonetization('stickers')}
                  className="min-h-[38px] px-3 rounded-xl cl-surface-2 border cl-border hover:opacity-85 text-xs font-medium cl-text flex items-center justify-center gap-1.5"
                >
                  <Sparkles className="w-3.5 h-3.5 cl-accent-text" />
                  <span>Stickers &amp; Teams</span>
                </button>
              </div>

              <label className="flex items-center justify-between gap-3 pt-2 border-t cl-border cursor-pointer">
                <div>
                  <p className="text-xs font-semibold cl-text">Display CipherLine Pro / Business flair</p>
                  <p className="text-[11px] cl-text-muted">
                    Show your plan badge on your profile and Creator storefront
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={prefs.proShowBadge !== false}
                  onChange={(e) => handleUpdatePrefs({ ...prefs, proShowBadge: e.target.checked })}
                  className="w-4 h-4 accent-[var(--cl-accent)] rounded shrink-0"
                />
              </label>
            </div>
          );
        })()}

        {adminMember && onOpenAdminPanel && (
          <div className="cl-surface border border-[var(--cl-accent)]/35 rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-xs">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl cl-accent-soft flex items-center justify-center shrink-0">
                <ShieldCheck className="w-5 h-5 cl-accent-text" />
              </div>
              <div>
                <p className="text-sm font-bold cl-text">
                  Admin Control Panel ({adminMember.role.replace('_', ' ')})
                </p>
                <p className="text-xs cl-text-muted mt-0.5">
                  Manage users, verify badges, moderate groups &amp; statuses, review reports, and
                  configure live platform controls.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onOpenAdminPanel}
              className="min-h-[42px] px-4 rounded-xl cl-accent-bg text-xs font-semibold flex items-center justify-center gap-2 whitespace-nowrap shrink-0 shadow-sm"
            >
              <ShieldCheck className="w-4 h-4" />
              <span>Open Admin Panel</span>
            </button>
          </div>
        )}

        <div className="grid lg:grid-cols-2 gap-6 items-start">
          {/* Left Column: Profile Card + Chats/Theme Studio + Privacy Matrix */}
          <div className="space-y-6">
            {(sectionFilter === 'all' || sectionFilter === 'account') && (
              <form
                onSubmit={handleSaveProfile}
                className="cl-surface border cl-border rounded-2xl p-5 sm:p-6 space-y-5 shadow-xs"
              >
              {/* Avatar Upload & Quick Invite */}
              <div className="flex flex-col items-center text-center gap-3 pb-4 border-b cl-border">
                <div className="relative group">
                  <Avatar src={avatarUrl} name={displayName} size="xl" />
                  <button
                    type="button"
                    onClick={() => avatarInputRef.current?.click()}
                    aria-label="Change profile photo"
                    className="absolute inset-0 rounded-full bg-black/50 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-white"
                  >
                    <Camera className="w-5 h-5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => avatarInputRef.current?.click()}
                    aria-label="Upload photo"
                    className="absolute -bottom-1 -right-1 w-8 h-8 rounded-full cl-accent-bg border-2 border-[var(--cl-surface)] flex items-center justify-center shadow-md"
                  >
                    <Camera className="w-3.5 h-3.5" />
                  </button>
                </div>

                {avatarUrl && (
                  <button
                    type="button"
                    onClick={handleRemoveAvatar}
                    className="text-xs font-medium text-rose-600 dark:text-rose-300 hover:opacity-80"
                  >
                    Remove photo
                  </button>
                )}

                <div className="space-y-1.5">
                  <h2 className="font-display text-lg font-bold cl-text">{displayName}</h2>
                  <div className="flex items-center justify-center gap-3 flex-wrap">
                    <button
                      type="button"
                      onClick={copyHandle}
                      className="inline-flex items-center gap-1.5 text-xs font-mono cl-accent-text font-semibold hover:opacity-80"
                    >
                      <span>@{currentUser.handle}</span>
                      {copiedHandle ? (
                        <Check className="w-3.5 h-3.5" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={copyInvite}
                      className="inline-flex items-center gap-1.5 text-xs cl-text-muted hover:cl-text font-medium"
                    >
                      <Share2 className="w-3.5 h-3.5 cl-accent-text" />
                      <span>{copiedInvite ? 'Invite copied' : 'Copy invite'}</span>
                    </button>
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium cl-text-muted mb-1.5">
                  Your Name
                </label>
                <input
                  type="text"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  maxLength={80}
                  className="w-full min-h-[44px] cl-surface-2 border cl-border focus:border-[var(--cl-accent)] rounded-xl px-3.5 text-[15px] sm:text-sm cl-text focus:outline-none"
                />
              </div>

              <div className="space-y-2">
                <label className="block text-xs font-medium cl-text-muted">About</label>
                <input
                  type="text"
                  value={about}
                  onChange={(e) => setAbout(e.target.value)}
                  maxLength={180}
                  className="w-full min-h-[44px] cl-surface-2 border cl-border focus:border-[var(--cl-accent)] rounded-xl px-3.5 text-[15px] sm:text-sm cl-text focus:outline-none"
                />
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {ABOUT_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setAbout(preset)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border transition-colors ${
                        about === preset
                          ? 'cl-accent-soft border-[var(--cl-accent)]/40'
                          : 'cl-surface-2 cl-border cl-text-muted hover:cl-text'
                      }`}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-between pt-2">
                <span className="text-xs cl-accent-text font-medium">
                  {profileSaved && (
                    <span className="flex items-center gap-1">
                      <Check className="w-3.5 h-3.5" /> Saved
                    </span>
                  )}
                </span>
                <button
                  type="submit"
                  disabled={savingProfile || !displayName.trim()}
                  className="min-h-[42px] px-5 py-2 rounded-xl cl-accent-bg disabled:opacity-50 text-xs font-semibold shadow-sm"
                >
                  {savingProfile ? 'Saving...' : 'Save Profile'}
                </button>
              </div>
            </form>
            )}

            {/* Chats, Appearance & Theme Studio */}
            {(sectionFilter === 'all' || sectionFilter === 'chats') && (
            <div className="cl-surface border cl-border rounded-2xl p-5 space-y-4 shadow-xs">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Palette className="w-4 h-4 cl-accent-text" />
                  <h3 className="font-display text-sm font-bold cl-text">
                    Appearance &amp; Theme Studio
                  </h3>
                </div>
                <span className="text-[11px] cl-text-subtle">Applies instantly</span>
              </div>

              {/* Light / Dark Mode Switch */}
              <div className="grid grid-cols-2 gap-2 p-1 rounded-xl cl-surface-2 border cl-border">
                <button
                  type="button"
                  onClick={() => handleSetTheme('dark', accentId)}
                  className={`min-h-[40px] rounded-lg text-xs font-semibold flex items-center justify-center gap-2 transition-all ${
                    themeMode === 'dark'
                      ? 'cl-accent-bg shadow-xs'
                      : 'cl-text-muted hover:cl-text'
                  }`}
                >
                  <Moon className="w-3.5 h-3.5" />
                  <span>Dark Nocturne</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleSetTheme('light', accentId)}
                  className={`min-h-[40px] rounded-lg text-xs font-semibold flex items-center justify-center gap-2 transition-all ${
                    themeMode === 'light'
                      ? 'cl-accent-bg shadow-xs'
                      : 'cl-text-muted hover:cl-text'
                  }`}
                >
                  <Sun className="w-3.5 h-3.5" />
                  <span>Arctic Light</span>
                </button>
              </div>

              {/* Accent Presets */}
              <div className="space-y-2">
                <p className="text-xs font-medium cl-text-muted">Accent Palette &amp; Bubble Tone</p>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {ACCENT_PRESETS.map((preset) => {
                    const selected = accentId === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => handleSetTheme(themeMode, preset.id)}
                        className={`min-h-[48px] px-2.5 py-2 rounded-xl border flex items-center gap-2 text-left transition-all ${
                          selected
                            ? 'cl-accent-soft border-[var(--cl-accent)]/50 shadow-xs'
                            : 'cl-surface-2 cl-border cl-text-muted hover:cl-text'
                        }`}
                      >
                        <span
                          className="w-4 h-4 rounded-full shrink-0 ring-2 ring-white/25"
                          style={{ backgroundColor: preset.swatch }}
                        />
                        <span className="text-[11px] font-semibold leading-tight truncate">
                          {preset.label}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Chat Text Size & Enter Key Behavior */}
              <div className="pt-3 border-t cl-border space-y-3">
                <div className="space-y-1.5">
                  <p className="text-xs font-medium cl-text-muted">Message Font Size</p>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(
                      [
                        { id: 'compact', label: 'Small' },
                        { id: 'standard', label: 'Medium' },
                        { id: 'large', label: 'Large' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          setChatTextSize(opt.id);
                          setStoredChatTextSize(opt.id);
                        }}
                        className={`min-h-[38px] rounded-xl text-xs font-semibold border transition-colors ${
                          chatTextSize === opt.id
                            ? 'cl-accent-soft border-[var(--cl-accent)]/40'
                            : 'cl-surface-2 cl-border cl-text-muted hover:cl-text'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <label className="flex items-center justify-between gap-3 pt-1 cursor-pointer">
                  <div>
                    <p className="text-sm font-medium cl-text">Enter is send</p>
                    <p className="text-xs cl-text-muted">
                      Enter sends message (off uses Enter for new line)
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={enterToSend}
                    onChange={(e) => {
                      const next = e.target.checked;
                      setEnterToSend(next);
                      setStoredEnterToSend(next);
                    }}
                    className="w-5 h-5 accent-[var(--cl-accent)] rounded shrink-0"
                  />
                </label>

                {/* Default Chat Wallpaper */}
                <div className="pt-3 border-t cl-border space-y-2">
                  <div className="flex items-center gap-1.5 text-xs font-medium cl-text-muted">
                    <ImageIcon className="w-3.5 h-3.5 cl-accent-text" />
                    <span>Default Chat Wallpaper</span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {DEFAULT_WALLPAPERS.map((wp) => (
                      <button
                        key={wp.id}
                        type="button"
                        onClick={() => handleSetDefaultWallpaper(wp.id)}
                        className={`min-h-[42px] px-2.5 py-2 rounded-xl border text-left flex items-center gap-2 transition-all ${
                          defaultWallpaper === wp.id
                            ? 'cl-accent-soft border-[var(--cl-accent)]/50 font-semibold shadow-xs'
                            : 'cl-surface-2 cl-border cl-text-muted hover:cl-text'
                        }`}
                      >
                        <span
                          className="w-5 h-5 rounded-md shrink-0 border border-white/20 shadow-xs"
                          style={{ background: wp.preview }}
                        />
                        <span className="text-[11px] truncate">{wp.label}</span>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Chat Archive & Shortcuts */}
                <div className="pt-3 border-t cl-border space-y-3">
                  <label className="flex items-center justify-between gap-3 cursor-pointer">
                    <div>
                      <p className="text-sm font-medium cl-text">Keep chats archived</p>
                      <p className="text-xs cl-text-muted">
                        Archived chats stay in the Archived folder when new messages arrive
                      </p>
                    </div>
                    <input
                      type="checkbox"
                      checked={prefs.keepArchived !== false}
                      onChange={(e) => handleUpdatePrefs({ ...prefs, keepArchived: e.target.checked })}
                      className="w-5 h-5 accent-[var(--cl-accent)] rounded shrink-0"
                    />
                  </label>

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={archivingAll}
                        onClick={handleArchiveAllChats}
                        className="min-h-[38px] px-3.5 rounded-xl cl-surface-2 border cl-border hover:opacity-85 disabled:opacity-50 text-xs font-semibold cl-text flex items-center gap-2"
                      >
                        <Archive className="w-3.5 h-3.5 cl-accent-text" />
                        <span>{archivingAll ? 'Archiving...' : 'Archive All Chats'}</span>
                      </button>
                      {onOpenShortcuts && (
                        <button
                          type="button"
                          onClick={onOpenShortcuts}
                          className="min-h-[38px] px-3.5 rounded-xl cl-surface-2 border cl-border hover:opacity-85 text-xs font-semibold cl-text flex items-center gap-2"
                        >
                          <Keyboard className="w-3.5 h-3.5 cl-accent-text" />
                          <span>Keyboard Shortcuts (?)</span>
                        </button>
                      )}
                    </div>
                    {archiveAllNotice && (
                      <span className="text-xs cl-accent-text font-medium">{archiveAllNotice}</span>
                    )}
                  </div>
                </div>
              </div>
            </div>
            )}

            {/* Privacy & Notifications */}
            {(sectionFilter === 'all' || sectionFilter === 'privacy' || sectionFilter === 'notifications') && (
            <div className="cl-surface border cl-border rounded-2xl p-5 space-y-4 shadow-xs">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-display text-sm font-bold cl-text">Privacy &amp; Notifications</h3>
                {prefsSaved && <span className="text-xs cl-accent-text font-medium">Synced</span>}
              </div>

              <div className="p-3 rounded-xl cl-surface-2 border cl-border flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <Bell className="w-4 h-4 cl-accent-text shrink-0" />
                  <div className="min-w-0">
                    <p className="text-sm font-medium cl-text">Device &amp; lock-screen alerts</p>
                    <p className="text-xs cl-text-muted">
                      {notifPerm === 'unsupported'
                        ? 'Not supported on this browser'
                        : notifPerm === 'denied'
                          ? 'Blocked in browser settings — allow notifications to enable'
                          : notifEnabled
                            ? 'Active for background messages & incoming calls'
                            : 'Tap to enable alerts for messages and calls'}
                    </p>
                  </div>
                </div>
                {notifPerm !== 'unsupported' && notifPerm !== 'denied' && (
                  <input
                    type="checkbox"
                    checked={notifEnabled}
                    onChange={(e) => handleToggleBrowserNotifications(e.target.checked)}
                    aria-label="Enable device notifications"
                    className="w-5 h-5 accent-[var(--cl-accent)] rounded shrink-0"
                  />
                )}
              </div>

              <div className="flex items-center justify-between gap-3">
                <PWAInstallButton />
              </div>

              {/* Granular WhatsApp Visibility Matrix */}
              {(sectionFilter === 'all' || sectionFilter === 'privacy') && (
                <div className="pt-2 border-t cl-border space-y-3">
                  <div className="flex items-center gap-2 text-xs font-semibold cl-text-muted">
                    <Eye className="w-3.5 h-3.5 cl-accent-text" />
                    <span>Who can see my personal info</span>
                  </div>

                  {(
                    [
                      {
                        key: 'lastSeenVisibility' as const,
                        label: 'Last seen & online',
                        value: prefs.lastSeenVisibility || (prefs.showOnlineStatus ? 'everyone' : 'nobody'),
                      },
                      {
                        key: 'profilePhotoVisibility' as const,
                        label: 'Profile photo',
                        value: prefs.profilePhotoVisibility || 'everyone',
                      },
                      {
                        key: 'aboutVisibility' as const,
                        label: 'About status',
                        value: prefs.aboutVisibility || 'everyone',
                      },
                      {
                        key: 'groupsAddVisibility' as const,
                        label: 'Who can add me to groups',
                        value: prefs.groupsAddVisibility || 'everyone',
                      },
                    ] as const
                  ).map((row) => (
                    <div key={row.key} className="space-y-1.5">
                      <p className="text-xs font-medium cl-text">{row.label}</p>
                      <div className="grid grid-cols-3 gap-1.5">
                        {VISIBILITY_OPTIONS.map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() =>
                              handleUpdatePrefs({
                                ...prefs,
                                [row.key]: opt.id,
                                ...(row.key === 'lastSeenVisibility'
                                  ? { showOnlineStatus: opt.id !== 'nobody' }
                                  : {}),
                              })
                            }
                            className={`min-h-[34px] rounded-lg text-[11px] font-semibold border transition-colors ${
                              row.value === opt.id
                                ? 'cl-accent-soft border-[var(--cl-accent)]/40'
                                : 'cl-surface-2 cl-border cl-text-muted hover:cl-text'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}

                  <div className="space-y-1.5">
                    <div className="flex items-center gap-1.5 text-xs font-medium cl-text">
                      <UserCheck className="w-3.5 h-3.5 cl-accent-text" />
                      <span>Status updates privacy</span>
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      {(
                        [
                          { id: 'contacts', label: 'My contacts' },
                          { id: 'only_share', label: 'Only share with selected' },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => handleUpdatePrefs({ ...prefs, statusPrivacy: opt.id })}
                          className={`min-h-[34px] rounded-lg text-[11px] font-semibold border transition-colors ${
                            (prefs.statusPrivacy || 'contacts') === opt.id
                              ? 'cl-accent-soft border-[var(--cl-accent)]/40'
                              : 'cl-surface-2 cl-border cl-text-muted hover:cl-text'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              <label className="flex items-center justify-between gap-3 py-1 cursor-pointer">
                <div>
                  <p className="text-sm font-medium cl-text">Read receipts</p>
                  <p className="text-xs cl-text-muted">Show double-check read indicators</p>
                </div>
                <input
                  type="checkbox"
                  checked={prefs.readReceipts}
                  onChange={(e) =>
                    handleUpdatePrefs({ ...prefs, readReceipts: e.target.checked })
                  }
                  className="w-5 h-5 accent-[var(--cl-accent)] rounded"
                />
              </label>

              <label className="flex items-center justify-between gap-3 py-1 cursor-pointer">
                <div className="flex items-center gap-2">
                  <PhoneOff className="w-4 h-4 cl-accent-text shrink-0" />
                  <div>
                    <p className="text-sm font-medium cl-text">Silence unknown callers</p>
                    <p className="text-xs cl-text-muted">
                      Mute ringtones for callers outside your chats &amp; directory contacts
                    </p>
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={Boolean(prefs.silenceUnknownCallers)}
                  onChange={(e) =>
                    handleUpdatePrefs({ ...prefs, silenceUnknownCallers: e.target.checked })
                  }
                  className="w-5 h-5 accent-[var(--cl-accent)] rounded shrink-0"
                />
              </label>

              <label className="flex items-center justify-between gap-3 py-1 cursor-pointer">
                <div className="flex items-center gap-2">
                  <Shield className="w-4 h-4 cl-accent-text shrink-0" />
                  <div>
                    <p className="text-sm font-medium cl-text">Protect IP address in calls</p>
                    <p className="text-xs cl-text-muted">
                      Relay calls through TURN server when configured to hide peer IP
                    </p>
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={Boolean(prefs.protectIpInCalls)}
                  onChange={(e) => handleToggleProtectIpInCalls(e.target.checked)}
                  className="w-5 h-5 accent-[var(--cl-accent)] rounded shrink-0"
                />
              </label>

              <label className="flex items-center justify-between gap-3 py-1 cursor-pointer">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 cl-accent-text shrink-0" />
                  <div>
                    <p className="text-sm font-medium cl-text">Security notifications</p>
                    <p className="text-xs cl-text-muted">
                      Notify when a contact&apos;s end-to-end encryption code changes
                    </p>
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={prefs.securityNotifications !== false}
                  onChange={(e) =>
                    handleUpdatePrefs({ ...prefs, securityNotifications: e.target.checked })
                  }
                  className="w-5 h-5 accent-[var(--cl-accent)] rounded shrink-0"
                />
              </label>

              <label className="flex items-center justify-between gap-3 py-1 cursor-pointer">
                <div>
                  <p className="text-sm font-medium cl-text">Discoverable in directory</p>
                  <p className="text-xs cl-text-muted">Allow others to find you by name or @handle</p>
                </div>
                <input
                  type="checkbox"
                  checked={discoverable}
                  onChange={async (e) => {
                    const next = e.target.checked;
                    setDiscoverable(next);
                    await updateProfileInfo(currentUser.uid, displayName, about, avatarUrl, next);
                  }}
                  className="w-5 h-5 accent-[var(--cl-accent)] rounded"
                />
              </label>

              <label className="flex items-center justify-between gap-3 py-1 cursor-pointer">
                <div className="flex items-center gap-2">
                  <Volume2 className="w-4 h-4 cl-accent-text shrink-0" />
                  <div>
                    <p className="text-sm font-medium cl-text">Message chime sounds</p>
                    <p className="text-xs cl-text-muted">Play a soft tone on incoming chats</p>
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={soundEnabled}
                  onChange={(e) => {
                    const next = e.target.checked;
                    setSoundEnabled(next);
                    localStorage.setItem('cl_sound_enabled', next ? 'true' : 'false');
                  }}
                  className="w-5 h-5 accent-[var(--cl-accent)] rounded"
                />
              </label>

              <div className="pt-2 border-t cl-border space-y-2">
                <p className="text-xs font-medium cl-text-muted">
                  Default disappearing timer for new chats
                </p>
                <div className="grid grid-cols-4 gap-1.5">
                  {[
                    { label: 'Off', sec: 0 },
                    { label: '5m', sec: 300 },
                    { label: '24h', sec: 86400 },
                    { label: '7d', sec: 604800 },
                  ].map((opt) => (
                    <button
                      key={opt.sec}
                      type="button"
                      onClick={() =>
                        handleUpdatePrefs({ ...prefs, defaultDisappearingSeconds: opt.sec })
                      }
                      className={`min-h-[38px] rounded-lg text-xs font-semibold border transition-colors ${
                        prefs.defaultDisappearingSeconds === opt.sec
                          ? 'cl-accent-soft border-[var(--cl-accent)]/40'
                          : 'cl-surface-2 cl-border cl-text-muted hover:cl-text'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Privacy Screen Lock PIN */}
              <div className="pt-3 border-t cl-border space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Lock className="w-4 h-4 cl-accent-text shrink-0" />
                    <div>
                      <p className="text-sm font-medium cl-text">App Screen Lock (PIN)</p>
                      <p className="text-xs cl-text-muted">
                        Require a 4–8 digit PIN to view messages on this device
                      </p>
                    </div>
                  </div>
                  {appLock.enabled && (
                    <button
                      type="button"
                      onClick={onLockNow}
                      className="min-h-[34px] px-3 rounded-lg cl-accent-soft border border-[var(--cl-accent)]/35 text-xs font-semibold whitespace-nowrap"
                    >
                      Lock Now
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <input
                    type="password"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    value={pinInput}
                    onChange={(e) => {
                      setPinMsg('');
                      setPinInput(e.target.value.replace(/\D/g, '').slice(0, 8));
                    }}
                    placeholder={appLock.enabled ? 'Enter new 4–8 digit PIN' : 'Set 4–8 digit PIN'}
                    className="flex-1 min-h-[40px] cl-surface-2 border cl-border focus:border-[var(--cl-accent)] rounded-xl px-3 text-[15px] sm:text-xs font-mono cl-text placeholder:text-slate-500 focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={pinInput.length < 4}
                    onClick={async () => {
                      try {
                        const cfg = await enableAppLockPin(pinInput, appLock.autoLockMs);
                        setAppLock(cfg);
                        setPinInput('');
                        setPinMsg('Screen lock PIN active');
                      } catch (err) {
                        setPinMsg(err instanceof Error ? err.message : 'Invalid PIN');
                      }
                    }}
                    className="min-h-[40px] px-3.5 rounded-xl cl-accent-bg disabled:opacity-40 text-xs font-semibold whitespace-nowrap"
                  >
                    {appLock.enabled ? 'Update PIN' : 'Enable PIN'}
                  </button>
                </div>

                {appLock.enabled && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs cl-text-muted">Auto-lock after</span>
                      <button
                        type="button"
                        onClick={() => {
                          setAppLock(disableAppLockPin());
                          setPinMsg('Screen lock disabled');
                        }}
                        className="text-xs font-medium text-rose-600 dark:text-rose-300 hover:opacity-80"
                      >
                        Turn off PIN lock
                      </button>
                    </div>
                    <div className="grid grid-cols-4 gap-1.5">
                      {[
                        { label: 'On hide', ms: -1 },
                        { label: '1 min', ms: 60000 },
                        { label: '5 min', ms: 300000 },
                        { label: 'Manual', ms: 0 },
                      ].map((opt) => (
                        <button
                          key={opt.ms}
                          type="button"
                          onClick={() => setAppLock(updateAppLockTimeout(opt.ms))}
                          className={`min-h-[34px] rounded-lg text-[11px] font-semibold border transition-colors ${
                            appLock.autoLockMs === opt.ms
                              ? 'cl-accent-soft border-[var(--cl-accent)]/40'
                              : 'cl-surface-2 cl-border cl-text-muted hover:cl-text'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {pinMsg && <p className="text-xs cl-accent-text font-medium">{pinMsg}</p>}
              </div>

              {/* Blocked Contacts */}
              <div className="pt-3 border-t cl-border space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Ban className="w-4 h-4 text-rose-500 dark:text-rose-400 shrink-0" />
                    <span className="text-sm font-medium cl-text">
                      Blocked Contacts ({blockedUsers.length})
                    </span>
                  </div>
                </div>
                {blockedUsers.length === 0 ? (
                  <p className="text-xs cl-text-muted">
                    No blocked contacts. You can block any 1:1 chat from its top menu or Contact Info.
                  </p>
                ) : (
                  <div className="divide-y cl-border max-h-48 overflow-y-auto rounded-xl cl-surface-2 border cl-border">
                    {blockedUsers.map((bu) => (
                      <div
                        key={bu.blockedUid}
                        className="px-3 py-2 flex items-center justify-between gap-2.5"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <Avatar src={bu.avatarUrl} name={bu.displayName} size="sm" />
                          <div className="min-w-0">
                            <p className="text-xs font-semibold cl-text truncate">
                              {bu.displayName}
                            </p>
                            {bu.handle && (
                              <p className="text-[11px] font-mono cl-text-muted truncate">
                                @{bu.handle}
                              </p>
                            )}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => unblockUser(currentUser.uid, bu.blockedUid)}
                          className="min-h-[34px] px-3 rounded-lg cl-surface border cl-border hover:opacity-85 text-xs font-semibold cl-accent-text shrink-0"
                        >
                          Unblock
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
            )}
          </div>

          {/* Right Column: Starred Messages + Linked Devices + Key Backup */}
          <div className="space-y-6">
            {/* Starred Messages */}
            {(sectionFilter === 'all' || sectionFilter === 'chats') && (
            <div className="cl-surface border cl-border rounded-2xl p-5 space-y-3 shadow-xs">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-display text-sm font-bold cl-text">
                  <Star className="w-4 h-4 text-amber-500 dark:text-amber-400" />
                  <span>Starred Messages ({starred.length})</span>
                </div>
              </div>

              {starred.length > 0 && (
                <div className="relative">
                  <Search className="w-3.5 h-3.5 cl-text-subtle absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={starredSearch}
                    onChange={(e) => setStarredSearch(e.target.value)}
                    placeholder="Filter starred messages..."
                    className="w-full min-h-[38px] cl-surface-2 border cl-border rounded-xl pl-8 pr-3 text-[15px] sm:text-xs cl-text placeholder:text-slate-500 focus:outline-none"
                  />
                </div>
              )}

              {filteredStarred.length === 0 ? (
                <p className="text-xs cl-text-muted">
                  {starred.length === 0
                    ? 'Star important messages inside any chat to keep quick bookmarks here.'
                    : 'No starred messages match your search.'}
                </p>
              ) : (
                <div className="divide-y cl-border max-h-60 overflow-y-auto">
                  {filteredStarred.map((item) => (
                    <div
                      key={item.messageId}
                      className="py-2 flex items-center justify-between gap-2 hover:bg-black/[0.03] dark:hover:bg-white/[0.03] rounded-lg px-2"
                    >
                      <button
                        type="button"
                        onClick={() => onJumpToChat(item.chatId)}
                        className="flex-1 min-w-0 text-left"
                      >
                        <p className="text-xs font-semibold cl-accent-text truncate">
                          {item.senderName} · {item.chatTitle}
                        </p>
                        <p className="text-xs cl-text truncate mt-0.5">{item.previewText}</p>
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          setStarred((prev) => prev.filter((x) => x.messageId !== item.messageId));
                          await unstarMessageById(currentUser.uid, item.messageId);
                        }}
                        title="Remove star"
                        aria-label="Unstar message"
                        className="min-h-[36px] min-w-[36px] rounded-lg text-amber-500 dark:text-amber-400 hover:text-rose-500 dark:hover:text-rose-300 flex items-center justify-center shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
            )}

            {/* Linked Devices */}
            {(sectionFilter === 'all' || sectionFilter === 'account') && (
            <div className="cl-surface border cl-border rounded-2xl overflow-hidden shadow-xs">
              <div className="relative h-32 bg-slate-900">
                <img
                  src="/src/assets/images/cross_device_sync_1797137952440.jpg"
                  alt="Linked desktop and mobile devices"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover opacity-80"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/35 to-transparent" />
                <div className="absolute bottom-3 left-5 right-5 flex items-center justify-between">
                  <span className="font-display text-sm font-bold text-white">
                    Linked Devices ({devices.length})
                  </span>
                  <span className="text-xs font-mono text-emerald-300">Multi-device sync</span>
                </div>
              </div>

              <div className="p-5 divide-y cl-border">
                {devices.map((dev) => {
                  const isCurrent = dev.deviceId === currentDeviceId;
                  return (
                    <div
                      key={dev.deviceId}
                      className="py-2.5 first:pt-0 last:pb-0 flex items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-9 h-9 rounded-xl cl-surface-2 border cl-border flex items-center justify-center shrink-0">
                          {dev.platform === 'mobile' ? (
                            <Smartphone className="w-4 h-4 cl-accent-text" />
                          ) : (
                            <Laptop className="w-4 h-4 cl-accent-text" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs font-semibold cl-text truncate">
                            {dev.label}
                            {isCurrent ? ' (This device)' : ''}
                          </p>
                          <p className="text-[11px] cl-text-muted">
                            {dev.platform === 'mobile' ? 'Mobile' : 'Desktop'} · Synced
                          </p>
                        </div>
                      </div>
                      {!isCurrent && (
                        <button
                          type="button"
                          onClick={() => revokeDeviceSession(currentUser.uid, dev.deviceId)}
                          title="Unlink device"
                          className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg cl-text-muted hover:text-rose-500"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
            )}

            {/* Key Backup Passphrase */}
            {(sectionFilter === 'all' || sectionFilter === 'account') && (
            <form
              onSubmit={handleSavePassphrase}
              className="cl-surface border cl-border rounded-2xl p-5 space-y-3 shadow-xs"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-display text-sm font-bold cl-text">
                  <ShieldCheck className="w-4 h-4 cl-accent-text" />
                  <span>End-to-End Encrypted Backup</span>
                </div>
                <button
                  type="button"
                  onClick={copyFingerprint}
                  className="text-xs font-mono cl-accent-text font-semibold hover:opacity-80 flex items-center gap-1"
                >
                  {copiedFingerprint ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedFingerprint ? 'Copied' : 'Copy key'}</span>
                </button>
              </div>
              <p className="text-xs cl-text-muted">
                Fingerprint:{' '}
                <span className="font-mono cl-accent-text font-medium">{myKeys.fingerprint}</span>
              </p>

              <div className="relative">
                <KeyRound className="w-4 h-4 cl-text-subtle absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="password"
                  value={passphrase}
                  onChange={(e) => setPassphrase(e.target.value)}
                  placeholder="Set sync passphrase (min 6 chars)"
                  className="w-full min-h-[42px] cl-surface-2 border cl-border focus:border-[var(--cl-accent)] rounded-xl pl-10 pr-3.5 text-[15px] sm:text-sm cl-text placeholder:text-slate-500 focus:outline-none"
                />
              </div>

              <div className="flex items-center justify-between gap-3">
                <span className="text-xs cl-accent-text font-medium">
                  {vaultSaved && 'Backup passphrase updated'}
                </span>
                <button
                  type="submit"
                  disabled={savingVault || passphrase.trim().length < 6}
                  className="min-h-[40px] px-4 rounded-xl cl-accent-soft border border-[var(--cl-accent)]/35 disabled:opacity-40 text-xs font-semibold"
                >
                  {savingVault ? 'Encrypting...' : 'Save Passphrase'}
                </button>
              </div>
            </form>
            )}

            {/* Storage, Data Usage, Broadcasts & Full Backup */}
            {(sectionFilter === 'all' || sectionFilter === 'network' || sectionFilter === 'chats') && (
            <div className="cl-surface border cl-border rounded-2xl p-5 space-y-4 shadow-xs">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-display text-sm font-bold cl-text">
                  <HardDrive className="w-4 h-4 cl-accent-text" />
                  <span>Storage, Broadcasts &amp; Backup</span>
                </div>
                <span className="text-xs font-mono cl-text-muted tabular-nums">
                  {inbox.length} chats
                </span>
              </div>

              <p className="text-xs cl-text-muted leading-relaxed">
                Inspect encrypted storage across conversations, clear local media caches, manage
                private 1-to-many broadcast lists, or export your decrypted archive to JSON.
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setShowStorageModal(true)}
                  className="min-h-[42px] px-3.5 rounded-xl cl-surface-2 border cl-border hover:bg-black/5 dark:hover:bg-white/[0.06] text-xs font-semibold cl-text flex items-center justify-center gap-2"
                >
                  <HardDrive className="w-4 h-4 cl-accent-text" />
                  <span>Manage Storage</span>
                </button>

                <button
                  type="button"
                  onClick={onOpenBroadcasts}
                  className="min-h-[42px] px-3.5 rounded-xl cl-surface-2 border cl-border hover:bg-black/5 dark:hover:bg-white/[0.06] text-xs font-semibold cl-text flex items-center justify-center gap-2"
                >
                  <Megaphone className="w-4 h-4 cl-accent-text" />
                  <span>Broadcast Lists ({broadcasts.length})</span>
                </button>
              </div>

              <button
                type="button"
                onClick={handleDownloadFullBackup}
                disabled={exportingBackup}
                className="w-full min-h-[42px] px-4 rounded-xl cl-accent-bg disabled:opacity-50 text-xs font-semibold flex items-center justify-center gap-2 shadow-xs"
              >
                <Download className="w-4 h-4" />
                <span>
                  {exportingBackup
                    ? 'Decrypting & Packaging Archive...'
                    : 'Download Full Account Backup (.json)'}
                </span>
              </button>

              {backupNotice && <p className="text-xs cl-accent-text font-medium">{backupNotice}</p>}
            </div>
            )}

            {/* Call Network & TURN Relay Diagnostics */}
            {(sectionFilter === 'all' || sectionFilter === 'network') && (
            <div className="cl-surface border cl-border rounded-2xl p-5 space-y-4 shadow-xs">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-display text-sm font-bold cl-text">
                  <Radio className="w-4 h-4 cl-accent-text" />
                  <span>Call Network &amp; TURN Relay</span>
                </div>
                <span className="text-xs font-mono cl-text-muted">
                  {rtcSummary?.hasServerTurn
                    ? 'Server TURN Active'
                    : rtcSummary?.hasCustomTurn
                      ? 'Custom TURN Active'
                      : 'Public STUN'}
                </span>
              </div>

              <p className="text-xs cl-text-muted leading-relaxed">
                Group calls connect peer-to-peer over encrypted WebRTC media streams. Configure a
                TURN relay server or run an ICE probe to verify connections behind strict mobile or
                corporate firewalls.
              </p>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleRunIceTest}
                  disabled={testingIce}
                  className="min-h-[42px] px-4 rounded-xl cl-accent-bg disabled:opacity-50 text-xs font-semibold flex items-center gap-2 shadow-xs"
                >
                  <Activity className="w-4 h-4" />
                  <span>{testingIce ? 'Probing ICE / TURN...' : 'Test Call Network'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowTurnForm((v) => !v)}
                  className="min-h-[42px] px-3.5 rounded-xl cl-surface-2 border cl-border hover:bg-black/5 dark:hover:bg-white/[0.06] text-xs font-medium cl-text"
                >
                  {showTurnForm ? 'Hide Custom TURN' : 'Configure Custom TURN'}
                </button>
              </div>

              {iceResult && (
                <div className="pt-3 border-t cl-border space-y-1.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold cl-text">
                      {iceResult.status === 'turn-ready'
                        ? 'TURN Relay Verified'
                        : iceResult.status === 'p2p-stun-ready'
                          ? 'STUN P2P Reachable'
                          : iceResult.status === 'local-only'
                            ? 'Local Network Only'
                            : 'Probe Failed'}
                    </span>
                    <span className="font-mono tabular-nums cl-accent-text">
                      {iceResult.gatherMs} ms
                    </span>
                  </div>
                  <p className="cl-text-muted">{iceResult.detail}</p>
                  <p className="font-mono tabular-nums text-[11px] cl-text-subtle">
                    Host: {iceResult.hostCandidates} · STUN: {iceResult.srflxCandidates} · Relay:{' '}
                    {iceResult.relayCandidates}
                    {iceResult.publicIpDetected ? ` · Public IP: ${iceResult.publicIpDetected}` : ''}
                  </p>
                </div>
              )}

              {showTurnForm && (
                <form
                  onSubmit={handleSaveCustomTurn}
                  className="pt-3 border-t cl-border space-y-3 text-xs"
                >
                  <label className="flex items-center justify-between gap-3 cursor-pointer">
                    <span className="font-medium cl-text">Enable custom TURN server</span>
                    <input
                      type="checkbox"
                      checked={customTurn.enabled}
                      onChange={(e) =>
                        setCustomTurn((prev) => ({ ...prev, enabled: e.target.checked }))
                      }
                      className="w-4 h-4 accent-[var(--cl-accent)] rounded"
                    />
                  </label>
                  <input
                    type="text"
                    value={customTurn.urls}
                    onChange={(e) => setCustomTurn((prev) => ({ ...prev, urls: e.target.value }))}
                    placeholder="turn:your-turn.example.com:3478,turns:your-turn.example.com:5349"
                    className="w-full min-h-[40px] cl-surface-2 border cl-border rounded-xl px-3 text-xs cl-text placeholder:text-slate-500 focus:outline-none focus:border-[var(--cl-accent)]"
                  />
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={customTurn.username}
                      onChange={(e) =>
                        setCustomTurn((prev) => ({ ...prev, username: e.target.value }))
                      }
                      placeholder="TURN username"
                      className="w-full min-h-[40px] cl-surface-2 border cl-border rounded-xl px-3 text-xs cl-text placeholder:text-slate-500 focus:outline-none focus:border-[var(--cl-accent)]"
                    />
                    <input
                      type="password"
                      value={customTurn.credential}
                      onChange={(e) =>
                        setCustomTurn((prev) => ({ ...prev, credential: e.target.value }))
                      }
                      placeholder="TURN credential"
                      className="w-full min-h-[40px] cl-surface-2 border cl-border rounded-xl px-3 text-xs cl-text placeholder:text-slate-500 focus:outline-none focus:border-[var(--cl-accent)]"
                    />
                  </div>
                  <label className="flex items-center justify-between gap-3 cursor-pointer">
                    <div>
                      <p className="font-medium cl-text">Force relay mode (hide IP)</p>
                      <p className="text-[11px] cl-text-muted">
                        Route all call media strictly through TURN when configured
                      </p>
                    </div>
                    <input
                      type="checkbox"
                      checked={customTurn.forceRelay}
                      onChange={(e) =>
                        setCustomTurn((prev) => ({ ...prev, forceRelay: e.target.checked }))
                      }
                      className="w-4 h-4 accent-[var(--cl-accent)] rounded"
                    />
                  </label>
                  <div className="flex items-center justify-between">
                    <span className="cl-accent-text font-medium">
                      {turnSaved ? 'TURN settings saved' : ''}
                    </span>
                    <button
                      type="submit"
                      className="min-h-[38px] px-4 rounded-xl cl-accent-soft border border-[var(--cl-accent)]/35 font-semibold"
                    >
                      Save Relay Config
                    </button>
                  </div>
                </form>
              )}
            </div>
            )}

            {onOpenSupportReport && (
              <div className="cl-surface border cl-border rounded-2xl p-5 flex items-center justify-between gap-3 shadow-xs">
                <div className="min-w-0">
                  <p className="text-sm font-bold cl-text flex items-center gap-2">
                    <Flag className="w-4 h-4 cl-accent-text" />
                    <span>Help, Safety &amp; Support</span>
                  </p>
                  <p className="text-xs cl-text-muted mt-0.5">
                    Send a bug report, abuse concern, or feedback directly to the admin team.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onOpenSupportReport}
                  className="min-h-[40px] px-3.5 rounded-xl cl-surface-2 border cl-border hover:opacity-85 text-xs font-semibold cl-text whitespace-nowrap shrink-0"
                >
                  Contact Support
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* My Profile & Safety Verification QR Modal */}
      {showQrModal && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setShowQrModal(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm cl-surface border cl-border rounded-t-3xl sm:rounded-2xl p-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] text-center space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <span className="font-display text-sm font-bold cl-text">
                Contact Card &amp; Security
              </span>
              <button
                type="button"
                onClick={() => setShowQrModal(false)}
                className="min-h-[36px] min-w-[36px] rounded-lg cl-text-muted hover:cl-text flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex flex-col items-center gap-2">
              <Avatar src={avatarUrl} name={displayName} size="lg" />
              <p className="font-display text-base font-bold cl-text">{displayName}</p>
              <p className="text-xs font-mono cl-accent-text font-semibold">@{currentUser.handle}</p>
            </div>

            <div className="bg-white p-4 rounded-2xl inline-block mx-auto border cl-border shadow-xs">
              <svg
                width="154"
                height="154"
                viewBox="0 0 11 11"
                shapeRendering="crispEdges"
                aria-label="Safety verification QR visual"
              >
                {qrGrid.map((row, r) =>
                  row.map(
                    (filled, c) =>
                      filled && (
                        <rect
                          key={`${r}-${c}`}
                          x={c}
                          y={r}
                          width={1}
                          height={1}
                          fill="#090C10"
                        />
                      ),
                  ),
                )}
              </svg>
            </div>

            <p className="text-xs font-mono cl-text-muted">{myKeys.fingerprint}</p>

            <button
              type="button"
              onClick={copyInvite}
              className="w-full min-h-[44px] rounded-xl cl-accent-bg text-xs font-semibold flex items-center justify-center gap-2 shadow-sm"
            >
              <Share2 className="w-4 h-4" />
              <span>{copiedInvite ? 'Copied invite link' : 'Share Handle & Invite'}</span>
            </button>
          </div>
        </div>
      )}

      {showStorageModal && (
        <StorageManagerModal
          currentUid={currentUser.uid}
          inbox={inbox}
          ensureRoomKeyForChat={ensureRoomKeyForChat}
          onClose={() => setShowStorageModal(false)}
        />
      )}
    </div>
  );
}
