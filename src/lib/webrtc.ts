import {
  collection,
  deleteDoc,
  doc,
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
import { auth, db, handleFirestoreError, OperationType } from './firebase';
import type {
  CallPeer,
  CallSession,
  CustomTurnSettings,
  PeerSignal,
  RemoteParticipantState,
  RtcConfigSummary,
} from './types';

const CUSTOM_TURN_STORAGE_KEY = 'cl_custom_turn_v1';

const FALLBACK_STUN_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
];

let ringtoneTimer: number | null = null;
let ringtoneCtx: AudioContext | null = null;
let dialToneTimer: number | null = null;
let dialToneCtx: AudioContext | null = null;

export function getCustomTurnSettings(): CustomTurnSettings {
  try {
    const raw = localStorage.getItem(CUSTOM_TURN_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<CustomTurnSettings>;
      return {
        enabled: Boolean(parsed.enabled),
        urls: typeof parsed.urls === 'string' ? parsed.urls : '',
        username: typeof parsed.username === 'string' ? parsed.username : '',
        credential: typeof parsed.credential === 'string' ? parsed.credential : '',
        forceRelay: Boolean(parsed.forceRelay),
      };
    }
  } catch {
    // Ignore corrupt local config
  }
  return {
    enabled: false,
    urls: '',
    username: '',
    credential: '',
    forceRelay: false,
  };
}

export function saveCustomTurnSettings(settings: CustomTurnSettings): void {
  localStorage.setItem(CUSTOM_TURN_STORAGE_KEY, JSON.stringify(settings));
}

export async function loadRtcConfiguration(): Promise<{
  rtcConfig: RTCConfiguration;
  summary: RtcConfigSummary;
}> {
  let serverIce: RTCIceServer[] = [...FALLBACK_STUN_SERVERS];
  let hasServerTurn = false;
  let turnMode: RtcConfigSummary['turnMode'] = 'stun-only';

  try {
    const token = auth.currentUser ? await auth.currentUser.getIdToken() : '';
    const res = await fetch('/api/rtc-config', {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (res.ok) {
      const data = (await res.json()) as {
        iceServers?: RTCIceServer[];
        hasServerTurn?: boolean;
        turnMode?: 'ephemeral-hmac' | 'static-env' | 'stun-only';
      };
      if (Array.isArray(data.iceServers) && data.iceServers.length > 0) {
        serverIce = data.iceServers;
      }
      hasServerTurn = Boolean(data.hasServerTurn);
      if (data.turnMode) turnMode = data.turnMode;
    }
  } catch {
    // Fall back gracefully to public Google STUN servers when offline/unreachable
  }

  const custom = getCustomTurnSettings();
  const customUrls = custom.urls
    .split(',')
    .map((u) => u.trim())
    .filter((u) => /^(turn|turns|stun|stuns):/i.test(u));
  const hasCustomTurn = custom.enabled && customUrls.length > 0;

  if (hasCustomTurn) {
    const entry: RTCIceServer = { urls: customUrls };
    if (custom.username.trim()) entry.username = custom.username.trim();
    if (custom.credential.trim()) entry.credential = custom.credential.trim();
    serverIce = [...serverIce, entry];
    if (!hasServerTurn) turnMode = 'custom-turn';
  }

  const anyTurnAvailable = hasServerTurn || hasCustomTurn;
  const forceRelay = Boolean(custom.forceRelay && anyTurnAvailable);

  return {
    rtcConfig: {
      iceServers: serverIce,
      iceTransportPolicy: forceRelay ? 'relay' : 'all',
      iceCandidatePoolSize: 4,
    },
    summary: {
      iceServers: serverIce,
      hasServerTurn,
      hasCustomTurn,
      forceRelay,
      turnMode,
    },
  };
}

export interface IceDiagnosticResult {
  gatherMs: number;
  hostCandidates: number;
  srflxCandidates: number;
  relayCandidates: number;
  publicIpDetected: string | null;
  turnMode: RtcConfigSummary['turnMode'];
  forceRelay: boolean;
  status: 'turn-ready' | 'p2p-stun-ready' | 'local-only' | 'failed';
  detail: string;
}

export async function testIceConnectivity(): Promise<IceDiagnosticResult> {
  const start = performance.now();
  const { rtcConfig, summary } = await loadRtcConfiguration();

  if (typeof RTCPeerConnection === 'undefined') {
    return {
      gatherMs: 0,
      hostCandidates: 0,
      srflxCandidates: 0,
      relayCandidates: 0,
      publicIpDetected: null,
      turnMode: summary.turnMode,
      forceRelay: summary.forceRelay,
      status: 'failed',
      detail: 'WebRTC RTCPeerConnection is unavailable in this browser.',
    };
  }

  const pc = new RTCPeerConnection(rtcConfig);
  let hostCandidates = 0;
  let srflxCandidates = 0;
  let relayCandidates = 0;
  let publicIpDetected: string | null = null;

  return new Promise<IceDiagnosticResult>((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      pc.close();
      const gatherMs = Math.round(performance.now() - start);
      const status: IceDiagnosticResult['status'] =
        relayCandidates > 0
          ? 'turn-ready'
          : srflxCandidates > 0
            ? 'p2p-stun-ready'
            : hostCandidates > 0
              ? 'local-only'
              : 'failed';

      const detail =
        status === 'turn-ready'
          ? 'TURN relay reachable — calls will connect even behind strict mobile/corporate firewalls.'
          : status === 'p2p-stun-ready'
            ? 'Public STUN reachable — P2P direct calls ready (no TURN relay server configured yet).'
            : status === 'local-only'
              ? 'Only local host candidates gathered — configure a TURN server for cross-network calls.'
              : 'Could not gather ICE candidates. Check firewall or network connection.';

      resolve({
        gatherMs,
        hostCandidates,
        srflxCandidates,
        relayCandidates,
        publicIpDetected,
        turnMode: summary.turnMode,
        forceRelay: summary.forceRelay,
        status,
        detail,
      });
    };

    const timer = window.setTimeout(finish, 4200);

    pc.onicecandidate = (ev) => {
      if (!ev.candidate) {
        clearTimeout(timer);
        finish();
        return;
      }
      const cand = ev.candidate;
      const type = cand.type;
      if (type === 'host') hostCandidates += 1;
      if (type === 'srflx') {
        srflxCandidates += 1;
        if (!publicIpDetected && cand.address) publicIpDetected = cand.address;
      }
      if (type === 'relay') relayCandidates += 1;
    };

    pc.onicegatheringstatechange = () => {
      if (pc.iceGatheringState === 'complete') {
        clearTimeout(timer);
        finish();
      }
    };

    try {
      pc.createDataChannel('ice-probe');
      pc.createOffer()
        .then((offer) => pc.setLocalDescription(offer))
        .catch(() => {
          clearTimeout(timer);
          finish();
        });
    } catch {
      clearTimeout(timer);
      finish();
    }
  });
}

export function startRingtone(): void {
  stopRingtone();
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    ringtoneCtx = new AudioCtx();
    const playTone = () => {
      if (!ringtoneCtx) return;
      const now = ringtoneCtx.currentTime;
      const osc1 = ringtoneCtx.createOscillator();
      const osc2 = ringtoneCtx.createOscillator();
      const gain = ringtoneCtx.createGain();
      osc1.type = 'sine';
      osc2.type = 'sine';
      osc1.frequency.setValueAtTime(440, now);
      osc2.frequency.setValueAtTime(554.37, now);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.exponentialRampToValueAtTime(0.06, now + 0.08);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.65);
      osc1.connect(gain);
      osc2.connect(gain);
      gain.connect(ringtoneCtx.destination);
      osc1.start(now);
      osc2.start(now);
      osc1.stop(now + 0.7);
      osc2.stop(now + 0.7);
    };
    playTone();
    ringtoneTimer = window.setInterval(playTone, 2200);
  } catch {
    // Ignore autoplay restriction errors
  }
}

export function stopRingtone(): void {
  if (ringtoneTimer !== null) {
    clearInterval(ringtoneTimer);
    ringtoneTimer = null;
  }
  if (ringtoneCtx) {
    ringtoneCtx.close().catch(() => {});
    ringtoneCtx = null;
  }
}

export function startDialTone(): void {
  stopDialTone();
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    dialToneCtx = new AudioCtx();
    const playRingback = () => {
      if (!dialToneCtx) return;
      const now = dialToneCtx.currentTime;
      const osc = dialToneCtx.createOscillator();
      const gain = dialToneCtx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(425, now);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.exponentialRampToValueAtTime(0.035, now + 0.05);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.85);
      osc.connect(gain);
      gain.connect(dialToneCtx.destination);
      osc.start(now);
      osc.stop(now + 0.9);
    };
    playRingback();
    dialToneTimer = window.setInterval(playRingback, 2800);
  } catch {
    // Ignore autoplay restriction errors
  }
}

export function stopDialTone(): void {
  if (dialToneTimer !== null) {
    clearInterval(dialToneTimer);
    dialToneTimer = null;
  }
  if (dialToneCtx) {
    dialToneCtx.close().catch(() => {});
    dialToneCtx = null;
  }
}

export function playNotificationChime(): void {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(659.25, now);
    osc.frequency.setValueAtTime(880, now + 0.08);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(0.04, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.24);
    window.setTimeout(() => ctx.close().catch(() => {}), 350);
  } catch {
    // Ignore autoplay restrictions
  }
}

export async function acquireLocalMedia(callType: 'voice' | 'video'): Promise<{
  stream: MediaStream;
  fallbackNotice: string | null;
}> {
  try {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new Error('Media devices API unavailable');
    }
    const audioConstraints: MediaTrackConstraints = {
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
    };
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: audioConstraints,
      video:
        callType === 'video'
          ? { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' }
          : false,
    });
    return { stream, fallbackNotice: null };
  } catch {
    if (callType === 'video') {
      try {
        const audioOnly = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
          video: false,
        });
        return {
          stream: audioOnly,
          fallbackNotice: 'Camera unavailable — connected with microphone audio only.',
        };
      } catch {
        // Fall through to silent synthetic stream
      }
    }
    try {
      const ctx = new AudioContext();
      const dest = ctx.createMediaStreamDestination();
      return {
        stream: dest.stream,
        fallbackNotice: 'Microphone/camera not detected — listen-only mode active.',
      };
    } catch {
      return {
        stream: new MediaStream(),
        fallbackNotice: 'Microphone/camera unavailable — signaling mode active.',
      };
    }
  }
}

export interface ActiveRtcHandle {
  callId: string;
  chatId: string;
  isGroup: boolean;
  localStream: MediaStream;
  rtcSummary: RtcConfigSummary;
  updateMediaState: (state: { micMuted: boolean; camOff: boolean; screenSharing: boolean }) => void;
  replaceVideoTrack: (track: MediaStreamTrack | null, streamForAdd?: MediaStream) => Promise<void>;
  triggerIceRestartAll: () => Promise<void>;
  leaveCall: (peerUidsToNotify: string[]) => Promise<void>;
  cleanup: () => void;
}

interface MeshPeerEntry {
  uid: string;
  meta: CallPeer;
  pc: RTCPeerConnection;
  remoteStream: MediaStream;
  makingOffer: boolean;
  ignoreOffer: boolean;
  pendingIce: RTCIceCandidateInit[];
  queue: Promise<void>;
  lastIceRestartAt: number;
  candidateType: RemoteParticipantState['candidateType'];
  rttMs: number | null;
  packetLossPct: number | null;
}

async function sendPeerSignal(params: {
  chatId: string;
  callId: string;
  fromUid: string;
  toUid: string;
  kind: PeerSignal['kind'];
  payload: unknown;
}): Promise<void> {
  const signalId = makeId('sig');
  try {
    await setDoc(doc(db, 'chats', params.chatId, 'calls', params.callId, 'peerSignals', signalId), {
      signalId,
      callId: params.callId,
      chatId: params.chatId,
      fromUid: params.fromUid,
      toUid: params.toUid,
      kind: params.kind,
      payloadJson: JSON.stringify(params.payload).slice(0, 24000),
      createdAt: serverTimestamp(),
    });
  } catch {
    // Non-fatal signal drop (peer may have just left)
  }
}

async function joinCallMeshSession(params: {
  chatId: string;
  callId: string;
  myUid: string;
  myName: string;
  myAvatar: string;
  isGroup: boolean;
  callType: 'voice' | 'video';
  onPeersChange: (peers: RemoteParticipantState[]) => void;
  onStatusChange: (status: CallSession['status']) => void;
}): Promise<{ handle: ActiveRtcHandle; fallbackNotice: string | null }> {
  const {
    chatId,
    callId,
    myUid,
    myName,
    myAvatar,
    isGroup,
    callType,
    onPeersChange,
    onStatusChange,
  } = params;

  const [{ stream: localStream, fallbackNotice }, { rtcConfig, summary: rtcSummary }] =
    await Promise.all([acquireLocalMedia(callType), loadRtcConfiguration()]);

  let activeVideoTrack: MediaStreamTrack | null = localStream.getVideoTracks()[0] || null;
  let activeVideoStream: MediaStream = localStream;
  let disposed = false;

  const myPeerRef = doc(db, 'chats', chatId, 'calls', callId, 'peers', myUid);
  const myInitialState = {
    uid: myUid,
    callId,
    chatId,
    displayName: (myName || 'Member').slice(0, 80),
    avatarUrl: (myAvatar || '').slice(0, 150000),
    micMuted: false,
    camOff: false,
    screenSharing: false,
    state: 'connected' as const,
  };

  try {
    const existingPeerSnap = await getDoc(myPeerRef);
    if (existingPeerSnap.exists()) {
      await updateDoc(myPeerRef, {
        ...myInitialState,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(myPeerRef, {
        ...myInitialState,
        joinedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `chats/${chatId}/calls/${callId}/peers/${myUid}`);
  }

  const peerMap = new Map<string, MeshPeerEntry>();
  const unsubs: Unsubscribe[] = [];
  const seenSignals = new Set<string>();
  const activeRemoteMetas = new Map<string, CallPeer>();

  const emitPeers = () => {
    if (disposed) return;
    const list: RemoteParticipantState[] = [];
    for (const [uid, meta] of activeRemoteMetas.entries()) {
      const entry = peerMap.get(uid);
      list.push({
        uid,
        displayName: meta.displayName,
        avatarUrl: meta.avatarUrl,
        micMuted: meta.micMuted,
        camOff: meta.camOff,
        screenSharing: meta.screenSharing,
        stream: entry?.remoteStream || null,
        connectionState: entry?.pc.connectionState || 'connecting',
        candidateType: entry?.candidateType || 'unknown',
        rttMs: entry?.rttMs ?? null,
        packetLossPct: entry?.packetLossPct ?? null,
      });
    }
    onPeersChange(list);
  };

  const enqueuePeerTask = (entry: MeshPeerEntry, task: () => Promise<void>) => {
    entry.queue = entry.queue.then(task).catch(() => {});
  };

  const getOrCreatePeerEntry = (remoteMeta: CallPeer): MeshPeerEntry => {
    const existing = peerMap.get(remoteMeta.uid);
    if (existing) {
      existing.meta = remoteMeta;
      return existing;
    }

    const remoteUid = remoteMeta.uid;
    const polite = myUid > remoteUid;
    const pc = new RTCPeerConnection(rtcConfig);
    const remoteStream = new MediaStream();

    const entry: MeshPeerEntry = {
      uid: remoteUid,
      meta: remoteMeta,
      pc,
      remoteStream,
      makingOffer: false,
      ignoreOffer: false,
      pendingIce: [],
      queue: Promise.resolve(),
      lastIceRestartAt: 0,
      candidateType: 'unknown',
      rttMs: null,
      packetLossPct: null,
    };

    // Attach local audio + current video track (camera or screen share)
    localStream.getAudioTracks().forEach((track) => pc.addTrack(track, localStream));
    if (activeVideoTrack) {
      pc.addTrack(activeVideoTrack, activeVideoStream);
    }

    pc.ontrack = (event) => {
      const incomingTracks = event.streams[0]?.getTracks() || [event.track];
      incomingTracks.forEach((t) => {
        if (!remoteStream.getTracks().some((existingTrack) => existingTrack.id === t.id)) {
          remoteStream.addTrack(t);
        }
      });
      emitPeers();
    };

    pc.onicecandidate = (event) => {
      if (!event.candidate || disposed) return;
      sendPeerSignal({
        chatId,
        callId,
        fromUid: myUid,
        toUid: remoteUid,
        kind: 'ice',
        payload: event.candidate.toJSON(),
      });
    };

    pc.onconnectionstatechange = () => {
      emitPeers();
      if (pc.connectionState === 'failed') {
        attemptIceRestart(entry);
      }
    };

    pc.oniceconnectionstatechange = () => {
      if (pc.iceConnectionState === 'disconnected' || pc.iceConnectionState === 'failed') {
        attemptIceRestart(entry);
      }
    };

    pc.onnegotiationneeded = () => {
      if (disposed) return;
      enqueuePeerTask(entry, async () => {
        if (disposed || pc.signalingState === 'closed') return;
        // Initial connection offer is deterministically initiated by the impolite peer (myUid < remoteUid)
        // Subsequent renegotiations (e.g. toggling screen share on a voice call) also run cleanly via Perfect Negotiation
        const isInitialUnnegotiated = !pc.currentRemoteDescription && polite;
        if (isInitialUnnegotiated) return;
        try {
          entry.makingOffer = true;
          await pc.setLocalDescription();
          if (pc.localDescription) {
            await sendPeerSignal({
              chatId,
              callId,
              fromUid: myUid,
              toUid: remoteUid,
              kind: 'offer',
              payload: pc.localDescription.toJSON(),
            });
          }
        } finally {
          entry.makingOffer = false;
        }
      });
    };

    peerMap.set(remoteUid, entry);

    // Trigger initial offer from the impolite peer (myUid < remoteUid)
    if (!polite) {
      enqueuePeerTask(entry, async () => {
        if (disposed || pc.signalingState === 'closed') return;
        try {
          entry.makingOffer = true;
          const offer = await pc.createOffer();
          await pc.setLocalDescription(offer);
          await sendPeerSignal({
            chatId,
            callId,
            fromUid: myUid,
            toUid: remoteUid,
            kind: 'offer',
            payload: offer,
          });
        } finally {
          entry.makingOffer = false;
        }
      });
    }

    return entry;
  };

  const attemptIceRestart = (entry: MeshPeerEntry) => {
    if (disposed || entry.pc.signalingState === 'closed') return;
    const polite = myUid > entry.uid;
    if (polite) return; // Let deterministic initiator restart ICE cleanly
    const now = Date.now();
    if (now - entry.lastIceRestartAt < 6000) return;
    entry.lastIceRestartAt = now;

    enqueuePeerTask(entry, async () => {
      if (disposed || entry.pc.signalingState === 'closed') return;
      try {
        entry.makingOffer = true;
        const offer = await entry.pc.createOffer({ iceRestart: true });
        await entry.pc.setLocalDescription(offer);
        await sendPeerSignal({
          chatId,
          callId,
          fromUid: myUid,
          toUid: entry.uid,
          kind: 'offer',
          payload: offer,
        });
      } finally {
        entry.makingOffer = false;
      }
    });
  };

  // Subscribe to CallSession status
  const callDocPath = `chats/${chatId}/calls/${callId}`;
  const unsubCall = onSnapshot(
    doc(db, 'chats', chatId, 'calls', callId),
    (snap) => {
      if (!snap.exists()) return;
      const data = snap.data() as CallSession;
      onStatusChange(data.status);
    },
    (err) => handleFirestoreError(err, OperationType.GET, callDocPath),
  );
  unsubs.push(unsubCall);

  // Subscribe to active participants in call room
  const unsubPeers = onSnapshot(
    query(collection(db, 'chats', chatId, 'calls', callId, 'peers'), limit(20)),
    (snap) => {
      if (disposed) return;
      const peers = snap.docs.map((d) => d.data() as CallPeer);
      const nextActive = new Map<string, CallPeer>();

      for (const p of peers) {
        if (p.uid === myUid) continue;
        if (p.state === 'left') {
          const oldEntry = peerMap.get(p.uid);
          if (oldEntry) {
            oldEntry.pc.close();
            peerMap.delete(p.uid);
          }
          continue;
        }
        nextActive.set(p.uid, p);
        getOrCreatePeerEntry(p);
      }

      // Close any peer connections that disappeared completely
      for (const [uid, entry] of peerMap.entries()) {
        if (!nextActive.has(uid)) {
          entry.pc.close();
          peerMap.delete(uid);
        }
      }

      activeRemoteMetas.clear();
      nextActive.forEach((v, k) => activeRemoteMetas.set(k, v));
      emitPeers();
    },
    (err) => handleFirestoreError(err, OperationType.LIST, `${callDocPath}/peers`),
  );
  unsubs.push(unsubPeers);

  // Subscribe to directed signals addressed to me
  const unsubSignals = onSnapshot(
    query(
      collection(db, 'chats', chatId, 'calls', callId, 'peerSignals'),
      where('toUid', '==', myUid),
      limit(200),
    ),
    (snap) => {
      if (disposed) return;
      for (const change of snap.docChanges()) {
        if (change.type !== 'added') continue;
        const sig = change.doc.data() as PeerSignal;
        if (seenSignals.has(sig.signalId)) continue;
        seenSignals.add(sig.signalId);

        const placeholderMeta: CallPeer = activeRemoteMetas.get(sig.fromUid) || {
          uid: sig.fromUid,
          callId,
          chatId,
          displayName: 'Participant',
          avatarUrl: '',
          micMuted: false,
          camOff: false,
          screenSharing: false,
          state: 'connected',
          joinedAt: null,
          updatedAt: null,
        };
        const entry = getOrCreatePeerEntry(placeholderMeta);
        const polite = myUid > sig.fromUid;

        enqueuePeerTask(entry, async () => {
          if (disposed || entry.pc.signalingState === 'closed') return;
          try {
            const payload = JSON.parse(sig.payloadJson);
            if (sig.kind === 'offer') {
              const desc = new RTCSessionDescription(payload as RTCSessionDescriptionInit);
              const offerCollision =
                entry.makingOffer || entry.pc.signalingState !== 'stable';
              entry.ignoreOffer = !polite && offerCollision;
              if (entry.ignoreOffer) return;

              if (offerCollision && polite) {
                await Promise.all([
                  entry.pc.setLocalDescription({ type: 'rollback' }),
                  entry.pc.setRemoteDescription(desc),
                ]);
              } else {
                await entry.pc.setRemoteDescription(desc);
              }

              const answer = await entry.pc.createAnswer();
              await entry.pc.setLocalDescription(answer);
              await sendPeerSignal({
                chatId,
                callId,
                fromUid: myUid,
                toUid: sig.fromUid,
                kind: 'answer',
                payload: answer,
              });

              for (const cand of entry.pendingIce) {
                await entry.pc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => {});
              }
              entry.pendingIce = [];
            } else if (sig.kind === 'answer') {
              if (entry.pc.signalingState === 'have-local-offer') {
                await entry.pc.setRemoteDescription(
                  new RTCSessionDescription(payload as RTCSessionDescriptionInit),
                );
                for (const cand of entry.pendingIce) {
                  await entry.pc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => {});
                }
                entry.pendingIce = [];
              }
            } else if (sig.kind === 'ice') {
              const cand = payload as RTCIceCandidateInit;
              if (entry.pc.remoteDescription) {
                await entry.pc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => {});
              } else {
                entry.pendingIce.push(cand);
              }
            }
          } catch {
            // Ignore malformed or stale signal
          } finally {
            deleteDoc(change.doc.ref).catch(() => {});
          }
        });
      }
    },
    (err) => handleFirestoreError(err, OperationType.LIST, `${callDocPath}/peerSignals`),
  );
  unsubs.push(unsubSignals);

  // Poll live getStats() every 2.5s for latency & P2P/TURN candidate telemetry
  const statsInterval = window.setInterval(async () => {
    if (disposed || peerMap.size === 0) return;
    let changed = false;
    for (const entry of peerMap.values()) {
      if (entry.pc.connectionState !== 'connected') continue;
      try {
        const stats = await entry.pc.getStats();
        let activePairId = '';
        let nominatedPair: Record<string, unknown> | null = null;
        let packetsLost = 0;
        let packetsReceived = 0;
        const localCandidates = new Map<string, Record<string, unknown>>();

        stats.forEach((report) => {
          const rec = report as unknown as Record<string, unknown>;
          if (rec.type === 'transport' && typeof rec.selectedCandidatePairId === 'string') {
            activePairId = rec.selectedCandidatePairId;
          }
          if (rec.type === 'local-candidate') {
            localCandidates.set(String(rec.id), rec);
          }
          if (rec.type === 'candidate-pair') {
            if (
              rec.id === activePairId ||
              (rec.nominated === true && rec.state === 'succeeded')
            ) {
              nominatedPair = rec;
            }
          }
          if (rec.type === 'inbound-rtp' && rec.kind === 'audio') {
            packetsLost += Number(rec.packetsLost || 0);
            packetsReceived += Number(rec.packetsReceived || 0);
          }
        });

        if (nominatedPair) {
          const rttSec = Number((nominatedPair as Record<string, unknown>).currentRoundTripTime);
          const nextRtt = Number.isFinite(rttSec) ? Math.round(rttSec * 1000) : null;
          const localCandId = String((nominatedPair as Record<string, unknown>).localCandidateId || '');
          const localCand = localCandidates.get(localCandId);
          const rawType = String(localCand?.candidateType || 'unknown');
          const nextCandType: RemoteParticipantState['candidateType'] =
            rawType === 'host' ||
            rawType === 'srflx' ||
            rawType === 'prflx' ||
            rawType === 'relay'
              ? rawType
              : 'unknown';

          const totalPkts = packetsLost + packetsReceived;
          const nextLoss =
            totalPkts > 20 ? Number(((packetsLost / totalPkts) * 100).toFixed(1)) : 0;

          if (
            entry.rttMs !== nextRtt ||
            entry.candidateType !== nextCandType ||
            entry.packetLossPct !== nextLoss
          ) {
            entry.rttMs = nextRtt;
            entry.candidateType = nextCandType;
            entry.packetLossPct = nextLoss;
            changed = true;
          }
        }
      } catch {
        // Ignore transient stats read error
      }
    }
    if (changed) emitPeers();
  }, 2500);

  const updateMediaState = (state: {
    micMuted: boolean;
    camOff: boolean;
    screenSharing: boolean;
  }) => {
    if (disposed) return;
    updateDoc(myPeerRef, {
      micMuted: state.micMuted,
      camOff: state.camOff,
      screenSharing: state.screenSharing,
      updatedAt: serverTimestamp(),
    }).catch(() => {});
  };

  const replaceVideoTrack = async (
    track: MediaStreamTrack | null,
    streamForAdd?: MediaStream,
  ): Promise<void> => {
    activeVideoTrack = track;
    if (streamForAdd) activeVideoStream = streamForAdd;
    else if (!track) activeVideoStream = localStream;

    for (const entry of peerMap.values()) {
      const videoSender = entry.pc
        .getSenders()
        .find((s) => s.track?.kind === 'video');
      if (videoSender) {
        await videoSender.replaceTrack(track).catch(() => {});
      } else if (track) {
        entry.pc.addTrack(track, activeVideoStream);
      }
    }
  };

  const triggerIceRestartAll = async (): Promise<void> => {
    for (const entry of peerMap.values()) {
      entry.lastIceRestartAt = 0;
      attemptIceRestart(entry);
    }
  };

  const leaveCall = async (peerUidsToNotify: string[]): Promise<void> => {
    try {
      await updateDoc(myPeerRef, {
        state: 'left',
        updatedAt: serverTimestamp(),
      });
    } catch {
      // Ignore if peer doc already removed
    }

    let shouldEndRoom = !isGroup;
    if (isGroup) {
      try {
        const snap = await getDocs(
          query(collection(db, 'chats', chatId, 'calls', callId, 'peers'), limit(20)),
        );
        const remaining = snap.docs
          .map((d) => d.data() as CallPeer)
          .filter((p) => p.uid !== myUid && p.state !== 'left');
        shouldEndRoom = remaining.length === 0;
      } catch {
        shouldEndRoom = false;
      }
    }

    if (shouldEndRoom) {
      await updateCallStatus(chatId, callId, 'ended', [...peerUidsToNotify, myUid]);
    } else {
      try {
        await updateDoc(doc(db, 'users', myUid, 'callSignals', callId), {
          status: 'ended',
          updatedAt: serverTimestamp(),
        });
      } catch {
        // Ignore if user joined via banner without signal doc
      }
    }
  };

  const cleanup = () => {
    if (disposed) return;
    disposed = true;
    stopDialTone();
    clearInterval(statsInterval);
    unsubs.forEach((u) => u());
    localStream.getTracks().forEach((t) => t.stop());
    for (const entry of peerMap.values()) {
      entry.pc.close();
    }
    peerMap.clear();
  };

  return {
    handle: {
      callId,
      chatId,
      isGroup,
      localStream,
      rtcSummary,
      updateMediaState,
      replaceVideoTrack,
      triggerIceRestartAll,
      leaveCall,
      cleanup,
    },
    fallbackNotice,
  };
}

export async function startOutgoingRtcCall(params: {
  chatId: string;
  chatTitle: string;
  callerId: string;
  callerName: string;
  callerAvatar: string;
  peerUids: string[];
  isGroup: boolean;
  callType: 'voice' | 'video';
  onPeersChange: (peers: RemoteParticipantState[]) => void;
  onStatusChange: (status: CallSession['status']) => void;
}): Promise<{ handle: ActiveRtcHandle; fallbackNotice: string | null }> {
  const {
    chatId,
    chatTitle,
    callerId,
    callerName,
    callerAvatar,
    peerUids,
    isGroup,
    callType,
    onPeersChange,
    onStatusChange,
  } = params;

  const callId = makeId('call');
  const callDocPath = `chats/${chatId}/calls/${callId}`;

  try {
    await setDoc(doc(db, 'chats', chatId, 'calls', callId), {
      callId,
      chatId,
      callerId,
      callerName: callerName.slice(0, 80),
      callType,
      status: 'ringing',
      offerSdp: 'mesh-v2',
      answerSdp: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, callDocPath);
  }

  for (const peerUid of peerUids) {
    if (peerUid === callerId) continue;
    try {
      await setDoc(doc(db, 'users', peerUid, 'callSignals', callId), {
        callId,
        chatId,
        calleeId: peerUid,
        callerId,
        callerName: callerName.slice(0, 80),
        callerAvatar: callerAvatar.slice(0, 150000),
        chatTitle: chatTitle.slice(0, 100),
        callType,
        status: 'ringing',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch {
      // Non-fatal if signal write skipped
    }
  }

  return joinCallMeshSession({
    chatId,
    callId,
    myUid: callerId,
    myName: callerName,
    myAvatar: callerAvatar,
    isGroup,
    callType,
    onPeersChange,
    onStatusChange,
  });
}

export async function answerOrJoinRtcCall(params: {
  chatId: string;
  callId: string;
  myUid: string;
  myName: string;
  myAvatar: string;
  isGroup: boolean;
  callType: 'voice' | 'video';
  onPeersChange: (peers: RemoteParticipantState[]) => void;
  onStatusChange: (status: CallSession['status']) => void;
}): Promise<{ handle: ActiveRtcHandle; fallbackNotice: string | null }> {
  const { chatId, callId, myUid, myName, myAvatar, isGroup, callType, onPeersChange, onStatusChange } =
    params;

  const callRef = doc(db, 'chats', chatId, 'calls', callId);
  const callSnap = await getDoc(callRef);
  if (!callSnap.exists()) {
    throw new Error('Call session no longer exists.');
  }
  const callData = callSnap.data() as CallSession;
  if (callData.status === 'ended' || callData.status === 'declined') {
    throw new Error('This call has already ended.');
  }

  try {
    if (callData.status === 'ringing') {
      await updateDoc(callRef, {
        status: 'active',
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `chats/${chatId}/calls/${callId}`);
  }

  try {
    const signalRef = doc(db, 'users', myUid, 'callSignals', callId);
    const sigSnap = await getDoc(signalRef);
    if (sigSnap.exists()) {
      await updateDoc(signalRef, {
        status: 'accepted',
        updatedAt: serverTimestamp(),
      });
    }
  } catch {
    // User may be joining directly from group banner
  }

  return joinCallMeshSession({
    chatId,
    callId,
    myUid,
    myName,
    myAvatar,
    isGroup,
    callType,
    onPeersChange,
    onStatusChange,
  });
}

export async function updateCallStatus(
  chatId: string,
  callId: string,
  status: 'ended' | 'declined',
  peerUids: string[],
): Promise<void> {
  try {
    const callRef = doc(db, 'chats', chatId, 'calls', callId);
    const snap = await getDoc(callRef);
    if (snap.exists()) {
      const current = snap.data() as CallSession;
      if (current.status === 'ringing' || current.status === 'active') {
        await updateDoc(callRef, {
          status,
          updatedAt: serverTimestamp(),
        });
      }
    }
  } catch {
    // Call may already be ended
  }

  for (const uid of peerUids) {
    if (!uid) continue;
    try {
      await updateDoc(doc(db, 'users', uid, 'callSignals', callId), {
        status,
        updatedAt: serverTimestamp(),
      });
    } catch {
      // Ignore if signal doc doesn't exist
    }
  }
}
