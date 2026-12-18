import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Lock,
  Maximize2,
  MessageSquare,
  Mic,
  MicOff,
  MonitorUp,
  Phone,
  PhoneOff,
  RefreshCw,
  Smile,
  SwitchCamera,
  Users,
  Video,
  VideoOff,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { CallSignal, RemoteParticipantState } from '../lib/types';
import { startDialTone, stopDialTone, type ActiveRtcHandle } from '../lib/webrtc';
import { Avatar } from './Avatar';

interface CallOverlayProps {
  incomingSignal: CallSignal | null;
  activeCall: {
    handle: ActiveRtcHandle;
    myName: string;
    myAvatar: string;
    peerName: string;
    peerAvatar: string;
    peerUids: string[];
    isGroup: boolean;
    callType: 'voice' | 'video';
    status: 'ringing' | 'active' | 'ended' | 'declined';
    isOutgoing?: boolean;
    fallbackNotice: string | null;
    remotePeers: RemoteParticipantState[];
  } | null;
  onAcceptIncoming: () => void;
  onDeclineIncoming: () => void;
  onDeclineWithMessage?: (replyText: string) => Promise<void> | void;
  onEndActiveCall: () => void;
}

const CALL_QUICK_REPLIES = [
  "Can't talk right now — I'll call you back.",
  'In a meeting right now, text me?',
  'On my way! Call you in a few minutes.',
];

const CALL_REACTIONS = ['👍', '❤️', '😂', '🎉', '✋'];

function formatCallDuration(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function formatCandidateLabel(type: RemoteParticipantState['candidateType']): string {
  if (type === 'relay') return 'TURN Relay';
  if (type === 'srflx' || type === 'prflx') return 'P2P NAT';
  if (type === 'host') return 'P2P Direct';
  return 'Negotiating';
}

function getSignalQuality(
  rttMs: number | null,
  packetLossPct: number | null,
  connectionState: string,
): { label: string; bars: 1 | 2 | 3; colorClass: string } {
  if (connectionState === 'failed' || connectionState === 'disconnected') {
    return { label: 'Weak', bars: 1, colorClass: 'text-rose-400' };
  }
  const loss = packetLossPct ?? 0;
  const rtt = rttMs ?? 0;
  if ((rtt > 0 && rtt <= 120) && loss <= 2) {
    return { label: 'Good', bars: 3, colorClass: 'text-emerald-400' };
  }
  if ((rtt > 0 && rtt <= 260) || loss <= 6) {
    return { label: rttMs === null ? 'Good' : 'Fair', bars: rttMs === null ? 3 : 2, colorClass: rttMs === null ? 'text-emerald-400' : 'text-amber-300' };
  }
  return { label: 'Poor', bars: 1, colorClass: 'text-rose-400' };
}

function useAudioSpeaking(stream: MediaStream | null, muted: boolean): boolean {
  const [speaking, setSpeaking] = useState(false);

  useEffect(() => {
    if (!stream || muted) {
      setSpeaking(false);
      return;
    }
    const audioTracks = stream.getAudioTracks();
    if (audioTracks.length === 0) {
      setSpeaking(false);
      return;
    }
    let ctx: AudioContext | null = null;
    let timer: number | null = null;
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      ctx = new AudioCtx();
      const src = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 64;
      src.connect(analyser);
      const buf = new Uint8Array(analyser.frequencyBinCount);
      timer = window.setInterval(() => {
        analyser.getByteFrequencyData(buf);
        const avg = buf.reduce((s, v) => s + v, 0) / Math.max(1, buf.length);
        setSpeaking(avg > 14);
      }, 140);
    } catch {
      setSpeaking(false);
    }
    return () => {
      if (timer !== null) clearInterval(timer);
      if (ctx) ctx.close().catch(() => {});
    };
  }, [stream, stream?.getAudioTracks().length, muted]);

  return speaking;
}

function RemoteParticipantTile({
  participant,
  isVideoCall,
  speakerMuted,
  compact = false,
}: {
  participant: RemoteParticipantState;
  isVideoCall: boolean;
  speakerMuted: boolean;
  compact?: boolean;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [hasLiveVideoTrack, setHasLiveVideoTrack] = useState(false);
  const isSpeaking = useAudioSpeaking(participant.stream, participant.micMuted || speakerMuted);

  useEffect(() => {
    const stream = participant.stream;
    if (videoRef.current) {
      videoRef.current.srcObject = stream;
      videoRef.current.muted = speakerMuted;
    }
    if (audioRef.current) {
      audioRef.current.srcObject = stream;
      audioRef.current.muted = speakerMuted;
    }
    const videoTracks = stream ? stream.getVideoTracks() : [];
    setHasLiveVideoTrack(videoTracks.some((t) => t.readyState === 'live'));
  }, [participant.stream, participant.stream?.getTracks().length, speakerMuted]);

  const showVideo =
    (isVideoCall || participant.screenSharing || hasLiveVideoTrack) &&
    hasLiveVideoTrack &&
    !participant.camOff;

  return (
    <div
      className={`relative rounded-2xl overflow-hidden bg-[#121822] border flex items-center justify-center h-full w-full shadow-lg transition-colors ${
        compact ? 'min-h-0' : 'min-h-[150px]'
      } ${isSpeaking ? 'border-emerald-400 ring-2 ring-emerald-400/35' : 'border-white/10'}`}
    >
      <audio ref={audioRef} autoPlay playsInline className="hidden" />
      <video
        ref={videoRef}
        autoPlay
        playsInline
        className={`w-full h-full object-cover ${showVideo ? 'block' : 'hidden'}`}
      />

      {!showVideo && (
        <div className="flex flex-col items-center justify-center gap-2.5 p-3 text-center">
          <div
            className={`rounded-full p-1 transition-shadow ${
              isSpeaking ? 'ring-2 ring-emerald-400 shadow-lg shadow-emerald-500/20' : ''
            }`}
          >
            <Avatar
              src={participant.avatarUrl}
              name={participant.displayName}
              size={compact ? 'md' : 'lg'}
            />
          </div>
          {!compact && (
            <div className="space-y-0.5">
              <p className="font-display text-sm sm:text-base font-bold text-slate-100 truncate max-w-[200px]">
                {participant.displayName}
              </p>
              <p className="text-[11px] text-slate-400">
                {participant.connectionState === 'connected'
                  ? participant.camOff
                    ? 'Camera paused'
                    : isSpeaking
                      ? 'Speaking...'
                      : 'Audio connected'
                  : participant.connectionState === 'failed' ||
                      participant.connectionState === 'disconnected'
                    ? 'Reconnecting...'
                    : 'Connecting...'}
              </p>
            </div>
          )}
        </div>
      )}

      {/* Measured Bottom Scrim */}
      <div className="absolute inset-x-0 bottom-0 p-2 sm:p-3 bg-gradient-to-t from-black/85 via-black/45 to-transparent flex items-center justify-between gap-2 pointer-events-none">
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="text-xs font-semibold text-white truncate">
            {participant.displayName}
          </span>
          {participant.screenSharing && (
            <span className="text-[10px] font-medium text-emerald-300 shrink-0">
              · Sharing
            </span>
          )}
        </div>
        <div className="flex items-center gap-2 shrink-0 text-[11px] font-mono tabular-nums text-slate-200">
          {!compact && participant.rttMs !== null && <span>{participant.rttMs}ms</span>}
          {participant.micMuted ? (
            <MicOff className="w-3.5 h-3.5 text-rose-400" />
          ) : isSpeaking ? (
            <Volume2 className="w-3.5 h-3.5 text-emerald-400" />
          ) : null}
        </div>
      </div>
    </div>
  );
}

export function CallOverlay({
  incomingSignal,
  activeCall,
  onAcceptIncoming,
  onDeclineIncoming,
  onDeclineWithMessage,
  onEndActiveCall,
}: CallOverlayProps) {
  const [micMuted, setMicMuted] = useState(false);
  const [camOff, setCamOff] = useState(false);
  const [speakerMuted, setSpeakerMuted] = useState(false);
  const [screenSharing, setScreenSharing] = useState(false);
  const [cameraFacing, setCameraFacing] = useState<'user' | 'environment'>('user');
  const [switchingCamera, setSwitchingCamera] = useState(false);
  const [isMinimized, setIsMinimized] = useState(false);
  const [pipSwapped, setPipSwapped] = useState(false);
  const [showDiagnostics, setShowDiagnostics] = useState(false);
  const [showEncryptionPopover, setShowEncryptionPopover] = useState(false);
  const [dynamicVideoActive, setDynamicVideoActive] = useState(false);
  const [upgradingToVideo, setUpgradingToVideo] = useState(false);
  const [restartingIce, setRestartingIce] = useState(false);
  const [screenError, setScreenError] = useState('');
  const [elapsedSec, setElapsedSec] = useState(0);
  const [showQuickReplyTray, setShowQuickReplyTray] = useState(false);
  const [sendingQuickReply, setSendingQuickReply] = useState(false);
  const [showCallReactions, setShowCallReactions] = useState(false);
  const [callBurstEmoji, setCallBurstEmoji] = useState<{ id: number; emoji: string } | null>(null);

  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const isLocalSpeaking = useAudioSpeaking(activeCall?.handle.localStream || null, micMuted);

  useEffect(() => {
    setMicMuted(false);
    setCamOff(false);
    setSpeakerMuted(false);
    setScreenSharing(false);
    setDynamicVideoActive(false);
    setUpgradingToVideo(false);
    setCameraFacing('user');
    setIsMinimized(false);
    setPipSwapped(false);
    setShowDiagnostics(false);
    setShowEncryptionPopover(false);
    setScreenError('');
    setElapsedSec(0);
    setShowQuickReplyTray(false);
    setShowCallReactions(false);
    setCallBurstEmoji(null);
    return () => {
      screenStreamRef.current?.getTracks().forEach((t) => t.stop());
      screenStreamRef.current = null;
      stopDialTone();
    };
  }, [activeCall?.handle.callId]);

  const triggerCallReaction = (emoji: string) => {
    const id = Date.now();
    setCallBurstEmoji({ id, emoji });
    setShowCallReactions(false);
    window.setTimeout(() => {
      setCallBurstEmoji((prev) => (prev?.id === id ? null : prev));
    }, 2000);
  };

  useEffect(() => {
    if (
      activeCall?.isOutgoing &&
      activeCall.status === 'ringing' &&
      activeCall.remotePeers.length === 0
    ) {
      startDialTone();
    } else {
      stopDialTone();
    }
    return () => stopDialTone();
  }, [activeCall?.isOutgoing, activeCall?.status, activeCall?.remotePeers.length]);

  useEffect(() => {
    if (!activeCall || activeCall.status !== 'active') return;
    const id = window.setInterval(() => setElapsedSec((s) => s + 1), 1000);
    return () => clearInterval(id);
  }, [activeCall?.status, activeCall?.handle.callId]);

  useEffect(() => {
    if (!activeCall || !localVideoRef.current) return;
    localVideoRef.current.srcObject =
      screenSharing && screenStreamRef.current
        ? screenStreamRef.current
        : activeCall.handle.localStream;
  }, [
    activeCall,
    activeCall?.remotePeers.length,
    isMinimized,
    pipSwapped,
    screenSharing,
    camOff,
  ]);

  const toggleMic = () => {
    if (!activeCall) return;
    const tracks = activeCall.handle.localStream.getAudioTracks();
    const next = !micMuted;
    tracks.forEach((t) => {
      t.enabled = !next;
    });
    setMicMuted(next);
    activeCall.handle.updateMediaState({ micMuted: next, camOff, screenSharing });
  };

  const toggleCam = () => {
    if (!activeCall) return;
    const tracks = activeCall.handle.localStream.getVideoTracks();
    const next = !camOff;
    tracks.forEach((t) => {
      t.enabled = !next;
    });
    setCamOff(next);
    activeCall.handle.updateMediaState({ micMuted, camOff: next, screenSharing });
  };

  const toggleSpeaker = () => {
    setSpeakerMuted((v) => !v);
  };

  const handleUpgradeToVideo = async () => {
    if (!activeCall || upgradingToVideo || dynamicVideoActive) return;
    if (!navigator.mediaDevices?.getUserMedia) {
      setScreenError('Camera access is not available in this browser.');
      return;
    }
    setUpgradingToVideo(true);
    setScreenError('');
    try {
      const camStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: cameraFacing },
      });
      const camTrack = camStream.getVideoTracks()[0];
      if (!camTrack) return;
      activeCall.handle.localStream.getVideoTracks().forEach((t) => {
        activeCall.handle.localStream.removeTrack(t);
        t.stop();
      });
      activeCall.handle.localStream.addTrack(camTrack);
      await activeCall.handle.replaceVideoTrack(camTrack, activeCall.handle.localStream);
      if (localVideoRef.current) {
        localVideoRef.current.srcObject = activeCall.handle.localStream;
      }
      setDynamicVideoActive(true);
      setCamOff(false);
      activeCall.handle.updateMediaState({ micMuted, camOff: false, screenSharing });
    } catch {
      setScreenError('Camera permission denied or unavailable.');
    } finally {
      setUpgradingToVideo(false);
    }
  };

  const handleSwitchCamera = async () => {
    if (!activeCall || switchingCamera || screenSharing || camOff) return;
    if (!navigator.mediaDevices?.getUserMedia) return;
    setSwitchingCamera(true);
    setScreenError('');
    const nextFacing = cameraFacing === 'user' ? 'environment' : 'user';
    try {
      const nextStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: nextFacing },
      });
      const nextTrack = nextStream.getVideoTracks()[0];
      if (!nextTrack) return;
      const oldTracks = activeCall.handle.localStream.getVideoTracks();
      oldTracks.forEach((t) => {
        activeCall.handle.localStream.removeTrack(t);
        t.stop();
      });
      activeCall.handle.localStream.addTrack(nextTrack);
      await activeCall.handle.replaceVideoTrack(nextTrack, activeCall.handle.localStream);
      if (localVideoRef.current) {
        localVideoRef.current.srcObject = activeCall.handle.localStream;
      }
      setCameraFacing(nextFacing);
    } catch {
      setScreenError('Only one camera is available on this device.');
    } finally {
      setSwitchingCamera(false);
    }
  };

  const stopScreenShare = async () => {
    if (!activeCall) return;
    const camTrack = activeCall.handle.localStream.getVideoTracks()[0] || null;
    await activeCall.handle.replaceVideoTrack(
      camTrack,
      camTrack ? activeCall.handle.localStream : undefined,
    );
    screenStreamRef.current?.getTracks().forEach((t) => t.stop());
    screenStreamRef.current = null;
    setScreenSharing(false);
    activeCall.handle.updateMediaState({ micMuted, camOff, screenSharing: false });
  };

  const toggleScreenShare = async () => {
    if (!activeCall) return;
    setScreenError('');
    if (screenSharing) {
      await stopScreenShare();
      return;
    }
    try {
      if (!navigator.mediaDevices?.getDisplayMedia) {
        setScreenError('Screen sharing is not supported in this browser.');
        return;
      }
      const displayStream = await navigator.mediaDevices.getDisplayMedia({ video: true });
      const screenTrack = displayStream.getVideoTracks()[0];
      if (!screenTrack) return;
      await activeCall.handle.replaceVideoTrack(screenTrack, displayStream);
      screenTrack.onended = () => {
        stopScreenShare();
      };
      screenStreamRef.current = displayStream;
      setScreenSharing(true);
      activeCall.handle.updateMediaState({ micMuted, camOff, screenSharing: true });
    } catch {
      setScreenError('Screen share permission was cancelled.');
    }
  };

  const handleManualIceRestart = async () => {
    if (!activeCall || restartingIce) return;
    setRestartingIce(true);
    try {
      await activeCall.handle.triggerIceRestartAll();
    } finally {
      window.setTimeout(() => setRestartingIce(false), 1500);
    }
  };

  const networkBadge = useMemo(() => {
    if (!activeCall) return null;
    const firstConnected = activeCall.remotePeers.find((p) => p.connectionState === 'connected');
    if (!firstConnected) {
      return activeCall.handle.rtcSummary.forceRelay
        ? 'TURN Relay'
        : activeCall.handle.rtcSummary.hasServerTurn || activeCall.handle.rtcSummary.hasCustomTurn
          ? 'TURN Ready'
          : 'P2P STUN';
    }
    const route = formatCandidateLabel(firstConnected.candidateType);
    const qual = getSignalQuality(
      firstConnected.rttMs,
      firstConnected.packetLossPct,
      firstConnected.connectionState,
    );
    return {
      text: firstConnected.rttMs !== null ? `${qual.label} · ${route} (${firstConnected.rttMs}ms)` : `${qual.label} · ${route}`,
      bars: qual.bars,
      colorClass: qual.colorClass,
    };
  }, [activeCall]);

  if (incomingSignal && !activeCall) {
    return (
      <div className="fixed inset-x-0 top-[max(1rem,env(safe-area-inset-top))] z-50 flex justify-center px-3 sm:px-4 cl-toast-slide">
        <div className="w-full max-w-md cl-surface-glass border border-[var(--cl-accent)]/45 rounded-3xl p-4 shadow-2xl space-y-3.5">
          <div className="flex items-center justify-between gap-2 text-[11px] font-medium cl-text-muted">
            <span className="flex items-center gap-1.5 cl-accent-text font-semibold">
              {incomingSignal.callType === 'video' ? (
                <Video className="w-3.5 h-3.5" />
              ) : (
                <Phone className="w-3.5 h-3.5" />
              )}
              <span>Incoming CipherLine {incomingSignal.callType} call</span>
            </span>
            <span className="flex items-center gap-1">
              <Lock className="w-3 h-3 cl-accent-text" />
              <span>Encrypted</span>
            </span>
          </div>

          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <div className="relative shrink-0">
                <span
                  aria-hidden="true"
                  className="absolute -inset-1 rounded-full border-2 border-[var(--cl-accent)]/50 animate-ping"
                />
                <Avatar
                  src={incomingSignal.callerAvatar}
                  name={incomingSignal.callerName}
                  size="lg"
                />
              </div>
              <div className="min-w-0">
                <p className="font-display text-base font-bold cl-text truncate">
                  {incomingSignal.callerName}
                </p>
                <p className="text-xs cl-text-muted truncate">{incomingSignal.chatTitle}</p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {onDeclineWithMessage && (
                <button
                  type="button"
                  onClick={() => setShowQuickReplyTray((v) => !v)}
                  aria-label="Reply with message"
                  title="Decline with quick message"
                  className={`min-h-[44px] min-w-[44px] rounded-full flex items-center justify-center border transition-colors ${
                    showQuickReplyTray
                      ? 'cl-accent-soft border-[var(--cl-accent)]/40'
                      : 'cl-surface-2 cl-border cl-text-muted hover:cl-text'
                  }`}
                >
                  <MessageSquare className="w-4 h-4" />
                </button>
              )}
              <button
                type="button"
                onClick={onDeclineIncoming}
                aria-label="Decline call"
                className="min-h-[46px] min-w-[46px] rounded-full bg-rose-600 hover:bg-rose-500 text-white flex items-center justify-center transition-colors shadow-lg"
              >
                <PhoneOff className="w-5 h-5" />
              </button>
              <button
                type="button"
                onClick={onAcceptIncoming}
                aria-label="Accept call"
                className="min-h-[46px] min-w-[46px] rounded-full cl-accent-bg flex items-center justify-center transition-colors shadow-lg"
              >
                {incomingSignal.callType === 'video' ? (
                  <Video className="w-5 h-5" />
                ) : (
                  <Phone className="w-5 h-5" />
                )}
              </button>
            </div>
          </div>

          {showQuickReplyTray && onDeclineWithMessage && (
            <div className="pt-2 border-t cl-border space-y-1.5">
              <p className="text-[11px] font-semibold cl-text-muted">
                Send encrypted reply &amp; decline
              </p>
              <div className="space-y-1">
                {CALL_QUICK_REPLIES.map((phrase) => (
                  <button
                    key={phrase}
                    type="button"
                    disabled={sendingQuickReply}
                    onClick={async () => {
                      setSendingQuickReply(true);
                      try {
                        await onDeclineWithMessage(phrase);
                        setShowQuickReplyTray(false);
                      } finally {
                        setSendingQuickReply(false);
                      }
                    }}
                    className="w-full min-h-[36px] px-3 py-1.5 rounded-xl cl-surface-2 border cl-border hover:border-[var(--cl-accent)]/45 text-left text-xs cl-text transition-colors"
                  >
                    {phrase}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  if (!activeCall) return null;

  const isVideo = activeCall.callType === 'video' || screenSharing || dynamicVideoActive;
  const remotePeers = activeCall.remotePeers;
  const anyReconnecting = remotePeers.some(
    (p) => p.connectionState === 'disconnected' || p.connectionState === 'failed',
  );
  const statusLabel =
    activeCall.status === 'declined'
      ? 'Call declined'
      : activeCall.status === 'ended'
        ? 'Call ended'
        : remotePeers.length === 0 && activeCall.status === 'ringing'
          ? 'Ringing...'
          : anyReconnecting
            ? 'Reconnecting...'
            : formatCallDuration(elapsedSec);

  const showMultiGrid = activeCall.isGroup || remotePeers.length > 1;
  const totalVisibleTiles = showMultiGrid ? remotePeers.length + 1 : Math.max(1, remotePeers.length);

  const gridColsClass =
    totalVisibleTiles <= 1
      ? 'grid-cols-1'
      : totalVisibleTiles === 2
        ? 'grid-cols-1 sm:grid-cols-2'
        : totalVisibleTiles <= 4
          ? 'grid-cols-2'
          : 'grid-cols-2 lg:grid-cols-3';

  // Minimized Floating Call Bar (browse chats while staying connected)
  if (isMinimized) {
    return (
      <div className="fixed bottom-[calc(76px+env(safe-area-inset-bottom))] md:bottom-5 right-3 sm:right-4 z-50 w-[min(350px,calc(100vw-1.5rem))] cl-surface-glass border border-[var(--cl-accent)]/40 rounded-2xl p-3 shadow-2xl flex items-center justify-between gap-2.5">
        {/* Keep remote audio streams mounted even while minimized */}
        <div className="hidden" aria-hidden="true">
          {remotePeers.map((p) => (
            <RemoteParticipantTile
              key={`mini-${p.uid}`}
              participant={p}
              isVideoCall={false}
              speakerMuted={speakerMuted}
            />
          ))}
        </div>

        <button
          type="button"
          onClick={() => setIsMinimized(false)}
          className="flex items-center gap-2.5 min-w-0 flex-1 text-left"
        >
          <Avatar
            src={activeCall.peerAvatar}
            name={activeCall.peerName}
            size="md"
            isGroup={activeCall.isGroup}
          />
          <div className="min-w-0">
            <p className="text-xs font-semibold cl-text truncate">{activeCall.peerName}</p>
            <p className="text-[11px] font-mono tabular-nums cl-accent-text font-semibold truncate">
              {statusLabel}
              {activeCall.isGroup ? ` · ${remotePeers.length + 1} in call` : ''}
            </p>
          </div>
        </button>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={toggleMic}
            aria-label={micMuted ? 'Unmute microphone' : 'Mute microphone'}
            className={`min-h-[38px] min-w-[38px] rounded-full flex items-center justify-center border transition-colors ${
              micMuted
                ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 border-transparent'
                : 'cl-surface-2 cl-text cl-border'
            }`}
          >
            {micMuted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={() => setIsMinimized(false)}
            aria-label="Expand call"
            className="min-h-[38px] min-w-[38px] rounded-full cl-surface-2 border cl-border cl-text hover:opacity-80 flex items-center justify-center"
          >
            <Maximize2 className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onEndActiveCall}
            aria-label="End or leave call"
            className="min-h-[38px] min-w-[38px] rounded-full bg-rose-600 hover:bg-rose-500 text-white flex items-center justify-center"
          >
            <PhoneOff className="w-4 h-4" />
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-50 bg-[#070A0E]/97 backdrop-blur-md flex flex-col justify-between p-3 pt-[max(0.85rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))] sm:p-6 text-slate-100">
      {/* Top Call Bar */}
      <div className="max-w-6xl w-full mx-auto flex items-center justify-between gap-3 relative">
        <button
          type="button"
          onClick={() => {
            setShowEncryptionPopover((v) => !v);
            setShowDiagnostics(false);
          }}
          className="flex items-center gap-2 text-xs text-emerald-400 hover:text-emerald-300 font-medium min-w-0 py-1.5 px-2.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] transition-colors"
        >
          <Lock className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate">
            End-to-end encrypted {activeCall.isGroup ? 'group' : ''} {isVideo ? 'video' : 'voice'}
          </span>
          {activeCall.isGroup && (
            <span className="hidden sm:inline-flex items-center gap-1 text-slate-300 font-mono tabular-nums">
              <span aria-hidden="true">·</span>
              <Users className="w-3.5 h-3.5" />
              <span>{remotePeers.length + 1}</span>
            </span>
          )}
        </button>

        {showEncryptionPopover && (
          <div className="absolute left-0 top-11 w-[min(320px,calc(100vw-1.5rem))] bg-[#101620] border border-white/15 rounded-2xl p-4 shadow-2xl z-30 space-y-2 text-xs">
            <div className="flex items-center gap-2 text-emerald-400 font-semibold">
              <Lock className="w-3.5 h-3.5 shrink-0" />
              <span>Your call is end-to-end encrypted</span>
            </div>
            <p className="text-slate-300 leading-relaxed">
              Media streams use WebRTC DTLS-SRTP encryption keys negotiated directly between
              call participants. Nobody else—not even CipherLine—can listen to or watch this call.
            </p>
            <p className="text-[11px] font-mono text-slate-400">
              Path: {activeCall.handle.rtcSummary.turnMode}
              {activeCall.handle.rtcSummary.forceRelay ? ' (IP Protected Relay)' : ''}
            </p>
          </div>
        )}

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              setShowDiagnostics((v) => !v);
              setShowEncryptionPopover(false);
            }}
            title="Network & TURN relay telemetry"
            className="min-h-[36px] px-2.5 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] text-xs font-mono tabular-nums text-slate-200 flex items-center gap-1.5 transition-colors"
          >
            {typeof networkBadge === 'string' || !networkBadge ? (
              <>
                <Activity className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                <span className="hidden sm:inline">{networkBadge}</span>
              </>
            ) : (
              <>
                <span className="flex items-end gap-[2px] h-3 shrink-0" aria-hidden="true">
                  {[1, 2, 3].map((b) => (
                    <span
                      key={b}
                      className={`w-[3px] rounded-sm ${
                        b <= networkBadge.bars
                          ? networkBadge.bars === 3
                            ? 'bg-emerald-400'
                            : networkBadge.bars === 2
                              ? 'bg-amber-300'
                              : 'bg-rose-400'
                          : 'bg-white/20'
                      }`}
                      style={{ height: `${b * 4}px` }}
                    />
                  ))}
                </span>
                <span className={`hidden sm:inline ${networkBadge.colorClass}`}>
                  {networkBadge.text}
                </span>
              </>
            )}
          </button>

          <span className="text-xs font-mono tabular-nums text-slate-200 px-1.5">
            {statusLabel}
          </span>

          <button
            type="button"
            onClick={() => setIsMinimized(true)}
            title="Minimize call to use chats"
            aria-label="Minimize call to chat"
            className="min-h-[38px] px-2.5 rounded-xl bg-white/[0.08] hover:bg-white/[0.15] text-slate-200 flex items-center gap-1.5 text-xs font-medium"
          >
            <MessageSquare className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Chat</span>
          </button>
        </div>

        {/* Network & TURN Diagnostics Popover */}
        {showDiagnostics && (
          <div className="absolute right-0 top-11 w-[min(340px,calc(100vw-1.5rem))] bg-[#101620] border border-white/15 rounded-2xl p-4 shadow-2xl z-30 space-y-3 text-xs">
            <div className="flex items-center justify-between border-b border-white/10 pb-2">
              <span className="font-display font-bold text-slate-100">
                WebRTC Network &amp; Relay
              </span>
              <button
                type="button"
                onClick={handleManualIceRestart}
                disabled={restartingIce}
                className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/15 text-emerald-300 font-medium flex items-center gap-1 disabled:opacity-50"
              >
                <RefreshCw className={`w-3 h-3 ${restartingIce ? 'animate-spin' : ''}`} />
                <span>Restart ICE</span>
              </button>
            </div>
            <div className="space-y-1 text-slate-300">
              <p>
                Relay mode:{' '}
                <span className="font-mono text-white">{activeCall.handle.rtcSummary.turnMode}</span>
                {activeCall.handle.rtcSummary.forceRelay ? ' · Forced relay' : ''}
              </p>
              <p>
                ICE servers configured:{' '}
                <span className="font-mono tabular-nums text-white">
                  {activeCall.handle.rtcSummary.iceServers.length}
                </span>
              </p>
            </div>
            {remotePeers.length === 0 ? (
              <p className="text-slate-400">Waiting for participants to connect...</p>
            ) : (
              <div className="space-y-2 border-t border-white/10 pt-2">
                {remotePeers.map((p) => (
                  <div key={p.uid} className="flex items-center justify-between gap-2">
                    <span className="truncate text-slate-200 font-medium">{p.displayName}</span>
                    <span className="font-mono tabular-nums text-[11px] text-slate-400 shrink-0">
                      {formatCandidateLabel(p.candidateType)}
                      {p.rttMs !== null ? ` · ${p.rttMs}ms` : ''}
                      {p.packetLossPct !== null && p.packetLossPct > 0
                        ? ` · ${p.packetLossPct}% loss`
                        : ''}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Main Media Stage */}
      <div className="flex-1 max-w-6xl w-full mx-auto my-3 relative rounded-3xl overflow-hidden bg-[#0D1219] border border-white/10 p-2 sm:p-3 flex flex-col min-h-0 shadow-2xl">
        {/* 1-Tap Reconnect Banner when a peer drops/fails */}
        {anyReconnecting && (
          <div className="mb-2 px-3.5 py-2 rounded-xl bg-amber-500/15 border border-amber-400/35 flex items-center justify-between gap-3 z-20">
            <span className="text-xs text-amber-100 font-medium truncate">
              Connection unstable — trying to re-establish media path
            </span>
            <button
              type="button"
              onClick={handleManualIceRestart}
              disabled={restartingIce}
              className="min-h-[30px] px-3 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-bold flex items-center gap-1.5 shrink-0 disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${restartingIce ? 'animate-spin' : ''}`} />
              <span>{restartingIce ? 'Reconnecting...' : 'Reconnect'}</span>
            </button>
          </div>
        )}

        {remotePeers.length === 0 ? (
          <div className="flex-1 flex flex-col items-center justify-center gap-5 p-6 text-center relative">
            <div
              className={`rounded-full p-1.5 transition-shadow ${
                isLocalSpeaking ? 'ring-2 ring-emerald-400 shadow-lg shadow-emerald-500/20' : ''
              }`}
            >
              <Avatar
                src={activeCall.peerAvatar}
                name={activeCall.peerName}
                size="xl"
                isGroup={activeCall.isGroup}
              />
            </div>
            <div className="space-y-1.5">
              <h3 className="font-display text-xl sm:text-2xl font-bold text-slate-100">
                {activeCall.peerName}
              </h3>
              <p className="text-sm text-slate-400">
                {activeCall.isGroup
                  ? 'Waiting for group members to join...'
                  : statusLabel}
              </p>
            </div>

            {isVideo && (
              <div className="absolute bottom-3 right-3 w-24 sm:w-44 aspect-[3/4] sm:aspect-video rounded-2xl overflow-hidden border border-white/20 bg-black shadow-2xl">
                <video
                  ref={localVideoRef}
                  autoPlay
                  muted
                  playsInline
                  className={`w-full h-full object-cover ${
                    screenSharing || cameraFacing !== 'user' ? '' : 'scale-x-[-1]'
                  }`}
                />
              </div>
            )}
          </div>
        ) : showMultiGrid ? (
          /* Multi-Party Adaptive Grid (2 to 6+ participants including You) */
          <div className={`flex-1 grid ${gridColsClass} gap-2 sm:gap-3 auto-rows-fr min-h-0`}>
            {remotePeers.map((participant) => (
              <RemoteParticipantTile
                key={participant.uid}
                participant={participant}
                isVideoCall={activeCall.callType === 'video'}
                speakerMuted={speakerMuted}
              />
            ))}

            {/* Local Self Tile inside Group Grid */}
            <div
              className={`relative rounded-2xl overflow-hidden bg-[#121822] border flex items-center justify-center min-h-[150px] h-full w-full shadow-lg transition-colors ${
                isLocalSpeaking ? 'border-emerald-400 ring-2 ring-emerald-400/35' : 'border-white/15'
              }`}
            >
              {isVideo && !camOff ? (
                <video
                  ref={localVideoRef}
                  autoPlay
                  muted
                  playsInline
                  className={`w-full h-full object-cover ${
                    screenSharing || cameraFacing !== 'user' ? '' : 'scale-x-[-1]'
                  }`}
                />
              ) : (
                <div className="flex flex-col items-center justify-center gap-2.5 p-4 text-center">
                  <Avatar src={activeCall.myAvatar} name={activeCall.myName} size="lg" />
                  <p className="text-xs text-slate-400">{camOff ? 'Camera off' : 'You'}</p>
                </div>
              )}
              <div className="absolute inset-x-0 bottom-0 p-2.5 sm:p-3 bg-gradient-to-t from-black/85 via-black/45 to-transparent flex items-center justify-between gap-2 pointer-events-none">
                <span className="text-xs font-semibold text-white truncate">
                  {activeCall.myName} (You)
                </span>
                <div className="flex items-center gap-1.5 shrink-0">
                  {screenSharing && (
                    <span className="text-[10px] font-medium text-emerald-300">Sharing</span>
                  )}
                  {micMuted ? (
                    <MicOff className="w-3.5 h-3.5 text-rose-400" />
                  ) : isLocalSpeaking ? (
                    <Volume2 className="w-3.5 h-3.5 text-emerald-400" />
                  ) : null}
                </div>
              </div>
            </div>
          </div>
        ) : pipSwapped && isVideo ? (
          /* 1-to-1 Swapped Stage: Local Main + Remote PiP */
          <div className="flex-1 relative min-h-0">
            <div className="relative rounded-2xl overflow-hidden bg-[#121822] border border-white/10 h-full w-full flex items-center justify-center shadow-lg">
              {!camOff || screenSharing ? (
                <video
                  ref={localVideoRef}
                  autoPlay
                  muted
                  playsInline
                  className={`w-full h-full object-cover ${
                    screenSharing || cameraFacing !== 'user' ? '' : 'scale-x-[-1]'
                  }`}
                />
              ) : (
                <div className="flex flex-col items-center gap-2">
                  <Avatar src={activeCall.myAvatar} name={activeCall.myName} size="lg" />
                  <span className="text-xs text-slate-400">Camera off</span>
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={() => setPipSwapped(false)}
              title="Tap to swap video views"
              aria-label="Swap main and picture-in-picture video"
              className="absolute bottom-3 right-3 sm:bottom-4 sm:right-4 w-28 sm:w-44 aspect-[3/4] sm:aspect-video rounded-2xl overflow-hidden border border-white/30 bg-black shadow-2xl cursor-pointer hover:border-emerald-400 transition-colors"
            >
              <RemoteParticipantTile
                participant={remotePeers[0]}
                isVideoCall={activeCall.callType === 'video'}
                speakerMuted={speakerMuted}
                compact
              />
            </button>
          </div>
        ) : (
          /* 1-to-1 Full Stage + Interactive Local PiP */
          <div className="flex-1 relative min-h-0">
            <RemoteParticipantTile
              participant={remotePeers[0]}
              isVideoCall={activeCall.callType === 'video'}
              speakerMuted={speakerMuted}
            />
            {isVideo && (
              <button
                type="button"
                onClick={() => setPipSwapped(true)}
                title="Tap to swap video views"
                aria-label="Swap main and picture-in-picture video"
                className={`absolute bottom-3 right-3 sm:bottom-4 sm:right-4 w-24 sm:w-44 aspect-[3/4] sm:aspect-video rounded-2xl overflow-hidden border bg-black shadow-2xl cursor-pointer transition-colors ${
                  isLocalSpeaking ? 'border-emerald-400 ring-2 ring-emerald-400/35' : 'border-white/25 hover:border-white/60'
                }`}
              >
                {!camOff || screenSharing ? (
                  <video
                    ref={localVideoRef}
                    autoPlay
                    muted
                    playsInline
                    className={`w-full h-full object-cover ${
                      screenSharing || cameraFacing !== 'user' ? '' : 'scale-x-[-1]'
                    }`}
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center bg-[#121822]">
                    <Avatar src={activeCall.myAvatar} name={activeCall.myName} size="sm" />
                  </div>
                )}
              </button>
            )}
          </div>
        )}

        {(activeCall.fallbackNotice || screenError) && (
          <div className="absolute top-3 left-4 right-4 max-w-md mx-auto px-3.5 py-2 rounded-xl bg-amber-500/20 border border-amber-500/35 text-xs text-amber-100 text-center z-20">
            {screenError || activeCall.fallbackNotice}
          </div>
        )}

        {callBurstEmoji && (
          <div
            key={callBurstEmoji.id}
            aria-hidden="true"
            className="pointer-events-none absolute bottom-6 left-1/2 -translate-x-1/2 z-30 flex items-center gap-2 px-4 py-2 rounded-2xl bg-black/55 border border-white/15 shadow-2xl cl-emoji-animated"
          >
            <span className="text-4xl leading-none">{callBurstEmoji.emoji}</span>
          </div>
        )}
      </div>

      {/* Bottom Call Controls */}
      <div className="max-w-xl w-full mx-auto flex flex-wrap items-center justify-center gap-3 sm:gap-4 pb-1 relative">
        {showCallReactions && (
          <div className="absolute bottom-full mb-3 left-1/2 -translate-x-1/2 flex items-center gap-1.5 px-2.5 py-1.5 rounded-2xl bg-[#101620] border border-white/15 shadow-2xl z-30">
            {CALL_REACTIONS.map((emoji) => (
              <button
                key={emoji}
                type="button"
                onClick={() => triggerCallReaction(emoji)}
                className="min-h-[40px] min-w-[40px] rounded-xl hover:bg-white/10 text-xl flex items-center justify-center active:scale-90 transition-transform"
              >
                {emoji}
              </button>
            ))}
          </div>
        )}
        <button
          type="button"
          onClick={toggleSpeaker}
          aria-label={speakerMuted ? 'Unmute speaker' : 'Mute speaker'}
          title={speakerMuted ? 'Speaker off' : 'Speaker on'}
          className={`min-h-[52px] min-w-[52px] rounded-full flex items-center justify-center border transition-colors ${
            speakerMuted
              ? 'bg-white text-slate-900 border-white'
              : 'bg-[#171E27] text-slate-100 border-white/10 hover:bg-[#1E2733]'
          }`}
        >
          {speakerMuted ? <VolumeX className="w-5 h-5" /> : <Volume2 className="w-5 h-5" />}
        </button>

        <button
          type="button"
          onClick={toggleMic}
          aria-label={micMuted ? 'Unmute microphone' : 'Mute microphone'}
          title={micMuted ? 'Unmute' : 'Mute'}
          className={`min-h-[52px] min-w-[52px] rounded-full flex items-center justify-center border transition-colors ${
            micMuted
              ? 'bg-white text-slate-900 border-white'
              : 'bg-[#171E27] text-slate-100 border-white/10 hover:bg-[#1E2733]'
          }`}
        >
          {micMuted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
        </button>

        {activeCall.callType === 'video' || dynamicVideoActive ? (
          <>
            <button
              type="button"
              onClick={toggleCam}
              aria-label={camOff ? 'Turn camera on' : 'Turn camera off'}
              title={camOff ? 'Turn camera on' : 'Turn camera off'}
              className={`min-h-[52px] min-w-[52px] rounded-full flex items-center justify-center border transition-colors ${
                camOff
                  ? 'bg-white text-slate-900 border-white'
                  : 'bg-[#171E27] text-slate-100 border-white/10 hover:bg-[#1E2733]'
              }`}
            >
              {camOff ? <VideoOff className="w-5 h-5" /> : <Video className="w-5 h-5" />}
            </button>
            {!camOff && !screenSharing && (
              <button
                type="button"
                onClick={handleSwitchCamera}
                disabled={switchingCamera}
                aria-label="Flip camera"
                title="Switch front/back camera"
                className="min-h-[52px] min-w-[52px] rounded-full bg-[#171E27] text-slate-100 border border-white/10 hover:bg-[#1E2733] disabled:opacity-50 flex items-center justify-center transition-colors"
              >
                <SwitchCamera className="w-5 h-5" />
              </button>
            )}
          </>
        ) : (
          <button
            type="button"
            onClick={handleUpgradeToVideo}
            disabled={upgradingToVideo}
            aria-label="Switch on video camera"
            title="Turn on camera (upgrade to video call)"
            className="min-h-[52px] min-w-[52px] rounded-full bg-[#171E27] text-slate-100 border border-white/10 hover:bg-[#1E2733] disabled:opacity-50 flex items-center justify-center transition-colors"
          >
            <Video className="w-5 h-5" />
          </button>
        )}

        <button
          type="button"
          onClick={toggleScreenShare}
          aria-label={screenSharing ? 'Stop screen share' : 'Share screen'}
          title={screenSharing ? 'Stop sharing' : 'Share screen'}
          className={`min-h-[52px] min-w-[52px] rounded-full flex items-center justify-center border transition-colors ${
            screenSharing
              ? 'cl-accent-bg border-transparent'
              : 'bg-[#171E27] text-slate-100 border-white/10 hover:bg-[#1E2733]'
          }`}
        >
          <MonitorUp className="w-5 h-5" />
        </button>

        <button
          type="button"
          onClick={() => setShowCallReactions((v) => !v)}
          aria-label="Send call reaction"
          title="React in call"
          className={`min-h-[52px] min-w-[52px] rounded-full flex items-center justify-center border transition-colors ${
            showCallReactions
              ? 'cl-accent-bg border-transparent'
              : 'bg-[#171E27] text-slate-100 border-white/10 hover:bg-[#1E2733]'
          }`}
        >
          <Smile className="w-5 h-5" />
        </button>

        <button
          type="button"
          onClick={onEndActiveCall}
          aria-label={activeCall.isGroup ? 'Leave call' : 'End call'}
          className="min-h-[52px] px-6 rounded-full bg-rose-600 hover:bg-rose-500 text-white flex items-center justify-center gap-2 font-semibold text-sm transition-colors shadow-lg"
        >
          <PhoneOff className="w-5 h-5" />
          <span>{activeCall.isGroup ? 'Leave' : 'End'}</span>
        </button>
      </div>
    </div>
  );
}
