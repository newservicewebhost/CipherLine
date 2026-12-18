import type { Timestamp } from 'firebase/firestore';

export interface PublicKeyJwk {
  kty: 'EC';
  crv: 'P-256';
  x: string;
  y: string;
  ext?: boolean;
  key_ops?: string[];
}

export interface DirectoryUser {
  uid: string;
  displayName: string;
  handle: string;
  about: string;
  avatarUrl: string;
  publicKeyJwk: PublicKeyJwk;
  keyFingerprint: string;
  discoverable: boolean;
  isOnline: boolean;
  lastSeen: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface KeyVault {
  wrappedPrivateKey: string;
  keySalt: string;
  keyIv: string;
  hasPassphrase: boolean;
  updatedAt: Timestamp | null;
}

export interface DeviceSession {
  deviceId: string;
  ownerId: string;
  label: string;
  platform: 'desktop' | 'mobile';
  keySynced: boolean;
  lastActiveAt: Timestamp | null;
  createdAt: Timestamp | null;
}

export interface InboxItem {
  chatId: string;
  ownerId: string;
  peerUid: string;
  type: 'direct' | 'group';
  title: string;
  avatarUrl: string;
  disappearingSeconds: number;
  lastMessageCiphertext: string;
  lastMessageIv: string;
  lastSenderId: string;
  unreadCount: number;
  isPinned: boolean;
  isMuted: boolean;
  isArchived?: boolean;
  isLocked?: boolean;
  isFavorite?: boolean;
  listTags?: string[];
  clearedAtMs?: number;
  lastMessageAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface ChatMeta {
  chatId: string;
  type: 'direct' | 'group';
  title: string;
  description: string;
  avatarUrl: string;
  createdBy: string;
  disappearingSeconds: number;
  memberCount: number;
  pinnedMessageId?: string;
  announcementsOnly?: boolean;
  activeInviteCode?: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface ChatMember {
  uid: string;
  chatId: string;
  role: 'admin' | 'member';
  displayName: string;
  avatarUrl: string;
  publicKeyJwk: PublicKeyJwk;
  wrappedRoomKey: string;
  wrapIv: string;
  wrappedByUid: string;
  wrappedByPubKeyJwk: PublicKeyJwk;
  joinedViaInviteCode?: string;
  joinedViaCallLink?: string;
  lastReadAtMs?: number;
  joinedAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export type MessageKind =
  | 'text'
  | 'image'
  | 'file'
  | 'audio'
  | 'system'
  | 'poll'
  | 'location'
  | 'contact'
  | 'event'
  | 'sticker'
  | 'payment';

export interface EncryptedMessageDoc {
  messageId: string;
  chatId: string;
  senderId: string;
  senderName: string;
  kind: MessageKind;
  ciphertext: string;
  iv: string;
  replyToId: string;
  replyPreviewCiphertext: string;
  replyPreviewIv: string;
  hasAttachment: boolean;
  chunkCount: number;
  isDeleted: boolean;
  viewOnce?: boolean;
  viewOnceOpenedBy?: string[];
  expiresAtMs: number;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface MessagePlaintextPayload {
  text: string;
  fileName?: string;
  fileMime?: string;
  fileSize?: number;
  dataUrl?: string;
  audioDurationMs?: number;
  editedAtMs?: number;
  pollQuestion?: string;
  pollOptions?: string[];
  pollAllowMultiple?: boolean;
  viewOnce?: boolean;
  locationLat?: number;
  locationLng?: number;
  locationLabel?: string;
  locationAccuracyM?: number;
  contactUid?: string;
  contactName?: string;
  contactHandle?: string;
  contactAbout?: string;
  contactAvatar?: string;
  contactFingerprint?: string;
  eventTitle?: string;
  eventStartsAtMs?: number;
  eventLocation?: string;
  eventNotes?: string;
  eventHasCall?: boolean;
  stickerId?: string;
  stickerPack?: string;
  stickerLabel?: string;
  forwarded?: boolean;
  forwardCount?: number;
  replySenderName?: string;
  replySenderId?: string;
  replyKind?: MessageKind;
  replySnippet?: string;
  paymentOrderId?: string;
  paymentTitle?: string;
  paymentAmountUsd?: number;
  paymentCurrency?: string;
  paymentKind?: 'invoice' | 'booking' | 'product_order' | 'paid_call';
  paymentUrl?: string;
  paymentNote?: string;
}

export interface DecryptedMessage {
  messageId: string;
  chatId: string;
  senderId: string;
  senderName: string;
  kind: MessageKind;
  payload: MessagePlaintextPayload;
  replyToId: string;
  replyPreviewText?: string;
  hasAttachment: boolean;
  chunkCount: number;
  isDeleted: boolean;
  viewOnce?: boolean;
  viewOnceOpenedBy?: string[];
  expiresAtMs: number;
  createdAtMs: number;
  decryptionError?: boolean;
}

export interface MessageReaction {
  reactionId: string;
  chatId: string;
  messageId: string;
  userId: string;
  userName: string;
  emoji: string;
  updatedAt: Timestamp | null;
}

export interface PollVote {
  voteId: string;
  chatId: string;
  pollId: string;
  userId: string;
  userName: string;
  optionIndices: number[];
  updatedAt: Timestamp | null;
}

export interface TypingStatus {
  uid: string;
  chatId: string;
  displayName: string;
  isTyping: boolean;
  updatedAt: Timestamp | null;
}

export interface CallSession {
  callId: string;
  chatId: string;
  callerId: string;
  callerName: string;
  callType: 'voice' | 'video';
  status: 'ringing' | 'active' | 'ended' | 'declined';
  offerSdp: string;
  answerSdp: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface CallSignal {
  callId: string;
  chatId: string;
  calleeId: string;
  callerId: string;
  callerName: string;
  callerAvatar: string;
  chatTitle: string;
  callType: 'voice' | 'video';
  status: 'ringing' | 'accepted' | 'declined' | 'ended' | 'missed';
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface CallPeer {
  uid: string;
  callId: string;
  chatId: string;
  displayName: string;
  avatarUrl: string;
  micMuted: boolean;
  camOff: boolean;
  screenSharing: boolean;
  state: 'joining' | 'connected' | 'left';
  joinedAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface PeerSignal {
  signalId: string;
  callId: string;
  chatId: string;
  fromUid: string;
  toUid: string;
  kind: 'offer' | 'answer' | 'ice';
  payloadJson: string;
  createdAt: Timestamp | null;
}

export interface RemoteParticipantState {
  uid: string;
  displayName: string;
  avatarUrl: string;
  micMuted: boolean;
  camOff: boolean;
  screenSharing: boolean;
  stream: MediaStream | null;
  connectionState: RTCPeerConnectionState;
  candidateType: 'host' | 'srflx' | 'prflx' | 'relay' | 'unknown';
  rttMs: number | null;
  packetLossPct: number | null;
}

export interface CustomTurnSettings {
  enabled: boolean;
  urls: string;
  username: string;
  credential: string;
  forceRelay: boolean;
}

export interface RtcConfigSummary {
  iceServers: RTCIceServer[];
  hasServerTurn: boolean;
  hasCustomTurn: boolean;
  forceRelay: boolean;
  turnMode: 'ephemeral-hmac' | 'static-env' | 'custom-turn' | 'stun-only';
}

export interface StatusPost {
  statusId: string;
  uid: string;
  authorName: string;
  authorAvatar: string;
  kind: 'text' | 'image' | 'audio';
  text: string;
  mediaDataUrl: string;
  bgColor: string;
  expiresAtMs: number;
  createdAt: Timestamp | null;
}

export interface StatusView {
  viewerUid: string;
  statusId: string;
  viewerName: string;
  viewerAvatar: string;
  viewedAt: Timestamp | null;
}

export interface StarredMessage {
  messageId: string;
  ownerId: string;
  chatId: string;
  chatTitle: string;
  senderName: string;
  previewText: string;
  createdAt: Timestamp | null;
}

export type PrivacyVisibility = 'everyone' | 'contacts' | 'nobody';
export type StatusPrivacyMode = 'contacts' | 'only_share';

export interface QuickReplyItem {
  shortcut: string;
  text: string;
}

export interface UserPreferences {
  readReceipts: boolean;
  showOnlineStatus: boolean;
  defaultDisappearingSeconds: number;
  customLists?: string[];
  quickReplies?: QuickReplyItem[];
  proShowBadge?: boolean;
  lastSeenVisibility?: PrivacyVisibility;
  profilePhotoVisibility?: PrivacyVisibility;
  aboutVisibility?: PrivacyVisibility;
  groupsAddVisibility?: PrivacyVisibility;
  statusPrivacy?: StatusPrivacyMode;
  silenceUnknownCallers?: boolean;
  protectIpInCalls?: boolean;
  securityNotifications?: boolean;
  keepArchived?: boolean;
  updatedAt?: Timestamp | null;
}

export interface Community {
  communityId: string;
  name: string;
  description: string;
  avatarUrl: string;
  createdBy: string;
  createdByName: string;
  announcementChatId: string;
  linkedChatIds: string[];
  memberUids: string[];
  memberCount: number;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface Channel {
  channelId: string;
  name: string;
  description: string;
  avatarUrl: string;
  category: 'news' | 'tech' | 'sports' | 'lifestyle' | 'entertainment' | 'community';
  verified: boolean;
  createdBy: string;
  createdByName: string;
  followerUids: string[];
  followerCount: number;
  lastPostText: string;
  lastPostAtMs: number;
  isPaidChannel?: boolean;
  subscriptionPriceUsd?: number;
  isPromoted?: boolean;
  promotedUntilMs?: number;
  paidSubscriberUids?: string[];
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface ChannelPost {
  postId: string;
  channelId: string;
  authorUid: string;
  authorName: string;
  kind: 'text' | 'image';
  text: string;
  mediaDataUrl: string;
  reactionHeart: number;
  reactionThumbs: number;
  reactionFire: number;
  reactionClap: number;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface BlockedUser {
  blockedUid: string;
  ownerId: string;
  displayName: string;
  handle: string;
  avatarUrl: string;
  createdAt: Timestamp | null;
}

export interface CallLog {
  logId: string;
  ownerId: string;
  callId: string;
  chatId: string;
  peerName: string;
  peerAvatar: string;
  callType: 'voice' | 'video';
  direction: 'outgoing' | 'incoming';
  status: 'completed' | 'missed' | 'declined' | 'cancelled';
  durationSec: number;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface GroupInvite {
  inviteCode: string;
  chatId: string;
  title: string;
  description: string;
  avatarUrl: string;
  memberCount: number;
  createdBy: string;
  createdByName: string;
  invitePubKeyJwk: PublicKeyJwk;
  wrappedRoomKey: string;
  wrapIv: string;
  wrappedByPubKeyJwk: PublicKeyJwk;
  revoked: boolean;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface BroadcastList {
  broadcastId: string;
  ownerId: string;
  name: string;
  recipientUids: string[];
  recipientCount: number;
  lastBroadcastText: string;
  lastBroadcastAtMs: number;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface EventRsvp {
  rsvpId: string;
  chatId: string;
  eventId: string;
  userId: string;
  userName: string;
  status: 'going' | 'maybe' | 'cant_go';
  updatedAt: Timestamp | null;
}

export interface CallLink {
  linkId: string;
  chatId: string;
  callId: string;
  callType: 'voice' | 'video';
  title: string;
  createdBy: string;
  createdByName: string;
  createdByAvatar: string;
  revoked: boolean;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export type AdminRole = 'super_admin' | 'admin' | 'moderator';

export interface AdminMember {
  uid: string;
  email: string;
  displayName: string;
  role: AdminRole;
  grantedBy: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface PlatformConfig {
  configId: string;
  appName: string;
  supportEmail: string;
  maintenanceMode: boolean;
  maintenanceMessage: string;
  announcementEnabled: boolean;
  announcementTitle: string;
  announcementBody: string;
  announcementLevel: 'info' | 'warning' | 'urgent';
  allowRegistration: boolean;
  enableVoiceCalls: boolean;
  enableVideoCalls: boolean;
  enableVoiceMessages: boolean;
  enableStatuses: boolean;
  enableGroups: boolean;
  enableAttachments: boolean;
  enableLinks: boolean;
  maxAttachmentMb: number;
  maxGroupMembers: number;
  defaultDisappearingSeconds: number;
  updatedBy: string;
  updatedAt: Timestamp | null;
}

export interface UserControl {
  uid: string;
  verifiedBadge: boolean;
  suspended: boolean;
  suspensionReason: string;
  mutedGlobally: boolean;
  adminNote: string;
  updatedBy: string;
  updatedAt: Timestamp | null;
}

export type ReportTargetType = 'user' | 'group' | 'status' | 'support';
export type ReportReason = 'spam' | 'harassment' | 'scam' | 'inappropriate' | 'bug' | 'other';
export type ReportStatus = 'open' | 'investigating' | 'resolved' | 'dismissed';

export interface AbuseReport {
  reportId: string;
  reporterUid: string;
  reporterName: string;
  targetType: ReportTargetType;
  targetId: string;
  targetTitle: string;
  reason: ReportReason;
  details: string;
  status: ReportStatus;
  adminNote: string;
  resolvedBy: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export type AuditTargetType =
  | 'user'
  | 'group'
  | 'status'
  | 'config'
  | 'report'
  | 'invite'
  | 'callLink'
  | 'admin'
  | 'monetization'
  | 'org';

export interface AdminAuditLog {
  logId: string;
  actorUid: string;
  actorName: string;
  action: string;
  targetType: AuditTargetType;
  targetId: string;
  summary: string;
  createdAt: Timestamp | null;
}

export type PlanTier = 'free' | 'pro' | 'business' | 'enterprise';

export type OrderItemType =
  | 'pro_subscription'
  | 'business_plan'
  | 'sticker_pack'
  | 'channel_subscription'
  | 'channel_boost'
  | 'org_license'
  | 'chat_payment';

export type OrderPaymentMethod = 'stripe' | 'upi' | 'manual';

export type OrderStatus =
  | 'pending'
  | 'awaiting_review'
  | 'paid'
  | 'refunded'
  | 'cancelled';

export interface MonetizationConfig {
  configId: string;
  proMonthlyUsd: number;
  proYearlyUsd: number;
  businessMonthlyUsd: number;
  orgSeatMonthlyUsd: number;
  channelBoostDailyUsd: number;
  platformFeePct: number;
  transactionFeePct: number;
  freeMaxAttachmentMb: number;
  proMaxAttachmentMb: number;
  freeMaxGroupMembers: number;
  proMaxGroupMembers: number;
  sponsorBannerEnabled: boolean;
  sponsorTitle: string;
  sponsorBody: string;
  sponsorCtaLabel: string;
  sponsorChannelId: string;
  sponsorContactUid: string;
  upiId: string;
  paymentGatewayLabel: string;
  updatedBy: string;
  updatedAt: Timestamp | null;
}

export interface BusinessCatalogItem {
  id: string;
  title: string;
  priceUsd: number;
  category: string;
  description: string;
  inStock: boolean;
}

export type AwayScheduleMode = 'always' | 'outside_hours' | 'custom';

export interface UserEntitlement {
  uid: string;
  planTier: PlanTier;
  verifiedBusiness: boolean;
  proExpiresAtMs: number;
  maxAttachmentMbOverride: number;
  unlockedStickerPacks: string[];
  orgId: string;
  businessName: string;
  businessCategory: string;
  businessDescription: string;
  businessAddress: string;
  businessHours: string;
  businessWebsite: string;
  businessCatalogSummary: string;
  bookingRateUsd: number;
  payoutUpi: string;
  businessEmail?: string;
  businessCatalogItems?: BusinessCatalogItem[];
  greetingEnabled?: boolean;
  greetingText?: string;
  awayEnabled?: boolean;
  awayText?: string;
  awaySchedule?: AwayScheduleMode;
  creatorBio?: string;
  creatorPaidCallRateUsd?: number;
  updatedBy: string;
  updatedAt: Timestamp | null;
}

export interface MonetizationOrder {
  orderId: string;
  buyerUid: string;
  buyerName: string;
  sellerUid: string;
  sellerName: string;
  itemType: OrderItemType;
  itemId: string;
  itemTitle: string;
  billingCycle: 'one_time' | 'monthly' | 'yearly';
  amountUsd: number;
  platformFeeUsd: number;
  netSellerUsd: number;
  currency: string;
  paymentMethod: OrderPaymentMethod;
  gatewayRef: string;
  chatId: string;
  status: OrderStatus;
  adminNote: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface OrgWorkspace {
  orgId: string;
  name: string;
  tagline: string;
  brandColor: string;
  ownerUid: string;
  ownerName: string;
  memberUids: string[];
  seatsPurchased: number;
  seatPriceUsd: number;
  status: 'trial' | 'active' | 'suspended';
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}


