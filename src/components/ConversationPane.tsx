import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type ClipboardEvent,
  type DragEvent,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import {
  Archive,
  ArchiveRestore,
  ArrowDown,
  ArrowLeft,
  BadgeCheck,
  Ban,
  BarChart3,
  Bell,
  BellOff,
  Bold,
  Briefcase,
  Camera,
  Calendar,
  CalendarPlus,
  Check,
  CheckCheck,
  CheckSquare,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  Code,
  Copy,
  CreditCard,
  Crown,
  Download,
  Eraser,
  ExternalLink,
  EyeOff,
  FileAudio,
  FileText,
  Forward,
  Image as ImageIcon,
  Info,
  Italic,
  Loader2,
  Lock,
  MailOpen,
  MapPin,
  Megaphone,
  MessageSquare,
  Mic,
  MoreVertical,
  Navigation,
  Palette,
  Paperclip,
  Pause,
  Pencil,
  Phone,
  PhoneCall,
  Pin,
  PinOff,
  Play,
  Plus,
  RefreshCw,
  Reply,
  Search,
  Send,
  ShieldCheck,
  Smile,
  Square,
  Star,
  Store,
  Strikethrough,
  SwitchCamera,
  Timer,
  Trash2,
  Type,
  UserRound,
  Video,
  X,
  Zap,
} from 'lucide-react';
import {
  blockUser,
  castPollVote,
  clearChatHistoryForUser,
  compressImageIfNeeded,
  editEncryptedMessage,
  fetchDiscoverableUsers,
  loadChunkedAttachmentDataUrl,
  makeId,
  markInboxUnread,
  markViewOnceMessageOpened,
  pinChatMessage,
  readFileAsDataUrl,
  sendEncryptedMessage,
  setEventRsvp,
  setTypingState,
  softDeleteMessage,
  toggleArchiveInbox,
  toggleMessageReaction,
  togglePinInbox,
  toggleMuteInbox,
  toggleStarMessage,
  unblockUser,
  updateChatDisappearingTimer,
} from '../lib/chatService';
import { clearChatDraft, getChatDraft, saveChatDraft } from '../lib/drafts';
import {
  getStoredChatTextSize,
  getStoredEnterToSend,
  type ChatTextSize,
} from '../lib/theme';
import {
  createOrderAndMaybeCheckout,
  DEFAULT_MONETIZATION_CONFIG,
  isStickerPackUnlocked,
  sanitizeSafePaymentUrl,
  sellerConfirmChatPayment,
  startStripeCheckoutForExistingOrder,
  submitOrderPaymentProof,
  subscribeOrderById,
} from '../lib/monetizationService';
import {
  loadLocalQuickReplies,
  saveLocalQuickReplies,
} from '../lib/quickReplies';
import type {
  CallSession,
  ChatMember,
  ChatMeta,
  DecryptedMessage,
  DirectoryUser,
  EventRsvp,
  InboxItem,
  MessageReaction,
  MonetizationConfig,
  MonetizationOrder,
  PlatformConfig,
  PollVote,
  TypingStatus,
  UserEntitlement,
  UserPreferences,
} from '../lib/types';
import { Avatar } from './Avatar';
import type { MonetizationModalTab } from './MonetizationModal';
import {
  STICKER_CATALOG,
  STICKER_PACKS,
  StickerGraphic,
  type StickerDef,
  type StickerPackId,
} from './StickerGraphic';
import { VoiceNoteBubble } from './VoiceNoteBubble';

interface PaymentPrefillPreset {
  title: string;
  amountUsd: number;
  kind: 'invoice' | 'booking' | 'product_order' | 'paid_call';
  note?: string;
}

interface ConversationPaneProps {
  currentUser: DirectoryUser;
  chatId: string;
  inboxItem: InboxItem | undefined;
  allInbox: InboxItem[];
  chatMeta: ChatMeta | null;
  members: ChatMember[];
  messages: DecryptedMessage[];
  reactions: MessageReaction[];
  pollVotes: PollVote[];
  eventRsvps?: EventRsvp[];
  typingUsers: TypingStatus[];
  starredIds: Record<string, boolean>;
  readReceipts: boolean;
  roomKey: CryptoKey | null;
  onlineStatusByUid: Record<string, boolean>;
  lastSeenByUid: Record<string, number>;
  blockedUids?: Set<string>;
  ongoingCall?: CallSession | null;
  isBlockedPeer?: boolean;
  isGloballyMuted?: boolean;
  isAdmin?: boolean;
  platformConfig?: PlatformConfig;
  monetizationConfig?: MonetizationConfig;
  myEntitlement?: UserEntitlement | null;
  peerEntitlement?: UserEntitlement | null;
  userPrefs?: UserPreferences;
  onSavePreferences?: (next: UserPreferences) => Promise<void>;
  stripeConfigured?: boolean;
  maxAttachmentMbOverride?: number;
  openPaymentModalTick?: number;
  paymentPrefill?: PaymentPrefillPreset | null;
  onOpenMonetization?: (
    tab?: MonetizationModalTab,
    businessSubTab?: 'profile' | 'catalog' | 'automation' | 'crm',
  ) => void;
  focusMessageId?: string | null;
  onFocusMessageHandled?: () => void;
  onMessageContact?: (contactUid: string) => Promise<void> | void;
  onJoinOngoingCall?: (call: CallSession) => void;
  onBackMobile: () => void;
  onStartCall: (callType: 'voice' | 'video') => void;
  onToggleInfoDrawer: () => void;
  onForwardMessage: (targetChatId: string, msg: DecryptedMessage) => Promise<void>;
  onForwardMessages?: (targetChatIds: string[], msgs: DecryptedMessage[]) => Promise<void>;
  onReplyPrivately?: (msg: DecryptedMessage) => Promise<void> | void;
  initialReplyTo?: DecryptedMessage | null;
  onConsumeInitialReply?: () => void;
}

type OptimisticMessage = DecryptedMessage & {
  sendStatus?: 'sending' | 'failed';
  retryPayload?: {
    kind: DecryptedMessage['kind'];
    payload: DecryptedMessage['payload'];
    replyTo?: DecryptedMessage | null;
  };
};

const QUICK_REACTIONS = ['👍', '❤️', '😂', '😮', '😢', '🙏'];
const EXTRA_REACTIONS = ['🔥', '🎉', '👏', '💯', '🤔', '🫡'];
const EMOJI_CATEGORIES = [
  {
    id: 'smileys',
    label: 'Smileys',
    emojis: ['😀', '😂', '🥳', '😍', '🥰', '😎', '🤔', '🥹', '😭', '🤯', '🫡', '😴', '😇', '🤗', '🤭', '😜'],
  },
  {
    id: 'gestures',
    label: 'Gestures',
    emojis: ['👍', '👎', '👏', '🙌', '🤝', '🙏', '💪', '✌️', '👌', '🤞', '👀', '🫶'],
  },
  {
    id: 'hearts',
    label: 'Hearts',
    emojis: ['❤️', '🩷', '🧡', '💛', '💚', '🩵', '💜', '🖤', '💖', '💘', '💝', '💔'],
  },
  {
    id: 'celebrate',
    label: 'Fun & Vibes',
    emojis: ['🔥', '🎉', '✨', '💯', '🚀', '⚡', '🏆', '🎁', '✅', '🛡️', '🎧', '📷'],
  },
] as const;

function parseJumboEmojis(text: string): string[] | null {
  const trimmed = text.trim();
  if (!trimmed || trimmed.length > 36) return null;
  const compact = trimmed.replace(/\s+/g, '');
  if (!compact) return null;

  let segments: string[];
  const IntlSeg = (Intl as unknown as {
    Segmenter?: new (
      locale?: string,
      opts?: { granularity: 'grapheme' },
    ) => { segment: (input: string) => Iterable<{ segment: string }> };
  }).Segmenter;

  if (IntlSeg) {
    const seg = new IntlSeg(undefined, { granularity: 'grapheme' });
    segments = Array.from(seg.segment(compact), (s) => s.segment);
  } else {
    segments = Array.from(compact);
  }

  if (segments.length < 1 || segments.length > 3) return null;
  const isEmojiSeg = (g: string) =>
    /^(?:\p{Extended_Pictographic}|[\u{1F1E6}-\u{1F1FF}]{2})/u.test(g) &&
    !/^[0-9#*]$/.test(g);

  if (!segments.every(isEmojiSeg)) return null;
  return segments;
}
const TIMER_PRESETS = [
  { label: 'Off', seconds: 0 },
  { label: '30s', seconds: 30 },
  { label: '5m', seconds: 300 },
  { label: '1h', seconds: 3600 },
  { label: '24h', seconds: 86400 },
  { label: '7d', seconds: 604800 },
];

type WallpaperId =
  | 'doodle'
  | 'weave'
  | 'obsidian'
  | 'emerald'
  | 'midnight'
  | 'ocean'
  | 'sunset'
  | 'pure'
  | 'custom';

const WALLPAPER_OPTIONS: {
  id: Exclude<WallpaperId, 'custom'>;
  label: string;
  swatch: string;
  bgClass: string;
  showImage: boolean;
  showWeave?: boolean;
  showDoodle?: boolean;
}[] = [
  {
    id: 'doodle',
    label: 'WhatsApp Doodle',
    swatch: '#00A884',
    bgClass: 'cl-canvas',
    showImage: false,
    showDoodle: true,
  },
  {
    id: 'weave',
    label: 'Cipher Weave',
    swatch: '#10b981',
    bgClass: 'cl-canvas',
    showImage: false,
    showWeave: true,
  },
  {
    id: 'obsidian',
    label: 'Obsidian Texture',
    swatch: '#1e293b',
    bgClass: 'cl-canvas',
    showImage: true,
  },
  {
    id: 'emerald',
    label: 'Emerald Forest',
    swatch: '#059669',
    bgClass:
      'bg-gradient-to-b from-emerald-500/[0.12] via-[var(--cl-canvas)] to-[var(--cl-canvas)] cl-canvas',
    showImage: false,
  },
  {
    id: 'midnight',
    label: 'Midnight Indigo',
    swatch: '#4f46e5',
    bgClass:
      'bg-gradient-to-b from-indigo-500/[0.12] via-[var(--cl-canvas)] to-[var(--cl-canvas)] cl-canvas',
    showImage: false,
  },
  {
    id: 'ocean',
    label: 'Ocean Teal',
    swatch: '#0891b2',
    bgClass:
      'bg-gradient-to-b from-cyan-500/[0.12] via-[var(--cl-canvas)] to-[var(--cl-canvas)] cl-canvas',
    showImage: false,
  },
  {
    id: 'sunset',
    label: 'Warm Amber',
    swatch: '#d97706',
    bgClass:
      'bg-gradient-to-b from-amber-500/[0.11] via-[var(--cl-canvas)] to-[var(--cl-canvas)] cl-canvas',
    showImage: false,
  },
  {
    id: 'pure',
    label: 'Clean Canvas',
    swatch: '#64748b',
    bgClass: 'cl-canvas',
    showImage: false,
  },
];

function isValidWallpaperId(val: string | null): val is WallpaperId {
  return (
    val === 'doodle' ||
    val === 'weave' ||
    val === 'obsidian' ||
    val === 'emerald' ||
    val === 'midnight' ||
    val === 'ocean' ||
    val === 'sunset' ||
    val === 'pure' ||
    val === 'custom'
  );
}

function loadChatWallpaper(targetChatId: string): {
  id: WallpaperId;
  customUrl: string;
  hasChatOverride: boolean;
} {
  const perChat = localStorage.getItem(`cipherline_wallpaper_chat_${targetChatId}`);
  const globalId = localStorage.getItem('cipherline_wallpaper');
  const id: WallpaperId = isValidWallpaperId(perChat)
    ? perChat
    : isValidWallpaperId(globalId)
      ? globalId
      : 'doodle';
  const customUrl =
    (perChat === 'custom'
      ? localStorage.getItem(`cipherline_wallpaper_img_${targetChatId}`)
      : null) ||
    localStorage.getItem('cipherline_wallpaper_img_default') ||
    '';
  return {
    id,
    customUrl,
    hasChatOverride: isValidWallpaperId(perChat),
  };
}

function formatBytes(bytes?: number): string {
  if (!bytes) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatDurationMs(ms?: number): string {
  const sec = Math.max(0, Math.round((ms || 0) / 1000));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function formatRemainingTime(expiresAtMs: number, nowMs: number): string {
  const diffSec = Math.max(0, Math.ceil((expiresAtMs - nowMs) / 1000));
  if (diffSec < 60) return `${diffSec}s`;
  if (diffSec < 3600) {
    const m = Math.floor(diffSec / 60);
    const s = diffSec % 60;
    return `${m}:${String(s).padStart(2, '0')}`;
  }
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h`;
  return `${Math.floor(diffSec / 86400)}d`;
}

function formatTimerLabel(seconds: number): string {
  if (seconds <= 0) return 'Off';
  if (seconds < 60) return `${seconds}s`;
  if (seconds < 3600) return `${Math.round(seconds / 60)}m`;
  if (seconds < 86400) return `${Math.round(seconds / 3600)}h`;
  return `${Math.round(seconds / 86400)}d`;
}

function formatSmartDateDivider(ms: number): string {
  const date = new Date(ms);
  const now = new Date();
  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startDate = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const diffDays = Math.round((startToday - startDate) / 86400000);
  if (diffDays === 0) return 'Today';
  if (diffDays === 1) return 'Yesterday';
  return date.toLocaleDateString([], {
    month: 'short',
    day: 'numeric',
    year: date.getFullYear() === now.getFullYear() ? undefined : 'numeric',
  });
}

function formatLastSeen(ms?: number): string {
  if (!ms) return 'End-to-end encrypted';
  const date = new Date(ms);
  const now = new Date();
  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startDate = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const diffDays = Math.round((startToday - startDate) / 86400000);
  const timeStr = date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  if (diffDays === 0) return `last seen today at ${timeStr}`;
  if (diffDays === 1) return `last seen yesterday at ${timeStr}`;
  return `last seen ${date.toLocaleDateString([], { month: 'short', day: 'numeric' })}`;
}

const URL_REGEX = /(https?:\/\/[^\s<>"']+)/gi;

function extractFirstUrl(text: string): string | null {
  const match = text.match(/https?:\/\/[^\s<>"']+/i);
  return match ? match[0] : null;
}

function highlightWithQuery(text: string, queryText: string, keyPrefix: string): ReactNode {
  if (!queryText.trim()) return text;
  const escaped = queryText.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`(${escaped})`, 'gi');
  const parts = text.split(re);
  return parts.map((part, idx) =>
    idx % 2 === 1 ? (
      <mark
        key={`${keyPrefix}-${idx}`}
        className="bg-amber-400/35 text-amber-950 dark:text-amber-100 rounded px-0.5"
      >
        {part}
      </mark>
    ) : (
      part
    ),
  );
}

function renderFormattedPlainSegment(
  segment: string,
  searchQuery: string,
  keyPrefix: string,
): ReactNode[] {
  const tokenRe = /(\*[^*\n]+\*|~[^~\n]+~|`[^`\n]+`|_[^_\n]+_|@[a-zA-Z0-9_.\u00C0-\u024F]+)/g;
  const nodes: ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let partIdx = 0;

  while ((match = tokenRe.exec(segment)) !== null) {
    const token = match[0];
    const start = match.index;
    if (token.startsWith('_') && start > 0 && /[a-zA-Z0-9]/.test(segment[start - 1])) {
      continue;
    }
    if (start > lastIndex) {
      nodes.push(
        <span key={`${keyPrefix}-p-${partIdx++}`}>
          {highlightWithQuery(segment.slice(lastIndex, start), searchQuery, `${keyPrefix}-hp-${partIdx}`)}
        </span>,
      );
    }

    if (token.startsWith('*') && token.endsWith('*') && token.length > 2) {
      nodes.push(
        <strong key={`${keyPrefix}-b-${partIdx++}`} className="font-semibold">
          {highlightWithQuery(token.slice(1, -1), searchQuery, `${keyPrefix}-hb-${partIdx}`)}
        </strong>,
      );
    } else if (token.startsWith('_') && token.endsWith('_') && token.length > 2) {
      nodes.push(
        <em key={`${keyPrefix}-i-${partIdx++}`} className="italic">
          {highlightWithQuery(token.slice(1, -1), searchQuery, `${keyPrefix}-hi-${partIdx}`)}
        </em>,
      );
    } else if (token.startsWith('~') && token.endsWith('~') && token.length > 2) {
      nodes.push(
        <del key={`${keyPrefix}-s-${partIdx++}`} className="line-through opacity-80">
          {highlightWithQuery(token.slice(1, -1), searchQuery, `${keyPrefix}-hs-${partIdx}`)}
        </del>,
      );
    } else if (token.startsWith('`') && token.endsWith('`') && token.length > 2) {
      nodes.push(
        <code
          key={`${keyPrefix}-c-${partIdx++}`}
          className="font-mono text-[0.88em] px-1.5 py-0.5 rounded bg-black/10 dark:bg-white/10"
        >
          {highlightWithQuery(token.slice(1, -1), searchQuery, `${keyPrefix}-hc-${partIdx}`)}
        </code>,
      );
    } else if (token.startsWith('@') && token.length > 1) {
      nodes.push(
        <span key={`${keyPrefix}-m-${partIdx++}`} className="cl-accent-text font-semibold">
          {highlightWithQuery(token, searchQuery, `${keyPrefix}-hm-${partIdx}`)}
        </span>,
      );
    } else {
      nodes.push(
        <span key={`${keyPrefix}-r-${partIdx++}`}>
          {highlightWithQuery(token, searchQuery, `${keyPrefix}-hr-${partIdx}`)}
        </span>,
      );
    }
    lastIndex = start + token.length;
  }

  if (lastIndex < segment.length) {
    nodes.push(
      <span key={`${keyPrefix}-tail`}>
        {highlightWithQuery(segment.slice(lastIndex), searchQuery, `${keyPrefix}-ht`)}
      </span>,
    );
  }
  return nodes;
}

function renderRichInlineLine(lineText: string, searchQuery: string, keyPrefix: string): ReactNode[] {
  const segments = lineText.split(URL_REGEX);
  return segments.map((seg, i) => {
    if (/^https?:\/\//i.test(seg)) {
      return (
        <a
          key={`${keyPrefix}-url-${i}`}
          href={seg}
          target="_blank"
          rel="noopener noreferrer"
          onClick={(e) => e.stopPropagation()}
          className="text-sky-700 dark:text-sky-300 underline decoration-sky-600/50 dark:decoration-sky-400/50 hover:opacity-80 break-all"
        >
          {highlightWithQuery(seg, searchQuery, `${keyPrefix}-u-${i}`)}
        </a>
      );
    }
    return (
      <span key={`${keyPrefix}-seg-${i}`}>
        {renderFormattedPlainSegment(seg, searchQuery, `${keyPrefix}-s-${i}`)}
      </span>
    );
  });
}

function renderRichMessageText(text: string, searchQuery: string): ReactNode[] {
  const lines = text.split('\n');
  if (lines.length === 1 && !/^(?:>\s|[-•]\s|\d+\.\s)/.test(text)) {
    return renderRichInlineLine(text, searchQuery, 'l0');
  }
  return lines.map((line, lineIdx) => {
    const isLast = lineIdx === lines.length - 1;
    if (line.startsWith('> ')) {
      return (
        <span
          key={`ln-${lineIdx}`}
          className="block my-0.5 px-2.5 py-1 rounded-lg bg-black/[0.06] dark:bg-black/25 border cl-border text-[0.94em] opacity-95"
        >
          {renderRichInlineLine(line.slice(2), searchQuery, `q-${lineIdx}`)}
        </span>
      );
    }
    if (/^(?:[-•]\s)/.test(line)) {
      return (
        <span key={`ln-${lineIdx}`} className="flex items-start gap-1.5 pl-1">
          <span aria-hidden="true" className="opacity-75">•</span>
          <span className="flex-1 min-w-0">
            {renderRichInlineLine(line.slice(2), searchQuery, `b-${lineIdx}`)}
          </span>
        </span>
      );
    }
    const numMatch = line.match(/^(\d+\.)\s(.*)$/);
    if (numMatch) {
      return (
        <span key={`ln-${lineIdx}`} className="flex items-start gap-1.5 pl-1">
          <span className="font-mono text-[0.88em] opacity-75 shrink-0">{numMatch[1]}</span>
          <span className="flex-1 min-w-0">
            {renderRichInlineLine(numMatch[2], searchQuery, `n-${lineIdx}`)}
          </span>
        </span>
      );
    }
    return (
      <span key={`ln-${lineIdx}`}>
        {renderRichInlineLine(line, searchQuery, `l-${lineIdx}`)}
        {!isLast && '\n'}
      </span>
    );
  });
}

function getDeletedForMeKey(uid: string, targetChatId: string): string {
  return `cl_deleted_for_me_${uid}_${targetChatId}`;
}

function loadDeletedForMeSet(uid: string, targetChatId: string): Set<string> {
  try {
    const raw = localStorage.getItem(getDeletedForMeKey(uid, targetChatId));
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? new Set(arr.map(String)) : new Set();
  } catch {
    return new Set();
  }
}

function persistDeletedForMeSet(uid: string, targetChatId: string, set: Set<string>): void {
  try {
    localStorage.setItem(getDeletedForMeKey(uid, targetChatId), JSON.stringify(Array.from(set).slice(-300)));
  } catch {
    // ignore quota
  }
}

function getReplyDisplayMeta(
  msg: DecryptedMessage,
  currentUid: string,
): { sender: string; snippet: string; kind?: DecryptedMessage['kind'] } | null {
  if (msg.payload.replySenderName || msg.payload.replySnippet) {
    const senderRaw = msg.payload.replySenderName || 'Message';
    const sender = msg.payload.replySenderId === currentUid ? 'You' : senderRaw;
    return {
      sender,
      snippet: msg.payload.replySnippet || 'Message',
      kind: msg.payload.replyKind,
    };
  }
  if (!msg.replyPreviewText) return null;
  const colonIdx = msg.replyPreviewText.indexOf(': ');
  if (colonIdx > 0 && colonIdx < 48) {
    return {
      sender: msg.replyPreviewText.slice(0, colonIdx),
      snippet: msg.replyPreviewText.slice(colonIdx + 2),
    };
  }
  return {
    sender: 'Reply',
    snippet: msg.replyPreviewText,
  };
}

function renderReplyKindBadge(kind?: DecryptedMessage['kind']) {
  if (!kind || kind === 'text' || kind === 'system') return null;
  if (kind === 'image') return <ImageIcon className="w-3 h-3 cl-accent-text shrink-0" />;
  if (kind === 'audio') return <Mic className="w-3 h-3 cl-accent-text shrink-0" />;
  if (kind === 'file') return <FileText className="w-3 h-3 cl-accent-text shrink-0" />;
  if (kind === 'location') return <MapPin className="w-3 h-3 cl-accent-text shrink-0" />;
  if (kind === 'contact') return <UserRound className="w-3 h-3 cl-accent-text shrink-0" />;
  if (kind === 'poll') return <BarChart3 className="w-3 h-3 cl-accent-text shrink-0" />;
  if (kind === 'event') return <Calendar className="w-3 h-3 cl-accent-text shrink-0" />;
  if (kind === 'payment') return <CreditCard className="w-3 h-3 cl-accent-text shrink-0" />;
  if (kind === 'sticker') return <Smile className="w-3 h-3 cl-accent-text shrink-0" />;
  return null;
}

function ChatPaymentBubble({
  msg,
  currentUid,
  stripeConfigured,
}: {
  msg: DecryptedMessage;
  currentUid: string;
  stripeConfigured: boolean;
}) {
  const [liveOrder, setLiveOrder] = useState<MonetizationOrder | null>(null);
  const [refInput, setRefInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');

  useEffect(() => {
    return subscribeOrderById(msg.payload.paymentOrderId, setLiveOrder);
  }, [msg.payload.paymentOrderId]);

  const status = liveOrder?.status || 'pending';
  const amount = liveOrder?.amountUsd ?? msg.payload.paymentAmountUsd ?? 0;
  const currency = liveOrder?.currency || msg.payload.paymentCurrency || 'USD';
  const isSeller = liveOrder
    ? liveOrder.sellerUid === currentUid
    : msg.senderId === currentUid;
  const isBuyer = liveOrder
    ? liveOrder.buyerUid === currentUid
    : msg.senderId !== currentUid;
  const safeExternalUrl = sanitizeSafePaymentUrl(msg.payload.paymentUrl);

  const kindLabel =
    msg.payload.paymentKind === 'booking'
      ? 'Booking'
      : msg.payload.paymentKind === 'product_order'
        ? 'Order'
        : msg.payload.paymentKind === 'paid_call'
          ? 'Paid Call'
          : 'Invoice';

  return (
    <div className="mb-1.5 w-[255px] sm:w-[295px] rounded-xl overflow-hidden border cl-border bg-black/[0.05] dark:bg-black/30 p-3 space-y-2.5">
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-start gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-xl cl-accent-soft border border-[var(--cl-accent)]/35 flex items-center justify-center shrink-0">
            <CreditCard className="w-4 h-4 cl-accent-text" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="px-1.5 py-0.5 rounded-md cl-surface border cl-border text-[10px] font-semibold uppercase cl-text-muted">
                {kindLabel}
              </span>
              <span
                className={`px-1.5 py-0.5 rounded-md text-[10px] font-semibold uppercase ${
                  status === 'paid'
                    ? 'bg-emerald-500/15 text-emerald-500'
                    : status === 'awaiting_review'
                      ? 'bg-amber-500/15 text-amber-500'
                      : status === 'cancelled'
                        ? 'bg-rose-500/15 text-rose-500'
                        : 'cl-surface border cl-border cl-text-muted'
                }`}
              >
                {status.replace('_', ' ')}
              </span>
            </div>
            <p className="text-sm font-bold cl-text leading-snug mt-1">
              {msg.payload.paymentTitle || msg.payload.text || 'Payment Request'}
            </p>
          </div>
        </div>
        <span className="font-mono tabular-nums text-sm font-bold cl-accent-text shrink-0">
          ${Number(amount).toFixed(2)} {currency}
        </span>
      </div>

      {msg.payload.paymentNote && (
        <p className="text-xs cl-text-muted leading-relaxed whitespace-pre-wrap break-words">
          {msg.payload.paymentNote}
        </p>
      )}

      {liveOrder?.gatewayRef && (
        <p className="text-[11px] font-mono cl-text-muted truncate">
          Ref: {liveOrder.gatewayRef}
        </p>
      )}

      {safeExternalUrl && (
        <a
          href={safeExternalUrl}
          target="_blank"
          rel="noopener noreferrer"
          onClick={(e) => e.stopPropagation()}
          className="min-h-[32px] px-2.5 rounded-lg cl-surface border cl-border text-[11px] font-semibold cl-accent-text flex items-center justify-center gap-1.5 hover:opacity-85"
        >
          <span>Open Payment / Booking Link</span>
          <ExternalLink className="w-3 h-3" />
        </a>
      )}

      {feedback && <p className="text-[11px] cl-accent-text">{feedback}</p>}

      {liveOrder &&
        isBuyer &&
        (status === 'pending' || status === 'awaiting_review') && (
          <div className="space-y-1.5 pt-1 border-t cl-border">
            {stripeConfigured && (
              <button
                type="button"
                disabled={busy}
                onClick={async (e) => {
                  e.stopPropagation();
                  setBusy(true);
                  try {
                    const res = await startStripeCheckoutForExistingOrder(liveOrder);
                    if (res.checkoutUrl) {
                      window.location.assign(res.checkoutUrl);
                    } else {
                      setFeedback('Card checkout unavailable; submit UPI/transfer reference below.');
                    }
                  } finally {
                    setBusy(false);
                  }
                }}
                className="w-full min-h-[34px] rounded-lg cl-accent-bg text-xs font-semibold flex items-center justify-center gap-1.5"
              >
                <CreditCard className="w-3.5 h-3.5" />
                <span>Pay with Card (Stripe)</span>
              </button>
            )}
            <div className="flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
              <input
                type="text"
                value={refInput}
                onChange={(e) => setRefInput(e.target.value)}
                placeholder="UPI / Txn Ref..."
                className="flex-1 min-w-0 min-h-[32px] px-2 rounded-lg cl-surface border cl-border text-xs font-mono cl-text focus:outline-none"
              />
              <button
                type="button"
                disabled={busy || !refInput.trim()}
                onClick={async () => {
                  setBusy(true);
                  try {
                    await submitOrderPaymentProof(liveOrder.orderId, 'upi', refInput);
                    setRefInput('');
                    setFeedback('Reference sent to seller.');
                  } finally {
                    setBusy(false);
                  }
                }}
                className="min-h-[32px] px-2.5 rounded-lg cl-surface border cl-border text-[11px] font-semibold cl-text disabled:opacity-50"
              >
                Mark Paid
              </button>
            </div>
          </div>
        )}

      {liveOrder &&
        isSeller &&
        (status === 'pending' || status === 'awaiting_review') && (
          <div className="flex items-center gap-1.5 pt-1 border-t cl-border">
            <button
              type="button"
              disabled={busy}
              onClick={async (e) => {
                e.stopPropagation();
                setBusy(true);
                try {
                  await sellerConfirmChatPayment(liveOrder.orderId, 'paid');
                } finally {
                  setBusy(false);
                }
              }}
              className="flex-1 min-h-[32px] rounded-lg cl-accent-bg text-[11px] font-semibold"
            >
              Confirm Received
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={async (e) => {
                e.stopPropagation();
                setBusy(true);
                try {
                  await sellerConfirmChatPayment(liveOrder.orderId, 'cancelled');
                } finally {
                  setBusy(false);
                }
              }}
              className="min-h-[32px] px-2.5 rounded-lg cl-surface border cl-border text-[11px] font-semibold text-rose-500"
            >
              Cancel
            </button>
          </div>
        )}
    </div>
  );
}

export function ConversationPane({
  currentUser,
  chatId,
  inboxItem,
  allInbox,
  chatMeta,
  members,
  messages,
  reactions,
  pollVotes,
  eventRsvps = [],
  typingUsers,
  starredIds,
  readReceipts,
  roomKey,
  onlineStatusByUid,
  lastSeenByUid,
  blockedUids,
  ongoingCall,
  isBlockedPeer = false,
  isGloballyMuted = false,
  isAdmin = false,
  platformConfig,
  monetizationConfig = DEFAULT_MONETIZATION_CONFIG,
  myEntitlement = null,
  peerEntitlement = null,
  userPrefs,
  onSavePreferences,
  stripeConfigured = false,
  maxAttachmentMbOverride,
  openPaymentModalTick = 0,
  paymentPrefill = null,
  onOpenMonetization,
  focusMessageId,
  onFocusMessageHandled,
  onMessageContact,
  onJoinOngoingCall,
  onBackMobile,
  onStartCall,
  onToggleInfoDrawer,
  onForwardMessage,
  onForwardMessages,
  onReplyPrivately,
  initialReplyTo,
  onConsumeInitialReply,
}: ConversationPaneProps) {
  const [text, setText] = useState(() => getChatDraft(chatId));
  const [sending, setSending] = useState(false);
  const [optimisticMsgs, setOptimisticMsgs] = useState<OptimisticMessage[]>([]);
  const [replyTo, setReplyTo] = useState<DecryptedMessage | null>(null);
  const [editingMsg, setEditingMsg] = useState<DecryptedMessage | null>(null);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [pickerTab, setPickerTab] = useState<'emoji' | 'stickers'>('emoji');
  const [activeEmojiCategory, setActiveEmojiCategory] = useState<
    (typeof EMOJI_CATEGORIES)[number]['id']
  >('smileys');
  const [activeStickerPack, setActiveStickerPack] = useState<StickerPackId>('greetings');
  const [emojiReplayTick, setEmojiReplayTick] = useState<Record<string, number>>({});
  const [swipeState, setSwipeState] = useState<{ messageId: string; offsetPx: number } | null>(null);
  const swipeTouchStartRef = useRef<{ messageId: string; x: number; y: number } | null>(null);
  const [showFormatBar, setShowFormatBar] = useState(false);
  const [showQuickReplies, setShowQuickReplies] = useState(false);
  const [quickReplies, setQuickReplies] = useState<{ shortcut: string; text: string }[]>(() =>
    userPrefs?.quickReplies && userPrefs.quickReplies.length > 0
      ? userPrefs.quickReplies
      : loadLocalQuickReplies(),
  );
  const [newQrShortcut, setNewQrShortcut] = useState('');
  const [newQrText, setNewQrText] = useState('');
  const [showTimerMenu, setShowTimerMenu] = useState(false);
  const [showOverflowMenu, setShowOverflowMenu] = useState(false);
  const [showClearConfirm, setShowClearConfirm] = useState(false);
  const [clearingChat, setClearingChat] = useState(false);
  const [showWallpaperPicker, setShowWallpaperPicker] = useState(false);
  const [showSearchBar, setShowSearchBar] = useState(false);
  const [chatSearch, setChatSearch] = useState('');
  const [activeMatchIndex, setActiveMatchIndex] = useState(0);

  const [menuMsgId, setMenuMsgId] = useState<string | null>(null);
  const [expandedReactionPicker, setExpandedReactionPicker] = useState(false);
  const [infoMsg, setInfoMsg] = useState<DecryptedMessage | null>(null);
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);
  const [forwardMsgs, setForwardMsgs] = useState<DecryptedMessage[] | null>(null);
  const [selectedForwardChatIds, setSelectedForwardChatIds] = useState<string[]>([]);
  const [forwardSearch, setForwardSearch] = useState('');
  const [forwardingBatch, setForwardingBatch] = useState(false);
  const [deletedForMeIds, setDeletedForMeIds] = useState<Set<string>>(() =>
    loadDeletedForMeSet(currentUser.uid, chatId),
  );
  const [deleteDialogMsgs, setDeleteDialogMsgs] = useState<DecryptedMessage[] | null>(null);
  const [deletingDialog, setDeletingDialog] = useState(false);
  const [lightboxImage, setLightboxImage] = useState<{
    messageId?: string;
    src: string;
    name: string;
    caption?: string;
  } | null>(null);
  const [viewOnceLightbox, setViewOnceLightbox] = useState<{
    messageId: string;
    src: string;
    name: string;
    caption?: string;
  } | null>(null);
  const [floatingDateLabel, setFloatingDateLabel] = useState<string | null>(null);
  const floatingDateTimerRef = useRef<number | null>(null);
  const [resolvedAttachments, setResolvedAttachments] = useState<Record<string, string>>({});
  const [loadingAttachmentId, setLoadingAttachmentId] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState('');
  const [uploadStatusText, setUploadStatusText] = useState('');
  const [isDraggingOver, setIsDraggingOver] = useState(false);
  const [showScrollBottom, setShowScrollBottom] = useState(false);
  const [unreadWhileScrolledUp, setUnreadWhileScrolledUp] = useState(0);
  const prevMsgCountRef = useRef<number>(messages.length);
  const [highlightedMsgId, setHighlightedMsgId] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  // Multi-select mode
  const [selectMode, setSelectMode] = useState(false);
  const [selectedMsgIds, setSelectedMsgIds] = useState<string[]>([]);

  // WhatsApp Attachment Tray, Batch Preview, Camera, Location & Contact Picker
  const [showAttachTray, setShowAttachTray] = useState(false);
  const [pendingAttachments, setPendingAttachments] = useState<
    {
      id: string;
      file: File;
      previewUrl: string;
      kind: 'image' | 'file' | 'audio';
      caption: string;
      viewOnce?: boolean;
    }[]
  >([]);
  const [activeAttachmentIdx, setActiveAttachmentIdx] = useState(0);
  const [showCameraModal, setShowCameraModal] = useState(false);
  const [cameraFacingMode, setCameraFacingMode] = useState<'user' | 'environment'>('user');
  const [cameraError, setCameraError] = useState('');
  const [showLocationModal, setShowLocationModal] = useState(false);
  const [locLoading, setLocLoading] = useState(false);
  const [locError, setLocError] = useState('');
  const [locLat, setLocLat] = useState('');
  const [locLng, setLocLng] = useState('');
  const [locAccuracyM, setLocAccuracyM] = useState<number | undefined>(undefined);
  const [locLabel, setLocLabel] = useState('My Current Location');
  const [showContactPicker, setShowContactPicker] = useState(false);
  const [directoryContacts, setDirectoryContacts] = useState<DirectoryUser[]>([]);
  const [loadingContacts, setLoadingContacts] = useState(false);
  const [contactSearch, setContactSearch] = useState('');
  const [chatTextSize, setChatTextSize] = useState<ChatTextSize>(() => getStoredChatTextSize());
  const [enterToSend, setEnterToSend] = useState<boolean>(() => getStoredEnterToSend());

  // Poll Composer Modal state
  const [showPollModal, setShowPollModal] = useState(false);
  const [pollQuestion, setPollQuestion] = useState('');
  const [pollOptions, setPollOptions] = useState<string[]>(['', '']);
  const [pollAllowMultiple, setPollAllowMultiple] = useState(false);

  // Event Composer Modal state
  const [showEventModal, setShowEventModal] = useState(false);
  const [eventTitle, setEventTitle] = useState('');
  const [eventDateTime, setEventDateTime] = useState(() => {
    const next = new Date(Date.now() + 3600 * 1000);
    next.setMinutes(0, 0, 0);
    const tzOffsetMs = next.getTimezoneOffset() * 60000;
    return new Date(next.getTime() - tzOffsetMs).toISOString().slice(0, 16);
  });
  const [eventLocation, setEventLocation] = useState('');
  const [eventNotes, setEventNotes] = useState('');
  const [eventHasCall, setEventHasCall] = useState(false);

  // Payment / Booking Request Modal state
  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [payTitle, setPayTitle] = useState('');
  const [payAmount, setPayAmount] = useState('25');
  const [payKind, setPayKind] = useState<'invoice' | 'booking' | 'product_order' | 'paid_call'>(
    'invoice',
  );
  const [payUrl, setPayUrl] = useState('');
  const [payNote, setPayNote] = useState('');
  const [payRecipientUid, setPayRecipientUid] = useState('');
  const [payError, setPayError] = useState('');

  // @Mention & /Slash command autocomplete state
  const [mentionQuery, setMentionQuery] = useState<string | null>(null);
  const [mentionSelectedIndex, setMentionSelectedIndex] = useState(0);
  const [slashSelectedIndex, setSlashSelectedIndex] = useState(0);

  // Per-chat + global wallpaper preference
  const [wallpaper, setWallpaper] = useState<WallpaperId>(() => loadChatWallpaper(chatId).id);
  const [customWallpaperUrl, setCustomWallpaperUrl] = useState<string>(
    () => loadChatWallpaper(chatId).customUrl,
  );
  const [hasWallpaperOverride, setHasWallpaperOverride] = useState<boolean>(
    () => loadChatWallpaper(chatId).hasChatOverride,
  );
  const [wallpaperScope, setWallpaperScope] = useState<'chat' | 'all'>('chat');
  const wallpaperInputRef = useRef<HTMLInputElement | null>(null);

  // Unread divider tracking captured on entering chat
  const [entryUnreadCount, setEntryUnreadCount] = useState(0);

  // Voice Note Recorder state + real-time AnalyserNode bars + paused preview + View-Once toggle
  const [isRecording, setIsRecording] = useState(false);
  const [isRecordingPaused, setIsRecordingPaused] = useState(false);
  const [voiceViewOnce, setVoiceViewOnce] = useState(false);
  const voiceViewOnceRef = useRef(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [recordLevels, setRecordLevels] = useState<number[]>(() => Array(20).fill(0.18));
  const [previewAudioUrl, setPreviewAudioUrl] = useState<string | null>(null);
  const [isPreviewPlaying, setIsPreviewPlaying] = useState(false);
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordChunksRef = useRef<Blob[]>([]);
  const recordElapsedMsRef = useRef<number>(0);
  const recordSegmentStartRef = useRef<number>(0);
  const discardRecordingRef = useRef<boolean>(false);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const levelIntervalRef = useRef<number | null>(null);

  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const docInputRef = useRef<HTMLInputElement | null>(null);
  const audioInputRef = useRef<HTMLInputElement | null>(null);
  const cameraVideoRef = useRef<HTMLVideoElement | null>(null);
  const cameraStreamRef = useRef<MediaStream | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const msgElRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const typingTimeoutRef = useRef<number | null>(null);
  const lastTypingSentAtRef = useRef<number>(0);
  const initialScrollDoneRef = useRef<boolean>(false);

  const chatTitle = inboxItem?.title || chatMeta?.title || 'Encrypted Chat';
  const isGroup = (inboxItem?.type || chatMeta?.type) === 'group';
  const disappearingSeconds = chatMeta?.disappearingSeconds ?? inboxItem?.disappearingSeconds ?? 0;
  const memberUids = useMemo(() => members.map((m) => m.uid), [members]);
  const peerUid = inboxItem?.peerUid || '';
  const isPeerOnline = peerUid ? Boolean(onlineStatusByUid[peerUid]) : false;
  const peerLastSeenMs = peerUid ? lastSeenByUid[peerUid] : undefined;
  const myMember = useMemo(
    () => members.find((m) => m.uid === currentUser.uid),
    [members, currentUser.uid],
  );
  const isGroupAdmin = myMember?.role === 'admin';
  const isAnnouncementsLocked = Boolean(isGroup && chatMeta?.announcementsOnly && !isGroupAdmin);
  const canPost = !isBlockedPeer && !isAnnouncementsLocked && !isGloballyMuted;
  const maxAttachmentMb = maxAttachmentMbOverride ?? platformConfig?.maxAttachmentMb ?? 2;
  const maxAttachmentChunks = Math.min(
    20,
    Math.max(10, Math.ceil((maxAttachmentMb * 1024 * 1024 * 1.4) / 340000)),
  );
  const allowAttachments = platformConfig?.enableAttachments ?? true;
  const allowVoiceNotes = platformConfig?.enableVoiceMessages ?? true;
  const allowVoiceCalls = platformConfig?.enableVoiceCalls ?? true;
  const allowVideoCalls = platformConfig?.enableVideoCalls ?? true;

  useEffect(() => {
    if (openPaymentModalTick > 0) {
      if (paymentPrefill) {
        setPayTitle(paymentPrefill.title);
        setPayAmount(String(paymentPrefill.amountUsd || 25));
        setPayKind(paymentPrefill.kind);
        setPayNote(paymentPrefill.note || '');
      } else if (peerEntitlement?.bookingRateUsd && peerEntitlement.bookingRateUsd > 0) {
        setPayTitle(`Consultation / Booking with ${chatTitle}`);
        setPayAmount(String(peerEntitlement.bookingRateUsd));
        setPayKind('booking');
      }
      setPayError('');
      setShowPaymentModal(true);
    }
  }, [openPaymentModalTick, paymentPrefill]);

  useEffect(() => {
    if (userPrefs?.quickReplies && userPrefs.quickReplies.length > 0) {
      setQuickReplies(userPrefs.quickReplies);
      saveLocalQuickReplies(userPrefs.quickReplies);
    }
  }, [userPrefs?.quickReplies]);

  useEffect(() => {
    const onQuickRepliesChanged = (ev: Event) => {
      const detail = (ev as CustomEvent<{ shortcut: string; text: string }[]>).detail;
      if (Array.isArray(detail) && detail.length > 0) {
        setQuickReplies(detail);
      } else {
        setQuickReplies(loadLocalQuickReplies());
      }
    };
    window.addEventListener('cipherline-quick-replies-change', onQuickRepliesChanged);
    return () =>
      window.removeEventListener('cipherline-quick-replies-change', onQuickRepliesChanged);
  }, []);

  useEffect(() => {
    const syncPrefs = () => {
      setChatTextSize(getStoredChatTextSize());
      setEnterToSend(getStoredEnterToSend());
    };
    window.addEventListener('cipherline-chat-prefs-change', syncPrefs);
    window.addEventListener('storage', syncPrefs);
    return () => {
      window.removeEventListener('cipherline-chat-prefs-change', syncPrefs);
      window.removeEventListener('storage', syncPrefs);
    };
  }, []);

  useEffect(() => {
    const hasExpiring = messages.some((m) => m.expiresAtMs > 0);
    if (!hasExpiring) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, [messages]);

  useEffect(() => {
    setEntryUnreadCount(inboxItem?.unreadCount || 0);
    const wp = loadChatWallpaper(chatId);
    setWallpaper(wp.id);
    setCustomWallpaperUrl(wp.customUrl);
    setHasWallpaperOverride(wp.hasChatOverride);
  }, [chatId]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(128, Math.max(44, el.scrollHeight))}px`;
  }, [text, chatId, isRecording]);

  useEffect(() => {
    setShowSearchBar(false);
    setChatSearch('');
    setReplyTo(null);
    setEditingMsg(null);
    setOptimisticMsgs([]);
    setDeletedForMeIds(loadDeletedForMeSet(currentUser.uid, chatId));
    setDeleteDialogMsgs(null);
    setForwardMsgs(null);
    setSelectedForwardChatIds([]);
    setVoiceViewOnce(false);
    voiceViewOnceRef.current = false;
    setFloatingDateLabel(null);
    setText(getChatDraft(chatId));
    setSelectMode(false);
    setSelectedMsgIds([]);
    setPendingAttachments([]);
    setActiveAttachmentIdx(0);
    setShowAttachTray(false);
    setShowPollModal(false);
    setShowEventModal(false);
    setMenuMsgId(null);
    setShowOverflowMenu(false);
    setShowTimerMenu(false);
    setMentionQuery(null);
    setUnreadWhileScrolledUp(0);
    prevMsgCountRef.current = 0;
    initialScrollDoneRef.current = false;
    lastTypingSentAtRef.current = 0;
    if (typeof window !== 'undefined' && window.innerWidth >= 768) {
      requestAnimationFrame(() => textareaRef.current?.focus());
    }
    return () => {
      if (floatingDateTimerRef.current) clearTimeout(floatingDateTimerRef.current);
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        discardRecordingRef.current = true;
        mediaRecorderRef.current.stop();
      }
      if (previewAudioRef.current) {
        previewAudioRef.current.pause();
      }
      setPreviewAudioUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });
      setIsPreviewPlaying(false);
      if (levelIntervalRef.current) clearInterval(levelIntervalRef.current);
      if (audioCtxRef.current) {
        audioCtxRef.current.close().catch(() => {});
        audioCtxRef.current = null;
      }
      cameraStreamRef.current?.getTracks().forEach((t) => t.stop());
      cameraStreamRef.current = null;
      if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
    };
  }, [chatId]);

  // Camera capture lifecycle
  useEffect(() => {
    if (!showCameraModal) {
      cameraStreamRef.current?.getTracks().forEach((t) => t.stop());
      cameraStreamRef.current = null;
      return;
    }
    let cancelled = false;
    setCameraError('');
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError('Camera API is unavailable in this browser.');
      return;
    }
    navigator.mediaDevices
      .getUserMedia({
        video: { facingMode: cameraFacingMode, width: { ideal: 1280 }, height: { ideal: 720 } },
      })
      .then((stream) => {
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        cameraStreamRef.current = stream;
        if (cameraVideoRef.current) {
          cameraVideoRef.current.srcObject = stream;
        }
      })
      .catch(() => {
        if (!cancelled) setCameraError('Camera permission denied or no camera detected.');
      });
    return () => {
      cancelled = true;
      cameraStreamRef.current?.getTracks().forEach((t) => t.stop());
      cameraStreamRef.current = null;
    };
  }, [showCameraModal, cameraFacingMode]);

  // Load contacts when Share Contact modal opens
  useEffect(() => {
    if (!showContactPicker) return;
    setLoadingContacts(true);
    fetchDiscoverableUsers(currentUser.uid)
      .then(setDirectoryContacts)
      .catch(() => {})
      .finally(() => setLoadingContacts(false));
  }, [showContactPicker, currentUser.uid]);

  const detectCurrentLocation = () => {
    setLocError('');
    if (!navigator.geolocation) {
      setLocError('Geolocation is unavailable in this browser. Enter coordinates below or open Maps.');
      return;
    }
    setLocLoading(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocLat(pos.coords.latitude.toFixed(6));
        setLocLng(pos.coords.longitude.toFixed(6));
        setLocAccuracyM(Math.round(pos.coords.accuracy));
        setLocLoading(false);
      },
      (err) => {
        setLocLoading(false);
        setLocError(
          err.code === err.PERMISSION_DENIED
            ? 'Location permission denied. Allow location access or enter coordinates manually.'
            : 'Unable to detect GPS coordinates right now. Enter coordinates manually below.',
        );
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 },
    );
  };

  useEffect(() => {
    if (showLocationModal) {
      setLocLabel('My Current Location');
      detectCurrentLocation();
    }
  }, [showLocationModal]);

  useEffect(() => {
    if (!isRecording || isRecordingPaused) return;
    const id = window.setInterval(() => {
      const currentSeg = Date.now() - recordSegmentStartRef.current;
      setRecordSeconds(Math.floor((recordElapsedMsRef.current + currentSeg) / 1000));
    }, 300);
    return () => clearInterval(id);
  }, [isRecording, isRecordingPaused]);

  const activeTyping = useMemo(
    () => typingUsers.filter((t) => t.uid !== currentUser.uid && t.isTyping),
    [typingUsers, currentUser.uid],
  );

  const reactionsByMsg = useMemo(() => {
    const map: Record<string, MessageReaction[]> = {};
    for (const r of reactions) {
      if (!map[r.messageId]) map[r.messageId] = [];
      map[r.messageId].push(r);
    }
    return map;
  }, [reactions]);

  const clearedAtMs = inboxItem?.clearedAtMs ?? 0;

  useEffect(() => {
    if (!initialReplyTo) return;
    setEditingMsg(null);
    setReplyTo(initialReplyTo);
    onConsumeInitialReply?.();
    requestAnimationFrame(() => textareaRef.current?.focus());
  }, [initialReplyTo, chatId, onConsumeInitialReply]);

  const visibleMessages: OptimisticMessage[] = useMemo(() => {
    const committed = messages.filter(
      (m) =>
        m.createdAtMs > clearedAtMs &&
        !deletedForMeIds.has(m.messageId) &&
        !(m.expiresAtMs > 0 && m.expiresAtMs <= nowMs),
    );
    if (optimisticMsgs.length === 0) return committed;
    const committedIds = new Set(committed.map((m) => m.messageId));
    const pending = optimisticMsgs.filter(
      (m) => !committedIds.has(m.messageId) && !deletedForMeIds.has(m.messageId),
    );
    return [...committed, ...pending];
  }, [messages, optimisticMsgs, clearedAtMs, nowMs, deletedForMeIds]);

  const lightboxGallery = useMemo(() => {
    return visibleMessages
      .filter((m) => !m.isDeleted && !m.viewOnce && m.kind === 'image')
      .map((m) => {
        const src = m.payload.dataUrl || resolvedAttachments[m.messageId] || '';
        return src
          ? {
              messageId: m.messageId,
              src,
              name: m.payload.fileName || 'Encrypted Photo',
              caption: m.payload.text || undefined,
              msg: m,
            }
          : null;
      })
      .filter((item): item is NonNullable<typeof item> => Boolean(item));
  }, [visibleMessages, resolvedAttachments]);

  useEffect(() => {
    if (!chatSearch && visibleMessages.length > 0) {
      if (!initialScrollDoneRef.current) {
        bottomRef.current?.scrollIntoView({ behavior: 'auto' });
        initialScrollDoneRef.current = true;
        setUnreadWhileScrolledUp(0);
      } else if (!showScrollBottom) {
        bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
        setUnreadWhileScrolledUp(0);
      } else if (visibleMessages.length > prevMsgCountRef.current) {
        const diff = visibleMessages.length - prevMsgCountRef.current;
        const newest = visibleMessages[visibleMessages.length - 1];
        if (newest && newest.senderId !== currentUser.uid) {
          setUnreadWhileScrolledUp((c) => c + diff);
        }
      }
    }
    prevMsgCountRef.current = visibleMessages.length;
  }, [visibleMessages.length, chatId, chatSearch, showScrollBottom, currentUser.uid]);

  useEffect(() => {
    if (!showScrollBottom && unreadWhileScrolledUp > 0) {
      setUnreadWhileScrolledUp(0);
    }
  }, [showScrollBottom, unreadWhileScrolledUp]);

  // WhatsApp-style auto-play next consecutive voice note & burn view-once voice cache when finished
  useEffect(() => {
    const onVoiceEnded = (ev: Event) => {
      const endedId = (ev as CustomEvent<string>).detail;
      const endedMsg = visibleMessages.find((m) => m.messageId === endedId);
      if (endedMsg?.viewOnce) {
        setResolvedAttachments((prev) => {
          if (!prev[endedId]) return prev;
          const copy = { ...prev };
          delete copy[endedId];
          return copy;
        });
      }
      const idx = visibleMessages.findIndex((m) => m.messageId === endedId);
      if (idx === -1) return;
      for (let i = idx + 1; i < visibleMessages.length; i++) {
        const candidate = visibleMessages[i];
        if (!candidate.isDeleted && candidate.kind === 'audio' && !candidate.viewOnce) {
          window.setTimeout(() => {
            window.dispatchEvent(
              new CustomEvent('cipherline-voice-trigger-play', { detail: candidate.messageId }),
            );
          }, 180);
          break;
        }
      }
    };
    window.addEventListener('cipherline-voice-ended', onVoiceEnded);
    return () => window.removeEventListener('cipherline-voice-ended', onVoiceEnded);
  }, [visibleMessages]);

  const pinnedMessage = useMemo(() => {
    if (!chatMeta?.pinnedMessageId) return null;
    return (
      visibleMessages.find((m) => m.messageId === chatMeta.pinnedMessageId && !m.isDeleted) ||
      null
    );
  }, [chatMeta?.pinnedMessageId, visibleMessages]);

  const searchMatches = useMemo(() => {
    const q = chatSearch.trim().toLowerCase();
    if (!q) return [];
    return visibleMessages
      .filter(
        (m) =>
          !m.isDeleted &&
          (m.payload.text.toLowerCase().includes(q) ||
            (m.payload.fileName || '').toLowerCase().includes(q) ||
            m.senderName.toLowerCase().includes(q)),
      )
      .map((m) => m.messageId);
  }, [visibleMessages, chatSearch]);

  useEffect(() => {
    if (searchMatches.length === 0) {
      setActiveMatchIndex(0);
      return;
    }
    const lastIdx = searchMatches.length - 1;
    setActiveMatchIndex(lastIdx);
    jumpToMessage(searchMatches[lastIdx]);
  }, [chatSearch, searchMatches.length]);

  const jumpToMessage = (messageId: string) => {
    const el = msgElRefs.current[messageId];
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setHighlightedMsgId(messageId);
    window.setTimeout(() => {
      setHighlightedMsgId((prev) => (prev === messageId ? null : prev));
    }, 1600);
  };

  useEffect(() => {
    if (!focusMessageId) return;
    const exists = visibleMessages.some((m) => m.messageId === focusMessageId);
    if (!exists) return;
    const id = window.setTimeout(() => {
      jumpToMessage(focusMessageId);
      onFocusMessageHandled?.();
    }, 120);
    return () => window.clearTimeout(id);
  }, [focusMessageId, visibleMessages, onFocusMessageHandled]);

  const stepSearchMatch = (delta: -1 | 1) => {
    if (searchMatches.length === 0) return;
    const nextIdx = (activeMatchIndex + delta + searchMatches.length) % searchMatches.length;
    setActiveMatchIndex(nextIdx);
    jumpToMessage(searchMatches[nextIdx]);
  };

  const unreadDividerMsgId = useMemo(() => {
    if (entryUnreadCount <= 0) return null;
    const incoming = visibleMessages.filter(
      (m) => m.senderId !== currentUser.uid && m.kind !== 'system',
    );
    if (incoming.length === 0) return null;
    const idx = Math.max(0, incoming.length - entryUnreadCount);
    return incoming[idx]?.messageId || null;
  }, [entryUnreadCount, visibleMessages, currentUser.uid]);

  const pollVotesByMsg = useMemo(() => {
    const map: Record<string, PollVote[]> = {};
    for (const v of pollVotes) {
      if (!map[v.pollId]) map[v.pollId] = [];
      map[v.pollId].push(v);
    }
    return map;
  }, [pollVotes]);

  const handleTypingChange = (val: string) => {
    setText(val);
    if (!editingMsg) {
      saveChatDraft(chatId, val);
    }
    const hasText = val.trim().length > 0;
    const now = Date.now();
    if (!hasText) {
      if (lastTypingSentAtRef.current > 0) {
        lastTypingSentAtRef.current = 0;
        setTypingState(chatId, currentUser.uid, currentUser.displayName, false);
      }
    } else if (now - lastTypingSentAtRef.current > 2000) {
      lastTypingSentAtRef.current = now;
      setTypingState(chatId, currentUser.uid, currentUser.displayName, true);
    }
    if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
    if (hasText) {
      typingTimeoutRef.current = window.setTimeout(() => {
        lastTypingSentAtRef.current = 0;
        setTypingState(chatId, currentUser.uid, currentUser.displayName, false);
      }, 2500);
    }

    // Check @mention trigger in group chats
    if (isGroup) {
      const match = val.match(/(?:^|\s)@([a-zA-Z0-9_.\u00C0-\u024F]*)$/);
      setMentionQuery(match ? match[1].toLowerCase() : null);
      setMentionSelectedIndex(0);
    } else {
      setMentionQuery(null);
    }
    setSlashSelectedIndex(0);
  };

  const mentionCandidates = useMemo(() => {
    if (mentionQuery === null || !isGroup) return [];
    return members
      .filter((m) => m.uid !== currentUser.uid)
      .filter(
        (m) =>
          !mentionQuery ||
          m.displayName.toLowerCase().includes(mentionQuery),
      )
      .slice(0, 6);
  }, [mentionQuery, isGroup, members, currentUser.uid]);

  const insertMention = (member: ChatMember) => {
    const cleanHandle = member.displayName.replace(/\s+/g, '');
    const replaced = text.replace(/@([a-zA-Z0-9_.\u00C0-\u024F]*)$/, `@${cleanHandle} `);
    setText(replaced);
    setMentionQuery(null);
    setMentionSelectedIndex(0);
    textareaRef.current?.focus();
  };

  const sendOptimisticMessage = async (opts: {
    kind: DecryptedMessage['kind'];
    payload: DecryptedMessage['payload'];
    replyTarget?: DecryptedMessage | null;
    existingId?: string;
  }) => {
    if (!roomKey || !canPost) return;
    const targetChatId = chatId;
    const msgId = opts.existingId || makeId('msg');
    const now = Date.now();
    const replyPreviewText = opts.replyTarget
      ? `${opts.replyTarget.senderName}: ${opts.replyTarget.payload.text || opts.replyTarget.payload.fileName || 'Message'}`
      : undefined;
    const enrichedPayload: DecryptedMessage['payload'] = opts.replyTarget
      ? {
          ...opts.payload,
          replySenderName: opts.replyTarget.senderName,
          replySenderId: opts.replyTarget.senderId,
          replyKind: opts.replyTarget.kind,
          replySnippet:
            opts.replyTarget.viewOnce
              ? 'View-once media'
              : opts.replyTarget.kind === 'audio'
                ? 'Voice message'
                : opts.replyTarget.kind === 'image'
                  ? opts.replyTarget.payload.text || 'Photo'
                  : opts.replyTarget.payload.text ||
                    opts.replyTarget.payload.fileName ||
                    'Message',
        }
      : opts.payload;

    const optimisticDoc: OptimisticMessage = {
      messageId: msgId,
      chatId: targetChatId,
      senderId: currentUser.uid,
      senderName: currentUser.displayName,
      kind: opts.kind,
      payload: enrichedPayload,
      replyToId: opts.replyTarget?.messageId || '',
      replyPreviewText,
      hasAttachment: opts.kind === 'image' || opts.kind === 'file' || opts.kind === 'audio',
      chunkCount: 0,
      isDeleted: false,
      viewOnce: false,
      viewOnceOpenedBy: [],
      expiresAtMs: disappearingSeconds > 0 ? now + disappearingSeconds * 1000 : 0,
      createdAtMs: now,
      sendStatus: 'sending',
      retryPayload: {
        kind: opts.kind,
        payload: opts.payload,
        replyTo: opts.replyTarget ?? null,
      },
    };

    setOptimisticMsgs((prev) => {
      const filtered = prev.filter((m) => m.messageId !== msgId);
      return [...filtered, optimisticDoc];
    });
    requestAnimationFrame(() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' }));

    try {
      await sendEncryptedMessage({
        messageId: msgId,
        chatId: targetChatId,
        senderId: currentUser.uid,
        senderName: currentUser.displayName,
        kind: opts.kind,
        payload: opts.payload,
        roomKey,
        memberUids,
        disappearingSeconds,
        replyTo: opts.replyTarget ?? null,
      });
      setOptimisticMsgs((prev) => prev.filter((m) => m.messageId !== msgId));
    } catch (err) {
      setOptimisticMsgs((prev) =>
        prev.map((m) => (m.messageId === msgId ? { ...m, sendStatus: 'failed' } : m)),
      );
      setUploadError(err instanceof Error ? err.message : 'Failed to send message.');
    }
  };

  const handleSendSticker = async (sticker: StickerDef) => {
    if (!roomKey || !canPost) return;
    setUploadError('');
    setShowEmojiPicker(false);
    const replyTarget = replyTo;
    setReplyTo(null);
    await sendOptimisticMessage({
      kind: 'sticker',
      payload: {
        text: `Sticker: ${sticker.label}`,
        stickerId: sticker.id,
        stickerPack: sticker.pack,
        stickerLabel: sticker.label,
      },
      replyTarget,
    });
  };

  const applyFormatWrapper = (marker: '*' | '_' | '~' | '`') => {
    const el = textareaRef.current;
    if (!el) {
      handleTypingChange(`${text}${marker}${marker}`);
      return;
    }
    const start = el.selectionStart ?? text.length;
    const end = el.selectionEnd ?? text.length;
    const selected = text.slice(start, end);
    const inner = selected || 'text';
    const nextVal = `${text.slice(0, start)}${marker}${inner}${marker}${text.slice(end)}`;
    handleTypingChange(nextVal);
    requestAnimationFrame(() => {
      if (!textareaRef.current) return;
      textareaRef.current.focus();
      const selStart = start + 1;
      const selEnd = start + 1 + inner.length;
      textareaRef.current.setSelectionRange(selStart, selEnd);
    });
  };

  const persistQuickReplies = (nextList: { shortcut: string; text: string }[]) => {
    const clean = saveLocalQuickReplies(nextList);
    setQuickReplies(clean);
    if (onSavePreferences && userPrefs) {
      void onSavePreferences({ ...userPrefs, quickReplies: clean });
    }
  };

  const handleAddQuickReply = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanShortcut = newQrShortcut.trim().replace(/^\/+/, '').replace(/\s+/g, '').slice(0, 20);
    const cleanText = newQrText.trim().slice(0, 300);
    if (!cleanShortcut || !cleanText) return;
    const updated = [
      ...quickReplies.filter((q) => q.shortcut.toLowerCase() !== cleanShortcut.toLowerCase()),
      { shortcut: cleanShortcut, text: cleanText },
    ].slice(0, 20);
    persistQuickReplies(updated);
    setNewQrShortcut('');
    setNewQrText('');
  };

  const insertQuickReply = (snippetText: string, replaceSlashPrefix = false) => {
    const nextVal = replaceSlashPrefix
      ? snippetText
      : text.trim()
        ? `${text.replace(/\s+$/, '')} ${snippetText}`
        : snippetText;
    handleTypingChange(nextVal);
    setShowQuickReplies(false);
    requestAnimationFrame(() => textareaRef.current?.focus());
  };

  const slashQuery =
    text.startsWith('/') && !text.includes(' ') && !text.includes('\n') && !editingMsg
      ? text.slice(1).toLowerCase()
      : null;

  const slashActions = useMemo(() => {
    if (slashQuery === null) return [];
    const actions: { id: string; shortcut: string; label: string; run: () => void }[] = [
      {
        id: 'act-poll',
        shortcut: 'poll',
        label: 'Create encrypted poll',
        run: () => setShowPollModal(true),
      },
      {
        id: 'act-event',
        shortcut: 'event',
        label: 'Schedule encrypted event',
        run: () => setShowEventModal(true),
      },
      {
        id: 'act-location',
        shortcut: 'location',
        label: 'Share live or pin location',
        run: () => setShowLocationModal(true),
      },
      {
        id: 'act-contact',
        shortcut: 'contact',
        label: 'Share encrypted contact card',
        run: () => setShowContactPicker(true),
      },
      {
        id: 'act-pay',
        shortcut: 'pay',
        label: 'Request payment or booking',
        run: () => {
          setPayError('');
          setShowPaymentModal(true);
        },
      },
      {
        id: 'act-sticker',
        shortcut: 'sticker',
        label: 'Open animated stickers',
        run: () => {
          setPickerTab('stickers');
          setShowEmojiPicker(true);
        },
      },
      {
        id: 'act-camera',
        shortcut: 'camera',
        label: 'Capture photo with camera',
        run: () => setShowCameraModal(true),
      },
    ];
    return actions.filter(
      (a) =>
        !slashQuery ||
        a.shortcut.includes(slashQuery) ||
        a.label.toLowerCase().includes(slashQuery),
    );
  }, [slashQuery]);

  const slashSuggestions = useMemo(() => {
    if (slashQuery === null) return [];
    return quickReplies
      .filter(
        (q) =>
          !slashQuery ||
          q.shortcut.toLowerCase().includes(slashQuery) ||
          q.text.toLowerCase().includes(slashQuery),
      )
      .slice(0, 5);
  }, [slashQuery, quickReplies]);

  const combinedSlashEntries = useMemo(() => {
    if (slashQuery === null) return [];
    const replyItems = slashSuggestions.map((qr) => ({
      key: `qr-${qr.shortcut}`,
      kind: 'reply' as const,
      shortcut: qr.shortcut,
      label: qr.text,
      onSelect: () => insertQuickReply(qr.text, true),
    }));
    const actionItems = slashActions.map((act) => ({
      key: act.id,
      kind: 'action' as const,
      shortcut: act.shortcut,
      label: act.label,
      onSelect: () => {
        setText('');
        clearChatDraft(chatId);
        setSlashSelectedIndex(0);
        act.run();
      },
    }));
    return [...replyItems, ...actionItems].slice(0, 8);
  }, [slashQuery, slashSuggestions, slashActions, chatId]);

  const handleSendOrSaveText = async (overrideText?: string) => {
    const clean = (overrideText ?? text).trim();
    if (!clean || !roomKey || !canPost) return;
    setUploadError('');
    if (overrideText === undefined) {
      setText('');
      if (!editingMsg) {
        clearChatDraft(chatId);
      }
    }
    setShowEmojiPicker(false);
    setMentionQuery(null);
    if (lastTypingSentAtRef.current > 0) {
      lastTypingSentAtRef.current = 0;
      setTypingState(chatId, currentUser.uid, currentUser.displayName, false);
    }
    requestAnimationFrame(() => textareaRef.current?.focus());

    if (editingMsg && overrideText === undefined) {
      const target = editingMsg;
      setEditingMsg(null);
      setSending(true);
      const isLatest = visibleMessages[visibleMessages.length - 1]?.messageId === target.messageId;
      try {
        await editEncryptedMessage({
          chatId,
          messageId: target.messageId,
          payload: { ...target.payload, text: clean },
          roomKey,
          memberUids,
          isLatestMessage: isLatest,
        });
      } catch (err) {
        setUploadError(err instanceof Error ? err.message : 'Failed to edit message.');
        setText(clean);
      } finally {
        setSending(false);
      }
      return;
    }

    const replyTarget = replyTo;
    setReplyTo(null);
    await sendOptimisticMessage({
      kind: 'text',
      payload: { text: clean },
      replyTarget,
    });
  };

  const handleSendPoll = async () => {
    const cleanQ = pollQuestion.trim().slice(0, 180);
    const cleanOpts = pollOptions.map((o) => o.trim().slice(0, 80)).filter(Boolean);
    if (!cleanQ || cleanOpts.length < 2 || !roomKey || !canPost) return;

    setUploadError('');
    setShowPollModal(false);
    setPollQuestion('');
    setPollOptions(['', '']);
    setPollAllowMultiple(false);

    const replyTarget = replyTo;
    setReplyTo(null);
    await sendOptimisticMessage({
      kind: 'poll',
      payload: {
        text: cleanQ,
        pollQuestion: cleanQ,
        pollOptions: cleanOpts.slice(0, 8),
        pollAllowMultiple,
      },
      replyTarget,
    });
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (mentionCandidates.length > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setMentionSelectedIndex((i) => (i + 1) % mentionCandidates.length);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setMentionSelectedIndex((i) => (i - 1 + mentionCandidates.length) % mentionCandidates.length);
        return;
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        const picked = mentionCandidates[mentionSelectedIndex % mentionCandidates.length];
        if (picked) insertMention(picked);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setMentionQuery(null);
        return;
      }
    }

    if (combinedSlashEntries.length > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSlashSelectedIndex((i) => (i + 1) % combinedSlashEntries.length);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSlashSelectedIndex((i) => (i - 1 + combinedSlashEntries.length) % combinedSlashEntries.length);
        return;
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        const picked = combinedSlashEntries[slashSelectedIndex % combinedSlashEntries.length];
        picked?.onSelect();
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setText('');
        clearChatDraft(chatId);
        return;
      }
    }

    if (e.key === 'Escape' && (editingMsg || replyTo)) {
      e.preventDefault();
      setEditingMsg(null);
      setReplyTo(null);
      setText('');
      return;
    }
    if (e.key === 'ArrowUp' && !text.trim() && !editingMsg && canPost) {
      const latestMine = [...visibleMessages]
        .reverse()
        .find(
          (m) =>
            !m.isDeleted &&
            m.kind === 'text' &&
            m.senderId === currentUser.uid &&
            !m.sendStatus,
        );
      if (latestMine) {
        e.preventDefault();
        setReplyTo(null);
        setEditingMsg(latestMine);
        setText(latestMine.payload.text);
      }
      return;
    }
    if (e.key === 'Enter' && (enterToSend ? !e.shiftKey : e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      handleSendOrSaveText();
    }
  };

  const prepareAttachmentsPreview = async (files: File[]) => {
    if (!roomKey || files.length === 0 || !canPost) return;
    if (!allowAttachments) {
      setUploadError('File and media attachments are currently paused by an administrator.');
      return;
    }
    setUploadError('');
    setShowAttachTray(false);
    const prepared: {
      id: string;
      file: File;
      previewUrl: string;
      kind: 'image' | 'file' | 'audio';
      caption: string;
      viewOnce?: boolean;
    }[] = [];

    for (const file of files.slice(0, 8)) {
      if (file.size > maxAttachmentMb * 1024 * 1024) {
        setUploadError(`"${file.name}" exceeds the ${maxAttachmentMb} MB encrypted file limit.`);
        continue;
      }
      const isImage = file.type.startsWith('image/');
      const isAudio = file.type.startsWith('audio/');
      const previewUrl = isImage
        ? await compressImageIfNeeded(file)
        : await readFileAsDataUrl(file);
      prepared.push({
        id: `${file.name}-${Date.now()}-${Math.random()}`,
        file,
        previewUrl,
        kind: isImage ? 'image' : isAudio ? 'audio' : 'file',
        caption: prepared.length === 0 ? text.trim() : '',
        viewOnce: false,
      });
    }

    if (prepared.length > 0) {
      setPendingAttachments((prev) => [...prev, ...prepared]);
      setActiveAttachmentIdx(0);
    }
  };

  const handleSendPendingAttachments = async () => {
    if (pendingAttachments.length === 0 || !roomKey || sending) return;
    setSending(true);
    setUploadError('');
    const queue = [...pendingAttachments];
    setPendingAttachments([]);
    setActiveAttachmentIdx(0);
    setText('');
    clearChatDraft(chatId);
    const replyTarget = replyTo;
    setReplyTo(null);
    try {
      for (let i = 0; i < queue.length; i++) {
        const item = queue[i];
        setUploadStatusText(
          queue.length > 1
            ? `Encrypting & sending ${i + 1} of ${queue.length}...`
            : `Encrypting & sending ${item.file.name}...`,
        );
        await sendEncryptedMessage({
          chatId,
          senderId: currentUser.uid,
          senderName: currentUser.displayName,
          kind: item.kind,
          payload: {
            text: item.caption.trim(),
            fileName: item.file.name,
            fileMime: item.file.type || 'application/octet-stream',
            fileSize: item.file.size,
            dataUrl: item.previewUrl,
          },
          roomKey,
          memberUids,
          disappearingSeconds,
          replyTo: i === 0 ? replyTarget : null,
          viewOnce: item.kind === 'image' ? Boolean(item.viewOnce) : false,
          maxChunks: maxAttachmentChunks,
        });
      }
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Unable to encrypt and send file.');
    } finally {
      setUploadStatusText('');
      setSending(false);
    }
  };

  const handleFileSelected = async (e: ChangeEvent<HTMLInputElement>) => {
    const fileList = Array.from(e.target.files || []);
    e.target.value = '';
    if (fileList.length > 0) await prepareAttachmentsPreview(fileList);
  };

  const handleCaptureCameraPhoto = async () => {
    const video = cameraVideoRef.current;
    if (!video || !video.videoWidth) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/jpeg', 0.88),
    );
    if (!blob) return;
    const file = new File([blob], `camera-${Date.now()}.jpg`, { type: 'image/jpeg' });
    setShowCameraModal(false);
    await prepareAttachmentsPreview([file]);
  };

  const handleSendLocation = async () => {
    const lat = Number(locLat.trim());
    const lng = Number(locLng.trim());
    if (
      !roomKey ||
      sending ||
      !canPost ||
      Number.isNaN(lat) ||
      Number.isNaN(lng) ||
      lat < -90 ||
      lat > 90 ||
      lng < -180 ||
      lng > 180
    ) {
      setLocError('Please enter valid latitude (-90 to 90) and longitude (-180 to 180).');
      return;
    }

    setSending(true);
    setShowLocationModal(false);
    setUploadStatusText('Encrypting location...');
    const cleanLabel = locLabel.trim().slice(0, 80) || 'Shared Location';
    const replyTarget = replyTo;
    setReplyTo(null);
    try {
      await sendEncryptedMessage({
        chatId,
        senderId: currentUser.uid,
        senderName: currentUser.displayName,
        kind: 'location',
        payload: {
          text: cleanLabel,
          locationLat: Number(lat.toFixed(6)),
          locationLng: Number(lng.toFixed(6)),
          locationLabel: cleanLabel,
          locationAccuracyM: locAccuracyM,
        },
        roomKey,
        memberUids,
        disappearingSeconds,
        replyTo: replyTarget,
      });
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Failed to send location.');
    } finally {
      setUploadStatusText('');
      setSending(false);
    }
  };

  const handleSendPaymentRequest = async () => {
    if (!roomKey || sending || !canPost) return;
    const amt = Number(payAmount);
    if (!payTitle.trim()) {
      setPayError('Please enter a title for the payment or booking.');
      return;
    }
    if (!Number.isFinite(amt) || amt < 0.5 || amt > 50000) {
      setPayError('Amount must be between $0.50 and $50,000 USD.');
      return;
    }
    const cleanUrl = payUrl.trim() ? sanitizeSafePaymentUrl(payUrl) : '';
    if (payUrl.trim() && !cleanUrl) {
      setPayError('Payment URL must start with https://, http://, or upi://');
      return;
    }

    const otherMembers = members.filter((m) => m.uid !== currentUser.uid);
    const chosenBuyer =
      (!isGroup && otherMembers[0]) ||
      otherMembers.find((m) => m.uid === payRecipientUid) ||
      otherMembers[0];
    const buyerUid = chosenBuyer?.uid || currentUser.uid;
    const buyerName = chosenBuyer?.displayName || currentUser.displayName;

    setPayError('');
    setSending(true);
    setShowPaymentModal(false);
    setUploadStatusText('Creating encrypted payment request...');
    const replyTarget = replyTo;
    setReplyTo(null);
    try {
      const { order } = await createOrderAndMaybeCheckout({
        buyerUid,
        buyerName,
        sellerUid: currentUser.uid,
        sellerName: currentUser.displayName,
        itemType: 'chat_payment',
        itemId: chatId,
        itemTitle: payTitle.trim(),
        billingCycle: 'one_time',
        amountUsd: amt,
        feePct: monetizationConfig.transactionFeePct,
        paymentMethod: stripeConfigured ? 'stripe' : myEntitlement?.payoutUpi ? 'upi' : 'manual',
        chatId,
      });

      await sendEncryptedMessage({
        chatId,
        senderId: currentUser.uid,
        senderName: currentUser.displayName,
        kind: 'payment',
        payload: {
          text: `${payTitle.trim()} ($${amt.toFixed(2)})`,
          paymentOrderId: order.orderId,
          paymentTitle: payTitle.trim().slice(0, 100),
          paymentAmountUsd: Number(amt.toFixed(2)),
          paymentCurrency: 'USD',
          paymentKind: payKind,
          paymentUrl: cleanUrl || undefined,
          paymentNote: payNote.trim().slice(0, 240) || undefined,
        },
        roomKey,
        memberUids,
        disappearingSeconds,
        replyTo: replyTarget,
      });
      setPayTitle('');
      setPayUrl('');
      setPayNote('');
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Unable to send payment request.');
    } finally {
      setUploadStatusText('');
      setSending(false);
    }
  };

  const handleShareContact = async (contact: DirectoryUser) => {
    if (!roomKey || sending) return;
    setShowContactPicker(false);
    setSending(true);
    setUploadStatusText(`Encrypting contact card...`);
    try {
      await sendEncryptedMessage({
        chatId,
        senderId: currentUser.uid,
        senderName: currentUser.displayName,
        kind: 'contact',
        payload: {
          text: `${contact.displayName} (@${contact.handle})`,
          contactUid: contact.uid,
          contactName: contact.displayName,
          contactHandle: contact.handle,
          contactAbout: contact.about || 'Available',
          contactAvatar: contact.avatarUrl || '',
          contactFingerprint: contact.keyFingerprint,
        },
        roomKey,
        memberUids,
        disappearingSeconds,
        replyTo,
      });
      setReplyTo(null);
    } finally {
      setUploadStatusText('');
      setSending(false);
    }
  };

  const handleSendEvent = async () => {
    const cleanTitle = eventTitle.trim().slice(0, 120);
    const startsAtMs = eventDateTime ? new Date(eventDateTime).getTime() : 0;
    if (!cleanTitle || !startsAtMs || Number.isNaN(startsAtMs) || !roomKey || sending || !canPost) {
      return;
    }

    setSending(true);
    setUploadError('');
    setShowEventModal(false);
    const cleanLocation = eventLocation.trim().slice(0, 140);
    const cleanNotes = eventNotes.trim().slice(0, 300);
    const hasCall = eventHasCall;
    setEventTitle('');
    setEventLocation('');
    setEventNotes('');
    setEventHasCall(false);

    const replyTarget = replyTo;
    setReplyTo(null);
    try {
      await sendEncryptedMessage({
        chatId,
        senderId: currentUser.uid,
        senderName: currentUser.displayName,
        kind: 'event',
        payload: {
          text: cleanTitle,
          eventTitle: cleanTitle,
          eventStartsAtMs: startsAtMs,
          ...(cleanLocation ? { eventLocation: cleanLocation } : {}),
          ...(cleanNotes ? { eventNotes: cleanNotes } : {}),
          eventHasCall: hasCall,
        },
        roomKey,
        memberUids,
        disappearingSeconds,
        replyTo: replyTarget,
      });
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Failed to send encrypted event.');
    } finally {
      setSending(false);
    }
  };

  const handleDownloadEventIcs = (msg: DecryptedMessage) => {
    const title = msg.payload.eventTitle || msg.payload.text || 'CipherLine Event';
    const startsAtMs = msg.payload.eventStartsAtMs || Date.now();
    const endsAtMs = startsAtMs + 60 * 60 * 1000;
    const toIcsDate = (ms: number) =>
      new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
    const esc = (s: string) =>
      s.replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/,/g, '\\,').replace(/;/g, '\\;');
    const ics = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//CipherLine//Encrypted Event//EN',
      'BEGIN:VEVENT',
      `UID:${msg.messageId}@cipherline.app`,
      `DTSTAMP:${toIcsDate(Date.now())}`,
      `DTSTART:${toIcsDate(startsAtMs)}`,
      `DTEND:${toIcsDate(endsAtMs)}`,
      `SUMMARY:${esc(title)}`,
      ...(msg.payload.eventLocation ? [`LOCATION:${esc(msg.payload.eventLocation)}`] : []),
      ...(msg.payload.eventNotes ? [`DESCRIPTION:${esc(msg.payload.eventNotes)}`] : []),
      'END:VEVENT',
      'END:VCALENDAR',
    ].join('\r\n');
    const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${title.replace(/[^a-z0-9_-]+/gi, '_') || 'event'}.ics`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handlePaste = async (e: ClipboardEvent<HTMLTextAreaElement>) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    const pastedFiles: File[] = [];
    for (const item of Array.from(items)) {
      if (item.kind === 'file' && item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) pastedFiles.push(file);
      }
    }
    if (pastedFiles.length > 0) {
      e.preventDefault();
      await prepareAttachmentsPreview(pastedFiles);
    }
  };

  const handleDrop = async (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDraggingOver(false);
    const dropped = Array.from(e.dataTransfer.files || []);
    if (dropped.length > 0) await prepareAttachmentsPreview(dropped);
  };

  const startVoiceRecording = async () => {
    if (!canPost) return;
    if (!allowVoiceNotes) {
      setUploadError('Voice messages are currently paused by an administrator.');
      return;
    }
    setUploadError('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      const recorder = new MediaRecorder(stream);
      recordChunksRef.current = [];
      recordElapsedMsRef.current = 0;
      recordSegmentStartRef.current = Date.now();
      discardRecordingRef.current = false;
      setVoiceViewOnce(false);
      voiceViewOnceRef.current = false;
      setRecordSeconds(0);
      setIsRecordingPaused(false);
      setPreviewAudioUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });
      setIsPreviewPlaying(false);

      // Live audio amplitude meter for real-time waveform bars
      try {
        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        const ctx = new AudioCtx();
        const src = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 64;
        src.connect(analyser);
        audioCtxRef.current = ctx;
        const buf = new Uint8Array(analyser.frequencyBinCount);
        levelIntervalRef.current = window.setInterval(() => {
          if (mediaRecorderRef.current?.state === 'paused') return;
          analyser.getByteFrequencyData(buf);
          const avg = buf.reduce((s, v) => s + v, 0) / Math.max(1, buf.length);
          const normalized = Math.min(1, Math.max(0.14, avg / 95));
          setRecordLevels((prev) => [...prev.slice(1), normalized]);
        }, 90);
      } catch {
        // Fallback if AudioContext unavailable
      }

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) recordChunksRef.current.push(ev.data);
      };

      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        if (levelIntervalRef.current) {
          clearInterval(levelIntervalRef.current);
          levelIntervalRef.current = null;
        }
        if (audioCtxRef.current) {
          audioCtxRef.current.close().catch(() => {});
          audioCtxRef.current = null;
        }
        if (discardRecordingRef.current) return;
        const totalMs =
          recordElapsedMsRef.current +
          (recorder.state === 'paused' ? 0 : Date.now() - recordSegmentStartRef.current);
        if (recordChunksRef.current.length === 0 || !roomKey || totalMs < 400) return;

        const isViewOnceAudio = voiceViewOnceRef.current;
        const blob = new Blob(recordChunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        const reader = new FileReader();
        reader.onload = async () => {
          const dataUrl = String(reader.result);
          setSending(true);
          try {
            await sendEncryptedMessage({
              chatId,
              senderId: currentUser.uid,
              senderName: currentUser.displayName,
              kind: 'audio',
              payload: {
                text: '',
                fileName: `voice-note-${Date.now()}.webm`,
                fileMime: blob.type,
                fileSize: blob.size,
                dataUrl,
                audioDurationMs: totalMs,
              },
              roomKey,
              memberUids,
              disappearingSeconds,
              replyTo,
              viewOnce: isViewOnceAudio,
            });
            setReplyTo(null);
          } catch (err) {
            setUploadError(err instanceof Error ? err.message : 'Failed to send voice note.');
          } finally {
            setSending(false);
            setVoiceViewOnce(false);
            voiceViewOnceRef.current = false;
          }
        };
        reader.readAsDataURL(blob);
      };

      mediaRecorderRef.current = recorder;
      recorder.start(250);
      setIsRecording(true);
    } catch {
      setUploadError('Microphone permission is required to record voice messages.');
    }
  };

  const togglePauseRecording = () => {
    const rec = mediaRecorderRef.current;
    if (!rec) return;
    if (rec.state === 'recording') {
      recordElapsedMsRef.current += Date.now() - recordSegmentStartRef.current;
      try {
        rec.requestData();
      } catch {
        // ignore
      }
      rec.pause();
      setIsRecordingPaused(true);
      window.setTimeout(() => {
        if (recordChunksRef.current.length > 0) {
          const blob = new Blob(recordChunksRef.current, { type: rec.mimeType || 'audio/webm' });
          const nextUrl = URL.createObjectURL(blob);
          setPreviewAudioUrl((prev) => {
            if (prev) URL.revokeObjectURL(prev);
            return nextUrl;
          });
        }
      }, 80);
    } else if (rec.state === 'paused') {
      if (previewAudioRef.current) {
        previewAudioRef.current.pause();
      }
      setIsPreviewPlaying(false);
      setPreviewAudioUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });
      recordSegmentStartRef.current = Date.now();
      rec.resume();
      setIsRecordingPaused(false);
    }
  };

  const togglePreviewPlayback = async () => {
    const audio = previewAudioRef.current;
    if (!audio || !previewAudioUrl) return;
    if (isPreviewPlaying) {
      audio.pause();
      setIsPreviewPlaying(false);
    } else {
      try {
        audio.currentTime = 0;
        await audio.play();
        setIsPreviewPlaying(true);
      } catch {
        setIsPreviewPlaying(false);
      }
    }
  };

  const finishVoiceRecording = (discard: boolean) => {
    discardRecordingRef.current = discard;
    if (previewAudioRef.current) {
      previewAudioRef.current.pause();
    }
    setIsPreviewPlaying(false);
    setPreviewAudioUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
    const rec = mediaRecorderRef.current;
    if (rec && rec.state !== 'inactive') {
      if (rec.state !== 'paused') {
        recordElapsedMsRef.current += Date.now() - recordSegmentStartRef.current;
      }
      rec.stop();
    }
    setIsRecording(false);
    setIsRecordingPaused(false);
  };

  const resolveAttachmentUrl = async (msg: DecryptedMessage): Promise<string | null> => {
    if (msg.payload.dataUrl) return msg.payload.dataUrl;
    if (resolvedAttachments[msg.messageId]) return resolvedAttachments[msg.messageId];
    if (msg.chunkCount > 0 && roomKey) {
      setLoadingAttachmentId(msg.messageId);
      try {
        const url = await loadChunkedAttachmentDataUrl(chatId, msg.messageId, roomKey);
        setResolvedAttachments((prev) => ({ ...prev, [msg.messageId]: url }));
        return url;
      } finally {
        setLoadingAttachmentId(null);
      }
    }
    return null;
  };

  const handleDownloadFile = async (msg: DecryptedMessage) => {
    const url = await resolveAttachmentUrl(msg);
    if (!url) return;
    const link = document.createElement('a');
    link.href = url;
    link.download = msg.payload.fileName || 'encrypted-file';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleSetTimer = async (seconds: number) => {
    setShowTimerMenu(false);
    setShowOverflowMenu(false);
    if (!roomKey) return;
    await updateChatDisappearingTimer(
      chatId,
      seconds,
      memberUids,
      roomKey,
      currentUser.uid,
      currentUser.displayName,
    );
  };

  const handleCopyMessage = async (msg: DecryptedMessage) => {
    const copyContent =
      msg.kind === 'location' && msg.payload.locationLat !== undefined && msg.payload.locationLng !== undefined
        ? `${msg.payload.locationLabel || 'Shared Location'} (${msg.payload.locationLat}, ${msg.payload.locationLng}) https://www.google.com/maps?q=${msg.payload.locationLat},${msg.payload.locationLng}`
        : msg.payload.text;
    if (!copyContent) return;
    try {
      await navigator.clipboard.writeText(copyContent);
      setCopiedMsgId(msg.messageId);
      setTimeout(() => setCopiedMsgId(null), 1600);
    } catch {
      // ignore
    }
  };

  const handleOpenViewOnce = async (msg: DecryptedMessage) => {
    const src = await resolveAttachmentUrl(msg);
    if (!src) return;
    setViewOnceLightbox({
      messageId: msg.messageId,
      src,
      name: msg.payload.fileName || 'View-once photo',
      caption: msg.payload.text,
    });
    await markViewOnceMessageOpened(
      chatId,
      msg.messageId,
      currentUser.uid,
      msg.viewOnceOpenedBy || [],
    );
  };

  const closeViewOnceLightbox = () => {
    if (viewOnceLightbox) {
      const closedId = viewOnceLightbox.messageId;
      setResolvedAttachments((prev) => {
        if (!prev[closedId]) return prev;
        const copy = { ...prev };
        delete copy[closedId];
        return copy;
      });
    }
    setViewOnceLightbox(null);
  };

  const handleExportChat = () => {
    setShowOverflowMenu(false);
    const lines = visibleMessages.map((m) => {
      const ts = new Date(m.createdAtMs).toLocaleString();
      const body = m.isDeleted
        ? '[Deleted]'
        : m.viewOnce
          ? '[View-once photo]'
          : m.kind === 'location'
            ? `[Location: ${m.payload.locationLabel || ''} (${m.payload.locationLat}, ${m.payload.locationLng})]`
            : m.kind === 'contact'
              ? `[Contact: ${m.payload.contactName || 'Contact'} (@${m.payload.contactHandle || ''})]`
              : m.kind === 'event'
                ? `[Event: ${m.payload.eventTitle || 'Event'} · ${m.payload.eventStartsAtMs ? new Date(m.payload.eventStartsAtMs).toLocaleString() : ''}]`
                : m.kind === 'payment'
                  ? `[Payment Request: ${m.payload.paymentTitle || 'Payment'} ($${Number(m.payload.paymentAmountUsd || 0).toFixed(2)})]`
                  : m.kind === 'sticker'
                    ? `[Sticker: ${m.payload.stickerLabel || m.payload.text}]`
                    : m.payload.text ||
                      (m.payload.fileName ? `[Attachment: ${m.payload.fileName}]` : `[${m.kind}]`);
      return `[${ts}] ${m.senderName}: ${body}`;
    });
    const blob = new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${chatTitle.replace(/[^a-z0-9_-]+/gi, '_')}_chat.txt`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const applyWallpaperChoice = (nextId: WallpaperId, customImgUrl?: string) => {
    setWallpaper(nextId);
    if (customImgUrl !== undefined) {
      setCustomWallpaperUrl(customImgUrl);
    }
    try {
      if (wallpaperScope === 'chat') {
        localStorage.setItem(`cipherline_wallpaper_chat_${chatId}`, nextId);
        if (nextId === 'custom' && customImgUrl) {
          localStorage.setItem(`cipherline_wallpaper_img_${chatId}`, customImgUrl);
        }
        setHasWallpaperOverride(true);
      } else {
        localStorage.setItem('cipherline_wallpaper', nextId);
        if (nextId === 'custom' && customImgUrl) {
          localStorage.setItem('cipherline_wallpaper_img_default', customImgUrl);
        }
      }
    } catch {
      // ignore localStorage quota overflow
    }
    setShowWallpaperPicker(false);
  };

  const resetChatWallpaperOverride = () => {
    localStorage.removeItem(`cipherline_wallpaper_chat_${chatId}`);
    localStorage.removeItem(`cipherline_wallpaper_img_${chatId}`);
    const wp = loadChatWallpaper(chatId);
    setWallpaper(wp.id);
    setCustomWallpaperUrl(wp.customUrl);
    setHasWallpaperOverride(false);
    setShowWallpaperPicker(false);
  };

  const handleWallpaperPhotoPick = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const compressed = await compressImageIfNeeded(file);
    applyWallpaperChoice('custom', compressed);
  };

  const toggleSelectMsg = (messageId: string) => {
    setSelectedMsgIds((prev) =>
      prev.includes(messageId) ? prev.filter((id) => id !== messageId) : [...prev, messageId],
    );
  };

  const handleBatchStar = async () => {
    for (const id of selectedMsgIds) {
      const msg = visibleMessages.find((m) => m.messageId === id);
      if (msg && !msg.isDeleted) {
        await toggleStarMessage(currentUser.uid, msg, chatTitle, Boolean(starredIds[id]));
      }
    }
    setSelectMode(false);
    setSelectedMsgIds([]);
  };

  const handleBatchCopy = async () => {
    const selected = visibleMessages
      .filter((m) => selectedMsgIds.includes(m.messageId) && m.payload.text)
      .map((m) => `${m.senderName}: ${m.payload.text}`);
    if (selected.length > 0) {
      await navigator.clipboard.writeText(selected.join('\n'));
    }
    setSelectMode(false);
    setSelectedMsgIds([]);
  };

  const handleDeleteForMe = (msgsToDelete: DecryptedMessage[]) => {
    const next = new Set(deletedForMeIds);
    msgsToDelete.forEach((m) => next.add(m.messageId));
    setDeletedForMeIds(next);
    persistDeletedForMeSet(currentUser.uid, chatId, next);
    setDeleteDialogMsgs(null);
    setSelectMode(false);
    setSelectedMsgIds([]);
  };

  const handleDeleteForEveryone = async (msgsToDelete: DecryptedMessage[]) => {
    if (!roomKey) return;
    setDeletingDialog(true);
    try {
      for (const msg of msgsToDelete) {
        if (msg.senderId === currentUser.uid && !msg.isDeleted) {
          await softDeleteMessage(chatId, msg.messageId, roomKey);
        }
      }
      setDeleteDialogMsgs(null);
      setSelectMode(false);
      setSelectedMsgIds([]);
    } finally {
      setDeletingDialog(false);
    }
  };

  const handleOpenViewOnceAudio = async (msg: DecryptedMessage): Promise<string | null> => {
    const src = await resolveAttachmentUrl(msg);
    if (!src) return null;
    setResolvedAttachments((prev) => ({ ...prev, [msg.messageId]: src }));
    await markViewOnceMessageOpened(
      chatId,
      msg.messageId,
      currentUser.uid,
      msg.viewOnceOpenedBy || [],
    );
    return src;
  };

  const handleBatchDelete = () => {
    const selected = visibleMessages.filter((m) => selectedMsgIds.includes(m.messageId));
    if (selected.length > 0) {
      setDeleteDialogMsgs(selected);
    }
  };

  const activeWallpaper =
    wallpaper === 'custom'
      ? {
          id: 'custom' as const,
          label: 'Custom Photo',
          bgClass: 'cl-canvas',
          showImage: false,
          showWeave: false,
          showDoodle: false,
        }
      : WALLPAPER_OPTIONS.find((w) => w.id === wallpaper) || WALLPAPER_OPTIONS[0];

  const subtitleText =
    activeTyping.length > 0
      ? `${activeTyping.map((t) => t.displayName).join(', ')} typing...`
      : isGroup
        ? `${members.length} participants · ${members
            .slice(0, 4)
            .map((m) => m.displayName.split(' ')[0])
            .join(', ')}`
        : peerUid === currentUser.uid
          ? 'Message yourself · Encrypted vault'
          : isPeerOnline
            ? 'online'
            : formatLastSeen(peerLastSeenMs);

  return (
    <div
      className={`flex flex-col h-full relative overflow-hidden ${activeWallpaper.bgClass}`}
      onDragOver={(e) => {
        e.preventDefault();
        if (canPost) setIsDraggingOver(true);
      }}
      onDragLeave={() => setIsDraggingOver(false)}
      onDrop={handleDrop}
    >
      {/* Drag overlay */}
      {isDraggingOver && (
        <div className="absolute inset-0 z-40 bg-emerald-950/75 backdrop-blur-sm border-2 border-dashed border-emerald-400 flex flex-col items-center justify-center gap-2 pointer-events-none">
          <Paperclip className="w-8 h-8 text-emerald-300" />
          <p className="text-base font-semibold text-white">Drop file to preview, encrypt &amp; send</p>
        </div>
      )}

      {/* Top Bar */}
      <header className="min-h-[64px] pt-[env(safe-area-inset-top)] px-3 sm:px-5 cl-surface-glass border-b cl-border flex items-center justify-between gap-2 shrink-0 z-20">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={onBackMobile}
            aria-label="Back to chats"
            className="md:hidden min-h-[44px] min-w-[44px] -ml-1.5 flex items-center justify-center rounded-xl cl-text hover:bg-black/5 dark:hover:bg-white/[0.06]"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>

          <button
            type="button"
            onClick={onToggleInfoDrawer}
            className="flex items-center gap-3 min-w-0 text-left hover:opacity-90 transition-opacity"
          >
            <Avatar
              src={inboxItem?.avatarUrl || chatMeta?.avatarUrl}
              name={chatTitle}
              size="md"
              isGroup={isGroup}
              isOnline={isPeerOnline}
            />
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <h2 className="font-display text-sm sm:text-base font-bold cl-text truncate">
                  {chatTitle}
                </h2>
                {!isGroup && peerEntitlement?.verifiedBusiness && (
                  <span
                    title="Verified Business Account"
                    className="inline-flex items-center gap-0.5 text-sky-500 shrink-0"
                  >
                    <BadgeCheck className="w-4 h-4" />
                  </span>
                )}
                {!isGroup && peerEntitlement && peerEntitlement.planTier !== 'free' && (
                  <span
                    title={`CipherLine ${peerEntitlement.planTier.toUpperCase()}`}
                    className="inline-flex items-center text-amber-500 shrink-0"
                  >
                    <Crown className="w-3.5 h-3.5" />
                  </span>
                )}
                <ShieldCheck className="w-3.5 h-3.5 cl-accent-text shrink-0" />
                {inboxItem?.isMuted && <BellOff className="w-3 h-3 cl-text-subtle shrink-0" />}
              </div>
              <p
                className={`text-xs truncate ${
                  activeTyping.length > 0 || isPeerOnline ? 'cl-accent-text font-medium' : 'cl-text-muted'
                }`}
              >
                {subtitleText}
                {disappearingSeconds > 0 ? ` · Timer ${formatTimerLabel(disappearingSeconds)}` : ''}
              </p>
            </div>
          </button>
        </div>

        {/* Actions */}
        <div className="flex items-center gap-1 shrink-0 relative">
          {peerUid !== currentUser.uid && !isBlockedPeer && (
            <>
              <button
                type="button"
                onClick={() => onStartCall('voice')}
                title={allowVoiceCalls ? 'Voice call' : 'Voice calls paused by admin'}
                aria-label="Voice call"
                className={`min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl transition-colors ${
                  allowVoiceCalls
                    ? 'cl-text-muted hover:cl-text hover:bg-black/5 dark:hover:bg-white/[0.06]'
                    : 'cl-text-subtle opacity-45'
                }`}
              >
                <Phone className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => onStartCall('video')}
                title={allowVideoCalls ? 'Video call' : 'Video calls paused by admin'}
                aria-label="Video call"
                className={`min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl transition-colors ${
                  allowVideoCalls
                    ? 'cl-text-muted hover:cl-text hover:bg-black/5 dark:hover:bg-white/[0.06]'
                    : 'cl-text-subtle opacity-45'
                }`}
              >
                <Video className="w-4 h-4" />
              </button>
            </>
          )}

          {!isGroup &&
            peerEntitlement &&
            (peerEntitlement.verifiedBusiness ||
              Boolean(peerEntitlement.businessName) ||
              (peerEntitlement.businessCatalogItems?.length ?? 0) > 0 ||
              peerEntitlement.bookingRateUsd > 0) && (
              <button
                type="button"
                onClick={onToggleInfoDrawer}
                title="View Business Storefront & Catalog"
                aria-label="View Business Storefront & Catalog"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl cl-text-muted hover:cl-accent-text hover:bg-black/5 dark:hover:bg-white/[0.06] transition-colors"
              >
                <Store className="w-4 h-4" />
              </button>
            )}

          <button
            type="button"
            onClick={() => {
              setShowSearchBar((v) => !v);
              setShowOverflowMenu(false);
            }}
            title="Search in chat"
            aria-label="Search in chat"
            className={`min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl transition-colors ${
              showSearchBar
                ? 'cl-accent-soft'
                : 'cl-text-muted hover:cl-text hover:bg-black/5 dark:hover:bg-white/[0.06]'
            }`}
          >
            <Search className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => {
              setShowOverflowMenu((v) => !v);
              setShowTimerMenu(false);
              setShowWallpaperPicker(false);
            }}
            title="Chat menu"
            aria-label="Chat menu"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl cl-text-muted hover:cl-text hover:bg-black/5 dark:hover:bg-white/[0.06] transition-colors"
          >
            <MoreVertical className="w-4 h-4" />
          </button>

          {/* Overflow Menu */}
          {showOverflowMenu && (
            <div className="absolute right-0 top-12 w-56 cl-surface border cl-border rounded-xl p-1.5 shadow-2xl z-30 space-y-0.5">
              <button
                type="button"
                onClick={() => {
                  setShowOverflowMenu(false);
                  onToggleInfoDrawer();
                }}
                className="w-full min-h-[38px] px-3 rounded-lg flex items-center gap-2.5 text-xs cl-text hover:bg-black/5 dark:hover:bg-white/[0.06]"
              >
                <Info className="w-3.5 h-3.5 cl-accent-text" />
                <span>{isGroup ? 'Group info' : 'Contact info'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowOverflowMenu(false);
                  setSelectMode((v) => !v);
                  setSelectedMsgIds([]);
                }}
                className="w-full min-h-[38px] px-3 rounded-lg flex items-center gap-2.5 text-xs cl-text hover:bg-black/5 dark:hover:bg-white/[0.06]"
              >
                <CheckSquare className="w-3.5 h-3.5 cl-accent-text" />
                <span>{selectMode ? 'Cancel selection' : 'Select messages'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowOverflowMenu(false);
                  setShowTimerMenu((v) => !v);
                }}
                className="w-full min-h-[38px] px-3 rounded-lg flex items-center justify-between text-xs cl-text hover:bg-black/5 dark:hover:bg-white/[0.06]"
              >
                <span className="flex items-center gap-2.5">
                  <Timer className="w-3.5 h-3.5 cl-accent-text" />
                  <span>Disappearing messages</span>
                </span>
                <span className="text-[11px] font-mono cl-text-muted">
                  {formatTimerLabel(disappearingSeconds)}
                </span>
              </button>
              {inboxItem && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setShowOverflowMenu(false);
                      toggleMuteInbox(currentUser.uid, chatId, !inboxItem.isMuted);
                    }}
                    className="w-full min-h-[38px] px-3 rounded-lg flex items-center gap-2.5 text-xs cl-text hover:bg-black/5 dark:hover:bg-white/[0.06]"
                  >
                    {inboxItem.isMuted ? (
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
                      setShowOverflowMenu(false);
                      togglePinInbox(currentUser.uid, chatId, !inboxItem.isPinned);
                    }}
                    className="w-full min-h-[38px] px-3 rounded-lg flex items-center gap-2.5 text-xs cl-text hover:bg-black/5 dark:hover:bg-white/[0.06]"
                  >
                    {inboxItem.isPinned ? (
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
                    onClick={async () => {
                      setShowOverflowMenu(false);
                      await markInboxUnread(currentUser.uid, chatId);
                      onBackMobile();
                    }}
                    className="w-full min-h-[38px] px-3 rounded-lg flex items-center gap-2.5 text-xs cl-text hover:bg-black/5 dark:hover:bg-white/[0.06]"
                  >
                    <MailOpen className="w-3.5 h-3.5 cl-accent-text" />
                    <span>Mark as unread</span>
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      setShowOverflowMenu(false);
                      await toggleArchiveInbox(currentUser.uid, chatId, !inboxItem.isArchived);
                      if (!inboxItem.isArchived) onBackMobile();
                    }}
                    className="w-full min-h-[38px] px-3 rounded-lg flex items-center gap-2.5 text-xs cl-text hover:bg-black/5 dark:hover:bg-white/[0.06]"
                  >
                    {inboxItem.isArchived ? (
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
                </>
              )}
              <button
                type="button"
                onClick={() => {
                  setShowOverflowMenu(false);
                  setShowWallpaperPicker(true);
                }}
                className="w-full min-h-[38px] px-3 rounded-lg flex items-center gap-2.5 text-xs cl-text hover:bg-black/5 dark:hover:bg-white/[0.06]"
              >
                <Palette className="w-3.5 h-3.5 cl-accent-text" />
                <span>Chat wallpaper</span>
              </button>
              <button
                type="button"
                onClick={handleExportChat}
                className="w-full min-h-[38px] px-3 rounded-lg flex items-center gap-2.5 text-xs cl-text hover:bg-black/5 dark:hover:bg-white/[0.06]"
              >
                <Download className="w-3.5 h-3.5 cl-accent-text" />
                <span>Export chat (.txt)</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowOverflowMenu(false);
                  setShowClearConfirm(true);
                }}
                className="w-full min-h-[38px] px-3 rounded-lg flex items-center gap-2.5 text-xs text-rose-600 dark:text-rose-300 hover:bg-rose-500/10"
              >
                <Eraser className="w-3.5 h-3.5 shrink-0" />
                <span>Clear chat</span>
              </button>
              {!isGroup && peerUid && peerUid !== currentUser.uid && (
                <button
                  type="button"
                  onClick={async () => {
                    setShowOverflowMenu(false);
                    if (isBlockedPeer) {
                      await unblockUser(currentUser.uid, peerUid);
                    } else {
                      await blockUser(currentUser.uid, {
                        uid: peerUid,
                        displayName: chatTitle,
                        avatarUrl: inboxItem?.avatarUrl || '',
                      });
                    }
                  }}
                  className={`w-full min-h-[38px] px-3 rounded-lg flex items-center gap-2.5 text-xs ${
                    isBlockedPeer
                      ? 'cl-accent-text hover:bg-black/5 dark:hover:bg-white/[0.06]'
                      : 'text-rose-600 dark:text-rose-300 hover:bg-rose-500/10'
                  }`}
                >
                  <Ban className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">
                    {isBlockedPeer ? `Unblock ${chatTitle}` : `Block ${chatTitle}`}
                  </span>
                </button>
              )}
            </div>
          )}

          {/* Disappearing Timer Popover */}
          {showTimerMenu && (
            <div className="absolute right-0 top-12 w-52 cl-surface border cl-border rounded-xl p-1.5 shadow-2xl z-30">
              <p className="px-2.5 py-1.5 text-[11px] font-medium cl-text-muted">
                Disappearing Messages
              </p>
              {TIMER_PRESETS.map((preset) => (
                <button
                  key={preset.seconds}
                  type="button"
                  onClick={() => handleSetTimer(preset.seconds)}
                  className="w-full min-h-[38px] px-2.5 py-1.5 rounded-lg flex items-center justify-between text-xs cl-text hover:bg-black/5 dark:hover:bg-white/[0.06]"
                >
                  <span>
                    {preset.label === 'Off' ? 'Turn off timer' : `Expire after ${preset.label}`}
                  </span>
                  {disappearingSeconds === preset.seconds && (
                    <Check className="w-3.5 h-3.5 cl-accent-text" />
                  )}
                </button>
              ))}
            </div>
          )}

          {/* Per-Chat & Global Wallpaper Picker Popover */}
          <input
            ref={wallpaperInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={handleWallpaperPhotoPick}
          />
          {showWallpaperPicker && (
            <div className="absolute right-0 top-12 w-64 cl-surface border cl-border rounded-2xl p-3 shadow-2xl z-30 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold cl-text">Chat Wallpaper</span>
                <button
                  type="button"
                  onClick={() => setShowWallpaperPicker(false)}
                  className="cl-text-muted hover:cl-text"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="grid grid-cols-2 gap-1 p-1 cl-surface-2 rounded-xl border cl-border">
                <button
                  type="button"
                  onClick={() => setWallpaperScope('chat')}
                  className={`min-h-[28px] rounded-lg text-[11px] font-medium transition-colors ${
                    wallpaperScope === 'chat' ? 'cl-surface cl-text shadow-xs' : 'cl-text-muted'
                  }`}
                >
                  This chat
                </button>
                <button
                  type="button"
                  onClick={() => setWallpaperScope('all')}
                  className={`min-h-[28px] rounded-lg text-[11px] font-medium transition-colors ${
                    wallpaperScope === 'all' ? 'cl-surface cl-text shadow-xs' : 'cl-text-muted'
                  }`}
                >
                  All chats
                </button>
              </div>

              <div className="space-y-0.5 max-h-60 overflow-y-auto">
                {WALLPAPER_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => applyWallpaperChoice(opt.id)}
                    className="w-full min-h-[36px] px-2.5 rounded-lg flex items-center justify-between text-xs cl-text hover:bg-black/5 dark:hover:bg-white/[0.06]"
                  >
                    <span className="flex items-center gap-2">
                      <span
                        className="w-3.5 h-3.5 rounded-full border cl-border shrink-0"
                        style={{ backgroundColor: opt.swatch }}
                      />
                      <span>{opt.label}</span>
                    </span>
                    {wallpaper === opt.id && <Check className="w-3.5 h-3.5 cl-accent-text" />}
                  </button>
                ))}
              </div>

              <div className="pt-1.5 border-t cl-border space-y-1.5">
                <button
                  type="button"
                  onClick={() => wallpaperInputRef.current?.click()}
                  className="w-full min-h-[36px] px-2.5 rounded-xl cl-accent-soft border border-[var(--cl-accent)]/35 text-xs font-semibold flex items-center justify-center gap-2"
                >
                  <ImageIcon className="w-3.5 h-3.5" />
                  <span>Upload custom photo</span>
                </button>
                {hasWallpaperOverride && (
                  <button
                    type="button"
                    onClick={resetChatWallpaperOverride}
                    className="w-full min-h-[32px] px-2.5 rounded-lg text-[11px] font-medium cl-text-muted hover:cl-text hover:bg-black/5 dark:hover:bg-white/[0.06]"
                  >
                    Reset chat to default
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </header>

      {/* Peer Business Availability / Away Notice Banner */}
      {!isGroup && peerEntitlement?.awayEnabled && (
        <div className="px-4 py-2 bg-amber-500/10 border-b border-amber-500/20 flex items-center justify-between gap-2 text-xs z-20">
          <div className="flex items-center gap-2 min-w-0 text-amber-800 dark:text-amber-200">
            <Clock className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">
              <strong className="font-semibold">Away:</strong>{' '}
              {peerEntitlement.awayText || 'Currently away — replies may take longer.'}
            </span>
          </div>
          <button
            type="button"
            onClick={onToggleInfoDrawer}
            className="text-[11px] font-semibold cl-accent-text hover:underline whitespace-nowrap shrink-0"
          >
            Storefront
          </button>
        </div>
      )}

      {/* Ongoing Call Rejoin / Group Join Banner */}
      {ongoingCall && onJoinOngoingCall && (
        <div className="px-4 py-2.5 cl-accent-soft border-b cl-border flex items-center justify-between gap-3 z-20">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg cl-accent-bg flex items-center justify-center shrink-0">
              {ongoingCall.callType === 'video' ? (
                <Video className="w-4 h-4" />
              ) : (
                <Phone className="w-4 h-4" />
              )}
            </div>
            <div className="min-w-0">
              <p className="text-xs font-semibold cl-text truncate">
                {ongoingCall.callType === 'video' ? 'Video call' : 'Voice call'} in progress
              </p>
              <p className="text-[11px] cl-text-muted truncate">
                Started by {ongoingCall.callerName} · Tap Join to connect
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onJoinOngoingCall(ongoingCall)}
            className="min-h-[36px] px-4 rounded-xl cl-accent-bg text-xs font-semibold whitespace-nowrap shrink-0 shadow-xs"
          >
            Join Call
          </button>
        </div>
      )}

      {/* Search Bar inside chat (WhatsApp context-preserving jump search) */}
      {showSearchBar && (
        <div className="px-4 py-2 cl-surface border-b cl-border flex items-center gap-2 z-20">
          <Search className="w-4 h-4 cl-text-subtle shrink-0" />
          <input
            type="text"
            value={chatSearch}
            onChange={(e) => setChatSearch(e.target.value)}
            placeholder="Search messages in this chat..."
            autoFocus
            className="flex-1 bg-transparent text-[15px] sm:text-sm cl-text placeholder:text-slate-500 focus:outline-none"
          />
          {chatSearch && (
            <div className="flex items-center gap-1 shrink-0">
              <span className="text-xs font-mono tabular-nums cl-text-muted px-1.5">
                {searchMatches.length === 0
                  ? '0 of 0'
                  : `${activeMatchIndex + 1} of ${searchMatches.length}`}
              </span>
              <button
                type="button"
                disabled={searchMatches.length === 0}
                onClick={() => stepSearchMatch(-1)}
                aria-label="Previous match"
                className="min-h-[32px] min-w-[32px] flex items-center justify-center rounded-lg cl-text-muted hover:cl-text hover:bg-black/5 dark:hover:bg-white/[0.06] disabled:opacity-40"
              >
                <ChevronUp className="w-4 h-4" />
              </button>
              <button
                type="button"
                disabled={searchMatches.length === 0}
                onClick={() => stepSearchMatch(1)}
                aria-label="Next match"
                className="min-h-[32px] min-w-[32px] flex items-center justify-center rounded-lg cl-text-muted hover:cl-text hover:bg-black/5 dark:hover:bg-white/[0.06] disabled:opacity-40"
              >
                <ChevronDown className="w-4 h-4" />
              </button>
            </div>
          )}
          <button
            type="button"
            onClick={() => {
              setShowSearchBar(false);
              setChatSearch('');
            }}
            aria-label="Close search"
            className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg cl-text-muted hover:cl-text"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Pinned Message Sticky Banner */}
      {pinnedMessage && (
        <div className="px-4 py-2 cl-surface border-b cl-border flex items-center justify-between gap-2.5 z-20 shrink-0">
          <button
            type="button"
            onClick={() => jumpToMessage(pinnedMessage.messageId)}
            className="flex items-center gap-2.5 min-w-0 flex-1 text-left hover:opacity-85 transition-opacity"
          >
            <div className="w-7 h-7 rounded-lg cl-accent-soft flex items-center justify-center shrink-0">
              <Pin className="w-3.5 h-3.5 cl-accent-text" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-[11px] font-semibold cl-accent-text truncate">
                Pinned message · {pinnedMessage.senderName}
              </p>
              <p className="text-xs cl-text-muted truncate">
                {pinnedMessage.payload.text ||
                  (pinnedMessage.kind === 'audio'
                    ? 'Voice message'
                    : pinnedMessage.payload.fileName || 'Encrypted attachment')}
              </p>
            </div>
          </button>
          {canPost && (
            <button
              type="button"
              onClick={() =>
                pinChatMessage({
                  chatId,
                  messageId: '',
                  senderId: currentUser.uid,
                  senderName: currentUser.displayName,
                  roomKey,
                  action: 'unpin',
                })
              }
              aria-label="Unpin message"
              title="Unpin message"
              className="min-h-[34px] min-w-[34px] rounded-lg cl-text-muted hover:cl-text hover:bg-black/5 dark:hover:bg-white/[0.06] flex items-center justify-center shrink-0"
            >
              <PinOff className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      )}

      {/* Message Thread Canvas */}
      <div
        ref={scrollContainerRef}
        onScroll={(e) => {
          const el = e.currentTarget;
          const distFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
          setShowScrollBottom(distFromBottom > 240);

          if (visibleMessages.length > 0 && el.scrollTop > 24) {
            const topEdge = el.scrollTop + el.offsetTop + 36;
            let topVisible: DecryptedMessage | null = null;
            for (const m of visibleMessages) {
              const node = msgElRefs.current[m.messageId];
              if (!node) continue;
              if (node.offsetTop + node.offsetHeight >= topEdge) {
                topVisible = m;
                break;
              }
            }
            if (topVisible) {
              setFloatingDateLabel(formatSmartDateDivider(topVisible.createdAtMs));
              if (floatingDateTimerRef.current) clearTimeout(floatingDateTimerRef.current);
              floatingDateTimerRef.current = window.setTimeout(() => {
                setFloatingDateLabel(null);
              }, 1600);
            }
          } else {
            setFloatingDateLabel(null);
          }
        }}
        className={`flex-1 overflow-y-auto relative ${
          activeWallpaper.showDoodle
            ? 'cl-pattern-doodle'
            : activeWallpaper.showWeave
              ? 'cl-pattern-weave'
              : ''
        }`}
      >
        {floatingDateLabel && (
          <div className="sticky top-2.5 z-20 flex justify-center h-0 overflow-visible pointer-events-none">
            <span className="h-7 px-3 rounded-lg cl-surface-glass border cl-border text-[11px] font-medium cl-text shadow-md backdrop-blur-md flex items-center">
              {floatingDateLabel}
            </span>
          </div>
        )}
        {(activeWallpaper.showImage || (wallpaper === 'custom' && customWallpaperUrl)) && (
          <div
            aria-hidden="true"
            className="fixed inset-0 pointer-events-none opacity-20 dark:opacity-30"
            style={{
              backgroundImage:
                wallpaper === 'custom' && customWallpaperUrl
                  ? `url('${customWallpaperUrl}')`
                  : "url('/src/assets/images/dark_chat_wallpaper_1797137951258.jpg')",
              backgroundSize: 'cover',
              backgroundPosition: 'center',
            }}
          />
        )}
        <div className="relative z-10 max-w-4xl mx-auto px-3 sm:px-6 py-5">
          {!roomKey ? (
            <div className="py-16 text-center text-sm cl-text-muted">
              Unwrapping encryption keys for this conversation...
            </div>
          ) : visibleMessages.length === 0 ? (
            <div className="py-10 flex flex-col items-center text-center">
              <div className="max-w-md w-full p-5 rounded-2xl cl-surface-glass border cl-border shadow-sm space-y-4">
                <div className="w-11 h-11 rounded-full cl-accent-soft flex items-center justify-center mx-auto">
                  <Lock className="w-5 h-5 cl-accent-text" />
                </div>
                <div className="space-y-1">
                  <p className="font-display text-sm font-bold cl-text">
                    {chatTitle}
                  </p>
                  <p className="text-xs cl-text-muted leading-relaxed">
                    Messages, voice notes, photos, and calls here are end-to-end encrypted. Start chatting in one tap.
                  </p>
                </div>
                {canPost && (
                  <div className="grid grid-cols-2 gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => handleSendOrSaveText('Hello! 👋')}
                      className="min-h-[40px] px-3 rounded-xl cl-accent-bg text-xs font-semibold flex items-center justify-center gap-1.5 shadow-xs"
                    >
                      <span>Say Hello 👋</span>
                    </button>
                    {allowVoiceNotes && (
                      <button
                        type="button"
                        onClick={startVoiceRecording}
                        className="min-h-[40px] px-3 rounded-xl cl-surface border cl-border hover:bg-black/5 dark:hover:bg-white/[0.06] text-xs font-semibold cl-text flex items-center justify-center gap-1.5"
                      >
                        <Mic className="w-3.5 h-3.5 cl-accent-text" />
                        <span>Voice Note</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setShowQuickReplies(true)}
                      className="min-h-[40px] px-3 rounded-xl cl-surface border cl-border hover:bg-black/5 dark:hover:bg-white/[0.06] text-xs font-semibold cl-text flex items-center justify-center gap-1.5"
                    >
                      <Zap className="w-3.5 h-3.5 cl-accent-text" />
                      <span>Quick Replies</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowPollModal(true)}
                      className="min-h-[40px] px-3 rounded-xl cl-surface border cl-border hover:bg-black/5 dark:hover:bg-white/[0.06] text-xs font-semibold cl-text flex items-center justify-center gap-1.5"
                    >
                      <BarChart3 className="w-3.5 h-3.5 cl-accent-text" />
                      <span>Create Poll</span>
                    </button>
                  </div>
                )}
              </div>
            </div>
          ) : (
            visibleMessages.map((msg, idx) => {
              const isMine = msg.senderId === currentUser.uid;
              const prevMsg = idx > 0 ? visibleMessages[idx - 1] : null;
              const showDateDivider =
                !prevMsg ||
                new Date(prevMsg.createdAtMs).toDateString() !==
                  new Date(msg.createdAtMs).toDateString();

              const isClusteredWithPrev =
                Boolean(prevMsg) &&
                !showDateDivider &&
                prevMsg!.kind !== 'system' &&
                prevMsg!.senderId === msg.senderId &&
                msg.createdAtMs - prevMsg!.createdAtMs < 180000;

              const showUnreadDivider = unreadDividerMsgId === msg.messageId;
              const isHighlighted = highlightedMsgId === msg.messageId;
              const isSelected = selectedMsgIds.includes(msg.messageId);

              const msgReactions = reactionsByMsg[msg.messageId] || [];
              const groupedReactions = msgReactions.reduce<
                Record<string, { count: number; mine: boolean; names: string[] }>
              >((acc, r) => {
                if (!acc[r.emoji]) acc[r.emoji] = { count: 0, mine: false, names: [] };
                acc[r.emoji].count += 1;
                acc[r.emoji].names.push(r.userName);
                if (r.userId === currentUser.uid) {
                  acc[r.emoji].mine = true;
                }
                return acc;
              }, {});

              const resolvedImgUrl =
                msg.kind === 'image'
                  ? msg.payload.dataUrl || resolvedAttachments[msg.messageId] || ''
                  : '';
              const resolvedAudioUrl =
                msg.kind === 'audio'
                  ? msg.payload.dataUrl || resolvedAttachments[msg.messageId] || ''
                  : '';
              const isStarred = Boolean(starredIds[msg.messageId]);
              const firstUrl =
                msg.kind === 'text' && !msg.isDeleted && msg.payload.text
                  ? extractFirstUrl(msg.payload.text)
                  : null;
              let linkDomain = '';
              if (firstUrl) {
                try {
                  linkDomain = new URL(firstUrl).hostname;
                } catch {
                  linkDomain = '';
                }
              }

              if (msg.kind === 'system') {
                return (
                  <div
                    key={msg.messageId}
                    ref={(el) => {
                      msgElRefs.current[msg.messageId] = el;
                    }}
                    className="my-2.5 space-y-2"
                  >
                    {showDateDivider && (
                      <div className="flex justify-center py-2">
                        <span className="text-[11px] font-mono cl-text-subtle">
                          {formatSmartDateDivider(msg.createdAtMs)}
                        </span>
                      </div>
                    )}
                    <div className="flex justify-center">
                      <div className="max-w-md px-3.5 py-1.5 rounded-xl cl-surface border cl-border text-xs cl-text-muted text-center flex items-center gap-2 shadow-xs">
                        <Lock className="w-3 h-3 cl-accent-text shrink-0" />
                        <span>{msg.payload.text}</span>
                      </div>
                    </div>
                  </div>
                );
              }

              return (
                <div
                  key={msg.messageId}
                  ref={(el) => {
                    msgElRefs.current[msg.messageId] = el;
                  }}
                  className={`${isClusteredWithPrev ? 'mt-1' : 'mt-3'} space-y-1`}
                >
                  {showDateDivider && (
                    <div className="flex justify-center py-2">
                      <span className="text-[11px] font-mono cl-text-subtle">
                        {formatSmartDateDivider(msg.createdAtMs)}
                      </span>
                    </div>
                  )}

                  {showUnreadDivider && (
                    <div className="flex items-center gap-3 py-2">
                      <div className="flex-1 h-px bg-emerald-500/30" />
                      <span className="text-[11px] font-medium cl-accent-text tabular-nums">
                        {entryUnreadCount} unread message{entryUnreadCount > 1 ? 's' : ''}
                      </span>
                      <div className="flex-1 h-px bg-emerald-500/30" />
                    </div>
                  )}

                  <div
                    onClick={selectMode ? () => toggleSelectMsg(msg.messageId) : undefined}
                    onTouchStart={(e) => {
                      if (selectMode || msg.isDeleted || !canPost || e.touches.length !== 1) return;
                      swipeTouchStartRef.current = {
                        messageId: msg.messageId,
                        x: e.touches[0].clientX,
                        y: e.touches[0].clientY,
                      };
                    }}
                    onTouchMove={(e) => {
                      const start = swipeTouchStartRef.current;
                      if (!start || start.messageId !== msg.messageId || e.touches.length !== 1) return;
                      const dx = e.touches[0].clientX - start.x;
                      const dy = Math.abs(e.touches[0].clientY - start.y);
                      if (dx > 12 && dy < 32) {
                        setSwipeState({
                          messageId: msg.messageId,
                          offsetPx: Math.min(72, dx),
                        });
                      }
                    }}
                    onTouchEnd={() => {
                      if (swipeState?.messageId === msg.messageId && swipeState.offsetPx >= 52 && canPost) {
                        setMenuMsgId(null);
                        setEditingMsg(null);
                        setReplyTo(msg);
                        textareaRef.current?.focus();
                      }
                      swipeTouchStartRef.current = null;
                      setSwipeState(null);
                    }}
                    style={
                      swipeState?.messageId === msg.messageId
                        ? { transform: `translateX(${swipeState.offsetPx}px)` }
                        : undefined
                    }
                    className={`group relative flex flex-col transition-transform duration-150 ${
                      isMine ? 'items-end' : 'items-start'
                    } ${selectMode ? 'cursor-pointer rounded-xl px-1.5 py-0.5' : ''} ${
                      isSelected ? 'cl-accent-soft' : ''
                    }`}
                  >
                    {swipeState?.messageId === msg.messageId && swipeState.offsetPx >= 24 && (
                      <div
                        aria-hidden="true"
                        className="absolute -left-8 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full cl-accent-bg flex items-center justify-center shadow-md"
                      >
                        <Reply className="w-3.5 h-3.5" />
                      </div>
                    )}
                    <div
                      className={`flex items-end gap-1.5 max-w-[92%] sm:max-w-[76%] ${
                        isMine ? 'flex-row-reverse' : 'flex-row'
                      }`}
                    >
                      {selectMode && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleSelectMsg(msg.messageId);
                          }}
                          aria-label="Select message"
                          className="mb-2 cl-accent-text shrink-0"
                        >
                          {isSelected ? (
                            <CheckSquare className="w-4 h-4" />
                          ) : (
                            <Square className="w-4 h-4 cl-text-subtle" />
                          )}
                        </button>
                      )}

                      {/* Bubble */}
                      <div
                        onClick={(e) => {
                          if (selectMode || msg.isDeleted) return;
                          e.stopPropagation();
                          setExpandedReactionPicker(false);
                          setMenuMsgId((prev) => (prev === msg.messageId ? null : msg.messageId));
                        }}
                        onDoubleClick={(e) => {
                          if (selectMode || msg.isDeleted || !canPost) return;
                          e.stopPropagation();
                          setMenuMsgId(null);
                          toggleMessageReaction(
                            chatId,
                            msg.messageId,
                            currentUser.uid,
                            currentUser.displayName,
                            '❤️',
                            msgReactions.find((r) => r.userId === currentUser.uid),
                          );
                        }}
                        onContextMenu={(e) => {
                          if (selectMode || msg.isDeleted) return;
                          e.preventDefault();
                          e.stopPropagation();
                          setExpandedReactionPicker(false);
                          setMenuMsgId(msg.messageId);
                        }}
                        className={`relative rounded-2xl px-3.5 py-2.5 border shadow-xs transition-shadow duration-200 ${
                          !selectMode && !msg.isDeleted ? 'cursor-pointer' : ''
                        } ${
                          isMine
                            ? `cl-bubble-out ${!isClusteredWithPrev ? 'rounded-br-sm cl-bubble-tail-out' : ''}`
                            : `cl-bubble-in ${!isClusteredWithPrev ? 'rounded-bl-sm cl-bubble-tail-in' : ''}`
                        } ${isHighlighted ? 'ring-2 ring-emerald-400 shadow-lg' : ''}`}
                      >
                        {!msg.isDeleted && !selectMode && (
                          <div className="absolute top-1.5 right-1.5 flex items-center gap-0.5 z-10 opacity-75 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity">
                            {canPost && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setMenuMsgId(null);
                                  setEditingMsg(null);
                                  setReplyTo(msg);
                                  textareaRef.current?.focus();
                                }}
                                aria-label="Quick reply"
                                title="Reply"
                                className="hidden sm:flex w-6 h-6 rounded-full bg-black/15 dark:bg-black/30 hover:bg-black/30 dark:hover:bg-black/50 cl-text items-center justify-center"
                              >
                                <Reply className="w-3 h-3" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setExpandedReactionPicker(false);
                                setMenuMsgId((prev) =>
                                  prev === msg.messageId ? null : msg.messageId,
                                );
                              }}
                              aria-label="Message options"
                              className="w-6 h-6 rounded-full bg-black/15 dark:bg-black/30 hover:bg-black/30 dark:hover:bg-black/50 cl-text flex items-center justify-center"
                            >
                              <ChevronDown className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}

                        {msg.payload.forwarded && !msg.isDeleted && (
                          <div className="mb-1 flex items-center gap-1 text-[11px] italic opacity-75 pr-5">
                            <Forward className="w-3 h-3 shrink-0" />
                            <span>
                              {(msg.payload.forwardCount || 1) >= 5
                                ? 'Forwarded many times'
                                : 'Forwarded'}
                            </span>
                          </div>
                        )}

                        {isGroup && !isMine && !isClusteredWithPrev && (
                          <p className="text-[11px] font-semibold cl-accent-text mb-1 pr-5">
                            {msg.senderName}
                          </p>
                        )}

                        {(() => {
                          const replyMeta = getReplyDisplayMeta(msg, currentUser.uid);
                          if (!replyMeta) return null;
                          return (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                if (msg.replyToId) jumpToMessage(msg.replyToId);
                              }}
                              className="w-full text-left mb-2 px-2.5 py-1.5 rounded-lg bg-black/10 dark:bg-black/30 hover:bg-black/15 dark:hover:bg-black/45 border cl-border max-w-xs transition-colors"
                            >
                              <p className="text-[11px] font-semibold cl-accent-text truncate">
                                {replyMeta.sender}
                              </p>
                              <p className="text-xs opacity-90 flex items-center gap-1.5 line-clamp-2 break-words">
                                {renderReplyKindBadge(replyMeta.kind)}
                                <span className="truncate">{replyMeta.snippet}</span>
                              </p>
                            </button>
                          );
                        })()}

                        {msg.isDeleted ? (
                          <p className="text-sm italic opacity-65">
                            This message was deleted
                          </p>
                        ) : (
                          <>
                            {msg.kind === 'image' && (() => {
                              const isSelfNotes = chatId === `notes_${currentUser.uid}`;
                              const openedBy = msg.viewOnceOpenedBy || [];
                              const iOpenedIt = openedBy.includes(currentUser.uid);
                              const recipientOpenedIt = openedBy.some((u) => u !== currentUser.uid);

                              if (msg.viewOnce) {
                                if (isMine && !isSelfNotes) {
                                  return (
                                    <div className="mb-1 flex items-center gap-2.5 px-3 py-2 rounded-xl bg-black/[0.06] dark:bg-black/25 border cl-border min-w-[185px]">
                                      <span className="w-6 h-6 rounded-full border-2 border-dashed border-[var(--cl-accent)] text-[11px] font-mono font-bold cl-accent-text flex items-center justify-center shrink-0">
                                        1
                                      </span>
                                      <div className="min-w-0">
                                        <p className="text-xs font-semibold cl-text">
                                          {recipientOpenedIt ? 'Opened' : 'Photo'}
                                        </p>
                                        <p className="text-[11px] cl-text-muted">
                                          {recipientOpenedIt ? 'View-once viewed' : 'View-once sent'}
                                        </p>
                                      </div>
                                    </div>
                                  );
                                }

                                if (iOpenedIt) {
                                  return (
                                    <div className="mb-1 flex items-center gap-2.5 px-3 py-2 rounded-xl bg-black/[0.06] dark:bg-black/25 border cl-border min-w-[185px] opacity-75">
                                      <EyeOff className="w-4 h-4 cl-text-muted shrink-0" />
                                      <div className="min-w-0">
                                        <p className="text-xs font-medium cl-text">Opened</p>
                                        <p className="text-[11px] cl-text-muted">View-once photo expired</p>
                                      </div>
                                    </div>
                                  );
                                }

                                return (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handleOpenViewOnce(msg);
                                    }}
                                    className="mb-1 flex items-center gap-2.5 px-3 py-2.5 rounded-xl cl-accent-soft border border-emerald-500/35 hover:opacity-90 text-left min-w-[205px] transition-opacity"
                                  >
                                    <span className="w-7 h-7 rounded-full border-2 border-dashed border-[var(--cl-accent)] text-xs font-mono font-bold cl-accent-text flex items-center justify-center shrink-0">
                                      1
                                    </span>
                                    <div className="min-w-0">
                                      <p className="text-xs font-semibold cl-text">
                                        {loadingAttachmentId === msg.messageId
                                          ? 'Decrypting photo...'
                                          : 'Photo'}
                                      </p>
                                      <p className="text-[11px] cl-accent-text font-medium">
                                        Tap to view once
                                      </p>
                                    </div>
                                  </button>
                                );
                              }

                              return (
                                <div className="mb-1.5 space-y-1.5">
                                  {resolvedImgUrl ? (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setLightboxImage({
                                          messageId: msg.messageId,
                                          src: resolvedImgUrl,
                                          name: msg.payload.fileName || 'Encrypted Photo',
                                          caption: msg.payload.text || undefined,
                                        });
                                      }}
                                      className="block rounded-xl overflow-hidden border cl-border"
                                    >
                                      <img
                                        src={resolvedImgUrl}
                                        alt={msg.payload.fileName || 'Encrypted image'}
                                        referrerPolicy="no-referrer"
                                        className="max-h-72 w-auto object-cover"
                                      />
                                    </button>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        resolveAttachmentUrl(msg);
                                      }}
                                      className="min-h-[44px] px-3 py-2 rounded-xl bg-black/[0.06] dark:bg-black/25 border cl-border text-xs cl-accent-text flex items-center gap-2 font-medium"
                                    >
                                      <Download className="w-4 h-4" />
                                      {loadingAttachmentId === msg.messageId
                                        ? 'Decrypting photo...'
                                        : 'Decrypt & view photo'}
                                    </button>
                                  )}
                                </div>
                              );
                            })()}

                            {msg.kind === 'file' && (
                              <div className="mb-1.5 flex items-center gap-3 p-2.5 rounded-xl bg-black/[0.06] dark:bg-black/25 border cl-border min-w-[200px]">
                                <div className="w-9 h-9 rounded-lg cl-accent-soft flex items-center justify-center shrink-0">
                                  <FileText className="w-4 h-4" />
                                </div>
                                <div className="flex-1 min-w-0">
                                  <p className="text-xs font-medium truncate">
                                    {msg.payload.fileName || 'Encrypted file'}
                                  </p>
                                  <p className="text-[11px] font-mono tabular-nums opacity-70">
                                    {formatBytes(msg.payload.fileSize)}
                                  </p>
                                </div>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleDownloadFile(msg);
                                  }}
                                  aria-label="Decrypt and download file"
                                  className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg bg-black/[0.07] dark:bg-white/[0.08] hover:bg-black/15 dark:hover:bg-white/[0.15] cl-accent-text"
                                >
                                  <Download className="w-4 h-4" />
                                </button>
                              </div>
                            )}

                            {msg.kind === 'audio' && (() => {
                              if (msg.viewOnce) {
                                const isSelfNotes = chatId === `notes_${currentUser.uid}`;
                                const openedBy = msg.viewOnceOpenedBy || [];
                                const iOpenedIt = openedBy.includes(currentUser.uid);
                                const recipientOpenedIt = openedBy.some((u) => u !== currentUser.uid);

                                if (isMine && !isSelfNotes) {
                                  return (
                                    <div className="mb-1 flex items-center gap-2.5 px-3 py-2 rounded-xl bg-black/[0.06] dark:bg-black/25 border cl-border min-w-[190px]">
                                      <span className="w-6 h-6 rounded-full border-2 border-dashed border-[var(--cl-accent)] text-[11px] font-mono font-bold cl-accent-text flex items-center justify-center shrink-0">
                                        1
                                      </span>
                                      <div className="min-w-0">
                                        <p className="text-xs font-semibold cl-text">
                                          {recipientOpenedIt ? 'Opened' : 'Voice message'}
                                        </p>
                                        <p className="text-[11px] cl-text-muted">
                                          {recipientOpenedIt
                                            ? 'View-once played'
                                            : `View-once · ${formatDurationMs(msg.payload.audioDurationMs)}`}
                                        </p>
                                      </div>
                                    </div>
                                  );
                                }

                                if (iOpenedIt && !resolvedAudioUrl) {
                                  return (
                                    <div className="mb-1 flex items-center gap-2.5 px-3 py-2 rounded-xl bg-black/[0.06] dark:bg-black/25 border cl-border min-w-[190px] opacity-75">
                                      <EyeOff className="w-4 h-4 cl-text-muted shrink-0" />
                                      <div className="min-w-0">
                                        <p className="text-xs font-medium cl-text">Opened</p>
                                        <p className="text-[11px] cl-text-muted">View-once audio expired</p>
                                      </div>
                                    </div>
                                  );
                                }

                                if (!resolvedAudioUrl) {
                                  return (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        handleOpenViewOnceAudio(msg);
                                      }}
                                      className="mb-1 flex items-center gap-2.5 px-3 py-2.5 rounded-xl cl-accent-soft border border-emerald-500/35 hover:opacity-90 text-left min-w-[205px] transition-opacity"
                                    >
                                      <span className="w-7 h-7 rounded-full border-2 border-dashed border-[var(--cl-accent)] text-xs font-mono font-bold cl-accent-text flex items-center justify-center shrink-0">
                                        1
                                      </span>
                                      <div className="min-w-0">
                                        <p className="text-xs font-semibold cl-text">
                                          {loadingAttachmentId === msg.messageId
                                            ? 'Decrypting audio...'
                                            : `Voice message · ${formatDurationMs(msg.payload.audioDurationMs)}`}
                                        </p>
                                        <p className="text-[11px] cl-accent-text font-medium">
                                          Tap to play once
                                        </p>
                                      </div>
                                    </button>
                                  );
                                }

                                return (
                                  <div className="mb-1 pr-4 space-y-1">
                                    <VoiceNoteBubble
                                      messageId={msg.messageId}
                                      src={resolvedAudioUrl}
                                      durationMs={msg.payload.audioDurationMs}
                                      loading={loadingAttachmentId === msg.messageId}
                                      onRequestLoad={() => handleOpenViewOnceAudio(msg)}
                                    />
                                    <p className="text-[10px] cl-accent-text font-medium">
                                      View-once · disappears after playback
                                    </p>
                                  </div>
                                );
                              }

                              return (
                                <div className="mb-1 pr-4">
                                  <VoiceNoteBubble
                                    messageId={msg.messageId}
                                    src={resolvedAudioUrl}
                                    durationMs={msg.payload.audioDurationMs}
                                    loading={loadingAttachmentId === msg.messageId}
                                    onRequestLoad={() => resolveAttachmentUrl(msg)}
                                  />
                                </div>
                              );
                            })()}

                            {msg.kind === 'poll' && msg.payload.pollOptions && (() => {
                              const votesForPoll = pollVotesByMsg[msg.messageId] || [];
                              const myVote = votesForPoll.find((v) => v.userId === currentUser.uid);
                              const totalVoters = votesForPoll.length;
                              const optionCounts = msg.payload.pollOptions!.map((_, optIdx) =>
                                votesForPoll.filter((v) => v.optionIndices.includes(optIdx)).length,
                              );
                              const maxVotes = Math.max(1, ...optionCounts);

                              return (
                                <div className="min-w-[235px] sm:min-w-[270px] space-y-2.5 pr-4 py-0.5">
                                  <div className="flex items-start gap-2">
                                    <BarChart3 className="w-4 h-4 cl-accent-text shrink-0 mt-0.5" />
                                    <div className="min-w-0">
                                      <p className="text-sm font-semibold leading-snug cl-text">
                                        {msg.payload.pollQuestion || msg.payload.text}
                                      </p>
                                      <p className="text-[11px] cl-text-muted mt-0.5">
                                        {msg.payload.pollAllowMultiple
                                          ? 'Select one or more'
                                          : 'Select one option'}{' '}
                                        · <span className="font-mono tabular-nums">{totalVoters}</span>{' '}
                                        {totalVoters === 1 ? 'vote' : 'votes'}
                                      </p>
                                    </div>
                                  </div>

                                  <div className="space-y-1.5">
                                    {msg.payload.pollOptions!.map((optLabel, optIdx) => {
                                      const count = optionCounts[optIdx] || 0;
                                      const pct =
                                        totalVoters > 0 ? Math.round((count / totalVoters) * 100) : 0;
                                      const barPct =
                                        count > 0 ? Math.max(8, Math.round((count / maxVotes) * 100)) : 0;
                                      const voted = Boolean(myVote?.optionIndices.includes(optIdx));

                                      return (
                                        <button
                                          key={optIdx}
                                          type="button"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            castPollVote({
                                              chatId,
                                              pollId: msg.messageId,
                                              userId: currentUser.uid,
                                              userName: currentUser.displayName,
                                              optionIndex: optIdx,
                                              allowMultiple: Boolean(msg.payload.pollAllowMultiple),
                                              existingVote: myVote,
                                            });
                                          }}
                                          className={`relative w-full min-h-[38px] px-3 py-2 rounded-xl border text-left overflow-hidden transition-colors ${
                                            voted
                                              ? 'border-[var(--cl-accent)]/60 cl-accent-soft'
                                              : 'cl-border bg-black/[0.04] dark:bg-black/25 hover:bg-black/[0.08] dark:hover:bg-black/40'
                                          }`}
                                        >
                                          {count > 0 && (
                                            <div
                                              aria-hidden="true"
                                              className="absolute inset-y-0 left-0 bg-[var(--cl-accent)]/15 transition-all duration-300"
                                              style={{ width: `${barPct}%` }}
                                            />
                                          )}
                                          <div className="relative z-10 flex items-center justify-between gap-2 text-xs">
                                            <div className="flex items-center gap-2 min-w-0">
                                              <span
                                                className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 ${
                                                  voted
                                                    ? 'cl-accent-bg border-transparent'
                                                    : 'border-slate-400/60'
                                                }`}
                                              >
                                                {voted && <Check className="w-2.5 h-2.5" />}
                                              </span>
                                              <span className="font-medium cl-text truncate">
                                                {optLabel}
                                              </span>
                                            </div>
                                            <span className="font-mono tabular-nums text-[11px] cl-text-muted shrink-0">
                                              {count}
                                              {totalVoters > 0 ? ` (${pct}%)` : ''}
                                            </span>
                                          </div>
                                        </button>
                                      );
                                    })}
                                  </div>
                                </div>
                              );
                            })()}

                            {msg.kind === 'location' &&
                              msg.payload.locationLat !== undefined &&
                              msg.payload.locationLng !== undefined && (
                                <div className="mb-1.5 w-[240px] sm:w-[270px] rounded-xl overflow-hidden border cl-border bg-black/[0.05] dark:bg-black/30">
                                  <div className="relative h-28 cl-pattern-weave flex items-center justify-center bg-gradient-to-br from-emerald-500/15 via-sky-500/10 to-transparent border-b cl-border">
                                    <div className="w-14 h-14 rounded-full bg-emerald-500/20 flex items-center justify-center animate-pulse">
                                      <div className="w-9 h-9 rounded-full cl-accent-bg flex items-center justify-center shadow-lg">
                                        <MapPin className="w-4 h-4" />
                                      </div>
                                    </div>
                                    {msg.payload.locationAccuracyM ? (
                                      <span className="absolute bottom-2 right-2 px-2 py-0.5 rounded-md bg-black/55 text-[10px] font-mono tabular-nums text-white">
                                        ±{msg.payload.locationAccuracyM}m
                                      </span>
                                    ) : null}
                                  </div>
                                  <div className="p-2.5 space-y-2">
                                    <div className="min-w-0">
                                      <p className="text-xs font-semibold cl-text truncate">
                                        {msg.payload.locationLabel || 'Shared Location'}
                                      </p>
                                      <p className="text-[11px] font-mono tabular-nums cl-text-muted">
                                        {msg.payload.locationLat.toFixed(5)},{' '}
                                        {msg.payload.locationLng.toFixed(5)}
                                      </p>
                                    </div>
                                    <a
                                      href={`https://www.google.com/maps?q=${msg.payload.locationLat},${msg.payload.locationLng}`}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      onClick={(e) => e.stopPropagation()}
                                      className="w-full min-h-[34px] px-3 rounded-lg cl-surface border cl-border hover:opacity-85 text-xs font-semibold cl-accent-text flex items-center justify-center gap-1.5 transition-opacity"
                                    >
                                      <Navigation className="w-3.5 h-3.5" />
                                      <span>Open in Maps</span>
                                    </a>
                                  </div>
                                </div>
                              )}

                            {msg.kind === 'contact' && (
                              <div className="mb-1.5 w-[240px] sm:w-[270px] rounded-xl overflow-hidden border cl-border bg-black/[0.05] dark:bg-black/30 p-3 space-y-2.5">
                                <div className="flex items-center gap-2.5">
                                  <Avatar
                                    src={msg.payload.contactAvatar}
                                    name={msg.payload.contactName || 'Contact'}
                                    size="md"
                                  />
                                  <div className="min-w-0 flex-1">
                                    <p className="text-xs font-bold cl-text truncate">
                                      {msg.payload.contactName || 'Encrypted Contact'}
                                    </p>
                                    {msg.payload.contactHandle && (
                                      <p className="text-[11px] font-mono cl-accent-text truncate">
                                        @{msg.payload.contactHandle}
                                      </p>
                                    )}
                                  </div>
                                </div>
                                {msg.payload.contactAbout && (
                                  <p className="text-[11px] cl-text-muted line-clamp-2">
                                    {msg.payload.contactAbout}
                                  </p>
                                )}
                                {msg.payload.contactFingerprint && (
                                  <div className="px-2 py-1 rounded-lg cl-surface border cl-border flex items-center gap-1.5 text-[10px] font-mono cl-text-subtle truncate">
                                    <ShieldCheck className="w-3 h-3 cl-accent-text shrink-0" />
                                    <span className="truncate">{msg.payload.contactFingerprint}</span>
                                  </div>
                                )}
                                {msg.payload.contactUid &&
                                  msg.payload.contactUid !== currentUser.uid &&
                                  onMessageContact && (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        onMessageContact(msg.payload.contactUid!);
                                      }}
                                      className="w-full min-h-[34px] px-3 rounded-lg cl-surface border cl-border hover:opacity-85 text-xs font-semibold cl-accent-text flex items-center justify-center gap-1.5 transition-opacity"
                                    >
                                      <UserRound className="w-3.5 h-3.5" />
                                      <span>Message</span>
                                    </button>
                                  )}
                              </div>
                            )}

                            {msg.kind === 'event' && (() => {
                              const rsvps = eventRsvps.filter((r) => r.eventId === msg.messageId);
                              const myRsvp = rsvps.find((r) => r.userId === currentUser.uid);
                              const goingCount = rsvps.filter((r) => r.status === 'going').length;
                              const maybeCount = rsvps.filter((r) => r.status === 'maybe').length;
                              const cantGoCount = rsvps.filter((r) => r.status === 'cant_go').length;
                              const startsAtMs = msg.payload.eventStartsAtMs || msg.createdAtMs;
                              const formattedStart = new Date(startsAtMs).toLocaleString([], {
                                weekday: 'short',
                                month: 'short',
                                day: 'numeric',
                                hour: '2-digit',
                                minute: '2-digit',
                              });

                              return (
                                <div className="mb-1.5 w-[250px] sm:w-[285px] rounded-xl overflow-hidden border cl-border bg-black/[0.05] dark:bg-black/30 p-3 space-y-2.5">
                                  <div className="flex items-start gap-2.5">
                                    <div className="w-10 h-10 rounded-xl cl-accent-soft border border-[var(--cl-accent)]/35 flex items-center justify-center shrink-0">
                                      <Calendar className="w-4 h-4 cl-accent-text" />
                                    </div>
                                    <div className="min-w-0 flex-1">
                                      <p className="text-[11px] font-mono cl-accent-text font-semibold truncate">
                                        {formattedStart}
                                      </p>
                                      <p className="text-sm font-bold cl-text leading-snug mt-0.5">
                                        {msg.payload.eventTitle || msg.payload.text || 'Event'}
                                      </p>
                                    </div>
                                  </div>

                                  {msg.payload.eventLocation && (
                                    <div className="flex items-center gap-1.5 text-xs cl-text-muted">
                                      <MapPin className="w-3.5 h-3.5 shrink-0 cl-accent-text" />
                                      <span className="truncate">{msg.payload.eventLocation}</span>
                                    </div>
                                  )}

                                  {msg.payload.eventNotes && (
                                    <p className="text-xs cl-text-muted whitespace-pre-wrap break-words leading-relaxed">
                                      {msg.payload.eventNotes}
                                    </p>
                                  )}

                                  <div className="grid grid-cols-3 gap-1.5 pt-0.5">
                                    {(
                                      [
                                        { key: 'going', label: 'Going', count: goingCount },
                                        { key: 'maybe', label: 'Maybe', count: maybeCount },
                                        { key: 'cant_go', label: "Can't go", count: cantGoCount },
                                      ] as const
                                    ).map((opt) => {
                                      const selected = myRsvp?.status === opt.key;
                                      return (
                                        <button
                                          key={opt.key}
                                          type="button"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            setEventRsvp({
                                              chatId,
                                              eventId: msg.messageId,
                                              userId: currentUser.uid,
                                              userName: currentUser.displayName,
                                              status: opt.key,
                                              existingRsvp: myRsvp,
                                            });
                                          }}
                                          className={`min-h-[34px] px-1.5 rounded-lg border text-[11px] font-semibold flex items-center justify-center gap-1 transition-colors ${
                                            selected
                                              ? 'cl-accent-bg border-transparent shadow-xs'
                                              : 'cl-surface cl-border cl-text-muted hover:cl-text'
                                          }`}
                                        >
                                          <span>{opt.label}</span>
                                          {opt.count > 0 && (
                                            <span className="font-mono tabular-nums opacity-85">
                                              {opt.count}
                                            </span>
                                          )}
                                        </button>
                                      );
                                    })}
                                  </div>

                                  <div className="flex items-center gap-1.5 pt-0.5">
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        handleDownloadEventIcs(msg);
                                      }}
                                      className="flex-1 min-h-[32px] px-2.5 rounded-lg cl-surface border cl-border hover:opacity-85 text-[11px] font-semibold cl-accent-text flex items-center justify-center gap-1.5 transition-opacity"
                                    >
                                      <Download className="w-3 h-3" />
                                      <span>Add to Calendar</span>
                                    </button>
                                    {msg.payload.eventHasCall && (
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          onStartCall('video');
                                        }}
                                        className="min-h-[32px] px-2.5 rounded-lg cl-accent-soft border border-[var(--cl-accent)]/35 hover:opacity-85 text-[11px] font-semibold flex items-center justify-center gap-1 transition-opacity"
                                      >
                                        <PhoneCall className="w-3 h-3" />
                                        <span>Call</span>
                                      </button>
                                    )}
                                  </div>
                                </div>
                              );
                            })()}

                            {msg.kind === 'payment' && (
                              <ChatPaymentBubble
                                msg={msg}
                                currentUid={currentUser.uid}
                                stripeConfigured={stripeConfigured}
                              />
                            )}

                            {msg.kind === 'sticker' && (
                              <div className="py-1 pr-4 flex items-center justify-center">
                                <StickerGraphic
                                  stickerId={msg.payload.stickerId}
                                  labelOverride={msg.payload.stickerLabel}
                                  size={116}
                                />
                              </div>
                            )}

                            {msg.kind !== 'poll' &&
                              msg.kind !== 'location' &&
                              msg.kind !== 'contact' &&
                              msg.kind !== 'event' &&
                              msg.kind !== 'payment' &&
                              msg.kind !== 'sticker' &&
                              !msg.viewOnce &&
                              msg.payload.text &&
                              (() => {
                                const jumbo = parseJumboEmojis(msg.payload.text);
                                if (jumbo && !chatSearch.trim()) {
                                  const replayCount = emojiReplayTick[msg.messageId] || 0;
                                  return (
                                    <button
                                      type="button"
                                      title="Tap to replay emoji animation"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setEmojiReplayTick((prev) => ({
                                          ...prev,
                                          [msg.messageId]: (prev[msg.messageId] || 0) + 1,
                                        }));
                                      }}
                                      className={`flex items-center gap-1.5 pr-4 py-1 select-none cursor-pointer ${
                                        jumbo.length === 1
                                          ? 'text-[48px] leading-none'
                                          : 'text-[34px] leading-tight'
                                      }`}
                                    >
                                      {jumbo.map((em, eIdx) => (
                                        <span
                                          key={`${msg.messageId}-e${eIdx}-${replayCount}`}
                                          style={{ animationDelay: `${eIdx * 90}ms` }}
                                          className="cl-emoji-animated"
                                        >
                                          {em}
                                        </span>
                                      ))}
                                    </button>
                                  );
                                }
                                return (
                                  <p
                                    className={`whitespace-pre-wrap break-words pr-5 ${
                                      chatTextSize === 'compact'
                                        ? 'text-[13px] leading-snug'
                                        : chatTextSize === 'large'
                                          ? 'text-base leading-relaxed'
                                          : 'text-sm leading-relaxed'
                                    }`}
                                  >
                                    {renderRichMessageText(msg.payload.text, chatSearch)}
                                  </p>
                                );
                              })()}

                            {firstUrl && linkDomain && (
                              <a
                                href={firstUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                onClick={(e) => e.stopPropagation()}
                                className="mt-2 flex items-center justify-between gap-3 px-3 py-2 rounded-xl bg-black/[0.06] dark:bg-black/25 hover:bg-black/10 dark:hover:bg-black/40 border cl-border transition-colors"
                              >
                                <div className="min-w-0">
                                  <p className="text-xs font-semibold cl-accent-text truncate">
                                    {linkDomain}
                                  </p>
                                  <p className="text-[11px] opacity-70 truncate max-w-[230px]">
                                    {firstUrl}
                                  </p>
                                </div>
                                <ExternalLink className="w-3.5 h-3.5 opacity-60 shrink-0" />
                              </a>
                            )}
                          </>
                        )}

                        {/* Metadata line */}
                        <div className="mt-1 flex items-center justify-end gap-1.5 text-[10px] font-mono tabular-nums opacity-75">
                          {isStarred && <Star className="w-2.5 h-2.5 text-amber-500 dark:text-amber-400 fill-amber-500 dark:fill-amber-400" />}
                          {msg.payload.editedAtMs && (
                            <span className="opacity-85">Edited</span>
                          )}
                          {msg.expiresAtMs > 0 && (
                            <span className="flex items-center gap-0.5 cl-accent-text">
                              <Timer className="w-2.5 h-2.5" />
                              {formatRemainingTime(msg.expiresAtMs, nowMs)}
                            </span>
                          )}
                          <span>
                            {new Date(msg.createdAtMs).toLocaleTimeString([], {
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </span>
                          {isMine && msg.sendStatus === 'sending' ? (
                            <Clock className="w-3 h-3 opacity-70" aria-label="Sending" />
                          ) : isMine && msg.sendStatus === 'failed' ? (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                if (msg.retryPayload) {
                                  sendOptimisticMessage({
                                    existingId: msg.messageId,
                                    kind: msg.retryPayload.kind,
                                    payload: msg.retryPayload.payload,
                                    replyTarget: msg.retryPayload.replyTo,
                                  });
                                }
                              }}
                              className="text-[10px] font-sans font-semibold text-rose-500 dark:text-rose-300 underline"
                            >
                              Retry
                            </button>
                          ) : isMine ? (() => {
                            const otherMembers = members.filter((m) => m.uid !== currentUser.uid);
                            const isRead =
                              readReceipts &&
                              otherMembers.some((m) => (m.lastReadAtMs || 0) >= msg.createdAtMs);
                            const isDelivered =
                              isRead ||
                              chatId === `notes_${currentUser.uid}` ||
                              otherMembers.some(
                                (m) =>
                                  (m.lastReadAtMs || 0) > 0 ||
                                  Boolean(onlineStatusByUid[m.uid]) ||
                                  (lastSeenByUid[m.uid] || 0) >= msg.createdAtMs,
                              );
                            if (isRead) {
                              return (
                                <CheckCheck
                                  aria-label="Read"
                                  className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400"
                                />
                              );
                            }
                            if (isDelivered) {
                              return (
                                <CheckCheck aria-label="Delivered" className="w-3.5 h-3.5 opacity-65" />
                              );
                            }
                            return <Check aria-label="Sent" className="w-3.5 h-3.5 opacity-65" />;
                          })() : null}
                        </div>
                      </div>
                    </div>

                    {/* WhatsApp Message & Voice Options Popover */}
                    {menuMsgId === msg.messageId && !msg.isDeleted && (
                      <>
                        <div
                          className="fixed inset-0 z-20"
                          onClick={(e) => {
                            e.stopPropagation();
                            setMenuMsgId(null);
                          }}
                        />
                        <div
                          onClick={(e) => e.stopPropagation()}
                          className="relative z-30 mt-1.5 w-60 max-w-[calc(100vw-2rem)] cl-surface border cl-border rounded-2xl p-2 shadow-2xl space-y-1"
                        >
                          {/* Quick Reaction Strip */}
                          <div className="flex flex-wrap items-center justify-between gap-0.5 pb-1.5 border-b cl-border">
                            {(expandedReactionPicker
                              ? [...QUICK_REACTIONS, ...EXTRA_REACTIONS]
                              : QUICK_REACTIONS
                            ).map((emoji) => {
                              const existing = msgReactions.find(
                                (r) => r.userId === currentUser.uid && r.emoji === emoji,
                              );
                              return (
                                <button
                                  key={emoji}
                                  type="button"
                                  onClick={() => {
                                    setMenuMsgId(null);
                                    toggleMessageReaction(
                                      chatId,
                                      msg.messageId,
                                      currentUser.uid,
                                      currentUser.displayName,
                                      emoji,
                                      msgReactions.find((r) => r.userId === currentUser.uid),
                                    );
                                  }}
                                  className={`min-h-[32px] min-w-[32px] rounded-lg text-base flex items-center justify-center hover:bg-black/5 dark:hover:bg-white/10 transition-colors ${
                                    existing ? 'cl-accent-soft' : ''
                                  }`}
                                >
                                  {emoji}
                                </button>
                              );
                            })}
                            {!expandedReactionPicker && (
                              <button
                                type="button"
                                onClick={() => setExpandedReactionPicker(true)}
                                aria-label="More reactions"
                                className="min-h-[32px] min-w-[32px] rounded-lg cl-text-muted hover:cl-text hover:bg-black/5 dark:hover:bg-white/10 flex items-center justify-center"
                              >
                                <Plus className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>

                          <button
                            type="button"
                            onClick={() => {
                              setMenuMsgId(null);
                              setEditingMsg(null);
                              setReplyTo(msg);
                              textareaRef.current?.focus();
                            }}
                            className="w-full min-h-[38px] px-2.5 rounded-lg flex items-center gap-2.5 text-xs cl-text hover:bg-black/5 dark:hover:bg-white/[0.06]"
                          >
                            <Reply className="w-3.5 h-3.5 cl-accent-text" />
                            <span>Reply</span>
                          </button>

                          {isMine && msg.kind === 'text' && (
                            <button
                              type="button"
                              onClick={() => {
                                setMenuMsgId(null);
                                setReplyTo(null);
                                setEditingMsg(msg);
                                setText(msg.payload.text);
                                textareaRef.current?.focus();
                              }}
                              className="w-full min-h-[38px] px-2.5 rounded-lg flex items-center gap-2.5 text-xs cl-text hover:bg-black/5 dark:hover:bg-white/[0.06]"
                            >
                              <Pencil className="w-3.5 h-3.5 cl-accent-text" />
                              <span>Edit message</span>
                            </button>
                          )}

                          {isGroup && !isMine && onReplyPrivately && !msg.viewOnce && (
                            <button
                              type="button"
                              onClick={() => {
                                setMenuMsgId(null);
                                onReplyPrivately(msg);
                              }}
                              className="w-full min-h-[38px] px-2.5 rounded-lg flex items-center gap-2.5 text-xs cl-text hover:bg-black/5 dark:hover:bg-white/[0.06]"
                            >
                              <MessageSquare className="w-3.5 h-3.5 cl-accent-text" />
                              <span>Reply privately</span>
                            </button>
                          )}

                          {!msg.viewOnce && (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  setMenuMsgId(null);
                                  setForwardMsgs([msg]);
                                  setSelectedForwardChatIds([]);
                                }}
                                className="w-full min-h-[38px] px-2.5 rounded-lg flex items-center gap-2.5 text-xs cl-text hover:bg-black/5 dark:hover:bg-white/[0.06]"
                              >
                                <Forward className="w-3.5 h-3.5 cl-accent-text" />
                                <span>Forward</span>
                              </button>

                              <button
                                type="button"
                                onClick={() => {
                                  setMenuMsgId(null);
                                  toggleStarMessage(currentUser.uid, msg, chatTitle, isStarred);
                                }}
                                className="w-full min-h-[38px] px-2.5 rounded-lg flex items-center gap-2.5 text-xs cl-text hover:bg-black/5 dark:hover:bg-white/[0.06]"
                              >
                                <Star
                                  className={`w-3.5 h-3.5 ${
                                    isStarred
                                      ? 'text-amber-500 dark:text-amber-400 fill-amber-500 dark:fill-amber-400'
                                      : 'text-amber-500 dark:text-amber-400'
                                  }`}
                                />
                                <span>{isStarred ? 'Unstar message' : 'Star message'}</span>
                              </button>

                              {canPost && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    const isPinnedMsg = chatMeta?.pinnedMessageId === msg.messageId;
                                    setMenuMsgId(null);
                                    pinChatMessage({
                                      chatId,
                                      messageId: msg.messageId,
                                      senderId: currentUser.uid,
                                      senderName: currentUser.displayName,
                                      roomKey,
                                      action: isPinnedMsg ? 'unpin' : 'pin',
                                    });
                                  }}
                                  className="w-full min-h-[38px] px-2.5 rounded-lg flex items-center gap-2.5 text-xs cl-text hover:bg-black/5 dark:hover:bg-white/[0.06]"
                                >
                                  {chatMeta?.pinnedMessageId === msg.messageId ? (
                                    <>
                                      <PinOff className="w-3.5 h-3.5 cl-text-muted" />
                                      <span>Unpin message</span>
                                    </>
                                  ) : (
                                    <>
                                      <Pin className="w-3.5 h-3.5 cl-accent-text" />
                                      <span>Pin in chat</span>
                                    </>
                                  )}
                                </button>
                              )}

                              {(msg.payload.text || msg.kind === 'location') && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setMenuMsgId(null);
                                    handleCopyMessage(msg);
                                  }}
                                  className="w-full min-h-[38px] px-2.5 rounded-lg flex items-center gap-2.5 text-xs cl-text hover:bg-black/5 dark:hover:bg-white/[0.06]"
                                >
                                  {copiedMsgId === msg.messageId ? (
                                    <Check className="w-3.5 h-3.5 cl-accent-text" />
                                  ) : (
                                    <Copy className="w-3.5 h-3.5 cl-accent-text" />
                                  )}
                                  <span>{copiedMsgId === msg.messageId ? 'Copied' : 'Copy text'}</span>
                                </button>
                              )}

                              {(msg.kind === 'image' || msg.kind === 'file' || msg.kind === 'audio') && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setMenuMsgId(null);
                                    handleDownloadFile(msg);
                                  }}
                                  className="w-full min-h-[38px] px-2.5 rounded-lg flex items-center gap-2.5 text-xs cl-text hover:bg-black/5 dark:hover:bg-white/[0.06]"
                                >
                                  <Download className="w-3.5 h-3.5 cl-accent-text" />
                                  <span>
                                    {msg.kind === 'audio' ? 'Download voice note' : 'Download media'}
                                  </span>
                                </button>
                              )}
                            </>
                          )}

                          <button
                            type="button"
                            onClick={() => {
                              setMenuMsgId(null);
                              setInfoMsg(msg);
                            }}
                            className="w-full min-h-[38px] px-2.5 rounded-lg flex items-center gap-2.5 text-xs cl-text hover:bg-black/5 dark:hover:bg-white/[0.06]"
                          >
                            <Info className="w-3.5 h-3.5 cl-accent-text" />
                            <span>Message info</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              setMenuMsgId(null);
                              setSelectMode(true);
                              setSelectedMsgIds([msg.messageId]);
                            }}
                            className="w-full min-h-[38px] px-2.5 rounded-lg flex items-center gap-2.5 text-xs cl-text hover:bg-black/5 dark:hover:bg-white/[0.06]"
                          >
                            <CheckSquare className="w-3.5 h-3.5 cl-accent-text" />
                            <span>Select</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              setMenuMsgId(null);
                              setDeleteDialogMsgs([msg]);
                            }}
                            className="w-full min-h-[38px] px-2.5 rounded-lg flex items-center gap-2.5 text-xs text-rose-600 dark:text-rose-300 hover:bg-rose-500/10"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Delete</span>
                          </button>
                        </div>
                      </>
                    )}

                    {/* Aggregated Reactions */}
                    {Object.keys(groupedReactions).length > 0 && (
                      <div className="flex flex-wrap items-center gap-1 mt-1">
                        {Object.entries(groupedReactions).map(([emoji, info]) => (
                          <button
                            key={emoji}
                            type="button"
                            title={info.names.join(', ')}
                            onClick={() =>
                              toggleMessageReaction(
                                chatId,
                                msg.messageId,
                                currentUser.uid,
                                currentUser.displayName,
                                emoji,
                                msgReactions.find((r) => r.userId === currentUser.uid),
                              )
                            }
                            className={`min-h-[26px] px-2 py-0.5 rounded-lg text-xs flex items-center gap-1 border transition-colors cl-reaction-pop ${
                              info.mine
                                ? 'cl-accent-soft border-[var(--cl-accent)]/40 font-semibold'
                                : 'cl-surface cl-border cl-text hover:bg-black/5 dark:hover:bg-white/[0.06]'
                            }`}
                          >
                            <span>{emoji}</span>
                            <span className="font-mono tabular-nums text-[11px]">{info.count}</span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              );
            })
          )}

          {/* Live WhatsApp-style 3-dot Typing Bubble inside thread */}
          {activeTyping.length > 0 && (
            <div className="mt-3 flex flex-col items-start">
              <div className="rounded-2xl rounded-bl-sm cl-bubble-in cl-bubble-tail-in border px-3.5 py-2.5 shadow-xs flex items-center gap-2.5">
                <div className="flex items-center gap-1 h-4" aria-label="Typing indicator">
                  <span
                    className="w-1.5 h-1.5 rounded-full bg-[var(--cl-accent)] cl-typing-dot"
                    style={{ animationDelay: '0ms' }}
                  />
                  <span
                    className="w-1.5 h-1.5 rounded-full bg-[var(--cl-accent)] cl-typing-dot"
                    style={{ animationDelay: '180ms' }}
                  />
                  <span
                    className="w-1.5 h-1.5 rounded-full bg-[var(--cl-accent)] cl-typing-dot"
                    style={{ animationDelay: '360ms' }}
                  />
                </div>
                <span className="text-[11px] cl-text-muted font-medium">
                  {activeTyping.map((t) => t.displayName.split(' ')[0]).join(', ')} typing
                </span>
              </div>
            </div>
          )}

          <div ref={bottomRef} />
        </div>

        {/* Scroll to bottom FAB with unread counter */}
        {showScrollBottom && (
          <button
            type="button"
            onClick={() => {
              bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
              setUnreadWhileScrolledUp(0);
            }}
            aria-label="Scroll to latest messages"
            className="fixed bottom-24 right-5 z-20 w-10 h-10 rounded-full cl-surface border cl-border shadow-xl cl-text flex items-center justify-center"
          >
            {unreadWhileScrolledUp > 0 && (
              <span className="absolute -top-2 -right-1 min-w-[18px] h-[18px] px-1 rounded-full cl-accent-bg text-[10px] font-mono tabular-nums font-bold flex items-center justify-center shadow-sm">
                {unreadWhileScrolledUp > 99 ? '99+' : unreadWhileScrolledUp}
              </span>
            )}
            <ArrowDown className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Bottom Composer OR Multi-Select Toolbar */}
      {selectMode ? (
        <div className="cl-surface border-t cl-border px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] flex items-center justify-between gap-3 z-20 shrink-0">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setSelectMode(false);
                setSelectedMsgIds([]);
              }}
              aria-label="Exit selection mode"
              className="min-h-[38px] min-w-[38px] rounded-xl cl-text-muted hover:cl-text hover:bg-black/5 dark:hover:bg-white/[0.06] flex items-center justify-center"
            >
              <X className="w-4 h-4" />
            </button>
            <span className="text-sm font-medium cl-text tabular-nums">
              {selectedMsgIds.length} selected
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={selectedMsgIds.length === 0}
              onClick={handleBatchStar}
              className="min-h-[38px] px-3 rounded-xl border cl-border hover:bg-black/5 dark:hover:bg-white/[0.06] disabled:opacity-40 text-xs font-medium cl-text flex items-center gap-1.5"
            >
              <Star className="w-3.5 h-3.5 text-amber-400" />
              <span className="hidden sm:inline">Star</span>
            </button>
            <button
              type="button"
              disabled={selectedMsgIds.length === 0}
              onClick={handleBatchCopy}
              className="min-h-[38px] px-3 rounded-xl border cl-border hover:bg-black/5 dark:hover:bg-white/[0.06] disabled:opacity-40 text-xs font-medium cl-text flex items-center gap-1.5"
            >
              <Copy className="w-3.5 h-3.5 cl-accent-text" />
              <span className="hidden sm:inline">Copy</span>
            </button>
            <button
              type="button"
              disabled={selectedMsgIds.length === 0}
              onClick={() => {
                const targets = visibleMessages.filter(
                  (m) =>
                    selectedMsgIds.includes(m.messageId) &&
                    !m.isDeleted &&
                    !m.viewOnce,
                );
                if (targets.length > 0) {
                  setSelectMode(false);
                  setSelectedMsgIds([]);
                  setForwardMsgs(targets);
                  setSelectedForwardChatIds([]);
                }
              }}
              className="min-h-[38px] px-3 rounded-xl border cl-border hover:bg-black/5 dark:hover:bg-white/[0.06] disabled:opacity-40 text-xs font-medium cl-text flex items-center gap-1.5"
            >
              <Forward className="w-3.5 h-3.5 cl-accent-text" />
              <span className="hidden sm:inline">Forward</span>
            </button>
            <button
              type="button"
              disabled={selectedMsgIds.length === 0}
              onClick={handleBatchDelete}
              className="min-h-[38px] px-3 rounded-xl border border-rose-500/30 bg-rose-500/10 hover:bg-rose-500/20 disabled:opacity-40 text-xs font-medium text-rose-500 dark:text-rose-300 flex items-center gap-1.5"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Delete</span>
            </button>
          </div>
        </div>
      ) : isBlockedPeer && peerUid ? (
        <div className="cl-surface-glass border-t cl-border px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] flex items-center justify-between gap-3 shrink-0 z-20">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-rose-500/12 border border-rose-500/25 flex items-center justify-center text-rose-500 dark:text-rose-300 shrink-0">
              <Ban className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-semibold cl-text truncate">You blocked {chatTitle}</p>
              <p className="text-[11px] cl-text-muted truncate">
                Unblock this contact to send messages or start encrypted calls.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => unblockUser(currentUser.uid, peerUid)}
            className="min-h-[38px] px-4 rounded-xl cl-accent-bg text-xs font-semibold whitespace-nowrap shrink-0 shadow-xs"
          >
            Unblock
          </button>
        </div>
      ) : isGloballyMuted ? (
        <div className="cl-surface-glass border-t cl-border px-4 py-3.5 pb-[max(0.875rem,env(safe-area-inset-bottom))] flex items-center justify-center gap-2.5 shrink-0 z-20">
          <Ban className="w-4 h-4 text-amber-500 shrink-0" />
          <p className="text-xs font-medium cl-text-muted text-center">
            Your account is currently muted by an administrator. You can read messages while muted.
          </p>
        </div>
      ) : isAnnouncementsLocked ? (
        <div className="cl-surface-glass border-t cl-border px-4 py-3.5 pb-[max(0.875rem,env(safe-area-inset-bottom))] flex items-center justify-center gap-2.5 shrink-0 z-20">
          <Megaphone className="w-4 h-4 cl-accent-text shrink-0" />
          <p className="text-xs font-medium cl-text-muted text-center">
            Only group admins can send messages in this announcement group.
          </p>
        </div>
      ) : (
        <div className="cl-surface-glass border-t cl-border p-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))] sm:px-5 sm:py-3 shrink-0 z-20 space-y-2 relative">
          {/* @Mention Autocomplete Popover */}
          {mentionCandidates.length > 0 && (
            <div className="absolute bottom-full left-4 right-4 sm:left-16 sm:right-auto sm:w-72 mb-2 cl-surface border cl-border rounded-xl p-1.5 shadow-2xl z-30">
              {mentionCandidates.map((m, idx) => {
                const isActiveIdx = idx === mentionSelectedIndex % mentionCandidates.length;
                return (
                  <button
                    key={m.uid}
                    type="button"
                    onClick={() => insertMention(m)}
                    className={`w-full min-h-[38px] px-2.5 py-1.5 rounded-lg flex items-center gap-2.5 text-left transition-colors ${
                      isActiveIdx
                        ? 'cl-accent-soft'
                        : 'hover:bg-black/5 dark:hover:bg-white/[0.06]'
                    }`}
                  >
                    <Avatar src={m.avatarUrl} name={m.displayName} size="sm" />
                    <span className="text-xs font-medium cl-text truncate">{m.displayName}</span>
                  </button>
                );
              })}
            </div>
          )}

          {uploadStatusText && (
            <div className="flex items-center gap-2 px-3 py-2 rounded-xl cl-accent-soft border border-emerald-500/25 text-xs">
              <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
              <span>{uploadStatusText}</span>
            </div>
          )}

          {uploadError && (
            <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-rose-500/10 border border-rose-500/20 text-xs text-rose-500 dark:text-rose-300">
              <span>{uploadError}</span>
              <button type="button" onClick={() => setUploadError('')} aria-label="Dismiss">
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {(replyTo || editingMsg) && (
            <div className="flex items-center justify-between gap-3 px-3.5 py-2 rounded-xl cl-surface-2 border cl-border">
              <div className="min-w-0">
                <p className="text-[11px] font-semibold cl-accent-text">
                  {editingMsg
                    ? 'Editing message'
                    : `Replying to ${replyTo!.senderId === currentUser.uid ? 'yourself' : replyTo!.senderName}`}
                </p>
                <p className="text-xs cl-text-muted flex items-center gap-1.5 truncate">
                  {!editingMsg && renderReplyKindBadge(replyTo!.kind)}
                  <span className="truncate">
                    {editingMsg
                      ? editingMsg.payload.text
                      : replyTo!.payload.text || replyTo!.payload.fileName || 'Encrypted attachment'}
                  </span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (editingMsg) setText('');
                  setEditingMsg(null);
                  setReplyTo(null);
                }}
                aria-label="Cancel"
                className="min-h-[32px] min-w-[32px] flex items-center justify-center rounded-lg cl-text-muted hover:cl-text"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {/* /Quick-Reply & Action Shortcuts Autocomplete Popover */}
          {combinedSlashEntries.length > 0 && (
            <div className="absolute bottom-full left-4 right-4 sm:left-16 sm:right-auto sm:w-96 mb-2 cl-surface border cl-border rounded-xl p-1.5 shadow-2xl z-30 space-y-0.5 max-h-64 overflow-y-auto">
              <div className="px-2.5 py-1 flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider cl-text-muted">
                <span>Quick Replies &amp; Commands</span>
                <span className="font-mono normal-case tracking-normal opacity-80">
                  ↑↓ · Enter
                </span>
              </div>
              {combinedSlashEntries.map((entry, idx) => {
                const isActiveIdx = idx === slashSelectedIndex % combinedSlashEntries.length;
                return (
                  <button
                    key={entry.key}
                    type="button"
                    onClick={entry.onSelect}
                    className={`w-full min-h-[38px] px-2.5 py-1.5 rounded-lg flex items-center justify-between gap-2 text-left transition-colors ${
                      isActiveIdx
                        ? 'cl-accent-soft'
                        : 'hover:bg-black/5 dark:hover:bg-white/[0.06]'
                    }`}
                  >
                    <span className="text-xs cl-text truncate">
                      {entry.kind === 'action' ? (
                        <span className="font-medium">{entry.label}</span>
                      ) : (
                        entry.label
                      )}
                    </span>
                    <span className="text-[11px] font-mono cl-accent-text shrink-0">
                      /{entry.shortcut}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {/* Emoji & Sticker Packs Drawer */}
          {showEmojiPicker && (
            <div className="p-2.5 rounded-2xl cl-surface-2 border cl-border space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="inline-flex p-0.5 rounded-xl cl-surface border cl-border">
                  <button
                    type="button"
                    onClick={() => setPickerTab('emoji')}
                    className={`min-h-[30px] px-3 rounded-lg text-xs font-semibold transition-colors ${
                      pickerTab === 'emoji' ? 'cl-accent-bg' : 'cl-text-muted hover:cl-text'
                    }`}
                  >
                    Emoji
                  </button>
                  <button
                    type="button"
                    onClick={() => setPickerTab('stickers')}
                    className={`min-h-[30px] px-3 rounded-lg text-xs font-semibold transition-colors ${
                      pickerTab === 'stickers' ? 'cl-accent-bg' : 'cl-text-muted hover:cl-text'
                    }`}
                  >
                    Stickers
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => setShowEmojiPicker(false)}
                  aria-label="Close emoji and stickers"
                  className="min-h-[28px] min-w-[28px] rounded-lg cl-text-muted hover:cl-text flex items-center justify-center"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>

              {pickerTab === 'emoji' ? (
                <div className="space-y-2">
                  <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                    {EMOJI_CATEGORIES.map((cat) => (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => setActiveEmojiCategory(cat.id)}
                        className={`min-h-[28px] px-2.5 rounded-lg text-[11px] font-semibold whitespace-nowrap transition-colors ${
                          activeEmojiCategory === cat.id
                            ? 'cl-surface cl-accent-text border border-[var(--cl-accent)]/40'
                            : 'cl-text-muted hover:cl-text'
                        }`}
                      >
                        {cat.label}
                      </button>
                    ))}
                  </div>
                  <div className="grid grid-cols-8 gap-1 max-h-36 overflow-y-auto py-0.5">
                    {(
                      EMOJI_CATEGORIES.find((c) => c.id === activeEmojiCategory) ||
                      EMOJI_CATEGORIES[0]
                    ).emojis.map((em) => (
                      <button
                        key={em}
                        type="button"
                        onClick={() => handleTypingChange(`${text}${em}`)}
                        className="min-h-[36px] rounded-lg hover:bg-black/5 dark:hover:bg-white/10 text-xl flex items-center justify-center active:scale-90 transition-transform"
                      >
                        {em}
                      </button>
                    ))}
                  </div>
                  <p className="text-[10px] cl-text-muted px-0.5">
                    Tip: Send 1–3 emojis alone to trigger animated jumbo emojis
                  </p>
                </div>
              ) : (
                <div className="space-y-2">
                  <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                    {STICKER_PACKS.map((pack) => {
                      const unlocked = isStickerPackUnlocked(pack.id, myEntitlement, isAdmin);
                      return (
                        <button
                          key={pack.id}
                          type="button"
                          onClick={() => setActiveStickerPack(pack.id)}
                          className={`min-h-[28px] px-2.5 rounded-lg text-[11px] font-semibold whitespace-nowrap flex items-center gap-1 transition-colors ${
                            activeStickerPack === pack.id
                              ? 'cl-surface cl-accent-text border border-[var(--cl-accent)]/40'
                              : 'cl-text-muted hover:cl-text'
                          }`}
                        >
                          {!unlocked && <Lock className="w-3 h-3 text-amber-500" />}
                          <span>{pack.title}</span>
                        </button>
                      );
                    })}
                  </div>
                  {(() => {
                    const selectedPack = STICKER_PACKS.find((p) => p.id === activeStickerPack);
                    const packUnlocked = isStickerPackUnlocked(
                      activeStickerPack,
                      myEntitlement,
                      isAdmin,
                    );
                    const list = STICKER_CATALOG.filter((s) => s.pack === activeStickerPack);
                    return (
                      <div className="relative">
                        <div
                          className={`grid grid-cols-3 sm:grid-cols-6 gap-2 max-h-48 overflow-y-auto py-0.5 ${
                            !packUnlocked ? 'opacity-40 pointer-events-none select-none' : ''
                          }`}
                        >
                          {list.map((st) => (
                            <button
                              key={st.id}
                              type="button"
                              disabled={!packUnlocked || !roomKey || sending || !canPost}
                              onClick={() => handleSendSticker(st)}
                              title={`Send "${st.label}" sticker`}
                              className="p-1.5 rounded-xl cl-surface border cl-border hover:scale-[1.04] active:scale-95 transition-transform flex flex-col items-center justify-center"
                            >
                              <StickerGraphic stickerId={st.id} size={64} />
                            </button>
                          ))}
                        </div>
                        {!packUnlocked && selectedPack && (
                          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/25 backdrop-blur-[1px] rounded-xl p-3 text-center">
                            <p className="text-xs font-bold text-white drop-shadow">
                              {selectedPack.title} · ${selectedPack.priceUsd.toFixed(2)}
                            </p>
                            <button
                              type="button"
                              onClick={() => {
                                setShowEmojiPicker(false);
                                onOpenMonetization?.('stickers');
                              }}
                              className="min-h-[34px] px-4 rounded-xl cl-accent-bg text-xs font-semibold shadow-lg"
                            >
                              Unlock Sticker Pack
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })()}
                </div>
              )}
            </div>
          )}

          {/* Quick Replies Snippets Drawer */}
          {showQuickReplies && (
            <div className="p-3 rounded-2xl cl-surface-2 border cl-border space-y-2.5">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-1.5">
                  <Zap className="w-3.5 h-3.5 cl-accent-text" />
                  <span className="text-xs font-semibold cl-text">
                    Quick Replies <span className="cl-text-muted font-normal">(or type /shortcut)</span>
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  {myEntitlement?.greetingEnabled && myEntitlement.greetingText && (
                    <button
                      type="button"
                      onClick={() => insertQuickReply(myEntitlement.greetingText || '')}
                      className="min-h-[26px] px-2 rounded-lg cl-surface border cl-border text-[11px] font-medium cl-accent-text hover:opacity-85"
                    >
                      + Greeting
                    </button>
                  )}
                  {myEntitlement?.awayEnabled && myEntitlement.awayText && (
                    <button
                      type="button"
                      onClick={() => insertQuickReply(myEntitlement.awayText || '')}
                      className="min-h-[26px] px-2 rounded-lg cl-surface border cl-border text-[11px] font-medium text-amber-600 dark:text-amber-300 hover:opacity-85"
                    >
                      + Away Note
                    </button>
                  )}
                  {onOpenMonetization && (
                    <button
                      type="button"
                      onClick={() => {
                        setShowQuickReplies(false);
                        onOpenMonetization('business', 'automation');
                      }}
                      className="min-h-[26px] px-2 rounded-lg cl-surface border cl-border text-[11px] font-medium cl-text-muted hover:cl-text"
                    >
                      Manage
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setShowQuickReplies(false)}
                    aria-label="Close quick replies"
                    className="min-h-[28px] min-w-[28px] rounded-lg cl-text-muted hover:cl-text flex items-center justify-center"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div className="max-h-40 overflow-y-auto divide-y cl-border border cl-border rounded-xl cl-surface">
                {quickReplies.map((qr) => (
                  <div
                    key={qr.shortcut}
                    className="px-3 py-2 flex items-center justify-between gap-2"
                  >
                    <button
                      type="button"
                      onClick={() => insertQuickReply(qr.text)}
                      className="flex-1 min-w-0 text-left hover:opacity-80"
                    >
                      <span className="text-[11px] font-mono cl-accent-text font-semibold mr-2">
                        /{qr.shortcut}
                      </span>
                      <span className="text-xs cl-text truncate">{qr.text}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        persistQuickReplies(quickReplies.filter((x) => x.shortcut !== qr.shortcut))
                      }
                      aria-label={`Delete snippet ${qr.shortcut}`}
                      className="min-h-[28px] min-w-[28px] rounded-lg cl-text-muted hover:text-rose-500 flex items-center justify-center shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>

              <form onSubmit={handleAddQuickReply} className="flex flex-wrap sm:flex-nowrap items-center gap-1.5">
                <input
                  type="text"
                  value={newQrShortcut}
                  onChange={(e) => setNewQrShortcut(e.target.value)}
                  placeholder="/tag"
                  className="w-24 min-h-[36px] cl-surface border cl-border rounded-lg px-2.5 text-xs font-mono cl-text focus:outline-none"
                />
                <input
                  type="text"
                  value={newQrText}
                  onChange={(e) => setNewQrText(e.target.value)}
                  placeholder="Saved reply phrase..."
                  className="flex-1 min-w-[140px] min-h-[36px] cl-surface border cl-border rounded-lg px-2.5 text-xs cl-text focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={!newQrShortcut.trim() || !newQrText.trim()}
                  className="min-h-[36px] px-3 rounded-lg cl-accent-bg disabled:opacity-45 text-xs font-semibold whitespace-nowrap"
                >
                  Save
                </button>
              </form>
            </div>
          )}

          {/* Collapsible Text Formatting Toolbar */}
          {showFormatBar && !isRecording && (
            <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl cl-surface-2 border cl-border">
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => applyFormatWrapper('*')}
                  title="Bold (*text*)"
                  aria-label="Bold"
                  className="min-h-[32px] min-w-[32px] rounded-lg hover:bg-black/5 dark:hover:bg-white/[0.08] cl-text flex items-center justify-center"
                >
                  <Bold className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => applyFormatWrapper('_')}
                  title="Italic (_text_)"
                  aria-label="Italic"
                  className="min-h-[32px] min-w-[32px] rounded-lg hover:bg-black/5 dark:hover:bg-white/[0.08] cl-text flex items-center justify-center"
                >
                  <Italic className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => applyFormatWrapper('~')}
                  title="Strikethrough (~text~)"
                  aria-label="Strikethrough"
                  className="min-h-[32px] min-w-[32px] rounded-lg hover:bg-black/5 dark:hover:bg-white/[0.08] cl-text flex items-center justify-center"
                >
                  <Strikethrough className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => applyFormatWrapper('`')}
                  title="Monospace (`text`)"
                  aria-label="Monospace"
                  className="min-h-[32px] min-w-[32px] rounded-lg hover:bg-black/5 dark:hover:bg-white/[0.08] cl-text flex items-center justify-center"
                >
                  <Code className="w-3.5 h-3.5" />
                </button>
              </div>
              <span className="hidden sm:inline text-[11px] font-mono cl-text-muted">
                *bold* _italic_ ~strike~ `code`
              </span>
            </div>
          )}

          {/* WhatsApp-Style Attachment Tray */}
          {showAttachTray && (
            <>
              <div
                className="fixed inset-0 z-20"
                onClick={() => setShowAttachTray(false)}
              />
              <div className="relative z-30 grid grid-cols-3 sm:grid-cols-4 gap-2 p-2.5 rounded-2xl cl-surface border cl-border shadow-2xl">
                <button
                  type="button"
                  onClick={() => imageInputRef.current?.click()}
                  className="min-h-[68px] p-2 rounded-xl hover:bg-black/5 dark:hover:bg-white/[0.06] flex flex-col items-center justify-center gap-1.5 text-xs cl-text"
                >
                  <div className="w-9 h-9 rounded-full bg-indigo-500/15 text-indigo-500 dark:text-indigo-300 flex items-center justify-center">
                    <ImageIcon className="w-4 h-4" />
                  </div>
                  <span>Photos</span>
                </button>
                <button
                  type="button"
                  onClick={() => docInputRef.current?.click()}
                  className="min-h-[68px] p-2 rounded-xl hover:bg-black/5 dark:hover:bg-white/[0.06] flex flex-col items-center justify-center gap-1.5 text-xs cl-text"
                >
                  <div className="w-9 h-9 rounded-full bg-violet-500/15 text-violet-500 dark:text-violet-300 flex items-center justify-center">
                    <FileText className="w-4 h-4" />
                  </div>
                  <span>Document</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowAttachTray(false);
                    setShowCameraModal(true);
                  }}
                  className="min-h-[68px] p-2 rounded-xl hover:bg-black/5 dark:hover:bg-white/[0.06] flex flex-col items-center justify-center gap-1.5 text-xs cl-text"
                >
                  <div className="w-9 h-9 rounded-full bg-rose-500/15 text-rose-500 dark:text-rose-300 flex items-center justify-center">
                    <Camera className="w-4 h-4" />
                  </div>
                  <span>Camera</span>
                </button>
                <button
                  type="button"
                  onClick={() => audioInputRef.current?.click()}
                  className="min-h-[68px] p-2 rounded-xl hover:bg-black/5 dark:hover:bg-white/[0.06] flex flex-col items-center justify-center gap-1.5 text-xs cl-text"
                >
                  <div className="w-9 h-9 rounded-full bg-amber-500/15 text-amber-500 dark:text-amber-300 flex items-center justify-center">
                    <FileAudio className="w-4 h-4" />
                  </div>
                  <span>Audio</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowAttachTray(false);
                    setShowLocationModal(true);
                  }}
                  className="min-h-[68px] p-2 rounded-xl hover:bg-black/5 dark:hover:bg-white/[0.06] flex flex-col items-center justify-center gap-1.5 text-xs cl-text"
                >
                  <div className="w-9 h-9 rounded-full bg-teal-500/15 text-teal-500 dark:text-teal-300 flex items-center justify-center">
                    <MapPin className="w-4 h-4" />
                  </div>
                  <span>Location</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowAttachTray(false);
                    setShowContactPicker(true);
                  }}
                  className="min-h-[68px] p-2 rounded-xl hover:bg-black/5 dark:hover:bg-white/[0.06] flex flex-col items-center justify-center gap-1.5 text-xs cl-text"
                >
                  <div className="w-9 h-9 rounded-full bg-sky-500/15 text-sky-500 dark:text-sky-300 flex items-center justify-center">
                    <UserRound className="w-4 h-4" />
                  </div>
                  <span>Contact</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowAttachTray(false);
                    setShowPollModal(true);
                  }}
                  className="min-h-[68px] p-2 rounded-xl hover:bg-black/5 dark:hover:bg-white/[0.06] flex flex-col items-center justify-center gap-1.5 text-xs cl-text"
                >
                  <div className="w-9 h-9 rounded-full bg-emerald-500/15 text-emerald-500 dark:text-emerald-300 flex items-center justify-center">
                    <BarChart3 className="w-4 h-4" />
                  </div>
                  <span>Poll</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowAttachTray(false);
                    setShowEventModal(true);
                  }}
                  className="min-h-[68px] p-2 rounded-xl hover:bg-black/5 dark:hover:bg-white/[0.06] flex flex-col items-center justify-center gap-1.5 text-xs cl-text"
                >
                  <div className="w-9 h-9 rounded-full bg-violet-500/15 text-violet-500 dark:text-violet-300 flex items-center justify-center">
                    <CalendarPlus className="w-4 h-4" />
                  </div>
                  <span>Event</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowAttachTray(false);
                    setPayError('');
                    setShowPaymentModal(true);
                  }}
                  className="min-h-[68px] p-2 rounded-xl hover:bg-black/5 dark:hover:bg-white/[0.06] flex flex-col items-center justify-center gap-1.5 text-xs cl-text"
                >
                  <div className="w-9 h-9 rounded-full bg-amber-500/15 text-amber-500 dark:text-amber-300 flex items-center justify-center">
                    <Briefcase className="w-4 h-4" />
                  </div>
                  <span>Pay / Book</span>
                </button>
              </div>
            </>
          )}

          <div className="flex items-end gap-1.5 sm:gap-2">
            <input
              ref={imageInputRef}
              type="file"
              accept="image/*"
              multiple
              className="hidden"
              onChange={handleFileSelected}
            />
            <input
              ref={docInputRef}
              type="file"
              multiple
              className="hidden"
              onChange={handleFileSelected}
            />
            <input
              ref={audioInputRef}
              type="file"
              accept="audio/*"
              multiple
              className="hidden"
              onChange={handleFileSelected}
            />

            {!isRecording && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setShowEmojiPicker((v) => !v);
                    setShowAttachTray(false);
                    setShowQuickReplies(false);
                  }}
                  title="Emoji & stickers"
                  aria-label="Emoji and stickers"
                  className={`min-h-[44px] min-w-[40px] flex items-center justify-center rounded-xl shrink-0 ${
                    showEmojiPicker
                      ? 'cl-accent-soft'
                      : 'cl-text-muted hover:cl-text hover:bg-black/5 dark:hover:bg-white/[0.06]'
                  }`}
                >
                  <Smile className="w-5 h-5" />
                </button>

                <button
                  type="button"
                  onClick={() => setShowFormatBar((v) => !v)}
                  title="Text formatting (*bold*, _italic_, ~strike~)"
                  aria-label="Toggle formatting toolbar"
                  className={`hidden sm:flex min-h-[44px] min-w-[36px] items-center justify-center rounded-xl shrink-0 transition-colors ${
                    showFormatBar
                      ? 'cl-accent-soft'
                      : 'cl-text-muted hover:cl-text hover:bg-black/5 dark:hover:bg-white/[0.06]'
                  }`}
                >
                  <Type className="w-4 h-4" />
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setShowQuickReplies((v) => !v);
                    setShowEmojiPicker(false);
                    setShowAttachTray(false);
                  }}
                  title="Quick replies (/snippet)"
                  aria-label="Quick replies"
                  className={`min-h-[44px] min-w-[38px] flex items-center justify-center rounded-xl shrink-0 transition-colors ${
                    showQuickReplies
                      ? 'cl-accent-soft'
                      : 'cl-text-muted hover:cl-text hover:bg-black/5 dark:hover:bg-white/[0.06]'
                  }`}
                >
                  <Zap className="w-4 h-4" />
                </button>

                <button
                  type="button"
                  onClick={() => {
                    if (!allowAttachments) {
                      setUploadError('Attachments are currently paused by an administrator.');
                      return;
                    }
                    setShowAttachTray((v) => !v);
                    setShowEmojiPicker(false);
                    setShowQuickReplies(false);
                  }}
                  disabled={!roomKey || sending}
                  title={
                    allowAttachments
                      ? 'Attach photos, documents, camera, audio, or contact'
                      : 'Attachments paused by admin'
                  }
                  aria-label="Attach"
                  className={`min-h-[44px] min-w-[40px] flex items-center justify-center rounded-xl disabled:opacity-40 shrink-0 transition-colors ${
                    showAttachTray
                      ? 'cl-accent-soft'
                      : !allowAttachments
                        ? 'cl-text-subtle opacity-50'
                        : 'cl-text-muted hover:cl-text hover:bg-black/5 dark:hover:bg-white/[0.06]'
                  }`}
                >
                  <Plus className={`w-5 h-5 transition-transform ${showAttachTray ? 'rotate-45' : ''}`} />
                </button>
              </>
            )}

            {isRecording ? (
              <div className="flex-1 min-h-[44px] px-3 rounded-xl cl-surface-2 border border-rose-500/35 flex items-center justify-between gap-2">
                {previewAudioUrl && (
                  <audio
                    ref={previewAudioRef}
                    src={previewAudioUrl}
                    onEnded={() => setIsPreviewPlaying(false)}
                  />
                )}
                <button
                  type="button"
                  onClick={() => finishVoiceRecording(true)}
                  aria-label="Discard voice message"
                  title="Discard voice message"
                  className="min-h-[36px] min-w-[36px] rounded-lg text-rose-500 dark:text-rose-300 hover:bg-rose-500/15 flex items-center justify-center shrink-0"
                >
                  <Trash2 className="w-4 h-4" />
                </button>

                <div className="flex-1 flex items-center gap-1 h-6 overflow-hidden">
                  {recordLevels.map((lvl, idx) => (
                    <span
                      key={idx}
                      className={`flex-1 rounded-full transition-all duration-75 ${
                        isRecordingPaused ? 'bg-amber-500/75' : 'bg-rose-500/80'
                      }`}
                      style={{ height: `${Math.round(lvl * 22)}px` }}
                    />
                  ))}
                </div>

                <span className="text-xs font-mono tabular-nums text-rose-500 dark:text-rose-200 shrink-0">
                  {formatDurationMs(recordSeconds * 1000)}
                </span>

                {isRecordingPaused && previewAudioUrl && (
                  <button
                    type="button"
                    onClick={togglePreviewPlayback}
                    title={isPreviewPlaying ? 'Stop preview' : 'Listen before sending'}
                    aria-label={isPreviewPlaying ? 'Stop voice preview' : 'Listen to voice preview'}
                    className="min-h-[32px] px-2 rounded-lg cl-accent-soft text-[11px] font-semibold flex items-center gap-1 shrink-0"
                  >
                    {isPreviewPlaying ? (
                      <Pause className="w-3.5 h-3.5" />
                    ) : (
                      <Play className="w-3.5 h-3.5" />
                    )}
                    <span className="hidden sm:inline">Preview</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    const next = !voiceViewOnceRef.current;
                    voiceViewOnceRef.current = next;
                    setVoiceViewOnce(next);
                  }}
                  title={voiceViewOnce ? 'View-once voice note enabled' : 'Set voice note to view once'}
                  aria-label="Toggle view-once voice note"
                  aria-pressed={voiceViewOnce}
                  className={`min-h-[32px] min-w-[32px] rounded-lg flex items-center justify-center shrink-0 transition-colors ${
                    voiceViewOnce
                      ? 'cl-accent-bg shadow-xs'
                      : 'cl-text-muted hover:cl-text hover:bg-black/5 dark:hover:bg-white/[0.08]'
                  }`}
                >
                  <span
                    className={`w-5 h-5 rounded-full border-2 border-dashed text-[10px] font-mono font-bold flex items-center justify-center ${
                      voiceViewOnce ? 'border-white text-white' : 'border-current'
                    }`}
                  >
                    1
                  </span>
                </button>

                <button
                  type="button"
                  onClick={togglePauseRecording}
                  title={isRecordingPaused ? 'Resume recording' : 'Pause & preview'}
                  aria-label={isRecordingPaused ? 'Resume recording' : 'Pause recording'}
                  className="min-h-[34px] min-w-[34px] rounded-lg cl-text hover:bg-black/5 dark:hover:bg-white/[0.08] flex items-center justify-center shrink-0"
                >
                  {isRecordingPaused ? <Mic className="w-4 h-4 text-rose-500" /> : <Pause className="w-4 h-4" />}
                </button>
              </div>
            ) : (
              <textarea
                ref={textareaRef}
                rows={1}
                value={text}
                onChange={(e) => handleTypingChange(e.target.value)}
                onKeyDown={handleKeyDown}
                onPaste={handlePaste}
                disabled={!roomKey}
                placeholder={
                  editingMsg
                    ? 'Edit message...'
                    : disappearingSeconds > 0
                      ? `Message (expires in ${formatTimerLabel(disappearingSeconds)})`
                      : 'Type a message'
                }
                className="flex-1 min-h-[44px] max-h-32 py-2.5 px-4 sm:px-4.5 rounded-3xl cl-surface border cl-border focus:border-[var(--cl-accent)]/70 text-[15px] sm:text-sm cl-text placeholder:text-slate-500 focus:outline-none resize-none leading-snug"
              />
            )}

            {isRecording ? (
              <button
                type="button"
                onClick={() => finishVoiceRecording(false)}
                aria-label="Send voice message"
                className="min-h-[44px] px-4 flex items-center justify-center gap-2 rounded-full cl-accent-bg text-xs font-semibold shrink-0 shadow-sm"
              >
                <Send className="w-4 h-4" />
                <span>Send</span>
              </button>
            ) : text.trim().length > 0 ? (
              <button
                type="button"
                onClick={() => handleSendOrSaveText()}
                disabled={!roomKey || (Boolean(editingMsg) && sending)}
                aria-label={editingMsg ? 'Save edited message' : 'Send message'}
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full cl-accent-bg disabled:opacity-50 shrink-0 transition-colors shadow-sm"
              >
                {editingMsg ? <Check className="w-4 h-4" /> : <Send className="w-4 h-4" />}
              </button>
            ) : (
              <button
                type="button"
                onClick={startVoiceRecording}
                disabled={!roomKey || sending}
                title={
                  allowVoiceNotes
                    ? 'Record encrypted voice message'
                    : 'Voice messages paused by admin'
                }
                aria-label="Record voice message"
                className={`min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full cl-accent-bg disabled:opacity-40 shrink-0 transition-colors shadow-sm ${
                  allowVoiceNotes ? '' : 'opacity-50'
                }`}
              >
                <Mic className="w-5 h-5" />
              </button>
            )}
          </div>
        </div>
      )}

      {/* Batch Multi-File Preview & Caption Carousel Modal */}
      {pendingAttachments.length > 0 && (() => {
        const currentItem =
          pendingAttachments[Math.min(activeAttachmentIdx, pendingAttachments.length - 1)];
        return (
          <div className="fixed inset-0 z-50 bg-black/90 backdrop-blur-sm flex flex-col justify-between p-4 sm:p-8">
            <div className="max-w-2xl w-full mx-auto flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm font-medium text-slate-100 truncate">
                  {currentItem.file.name}
                </p>
                <p className="text-xs font-mono tabular-nums text-slate-400">
                  {activeAttachmentIdx + 1} of {pendingAttachments.length} ·{' '}
                  {formatBytes(currentItem.file.size)}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => imageInputRef.current?.click()}
                  className="min-h-[38px] px-3 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-medium text-white flex items-center gap-1.5"
                >
                  <Plus className="w-4 h-4" />
                  <span>Add</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPendingAttachments([]);
                    setActiveAttachmentIdx(0);
                  }}
                  aria-label="Cancel attachments"
                  className="min-h-[38px] min-w-[38px] rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="flex-1 max-w-2xl w-full mx-auto relative flex items-center justify-center py-4">
              {pendingAttachments.length > 1 && (
                <button
                  type="button"
                  onClick={() =>
                    setActiveAttachmentIdx((i) =>
                      i === 0 ? pendingAttachments.length - 1 : i - 1,
                    )
                  }
                  aria-label="Previous file"
                  className="absolute left-0 min-h-[42px] min-w-[42px] rounded-full bg-black/50 hover:bg-black/80 text-white flex items-center justify-center z-10"
                >
                  <ChevronLeft className="w-5 h-5" />
                </button>
              )}

              {currentItem.kind === 'image' ? (
                <img
                  src={currentItem.previewUrl}
                  alt="Attachment preview"
                  referrerPolicy="no-referrer"
                  className="max-h-[52vh] max-w-full rounded-2xl object-contain border border-white/15"
                />
              ) : (
                <div className="p-6 rounded-2xl bg-[#11161D] border border-white/10 flex flex-col items-center gap-3 text-center">
                  <div className="w-14 h-14 rounded-2xl bg-emerald-500/15 flex items-center justify-center">
                    {currentItem.kind === 'audio' ? (
                      <FileAudio className="w-7 h-7 text-emerald-400" />
                    ) : (
                      <FileText className="w-7 h-7 text-emerald-400" />
                    )}
                  </div>
                  <p className="text-sm font-semibold text-slate-100">{currentItem.file.name}</p>
                  <p className="text-xs font-mono tabular-nums text-slate-400">
                    {formatBytes(currentItem.file.size)} · AES-GCM-256 encrypted
                  </p>
                </div>
              )}

              {pendingAttachments.length > 1 && (
                <button
                  type="button"
                  onClick={() =>
                    setActiveAttachmentIdx((i) => (i + 1) % pendingAttachments.length)
                  }
                  aria-label="Next file"
                  className="absolute right-0 min-h-[42px] min-w-[42px] rounded-full bg-black/50 hover:bg-black/80 text-white flex items-center justify-center z-10"
                >
                  <ChevronRight className="w-5 h-5" />
                </button>
              )}
            </div>

            <div className="max-w-2xl w-full mx-auto space-y-3">
              {pendingAttachments.length > 1 && (
                <div className="flex items-center justify-center gap-2 overflow-x-auto pb-1">
                  {pendingAttachments.map((item, idx) => (
                    <div key={item.id} className="relative shrink-0">
                      <button
                        type="button"
                        onClick={() => setActiveAttachmentIdx(idx)}
                        className={`w-12 h-12 rounded-xl overflow-hidden border-2 flex items-center justify-center bg-[#151C25] ${
                          idx === activeAttachmentIdx
                            ? 'border-emerald-400'
                            : 'border-white/15 opacity-70'
                        }`}
                      >
                        {item.kind === 'image' ? (
                          <img
                            src={item.previewUrl}
                            alt={item.file.name}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <FileText className="w-5 h-5 text-emerald-400" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setPendingAttachments((prev) => prev.filter((x) => x.id !== item.id));
                          setActiveAttachmentIdx(0);
                        }}
                        aria-label="Remove item"
                        className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-rose-600 text-white flex items-center justify-center"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {currentItem.viewOnce && (
                <div className="flex items-center justify-center">
                  <span className="px-3 py-1 rounded-full bg-emerald-500/20 border border-emerald-400/40 text-xs font-medium text-emerald-200">
                    View-once photo · Disappears after recipient opens it
                  </span>
                </div>
              )}

              <div className="flex items-center gap-2">
                <div className="flex-1 flex items-center bg-[#151C25] border border-white/15 rounded-full px-4 gap-2">
                  <input
                    type="text"
                    value={currentItem.caption}
                    onChange={(e) => {
                      const val = e.target.value;
                      setPendingAttachments((prev) =>
                        prev.map((item, idx) =>
                          idx === activeAttachmentIdx ? { ...item, caption: val } : item,
                        ),
                      );
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleSendPendingAttachments();
                      }
                    }}
                    placeholder="Add a caption..."
                    autoFocus
                    className="flex-1 min-h-[44px] bg-transparent text-sm text-white placeholder:text-slate-400 focus:outline-none"
                  />
                  {currentItem.kind === 'image' && (
                    <button
                      type="button"
                      onClick={() =>
                        setPendingAttachments((prev) =>
                          prev.map((item, idx) =>
                            idx === activeAttachmentIdx
                              ? { ...item, viewOnce: !item.viewOnce }
                              : item,
                          ),
                        )
                      }
                      title={currentItem.viewOnce ? 'View-once enabled' : 'Set photo to view once'}
                      aria-label="Toggle view once"
                      className={`w-7 h-7 rounded-full border-2 border-dashed flex items-center justify-center text-xs font-mono font-bold transition-colors shrink-0 ${
                        currentItem.viewOnce
                          ? 'bg-emerald-500 border-emerald-300 text-white'
                          : 'border-slate-400 text-slate-300 hover:border-white hover:text-white'
                      }`}
                    >
                      1
                    </button>
                  )}
                </div>
                <button
                  type="button"
                  onClick={handleSendPendingAttachments}
                  className="min-h-[44px] px-5 rounded-full bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-semibold flex items-center gap-2 shrink-0 whitespace-nowrap"
                >
                  <Send className="w-4 h-4" />
                  <span>
                    {pendingAttachments.length > 1
                      ? `Send (${pendingAttachments.length})`
                      : 'Send'}
                  </span>
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Camera Photo Capture Modal */}
      {showCameraModal && (
        <div className="fixed inset-0 z-50 bg-black/95 flex flex-col justify-between p-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))] sm:p-8">
          <div className="max-w-2xl w-full mx-auto flex items-center justify-between gap-3">
            <span className="text-sm font-semibold text-white">Take Encrypted Photo</span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  setCameraFacingMode((prev) => (prev === 'user' ? 'environment' : 'user'))
                }
                aria-label="Switch camera"
                title="Switch front/back camera"
                className="min-h-[40px] px-3 rounded-full bg-white/10 hover:bg-white/20 text-white text-xs font-medium flex items-center gap-1.5"
              >
                <SwitchCamera className="w-4 h-4" />
                <span className="hidden sm:inline">Flip</span>
              </button>
              <button
                type="button"
                onClick={() => setShowCameraModal(false)}
                aria-label="Close camera"
                className="min-h-[40px] min-w-[40px] rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          <div className="flex-1 max-w-2xl w-full mx-auto flex items-center justify-center py-4">
            {cameraError ? (
              <div className="p-6 rounded-2xl bg-[#11161D] border border-white/10 text-center space-y-3 max-w-sm">
                <p className="text-sm text-rose-300">{cameraError}</p>
                <button
                  type="button"
                  onClick={() => {
                    setShowCameraModal(false);
                    imageInputRef.current?.click();
                  }}
                  className="min-h-[40px] px-4 rounded-xl bg-emerald-600 text-white text-xs font-semibold"
                >
                  Pick Photo from Device Instead
                </button>
              </div>
            ) : (
              <video
                ref={cameraVideoRef}
                autoPlay
                playsInline
                muted
                className={`max-h-[65vh] w-full rounded-2xl object-cover bg-black border border-white/15 ${
                  cameraFacingMode === 'user' ? 'scale-x-[-1]' : ''
                }`}
              />
            )}
          </div>

          {!cameraError && (
            <div className="flex justify-center pb-2">
              <button
                type="button"
                onClick={handleCaptureCameraPhoto}
                className="min-h-[54px] px-7 rounded-full bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-sm flex items-center gap-2 shadow-xl"
              >
                <Camera className="w-5 h-5" />
                <span>Capture Photo</span>
              </button>
            </div>
          )}
        </div>
      )}

      {/* Share Contact Picker Modal */}
      {showContactPicker && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setShowContactPicker(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md cl-surface border cl-border rounded-t-3xl sm:rounded-2xl overflow-hidden flex flex-col max-h-[85dvh] shadow-2xl"
          >
            <div className="px-5 py-4 border-b cl-border flex items-center justify-between">
              <h3 className="font-display text-sm font-bold cl-text">Share Contact Card</h3>
              <button
                type="button"
                onClick={() => setShowContactPicker(false)}
                className="min-h-[36px] min-w-[36px] rounded-lg cl-text-muted hover:cl-text flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-3 border-b cl-border">
              <input
                type="text"
                value={contactSearch}
                onChange={(e) => setContactSearch(e.target.value)}
                placeholder="Search contacts..."
                autoFocus
                className="w-full min-h-[40px] cl-surface-2 border cl-border rounded-xl px-3 text-[15px] sm:text-sm cl-text placeholder:text-slate-500 focus:outline-none"
              />
            </div>
            <div className="flex-1 overflow-y-auto divide-y cl-border pb-[env(safe-area-inset-bottom)]">
              {loadingContacts ? (
                <p className="p-6 text-center text-xs cl-text-muted">Loading contacts...</p>
              ) : (
                directoryContacts
                  .filter((c) => {
                    if (blockedUids?.has(c.uid)) return false;
                    const q = contactSearch.trim().toLowerCase();
                    return (
                      !q ||
                      c.displayName.toLowerCase().includes(q) ||
                      c.handle.toLowerCase().includes(q)
                    );
                  })
                  .map((contact) => (
                    <button
                      key={contact.uid}
                      type="button"
                      onClick={() => handleShareContact(contact)}
                      className="w-full px-4 py-3 flex items-center justify-between gap-3 hover:bg-black/5 dark:hover:bg-white/[0.04] text-left"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <Avatar src={contact.avatarUrl} name={contact.displayName} size="md" />
                        <div className="min-w-0">
                          <p className="text-sm font-medium cl-text truncate">
                            {contact.displayName}
                          </p>
                          <p className="text-xs cl-text-muted truncate">@{contact.handle}</p>
                        </div>
                      </div>
                      <span className="text-xs cl-accent-text font-semibold shrink-0">Share</span>
                    </button>
                  ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Message Info Modal */}
      {infoMsg && (() => {
        const otherMembers = members.filter((m) => m.uid !== infoMsg.senderId);
        const readByMembers = readReceipts
          ? otherMembers.filter((m) => (m.lastReadAtMs || 0) >= infoMsg.createdAtMs)
          : [];
        const deliveredMembers = otherMembers.filter((m) => {
          if (readByMembers.some((r) => r.uid === m.uid)) return false;
          return (
            (m.lastReadAtMs || 0) > 0 ||
            Boolean(onlineStatusByUid[m.uid]) ||
            (lastSeenByUid[m.uid] || 0) >= infoMsg.createdAtMs
          );
        });
        return (
          <div
            className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
            onClick={() => setInfoMsg(null)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-sm cl-surface border cl-border rounded-t-3xl sm:rounded-2xl p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] space-y-4 shadow-2xl max-h-[85dvh] overflow-y-auto"
            >
              <div className="flex items-center justify-between">
                <h3 className="font-display text-sm font-bold cl-text">Message Info</h3>
                <button
                  type="button"
                  onClick={() => setInfoMsg(null)}
                  className="min-h-[34px] min-w-[34px] rounded-lg cl-text-muted hover:cl-text flex items-center justify-center"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="space-y-2.5 text-xs">
                <div className="flex justify-between gap-3 py-1.5 border-b cl-border">
                  <span className="cl-text-muted">Sender</span>
                  <span className="cl-text font-medium">{infoMsg.senderName}</span>
                </div>
                <div className="flex justify-between gap-3 py-1.5 border-b cl-border">
                  <span className="cl-text-muted">Sent</span>
                  <span className="cl-text font-mono tabular-nums">
                    {new Date(infoMsg.createdAtMs).toLocaleString()}
                  </span>
                </div>
                {infoMsg.payload.forwarded && (
                  <div className="flex justify-between gap-3 py-1.5 border-b cl-border">
                    <span className="cl-text-muted">Forwarded</span>
                    <span className="cl-text font-medium">
                      {(infoMsg.payload.forwardCount || 1) >= 5 ? 'Many times' : 'Yes'}
                    </span>
                  </div>
                )}
                {infoMsg.payload.editedAtMs && (
                  <div className="flex justify-between gap-3 py-1.5 border-b cl-border">
                    <span className="cl-text-muted">Edited</span>
                    <span className="cl-text font-mono tabular-nums">
                      {new Date(infoMsg.payload.editedAtMs).toLocaleString()}
                    </span>
                  </div>
                )}
                <div className="flex justify-between gap-3 py-1.5 border-b cl-border">
                  <span className="cl-text-muted">Encryption</span>
                  <span className="cl-accent-text font-mono">AES-GCM-256 E2EE</span>
                </div>
                {infoMsg.expiresAtMs > 0 && (
                  <div className="flex justify-between gap-3 py-1.5 border-b cl-border">
                    <span className="cl-text-muted">Expires in</span>
                    <span className="cl-accent-text font-mono tabular-nums">
                      {formatRemainingTime(infoMsg.expiresAtMs, nowMs)}
                    </span>
                  </div>
                )}

                {otherMembers.length > 0 && (
                  <>
                    <div className="pt-1 space-y-1.5 border-b cl-border pb-2.5">
                      <div className="flex items-center gap-1.5 text-sky-600 dark:text-sky-400 font-semibold">
                        <CheckCheck className="w-3.5 h-3.5" />
                        <span>Read by ({readByMembers.length})</span>
                      </div>
                      {!readReceipts ? (
                        <p className="text-[11px] cl-text-muted">
                          Read receipts are turned off in privacy settings.
                        </p>
                      ) : readByMembers.length === 0 ? (
                        <p className="text-[11px] cl-text-muted">Not read yet</p>
                      ) : (
                        readByMembers.map((m) => (
                          <div key={m.uid} className="flex items-center justify-between gap-2 cl-text">
                            <span className="truncate font-medium">{m.displayName}</span>
                            <span className="text-[11px] cl-text-muted font-mono tabular-nums shrink-0">
                              {m.lastReadAtMs
                                ? new Date(m.lastReadAtMs).toLocaleTimeString([], {
                                    hour: '2-digit',
                                    minute: '2-digit',
                                  })
                                : 'Read'}
                            </span>
                          </div>
                        ))
                      )}
                    </div>

                    <div className="pt-0.5 space-y-1.5 border-b cl-border pb-2.5">
                      <div className="flex items-center gap-1.5 cl-text-muted font-semibold">
                        <CheckCheck className="w-3.5 h-3.5" />
                        <span>Delivered to ({deliveredMembers.length})</span>
                      </div>
                      {deliveredMembers.length === 0 ? (
                        <p className="text-[11px] cl-text-muted">
                          {readByMembers.length === otherMembers.length
                            ? 'Read by everyone'
                            : 'Waiting for delivery'}
                        </p>
                      ) : (
                        deliveredMembers.map((m) => (
                          <div key={m.uid} className="flex items-center justify-between gap-2 cl-text">
                            <span className="truncate">{m.displayName}</span>
                            <span className="text-[11px] cl-text-muted shrink-0">
                              {onlineStatusByUid[m.uid] ? 'Online' : 'Delivered'}
                            </span>
                          </div>
                        ))
                      )}
                    </div>
                  </>
                )}

                {(reactionsByMsg[infoMsg.messageId] || []).length > 0 && (
                  <div className="pt-1 space-y-1.5">
                    <span className="cl-text-muted block">Reactions</span>
                    {(reactionsByMsg[infoMsg.messageId] || []).map((r) => (
                      <div key={r.reactionId} className="flex items-center justify-between cl-text">
                        <span>{r.userName}</span>
                        <span>{r.emoji}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        );
      })()}

      {/* Multi-Chat / Multi-Message Forward Modal */}
      {forwardMsgs && forwardMsgs.length > 0 && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => {
            if (forwardingBatch) return;
            setForwardMsgs(null);
            setSelectedForwardChatIds([]);
            setForwardSearch('');
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md cl-surface border cl-border rounded-t-3xl sm:rounded-2xl overflow-hidden flex flex-col max-h-[85dvh] shadow-2xl"
          >
            <div className="px-5 py-4 border-b cl-border flex items-center justify-between">
              <div className="min-w-0">
                <h3 className="font-display text-sm font-bold cl-text">
                  Forward {forwardMsgs.length > 1 ? `${forwardMsgs.length} Messages` : 'Message'} To
                </h3>
                <p className="text-[11px] cl-text-muted truncate mt-0.5">
                  {forwardMsgs.length > 1
                    ? `${forwardMsgs.length} items selected`
                    : forwardMsgs[0].payload.text ||
                      forwardMsgs[0].payload.fileName ||
                      `${forwardMsgs[0].kind} message`}
                </p>
              </div>
              <button
                type="button"
                disabled={forwardingBatch}
                onClick={() => {
                  setForwardMsgs(null);
                  setSelectedForwardChatIds([]);
                  setForwardSearch('');
                }}
                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg cl-text-muted hover:cl-text disabled:opacity-40"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-3 border-b cl-border">
              <input
                type="text"
                value={forwardSearch}
                onChange={(e) => setForwardSearch(e.target.value)}
                placeholder="Search chats..."
                autoFocus
                className="w-full min-h-[40px] cl-surface-2 border cl-border rounded-xl px-3 text-[15px] sm:text-sm cl-text placeholder:text-slate-500 focus:outline-none"
              />
            </div>
            <div className="flex-1 overflow-y-auto divide-y cl-border">
              {allInbox
                .filter((target) => {
                  if (target.peerUid && blockedUids?.has(target.peerUid)) return false;
                  const q = forwardSearch.trim().toLowerCase();
                  return !q || target.title.toLowerCase().includes(q);
                })
                .map((target) => {
                  const isChecked = selectedForwardChatIds.includes(target.chatId);
                  return (
                    <button
                      key={target.chatId}
                      type="button"
                      disabled={forwardingBatch}
                      onClick={() => {
                        setSelectedForwardChatIds((prev) =>
                          prev.includes(target.chatId)
                            ? prev.filter((id) => id !== target.chatId)
                            : [...prev, target.chatId],
                        );
                      }}
                      className={`w-full px-4 py-3 flex items-center justify-between gap-3 text-left transition-colors ${
                        isChecked
                          ? 'cl-accent-soft'
                          : 'hover:bg-black/5 dark:hover:bg-white/[0.04]'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <Avatar
                          src={target.avatarUrl}
                          name={target.title}
                          size="md"
                          isGroup={target.type === 'group'}
                        />
                        <div className="min-w-0">
                          <span className="text-sm font-medium cl-text truncate block">
                            {target.title}
                          </span>
                          <span className="text-[11px] cl-text-muted capitalize">
                            {target.chatId === `notes_${currentUser.uid}`
                              ? 'Notes to self'
                              : target.type}
                          </span>
                        </div>
                      </div>
                      <span
                        className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 transition-colors ${
                          isChecked
                            ? 'cl-accent-bg border-transparent'
                            : 'cl-border cl-surface-2'
                        }`}
                      >
                        {isChecked && <Check className="w-3.5 h-3.5" />}
                      </span>
                    </button>
                  );
                })}
            </div>
            <div className="p-3.5 border-t cl-border cl-surface flex items-center justify-between gap-3 pb-[max(0.875rem,env(safe-area-inset-bottom))]">
              <span className="text-xs cl-text-muted truncate">
                {selectedForwardChatIds.length === 0
                  ? 'Select one or more chats'
                  : `${selectedForwardChatIds.length} chat${selectedForwardChatIds.length === 1 ? '' : 's'} selected`}
              </span>
              <button
                type="button"
                disabled={selectedForwardChatIds.length === 0 || forwardingBatch}
                onClick={async () => {
                  if (!forwardMsgs || selectedForwardChatIds.length === 0) return;
                  setForwardingBatch(true);
                  try {
                    if (onForwardMessages) {
                      await onForwardMessages(selectedForwardChatIds, forwardMsgs);
                    } else {
                      for (const tid of selectedForwardChatIds) {
                        for (const item of forwardMsgs) {
                          await onForwardMessage(tid, item);
                        }
                      }
                    }
                    setForwardMsgs(null);
                    setSelectedForwardChatIds([]);
                    setForwardSearch('');
                  } finally {
                    setForwardingBatch(false);
                  }
                }}
                className="min-h-[40px] px-4 rounded-xl cl-accent-bg disabled:opacity-40 text-xs font-semibold flex items-center gap-1.5 shrink-0 shadow-xs"
              >
                {forwardingBatch ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Forwarding...</span>
                  </>
                ) : (
                  <>
                    <Forward className="w-3.5 h-3.5" />
                    <span>
                      Forward
                      {selectedForwardChatIds.length > 0 ? ` (${selectedForwardChatIds.length})` : ''}
                    </span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Create Encrypted Poll Modal */}
      {showPollModal && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setShowPollModal(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md cl-surface border cl-border rounded-t-3xl sm:rounded-2xl overflow-hidden flex flex-col max-h-[88dvh] shadow-2xl"
          >
            <div className="px-5 py-4 border-b cl-border flex items-center justify-between">
              <div className="flex items-center gap-2">
                <BarChart3 className="w-4 h-4 cl-accent-text" />
                <h3 className="font-display text-sm font-bold cl-text">Create Poll</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowPollModal(false)}
                className="min-h-[36px] min-w-[36px] rounded-lg cl-text-muted hover:cl-text flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 overflow-y-auto">
              <div>
                <label className="block text-xs font-medium cl-text-muted mb-1.5">
                  Question
                </label>
                <input
                  type="text"
                  value={pollQuestion}
                  onChange={(e) => setPollQuestion(e.target.value)}
                  maxLength={180}
                  autoFocus
                  placeholder="Ask a question..."
                  className="w-full min-h-[42px] cl-surface-2 border cl-border focus:border-[var(--cl-accent)] rounded-xl px-3.5 text-[15px] sm:text-sm cl-text focus:outline-none"
                />
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-medium cl-text-muted">Options</label>
                  <span className="text-[11px] font-mono tabular-nums cl-text-subtle">
                    {pollOptions.length}/8
                  </span>
                </div>
                {pollOptions.map((opt, idx) => (
                  <div key={idx} className="flex items-center gap-2">
                    <input
                      type="text"
                      value={opt}
                      onChange={(e) =>
                        setPollOptions((prev) =>
                          prev.map((item, i) => (i === idx ? e.target.value : item)),
                        )
                      }
                      maxLength={80}
                      placeholder={`Option ${idx + 1}`}
                      className="flex-1 min-h-[40px] cl-surface-2 border cl-border focus:border-[var(--cl-accent)] rounded-xl px-3 text-[15px] sm:text-sm cl-text focus:outline-none"
                    />
                    {pollOptions.length > 2 && (
                      <button
                        type="button"
                        onClick={() =>
                          setPollOptions((prev) => prev.filter((_, i) => i !== idx))
                        }
                        aria-label="Remove option"
                        className="min-h-[38px] min-w-[38px] rounded-lg cl-text-muted hover:text-rose-500 flex items-center justify-center"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                ))}
                {pollOptions.length < 8 && (
                  <button
                    type="button"
                    onClick={() => setPollOptions((prev) => [...prev, ''])}
                    className="min-h-[38px] px-3 rounded-xl cl-surface-2 border cl-border hover:opacity-85 text-xs font-medium cl-accent-text flex items-center gap-1.5"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add option</span>
                  </button>
                )}
              </div>

              <label className="flex items-center justify-between gap-3 py-1 cursor-pointer">
                <div>
                  <p className="text-xs font-medium cl-text">Allow multiple answers</p>
                  <p className="text-[11px] cl-text-muted">
                    Members can pick more than one option
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={pollAllowMultiple}
                  onChange={(e) => setPollAllowMultiple(e.target.checked)}
                  className="w-5 h-5 accent-[var(--cl-accent)] rounded"
                />
              </label>
            </div>

            <div className="px-5 py-3.5 pb-[max(0.875rem,env(safe-area-inset-bottom))] border-t cl-border flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowPollModal(false)}
                className="min-h-[40px] px-4 rounded-xl cl-surface-2 border cl-border text-xs font-medium cl-text"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSendPoll}
                disabled={
                  !pollQuestion.trim() ||
                  pollOptions.map((o) => o.trim()).filter(Boolean).length < 2 ||
                  sending
                }
                className="min-h-[40px] px-5 rounded-xl cl-accent-bg disabled:opacity-45 text-xs font-semibold flex items-center gap-1.5"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Send Poll</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Create Encrypted Event Modal */}
      {showEventModal && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setShowEventModal(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md cl-surface border cl-border rounded-t-3xl sm:rounded-2xl overflow-hidden flex flex-col max-h-[88dvh] shadow-2xl"
          >
            <div className="px-5 py-4 border-b cl-border flex items-center justify-between">
              <div className="flex items-center gap-2">
                <CalendarPlus className="w-4 h-4 cl-accent-text" />
                <h3 className="font-display text-sm font-bold cl-text">Create Event</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowEventModal(false)}
                className="min-h-[36px] min-w-[36px] rounded-lg cl-text-muted hover:cl-text flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 overflow-y-auto">
              <div>
                <label className="block text-xs font-medium cl-text-muted mb-1.5">
                  Event Name
                </label>
                <input
                  type="text"
                  value={eventTitle}
                  onChange={(e) => setEventTitle(e.target.value)}
                  maxLength={120}
                  autoFocus
                  placeholder="Weekly Sync, Dinner, Watch Party..."
                  className="w-full min-h-[42px] cl-surface-2 border cl-border focus:border-[var(--cl-accent)] rounded-xl px-3.5 text-[15px] sm:text-sm cl-text focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium cl-text-muted mb-1.5">
                  Date &amp; Time
                </label>
                <div className="relative">
                  <Clock className="w-4 h-4 cl-text-subtle absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="datetime-local"
                    value={eventDateTime}
                    onChange={(e) => setEventDateTime(e.target.value)}
                    className="w-full min-h-[42px] cl-surface-2 border cl-border focus:border-[var(--cl-accent)] rounded-xl pl-10 pr-3.5 text-[15px] sm:text-sm cl-text focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium cl-text-muted mb-1.5">
                  Location (optional)
                </label>
                <input
                  type="text"
                  value={eventLocation}
                  onChange={(e) => setEventLocation(e.target.value)}
                  maxLength={140}
                  placeholder="Address or meeting link"
                  className="w-full min-h-[42px] cl-surface-2 border cl-border focus:border-[var(--cl-accent)] rounded-xl px-3.5 text-[15px] sm:text-sm cl-text focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium cl-text-muted mb-1.5">
                  Description (optional)
                </label>
                <textarea
                  value={eventNotes}
                  onChange={(e) => setEventNotes(e.target.value)}
                  maxLength={300}
                  rows={2}
                  placeholder="Share agenda or details..."
                  className="w-full cl-surface-2 border cl-border focus:border-[var(--cl-accent)] rounded-xl px-3.5 py-2.5 text-[15px] sm:text-sm cl-text focus:outline-none resize-none"
                />
              </div>

              <label className="flex items-center justify-between gap-3 py-1 cursor-pointer">
                <div>
                  <p className="text-xs font-medium cl-text">Include CipherLine Call shortcut</p>
                  <p className="text-[11px] cl-text-muted">
                    Add a one-tap Call button directly inside the event card
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={eventHasCall}
                  onChange={(e) => setEventHasCall(e.target.checked)}
                  className="w-5 h-5 accent-[var(--cl-accent)] rounded"
                />
              </label>
            </div>

            <div className="px-5 py-3.5 pb-[max(0.875rem,env(safe-area-inset-bottom))] border-t cl-border flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowEventModal(false)}
                className="min-h-[40px] px-4 rounded-xl cl-surface-2 border cl-border text-xs font-medium cl-text"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSendEvent}
                disabled={!eventTitle.trim() || !eventDateTime || sending}
                className="min-h-[40px] px-5 rounded-xl cl-accent-bg disabled:opacity-45 text-xs font-semibold flex items-center gap-1.5"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Send Event</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Image Lightbox Gallery Modal */}
      {lightboxImage && (() => {
        const galleryIdx = lightboxImage.messageId
          ? lightboxGallery.findIndex((item) => item.messageId === lightboxImage.messageId)
          : -1;
        const activeMsg =
          galleryIdx >= 0
            ? lightboxGallery[galleryIdx].msg
            : lightboxImage.messageId
              ? visibleMessages.find((m) => m.messageId === lightboxImage.messageId)
              : undefined;
        const hasPrev = galleryIdx > 0;
        const hasNext = galleryIdx >= 0 && galleryIdx < lightboxGallery.length - 1;
        const openAt = (targetIdx: number) => {
          const item = lightboxGallery[targetIdx];
          if (!item) return;
          setLightboxImage({
            messageId: item.messageId,
            src: item.src,
            name: item.name,
            caption: item.caption,
          });
        };
        return (
          <div
            className="fixed inset-0 z-50 bg-black/92 backdrop-blur-sm flex flex-col items-center justify-between p-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))]"
            onClick={() => setLightboxImage(null)}
          >
            <div className="w-full max-w-5xl flex items-center justify-between pb-2 text-slate-200 gap-3">
              <div className="min-w-0">
                <span className="text-sm font-medium truncate block">{lightboxImage.name}</span>
                {galleryIdx >= 0 && lightboxGallery.length > 1 && (
                  <span className="text-[11px] text-slate-400 font-mono tabular-nums">
                    {galleryIdx + 1} of {lightboxGallery.length}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {activeMsg && (
                  <>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setLightboxImage(null);
                        setEditingMsg(null);
                        setReplyTo(activeMsg);
                        textareaRef.current?.focus();
                      }}
                      aria-label="Reply to photo"
                      title="Reply"
                      className="min-h-[40px] px-3 flex items-center gap-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-medium"
                    >
                      <Reply className="w-4 h-4" />
                      <span className="hidden sm:inline">Reply</span>
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setLightboxImage(null);
                        setForwardMsgs([activeMsg]);
                        setSelectedForwardChatIds([]);
                      }}
                      aria-label="Forward photo"
                      title="Forward"
                      className="min-h-[40px] px-3 flex items-center gap-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-medium"
                    >
                      <Forward className="w-4 h-4" />
                      <span className="hidden sm:inline">Forward</span>
                    </button>
                  </>
                )}
                <a
                  href={lightboxImage.src}
                  download={lightboxImage.name || 'encrypted-photo.jpg'}
                  onClick={(e) => e.stopPropagation()}
                  aria-label="Download image"
                  title="Download photo"
                  className="min-h-[40px] px-3 flex items-center gap-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-medium"
                >
                  <Download className="w-4 h-4" />
                  <span className="hidden sm:inline">Save</span>
                </a>
                <button
                  type="button"
                  onClick={() => setLightboxImage(null)}
                  aria-label="Close image preview"
                  className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg hover:bg-white/10"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="relative flex-1 w-full max-w-5xl flex items-center justify-center min-h-0">
              {hasPrev && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    openAt(galleryIdx - 1);
                  }}
                  aria-label="Previous photo"
                  className="absolute left-2 z-10 min-h-[44px] min-w-[44px] rounded-full bg-black/60 hover:bg-black/80 text-white border border-white/15 flex items-center justify-center"
                >
                  <ChevronLeft className="w-5 h-5" />
                </button>
              )}
              <img
                src={lightboxImage.src}
                alt={lightboxImage.name}
                referrerPolicy="no-referrer"
                className="max-h-[76vh] max-w-full rounded-xl object-contain border border-white/10"
                onClick={(e) => e.stopPropagation()}
              />
              {hasNext && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    openAt(galleryIdx + 1);
                  }}
                  aria-label="Next photo"
                  className="absolute right-2 z-10 min-h-[44px] min-w-[44px] rounded-full bg-black/60 hover:bg-black/80 text-white border border-white/15 flex items-center justify-center"
                >
                  <ChevronRight className="w-5 h-5" />
                </button>
              )}
            </div>

            {lightboxImage.caption ? (
              <p
                onClick={(e) => e.stopPropagation()}
                className="mt-2 max-w-2xl text-center text-xs sm:text-sm text-slate-200 px-3 py-1.5 rounded-lg bg-white/10"
              >
                {lightboxImage.caption}
              </p>
            ) : (
              <div className="h-2" />
            )}
          </div>
        );
      })()}

      {/* WhatsApp-style Delete Confirmation Modal (Delete for me / Delete for everyone) */}
      {deleteDialogMsgs && deleteDialogMsgs.length > 0 && (() => {
        const canDeleteForEveryone = deleteDialogMsgs.every(
          (m) => m.senderId === currentUser.uid && !m.isDeleted,
        );
        return (
          <div
            className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
            onClick={() => {
              if (!deletingDialog) setDeleteDialogMsgs(null);
            }}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-sm cl-surface border cl-border rounded-t-3xl sm:rounded-2xl p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] space-y-4 shadow-2xl"
            >
              <div className="space-y-1">
                <h3 className="font-display text-sm font-bold cl-text">
                  Delete{' '}
                  {deleteDialogMsgs.length > 1
                    ? `${deleteDialogMsgs.length} messages?`
                    : 'message?'}
                </h3>
                <p className="text-xs cl-text-muted leading-relaxed">
                  {canDeleteForEveryone
                    ? 'You can delete this for everyone in the chat or remove it from your device only.'
                    : 'This will remove the selected message from your view on this device.'}
                </p>
              </div>
              <div className="flex flex-col gap-2">
                {canDeleteForEveryone && (
                  <button
                    type="button"
                    disabled={deletingDialog}
                    onClick={() => handleDeleteForEveryone(deleteDialogMsgs)}
                    className="w-full min-h-[42px] px-4 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold flex items-center justify-center gap-2 disabled:opacity-50"
                  >
                    {deletingDialog ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>Deleting...</span>
                      </>
                    ) : (
                      <span>Delete for everyone</span>
                    )}
                  </button>
                )}
                <button
                  type="button"
                  disabled={deletingDialog}
                  onClick={() => handleDeleteForMe(deleteDialogMsgs)}
                  className="w-full min-h-[42px] px-4 rounded-xl cl-surface-2 border cl-border hover:bg-black/5 dark:hover:bg-white/[0.06] text-xs font-semibold text-rose-600 dark:text-rose-300"
                >
                  Delete for me
                </button>
                <button
                  type="button"
                  disabled={deletingDialog}
                  onClick={() => setDeleteDialogMsgs(null)}
                  className="w-full min-h-[40px] px-4 rounded-xl border cl-border text-xs font-medium cl-text hover:bg-black/5 dark:hover:bg-white/[0.06]"
                >
                  Cancel
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* View-Once Private Photo Viewer (No download, clears on close) */}
      {viewOnceLightbox && (
        <div
          className="fixed inset-0 z-50 bg-black/95 backdrop-blur-sm flex flex-col items-center justify-between p-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))]"
          onClick={closeViewOnceLightbox}
        >
          <div className="w-full max-w-3xl flex items-center justify-between gap-3 text-slate-200">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="w-7 h-7 rounded-full border-2 border-dashed border-emerald-400 text-xs font-mono font-bold text-emerald-300 flex items-center justify-center shrink-0">
                1
              </span>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-white truncate">View-Once Photo</p>
                <p className="text-[11px] text-slate-400 truncate">
                  Disappears permanently once you close this view
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={closeViewOnceLightbox}
              aria-label="Close view-once photo"
              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-full bg-white/10 hover:bg-white/20 text-white"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <img
            src={viewOnceLightbox.src}
            alt={viewOnceLightbox.name}
            referrerPolicy="no-referrer"
            onContextMenu={(e) => e.preventDefault()}
            className="max-h-[75vh] max-w-full rounded-2xl object-contain border border-white/10 select-none"
            onClick={(e) => e.stopPropagation()}
          />

          <div className="max-w-xl w-full text-center space-y-1">
            {viewOnceLightbox.caption && (
              <p className="text-sm text-white font-medium">{viewOnceLightbox.caption}</p>
            )}
            <p className="text-[11px] text-slate-400">Encrypted · View-once protected</p>
          </div>
        </div>
      )}

      {/* Share Location Modal */}
      {showLocationModal && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setShowLocationModal(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md cl-surface border cl-border rounded-t-3xl sm:rounded-2xl overflow-hidden flex flex-col max-h-[88dvh] shadow-2xl"
          >
            <div className="px-5 py-4 border-b cl-border flex items-center justify-between">
              <div className="flex items-center gap-2">
                <MapPin className="w-4 h-4 cl-accent-text" />
                <h3 className="font-display text-sm font-bold cl-text">Share Location</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowLocationModal(false)}
                className="min-h-[36px] min-w-[36px] rounded-lg cl-text-muted hover:cl-text flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 overflow-y-auto">
              <div className="relative h-32 rounded-2xl border cl-border overflow-hidden cl-pattern-weave bg-gradient-to-br from-emerald-500/15 via-sky-500/10 to-transparent flex flex-col items-center justify-center gap-2">
                <div className="w-11 h-11 rounded-full cl-accent-bg flex items-center justify-center shadow-lg">
                  {locLoading ? (
                    <Loader2 className="w-5 h-5 animate-spin" />
                  ) : (
                    <MapPin className="w-5 h-5" />
                  )}
                </div>
                <p className="text-xs font-mono tabular-nums cl-text font-medium">
                  {locLoading
                    ? 'Detecting current GPS coordinates...'
                    : locLat && locLng
                      ? `${locLat}, ${locLng}`
                      : 'Coordinates needed'}
                </p>
                <button
                  type="button"
                  onClick={detectCurrentLocation}
                  disabled={locLoading}
                  className="absolute top-2.5 right-2.5 min-h-[30px] px-2.5 rounded-lg cl-surface border cl-border text-[11px] font-medium cl-text flex items-center gap-1 hover:opacity-85 disabled:opacity-50"
                >
                  <RefreshCw className={`w-3 h-3 ${locLoading ? 'animate-spin' : ''}`} />
                  <span>Refresh GPS</span>
                </button>
              </div>

              {locError && (
                <p className="text-xs text-rose-500 dark:text-rose-300 bg-rose-500/10 border border-rose-500/20 rounded-xl px-3 py-2">
                  {locError}
                </p>
              )}

              <div>
                <label className="block text-xs font-medium cl-text-muted mb-1">
                  Location Label
                </label>
                <input
                  type="text"
                  value={locLabel}
                  onChange={(e) => setLocLabel(e.target.value)}
                  maxLength={80}
                  placeholder="e.g. Coffee Shop, Office Entrance..."
                  className="w-full min-h-[40px] cl-surface-2 border cl-border focus:border-[var(--cl-accent)] rounded-xl px-3 text-[15px] sm:text-sm cl-text focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] font-medium cl-text-muted mb-1">
                    Latitude
                  </label>
                  <input
                    type="text"
                    value={locLat}
                    onChange={(e) => setLocLat(e.target.value)}
                    placeholder="37.7749"
                    className="w-full min-h-[38px] cl-surface-2 border cl-border rounded-xl px-3 text-xs font-mono cl-text focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium cl-text-muted mb-1">
                    Longitude
                  </label>
                  <input
                    type="text"
                    value={locLng}
                    onChange={(e) => setLocLng(e.target.value)}
                    placeholder="-122.4194"
                    className="w-full min-h-[38px] cl-surface-2 border cl-border rounded-xl px-3 text-xs font-mono cl-text focus:outline-none"
                  />
                </div>
              </div>
            </div>

            <div className="px-5 py-3.5 pb-[max(0.875rem,env(safe-area-inset-bottom))] border-t cl-border flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowLocationModal(false)}
                className="min-h-[40px] px-4 rounded-xl cl-surface-2 border cl-border text-xs font-medium cl-text"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSendLocation}
                disabled={sending || !locLat.trim() || !locLng.trim()}
                className="min-h-[40px] px-5 rounded-xl cl-accent-bg disabled:opacity-45 text-xs font-semibold flex items-center gap-1.5"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Send Location</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Clear Chat Confirmation Modal */}
      {showClearConfirm && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setShowClearConfirm(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm cl-surface border cl-border rounded-t-3xl sm:rounded-2xl p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] space-y-4 shadow-2xl"
          >
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-rose-500/12 border border-rose-500/25 flex items-center justify-center text-rose-500 dark:text-rose-300 shrink-0">
                <Eraser className="w-4 h-4" />
              </div>
              <div>
                <h3 className="font-display text-sm font-bold cl-text">Clear this chat?</h3>
                <p className="text-[11px] cl-text-muted">Only clears messages on your account</p>
              </div>
            </div>
            <p className="text-xs cl-text-muted leading-relaxed">
              Messages up to now will be cleared from your view of{' '}
              <span className="font-semibold cl-text">{chatTitle}</span>. You will stay in the
              chat, and new messages will appear normally.
            </p>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowClearConfirm(false)}
                className="min-h-[40px] px-4 rounded-xl cl-surface-2 border cl-border text-xs font-medium cl-text"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={clearingChat}
                onClick={async () => {
                  setClearingChat(true);
                  try {
                    await clearChatHistoryForUser(currentUser.uid, chatId);
                    setShowClearConfirm(false);
                  } finally {
                    setClearingChat(false);
                  }
                }}
                className="min-h-[40px] px-4 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold"
              >
                {clearingChat ? 'Clearing...' : 'Clear Chat'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Payment / Booking Request Modal */}
      {showPaymentModal && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setShowPaymentModal(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md cl-surface border cl-border rounded-t-3xl sm:rounded-2xl overflow-hidden shadow-2xl"
          >
            <div className="px-5 py-4 border-b cl-border flex items-center justify-between">
              <div className="flex items-center gap-2">
                <CreditCard className="w-4 h-4 cl-accent-text" />
                <h3 className="font-display text-sm font-bold cl-text">
                  Send Payment or Booking Request
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowPaymentModal(false)}
                className="min-h-[34px] min-w-[34px] rounded-xl cl-text-muted flex items-center justify-center"
                aria-label="Close payment request modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-3.5 max-h-[75dvh] overflow-y-auto">
              {((myEntitlement?.businessCatalogItems?.length ?? 0) > 0 ||
                (myEntitlement?.bookingRateUsd ?? 0) > 0 ||
                (myEntitlement?.creatorPaidCallRateUsd ?? 0) > 0) && (
                <div className="space-y-1.5 pb-2 border-b cl-border">
                  <p className="text-[11px] font-medium cl-text-muted">
                    Insert from My Catalog &amp; Rates
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {(myEntitlement?.bookingRateUsd ?? 0) > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setPayTitle('Standard Session / Consultation');
                          setPayAmount(String(myEntitlement?.bookingRateUsd));
                          setPayKind('booking');
                        }}
                        className="px-2.5 py-1 rounded-lg cl-surface-2 border cl-border hover:border-[var(--cl-accent)] text-[11px] font-medium cl-text"
                      >
                        Session (${myEntitlement?.bookingRateUsd.toFixed(2)})
                      </button>
                    )}
                    {(myEntitlement?.creatorPaidCallRateUsd ?? 0) > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setPayTitle('Paid 1:1 Creator Call');
                          setPayAmount(String(myEntitlement?.creatorPaidCallRateUsd));
                          setPayKind('paid_call');
                        }}
                        className="px-2.5 py-1 rounded-lg cl-surface-2 border cl-border hover:border-[var(--cl-accent)] text-[11px] font-medium cl-text"
                      >
                        Paid 1:1 Call (${(myEntitlement?.creatorPaidCallRateUsd ?? 0).toFixed(2)})
                      </button>
                    )}
                    {(myEntitlement?.businessCatalogItems || [])
                      .filter((c) => c.inStock)
                      .slice(0, 6)
                      .map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => {
                            setPayTitle(item.title);
                            setPayAmount(String(item.priceUsd));
                            setPayKind('product_order');
                            setPayNote(item.description || '');
                          }}
                          className="px-2.5 py-1 rounded-lg cl-surface-2 border cl-border hover:border-[var(--cl-accent)] text-[11px] font-medium cl-text"
                        >
                          {item.title} (${item.priceUsd.toFixed(2)})
                        </button>
                      ))}
                  </div>
                </div>
              )}

              <div>
                <label className="block text-[11px] font-medium cl-text-muted mb-1">Title</label>
                <input
                  type="text"
                  value={payTitle}
                  onChange={(e) => setPayTitle(e.target.value)}
                  maxLength={100}
                  placeholder="e.g. Design Consultation or Product Order"
                  className="w-full min-h-[40px] cl-surface-2 border cl-border rounded-xl px-3 text-sm cl-text focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-medium cl-text-muted mb-1">
                    Amount (USD)
                  </label>
                  <input
                    type="number"
                    min="0.5"
                    max="50000"
                    step="0.5"
                    value={payAmount}
                    onChange={(e) => setPayAmount(e.target.value)}
                    className="w-full min-h-[40px] cl-surface-2 border cl-border rounded-xl px-3 text-sm font-mono cl-text focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium cl-text-muted mb-1">Type</label>
                  <select
                    value={payKind}
                    onChange={(e) =>
                      setPayKind(
                        e.target.value as 'invoice' | 'booking' | 'product_order' | 'paid_call',
                      )
                    }
                    className="w-full min-h-[40px] cl-surface-2 border cl-border rounded-xl px-3 text-sm cl-text focus:outline-none"
                  >
                    <option value="invoice">Invoice</option>
                    <option value="booking">Booking</option>
                    <option value="product_order">Product Order</option>
                    <option value="paid_call">Paid Call</option>
                  </select>
                </div>
              </div>

              {isGroup && members.filter((m) => m.uid !== currentUser.uid).length > 0 && (
                <div>
                  <label className="block text-[11px] font-medium cl-text-muted mb-1">
                    Billed Recipient
                  </label>
                  <select
                    value={payRecipientUid}
                    onChange={(e) => setPayRecipientUid(e.target.value)}
                    className="w-full min-h-[40px] cl-surface-2 border cl-border rounded-xl px-3 text-sm cl-text focus:outline-none"
                  >
                    {members
                      .filter((m) => m.uid !== currentUser.uid)
                      .map((m) => (
                        <option key={m.uid} value={m.uid}>
                          {m.displayName}
                        </option>
                      ))}
                  </select>
                </div>
              )}

              <div>
                <label className="block text-[11px] font-medium cl-text-muted mb-1">
                  Optional Checkout / UPI Link
                </label>
                <input
                  type="text"
                  value={payUrl}
                  onChange={(e) => setPayUrl(e.target.value)}
                  placeholder="https://... or upi://pay?pa=..."
                  className="w-full min-h-[40px] cl-surface-2 border cl-border rounded-xl px-3 text-xs font-mono cl-text focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium cl-text-muted mb-1">Notes</label>
                <textarea
                  rows={2}
                  value={payNote}
                  onChange={(e) => setPayNote(e.target.value)}
                  maxLength={240}
                  placeholder="Delivery timeline, meeting slot, or payment instructions..."
                  className="w-full cl-surface-2 border cl-border rounded-xl px-3 py-2 text-xs cl-text focus:outline-none"
                />
              </div>

              <p className="text-[11px] cl-text-muted font-mono tabular-nums">
                Platform fee: {monetizationConfig.transactionFeePct}% · Estimated net: $
                {(
                  (Number(payAmount) || 0) *
                  (1 - monetizationConfig.transactionFeePct / 100)
                ).toFixed(2)}
              </p>

              {payError && <p className="text-xs text-rose-500">{payError}</p>}
            </div>

            <div className="px-5 py-3.5 pb-[max(0.875rem,env(safe-area-inset-bottom))] border-t cl-border flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowPaymentModal(false)}
                className="min-h-[40px] px-4 rounded-xl cl-surface-2 border cl-border text-xs font-medium cl-text"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSendPaymentRequest}
                disabled={sending || !payTitle.trim()}
                className="min-h-[40px] px-5 rounded-xl cl-accent-bg disabled:opacity-45 text-xs font-semibold flex items-center gap-1.5"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Send Payment Card</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
