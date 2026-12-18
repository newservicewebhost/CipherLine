import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getCountFromServer,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import { makeId } from './chatService';
import { db, handleFirestoreError, OperationType } from './firebase';
import type {
  AbuseReport,
  AdminAuditLog,
  AdminMember,
  AdminRole,
  AuditTargetType,
  CallLink,
  ChatMember,
  ChatMeta,
  DirectoryUser,
  GroupInvite,
  PlatformConfig,
  ReportReason,
  ReportStatus,
  ReportTargetType,
  StatusPost,
  UserControl,
} from './types';

export const BOOTSTRAPPED_ADMIN_EMAIL = 'newservicewebhost@gmail.com';

export const DEFAULT_PLATFORM_CONFIG: PlatformConfig = {
  configId: 'global',
  appName: 'CipherLine',
  supportEmail: BOOTSTRAPPED_ADMIN_EMAIL,
  maintenanceMode: false,
  maintenanceMessage:
    'CipherLine is undergoing brief scheduled maintenance. Messaging and calls will resume shortly.',
  announcementEnabled: false,
  announcementTitle: '',
  announcementBody: '',
  announcementLevel: 'info',
  allowRegistration: true,
  enableVoiceCalls: true,
  enableVideoCalls: true,
  enableVoiceMessages: true,
  enableStatuses: true,
  enableGroups: true,
  enableAttachments: true,
  enableLinks: true,
  maxAttachmentMb: 2,
  maxGroupMembers: 50,
  defaultDisappearingSeconds: 0,
  updatedBy: '',
  updatedAt: null,
};

export function isBootstrappedAdminUser(user: User | null): boolean {
  if (!user) return false;
  return (
    Boolean(user.emailVerified) &&
    (user.email || '').toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase()
  );
}

export async function checkAdminMembership(user: User): Promise<AdminMember | null> {
  if (isBootstrappedAdminUser(user)) {
    const ref = doc(db, 'admins', user.uid);
    try {
      const snap = await getDoc(ref);
      if (snap.exists()) {
        return snap.data() as AdminMember;
      }
      const record = {
        uid: user.uid,
        email: (user.email || BOOTSTRAPPED_ADMIN_EMAIL).slice(0, 160),
        displayName: (user.displayName || 'Super Admin').slice(0, 80),
        role: 'super_admin' as AdminRole,
        grantedBy: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(ref, record);
      return {
        uid: record.uid,
        email: record.email,
        displayName: record.displayName,
        role: 'super_admin',
        grantedBy: record.grantedBy,
        createdAt: null,
        updatedAt: null,
      };
    } catch {
      return {
        uid: user.uid,
        email: user.email || BOOTSTRAPPED_ADMIN_EMAIL,
        displayName: user.displayName || 'Super Admin',
        role: 'super_admin',
        grantedBy: user.uid,
        createdAt: null,
        updatedAt: null,
      };
    }
  }

  try {
    const snap = await getDoc(doc(db, 'admins', user.uid));
    return snap.exists() ? (snap.data() as AdminMember) : null;
  } catch {
    return null;
  }
}

export function subscribePlatformConfig(
  onChange: (cfg: PlatformConfig) => void,
): Unsubscribe {
  return onSnapshot(
    doc(db, 'platformConfig', 'global'),
    (snap) => {
      if (snap.exists()) {
        onChange({ ...DEFAULT_PLATFORM_CONFIG, ...(snap.data() as Partial<PlatformConfig>) });
      } else {
        onChange(DEFAULT_PLATFORM_CONFIG);
      }
    },
    () => {
      onChange(DEFAULT_PLATFORM_CONFIG);
    },
  );
}

export function subscribeMyUserControl(
  uid: string,
  onChange: (ctrl: UserControl | null) => void,
): Unsubscribe {
  return onSnapshot(
    doc(db, 'userControls', uid),
    (snap) => {
      onChange(snap.exists() ? (snap.data() as UserControl) : null);
    },
    () => {
      onChange(null);
    },
  );
}

export async function writeAdminAuditLog(params: {
  actorUid: string;
  actorName: string;
  action: string;
  targetType: AuditTargetType;
  targetId: string;
  summary: string;
}): Promise<void> {
  const logId = makeId('aud');
  try {
    await setDoc(doc(db, 'adminAuditLogs', logId), {
      logId,
      actorUid: params.actorUid,
      actorName: params.actorName.slice(0, 80) || 'Admin',
      action: params.action.slice(0, 80),
      targetType: params.targetType,
      targetId: params.targetId.slice(0, 128),
      summary: params.summary.slice(0, 300),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `adminAuditLogs/${logId}`);
  }
}

export async function savePlatformConfig(
  config: PlatformConfig,
  actorUid: string,
  actorName: string,
): Promise<void> {
  const payload = {
    configId: 'global',
    appName: (config.appName.trim() || 'CipherLine').slice(0, 60),
    supportEmail: config.supportEmail.trim().slice(0, 160),
    maintenanceMode: Boolean(config.maintenanceMode),
    maintenanceMessage: config.maintenanceMessage.trim().slice(0, 300),
    announcementEnabled: Boolean(config.announcementEnabled),
    announcementTitle: config.announcementTitle.trim().slice(0, 100),
    announcementBody: config.announcementBody.trim().slice(0, 400),
    announcementLevel: config.announcementLevel,
    allowRegistration: Boolean(config.allowRegistration),
    enableVoiceCalls: Boolean(config.enableVoiceCalls),
    enableVideoCalls: Boolean(config.enableVideoCalls),
    enableVoiceMessages: Boolean(config.enableVoiceMessages),
    enableStatuses: Boolean(config.enableStatuses),
    enableGroups: Boolean(config.enableGroups),
    enableAttachments: Boolean(config.enableAttachments),
    enableLinks: Boolean(config.enableLinks),
    maxAttachmentMb: Math.min(10, Math.max(0.25, Number(config.maxAttachmentMb) || 2)),
    maxGroupMembers: Math.min(50, Math.max(2, Math.round(Number(config.maxGroupMembers) || 50))),
    defaultDisappearingSeconds: Math.min(
      604800,
      Math.max(0, Math.round(Number(config.defaultDisappearingSeconds) || 0)),
    ),
    updatedBy: actorUid,
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'platformConfig', 'global'), payload);
    await writeAdminAuditLog({
      actorUid,
      actorName,
      action: 'Updated Platform Settings',
      targetType: 'config',
      targetId: 'global',
      summary: `Saved global config (maintenance: ${payload.maintenanceMode ? 'ON' : 'OFF'}, announcement: ${payload.announcementEnabled ? 'ON' : 'OFF'})`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'platformConfig/global');
  }
}

export async function submitAbuseReport(params: {
  reporterUid: string;
  reporterName: string;
  targetType: ReportTargetType;
  targetId: string;
  targetTitle: string;
  reason: ReportReason;
  details: string;
}): Promise<string> {
  const reportId = makeId('rep');
  try {
    await setDoc(doc(db, 'reports', reportId), {
      reportId,
      reporterUid: params.reporterUid,
      reporterName: (params.reporterName.trim() || 'User').slice(0, 80),
      targetType: params.targetType,
      targetId: params.targetId.slice(0, 128),
      targetTitle: (params.targetTitle.trim() || 'Item').slice(0, 100),
      reason: params.reason,
      details: params.details.trim().slice(0, 600),
      status: 'open',
      adminNote: '',
      resolvedBy: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return reportId;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `reports/${reportId}`);
  }
}

export interface AdminOverviewCounts {
  totalUsers: number;
  onlineUsers: number;
  totalChats: number;
  activeStatuses: number;
  openReports: number;
  activeLinks: number;
  adminCount: number;
}

export async function fetchAdminOverviewCounts(): Promise<AdminOverviewCounts> {
  try {
    const [
      usersSnap,
      onlineSnap,
      chatsSnap,
      statusesSnap,
      openReportsSnap,
      callLinksSnap,
      adminsSnap,
    ] = await Promise.all([
      getCountFromServer(collection(db, 'userDirectory')),
      getCountFromServer(query(collection(db, 'userDirectory'), where('isOnline', '==', true))),
      getCountFromServer(collection(db, 'chats')),
      getCountFromServer(query(collection(db, 'statuses'), where('expiresAtMs', '>', Date.now()))),
      getCountFromServer(query(collection(db, 'reports'), where('status', '==', 'open'))),
      getCountFromServer(query(collection(db, 'callLinks'), where('revoked', '==', false))),
      getCountFromServer(collection(db, 'admins')),
    ]);

    return {
      totalUsers: usersSnap.data().count,
      onlineUsers: onlineSnap.data().count,
      totalChats: chatsSnap.data().count,
      activeStatuses: statusesSnap.data().count,
      openReports: openReportsSnap.data().count,
      activeLinks: callLinksSnap.data().count,
      adminCount: Math.max(1, adminsSnap.data().count),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'admin_overview_counts');
  }
}

export async function fetchAdminUsersDirectory(): Promise<{
  users: DirectoryUser[];
  controlsByUid: Record<string, UserControl>;
  adminsByUid: Record<string, AdminMember>;
}> {
  try {
    const [usersSnap, controlsSnap, adminsSnap] = await Promise.all([
      getDocs(query(collection(db, 'userDirectory'), limit(200))),
      getDocs(query(collection(db, 'userControls'), limit(200))),
      getDocs(query(collection(db, 'admins'), limit(50))),
    ]);

    const users = usersSnap.docs
      .map((d) => d.data() as DirectoryUser)
      .sort((a, b) => (b.lastSeen?.toMillis() ?? 0) - (a.lastSeen?.toMillis() ?? 0));

    const controlsByUid: Record<string, UserControl> = {};
    controlsSnap.docs.forEach((d) => {
      const data = d.data() as UserControl;
      controlsByUid[data.uid] = data;
    });

    const adminsByUid: Record<string, AdminMember> = {};
    adminsSnap.docs.forEach((d) => {
      const data = d.data() as AdminMember;
      adminsByUid[data.uid] = data;
    });

    return { users, controlsByUid, adminsByUid };
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'userDirectory');
  }
}

export async function upsertUserControl(params: {
  targetUid: string;
  targetName: string;
  verifiedBadge: boolean;
  suspended: boolean;
  suspensionReason: string;
  mutedGlobally: boolean;
  adminNote: string;
  actorUid: string;
  actorName: string;
  summary: string;
}): Promise<void> {
  try {
    await setDoc(doc(db, 'userControls', params.targetUid), {
      uid: params.targetUid,
      verifiedBadge: params.verifiedBadge,
      suspended: params.suspended,
      suspensionReason: params.suspensionReason.trim().slice(0, 240),
      mutedGlobally: params.mutedGlobally,
      adminNote: params.adminNote.trim().slice(0, 400),
      updatedBy: params.actorUid,
      updatedAt: serverTimestamp(),
    });
    await writeAdminAuditLog({
      actorUid: params.actorUid,
      actorName: params.actorName,
      action: 'Updated User Control',
      targetType: 'user',
      targetId: params.targetUid,
      summary: `${params.targetName}: ${params.summary}`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `userControls/${params.targetUid}`);
  }
}

export async function adminToggleUserDiscoverable(params: {
  user: DirectoryUser;
  discoverable: boolean;
  actorUid: string;
  actorName: string;
}): Promise<void> {
  try {
    await updateDoc(doc(db, 'userDirectory', params.user.uid), {
      discoverable: params.discoverable,
      updatedAt: serverTimestamp(),
    });
    await writeAdminAuditLog({
      actorUid: params.actorUid,
      actorName: params.actorName,
      action: params.discoverable ? 'Unhid User Profile' : 'Hid User Profile',
      targetType: 'user',
      targetId: params.user.uid,
      summary: `${params.user.displayName} set discoverable=${String(params.discoverable)}`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `userDirectory/${params.user.uid}`);
  }
}

export async function grantOrUpdateAdminRole(params: {
  targetUid: string;
  email: string;
  displayName: string;
  role: AdminRole;
  actorUid: string;
  actorName: string;
}): Promise<void> {
  try {
    await setDoc(doc(db, 'admins', params.targetUid), {
      uid: params.targetUid,
      email: (params.email.trim() || `${params.targetUid}@cipherline.app`).slice(0, 160),
      displayName: (params.displayName.trim() || 'Admin').slice(0, 80),
      role: params.role,
      grantedBy: params.actorUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await writeAdminAuditLog({
      actorUid: params.actorUid,
      actorName: params.actorName,
      action: 'Assigned Admin Role',
      targetType: 'admin',
      targetId: params.targetUid,
      summary: `${params.displayName} granted role "${params.role}"`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `admins/${params.targetUid}`);
  }
}

export async function revokeAdminRole(params: {
  targetUid: string;
  targetName: string;
  actorUid: string;
  actorName: string;
}): Promise<void> {
  try {
    await deleteDoc(doc(db, 'admins', params.targetUid));
    await writeAdminAuditLog({
      actorUid: params.actorUid,
      actorName: params.actorName,
      action: 'Revoked Admin Role',
      targetType: 'admin',
      targetId: params.targetUid,
      summary: `Removed admin privileges from ${params.targetName}`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `admins/${params.targetUid}`);
  }
}

export async function fetchAllChatsForAdmin(): Promise<ChatMeta[]> {
  try {
    const snap = await getDocs(query(collection(db, 'chats'), limit(120)));
    return snap.docs
      .map((d) => d.data() as ChatMeta)
      .sort((a, b) => (b.updatedAt?.toMillis() ?? 0) - (a.updatedAt?.toMillis() ?? 0));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'chats');
  }
}

export async function fetchChatMembersForAdmin(chatId: string): Promise<ChatMember[]> {
  try {
    const snap = await getDocs(query(collection(db, 'chats', chatId, 'members'), limit(50)));
    return snap.docs.map((d) => d.data() as ChatMember);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, `chats/${chatId}/members`);
  }
}

export async function adminUpdateGroupModeration(params: {
  chat: ChatMeta;
  title: string;
  description: string;
  announcementsOnly: boolean;
  disappearingSeconds: number;
  actorUid: string;
  actorName: string;
}): Promise<void> {
  try {
    await updateDoc(doc(db, 'chats', params.chat.chatId), {
      title: params.title.trim().slice(0, 100),
      description: params.description.trim().slice(0, 300),
      announcementsOnly: params.announcementsOnly,
      disappearingSeconds: params.disappearingSeconds,
      updatedAt: serverTimestamp(),
    });
    await writeAdminAuditLog({
      actorUid: params.actorUid,
      actorName: params.actorName,
      action: 'Moderated Chat Room',
      targetType: 'group',
      targetId: params.chat.chatId,
      summary: `Updated "${params.title || params.chat.title}" (announcementsOnly=${params.announcementsOnly})`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `chats/${params.chat.chatId}`);
  }
}

export async function adminRemoveChatMember(params: {
  chatId: string;
  chatTitle: string;
  memberUid: string;
  memberName: string;
  actorUid: string;
  actorName: string;
}): Promise<void> {
  try {
    await deleteDoc(doc(db, 'chats', params.chatId, 'members', params.memberUid));
    await writeAdminAuditLog({
      actorUid: params.actorUid,
      actorName: params.actorName,
      action: 'Removed Chat Member',
      targetType: 'group',
      targetId: params.chatId,
      summary: `Removed ${params.memberName} from "${params.chatTitle}"`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `chats/${params.chatId}/members/${params.memberUid}`);
  }
}

export async function fetchAllStatusesForAdmin(): Promise<StatusPost[]> {
  try {
    const snap = await getDocs(
      query(collection(db, 'statuses'), where('expiresAtMs', '>', 0), limit(100)),
    );
    return snap.docs
      .map((d) => d.data() as StatusPost)
      .sort((a, b) => (b.createdAt?.toMillis() ?? 0) - (a.createdAt?.toMillis() ?? 0));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'statuses');
  }
}

export async function adminDeleteStatusPost(params: {
  status: StatusPost;
  actorUid: string;
  actorName: string;
}): Promise<void> {
  try {
    await deleteDoc(doc(db, 'statuses', params.status.statusId));
    await writeAdminAuditLog({
      actorUid: params.actorUid,
      actorName: params.actorName,
      action: 'Deleted Status Story',
      targetType: 'status',
      targetId: params.status.statusId,
      summary: `Removed ${params.status.kind} status by ${params.status.authorName}`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `statuses/${params.status.statusId}`);
  }
}

export async function fetchAllInvitesAndCallLinksForAdmin(): Promise<{
  groupInvites: GroupInvite[];
  callLinks: CallLink[];
}> {
  try {
    const [invitesSnap, linksSnap] = await Promise.all([
      getDocs(query(collection(db, 'groupInvites'), limit(100))),
      getDocs(query(collection(db, 'callLinks'), limit(100))),
    ]);
    const groupInvites = invitesSnap.docs
      .map((d) => d.data() as GroupInvite)
      .sort((a, b) => (b.createdAt?.toMillis() ?? 0) - (a.createdAt?.toMillis() ?? 0));
    const callLinks = linksSnap.docs
      .map((d) => d.data() as CallLink)
      .sort((a, b) => (b.createdAt?.toMillis() ?? 0) - (a.createdAt?.toMillis() ?? 0));
    return { groupInvites, callLinks };
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'groupInvites_callLinks');
  }
}

export async function adminToggleGroupInviteRevoked(params: {
  invite: GroupInvite;
  revoked: boolean;
  actorUid: string;
  actorName: string;
}): Promise<void> {
  try {
    await updateDoc(doc(db, 'groupInvites', params.invite.inviteCode), {
      revoked: params.revoked,
      updatedAt: serverTimestamp(),
    });
    await writeAdminAuditLog({
      actorUid: params.actorUid,
      actorName: params.actorName,
      action: params.revoked ? 'Revoked Group Invite' : 'Restored Group Invite',
      targetType: 'invite',
      targetId: params.invite.inviteCode,
      summary: `${params.revoked ? 'Revoked' : 'Restored'} invite link for "${params.invite.title}"`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `groupInvites/${params.invite.inviteCode}`);
  }
}

export async function adminToggleCallLinkRevoked(params: {
  callLink: CallLink;
  revoked: boolean;
  actorUid: string;
  actorName: string;
}): Promise<void> {
  try {
    await updateDoc(doc(db, 'callLinks', params.callLink.linkId), {
      revoked: params.revoked,
      updatedAt: serverTimestamp(),
    });
    await writeAdminAuditLog({
      actorUid: params.actorUid,
      actorName: params.actorName,
      action: params.revoked ? 'Revoked Call Link' : 'Restored Call Link',
      targetType: 'callLink',
      targetId: params.callLink.linkId,
      summary: `${params.revoked ? 'Revoked' : 'Restored'} call link "${params.callLink.title}"`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `callLinks/${params.callLink.linkId}`);
  }
}

export async function fetchAllReportsForAdmin(): Promise<AbuseReport[]> {
  try {
    const snap = await getDocs(query(collection(db, 'reports'), limit(120)));
    return snap.docs
      .map((d) => d.data() as AbuseReport)
      .sort((a, b) => (b.createdAt?.toMillis() ?? 0) - (a.createdAt?.toMillis() ?? 0));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'reports');
  }
}

export async function adminUpdateReportStatus(params: {
  report: AbuseReport;
  status: ReportStatus;
  adminNote: string;
  actorUid: string;
  actorName: string;
}): Promise<void> {
  try {
    await updateDoc(doc(db, 'reports', params.report.reportId), {
      status: params.status,
      adminNote: params.adminNote.trim().slice(0, 400),
      resolvedBy: params.actorUid,
      updatedAt: serverTimestamp(),
    });
    await writeAdminAuditLog({
      actorUid: params.actorUid,
      actorName: params.actorName,
      action: `Marked Report ${params.status}`,
      targetType: 'report',
      targetId: params.report.reportId,
      summary: `Report "${params.report.targetTitle}" (${params.report.reason}) -> ${params.status}`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `reports/${params.report.reportId}`);
  }
}

export async function adminDeleteReport(params: {
  report: AbuseReport;
  actorUid: string;
  actorName: string;
}): Promise<void> {
  try {
    await deleteDoc(doc(db, 'reports', params.report.reportId));
    await writeAdminAuditLog({
      actorUid: params.actorUid,
      actorName: params.actorName,
      action: 'Deleted Report',
      targetType: 'report',
      targetId: params.report.reportId,
      summary: `Deleted report on "${params.report.targetTitle}"`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `reports/${params.report.reportId}`);
  }
}

export async function fetchAdminAuditLogs(): Promise<AdminAuditLog[]> {
  try {
    const snap = await getDocs(query(collection(db, 'adminAuditLogs'), limit(120)));
    return snap.docs
      .map((d) => d.data() as AdminAuditLog)
      .sort((a, b) => (b.createdAt?.toMillis() ?? 0) - (a.createdAt?.toMillis() ?? 0));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'adminAuditLogs');
  }
}
