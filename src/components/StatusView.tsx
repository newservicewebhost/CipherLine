import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type ClipboardEvent,
  type DragEvent,
  type FormEvent,
} from 'react';
import {
  BadgeCheck,
  Bell,
  BellOff,
  Camera,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  CreditCard,
  Eye,
  Flag,
  Image as ImageIcon,
  Lock,
  Megaphone,
  Mic,
  Pencil,
  Plus,
  Radio,
  Search,
  Send,
  Sparkles,
  Square,
  SwitchCamera,
  Trash2,
  Type,
  Users,
  X,
} from 'lucide-react';
import {
  collection,
  limit,
  onSnapshot,
  query,
  where,
} from 'firebase/firestore';
import {
  compressImageIfNeeded,
  createChannel,
  deleteChannel,
  deleteChannelPost,
  deleteStatusUpdate,
  fetchStatusViewers,
  markStatusViewed,
  postChannelUpdate,
  postStatusUpdate,
  reactToChannelPost,
  toggleFollowChannel,
} from '../lib/chatService';
import { db } from '../lib/firebase';
import {
  createOrderAndMaybeCheckout,
  DEFAULT_MONETIZATION_CONFIG,
} from '../lib/monetizationService';
import type {
  Channel,
  ChannelPost,
  DirectoryUser,
  MonetizationConfig,
  StatusPost,
  StatusView as StatusViewRecord,
} from '../lib/types';
import { Avatar } from './Avatar';
import type { MonetizationModalTab } from './MonetizationModal';
import { ReportModal } from './ReportModal';

interface StatusViewProps {
  currentUser: DirectoryUser;
  statuses: StatusPost[];
  channels: Channel[];
  blockedUids?: Set<string>;
  enableStatuses?: boolean;
  isGloballyMuted?: boolean;
  isAdmin?: boolean;
  monetizationConfig?: MonetizationConfig;
  stripeConfigured?: boolean;
  onReplyToStatus: (authorUid: string, statusPreview: string, replyText: string) => Promise<void>;
  onOpenChatWithUid?: (targetUid: string) => Promise<void> | void;
  onOpenMonetization?: (tab?: MonetizationModalTab) => void;
}

const CHANNEL_CATEGORIES: { id: Channel['category']; label: string }[] = [
  { id: 'news', label: 'News' },
  { id: 'tech', label: 'Tech' },
  { id: 'sports', label: 'Sports' },
  { id: 'lifestyle', label: 'Lifestyle' },
  { id: 'entertainment', label: 'Entertainment' },
  { id: 'community', label: 'Community' },
];

function SegmentedRingAvatar({
  src,
  name,
  segments,
  viewedFlags,
}: {
  src: string;
  name: string;
  segments: number;
  viewedFlags: boolean[];
}) {
  const count = Math.max(1, Math.min(12, segments));
  const size = 56;
  const cx = size / 2;
  const r = 25;
  const circ = 2 * Math.PI * r;
  const gap = count > 1 ? 4 : 0;
  const segLen = Math.max(4, circ / count - gap);

  return (
    <div className="relative w-14 h-14 flex items-center justify-center shrink-0">
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        className="absolute inset-0 -rotate-90 pointer-events-none"
      >
        {Array.from({ length: count }).map((_, idx) => {
          const offset = -(idx * (circ / count));
          const isViewed = viewedFlags[idx] === true;
          return (
            <circle
              key={idx}
              cx={cx}
              cy={cx}
              r={r}
              fill="none"
              strokeWidth={2.5}
              strokeLinecap="round"
              stroke={isViewed ? 'rgba(134, 150, 160, 0.45)' : 'var(--cl-accent)'}
              strokeDasharray={`${segLen} ${circ - segLen}`}
              strokeDashoffset={offset}
            />
          );
        })}
      </svg>
      <Avatar src={src} name={name} size="lg" />
    </div>
  );
}

const BG_PALETTE = [
  '#0F3D2E',
  '#134E4A',
  '#1E293B',
  '#312E81',
  '#4C1D95',
  '#701A75',
  '#7F1D1D',
  '#78350F',
];

const FONT_STYLES = [
  { key: 'sans', label: 'Modern', className: 'font-display font-semibold' },
  { key: 'serif', label: 'Classic', className: 'font-serif font-medium tracking-wide' },
  { key: 'mono', label: 'Typewriter', className: 'font-mono font-medium' },
] as const;

const STORY_QUICK_EMOJIS = ['😂', '😮', '😍', '😢', '👏', '🔥'];

function parseBgStyle(rawBg: string): { color: string; fontClass: string } {
  const [colorPart, fontPart] = (rawBg || '#0F3D2E').split('|');
  const fontObj = FONT_STYLES.find((f) => f.key === fontPart) || FONT_STYLES[0];
  return { color: colorPart || '#0F3D2E', fontClass: fontObj.className };
}

function formatRelativeTime(ts: StatusPost['createdAt']): string {
  if (!ts) return 'Just now';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts.toMillis()) / 1000));
  if (diffSec < 60) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  return `${Math.floor(diffSec / 3600)}h ago`;
}

function formatTimeLeft(expiresAtMs: number): string {
  const diffSec = Math.max(0, Math.floor((expiresAtMs - Date.now()) / 1000));
  if (diffSec < 3600) return `${Math.max(1, Math.floor(diffSec / 60))}m left`;
  return `${Math.floor(diffSec / 3600)}h left`;
}

export function StatusView({
  currentUser,
  statuses,
  channels,
  blockedUids,
  enableStatuses = true,
  isGloballyMuted = false,
  isAdmin = false,
  monetizationConfig = DEFAULT_MONETIZATION_CONFIG,
  stripeConfigured = false,
  onReplyToStatus,
  onOpenChatWithUid,
  onOpenMonetization,
}: StatusViewProps) {
  const canPostStatus = enableStatuses && !isGloballyMuted;
  const [composerMode, setComposerMode] = useState<'text' | 'image' | 'audio' | null>(null);
  const [statusText, setStatusText] = useState('');
  const [bgIndex, setBgIndex] = useState(0);
  const [fontIdx, setFontIdx] = useState(0);
  const [previewImg, setPreviewImg] = useState('');
  const [voiceDataUrl, setVoiceDataUrl] = useState('');
  const [voiceDurationSec, setVoiceDurationSec] = useState(0);
  const [recordingVoice, setRecordingVoice] = useState(false);
  const [voiceError, setVoiceError] = useState('');
  const [posting, setPosting] = useState(false);
  const [filterTab, setFilterTab] = useState<'all' | 'unseen' | 'viewed'>('all');
  const [showMutedSection, setShowMutedSection] = useState(false);

  // Channels state
  const [channelCategoryFilter, setChannelCategoryFilter] = useState<string>('all');
  const [channelSearch, setChannelSearch] = useState('');
  const [showCreateChannel, setShowCreateChannel] = useState(false);
  const [newChannelName, setNewChannelName] = useState('');
  const [newChannelDesc, setNewChannelDesc] = useState('');
  const [newChannelCategory, setNewChannelCategory] = useState<Channel['category']>('community');
  const [newChannelPaid, setNewChannelPaid] = useState(false);
  const [newChannelPrice, setNewChannelPrice] = useState('4.99');
  const [creatingChannel, setCreatingChannel] = useState(false);
  const [activeChannelId, setActiveChannelId] = useState<string | null>(null);
  const [channelPosts, setChannelPosts] = useState<ChannelPost[]>([]);
  const [channelPostText, setChannelPostText] = useState('');
  const [channelPostImage, setChannelPostImage] = useState('');
  const [postingChannelUpdate, setPostingChannelUpdate] = useState(false);
  const [subscribingChannelId, setSubscribingChannelId] = useState<string | null>(null);
  const [channelPayNotice, setChannelPayNotice] = useState('');

  // Camera capture modal for instant photo status
  const [showCameraModal, setShowCameraModal] = useState(false);
  const [cameraFacing, setCameraFacing] = useState<'user' | 'environment'>('environment');
  const [cameraError, setCameraError] = useState('');

  // Story viewer state
  const [viewerAuthorUid, setViewerAuthorUid] = useState<string | null>(null);
  const [slideIndex, setSlideIndex] = useState(0);
  const [progress, setProgress] = useState(0);
  const [paused, setPaused] = useState(false);
  const [replyText, setReplyText] = useState('');
  const [sendingReply, setSendingReply] = useState(false);
  const [viewersList, setViewersList] = useState<StatusViewRecord[]>([]);
  const [showViewersSheet, setShowViewersSheet] = useState(false);
  const [reportingSlide, setReportingSlide] = useState<StatusPost | null>(null);

  // Local viewed tracker for snappy ring indicator
  const [viewedIds, setViewedIds] = useState<Record<string, boolean>>(() => {
    try {
      return JSON.parse(localStorage.getItem('cl_viewed_statuses') || '{}') as Record<string, boolean>;
    } catch {
      return {};
    }
  });

  // Muted status contacts (WhatsApp-style)
  const [mutedUids, setMutedUids] = useState<Record<string, boolean>>(() => {
    try {
      return JSON.parse(localStorage.getItem('cl_muted_status_uids') || '{}') as Record<string, boolean>;
    } catch {
      return {};
    }
  });

  const fileRef = useRef<HTMLInputElement | null>(null);
  const channelPhotoRef = useRef<HTMLInputElement | null>(null);
  const cameraVideoRef = useRef<HTMLVideoElement | null>(null);
  const cameraStreamRef = useRef<MediaStream | null>(null);
  const voiceRecorderRef = useRef<MediaRecorder | null>(null);
  const voiceStreamRef = useRef<MediaStream | null>(null);
  const voiceChunksRef = useRef<Blob[]>([]);
  const voiceTimerRef = useRef<number | null>(null);

  const toggleMuteAuthor = (uid: string) => {
    setMutedUids((prev) => {
      const next = { ...prev };
      if (next[uid]) {
        delete next[uid];
      } else {
        next[uid] = true;
      }
      try {
        localStorage.setItem('cl_muted_status_uids', JSON.stringify(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  const activeStatuses = useMemo(() => {
    const now = Date.now();
    return statuses
      .filter((s) => s.expiresAtMs > now && !blockedUids?.has(s.uid))
      .sort((a, b) => (a.createdAt?.toMillis() ?? 0) - (b.createdAt?.toMillis() ?? 0));
  }, [statuses, blockedUids]);

  const myStatuses = useMemo(
    () => activeStatuses.filter((s) => s.uid === currentUser.uid),
    [activeStatuses, currentUser.uid],
  );

  const groupedOthers = useMemo(() => {
    const map: Record<string, { uid: string; name: string; avatar: string; items: StatusPost[] }> = {};
    for (const st of activeStatuses) {
      if (st.uid === currentUser.uid) continue;
      if (!map[st.uid]) {
        map[st.uid] = {
          uid: st.uid,
          name: st.authorName,
          avatar: st.authorAvatar,
          items: [],
        };
      }
      map[st.uid].items.push(st);
    }
    return Object.values(map).sort((a, b) => {
      const aLatest = a.items[a.items.length - 1]?.createdAt?.toMillis() ?? 0;
      const bLatest = b.items[b.items.length - 1]?.createdAt?.toMillis() ?? 0;
      return bLatest - aLatest;
    });
  }, [activeStatuses, currentUser.uid]);

  const currentStorySlides = useMemo(() => {
    if (!viewerAuthorUid) return [];
    return activeStatuses.filter((s) => s.uid === viewerAuthorUid);
  }, [activeStatuses, viewerAuthorUid]);

  const activeSlide = currentStorySlides[slideIndex] || null;

  useEffect(() => {
    if (!activeSlide) return;
    if (activeSlide.uid !== currentUser.uid) {
      markStatusViewed(activeSlide.statusId, currentUser);
      setViewedIds((prev) => {
        if (prev[activeSlide.statusId]) return prev;
        const next = { ...prev, [activeSlide.statusId]: true };
        try {
          localStorage.setItem('cl_viewed_statuses', JSON.stringify(next));
        } catch {
          // ignore
        }
        return next;
      });
    } else {
      fetchStatusViewers(activeSlide.statusId).then(setViewersList).catch(() => {});
    }
  }, [activeSlide?.statusId, currentUser.uid]);

  useEffect(() => {
    if (!activeChannelId) {
      setChannelPosts([]);
      return;
    }
    const ch = channels.find((c) => c.channelId === activeChannelId);
    const hasPaidAccess =
      !ch?.isPaidChannel ||
      ch.createdBy === currentUser.uid ||
      isAdmin ||
      Boolean(ch.paidSubscriberUids?.includes(currentUser.uid));
    if (!hasPaidAccess) {
      setChannelPosts([]);
      return;
    }
    const q = query(
      collection(db, 'channels', activeChannelId, 'posts'),
      where('channelId', '==', activeChannelId),
      limit(50),
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map((d) => d.data() as ChannelPost)
          .sort((a, b) => (b.createdAt?.toMillis() ?? 0) - (a.createdAt?.toMillis() ?? 0));
        setChannelPosts(list);
      },
      () => {},
    );
    return () => unsub();
  }, [activeChannelId, channels, currentUser.uid, isAdmin]);

  useEffect(() => {
    if (!viewerAuthorUid || !activeSlide || paused || showViewersSheet) return;
    setProgress(0);
    const intervalMs = 50;
    const durationMs = activeSlide.kind === 'audio' ? 12000 : 5500;
    const step = (intervalMs / durationMs) * 100;
    const id = window.setInterval(() => {
      setProgress((p) => {
        if (p + step >= 100) {
          if (slideIndex + 1 < currentStorySlides.length) {
            setSlideIndex((i) => i + 1);
            return 0;
          }
          setViewerAuthorUid(null);
          return 100;
        }
        return p + step;
      });
    }, intervalMs);
    return () => clearInterval(id);
  }, [viewerAuthorUid, activeSlide?.statusId, slideIndex, currentStorySlides.length, paused, showViewersSheet]);

  // Keyboard navigation in story viewer (Escape / Left / Right)
  useEffect(() => {
    if (!viewerAuthorUid) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setViewerAuthorUid(null);
        return;
      }
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setSlideIndex((i) => Math.max(0, i - 1));
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        if (slideIndex + 1 < currentStorySlides.length) {
          setSlideIndex((i) => i + 1);
        } else {
          setViewerAuthorUid(null);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [viewerAuthorUid, slideIndex, currentStorySlides.length]);

  // Camera capture lifecycle for Status photo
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
        video: { facingMode: cameraFacing, width: { ideal: 1280 }, height: { ideal: 720 } },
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
        if (!cancelled) setCameraError('Camera permission denied or no camera available.');
      });
    return () => {
      cancelled = true;
      cameraStreamRef.current?.getTracks().forEach((t) => t.stop());
      cameraStreamRef.current = null;
    };
  }, [showCameraModal, cameraFacing]);

  const handleCaptureStatusPhoto = async () => {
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
    const file = new File([blob], `status-camera-${Date.now()}.jpg`, { type: 'image/jpeg' });
    setShowCameraModal(false);
    await openImageFile(file);
  };

  const openImageFile = async (file: File) => {
    const dataUrl = await compressImageIfNeeded(file);
    setPreviewImg(dataUrl);
    setComposerMode('image');
  };

  const handleImagePick = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await openImageFile(file);
  };

  const handleDropImage = async (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    const file = Array.from(e.dataTransfer.files || []).find((f) => f.type.startsWith('image/'));
    if (file) await openImageFile(file);
  };

  const handlePasteInComposer = async (e: ClipboardEvent<HTMLTextAreaElement>) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (const item of Array.from(items)) {
      if (item.kind === 'file' && item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) {
          e.preventDefault();
          await openImageFile(file);
          return;
        }
      }
    }
  };

  const stopVoiceStatusRecording = () => {
    if (voiceTimerRef.current) {
      clearInterval(voiceTimerRef.current);
      voiceTimerRef.current = null;
    }
    if (voiceRecorderRef.current && voiceRecorderRef.current.state !== 'inactive') {
      voiceRecorderRef.current.stop();
    }
    voiceStreamRef.current?.getTracks().forEach((t) => t.stop());
    voiceStreamRef.current = null;
    setRecordingVoice(false);
  };

  const startVoiceStatusRecording = async () => {
    setVoiceError('');
    setVoiceDataUrl('');
    setVoiceDurationSec(0);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true },
      });
      voiceStreamRef.current = stream;
      voiceChunksRef.current = [];
      const recorder = new MediaRecorder(stream);
      voiceRecorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) voiceChunksRef.current.push(ev.data);
      };
      recorder.onstop = () => {
        const blob = new Blob(voiceChunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        const reader = new FileReader();
        reader.onload = () => {
          setVoiceDataUrl(String(reader.result || '').slice(0, 580000));
        };
        reader.readAsDataURL(blob);
      };

      recorder.start();
      setRecordingVoice(true);
      voiceTimerRef.current = window.setInterval(() => {
        setVoiceDurationSec((sec) => {
          if (sec + 1 >= 30) {
            stopVoiceStatusRecording();
            return 30;
          }
          return sec + 1;
        });
      }, 1000);
    } catch {
      setVoiceError('Microphone access denied or unavailable.');
    }
  };

  const handlePostStatus = async (e: FormEvent) => {
    e.preventDefault();
    if (posting) return;
    if (composerMode === 'text' && !statusText.trim()) return;
    if (composerMode === 'image' && !previewImg) return;
    if (composerMode === 'audio' && !voiceDataUrl) return;
    setPosting(true);
    try {
      const styleToken =
        (composerMode === 'text' || composerMode === 'audio') && FONT_STYLES[fontIdx].key !== 'sans'
          ? `${BG_PALETTE[bgIndex]}|${FONT_STYLES[fontIdx].key}`
          : BG_PALETTE[bgIndex];
      await postStatusUpdate({
        user: currentUser,
        kind: composerMode === 'image' ? 'image' : composerMode === 'audio' ? 'audio' : 'text',
        text: statusText,
        mediaDataUrl:
          composerMode === 'image' ? previewImg : composerMode === 'audio' ? voiceDataUrl : '',
        bgColor: styleToken,
      });
      setComposerMode(null);
      setStatusText('');
      setPreviewImg('');
      setVoiceDataUrl('');
      setVoiceDurationSec(0);
    } finally {
      setPosting(false);
    }
  };

  const handleCreateChannelSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!newChannelName.trim() || creatingChannel) return;
    setCreatingChannel(true);
    try {
      const created = await createChannel({
        currentUser,
        name: newChannelName.trim(),
        description: newChannelDesc.trim(),
        category: newChannelCategory,
        isPaidChannel: newChannelPaid,
        subscriptionPriceUsd: newChannelPaid ? Number(newChannelPrice) || 4.99 : 0,
      });
      setShowCreateChannel(false);
      setNewChannelName('');
      setNewChannelDesc('');
      setNewChannelPaid(false);
      setNewChannelPrice('4.99');
      setActiveChannelId(created.channelId);
    } finally {
      setCreatingChannel(false);
    }
  };

  const handlePickChannelPhoto = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const dataUrl = await compressImageIfNeeded(file);
    setChannelPostImage(dataUrl);
  };

  const handlePostChannelUpdateSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const activeChannel = channels.find((c) => c.channelId === activeChannelId);
    if (!activeChannel || (!channelPostText.trim() && !channelPostImage) || postingChannelUpdate) {
      return;
    }
    setPostingChannelUpdate(true);
    try {
      await postChannelUpdate({
        channel: activeChannel,
        authorUid: currentUser.uid,
        authorName: currentUser.displayName,
        kind: channelPostImage ? 'image' : 'text',
        text: channelPostText.trim(),
        mediaDataUrl: channelPostImage,
      });
      setChannelPostText('');
      setChannelPostImage('');
    } finally {
      setPostingChannelUpdate(false);
    }
  };

  const sendReplyString = async (message: string) => {
    if (!activeSlide || !message.trim() || sendingReply) return;
    setSendingReply(true);
    try {
      const snippet = activeSlide.text || 'Photo status';
      await onReplyToStatus(activeSlide.uid, snippet, message.trim());
      setReplyText('');
      setViewerAuthorUid(null);
    } finally {
      setSendingReply(false);
    }
  };

  const handleSendStatusReply = async (e: FormEvent) => {
    e.preventDefault();
    await sendReplyString(replyText);
  };

  const openViewer = (uid: string) => {
    setViewerAuthorUid(uid);
    setSlideIndex(0);
    setProgress(0);
    setShowViewersSheet(false);
    setViewersList([]);
  };

  const unmutedOthers = groupedOthers.filter((g) => !mutedUids[g.uid]);
  const mutedOthers = groupedOthers.filter((g) => Boolean(mutedUids[g.uid]));
  const recentOthers = unmutedOthers.filter((g) => g.items.some((i) => !viewedIds[i.statusId]));
  const viewedOthers = unmutedOthers.filter((g) => g.items.every((i) => viewedIds[i.statusId]));

  return (
    <div
      className="flex-1 h-full overflow-y-auto cl-canvas"
      onDragOver={(e) => e.preventDefault()}
      onDrop={handleDropImage}
    >
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={handleImagePick}
      />

      <div className="max-w-3xl mx-auto p-4 sm:p-8 space-y-6 pb-8">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b cl-border">
          <div>
            <h1 className="font-display text-2xl sm:text-[28px] font-bold tracking-tight cl-text">
              Updates
            </h1>
            <p className="text-sm cl-text-muted mt-0.5">
              Share 24-hour voice, text, or photo status stories and follow WhatsApp-style Channels.
            </p>
          </div>
          {groupedOthers.length > 0 && (
            <div className="flex items-center p-1 rounded-xl cl-surface border cl-border self-start">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'unseen', label: `Unseen (${recentOthers.length})` },
                  { id: 'viewed', label: 'Viewed' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilterTab(tab.id)}
                  className={`min-h-[34px] px-3 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors ${
                    filterTab === tab.id
                      ? 'cl-accent-bg'
                      : 'cl-text-muted hover:cl-text'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* My Status Row with Inline Quick Post Buttons */}
        <div className="cl-surface border cl-border rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-xs">
          <button
            type="button"
            onClick={() =>
              myStatuses.length > 0 ? openViewer(currentUser.uid) : setComposerMode('text')
            }
            className="flex items-center gap-3.5 min-w-0 text-left flex-1"
          >
            <div className="relative shrink-0">
              <div
                className={`p-0.5 rounded-full ${
                  myStatuses.length > 0
                    ? 'ring-2 ring-[var(--cl-accent)]'
                    : 'ring-1 ring-black/15 dark:ring-white/15'
                }`}
              >
                <Avatar src={currentUser.avatarUrl} name={currentUser.displayName} size="lg" />
              </div>
              {myStatuses.length === 0 && (
                <span className="absolute -bottom-0.5 -right-0.5 w-5 h-5 rounded-full cl-accent-bg border-2 border-[var(--cl-surface)] flex items-center justify-center">
                  <Plus className="w-3 h-3" />
                </span>
              )}
            </div>
            <div className="min-w-0">
              <p className="text-sm font-semibold cl-text">My status</p>
              <p className="text-xs cl-text-muted truncate">
                {myStatuses.length > 0
                  ? `${myStatuses.length} active update${myStatuses.length > 1 ? 's' : ''} · ${formatRelativeTime(myStatuses[myStatuses.length - 1].createdAt)} · ${formatTimeLeft(myStatuses[myStatuses.length - 1].expiresAtMs)}`
                  : 'Tap to add a 24h status update'}
              </p>
            </div>
          </button>

          <div className="flex items-center gap-2 shrink-0 flex-wrap">
            {myStatuses.length > 0 && (
              <button
                type="button"
                onClick={() => openViewer(currentUser.uid)}
                className="min-h-[40px] px-3 rounded-xl cl-surface-2 border cl-border hover:bg-black/5 dark:hover:bg-white/[0.06] text-xs font-semibold cl-text whitespace-nowrap"
              >
                View ({myStatuses.length})
              </button>
            )}
            {canPostStatus ? (
              <>
                <button
                  type="button"
                  onClick={() => setComposerMode('text')}
                  title="Post text status"
                  className="min-h-[40px] px-3 rounded-xl cl-surface-2 hover:bg-black/5 dark:hover:bg-white/[0.08] border cl-border cl-text text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Pencil className="w-3.5 h-3.5 cl-accent-text" />
                  <span>Text</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setVoiceError('');
                    setVoiceDataUrl('');
                    setVoiceDurationSec(0);
                    setComposerMode('audio');
                  }}
                  title="Record a 30s voice status"
                  className="min-h-[40px] px-3 rounded-xl cl-surface-2 hover:bg-black/5 dark:hover:bg-white/[0.08] border cl-border cl-text text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Mic className="w-3.5 h-3.5 cl-accent-text" />
                  <span>Voice</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowCameraModal(true)}
                  title="Take status photo with camera"
                  className="min-h-[40px] px-3 rounded-xl cl-surface-2 hover:bg-black/5 dark:hover:bg-white/[0.08] border cl-border cl-text text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Camera className="w-3.5 h-3.5 cl-accent-text" />
                  <span>Camera</span>
                </button>
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  title="Upload photo status from device"
                  className="min-h-[40px] px-3.5 rounded-xl cl-accent-bg text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shadow-xs"
                >
                  <ImageIcon className="w-3.5 h-3.5" />
                  <span>+ Photo</span>
                </button>
              </>
            ) : (
              <span className="px-3 py-1.5 rounded-xl bg-amber-500/10 border border-amber-500/25 text-xs font-medium text-amber-700 dark:text-amber-300">
                {isGloballyMuted ? 'Account muted by admin' : 'Status posting paused by admin'}
              </span>
            )}
          </div>
        </div>

        {/* Recent Updates */}
        {(filterTab === 'all' || filterTab === 'unseen') && (
          <div className="space-y-3">
            <h2 className="text-xs font-semibold cl-text-muted">Recent updates</h2>
            {recentOthers.length === 0 ? (
              <div className="p-6 rounded-2xl cl-surface border cl-border text-center space-y-2 shadow-xs">
                <p className="text-sm font-medium cl-text">No unseen contact updates right now</p>
                <p className="text-xs cl-text-muted">
                  When your contacts post 24-hour status stories, their multi-arc rings appear here.
                </p>
              </div>
            ) : (
              <div className="cl-surface border cl-border rounded-2xl divide-y cl-border shadow-xs">
                {recentOthers.map((group) => {
                  const latest = group.items[group.items.length - 1];
                  return (
                    <button
                      key={group.uid}
                      type="button"
                      onClick={() => openViewer(group.uid)}
                      className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-black/[0.03] dark:hover:bg-white/[0.03] transition-colors"
                    >
                      <div className="flex items-center gap-3.5 min-w-0">
                        <SegmentedRingAvatar
                          src={group.avatar}
                          name={group.name}
                          segments={group.items.length}
                          viewedFlags={group.items.map((item) => Boolean(viewedIds[item.statusId]))}
                        />
                        <div className="min-w-0">
                          <p className="text-sm font-semibold cl-text truncate">{group.name}</p>
                          <p className="text-xs cl-text-muted flex items-center gap-1.5 flex-wrap">
                            <span>{formatRelativeTime(latest.createdAt)}</span>
                            <span aria-hidden="true">·</span>
                            <span>
                              {group.items.length} update{group.items.length > 1 ? 's' : ''}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="cl-accent-text font-medium tabular-nums">
                              {formatTimeLeft(latest.expiresAtMs)}
                            </span>
                          </p>
                        </div>
                      </div>
                      <ChevronRight className="w-4 h-4 cl-text-subtle shrink-0" />
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Viewed Updates */}
        {(filterTab === 'all' || filterTab === 'viewed') && viewedOthers.length > 0 && (
          <div className="space-y-3">
            <h2 className="text-xs font-semibold cl-text-muted">Viewed updates</h2>
            <div className="cl-surface border cl-border rounded-2xl divide-y cl-border shadow-xs">
              {viewedOthers.map((group) => {
                const latest = group.items[group.items.length - 1];
                return (
                  <button
                    key={group.uid}
                    type="button"
                    onClick={() => openViewer(group.uid)}
                    className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-black/[0.03] dark:hover:bg-white/[0.03] transition-colors"
                  >
                    <div className="flex items-center gap-3.5 min-w-0">
                      <SegmentedRingAvatar
                        src={group.avatar}
                        name={group.name}
                        segments={group.items.length}
                        viewedFlags={group.items.map(() => true)}
                      />
                      <div className="min-w-0">
                        <p className="text-sm font-medium cl-text truncate">{group.name}</p>
                        <p className="text-xs cl-text-subtle">
                          {formatRelativeTime(latest.createdAt)} · {formatTimeLeft(latest.expiresAtMs)}
                        </p>
                      </div>
                    </div>
                    <ChevronRight className="w-4 h-4 cl-text-subtle shrink-0" />
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Muted Updates (Collapsible, WhatsApp-style) */}
        {mutedOthers.length > 0 && (
          <div className="space-y-2.5">
            <button
              type="button"
              onClick={() => setShowMutedSection((v) => !v)}
              className="w-full flex items-center justify-between px-1 py-1 text-xs font-semibold cl-text-muted hover:cl-text"
            >
              <span>Muted updates ({mutedOthers.length})</span>
              <ChevronDown
                className={`w-4 h-4 transition-transform ${showMutedSection ? 'rotate-180' : ''}`}
              />
            </button>
            {showMutedSection && (
              <div className="cl-surface border cl-border rounded-2xl divide-y cl-border shadow-xs opacity-80">
                {mutedOthers.map((group) => {
                  const latest = group.items[group.items.length - 1];
                  return (
                    <div
                      key={group.uid}
                      className="px-4 py-3 flex items-center justify-between gap-3"
                    >
                      <button
                        type="button"
                        onClick={() => openViewer(group.uid)}
                        className="flex items-center gap-3.5 min-w-0 flex-1 text-left"
                      >
                        <div className="p-0.5 rounded-full ring-2 ring-slate-400/40 dark:ring-slate-600">
                          <Avatar src={group.avatar} name={group.name} size="md" />
                        </div>
                        <div className="min-w-0">
                          <p className="text-sm font-medium cl-text truncate">{group.name}</p>
                          <p className="text-xs cl-text-subtle">
                            {formatRelativeTime(latest.createdAt)} · {formatTimeLeft(latest.expiresAtMs)}
                          </p>
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => toggleMuteAuthor(group.uid)}
                        className="min-h-[34px] px-3 rounded-lg cl-surface-2 border cl-border text-xs font-semibold cl-accent-text hover:opacity-85 shrink-0"
                      >
                        Unmute
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* WhatsApp-Style Channels Section */}
        <div className="space-y-3 pt-4 border-t cl-border">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-lg font-bold cl-text flex items-center gap-2">
                <Radio className="w-4 h-4 cl-accent-text" />
                <span>Channels</span>
              </h2>
              <p className="text-xs cl-text-muted">
                Stay updated on topics you care about · Private followers list
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0 flex-wrap">
              {onOpenMonetization && (
                <button
                  type="button"
                  onClick={() => onOpenMonetization('channels')}
                  className="min-h-[38px] px-3 rounded-xl cl-surface-2 border cl-border hover:opacity-85 text-xs font-semibold cl-text flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Sparkles className="w-3.5 h-3.5 cl-accent-text" />
                  <span>Creator Studio</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowCreateChannel(true)}
                className="min-h-[38px] px-3.5 rounded-xl cl-accent-soft border border-emerald-500/20 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Create channel</span>
              </button>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
              <button
                type="button"
                onClick={() => setChannelCategoryFilter('all')}
                className={`min-h-[32px] px-3 rounded-xl text-xs font-semibold whitespace-nowrap border ${
                  channelCategoryFilter === 'all'
                    ? 'cl-accent-bg border-transparent'
                    : 'cl-surface cl-border cl-text-muted'
                }`}
              >
                All
              </button>
              {CHANNEL_CATEGORIES.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setChannelCategoryFilter(cat.id)}
                  className={`min-h-[32px] px-3 rounded-xl text-xs font-semibold whitespace-nowrap border ${
                    channelCategoryFilter === cat.id
                      ? 'cl-accent-bg border-transparent'
                      : 'cl-surface cl-border cl-text-muted'
                  }`}
                >
                  {cat.label}
                </button>
              ))}
            </div>

            <div className="relative sm:w-52 shrink-0">
              <Search className="w-3.5 h-3.5 cl-text-subtle absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={channelSearch}
                onChange={(e) => setChannelSearch(e.target.value)}
                placeholder="Search channels..."
                className="w-full min-h-[34px] cl-surface border cl-border focus:border-[var(--cl-accent)] rounded-xl pl-8 pr-3 text-xs cl-text placeholder:text-slate-500 focus:outline-none"
              />
            </div>
          </div>

          {monetizationConfig.sponsorBannerEnabled && monetizationConfig.sponsorTitle && (
            <div className="cl-surface border border-[var(--cl-accent)]/35 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs">
              <div className="flex items-start gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl cl-accent-soft flex items-center justify-center shrink-0">
                  <Megaphone className="w-5 h-5 cl-accent-text" />
                </div>
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold uppercase tracking-wide cl-accent-text">
                    Sponsored
                  </p>
                  <h3 className="text-sm font-bold cl-text truncate">
                    {monetizationConfig.sponsorTitle}
                  </h3>
                  <p className="text-xs cl-text-muted mt-0.5">{monetizationConfig.sponsorBody}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (monetizationConfig.sponsorChannelId) {
                    setActiveChannelId(monetizationConfig.sponsorChannelId);
                  } else if (monetizationConfig.sponsorContactUid && onOpenChatWithUid) {
                    void onOpenChatWithUid(monetizationConfig.sponsorContactUid);
                  } else {
                    onOpenMonetization?.('plans');
                  }
                }}
                className="min-h-[38px] px-4 rounded-xl cl-accent-bg text-xs font-semibold whitespace-nowrap shrink-0"
              >
                {monetizationConfig.sponsorCtaLabel || 'Learn More'}
              </button>
            </div>
          )}

          {channels.filter((c) => {
            if (channelCategoryFilter !== 'all' && c.category !== channelCategoryFilter) return false;
            const q = channelSearch.trim().toLowerCase();
            if (!q) return true;
            return (
              c.name.toLowerCase().includes(q) ||
              c.description.toLowerCase().includes(q) ||
              c.category.toLowerCase().includes(q)
            );
          }).length === 0 ? (
            <div className="cl-surface border cl-border rounded-2xl p-6 text-center space-y-2 shadow-xs">
              <p className="text-sm font-medium cl-text">No public channels match right now</p>
              <p className="text-xs cl-text-muted">
                Launch your own broadcast channel for announcements, updates, or news.
              </p>
            </div>
          ) : (
            <div className="cl-surface border cl-border rounded-2xl divide-y cl-border shadow-xs">
              {[...channels]
                .filter((c) => {
                  if (channelCategoryFilter !== 'all' && c.category !== channelCategoryFilter) return false;
                  const q = channelSearch.trim().toLowerCase();
                  if (!q) return true;
                  return (
                    c.name.toLowerCase().includes(q) ||
                    c.description.toLowerCase().includes(q) ||
                    c.category.toLowerCase().includes(q)
                  );
                })
                .sort((a, b) => {
                  const aPromo = Boolean(a.isPromoted) && (a.promotedUntilMs || 0) > Date.now() ? 1 : 0;
                  const bPromo = Boolean(b.isPromoted) && (b.promotedUntilMs || 0) > Date.now() ? 1 : 0;
                  return bPromo - aPromo;
                })
                .map((ch) => {
                  const isFollowing = ch.followerUids.includes(currentUser.uid);
                  const isPromotedActive =
                    Boolean(ch.isPromoted) && (ch.promotedUntilMs || 0) > Date.now();
                  return (
                    <div
                      key={ch.channelId}
                      className="px-4 py-3.5 flex items-center justify-between gap-3 hover:bg-black/[0.02] dark:hover:bg-white/[0.02]"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setChannelPayNotice('');
                          setActiveChannelId(ch.channelId);
                        }}
                        className="flex items-center gap-3 min-w-0 flex-1 text-left"
                      >
                        <Avatar src={ch.avatarUrl} name={ch.name} size="md" />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <p className="text-sm font-semibold cl-text truncate">{ch.name}</p>
                            {ch.verified && (
                              <BadgeCheck className="w-4 h-4 cl-accent-text shrink-0" />
                            )}
                          </div>
                          <p className="text-xs cl-text-muted truncate">
                            {ch.lastPostText || ch.description || `${ch.followerCount} followers`}
                          </p>
                          <p className="text-[11px] cl-text-subtle flex items-center gap-1.5 flex-wrap tabular-nums">
                            <Users className="w-3 h-3" />
                            <span>{ch.followerCount} followers</span>
                            <span aria-hidden="true">·</span>
                            <span className="capitalize">{ch.category}</span>
                            {isPromotedActive && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="cl-accent-text font-semibold">Promoted</span>
                              </>
                            )}
                            {ch.isPaidChannel && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="text-amber-600 dark:text-amber-400 font-mono font-semibold">
                                  ${(ch.subscriptionPriceUsd || 0).toFixed(2)}/mo
                                </span>
                              </>
                            )}
                          </p>
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => toggleFollowChannel(ch, currentUser.uid)}
                        className={`min-h-[34px] px-3.5 rounded-xl text-xs font-semibold shrink-0 transition-colors ${
                          isFollowing
                            ? 'cl-surface-2 border cl-border cl-text-muted'
                            : 'cl-accent-bg'
                        }`}
                      >
                        {isFollowing ? 'Following' : 'Follow'}
                      </button>
                    </div>
                  );
                })}
            </div>
          )}
        </div>

        <div className="flex items-center justify-center gap-2 text-xs cl-text-subtle pt-2">
          <Lock className="w-3.5 h-3.5 cl-accent-text" />
          <span>Status updates expire automatically after 24 hours</span>
        </div>
      </div>

      {/* Live Camera Capture Modal for Status Photo */}
      {showCameraModal && (
        <div className="fixed inset-0 z-50 bg-black/95 flex flex-col justify-between p-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))] sm:p-8">
          <div className="max-w-2xl w-full mx-auto flex items-center justify-between gap-3">
            <span className="text-sm font-semibold text-white">Capture Status Photo</span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  setCameraFacing((prev) => (prev === 'user' ? 'environment' : 'user'))
                }
                aria-label="Switch camera"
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
                    fileRef.current?.click();
                  }}
                  className="min-h-[40px] px-4 rounded-xl cl-accent-bg text-xs font-semibold"
                >
                  Choose Photo from Device
                </button>
              </div>
            ) : (
              <video
                ref={cameraVideoRef}
                autoPlay
                playsInline
                muted
                className={`max-h-[65vh] w-full rounded-2xl object-cover bg-black border border-white/15 ${
                  cameraFacing === 'user' ? 'scale-x-[-1]' : ''
                }`}
              />
            )}
          </div>

          {!cameraError && (
            <div className="flex justify-center pb-2">
              <button
                type="button"
                onClick={handleCaptureStatusPhoto}
                className="min-h-[54px] px-7 rounded-full cl-accent-bg font-semibold text-sm flex items-center gap-2 shadow-xl"
              >
                <Camera className="w-5 h-5" />
                <span>Use Photo</span>
              </button>
            </div>
          )}
        </div>
      )}

      {/* Text / Photo / Voice Status Composer Modal */}
      {composerMode && (
        <div
          className="fixed inset-0 z-50 flex flex-col justify-between p-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:p-8"
          style={{
            backgroundColor:
              composerMode === 'text' || composerMode === 'audio' ? BG_PALETTE[bgIndex] : '#070A0E',
          }}
        >
          <div className="max-w-2xl w-full mx-auto flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => {
                stopVoiceStatusRecording();
                setComposerMode(null);
                setPreviewImg('');
                setVoiceDataUrl('');
                setStatusText('');
              }}
              className="min-h-[44px] min-w-[44px] rounded-full bg-black/30 text-white flex items-center justify-center"
            >
              <X className="w-5 h-5" />
            </button>

            {(composerMode === 'text' || composerMode === 'audio') && (
              <div className="flex items-center gap-3 flex-wrap justify-end">
                {composerMode === 'text' && (
                  <button
                    type="button"
                    onClick={() => setFontIdx((i) => (i + 1) % FONT_STYLES.length)}
                    className="min-h-[36px] px-3 rounded-full bg-black/35 border border-white/20 text-xs text-white flex items-center gap-1.5"
                  >
                    <Type className="w-3.5 h-3.5" />
                    <span>{FONT_STYLES[fontIdx].label}</span>
                  </button>
                )}
                <div className="flex items-center gap-1.5">
                  {BG_PALETTE.map((col, idx) => (
                    <button
                      key={col}
                      type="button"
                      onClick={() => setBgIndex(idx)}
                      aria-label="Pick background color"
                      className={`w-6 h-6 rounded-full border-2 ${
                        bgIndex === idx ? 'border-white scale-110' : 'border-white/30'
                      }`}
                      style={{ backgroundColor: col }}
                    />
                  ))}
                </div>
              </div>
            )}
          </div>

          <form
            onSubmit={handlePostStatus}
            className="flex-1 max-w-2xl w-full mx-auto flex flex-col justify-between py-6 gap-4"
          >
            <div className="flex-1 flex flex-col items-center justify-center gap-4">
              {composerMode === 'image' && previewImg && (
                <img
                  src={previewImg}
                  alt="Status preview"
                  referrerPolicy="no-referrer"
                  className="max-h-[55dvh] rounded-2xl object-contain border border-white/15"
                />
              )}

              {composerMode === 'audio' && (
                <div className="w-full max-w-md bg-black/35 backdrop-blur-md border border-white/15 rounded-3xl p-6 text-center space-y-4">
                  <p className="text-xs font-semibold text-white/80 uppercase tracking-wider">
                    Voice Status (up to 30s)
                  </p>
                  {voiceError && <p className="text-xs text-rose-300">{voiceError}</p>}

                  {voiceDataUrl ? (
                    <div className="space-y-3">
                      <audio controls src={voiceDataUrl} className="w-full" />
                      <button
                        type="button"
                        onClick={() => {
                          setVoiceDataUrl('');
                          setVoiceDurationSec(0);
                        }}
                        className="min-h-[36px] px-4 rounded-xl bg-white/15 text-xs text-white font-semibold"
                      >
                        Re-record voice note
                      </button>
                    </div>
                  ) : (
                    <div className="flex flex-col items-center gap-3">
                      <button
                        type="button"
                        onClick={recordingVoice ? stopVoiceStatusRecording : startVoiceStatusRecording}
                        className={`w-20 h-20 rounded-full flex items-center justify-center shadow-xl transition-transform ${
                          recordingVoice ? 'bg-rose-600 scale-105' : 'cl-accent-bg'
                        }`}
                      >
                        {recordingVoice ? (
                          <Square className="w-7 h-7 text-white fill-white" />
                        ) : (
                          <Mic className="w-8 h-8 text-white" />
                        )}
                      </button>
                      <p className="text-sm font-semibold text-white tabular-nums">
                        {recordingVoice ? `Recording · ${voiceDurationSec}s / 30s` : 'Tap microphone to record'}
                      </p>
                    </div>
                  )}
                </div>
              )}

              {composerMode === 'text' ? (
                <textarea
                  value={statusText}
                  onChange={(e) => setStatusText(e.target.value)}
                  onPaste={handlePasteInComposer}
                  maxLength={500}
                  placeholder="Type a status or paste an image..."
                  autoFocus
                  rows={4}
                  className={`w-full bg-transparent text-center text-2xl sm:text-3xl text-white placeholder:text-white/40 focus:outline-none resize-none ${FONT_STYLES[fontIdx].className}`}
                />
              ) : (
                <input
                  type="text"
                  value={statusText}
                  onChange={(e) => setStatusText(e.target.value)}
                  maxLength={200}
                  placeholder="Add an optional caption..."
                  className="w-full max-w-md min-h-[44px] bg-black/40 border border-white/15 rounded-xl px-4 text-[15px] sm:text-sm text-white placeholder:text-slate-400 focus:outline-none"
                />
              )}
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={
                  posting ||
                  (composerMode === 'text' && !statusText.trim()) ||
                  (composerMode === 'audio' && !voiceDataUrl)
                }
                className="min-h-[48px] px-6 rounded-full cl-accent-bg disabled:opacity-50 text-sm font-semibold flex items-center gap-2 shadow-xl"
              >
                <Send className="w-4 h-4" />
                <span>{posting ? 'Sharing...' : 'Share Status'}</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Full-Screen Story Viewer */}
      {viewerAuthorUid && activeSlide && (() => {
        const { color, fontClass } = parseBgStyle(activeSlide.bgColor);
        return (
          <div
            className="fixed inset-0 z-50 flex flex-col justify-between p-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))] sm:p-6"
            style={{
              backgroundColor: activeSlide.kind === 'text' ? color : '#070A0E',
            }}
            onMouseDown={() => setPaused(true)}
            onMouseUp={() => setPaused(false)}
            onTouchStart={() => setPaused(true)}
            onTouchEnd={() => setPaused(false)}
          >
            {/* Progress bars + Header */}
            <div className="max-w-xl w-full mx-auto space-y-3 z-20">
              <div
                className="grid gap-1.5"
                style={{
                  gridTemplateColumns: `repeat(${currentStorySlides.length}, minmax(0, 1fr))`,
                }}
              >
                {currentStorySlides.map((s, idx) => (
                  <div key={s.statusId} className="h-1 rounded-full bg-white/25 overflow-hidden">
                    <div
                      className="h-full bg-white transition-all duration-75"
                      style={{
                        width:
                          idx < slideIndex
                            ? '100%'
                            : idx === slideIndex
                              ? `${progress}%`
                              : '0%',
                      }}
                    />
                  </div>
                ))}
              </div>

              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <Avatar
                    src={activeSlide.authorAvatar}
                    name={activeSlide.authorName}
                    size="md"
                  />
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-white truncate">
                      {activeSlide.uid === currentUser.uid ? 'My status' : activeSlide.authorName}
                    </p>
                    <p className="text-xs text-white/75 flex items-center gap-1.5">
                      <span>{formatRelativeTime(activeSlide.createdAt)}</span>
                      <span aria-hidden="true">·</span>
                      <Clock className="w-3 h-3" />
                      <span className="tabular-nums">{formatTimeLeft(activeSlide.expiresAtMs)}</span>
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1.5">
                  {activeSlide.uid !== currentUser.uid && (
                    <>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setPaused(true);
                          setReportingSlide(activeSlide);
                        }}
                        title="Report status update"
                        aria-label="Report status update"
                        className="min-h-[42px] min-w-[42px] rounded-full bg-black/30 hover:bg-amber-600/80 text-white flex items-center justify-center"
                      >
                        <Flag className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleMuteAuthor(activeSlide.uid);
                        }}
                        title={
                          mutedUids[activeSlide.uid]
                            ? `Unmute ${activeSlide.authorName}'s updates`
                            : `Mute ${activeSlide.authorName}'s updates`
                        }
                        aria-label={
                          mutedUids[activeSlide.uid]
                            ? 'Unmute status updates'
                            : 'Mute status updates'
                        }
                        className="min-h-[42px] px-3 rounded-full bg-black/30 hover:bg-black/50 text-white text-xs font-medium flex items-center gap-1.5"
                      >
                        {mutedUids[activeSlide.uid] ? (
                          <>
                            <Bell className="w-3.5 h-3.5 text-emerald-400" />
                            <span className="hidden sm:inline">Unmute</span>
                          </>
                        ) : (
                          <>
                            <BellOff className="w-3.5 h-3.5" />
                            <span className="hidden sm:inline">Mute</span>
                          </>
                        )}
                      </button>
                    </>
                  )}
                  {activeSlide.uid === currentUser.uid && (
                    <button
                      type="button"
                      onClick={async (e) => {
                        e.stopPropagation();
                        const id = activeSlide.statusId;
                        setViewerAuthorUid(null);
                        await deleteStatusUpdate(id);
                      }}
                      aria-label="Delete status"
                      className="min-h-[42px] min-w-[42px] rounded-full bg-black/30 hover:bg-rose-600/80 text-white flex items-center justify-center"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setViewerAuthorUid(null);
                    }}
                    aria-label="Close viewer"
                    className="min-h-[42px] min-w-[42px] rounded-full bg-black/30 hover:bg-black/50 text-white flex items-center justify-center"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>
              </div>
            </div>

            {/* Story Content + Left/Right Tap Navigation */}
            <div className="flex-1 max-w-xl w-full mx-auto relative flex items-center justify-center my-4">
              <button
                type="button"
                aria-label="Previous status"
                onClick={(e) => {
                  e.stopPropagation();
                  if (slideIndex > 0) setSlideIndex((i) => i - 1);
                }}
                className="absolute left-0 inset-y-0 w-1/4 z-10 flex items-center justify-start pl-1 text-white/40 hover:text-white"
              >
                {slideIndex > 0 && <ChevronLeft className="w-6 h-6" />}
              </button>

              {activeSlide.kind === 'image' ? (
                <div className="flex flex-col items-center gap-3 max-h-full">
                  <img
                    src={activeSlide.mediaDataUrl}
                    alt={activeSlide.text || 'Status photo'}
                    referrerPolicy="no-referrer"
                    className="max-h-[60dvh] rounded-2xl object-contain"
                  />
                  {activeSlide.text && (
                    <p className="text-sm text-white bg-black/55 px-4 py-2 rounded-xl text-center">
                      {activeSlide.text}
                    </p>
                  )}
                </div>
              ) : activeSlide.kind === 'audio' ? (
                <div
                  className="w-full max-w-sm rounded-3xl bg-black/45 backdrop-blur-md border border-white/15 p-6 text-center space-y-4 z-20"
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="w-16 h-16 rounded-full cl-accent-bg mx-auto flex items-center justify-center shadow-lg">
                    <Mic className="w-7 h-7 text-white" />
                  </div>
                  <p className="text-xs font-semibold text-white/80 uppercase tracking-wider">
                    Voice Status
                  </p>
                  <audio
                    controls
                    autoPlay
                    src={activeSlide.mediaDataUrl}
                    className="w-full"
                    onPlay={() => setPaused(true)}
                    onPause={() => setPaused(false)}
                    onEnded={() => setPaused(false)}
                  />
                  {activeSlide.text && (
                    <p className="text-sm text-white leading-relaxed">{activeSlide.text}</p>
                  )}
                </div>
              ) : (
                <p
                  className={`text-2xl sm:text-3xl text-white text-center px-8 leading-snug ${fontClass}`}
                >
                  {activeSlide.text}
                </p>
              )}

              <button
                type="button"
                aria-label="Next status"
                onClick={(e) => {
                  e.stopPropagation();
                  if (slideIndex + 1 < currentStorySlides.length) {
                    setSlideIndex((i) => i + 1);
                  } else {
                    setViewerAuthorUid(null);
                  }
                }}
                className="absolute right-0 inset-y-0 w-1/4 z-10 flex items-center justify-end pr-1 text-white/40 hover:text-white"
              >
                <ChevronRight className="w-6 h-6" />
              </button>
            </div>

            {/* Footer: Viewers (if mine) OR Quick Reactions + Reply (if other's) */}
            <div className="max-w-xl w-full mx-auto z-20 space-y-2.5" onClick={(e) => e.stopPropagation()}>
              {activeSlide.uid === currentUser.uid ? (
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setShowViewersSheet((v) => !v)}
                    className="mx-auto min-h-[44px] px-4 py-2 rounded-full bg-black/40 border border-white/15 text-xs font-medium text-white flex items-center gap-2"
                  >
                    <Eye className="w-4 h-4 text-emerald-400" />
                    <span className="tabular-nums">Viewed by {viewersList.length}</span>
                  </button>

                  {showViewersSheet && (
                    <div className="mt-2 p-3 rounded-2xl bg-[#11161D] border border-white/15 max-h-48 overflow-y-auto space-y-2">
                      <p className="text-xs font-semibold text-slate-300">
                        Status Viewers ({viewersList.length})
                      </p>
                      {viewersList.length === 0 ? (
                        <p className="text-xs text-slate-500">No views yet.</p>
                      ) : (
                        viewersList.map((v) => (
                          <div key={v.viewerUid} className="flex items-center gap-2.5 py-1">
                            <Avatar src={v.viewerAvatar} name={v.viewerName} size="sm" />
                            <span className="text-xs text-slate-200">{v.viewerName}</span>
                          </div>
                        ))
                      )}
                    </div>
                  )}
                </div>
              ) : (
                <>
                  <div className="flex items-center justify-center gap-2">
                    {STORY_QUICK_EMOJIS.map((em) => (
                      <button
                        key={em}
                        type="button"
                        disabled={sendingReply}
                        onClick={() => sendReplyString(em)}
                        className="w-10 h-10 rounded-full bg-black/45 hover:bg-black/70 border border-white/15 text-lg flex items-center justify-center transition-transform hover:scale-110"
                      >
                        {em}
                      </button>
                    ))}
                  </div>
                  <form onSubmit={handleSendStatusReply} className="flex items-center gap-2">
                    <input
                      type="text"
                      value={replyText}
                      onChange={(e) => setReplyText(e.target.value)}
                      onFocus={() => setPaused(true)}
                      onBlur={() => setPaused(false)}
                      placeholder={`Reply to ${activeSlide.authorName}...`}
                      className="flex-1 min-h-[44px] bg-black/50 border border-white/20 rounded-full px-4 text-[15px] sm:text-sm text-white placeholder:text-white/50 focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={sendingReply || !replyText.trim()}
                      className="min-h-[44px] min-w-[44px] rounded-full cl-accent-bg disabled:opacity-50 flex items-center justify-center"
                    >
                      <Send className="w-4 h-4" />
                    </button>
                  </form>
                </>
              )}
            </div>
          </div>
        );
      })()}

      {reportingSlide && (
        <ReportModal
          reporterUid={currentUser.uid}
          reporterName={currentUser.displayName}
          targetType="status"
          targetId={reportingSlide.statusId}
          targetTitle={`${reportingSlide.authorName}: ${reportingSlide.text || 'Status update'}`}
          onClose={() => {
            setReportingSlide(null);
            setPaused(false);
          }}
        />
      )}

      {/* Create Channel Modal */}
      {showCreateChannel && (
        <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md cl-surface border cl-border rounded-3xl shadow-2xl overflow-hidden">
            <div className="px-5 py-4 border-b cl-border flex items-center justify-between">
              <h2 className="font-display text-base font-bold cl-text">Create channel</h2>
              <button
                type="button"
                onClick={() => setShowCreateChannel(false)}
                className="min-h-[36px] min-w-[36px] rounded-xl cl-surface-2 cl-text-muted flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateChannelSubmit} className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-medium cl-text-muted mb-1.5">
                  Channel name
                </label>
                <input
                  type="text"
                  value={newChannelName}
                  onChange={(e) => setNewChannelName(e.target.value)}
                  required
                  maxLength={100}
                  placeholder="e.g. Daily Tech Digest"
                  className="w-full min-h-[42px] cl-surface-2 border cl-border rounded-xl px-3.5 text-sm cl-text focus:outline-none focus:border-[var(--cl-accent)]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium cl-text-muted mb-1.5">
                  Category
                </label>
                <select
                  value={newChannelCategory}
                  onChange={(e) => setNewChannelCategory(e.target.value as Channel['category'])}
                  className="w-full min-h-[42px] cl-surface-2 border cl-border rounded-xl px-3 text-sm cl-text focus:outline-none"
                >
                  {CHANNEL_CATEGORIES.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium cl-text-muted mb-1.5">
                  Description
                </label>
                <textarea
                  value={newChannelDesc}
                  onChange={(e) => setNewChannelDesc(e.target.value)}
                  rows={2}
                  maxLength={300}
                  placeholder="Describe what followers can expect..."
                  className="w-full cl-surface-2 border cl-border rounded-xl px-3.5 py-2.5 text-sm cl-text focus:outline-none focus:border-[var(--cl-accent)] resize-none"
                />
              </div>
              <div className="p-3 rounded-xl cl-surface-2 border cl-border space-y-2.5">
                <label className="flex items-center justify-between gap-2 cursor-pointer">
                  <div>
                    <span className="text-xs font-semibold cl-text block">
                      Paid Creator Channel
                    </span>
                    <span className="text-[11px] cl-text-muted">
                      Require monthly subscriber pass to unlock posts ({monetizationConfig.platformFeePct}% platform fee)
                    </span>
                  </div>
                  <input
                    type="checkbox"
                    checked={newChannelPaid}
                    onChange={(e) => setNewChannelPaid(e.target.checked)}
                    className="w-4 h-4 accent-[var(--cl-accent)] rounded"
                  />
                </label>
                {newChannelPaid && (
                  <div>
                    <label className="block text-[11px] font-medium cl-text-muted mb-1">
                      Monthly Price (USD)
                    </label>
                    <input
                      type="number"
                      min="0.5"
                      max="500"
                      step="0.5"
                      value={newChannelPrice}
                      onChange={(e) => setNewChannelPrice(e.target.value)}
                      className="w-full min-h-[38px] cl-surface border cl-border rounded-xl px-3 text-sm font-mono cl-text focus:outline-none"
                    />
                  </div>
                )}
              </div>
              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setShowCreateChannel(false)}
                  className="min-h-[40px] px-4 rounded-xl cl-surface-2 border cl-border text-xs font-semibold cl-text-muted"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creatingChannel || !newChannelName.trim()}
                  className="min-h-[40px] px-5 rounded-xl cl-accent-bg disabled:opacity-50 text-xs font-semibold"
                >
                  {creatingChannel ? 'Creating...' : 'Create Channel'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Channel Feed Overlay */}
      {activeChannelId && (() => {
        const activeChannel = channels.find((c) => c.channelId === activeChannelId);
        if (!activeChannel) return null;
        const isCreator = activeChannel.createdBy === currentUser.uid;
        const isFollowing = activeChannel.followerUids.includes(currentUser.uid);
        const hasPaidAccess =
          !activeChannel.isPaidChannel ||
          isCreator ||
          isAdmin ||
          Boolean(activeChannel.paidSubscriberUids?.includes(currentUser.uid));

        return (
          <div className="fixed inset-0 z-50 cl-canvas flex flex-col">
            <input
              ref={channelPhotoRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={handlePickChannelPhoto}
            />
            <header className="px-4 py-3 cl-surface border-b cl-border flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <button
                  type="button"
                  onClick={() => setActiveChannelId(null)}
                  className="min-h-[40px] min-w-[40px] rounded-xl cl-surface-2 flex items-center justify-center cl-text"
                >
                  <ChevronLeft className="w-5 h-5" />
                </button>
                <Avatar src={activeChannel.avatarUrl} name={activeChannel.name} size="md" />
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <h2 className="text-sm font-bold cl-text truncate">{activeChannel.name}</h2>
                    {activeChannel.verified && (
                      <BadgeCheck className="w-4 h-4 cl-accent-text shrink-0" />
                    )}
                    {activeChannel.isPaidChannel && (
                      <span className="px-1.5 py-0.5 rounded-md bg-amber-500/15 text-amber-500 text-[10px] font-semibold font-mono tabular-nums">
                        ${(activeChannel.subscriptionPriceUsd || 0).toFixed(2)}/mo
                      </span>
                    )}
                  </div>
                  <p className="text-xs cl-text-muted tabular-nums">
                    {activeChannel.followerCount} follower{activeChannel.followerCount === 1 ? '' : 's'} ·{' '}
                    {activeChannel.isPaidChannel ? 'Paid Creator Channel' : 'Public Channel'}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {isCreator && (
                  <button
                    type="button"
                    onClick={() => {
                      setActiveChannelId(null);
                      onOpenMonetization?.('channels');
                    }}
                    className="min-h-[36px] px-3 rounded-xl cl-accent-soft cl-accent-text text-xs font-semibold flex items-center gap-1.5"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>Studio &amp; Boost</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => toggleFollowChannel(activeChannel, currentUser.uid)}
                  className={`min-h-[36px] px-3.5 rounded-full text-xs font-semibold ${
                    isFollowing
                      ? 'cl-surface-2 border cl-border cl-text-muted'
                      : 'cl-accent-bg'
                  }`}
                >
                  {isFollowing ? 'Following' : 'Follow'}
                </button>
                {isCreator && (
                  <button
                    type="button"
                    onClick={async () => {
                      await deleteChannel(activeChannel.channelId);
                      setActiveChannelId(null);
                    }}
                    title="Delete channel"
                    className="min-h-[36px] min-w-[36px] rounded-xl cl-surface-2 border cl-border text-rose-500 flex items-center justify-center"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            </header>

            <div className="flex-1 overflow-y-auto p-4 sm:p-6 cl-pattern-doodle">
              <div className="max-w-2xl mx-auto space-y-4">
                {activeChannel.description && (
                  <div className="p-3 rounded-xl cl-surface border cl-border text-xs cl-text-muted text-center">
                    {activeChannel.description}
                  </div>
                )}

                {!hasPaidAccess ? (
                  <div className="p-6 sm:p-8 rounded-2xl cl-surface border cl-border text-center space-y-4 shadow-lg">
                    <div className="w-12 h-12 rounded-2xl cl-accent-soft flex items-center justify-center mx-auto">
                      <Lock className="w-5 h-5 cl-accent-text" />
                    </div>
                    <div className="space-y-1.5">
                      <h3 className="text-base font-bold cl-text">Subscriber-Only Creator Channel</h3>
                      <p className="text-xs cl-text-muted max-w-md mx-auto">
                        Subscribe to unlock exclusive broadcasts, photos, and creator updates from{' '}
                        <span className="font-semibold cl-text">{activeChannel.createdByName}</span>.
                      </p>
                      <p className="text-xl font-bold font-mono tabular-nums cl-accent-text pt-1">
                        ${(activeChannel.subscriptionPriceUsd || 4.99).toFixed(2)} / month
                      </p>
                    </div>
                    {channelPayNotice && (
                      <p className="text-xs cl-accent-text font-medium">{channelPayNotice}</p>
                    )}
                    <div className="flex flex-wrap items-center justify-center gap-2">
                      <button
                        type="button"
                        disabled={subscribingChannelId === activeChannel.channelId}
                        onClick={async () => {
                          setSubscribingChannelId(activeChannel.channelId);
                          try {
                            const res = await createOrderAndMaybeCheckout({
                              buyerUid: currentUser.uid,
                              buyerName: currentUser.displayName,
                              sellerUid: activeChannel.createdBy,
                              sellerName: activeChannel.createdByName,
                              itemType: 'channel_subscription',
                              itemId: activeChannel.channelId,
                              itemTitle: `Channel Pass: ${activeChannel.name}`,
                              billingCycle: 'monthly',
                              amountUsd: activeChannel.subscriptionPriceUsd || 4.99,
                              feePct: monetizationConfig.platformFeePct,
                              paymentMethod: stripeConfigured ? 'stripe' : 'upi',
                            });
                            if (res.checkoutUrl) {
                              window.location.assign(res.checkoutUrl);
                              return;
                            }
                            setChannelPayNotice(
                              `Order ${res.order.orderId} created! Open CipherLine Store to submit your payment reference.`,
                            );
                          } finally {
                            setSubscribingChannelId(null);
                          }
                        }}
                        className="min-h-[42px] px-5 rounded-xl cl-accent-bg text-xs font-semibold flex items-center gap-2 disabled:opacity-60"
                      >
                        <CreditCard className="w-4 h-4" />
                        <span>
                          {subscribingChannelId === activeChannel.channelId
                            ? 'Starting Checkout...'
                            : 'Subscribe Now'}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setActiveChannelId(null);
                          onOpenMonetization?.('plans');
                        }}
                        className="min-h-[42px] px-4 rounded-xl cl-surface-2 border cl-border text-xs font-semibold cl-text"
                      >
                        View Orders
                      </button>
                    </div>
                  </div>
                ) : channelPosts.length === 0 ? (
                  <div className="p-8 rounded-2xl cl-surface border cl-border text-center text-sm cl-text-muted">
                    No updates posted in this channel yet.
                  </div>
                ) : (
                  channelPosts.map((post) => (
                    <article
                      key={post.postId}
                      className="cl-surface border cl-border rounded-2xl p-4 space-y-3 shadow-xs"
                    >
                      {post.kind === 'image' && post.mediaDataUrl && (
                        <img
                          src={post.mediaDataUrl}
                          alt="Channel update"
                          referrerPolicy="no-referrer"
                          className="w-full max-h-80 object-cover rounded-xl border cl-border"
                        />
                      )}
                      {post.text && (
                        <p className="text-sm cl-text whitespace-pre-wrap leading-relaxed">
                          {post.text}
                        </p>
                      )}
                      <div className="flex items-center justify-between gap-2 pt-1 flex-wrap">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          {(
                            [
                              { field: 'reactionHeart', emoji: '❤️', count: post.reactionHeart },
                              { field: 'reactionThumbs', emoji: '👍', count: post.reactionThumbs },
                              { field: 'reactionFire', emoji: '🔥', count: post.reactionFire },
                              { field: 'reactionClap', emoji: '👏', count: post.reactionClap },
                            ] as const
                          ).map((r) => (
                            <button
                              key={r.field}
                              type="button"
                              onClick={() =>
                                reactToChannelPost(activeChannel.channelId, post.postId, r.field)
                              }
                              className="min-h-[30px] px-2.5 rounded-full cl-surface-2 border cl-border hover:border-[var(--cl-accent)] text-xs flex items-center gap-1 tabular-nums"
                            >
                              <span>{r.emoji}</span>
                              {r.count > 0 && <span className="cl-text-muted font-medium">{r.count}</span>}
                            </button>
                          ))}
                        </div>
                        <div className="flex items-center gap-2 text-[11px] cl-text-subtle">
                          <span>{formatRelativeTime(post.createdAt)}</span>
                          {isCreator && (
                            <button
                              type="button"
                              onClick={() => deleteChannelPost(activeChannel.channelId, post.postId)}
                              className="text-rose-500 hover:underline"
                            >
                              Delete
                            </button>
                          )}
                        </div>
                      </div>
                    </article>
                  ))
                )}
              </div>
            </div>

            {isCreator && (
              <form
                onSubmit={handlePostChannelUpdateSubmit}
                className="p-3 sm:p-4 cl-surface border-t cl-border"
              >
                <div className="max-w-2xl mx-auto space-y-2">
                  {channelPostImage && (
                    <div className="relative inline-block">
                      <img
                        src={channelPostImage}
                        alt="Attachment preview"
                        className="h-20 rounded-xl border cl-border object-cover"
                      />
                      <button
                        type="button"
                        onClick={() => setChannelPostImage('')}
                        className="absolute -top-2 -right-2 w-6 h-6 rounded-full bg-rose-600 text-white flex items-center justify-center"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => channelPhotoRef.current?.click()}
                      className="min-h-[42px] min-w-[42px] rounded-xl cl-surface-2 border cl-border cl-text-muted flex items-center justify-center shrink-0"
                    >
                      <ImageIcon className="w-4 h-4" />
                    </button>
                    <input
                      type="text"
                      value={channelPostText}
                      onChange={(e) => setChannelPostText(e.target.value)}
                      maxLength={1000}
                      placeholder="Broadcast a channel update..."
                      className="flex-1 min-h-[42px] cl-surface-2 border cl-border rounded-xl px-4 text-sm cl-text focus:outline-none focus:border-[var(--cl-accent)]"
                    />
                    <button
                      type="submit"
                      disabled={
                        postingChannelUpdate || (!channelPostText.trim() && !channelPostImage)
                      }
                      className="min-h-[42px] px-4 rounded-xl cl-accent-bg disabled:opacity-50 text-xs font-semibold flex items-center gap-1.5"
                    >
                      <Send className="w-4 h-4" />
                      <span>Post</span>
                    </button>
                  </div>
                </div>
              </form>
            )}
          </div>
        );
      })()}
    </div>
  );
}
