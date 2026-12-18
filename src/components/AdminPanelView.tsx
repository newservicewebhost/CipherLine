import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Activity,
  AlertTriangle,
  BadgeCheck,
  Ban,
  Building2,
  Check,
  CheckCircle2,
  CircleDot,
  ClipboardList,
  CreditCard,
  DollarSign,
  Download,
  Eye,
  EyeOff,
  Flag,
  LayoutDashboard,
  Link2,
  Megaphone,
  MessageSquare,
  Phone,
  RefreshCw,
  Search,
  Settings,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Sparkles,
  Store,
  Trash2,
  UserCheck,
  UserMinus,
  Users,
  VolumeX,
  Wrench,
  X,
} from 'lucide-react';
import {
  adminDeleteReport,
  adminDeleteStatusPost,
  adminRemoveChatMember,
  adminToggleCallLinkRevoked,
  adminToggleGroupInviteRevoked,
  adminToggleUserDiscoverable,
  adminUpdateGroupModeration,
  adminUpdateReportStatus,
  BOOTSTRAPPED_ADMIN_EMAIL,
  DEFAULT_PLATFORM_CONFIG,
  fetchAdminAuditLogs,
  fetchAdminOverviewCounts,
  fetchAdminUsersDirectory,
  fetchAllChatsForAdmin,
  fetchAllInvitesAndCallLinksForAdmin,
  fetchAllReportsForAdmin,
  fetchAllStatusesForAdmin,
  fetchChatMembersForAdmin,
  grantOrUpdateAdminRole,
  revokeAdminRole,
  savePlatformConfig,
  upsertUserControl,
  type AdminOverviewCounts,
} from '../lib/adminService';
import {
  adminApproveAndActivateOrder,
  adminFetchMonetizationData,
  adminUpdateOrgWorkspace,
  adminUpdateOrderStatus,
  adminUpdateUserEntitlement,
  DEFAULT_MONETIZATION_CONFIG,
  saveMonetizationConfig,
} from '../lib/monetizationService';
import type {
  AbuseReport,
  AdminAuditLog,
  AdminMember,
  AdminRole,
  CallLink,
  ChatMember,
  ChatMeta,
  DirectoryUser,
  GroupInvite,
  MonetizationConfig,
  MonetizationOrder,
  OrderStatus,
  OrgWorkspace,
  PlanTier,
  PlatformConfig,
  ReportStatus,
  RtcConfigSummary,
  StatusPost,
  UserControl,
  UserEntitlement,
} from '../lib/types';
import {
  loadRtcConfiguration,
  testIceConnectivity,
  type IceDiagnosticResult,
} from '../lib/webrtc';
import { Avatar } from './Avatar';

type AdminSection =
  | 'overview'
  | 'monetization'
  | 'users'
  | 'groups'
  | 'statuses'
  | 'links'
  | 'reports'
  | 'settings'
  | 'audit';

interface AdminPanelViewProps {
  currentUser: DirectoryUser;
  currentEmail: string;
  adminMember: AdminMember;
  platformConfig: PlatformConfig;
  monetizationConfig?: MonetizationConfig;
  onStartDirectChatWithUser: (user: DirectoryUser) => Promise<void> | void;
}

const SECTION_ITEMS: Array<{ id: AdminSection; label: string; icon: typeof LayoutDashboard }> = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'monetization', label: 'Revenue & Billing', icon: CreditCard },
  { id: 'users', label: 'Users', icon: Users },
  { id: 'groups', label: 'Groups & Chats', icon: MessageSquare },
  { id: 'statuses', label: 'Statuses', icon: CircleDot },
  { id: 'links', label: 'Links & Calls', icon: Link2 },
  { id: 'reports', label: 'Reports', icon: Flag },
  { id: 'settings', label: 'App Controls', icon: Sliders },
  { id: 'audit', label: 'Activity Log', icon: ClipboardList },
];

function formatDateTime(ms: number): string {
  if (!ms) return '—';
  return new Date(ms).toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function ToggleRow({
  label,
  description,
  checked,
  onChange,
  danger = false,
}: {
  label: string;
  description: string;
  checked: boolean;
  onChange: (next: boolean) => void;
  danger?: boolean;
}) {
  return (
    <label className="flex items-center justify-between gap-4 py-3 border-b cl-border last:border-b-0 cursor-pointer">
      <div className="min-w-0">
        <p className="text-sm font-medium cl-text">{label}</p>
        <p className="text-xs cl-text-muted mt-0.5">{description}</p>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={`relative w-11 h-6 rounded-full transition-colors shrink-0 ${
          checked
            ? danger
              ? 'bg-rose-600'
              : 'bg-emerald-600'
            : 'bg-slate-300 dark:bg-slate-700'
        }`}
      >
        <span
          className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow-xs transition-transform ${
            checked ? 'translate-x-5' : 'translate-x-0'
          }`}
        />
      </button>
    </label>
  );
}

export function AdminPanelView({
  currentUser,
  currentEmail,
  adminMember,
  platformConfig,
  monetizationConfig = DEFAULT_MONETIZATION_CONFIG,
  onStartDirectChatWithUser,
}: AdminPanelViewProps) {
  const [section, setSection] = useState<AdminSection>('overview');
  const [refreshTick, setRefreshTick] = useState(0);
  const [toast, setToast] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  // Overview state
  const [counts, setCounts] = useState<AdminOverviewCounts | null>(null);
  const [loadingOverview, setLoadingOverview] = useState(true);
  const [rtcSummary, setRtcSummary] = useState<RtcConfigSummary | null>(null);
  const [iceResult, setIceResult] = useState<IceDiagnosticResult | null>(null);
  const [testingIce, setTestingIce] = useState(false);

  // Users state
  const [users, setUsers] = useState<DirectoryUser[]>([]);
  const [controlsByUid, setControlsByUid] = useState<Record<string, UserControl>>({});
  const [adminsByUid, setAdminsByUid] = useState<Record<string, AdminMember>>({});
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [userSearch, setUserSearch] = useState('');
  const [userFilter, setUserFilter] = useState<
    'all' | 'online' | 'verified' | 'suspended' | 'hidden' | 'admins'
  >('all');
  const [editingUser, setEditingUser] = useState<DirectoryUser | null>(null);
  const [editUserForm, setEditUserForm] = useState<{
    verifiedBadge: boolean;
    suspended: boolean;
    suspensionReason: string;
    mutedGlobally: boolean;
    adminNote: string;
    discoverable: boolean;
    adminRole: '' | AdminRole;
    adminEmail: string;
  } | null>(null);
  const [savingUser, setSavingUser] = useState(false);

  // Groups & Chats state
  const [chats, setChats] = useState<ChatMeta[]>([]);
  const [loadingChats, setLoadingChats] = useState(false);
  const [chatSearch, setChatSearch] = useState('');
  const [chatFilter, setChatFilter] = useState<'all' | 'group' | 'direct' | 'announcements'>('all');
  const [selectedChat, setSelectedChat] = useState<ChatMeta | null>(null);
  const [selectedChatMembers, setSelectedChatMembers] = useState<ChatMember[]>([]);
  const [loadingMembers, setLoadingMembers] = useState(false);
  const [groupEditTitle, setGroupEditTitle] = useState('');
  const [groupEditDesc, setGroupEditDesc] = useState('');
  const [groupEditAnnounce, setGroupEditAnnounce] = useState(false);
  const [groupEditTimer, setGroupEditTimer] = useState(0);
  const [savingGroup, setSavingGroup] = useState(false);

  // Statuses state
  const [statuses, setStatuses] = useState<StatusPost[]>([]);
  const [loadingStatuses, setLoadingStatuses] = useState(false);
  const [statusSearch, setStatusSearch] = useState('');

  // Links state
  const [groupInvites, setGroupInvites] = useState<GroupInvite[]>([]);
  const [callLinks, setCallLinks] = useState<CallLink[]>([]);
  const [loadingLinks, setLoadingLinks] = useState(false);

  // Reports state
  const [reports, setReports] = useState<AbuseReport[]>([]);
  const [loadingReports, setLoadingReports] = useState(false);
  const [reportFilter, setReportFilter] = useState<'all' | ReportStatus>('open');
  const [selectedReport, setSelectedReport] = useState<AbuseReport | null>(null);
  const [reportNote, setReportNote] = useState('');
  const [savingReport, setSavingReport] = useState(false);

  // App Controls / Settings form state
  const [draftConfig, setDraftConfig] = useState<PlatformConfig>(platformConfig);
  const [savingConfig, setSavingConfig] = useState(false);

  // Audit Log state
  const [auditLogs, setAuditLogs] = useState<AdminAuditLog[]>([]);
  const [loadingAudit, setLoadingAudit] = useState(false);

  // Monetization & Billing state
  const [orders, setOrders] = useState<MonetizationOrder[]>([]);
  const [entitlementsByUid, setEntitlementsByUid] = useState<Record<string, UserEntitlement>>({});
  const [orgs, setOrgs] = useState<OrgWorkspace[]>([]);
  const [loadingMonetization, setLoadingMonetization] = useState(false);
  const [draftMonetization, setDraftMonetization] =
    useState<MonetizationConfig>(monetizationConfig);
  const [savingMonetization, setSavingMonetization] = useState(false);
  const [grantUid, setGrantUid] = useState('');
  const [grantTier, setGrantTier] = useState<PlanTier>('pro');
  const [grantVerifiedBiz, setGrantVerifiedBiz] = useState(false);
  const [savingGrant, setSavingGrant] = useState(false);
  const [orderFilter, setOrderFilter] = useState<'all' | OrderStatus>('all');
  const [busyOrderId, setBusyOrderId] = useState('');
  const [busyOrgId, setBusyOrgId] = useState('');

  useEffect(() => {
    setDraftConfig(platformConfig);
  }, [platformConfig]);

  useEffect(() => {
    setDraftMonetization(monetizationConfig);
  }, [monetizationConfig]);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 3500);
    return () => window.clearTimeout(t);
  }, [toast]);

  const showToast = (kind: 'ok' | 'err', text: string) => {
    setToast({ kind, text });
  };

  useEffect(() => {
    loadRtcConfiguration()
      .then((res) => setRtcSummary(res.summary))
      .catch(() => {});
  }, []);

  // Load Overview Counts
  useEffect(() => {
    setLoadingOverview(true);
    fetchAdminOverviewCounts()
      .then(setCounts)
      .catch((err) => showToast('err', err instanceof Error ? err.message : 'Unable to load stats'))
      .finally(() => setLoadingOverview(false));
  }, [refreshTick]);

  // Lazy-load section data when navigating tabs
  useEffect(() => {
    if (section === 'users' || section === 'overview' || section === 'monetization') {
      setLoadingUsers(true);
      fetchAdminUsersDirectory()
        .then((res) => {
          setUsers(res.users);
          setControlsByUid(res.controlsByUid);
          setAdminsByUid(res.adminsByUid);
        })
        .catch(() => {})
        .finally(() => setLoadingUsers(false));
    }
    if (section === 'monetization' || section === 'overview') {
      setLoadingMonetization(true);
      adminFetchMonetizationData()
        .then((res) => {
          setOrders(res.orders);
          const entMap: Record<string, UserEntitlement> = {};
          res.entitlements.forEach((e) => {
            entMap[e.uid] = e;
          });
          setEntitlementsByUid(entMap);
          setOrgs(res.orgs);
        })
        .catch(() => {})
        .finally(() => setLoadingMonetization(false));
    }
    if (section === 'groups') {
      setLoadingChats(true);
      fetchAllChatsForAdmin()
        .then(setChats)
        .catch(() => {})
        .finally(() => setLoadingChats(false));
    }
    if (section === 'statuses') {
      setLoadingStatuses(true);
      fetchAllStatusesForAdmin()
        .then(setStatuses)
        .catch(() => {})
        .finally(() => setLoadingStatuses(false));
    }
    if (section === 'links') {
      setLoadingLinks(true);
      fetchAllInvitesAndCallLinksForAdmin()
        .then((res) => {
          setGroupInvites(res.groupInvites);
          setCallLinks(res.callLinks);
        })
        .catch(() => {})
        .finally(() => setLoadingLinks(false));
    }
    if (section === 'reports' || section === 'overview') {
      setLoadingReports(true);
      fetchAllReportsForAdmin()
        .then(setReports)
        .catch(() => {})
        .finally(() => setLoadingReports(false));
    }
    if (section === 'audit') {
      setLoadingAudit(true);
      fetchAdminAuditLogs()
        .then(setAuditLogs)
        .catch(() => {})
        .finally(() => setLoadingAudit(false));
    }
  }, [section, refreshTick]);

  const openCount = useMemo(
    () => counts?.openReports ?? reports.filter((r) => r.status === 'open').length,
    [counts, reports],
  );

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    return users.filter((u) => {
      const ctrl = controlsByUid[u.uid];
      const isAdm = Boolean(adminsByUid[u.uid]);
      if (userFilter === 'online' && !u.isOnline) return false;
      if (userFilter === 'verified' && !ctrl?.verifiedBadge) return false;
      if (userFilter === 'suspended' && !ctrl?.suspended) return false;
      if (userFilter === 'hidden' && u.discoverable) return false;
      if (userFilter === 'admins' && !isAdm) return false;
      if (!q) return true;
      return (
        u.displayName.toLowerCase().includes(q) ||
        u.handle.toLowerCase().includes(q) ||
        u.uid.toLowerCase().includes(q)
      );
    });
  }, [users, controlsByUid, adminsByUid, userSearch, userFilter]);

  const filteredChats = useMemo(() => {
    const q = chatSearch.trim().toLowerCase();
    return chats.filter((c) => {
      if (chatFilter === 'group' && c.type !== 'group') return false;
      if (chatFilter === 'direct' && c.type !== 'direct') return false;
      if (chatFilter === 'announcements' && !c.announcementsOnly) return false;
      if (!q) return true;
      return (
        (c.title || '').toLowerCase().includes(q) ||
        (c.description || '').toLowerCase().includes(q) ||
        c.chatId.toLowerCase().includes(q)
      );
    });
  }, [chats, chatSearch, chatFilter]);

  const filteredStatuses = useMemo(() => {
    const q = statusSearch.trim().toLowerCase();
    return statuses.filter((s) => {
      if (s.expiresAtMs <= Date.now()) return false;
      if (!q) return true;
      return (
        s.authorName.toLowerCase().includes(q) ||
        (s.text || '').toLowerCase().includes(q)
      );
    });
  }, [statuses, statusSearch]);

  const filteredReports = useMemo(() => {
    return reports.filter((r) => (reportFilter === 'all' ? true : r.status === reportFilter));
  }, [reports, reportFilter]);

  const handleRunIceTest = async () => {
    setTestingIce(true);
    try {
      const result = await testIceConnectivity();
      setIceResult(result);
    } finally {
      setTestingIce(false);
    }
  };

  const handleOpenUserEditor = (u: DirectoryUser) => {
    const ctrl = controlsByUid[u.uid];
    const adm = adminsByUid[u.uid];
    setEditingUser(u);
    setEditUserForm({
      verifiedBadge: Boolean(ctrl?.verifiedBadge),
      suspended: Boolean(ctrl?.suspended),
      suspensionReason: ctrl?.suspensionReason || '',
      mutedGlobally: Boolean(ctrl?.mutedGlobally),
      adminNote: ctrl?.adminNote || '',
      discoverable: u.discoverable,
      adminRole: adm?.role || '',
      adminEmail: adm?.email || `${u.handle}@cipherline.app`,
    });
  };

  const handleSaveUserEditor = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingUser || !editUserForm) return;
    setSavingUser(true);
    try {
      const isSelf = editingUser.uid === currentUser.uid;
      await upsertUserControl({
        targetUid: editingUser.uid,
        targetName: editingUser.displayName,
        verifiedBadge: editUserForm.verifiedBadge,
        suspended: isSelf ? false : editUserForm.suspended,
        suspensionReason: isSelf ? '' : editUserForm.suspensionReason,
        mutedGlobally: isSelf ? false : editUserForm.mutedGlobally,
        adminNote: editUserForm.adminNote,
        actorUid: currentUser.uid,
        actorName: currentUser.displayName,
        summary: `badge=${editUserForm.verifiedBadge}, suspended=${isSelf ? false : editUserForm.suspended}, muted=${isSelf ? false : editUserForm.mutedGlobally}`,
      });

      if (editUserForm.discoverable !== editingUser.discoverable) {
        await adminToggleUserDiscoverable({
          user: editingUser,
          discoverable: editUserForm.discoverable,
          actorUid: currentUser.uid,
          actorName: currentUser.displayName,
        });
      }

      const existingAdm = adminsByUid[editingUser.uid];
      const isPrimaryOwner =
        existingAdm?.email?.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase();

      if (editUserForm.adminRole && (!existingAdm || existingAdm.role !== editUserForm.adminRole)) {
        await grantOrUpdateAdminRole({
          targetUid: editingUser.uid,
          email: editUserForm.adminEmail,
          displayName: editingUser.displayName,
          role: editUserForm.adminRole,
          actorUid: currentUser.uid,
          actorName: currentUser.displayName,
        });
      } else if (!editUserForm.adminRole && existingAdm && !isSelf && !isPrimaryOwner) {
        await revokeAdminRole({
          targetUid: editingUser.uid,
          targetName: editingUser.displayName,
          actorUid: currentUser.uid,
          actorName: currentUser.displayName,
        });
      }

      setEditingUser(null);
      setEditUserForm(null);
      setRefreshTick((t) => t + 1);
      showToast('ok', `Saved controls for ${editingUser.displayName}`);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Unable to save user changes.');
    } finally {
      setSavingUser(false);
    }
  };

  const handleQuickToggleVerified = async (u: DirectoryUser) => {
    const ctrl = controlsByUid[u.uid];
    const next = !ctrl?.verifiedBadge;
    try {
      await upsertUserControl({
        targetUid: u.uid,
        targetName: u.displayName,
        verifiedBadge: next,
        suspended: Boolean(ctrl?.suspended),
        suspensionReason: ctrl?.suspensionReason || '',
        mutedGlobally: Boolean(ctrl?.mutedGlobally),
        adminNote: ctrl?.adminNote || '',
        actorUid: currentUser.uid,
        actorName: currentUser.displayName,
        summary: next ? 'Granted verified badge' : 'Removed verified badge',
      });
      setRefreshTick((t) => t + 1);
      showToast('ok', next ? `${u.displayName} verified` : `Badge removed for ${u.displayName}`);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Action failed.');
    }
  };

  const handleQuickToggleSuspend = async (u: DirectoryUser) => {
    if (u.uid === currentUser.uid) {
      showToast('err', 'You cannot suspend your own admin account.');
      return;
    }
    const ctrl = controlsByUid[u.uid];
    const next = !ctrl?.suspended;
    try {
      await upsertUserControl({
        targetUid: u.uid,
        targetName: u.displayName,
        verifiedBadge: Boolean(ctrl?.verifiedBadge),
        suspended: next,
        suspensionReason: next
          ? ctrl?.suspensionReason || 'Suspended by platform administrator.'
          : '',
        mutedGlobally: Boolean(ctrl?.mutedGlobally),
        adminNote: ctrl?.adminNote || '',
        actorUid: currentUser.uid,
        actorName: currentUser.displayName,
        summary: next ? 'Suspended account' : 'Restored account',
      });
      setRefreshTick((t) => t + 1);
      showToast('ok', next ? `${u.displayName} suspended` : `${u.displayName} restored`);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Action failed.');
    }
  };

  const handleInspectChat = async (chat: ChatMeta) => {
    setSelectedChat(chat);
    setGroupEditTitle(chat.title || '');
    setGroupEditDesc(chat.description || '');
    setGroupEditAnnounce(Boolean(chat.announcementsOnly));
    setGroupEditTimer(chat.disappearingSeconds || 0);
    setLoadingMembers(true);
    try {
      const list = await fetchChatMembersForAdmin(chat.chatId);
      setSelectedChatMembers(list);
    } catch {
      setSelectedChatMembers([]);
    } finally {
      setLoadingMembers(false);
    }
  };

  const handleSaveGroupModeration = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedChat) return;
    setSavingGroup(true);
    try {
      await adminUpdateGroupModeration({
        chat: selectedChat,
        title: groupEditTitle,
        description: groupEditDesc,
        announcementsOnly: groupEditAnnounce,
        disappearingSeconds: groupEditTimer,
        actorUid: currentUser.uid,
        actorName: currentUser.displayName,
      });
      setSelectedChat(null);
      setRefreshTick((t) => t + 1);
      showToast('ok', 'Group settings updated.');
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Could not update group.');
    } finally {
      setSavingGroup(false);
    }
  };

  const handleRemoveMember = async (member: ChatMember) => {
    if (!selectedChat) return;
    try {
      await adminRemoveChatMember({
        chatId: selectedChat.chatId,
        chatTitle: selectedChat.title || 'Group',
        memberUid: member.uid,
        memberName: member.displayName,
        actorUid: currentUser.uid,
        actorName: currentUser.displayName,
      });
      setSelectedChatMembers((prev) => prev.filter((m) => m.uid !== member.uid));
      showToast('ok', `Removed ${member.displayName}`);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Failed to remove member.');
    }
  };

  const handleDeleteStatus = async (st: StatusPost) => {
    try {
      await adminDeleteStatusPost({
        status: st,
        actorUid: currentUser.uid,
        actorName: currentUser.displayName,
      });
      setStatuses((prev) => prev.filter((item) => item.statusId !== st.statusId));
      setRefreshTick((t) => t + 1);
      showToast('ok', `Deleted status by ${st.authorName}`);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Failed to delete status.');
    }
  };

  const handleToggleInviteRevoked = async (inv: GroupInvite) => {
    try {
      await adminToggleGroupInviteRevoked({
        invite: inv,
        revoked: !inv.revoked,
        actorUid: currentUser.uid,
        actorName: currentUser.displayName,
      });
      setGroupInvites((prev) =>
        prev.map((i) => (i.inviteCode === inv.inviteCode ? { ...i, revoked: !inv.revoked } : i)),
      );
      showToast('ok', !inv.revoked ? 'Group invite revoked' : 'Group invite restored');
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Failed to update invite.');
    }
  };

  const handleToggleCallLinkRevoked = async (link: CallLink) => {
    try {
      await adminToggleCallLinkRevoked({
        callLink: link,
        revoked: !link.revoked,
        actorUid: currentUser.uid,
        actorName: currentUser.displayName,
      });
      setCallLinks((prev) =>
        prev.map((l) => (l.linkId === link.linkId ? { ...l, revoked: !link.revoked } : l)),
      );
      showToast('ok', !link.revoked ? 'Call link revoked' : 'Call link restored');
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Failed to update call link.');
    }
  };

  const handleUpdateReport = async (status: ReportStatus) => {
    if (!selectedReport) return;
    setSavingReport(true);
    try {
      await adminUpdateReportStatus({
        report: selectedReport,
        status,
        adminNote: reportNote,
        actorUid: currentUser.uid,
        actorName: currentUser.displayName,
      });
      setReports((prev) =>
        prev.map((r) =>
          r.reportId === selectedReport.reportId ? { ...r, status, adminNote: reportNote } : r,
        ),
      );
      setSelectedReport(null);
      setRefreshTick((t) => t + 1);
      showToast('ok', `Report marked ${status}`);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Failed to update report.');
    } finally {
      setSavingReport(false);
    }
  };

  const handleDeleteReport = async (rep: AbuseReport) => {
    try {
      await adminDeleteReport({
        report: rep,
        actorUid: currentUser.uid,
        actorName: currentUser.displayName,
      });
      setReports((prev) => prev.filter((r) => r.reportId !== rep.reportId));
      setRefreshTick((t) => t + 1);
      showToast('ok', 'Report deleted.');
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Failed to delete report.');
    }
  };

  const handleSavePlatformSettings = async (e?: FormEvent) => {
    if (e) e.preventDefault();
    setSavingConfig(true);
    try {
      await savePlatformConfig(draftConfig, currentUser.uid, currentUser.displayName);
      setRefreshTick((t) => t + 1);
      showToast('ok', 'Platform controls saved and synced live to all users!');
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Failed to save platform settings.');
    } finally {
      setSavingConfig(false);
    }
  };

  const handleSaveMonetizationConfig = async (e: FormEvent) => {
    e.preventDefault();
    setSavingMonetization(true);
    try {
      await saveMonetizationConfig(
        draftMonetization,
        currentUser.uid,
        currentUser.displayName,
      );
      setRefreshTick((t) => t + 1);
      showToast('ok', 'Monetization pricing, UPI & ad config saved!');
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Failed to save pricing config.');
    } finally {
      setSavingMonetization(false);
    }
  };

  const handleApproveOrder = async (order: MonetizationOrder) => {
    setBusyOrderId(order.orderId);
    try {
      await adminApproveAndActivateOrder(order, currentUser.uid, currentUser.displayName);
      setOrders((prev) =>
        prev.map((o) => (o.orderId === order.orderId ? { ...o, status: 'paid' } : o)),
      );
      setRefreshTick((t) => t + 1);
      showToast('ok', `Approved & activated ${order.itemTitle}`);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Failed to approve order.');
    } finally {
      setBusyOrderId('');
    }
  };

  const handleChangeOrderStatus = async (order: MonetizationOrder, status: OrderStatus) => {
    setBusyOrderId(order.orderId);
    try {
      await adminUpdateOrderStatus(
        order.orderId,
        status,
        '',
        currentUser.uid,
        currentUser.displayName,
      );
      setOrders((prev) =>
        prev.map((o) => (o.orderId === order.orderId ? { ...o, status } : o)),
      );
      showToast('ok', `Order marked ${status}`);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Failed to update order status.');
    } finally {
      setBusyOrderId('');
    }
  };

  const handleGrantEntitlement = async (e: FormEvent) => {
    e.preventDefault();
    if (!grantUid) return;
    const targetUser = users.find((u) => u.uid === grantUid);
    if (!targetUser) return;
    setSavingGrant(true);
    try {
      await adminUpdateUserEntitlement({
        targetUid: grantUid,
        targetName: targetUser.displayName,
        planTier: grantTier,
        verifiedBusiness: grantVerifiedBiz,
        proDays: grantTier === 'free' ? 0 : 30,
        maxAttachmentMbOverride: 0,
        actorUid: currentUser.uid,
        actorName: currentUser.displayName,
      });
      setRefreshTick((t) => t + 1);
      showToast('ok', `Updated plan for ${targetUser.displayName}`);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Failed to grant plan.');
    } finally {
      setSavingGrant(false);
    }
  };

  const handleUpdateOrgStatus = async (
    org: OrgWorkspace,
    status: OrgWorkspace['status'],
  ) => {
    setBusyOrgId(org.orgId);
    try {
      await adminUpdateOrgWorkspace({
        orgId: org.orgId,
        status,
        seatsPurchased: org.seatsPurchased,
        seatPriceUsd: org.seatPriceUsd,
        actorUid: currentUser.uid,
        actorName: currentUser.displayName,
      });
      setOrgs((prev) => prev.map((o) => (o.orgId === org.orgId ? { ...o, status } : o)));
      showToast('ok', `${org.name} status set to ${status}`);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Failed to update workspace.');
    } finally {
      setBusyOrgId('');
    }
  };

  const handleQuickSavePartialConfig = async (
    patch: Partial<PlatformConfig>,
    successMsg: string,
  ) => {
    const next = { ...draftConfig, ...patch };
    setDraftConfig(next);
    setSavingConfig(true);
    try {
      await savePlatformConfig(next, currentUser.uid, currentUser.displayName);
      setRefreshTick((t) => t + 1);
      showToast('ok', successMsg);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Failed to save setting.');
    } finally {
      setSavingConfig(false);
    }
  };

  const handleExportAdminJson = () => {
    const snapshot = {
      exportedAt: new Date().toISOString(),
      exportedBy: currentEmail,
      platformConfig: draftConfig,
      overviewCounts: counts,
      users: users.map((u) => ({
        uid: u.uid,
        displayName: u.displayName,
        handle: u.handle,
        discoverable: u.discoverable,
        isOnline: u.isOnline,
        controls: controlsByUid[u.uid] || null,
        adminRole: adminsByUid[u.uid]?.role || null,
      })),
      reports,
      auditLogs,
    };
    const blob = new Blob([JSON.stringify(snapshot, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `cipherline-admin-report-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('ok', 'Downloaded full admin report (.json)');
  };

  const handleExportUsersCsv = () => {
    const headers = ['UID', 'Display Name', 'Handle', 'Online', 'Discoverable', 'Verified', 'Suspended', 'Admin Role'];
    const rows = users.map((u) => {
      const ctrl = controlsByUid[u.uid];
      const adm = adminsByUid[u.uid];
      return [
        u.uid,
        `"${(u.displayName || '').replace(/"/g, '""')}"`,
        u.handle,
        u.isOnline ? 'Yes' : 'No',
        u.discoverable ? 'Yes' : 'No',
        ctrl?.verifiedBadge ? 'Yes' : 'No',
        ctrl?.suspended ? 'Yes' : 'No',
        adm?.role || 'User',
      ].join(',');
    });
    const csv = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `cipherline-users-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('ok', 'Exported user directory (.csv)');
  };

  return (
    <div className="flex-1 h-full flex flex-col md:flex-row cl-canvas overflow-hidden">
      {/* Desktop Admin Sidebar */}
      <aside className="hidden md:flex w-[250px] shrink-0 cl-surface border-r cl-border flex-col justify-between p-4 overflow-y-auto">
        <div className="space-y-5">
          <div className="px-2 pt-1 space-y-1">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 cl-accent-text shrink-0" />
              <h1 className="font-display text-lg font-bold cl-text truncate">Admin Console</h1>
            </div>
            <p className="text-xs cl-text-muted truncate">
              {adminMember.role.replace('_', ' ')} · {currentEmail}
            </p>
          </div>

          <nav aria-label="Admin sections" className="space-y-1">
            {SECTION_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = section === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setSection(item.id)}
                  className={`w-full min-h-[42px] px-3 rounded-xl flex items-center justify-between gap-2 text-sm transition-colors whitespace-nowrap ${
                    active
                      ? 'cl-accent-soft font-semibold'
                      : 'cl-text-muted hover:bg-black/5 dark:hover:bg-white/[0.05] font-medium'
                  }`}
                >
                  <span className="flex items-center gap-2.5 truncate">
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </span>
                  {item.id === 'reports' && openCount > 0 && (
                    <span className="text-xs font-mono tabular-nums text-rose-600 dark:text-rose-400 font-bold">
                      {openCount}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="pt-4 border-t cl-border space-y-2">
          <button
            type="button"
            onClick={() => setRefreshTick((t) => t + 1)}
            className="w-full min-h-[40px] px-3 rounded-xl cl-surface-2 border cl-border hover:opacity-85 text-xs font-semibold cl-text flex items-center justify-center gap-2"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Refresh Data</span>
          </button>
          <button
            type="button"
            onClick={handleExportAdminJson}
            className="w-full min-h-[40px] px-3 rounded-xl cl-surface-2 border cl-border hover:opacity-85 text-xs font-medium cl-text-muted flex items-center justify-center gap-2"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Backup Report (.json)</span>
          </button>
        </div>
      </aside>

      {/* Main Admin Workspace */}
      <div className="flex-1 min-w-0 flex flex-col overflow-hidden">
        {/* Top Bar Contract (Breadcrumb + Primary Actions) */}
        <header className="cl-surface border-b cl-border px-4 sm:px-6 py-3.5 flex flex-wrap items-center justify-between gap-4 shrink-0">
          <div className="min-w-0">
            <p className="text-xs cl-text-muted truncate">
              Admin Console / {SECTION_ITEMS.find((s) => s.id === section)?.label}
            </p>
            <h2 className="font-display text-lg sm:text-xl font-bold cl-text truncate">
              {SECTION_ITEMS.find((s) => s.id === section)?.label}
            </h2>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setRefreshTick((t) => t + 1)}
              className="min-h-[40px] px-3.5 rounded-xl cl-surface-2 border cl-border text-xs font-semibold cl-text flex items-center gap-1.5 whitespace-nowrap"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Refresh</span>
            </button>
            <button
              type="button"
              onClick={() => setSection('settings')}
              className="min-h-[40px] px-4 rounded-xl cl-accent-bg text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap"
            >
              <Sliders className="w-3.5 h-3.5" />
              <span>App Controls</span>
            </button>
          </div>
        </header>

        {/* Mobile Section Switcher */}
        <div className="md:hidden cl-surface border-b cl-border px-3 py-2 flex items-center gap-1.5 overflow-x-auto shrink-0">
          {SECTION_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = section === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setSection(item.id)}
                className={`min-h-[38px] px-3 rounded-lg text-xs flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
                  active ? 'cl-accent-soft font-semibold' : 'cl-text-muted'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{item.label}</span>
                {item.id === 'reports' && openCount > 0 && (
                  <span className="font-mono tabular-nums text-rose-500 font-bold">
                    ({openCount})
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Toast Feedback Banner */}
        {toast && (
          <div
            className={`px-4 sm:px-6 py-2.5 text-xs font-medium flex items-center justify-between gap-3 border-b cl-border shrink-0 ${
              toast.kind === 'ok'
                ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                : 'bg-rose-500/10 text-rose-700 dark:text-rose-300'
            }`}
          >
            <span>{toast.text}</span>
            <button
              type="button"
              onClick={() => setToast(null)}
              aria-label="Dismiss notification"
              className="p-1"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6">
          <div className="max-w-5xl mx-auto space-y-6">
            {/* 1. OVERVIEW */}
            {section === 'overview' && (
              <>
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
                  {[
                    {
                      label: 'Total Users',
                      value: loadingOverview ? '—' : String(counts?.totalUsers ?? users.length),
                      sub: `${counts?.onlineUsers ?? 0} online right now`,
                    },
                    {
                      label: 'Chats & Groups',
                      value: loadingOverview ? '—' : String(counts?.totalChats ?? 0),
                      sub: 'End-to-end encrypted rooms',
                    },
                    {
                      label: 'Active Statuses',
                      value: loadingOverview ? '—' : String(counts?.activeStatuses ?? 0),
                      sub: '24-hour live stories',
                    },
                    {
                      label: 'Open Reports',
                      value: loadingOverview ? '—' : String(openCount),
                      sub: `${counts?.activeLinks ?? 0} active call links`,
                    },
                  ].map((stat) => (
                    <div
                      key={stat.label}
                      className="cl-surface border cl-border rounded-2xl p-4 space-y-1"
                    >
                      <p className="text-xs cl-text-muted font-medium">{stat.label}</p>
                      <p className="font-display text-2xl font-bold cl-text font-mono tabular-nums">
                        {stat.value}
                      </p>
                      <p className="text-[11px] cl-text-subtle">{stat.sub}</p>
                    </div>
                  ))}
                </div>

                {/* One-Click Quick Admin Actions */}
                <div className="cl-surface border cl-border rounded-2xl p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="font-display text-base font-bold cl-text">
                        Quick Control Switches
                      </h3>
                      <p className="text-xs cl-text-muted">
                        Manage your whole messenger in one click—changes apply live for all users.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSection('settings')}
                      className="text-xs font-semibold cl-accent-text hover:underline whitespace-nowrap"
                    >
                      All App Controls →
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    <button
                      type="button"
                      disabled={savingConfig}
                      onClick={() =>
                        handleQuickSavePartialConfig(
                          { maintenanceMode: !draftConfig.maintenanceMode },
                          !draftConfig.maintenanceMode
                            ? 'Maintenance Mode turned ON for users.'
                            : 'Maintenance Mode turned OFF — app is live.',
                        )
                      }
                      className={`min-h-[52px] px-4 py-3 rounded-xl border text-left flex items-center justify-between gap-3 transition-colors ${
                        draftConfig.maintenanceMode
                          ? 'border-rose-500/50 bg-rose-500/10 text-rose-600 dark:text-rose-300'
                          : 'cl-surface-2 cl-border cl-text hover:opacity-85'
                      }`}
                    >
                      <div>
                        <p className="text-xs font-bold flex items-center gap-1.5">
                          <Wrench className="w-3.5 h-3.5" />
                          Maintenance Mode
                        </p>
                        <p className="text-[11px] opacity-80">
                          {draftConfig.maintenanceMode ? 'Currently ON (paused)' : 'Currently OFF (live)'}
                        </p>
                      </div>
                      <span className="text-xs font-mono font-bold">
                        {draftConfig.maintenanceMode ? 'ON' : 'OFF'}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setSection('settings')}
                      className="min-h-[52px] px-4 py-3 rounded-xl cl-surface-2 border cl-border hover:opacity-85 text-left flex items-center justify-between gap-3 cl-text"
                    >
                      <div>
                        <p className="text-xs font-bold flex items-center gap-1.5">
                          <Megaphone className="w-3.5 h-3.5 cl-accent-text" />
                          Global Banner Notice
                        </p>
                        <p className="text-[11px] cl-text-muted">
                          {draftConfig.announcementEnabled ? 'Banner active' : 'Tap to broadcast'}
                        </p>
                      </div>
                      <span className="text-xs font-mono cl-accent-text">
                        {draftConfig.announcementEnabled ? 'ON' : 'OFF'}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setSection('users')}
                      className="min-h-[52px] px-4 py-3 rounded-xl cl-surface-2 border cl-border hover:opacity-85 text-left flex items-center justify-between gap-3 cl-text"
                    >
                      <div>
                        <p className="text-xs font-bold flex items-center gap-1.5">
                          <UserCheck className="w-3.5 h-3.5 cl-accent-text" />
                          Manage Users & Badges
                        </p>
                        <p className="text-[11px] cl-text-muted">
                          Verify, suspend, mute, or promote
                        </p>
                      </div>
                      <span className="text-xs font-mono tabular-nums cl-text-muted">
                        {users.length}
                      </span>
                    </button>
                  </div>
                </div>

                {/* Call Network & Server Health */}
                <div className="cl-surface border cl-border rounded-2xl p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h3 className="font-display text-base font-bold cl-text">
                        Voice, Video & TURN Relay Health
                      </h3>
                      <p className="text-xs cl-text-muted">
                        Mode:{' '}
                        <span className="font-mono font-semibold cl-text">
                          {rtcSummary?.hasServerTurn
                            ? 'Server TURN Active'
                            : rtcSummary?.hasCustomTurn
                              ? 'Custom TURN Active'
                              : 'STUN-Only (Add TURN env vars for strict 4G/5G NATs)'}
                        </span>
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={testingIce}
                      onClick={handleRunIceTest}
                      className="min-h-[40px] px-4 rounded-xl cl-accent-bg text-xs font-semibold flex items-center gap-2 disabled:opacity-50"
                    >
                      <Activity className="w-4 h-4" />
                      <span>{testingIce ? 'Testing...' : 'Test Call Network'}</span>
                    </button>
                  </div>

                  {iceResult && (
                    <div className="pt-3 border-t cl-border text-xs space-y-1">
                      <p className="font-semibold cl-text">
                        {iceResult.status === 'turn-ready'
                          ? 'TURN Relay Verified'
                          : iceResult.status === 'p2p-stun-ready'
                            ? 'STUN P2P Reachable'
                            : 'Local / Restricted Network'}{' '}
                        · <span className="font-mono tabular-nums">{iceResult.gatherMs} ms</span>
                      </p>
                      <p className="cl-text-muted">{iceResult.detail}</p>
                      <p className="font-mono tabular-nums text-[11px] cl-text-subtle">
                        Host: {iceResult.hostCandidates} · STUN: {iceResult.srflxCandidates} · Relay:{' '}
                        {iceResult.relayCandidates}
                      </p>
                    </div>
                  )}
                </div>
              </>
            )}

            {/* 1B. REVENUE, BILLING & MONETIZATION */}
            {section === 'monetization' && (() => {
              const paidOrders = orders.filter((o) => o.status === 'paid');
              const grossRevenue = paidOrders.reduce((sum, o) => sum + (o.amountUsd || 0), 0);
              const feeTotal = paidOrders.reduce(
                (sum, o) =>
                  sum +
                  ((o.amountUsd || 0) * (draftMonetization.platformFeePct || 10)) / 100,
                0,
              );
              const pendingReviewCount = orders.filter(
                (o) => o.status === 'awaiting_review',
              ).length;
              const paidAccountsCount = Object.values(entitlementsByUid).filter(
                (e) => e.planTier !== 'free' || e.verifiedBusiness,
              ).length;
              const filteredOrders = orders.filter((o) =>
                orderFilter === 'all' ? true : o.status === orderFilter,
              );

              return (
                <div className="space-y-6">
                  {/* Revenue KPI Row */}
                  <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
                    {[
                      {
                        label: 'Gross Revenue',
                        value: loadingMonetization ? '—' : `$${grossRevenue.toFixed(2)}`,
                        sub: `${paidOrders.length} settled orders`,
                      },
                      {
                        label: 'Platform Fees',
                        value: loadingMonetization ? '—' : `$${feeTotal.toFixed(2)}`,
                        sub: `${draftMonetization.platformFeePct}% marketplace cut`,
                      },
                      {
                        label: 'Paid & Verified Users',
                        value: loadingMonetization ? '—' : String(paidAccountsCount),
                        sub: `${orgs.filter((o) => o.status === 'active').length} active team workspaces`,
                      },
                      {
                        label: 'Pending Review',
                        value: loadingMonetization ? '—' : String(pendingReviewCount),
                        sub: 'Manual UPI / Bank / Verify',
                      },
                    ].map((stat) => (
                      <div
                        key={stat.label}
                        className="cl-surface border cl-border rounded-2xl p-4 space-y-1"
                      >
                        <p className="text-xs cl-text-muted font-medium">{stat.label}</p>
                        <p className="font-display text-2xl font-bold cl-text font-mono tabular-nums">
                          {stat.value}
                        </p>
                        <p className="text-[11px] cl-text-subtle">{stat.sub}</p>
                      </div>
                    ))}
                  </div>

                  {/* Orders Approval Queue */}
                  <div className="cl-surface border cl-border rounded-2xl overflow-hidden">
                    <div className="px-5 py-3.5 border-b cl-border flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-2">
                        <DollarSign className="w-4 h-4 cl-accent-text" />
                        <h3 className="font-display text-sm font-bold cl-text">
                          Orders &amp; Payout Verification Queue ({filteredOrders.length})
                        </h3>
                      </div>
                      <div className="flex items-center gap-1.5 overflow-x-auto">
                        {(
                          [
                            ['all', 'All'],
                            ['awaiting_review', 'Pending Review'],
                            ['pending', 'Unpaid'],
                            ['paid', 'Paid'],
                            ['refunded', 'Refunded'],
                          ] as const
                        ).map(([id, label]) => (
                          <button
                            key={id}
                            type="button"
                            onClick={() => setOrderFilter(id)}
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-medium whitespace-nowrap ${
                              orderFilter === id
                                ? 'cl-accent-bg font-semibold'
                                : 'cl-surface-2 cl-text-muted hover:cl-text'
                            }`}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>

                    {loadingMonetization ? (
                      <p className="p-8 text-center text-xs cl-text-muted">Loading orders...</p>
                    ) : filteredOrders.length === 0 ? (
                      <p className="p-8 text-center text-xs cl-text-muted">
                        No orders in this filter yet.
                      </p>
                    ) : (
                      <div className="divide-y cl-border">
                        {filteredOrders.map((ord) => (
                          <div
                            key={ord.orderId}
                            className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                          >
                            <div className="min-w-0 space-y-1">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="text-xs font-bold cl-text">
                                  {ord.itemTitle}
                                </span>
                                <span className="text-xs font-mono tabular-nums font-bold cl-accent-text">
                                  ${ord.amountUsd.toFixed(2)} {ord.currency}
                                </span>
                                <span
                                  className={`px-2 py-0.5 rounded-md border text-[10px] font-semibold uppercase ${
                                    ord.status === 'paid'
                                      ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-300'
                                      : ord.status === 'awaiting_review'
                                        ? 'border-amber-500/40 bg-amber-500/10 text-amber-600 dark:text-amber-300'
                                        : 'cl-border cl-surface-2 cl-text-muted'
                                  }`}
                                >
                                  {ord.status.replace('_', ' ')}
                                </span>
                              </div>
                              <p className="text-[11px] cl-text-muted">
                                Buyer: <span className="font-medium cl-text">{ord.buyerName}</span> ·
                                Type: {ord.itemType.replace('_', ' ')} · Method:{' '}
                                {ord.paymentMethod.replace('_', ' ')}
                              </p>
                              {ord.gatewayRef && (
                                <p className="text-[11px] font-mono cl-text-subtle truncate">
                                  Ref: {ord.gatewayRef}
                                </p>
                              )}
                            </div>

                            <div className="flex items-center gap-2 shrink-0 flex-wrap">
                              {ord.status !== 'paid' && (
                                <button
                                  type="button"
                                  disabled={busyOrderId === ord.orderId}
                                  onClick={() => handleApproveOrder(ord)}
                                  className="min-h-[34px] px-3 rounded-lg cl-accent-bg text-[11px] font-semibold disabled:opacity-50"
                                >
                                  {busyOrderId === ord.orderId
                                    ? 'Activating...'
                                    : 'Approve & Activate'}
                                </button>
                              )}
                              {ord.status === 'paid' && (
                                <button
                                  type="button"
                                  disabled={busyOrderId === ord.orderId}
                                  onClick={() => handleChangeOrderStatus(ord, 'refunded')}
                                  className="min-h-[34px] px-3 rounded-lg cl-surface-2 border cl-border text-[11px] font-medium cl-text-muted"
                                >
                                  Mark Refunded
                                </button>
                              )}
                              {ord.status !== 'cancelled' && ord.status !== 'paid' && (
                                <button
                                  type="button"
                                  disabled={busyOrderId === ord.orderId}
                                  onClick={() => handleChangeOrderStatus(ord, 'cancelled')}
                                  className="min-h-[34px] px-3 rounded-lg bg-rose-500/10 text-rose-600 dark:text-rose-300 text-[11px] font-semibold"
                                >
                                  Cancel
                                </button>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Direct Plan & Business Badge Grant */}
                  <form
                    onSubmit={handleGrantEntitlement}
                    className="cl-surface border cl-border rounded-2xl p-5 space-y-4"
                  >
                    <div className="flex items-center gap-2">
                      <Sparkles className="w-4 h-4 cl-accent-text" />
                      <h3 className="font-display text-sm font-bold cl-text">
                        Quick Grant Subscription Tier &amp; Business Verification
                      </h3>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
                      <div className="sm:col-span-2 space-y-1">
                        <label className="block text-xs font-medium cl-text-muted">User</label>
                        <select
                          value={grantUid}
                          onChange={(e) => {
                            const uid = e.target.value;
                            setGrantUid(uid);
                            const ent = entitlementsByUid[uid];
                            setGrantTier(ent?.planTier || 'pro');
                            setGrantVerifiedBiz(Boolean(ent?.verifiedBusiness));
                          }}
                          required
                          className="w-full min-h-[40px] cl-surface-2 border cl-border rounded-xl px-3 text-xs cl-text"
                        >
                          <option value="">Select user account...</option>
                          {users.map((u) => (
                            <option key={u.uid} value={u.uid}>
                              {u.displayName} (@{u.handle}) —{' '}
                              {entitlementsByUid[u.uid]?.planTier || 'free'}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="space-y-1">
                        <label className="block text-xs font-medium cl-text-muted">Plan Tier</label>
                        <select
                          value={grantTier}
                          onChange={(e) => setGrantTier(e.target.value as PlanTier)}
                          className="w-full min-h-[40px] cl-surface-2 border cl-border rounded-xl px-3 text-xs cl-text"
                        >
                          <option value="free">Free</option>
                          <option value="pro">Pro</option>
                          <option value="business">Business</option>
                          <option value="enterprise">Enterprise</option>
                        </select>
                      </div>
                      <label className="flex items-center gap-2 min-h-[40px] px-3 rounded-xl cl-surface-2 border cl-border cursor-pointer">
                        <input
                          type="checkbox"
                          checked={grantVerifiedBiz}
                          onChange={(e) => setGrantVerifiedBiz(e.target.checked)}
                          className="w-4 h-4 accent-[var(--cl-accent)]"
                        />
                        <span className="text-xs font-medium cl-text">Verified Biz</span>
                      </label>
                    </div>
                    <div className="flex justify-end">
                      <button
                        type="submit"
                        disabled={!grantUid || savingGrant}
                        className="min-h-[38px] px-4 rounded-xl cl-accent-bg text-xs font-semibold disabled:opacity-50"
                      >
                        {savingGrant ? 'Updating...' : 'Apply Plan & Badge'}
                      </button>
                    </div>
                  </form>

                  {/* Pricing, Quotas, UPI & Click-to-Chat Sponsor Config */}
                  <form
                    onSubmit={handleSaveMonetizationConfig}
                    className="cl-surface border cl-border rounded-2xl p-5 space-y-5"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2">
                        <Store className="w-4 h-4 cl-accent-text" />
                        <h3 className="font-display text-sm font-bold cl-text">
                          Plans Pricing, Marketplace Cut &amp; Sponsored Click-to-Chat Ads
                        </h3>
                      </div>
                      <button
                        type="submit"
                        disabled={savingMonetization}
                        className="min-h-[38px] px-4 rounded-xl cl-accent-bg text-xs font-semibold disabled:opacity-50"
                      >
                        {savingMonetization ? 'Saving...' : 'Save Billing Config'}
                      </button>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                      <div className="space-y-1">
                        <label className="block text-[11px] font-medium cl-text-muted">
                          Pro Monthly ($)
                        </label>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          value={draftMonetization.proMonthlyUsd}
                          onChange={(e) =>
                            setDraftMonetization((p) => ({
                              ...p,
                              proMonthlyUsd: Number(e.target.value),
                            }))
                          }
                          className="w-full min-h-[38px] cl-surface-2 border cl-border rounded-xl px-3 text-xs font-mono cl-text"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="block text-[11px] font-medium cl-text-muted">
                          Pro Yearly ($)
                        </label>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          value={draftMonetization.proYearlyUsd}
                          onChange={(e) =>
                            setDraftMonetization((p) => ({
                              ...p,
                              proYearlyUsd: Number(e.target.value),
                            }))
                          }
                          className="w-full min-h-[38px] cl-surface-2 border cl-border rounded-xl px-3 text-xs font-mono cl-text"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="block text-[11px] font-medium cl-text-muted">
                          Business Monthly ($)
                        </label>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          value={draftMonetization.businessMonthlyUsd}
                          onChange={(e) =>
                            setDraftMonetization((p) => ({
                              ...p,
                              businessMonthlyUsd: Number(e.target.value),
                            }))
                          }
                          className="w-full min-h-[38px] cl-surface-2 border cl-border rounded-xl px-3 text-xs font-mono cl-text"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="block text-[11px] font-medium cl-text-muted">
                          Enterprise / Seat ($)
                        </label>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          value={draftMonetization.orgSeatMonthlyUsd}
                          onChange={(e) =>
                            setDraftMonetization((p) => ({
                              ...p,
                              orgSeatMonthlyUsd: Number(e.target.value),
                            }))
                          }
                          className="w-full min-h-[38px] cl-surface-2 border cl-border rounded-xl px-3 text-xs font-mono cl-text"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="block text-[11px] font-medium cl-text-muted">
                          Channel Boost 7d ($)
                        </label>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          value={draftMonetization.channelBoostDailyUsd}
                          onChange={(e) =>
                            setDraftMonetization((p) => ({
                              ...p,
                              channelBoostDailyUsd: Number(e.target.value),
                            }))
                          }
                          className="w-full min-h-[38px] cl-surface-2 border cl-border rounded-xl px-3 text-xs font-mono cl-text"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="block text-[11px] font-medium cl-text-muted">
                          Platform Fee (%)
                        </label>
                        <input
                          type="number"
                          step="0.5"
                          min="0"
                          max="30"
                          value={draftMonetization.platformFeePct}
                          onChange={(e) =>
                            setDraftMonetization((p) => ({
                              ...p,
                              platformFeePct: Number(e.target.value),
                            }))
                          }
                          className="w-full min-h-[38px] cl-surface-2 border cl-border rounded-xl px-3 text-xs font-mono cl-text"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="block text-[11px] font-medium cl-text-muted">
                          Pro Max File (MB)
                        </label>
                        <input
                          type="number"
                          min="2"
                          max="10"
                          value={draftMonetization.proMaxAttachmentMb}
                          onChange={(e) =>
                            setDraftMonetization((p) => ({
                              ...p,
                              proMaxAttachmentMb: Number(e.target.value),
                            }))
                          }
                          className="w-full min-h-[38px] cl-surface-2 border cl-border rounded-xl px-3 text-xs font-mono cl-text"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="block text-[11px] font-medium cl-text-muted">
                          Pro Group Members
                        </label>
                        <input
                          type="number"
                          min="10"
                          max="250"
                          value={draftMonetization.proMaxGroupMembers}
                          onChange={(e) =>
                            setDraftMonetization((p) => ({
                              ...p,
                              proMaxGroupMembers: Number(e.target.value),
                            }))
                          }
                          className="w-full min-h-[38px] cl-surface-2 border cl-border rounded-xl px-3 text-xs font-mono cl-text"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t cl-border">
                      <div className="space-y-1">
                        <label className="block text-xs font-medium cl-text-muted">
                          Receiving UPI ID (Direct Payments)
                        </label>
                        <input
                          type="text"
                          maxLength={100}
                          value={draftMonetization.upiId}
                          onChange={(e) =>
                            setDraftMonetization((p) => ({ ...p, upiId: e.target.value }))
                          }
                          placeholder="merchant@okicici"
                          className="w-full min-h-[38px] cl-surface-2 border cl-border rounded-xl px-3 text-xs font-mono cl-text"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="block text-xs font-medium cl-text-muted">
                          Payment Gateway Label
                        </label>
                        <input
                          type="text"
                          maxLength={80}
                          value={draftMonetization.paymentGatewayLabel}
                          onChange={(e) =>
                            setDraftMonetization((p) => ({
                              ...p,
                              paymentGatewayLabel: e.target.value,
                            }))
                          }
                          placeholder="Stripe & UPI"
                          className="w-full min-h-[38px] cl-surface-2 border cl-border rounded-xl px-3 text-xs cl-text"
                        />
                      </div>
                    </div>

                    {/* Sponsored Click-to-Chat Banner Controls */}
                    <div className="pt-2 border-t cl-border space-y-3">
                      <ToggleRow
                        label="Show Sponsored Click-to-Chat Placement in Updates Tab"
                        description="Display a promoted business/creator card above Updates & Channels"
                        checked={draftMonetization.sponsorBannerEnabled}
                        onChange={(v) =>
                          setDraftMonetization((p) => ({ ...p, sponsorBannerEnabled: v }))
                        }
                      />
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <input
                          type="text"
                          maxLength={100}
                          value={draftMonetization.sponsorTitle}
                          onChange={(e) =>
                            setDraftMonetization((p) => ({
                              ...p,
                              sponsorTitle: e.target.value,
                            }))
                          }
                          placeholder="Sponsor Headline"
                          className="w-full min-h-[38px] cl-surface-2 border cl-border rounded-xl px-3 text-xs cl-text"
                        />
                        <input
                          type="text"
                          maxLength={128}
                          value={draftMonetization.sponsorContactUid}
                          onChange={(e) =>
                            setDraftMonetization((p) => ({
                              ...p,
                              sponsorContactUid: e.target.value,
                            }))
                          }
                          placeholder="Click-to-Chat Target User UID (optional)"
                          className="w-full min-h-[38px] cl-surface-2 border cl-border rounded-xl px-3 text-xs font-mono cl-text"
                        />
                        <input
                          type="text"
                          maxLength={240}
                          value={draftMonetization.sponsorBody}
                          onChange={(e) =>
                            setDraftMonetization((p) => ({
                              ...p,
                              sponsorBody: e.target.value,
                            }))
                          }
                          placeholder="Sponsor description copy..."
                          className="sm:col-span-2 w-full min-h-[38px] cl-surface-2 border cl-border rounded-xl px-3 text-xs cl-text"
                        />
                      </div>
                    </div>
                  </form>

                  {/* B2B White-Label Workspaces */}
                  <div className="cl-surface border cl-border rounded-2xl overflow-hidden">
                    <div className="px-5 py-3.5 border-b cl-border flex items-center gap-2">
                      <Building2 className="w-4 h-4 cl-accent-text" />
                      <h3 className="font-display text-sm font-bold cl-text">
                        White-Label Team Workspaces ({orgs.length})
                      </h3>
                    </div>
                    {orgs.length === 0 ? (
                      <p className="p-6 text-center text-xs cl-text-muted">
                        No B2B team workspaces provisioned yet.
                      </p>
                    ) : (
                      <div className="divide-y cl-border">
                        {orgs.map((org) => (
                          <div
                            key={org.orgId}
                            className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                          >
                            <div className="min-w-0 space-y-1">
                              <div className="flex items-center gap-2">
                                <span
                                  className="w-3 h-3 rounded-sm shrink-0"
                                  style={{ backgroundColor: org.brandColor || '#00a884' }}
                                />
                                <p className="text-xs font-bold cl-text">{org.name}</p>
                                <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded cl-surface-2 border cl-border cl-text-muted">
                                  {org.status}
                                </span>
                              </div>
                              <p className="text-[11px] cl-text-muted">
                                Seats: {org.memberUids.length}/{org.seatsPurchased} · Owner:{' '}
                                <span className="font-mono">{org.ownerUid}</span>
                              </p>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              {org.status !== 'active' && (
                                <button
                                  type="button"
                                  disabled={busyOrgId === org.orgId}
                                  onClick={() => handleUpdateOrgStatus(org, 'active')}
                                  className="min-h-[32px] px-3 rounded-lg cl-accent-bg text-[11px] font-semibold"
                                >
                                  Activate
                                </button>
                              )}
                              {org.status !== 'suspended' && (
                                <button
                                  type="button"
                                  disabled={busyOrgId === org.orgId}
                                  onClick={() => handleUpdateOrgStatus(org, 'suspended')}
                                  className="min-h-[32px] px-3 rounded-lg bg-rose-500/10 text-rose-600 dark:text-rose-300 text-[11px] font-semibold"
                                >
                                  Suspend
                                </button>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              );
            })()}

            {/* 2. USERS MANAGEMENT */}
            {section === 'users' && (
              <div className="space-y-4">
                <div className="cl-surface border cl-border rounded-2xl p-4 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="relative flex-1">
                      <Search className="w-4 h-4 cl-text-subtle absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={userSearch}
                        onChange={(e) => setUserSearch(e.target.value)}
                        placeholder="Search user by name, @handle, or ID..."
                        className="w-full min-h-[42px] cl-surface-2 border cl-border rounded-xl pl-10 pr-4 text-xs cl-text placeholder:text-slate-500 focus:outline-none focus:border-[var(--cl-accent)]"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={handleExportUsersCsv}
                      className="min-h-[42px] px-3.5 rounded-xl cl-surface-2 border cl-border text-xs font-semibold cl-text flex items-center justify-center gap-1.5 shrink-0"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Export CSV</span>
                    </button>
                  </div>

                  <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                    {(
                      [
                        ['all', 'All'],
                        ['online', 'Online'],
                        ['verified', 'Verified'],
                        ['suspended', 'Suspended'],
                        ['hidden', 'Hidden'],
                        ['admins', 'Admins'],
                      ] as const
                    ).map(([id, label]) => (
                      <button
                        key={id}
                        type="button"
                        onClick={() => setUserFilter(id)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                          userFilter === id
                            ? 'cl-accent-bg font-semibold'
                            : 'cl-surface-2 cl-text-muted hover:cl-text'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="cl-surface border cl-border rounded-2xl overflow-hidden">
                  {loadingUsers ? (
                    <p className="p-8 text-center text-xs cl-text-muted">Loading users...</p>
                  ) : filteredUsers.length === 0 ? (
                    <p className="p-8 text-center text-xs cl-text-muted">
                      No matching users found.
                    </p>
                  ) : (
                    <div className="divide-y cl-border">
                      {filteredUsers.map((u) => {
                        const ctrl = controlsByUid[u.uid];
                        const adm = adminsByUid[u.uid];
                        const isSelf = u.uid === currentUser.uid;
                        return (
                          <div
                            key={u.uid}
                            className="p-3.5 sm:px-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-black/[0.02] dark:hover:bg-white/[0.02]"
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <Avatar
                                src={u.avatarUrl}
                                name={u.displayName}
                                size="md"
                                isOnline={u.isOnline}
                              />
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5 min-w-0">
                                  <p className="text-sm font-semibold cl-text truncate">
                                    {u.displayName}
                                  </p>
                                  {ctrl?.verifiedBadge && (
                                    <BadgeCheck
                                      aria-label="Verified User"
                                      className="w-4 h-4 text-emerald-500 shrink-0"
                                    />
                                  )}
                                  {adm && (
                                    <ShieldCheck
                                      aria-label="Admin"
                                      className="w-4 h-4 cl-accent-text shrink-0"
                                    />
                                  )}
                                </div>
                                <p className="text-xs cl-text-muted truncate">
                                  @{u.handle}
                                  {' · '}
                                  {u.isOnline ? 'Online' : 'Offline'}
                                  {!u.discoverable && ' · Hidden'}
                                  {ctrl?.suspended && ' · Suspended'}
                                  {ctrl?.mutedGlobally && ' · Muted'}
                                  {adm && ` · ${adm.role.replace('_', ' ')}`}
                                </p>
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => onStartDirectChatWithUser(u)}
                                title="Message user"
                                className="min-h-[34px] px-2.5 rounded-lg cl-surface-2 border cl-border text-xs cl-text flex items-center gap-1"
                              >
                                <MessageSquare className="w-3.5 h-3.5" />
                                <span>Chat</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleQuickToggleVerified(u)}
                                className={`min-h-[34px] px-2.5 rounded-lg border text-xs flex items-center gap-1 ${
                                  ctrl?.verifiedBadge
                                    ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-300 font-semibold'
                                    : 'cl-surface-2 cl-border cl-text-muted'
                                }`}
                              >
                                <BadgeCheck className="w-3.5 h-3.5" />
                                <span>{ctrl?.verifiedBadge ? 'Verified' : 'Verify'}</span>
                              </button>
                              {!isSelf && (
                                <button
                                  type="button"
                                  onClick={() => handleQuickToggleSuspend(u)}
                                  className={`min-h-[34px] px-2.5 rounded-lg border text-xs flex items-center gap-1 ${
                                    ctrl?.suspended
                                      ? 'border-rose-500/40 bg-rose-500/10 text-rose-600 dark:text-rose-300 font-semibold'
                                      : 'cl-surface-2 cl-border cl-text-muted'
                                  }`}
                                >
                                  <Ban className="w-3.5 h-3.5" />
                                  <span>{ctrl?.suspended ? 'Restore' : 'Suspend'}</span>
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => handleOpenUserEditor(u)}
                                className="min-h-[34px] px-3 rounded-lg cl-accent-soft text-xs font-semibold"
                              >
                                Manage
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* 3. GROUPS & CHATS */}
            {section === 'groups' && (
              <div className="space-y-4">
                <div className="cl-surface border cl-border rounded-2xl p-4 space-y-3">
                  <div className="relative">
                    <Search className="w-4 h-4 cl-text-subtle absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={chatSearch}
                      onChange={(e) => setChatSearch(e.target.value)}
                      placeholder="Search groups or chat rooms by name or ID..."
                      className="w-full min-h-[42px] cl-surface-2 border cl-border rounded-xl pl-10 pr-4 text-xs cl-text placeholder:text-slate-500 focus:outline-none focus:border-[var(--cl-accent)]"
                    />
                  </div>
                  <div className="flex items-center gap-1.5 overflow-x-auto">
                    {(
                      [
                        ['all', 'All Rooms'],
                        ['group', 'Groups Only'],
                        ['direct', 'Direct Chats'],
                        ['announcements', 'Announcements Only'],
                      ] as const
                    ).map(([id, label]) => (
                      <button
                        key={id}
                        type="button"
                        onClick={() => setChatFilter(id)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap ${
                          chatFilter === id
                            ? 'cl-accent-bg font-semibold'
                            : 'cl-surface-2 cl-text-muted hover:cl-text'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="cl-surface border cl-border rounded-2xl overflow-hidden">
                  {loadingChats ? (
                    <p className="p-8 text-center text-xs cl-text-muted">Loading rooms...</p>
                  ) : filteredChats.length === 0 ? (
                    <p className="p-8 text-center text-xs cl-text-muted">No matching chats found.</p>
                  ) : (
                    <div className="divide-y cl-border">
                      {filteredChats.map((chat) => (
                        <div
                          key={chat.chatId}
                          className="p-3.5 sm:px-5 flex items-center justify-between gap-3"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <Avatar
                              src={chat.avatarUrl}
                              name={chat.title || (chat.type === 'group' ? 'Group' : 'Direct Chat')}
                              size="md"
                              isGroup={chat.type === 'group'}
                            />
                            <div className="min-w-0">
                              <p className="text-sm font-semibold cl-text truncate">
                                {chat.title || (chat.type === 'direct' ? 'Encrypted Direct Chat' : 'Untitled Group')}
                              </p>
                              <p className="text-xs cl-text-muted truncate">
                                {chat.type === 'group' ? 'Group' : 'Direct'} ·{' '}
                                <span className="font-mono tabular-nums">{chat.memberCount}</span>{' '}
                                members
                                {chat.announcementsOnly ? ' · Announcements only' : ''}
                                {chat.disappearingSeconds > 0
                                  ? ` · Auto-expire ${chat.disappearingSeconds}s`
                                  : ''}
                              </p>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleInspectChat(chat)}
                            className="min-h-[36px] px-3.5 rounded-xl cl-accent-soft text-xs font-semibold shrink-0"
                          >
                            Manage Room
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* 4. STATUSES MODERATION */}
            {section === 'statuses' && (
              <div className="space-y-4">
                <div className="cl-surface border cl-border rounded-2xl p-4">
                  <div className="relative">
                    <Search className="w-4 h-4 cl-text-subtle absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={statusSearch}
                      onChange={(e) => setStatusSearch(e.target.value)}
                      placeholder="Filter active 24h status stories by author or text..."
                      className="w-full min-h-[42px] cl-surface-2 border cl-border rounded-xl pl-10 pr-4 text-xs cl-text placeholder:text-slate-500 focus:outline-none focus:border-[var(--cl-accent)]"
                    />
                  </div>
                </div>

                {loadingStatuses ? (
                  <p className="p-8 text-center text-xs cl-text-muted">Loading active statuses...</p>
                ) : filteredStatuses.length === 0 ? (
                  <div className="cl-surface border cl-border rounded-2xl p-8 text-center text-xs cl-text-muted">
                    No active 24-hour status stories right now.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                    {filteredStatuses.map((st) => (
                      <div
                        key={st.statusId}
                        className="cl-surface border cl-border rounded-2xl overflow-hidden flex flex-col justify-between"
                      >
                        <div className="p-3.5 flex items-center justify-between gap-2 border-b cl-border">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <Avatar src={st.authorAvatar} name={st.authorName} size="sm" />
                            <div className="min-w-0">
                              <p className="text-xs font-semibold cl-text truncate">
                                {st.authorName}
                              </p>
                              <p className="text-[11px] cl-text-subtle">
                                {st.kind} · expires{' '}
                                {formatDateTime(st.expiresAtMs)}
                              </p>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleDeleteStatus(st)}
                            className="min-h-[34px] px-2.5 rounded-lg bg-rose-500/10 text-rose-600 dark:text-rose-300 text-xs font-semibold flex items-center gap-1 shrink-0"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Remove</span>
                          </button>
                        </div>

                        {st.kind === 'image' && st.mediaDataUrl ? (
                          <div className="relative h-44 bg-black">
                            <img
                              src={st.mediaDataUrl}
                              alt={st.text || st.authorName}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover"
                            />
                            {st.text && (
                              <div className="absolute inset-x-0 bottom-0 p-2.5 bg-gradient-to-t from-black/80 to-transparent text-white text-xs line-clamp-2">
                                {st.text}
                              </div>
                            )}
                          </div>
                        ) : (
                          <div
                            className="h-44 p-4 flex items-center justify-center text-center text-white text-sm font-medium"
                            style={{ backgroundColor: (st.bgColor || '#0F3D2E').split('|')[0] }}
                          >
                            <p className="line-clamp-5">{st.text || 'Text Status'}</p>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* 5. LINKS & CALLS */}
            {section === 'links' && (
              <div className="space-y-6">
                <div className="cl-surface border cl-border rounded-2xl overflow-hidden">
                  <div className="px-5 py-3.5 border-b cl-border flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Phone className="w-4 h-4 cl-accent-text" />
                      <h3 className="font-display text-sm font-bold cl-text">
                        Shareable Call Links ({callLinks.length})
                      </h3>
                    </div>
                  </div>
                  {loadingLinks ? (
                    <p className="p-6 text-center text-xs cl-text-muted">Loading call links...</p>
                  ) : callLinks.length === 0 ? (
                    <p className="p-6 text-center text-xs cl-text-muted">
                      No shareable call links created yet.
                    </p>
                  ) : (
                    <div className="divide-y cl-border">
                      {callLinks.map((link) => (
                        <div
                          key={link.linkId}
                          className="p-3.5 sm:px-5 flex items-center justify-between gap-3"
                        >
                          <div className="min-w-0">
                            <p className="text-sm font-semibold cl-text truncate">{link.title}</p>
                            <p className="text-xs cl-text-muted truncate">
                              {link.callType} call · Host: {link.createdByName} ·{' '}
                              {link.revoked ? 'Revoked' : 'Active'}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleToggleCallLinkRevoked(link)}
                            className={`min-h-[34px] px-3 rounded-lg text-xs font-semibold border shrink-0 ${
                              link.revoked
                                ? 'cl-surface-2 cl-border cl-text'
                                : 'border-rose-500/40 bg-rose-500/10 text-rose-600 dark:text-rose-300'
                            }`}
                          >
                            {link.revoked ? 'Restore Link' : 'Revoke Link'}
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="cl-surface border cl-border rounded-2xl overflow-hidden">
                  <div className="px-5 py-3.5 border-b cl-border flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Link2 className="w-4 h-4 cl-accent-text" />
                      <h3 className="font-display text-sm font-bold cl-text">
                        Group Invite Links ({groupInvites.length})
                      </h3>
                    </div>
                  </div>
                  {loadingLinks ? (
                    <p className="p-6 text-center text-xs cl-text-muted">Loading invites...</p>
                  ) : groupInvites.length === 0 ? (
                    <p className="p-6 text-center text-xs cl-text-muted">
                      No group invite links created yet.
                    </p>
                  ) : (
                    <div className="divide-y cl-border">
                      {groupInvites.map((inv) => (
                        <div
                          key={inv.inviteCode}
                          className="p-3.5 sm:px-5 flex items-center justify-between gap-3"
                        >
                          <div className="min-w-0">
                            <p className="text-sm font-semibold cl-text truncate">{inv.title}</p>
                            <p className="text-xs cl-text-muted truncate">
                              By {inv.createdByName} · {inv.memberCount} members ·{' '}
                              {inv.revoked ? 'Revoked' : 'Active'}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleToggleInviteRevoked(inv)}
                            className={`min-h-[34px] px-3 rounded-lg text-xs font-semibold border shrink-0 ${
                              inv.revoked
                                ? 'cl-surface-2 cl-border cl-text'
                                : 'border-rose-500/40 bg-rose-500/10 text-rose-600 dark:text-rose-300'
                            }`}
                          >
                            {inv.revoked ? 'Restore Invite' : 'Revoke Invite'}
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* 6. REPORTS & SUPPORT */}
            {section === 'reports' && (
              <div className="space-y-4">
                <div className="cl-surface border cl-border rounded-2xl p-3 flex items-center gap-1.5 overflow-x-auto">
                  {(['open', 'investigating', 'resolved', 'dismissed', 'all'] as const).map(
                    (st) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => setReportFilter(st)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-medium capitalize whitespace-nowrap ${
                          reportFilter === st
                            ? 'cl-accent-bg font-semibold'
                            : 'cl-text-muted hover:cl-text'
                        }`}
                      >
                        {st}
                      </button>
                    ),
                  )}
                </div>

                <div className="cl-surface border cl-border rounded-2xl overflow-hidden">
                  {loadingReports ? (
                    <p className="p-8 text-center text-xs cl-text-muted">Loading reports...</p>
                  ) : filteredReports.length === 0 ? (
                    <p className="p-8 text-center text-xs cl-text-muted">
                      No reports in this category. Everything looks clean.
                    </p>
                  ) : (
                    <div className="divide-y cl-border">
                      {filteredReports.map((rep) => (
                        <div
                          key={rep.reportId}
                          className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                        >
                          <div className="min-w-0 space-y-1">
                            <div className="flex items-center gap-2">
                              <span
                                className={`text-xs font-semibold capitalize ${
                                  rep.status === 'open'
                                    ? 'text-rose-600 dark:text-rose-400'
                                    : rep.status === 'resolved'
                                      ? 'text-emerald-600 dark:text-emerald-400'
                                      : 'cl-text-muted'
                                }`}
                              >
                                {rep.status}
                              </span>
                              <span className="text-xs cl-text-subtle">·</span>
                              <span className="text-xs font-semibold cl-text truncate">
                                {rep.targetTitle}
                              </span>
                              <span className="text-xs cl-text-subtle">·</span>
                              <span className="text-xs cl-text-muted capitalize">{rep.reason}</span>
                            </div>
                            <p className="text-xs cl-text-muted">
                              Reported by {rep.reporterName} ·{' '}
                              <span className="font-mono tabular-nums">
                                {formatDateTime(rep.createdAt?.toMillis() ?? 0)}
                              </span>
                            </p>
                            {rep.details && (
                              <p className="text-xs cl-text line-clamp-2">{rep.details}</p>
                            )}
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedReport(rep);
                                setReportNote(rep.adminNote || '');
                              }}
                              className="min-h-[36px] px-3.5 rounded-xl cl-accent-soft text-xs font-semibold"
                            >
                              Review
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteReport(rep)}
                              aria-label="Delete report"
                              className="min-h-[36px] min-w-[36px] rounded-xl cl-surface-2 border cl-border text-rose-500 flex items-center justify-center"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* 7. APP CONTROLS & SETTINGS */}
            {section === 'settings' && (
              <form onSubmit={handleSavePlatformSettings} className="space-y-6">
                {/* Branding & Support */}
                <div className="cl-surface border cl-border rounded-2xl p-5 space-y-4">
                  <div className="flex items-center gap-2 font-display text-base font-bold cl-text">
                    <Settings className="w-4 h-4 cl-accent-text" />
                    <span>App Identity & Maintenance</span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <label className="block text-xs font-medium cl-text-muted">App Name</label>
                      <input
                        type="text"
                        maxLength={60}
                        value={draftConfig.appName}
                        onChange={(e) =>
                          setDraftConfig((prev) => ({ ...prev, appName: e.target.value }))
                        }
                        className="w-full min-h-[42px] cl-surface-2 border cl-border rounded-xl px-3 text-xs cl-text focus:outline-none focus:border-[var(--cl-accent)]"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="block text-xs font-medium cl-text-muted">
                        Support Contact Email
                      </label>
                      <input
                        type="email"
                        maxLength={160}
                        value={draftConfig.supportEmail}
                        onChange={(e) =>
                          setDraftConfig((prev) => ({ ...prev, supportEmail: e.target.value }))
                        }
                        className="w-full min-h-[42px] cl-surface-2 border cl-border rounded-xl px-3 text-xs cl-text focus:outline-none focus:border-[var(--cl-accent)]"
                      />
                    </div>
                  </div>

                  <ToggleRow
                    label="Maintenance Mode"
                    description="Temporarily pause app access for normal users while admins keep full access"
                    checked={draftConfig.maintenanceMode}
                    onChange={(v) => setDraftConfig((prev) => ({ ...prev, maintenanceMode: v }))}
                    danger
                  />

                  {draftConfig.maintenanceMode && (
                    <div className="space-y-1.5">
                      <label className="block text-xs font-medium cl-text-muted">
                        Maintenance Screen Message
                      </label>
                      <textarea
                        rows={2}
                        maxLength={300}
                        value={draftConfig.maintenanceMessage}
                        onChange={(e) =>
                          setDraftConfig((prev) => ({ ...prev, maintenanceMessage: e.target.value }))
                        }
                        className="w-full cl-surface-2 border cl-border rounded-xl p-3 text-xs cl-text focus:outline-none focus:border-[var(--cl-accent)] resize-none"
                      />
                    </div>
                  )}
                </div>

                {/* Global Announcement Broadcast Banner */}
                <div className="cl-surface border cl-border rounded-2xl p-5 space-y-4">
                  <div className="flex items-center gap-2 font-display text-base font-bold cl-text">
                    <Megaphone className="w-4 h-4 cl-accent-text" />
                    <span>Global Announcement Banner</span>
                  </div>

                  <ToggleRow
                    label="Show Announcement to All Users"
                    description="Display a live top notice bar across chats, status, and calls"
                    checked={draftConfig.announcementEnabled}
                    onChange={(v) =>
                      setDraftConfig((prev) => ({ ...prev, announcementEnabled: v }))
                    }
                  />

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="sm:col-span-2 space-y-1.5">
                      <label className="block text-xs font-medium cl-text-muted">
                        Banner Title
                      </label>
                      <input
                        type="text"
                        maxLength={100}
                        value={draftConfig.announcementTitle}
                        onChange={(e) =>
                          setDraftConfig((prev) => ({ ...prev, announcementTitle: e.target.value }))
                        }
                        placeholder="e.g. New Video Call Feature Live!"
                        className="w-full min-h-[42px] cl-surface-2 border cl-border rounded-xl px-3 text-xs cl-text focus:outline-none focus:border-[var(--cl-accent)]"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="block text-xs font-medium cl-text-muted">Urgency</label>
                      <select
                        value={draftConfig.announcementLevel}
                        onChange={(e) =>
                          setDraftConfig((prev) => ({
                            ...prev,
                            announcementLevel: e.target.value as PlatformConfig['announcementLevel'],
                          }))
                        }
                        className="w-full min-h-[42px] cl-surface-2 border cl-border rounded-xl px-3 text-xs cl-text focus:outline-none focus:border-[var(--cl-accent)]"
                      >
                        <option value="info">Info (Green)</option>
                        <option value="warning">Warning (Amber)</option>
                        <option value="urgent">Urgent (Red)</option>
                      </select>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label className="block text-xs font-medium cl-text-muted">
                      Announcement Message
                    </label>
                    <textarea
                      rows={2}
                      maxLength={400}
                      value={draftConfig.announcementBody}
                      onChange={(e) =>
                        setDraftConfig((prev) => ({ ...prev, announcementBody: e.target.value }))
                      }
                      placeholder="Write a clear message users will see immediately..."
                      className="w-full cl-surface-2 border cl-border rounded-xl p-3 text-xs cl-text focus:outline-none focus:border-[var(--cl-accent)] resize-none"
                    />
                  </div>
                </div>

                {/* Master Feature Toggles */}
                <div className="cl-surface border cl-border rounded-2xl p-5 space-y-2">
                  <div className="flex items-center gap-2 font-display text-base font-bold cl-text mb-2">
                    <Sliders className="w-4 h-4 cl-accent-text" />
                    <span>Messenger Feature Controls</span>
                  </div>

                  <ToggleRow
                    label="Enable Voice Calls"
                    description="Allow 1-on-1 and group encrypted voice calls"
                    checked={draftConfig.enableVoiceCalls}
                    onChange={(v) => setDraftConfig((prev) => ({ ...prev, enableVoiceCalls: v }))}
                  />
                  <ToggleRow
                    label="Enable Video Calls"
                    description="Allow live camera video calls and screen sharing"
                    checked={draftConfig.enableVideoCalls}
                    onChange={(v) => setDraftConfig((prev) => ({ ...prev, enableVideoCalls: v }))}
                  />
                  <ToggleRow
                    label="Enable Voice Messages"
                    description="Allow recording and sending voice notes in chats"
                    checked={draftConfig.enableVoiceMessages}
                    onChange={(v) =>
                      setDraftConfig((prev) => ({ ...prev, enableVoiceMessages: v }))
                    }
                  />
                  <ToggleRow
                    label="Enable 24-Hour Status Stories"
                    description="Allow users to post and view Status updates"
                    checked={draftConfig.enableStatuses}
                    onChange={(v) => setDraftConfig((prev) => ({ ...prev, enableStatuses: v }))}
                  />
                  <ToggleRow
                    label="Enable Group Creation"
                    description="Allow users to create new encrypted group rooms"
                    checked={draftConfig.enableGroups}
                    onChange={(v) => setDraftConfig((prev) => ({ ...prev, enableGroups: v }))}
                  />
                  <ToggleRow
                    label="Enable Photo & File Attachments"
                    description="Allow uploading images, audio files, and documents"
                    checked={draftConfig.enableAttachments}
                    onChange={(v) => setDraftConfig((prev) => ({ ...prev, enableAttachments: v }))}
                  />
                  <ToggleRow
                    label="Enable Shareable Invite & Call Links"
                    description="Allow generating group invite links and call room links"
                    checked={draftConfig.enableLinks}
                    onChange={(v) => setDraftConfig((prev) => ({ ...prev, enableLinks: v }))}
                  />
                </div>

                {/* Resource & Quota Safeguards */}
                <div className="cl-surface border cl-border rounded-2xl p-5 space-y-4">
                  <div className="flex items-center gap-2 font-display text-base font-bold cl-text">
                    <Shield className="w-4 h-4 cl-accent-text" />
                    <span>Resource & Quota Safeguards</span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="space-y-1.5">
                      <label className="block text-xs font-medium cl-text-muted">
                        Max Attachment Size
                      </label>
                      <select
                        value={draftConfig.maxAttachmentMb}
                        onChange={(e) =>
                          setDraftConfig((prev) => ({
                            ...prev,
                            maxAttachmentMb: Number(e.target.value),
                          }))
                        }
                        className="w-full min-h-[42px] cl-surface-2 border cl-border rounded-xl px-3 text-xs cl-text focus:outline-none focus:border-[var(--cl-accent)]"
                      >
                        <option value={0.5}>0.5 MB (Save Quota)</option>
                        <option value={1}>1 MB (Balanced)</option>
                        <option value={2}>2 MB (Standard Full Quality)</option>
                        <option value={6}>6 MB (Pro Limit)</option>
                        <option value={10}>10 MB (Enterprise Max)</option>
                      </select>
                    </div>

                    <div className="space-y-1.5">
                      <label className="block text-xs font-medium cl-text-muted">
                        Max Members per Group
                      </label>
                      <select
                        value={draftConfig.maxGroupMembers}
                        onChange={(e) =>
                          setDraftConfig((prev) => ({
                            ...prev,
                            maxGroupMembers: Number(e.target.value),
                          }))
                        }
                        className="w-full min-h-[42px] cl-surface-2 border cl-border rounded-xl px-3 text-xs cl-text focus:outline-none focus:border-[var(--cl-accent)]"
                      >
                        <option value={10}>10 Members</option>
                        <option value={25}>25 Members</option>
                        <option value={50}>50 Members (Max)</option>
                      </select>
                    </div>

                    <div className="space-y-1.5">
                      <label className="block text-xs font-medium cl-text-muted">
                        Global Default Timer
                      </label>
                      <select
                        value={draftConfig.defaultDisappearingSeconds}
                        onChange={(e) =>
                          setDraftConfig((prev) => ({
                            ...prev,
                            defaultDisappearingSeconds: Number(e.target.value),
                          }))
                        }
                        className="w-full min-h-[42px] cl-surface-2 border cl-border rounded-xl px-3 text-xs cl-text focus:outline-none focus:border-[var(--cl-accent)]"
                      >
                        <option value={0}>Off (Keep messages)</option>
                        <option value={86400}>24 Hours</option>
                        <option value={604800}>7 Days</option>
                      </select>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <button
                    type="button"
                    disabled={savingConfig}
                    onClick={() => setDraftConfig(DEFAULT_PLATFORM_CONFIG)}
                    className="min-h-[42px] px-4 rounded-xl cl-surface border cl-border text-xs font-medium cl-text-muted hover:cl-text"
                  >
                    Reset to Safe Defaults
                  </button>
                  <button
                    type="submit"
                    disabled={savingConfig}
                    className="min-h-[44px] px-6 rounded-xl cl-accent-bg text-sm font-semibold disabled:opacity-50 flex items-center gap-2"
                  >
                    <Check className="w-4 h-4" />
                    <span>{savingConfig ? 'Saving...' : 'Save All App Controls'}</span>
                  </button>
                </div>
              </form>
            )}

            {/* 8. ACTIVITY LOG */}
            {section === 'audit' && (
              <div className="cl-surface border cl-border rounded-2xl overflow-hidden">
                <div className="px-5 py-3.5 border-b cl-border flex items-center justify-between">
                  <h3 className="font-display text-sm font-bold cl-text">
                    Admin Activity Audit Trail ({auditLogs.length})
                  </h3>
                  <button
                    type="button"
                    onClick={handleExportAdminJson}
                    className="text-xs font-semibold cl-accent-text hover:underline"
                  >
                    Download JSON
                  </button>
                </div>
                {loadingAudit ? (
                  <p className="p-8 text-center text-xs cl-text-muted">Loading audit logs...</p>
                ) : auditLogs.length === 0 ? (
                  <p className="p-8 text-center text-xs cl-text-muted">
                    No admin actions recorded yet. Every setting or moderation action appears here.
                  </p>
                ) : (
                  <div className="divide-y cl-border">
                    {auditLogs.map((log) => (
                      <div
                        key={log.logId}
                        className="p-3.5 sm:px-5 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-semibold cl-text">
                            {log.action} · <span className="cl-accent-text">{log.actorName}</span>
                          </p>
                          <p className="text-xs cl-text-muted truncate">{log.summary}</p>
                        </div>
                        <span className="text-[11px] font-mono tabular-nums cl-text-subtle shrink-0">
                          {formatDateTime(log.createdAt?.toMillis() ?? 0)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* User Controls Modal */}
      {editingUser && editUserForm && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => !savingUser && setEditingUser(null)}
        >
          <form
            onSubmit={handleSaveUserEditor}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md cl-surface border cl-border rounded-2xl p-5 space-y-4 shadow-2xl max-h-[90dvh] overflow-y-auto"
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <Avatar src={editingUser.avatarUrl} name={editingUser.displayName} size="md" />
                <div className="min-w-0">
                  <h3 className="font-display text-sm font-bold cl-text truncate">
                    Manage {editingUser.displayName}
                  </h3>
                  <p className="text-xs cl-text-muted truncate">@{editingUser.handle}</p>
                </div>
              </div>
              <button
                type="button"
                disabled={savingUser}
                onClick={() => setEditingUser(null)}
                aria-label="Close user modal"
                className="min-h-[34px] min-w-[34px] rounded-xl cl-text-muted flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="divide-y cl-border">
              <ToggleRow
                label="Verified Checkmark Badge"
                description="Show official green verification tick next to name"
                checked={editUserForm.verifiedBadge}
                onChange={(v) =>
                  setEditUserForm((prev) => (prev ? { ...prev, verifiedBadge: v } : prev))
                }
              />
              <ToggleRow
                label="Visible in Contact Search"
                description="Allow other users to find this user by name or @handle"
                checked={editUserForm.discoverable}
                onChange={(v) =>
                  setEditUserForm((prev) => (prev ? { ...prev, discoverable: v } : prev))
                }
              />
              {editingUser.uid !== currentUser.uid && (
                <>
                  <ToggleRow
                    label="Global Read-Only Mute"
                    description="Allow reading chats but block sending new messages"
                    checked={editUserForm.mutedGlobally}
                    onChange={(v) =>
                      setEditUserForm((prev) => (prev ? { ...prev, mutedGlobally: v } : prev))
                    }
                    danger
                  />
                  <ToggleRow
                    label="Suspend Account"
                    description="Immediately block access to chats and calls"
                    checked={editUserForm.suspended}
                    onChange={(v) =>
                      setEditUserForm((prev) => (prev ? { ...prev, suspended: v } : prev))
                    }
                    danger
                  />
                </>
              )}
            </div>

            {editUserForm.suspended && editingUser.uid !== currentUser.uid && (
              <div className="space-y-1">
                <label className="block text-xs font-medium cl-text-muted">
                  Suspension Reason (shown to user)
                </label>
                <input
                  type="text"
                  maxLength={240}
                  value={editUserForm.suspensionReason}
                  onChange={(e) =>
                    setEditUserForm((prev) =>
                      prev ? { ...prev, suspensionReason: e.target.value } : prev,
                    )
                  }
                  placeholder="Policy violation or spam activity"
                  className="w-full min-h-[40px] cl-surface-2 border cl-border rounded-xl px-3 text-xs cl-text"
                />
              </div>
            )}

            <div className="space-y-1">
              <label className="block text-xs font-medium cl-text-muted">Admin Role</label>
              <select
                value={editUserForm.adminRole}
                disabled={
                  editingUser.uid === currentUser.uid ||
                  adminsByUid[editingUser.uid]?.email?.toLowerCase() ===
                    BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase()
                }
                onChange={(e) =>
                  setEditUserForm((prev) =>
                    prev ? { ...prev, adminRole: e.target.value as '' | AdminRole } : prev,
                  )
                }
                className="w-full min-h-[40px] cl-surface-2 border cl-border rounded-xl px-3 text-xs cl-text disabled:opacity-60"
              >
                <option value="">Standard User</option>
                <option value="moderator">Moderator</option>
                <option value="admin">Admin</option>
                <option value="super_admin">Super Admin</option>
              </select>
            </div>

            <div className="space-y-1">
              <label className="block text-xs font-medium cl-text-muted">
                Private Admin Note
              </label>
              <textarea
                rows={2}
                maxLength={400}
                value={editUserForm.adminNote}
                onChange={(e) =>
                  setEditUserForm((prev) =>
                    prev ? { ...prev, adminNote: e.target.value } : prev,
                  )
                }
                placeholder="Internal moderation notes..."
                className="w-full cl-surface-2 border cl-border rounded-xl p-2.5 text-xs cl-text resize-none"
              />
            </div>

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={savingUser}
                onClick={() => setEditingUser(null)}
                className="min-h-[40px] px-4 rounded-xl cl-surface-2 border cl-border text-xs font-medium cl-text"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingUser}
                className="min-h-[40px] px-4 rounded-xl cl-accent-bg text-xs font-semibold disabled:opacity-50"
              >
                {savingUser ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Group / Chat Moderation Modal */}
      {selectedChat && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => !savingGroup && setSelectedChat(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg cl-surface border cl-border rounded-2xl p-5 space-y-4 shadow-2xl max-h-[90dvh] overflow-y-auto"
          >
            <div className="flex items-center justify-between gap-3">
              <h3 className="font-display text-sm font-bold cl-text truncate">
                Moderate {selectedChat.type === 'group' ? 'Group' : 'Chat'}:{' '}
                {selectedChat.title || selectedChat.chatId}
              </h3>
              <button
                type="button"
                onClick={() => setSelectedChat(null)}
                aria-label="Close room modal"
                className="min-h-[34px] min-w-[34px] rounded-xl cl-text-muted flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveGroupModeration} className="space-y-3">
              <div className="space-y-1">
                <label className="block text-xs font-medium cl-text-muted">Room Title</label>
                <input
                  type="text"
                  maxLength={100}
                  value={groupEditTitle}
                  onChange={(e) => setGroupEditTitle(e.target.value)}
                  className="w-full min-h-[40px] cl-surface-2 border cl-border rounded-xl px-3 text-xs cl-text"
                />
              </div>
              <div className="space-y-1">
                <label className="block text-xs font-medium cl-text-muted">Description</label>
                <textarea
                  rows={2}
                  maxLength={300}
                  value={groupEditDesc}
                  onChange={(e) => setGroupEditDesc(e.target.value)}
                  className="w-full cl-surface-2 border cl-border rounded-xl p-2.5 text-xs cl-text resize-none"
                />
              </div>
              {selectedChat.type === 'group' && (
                <ToggleRow
                  label="Announcements Only Mode"
                  description="Only group admins can send messages in this group"
                  checked={groupEditAnnounce}
                  onChange={setGroupEditAnnounce}
                />
              )}
              <div className="space-y-1">
                <label className="block text-xs font-medium cl-text-muted">
                  Disappearing Timer
                </label>
                <select
                  value={groupEditTimer}
                  onChange={(e) => setGroupEditTimer(Number(e.target.value))}
                  className="w-full min-h-[40px] cl-surface-2 border cl-border rounded-xl px-3 text-xs cl-text"
                >
                  <option value={0}>Off</option>
                  <option value={30}>30 seconds</option>
                  <option value={300}>5 minutes</option>
                  <option value={3600}>1 hour</option>
                  <option value={86400}>24 hours</option>
                  <option value={604800}>7 days</option>
                </select>
              </div>
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={savingGroup}
                  className="min-h-[38px] px-4 rounded-xl cl-accent-bg text-xs font-semibold"
                >
                  {savingGroup ? 'Saving...' : 'Update Room'}
                </button>
              </div>
            </form>

            <div className="pt-3 border-t cl-border space-y-2">
              <p className="text-xs font-semibold cl-text">
                Members ({selectedChatMembers.length})
              </p>
              {loadingMembers ? (
                <p className="text-xs cl-text-muted">Loading members...</p>
              ) : (
                <div className="divide-y cl-border max-h-48 overflow-y-auto">
                  {selectedChatMembers.map((m) => (
                    <div key={m.uid} className="py-2 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <Avatar src={m.avatarUrl} name={m.displayName} size="sm" />
                        <div className="min-w-0">
                          <p className="text-xs font-semibold cl-text truncate">{m.displayName}</p>
                          <p className="text-[11px] cl-text-muted capitalize">{m.role}</p>
                        </div>
                      </div>
                      {m.uid !== currentUser.uid && (
                        <button
                          type="button"
                          onClick={() => handleRemoveMember(m)}
                          className="min-h-[30px] px-2.5 rounded-lg bg-rose-500/10 text-rose-600 dark:text-rose-300 text-[11px] font-semibold flex items-center gap-1"
                        >
                          <UserMinus className="w-3 h-3" />
                          <span>Remove</span>
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Report Review Modal */}
      {selectedReport && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => !savingReport && setSelectedReport(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md cl-surface border cl-border rounded-2xl p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <ShieldAlert className="w-4 h-4 text-rose-500" />
                <h3 className="font-display text-sm font-bold cl-text">Review Report</h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedReport(null)}
                aria-label="Close report modal"
                className="min-h-[34px] min-w-[34px] rounded-xl cl-text-muted flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 rounded-xl cl-surface-2 border cl-border space-y-1 text-xs">
              <p className="font-semibold cl-text">
                {selectedReport.targetTitle} ({selectedReport.targetType})
              </p>
              <p className="cl-text-muted capitalize">
                Reason: {selectedReport.reason} · By {selectedReport.reporterName}
              </p>
              {selectedReport.details && <p className="cl-text pt-1">{selectedReport.details}</p>}
            </div>

            <div className="space-y-1">
              <label className="block text-xs font-medium cl-text-muted">Admin Note</label>
              <textarea
                rows={2}
                maxLength={400}
                value={reportNote}
                onChange={(e) => setReportNote(e.target.value)}
                placeholder="Write resolution details..."
                className="w-full cl-surface-2 border cl-border rounded-xl p-2.5 text-xs cl-text resize-none"
              />
            </div>

            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                disabled={savingReport}
                onClick={() => handleUpdateReport('investigating')}
                className="min-h-[38px] rounded-xl cl-surface-2 border cl-border text-xs font-semibold cl-text"
              >
                Investigating
              </button>
              <button
                type="button"
                disabled={savingReport}
                onClick={() => handleUpdateReport('dismissed')}
                className="min-h-[38px] rounded-xl cl-surface-2 border cl-border text-xs font-semibold cl-text-muted"
              >
                Dismiss
              </button>
              <button
                type="button"
                disabled={savingReport}
                onClick={() => handleUpdateReport('resolved')}
                className="min-h-[38px] rounded-xl cl-accent-bg text-xs font-semibold flex items-center justify-center gap-1"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>Resolve</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
