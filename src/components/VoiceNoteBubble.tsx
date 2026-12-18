import { useEffect, useRef, useState } from 'react';
import { Download, Mic, Pause, Play } from 'lucide-react';

interface VoiceNoteBubbleProps {
  messageId: string;
  src: string;
  durationMs?: number;
  loading?: boolean;
  onRequestLoad: () => Promise<string | null>;
}

const WAVE_BARS = [35, 65, 45, 85, 55, 95, 70, 40, 80, 60, 90, 50, 75, 45, 85, 65, 50, 70, 40, 60];

function formatSec(sec: number): string {
  const safe = Math.max(0, Math.floor(sec));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function VoiceNoteBubble({
  messageId,
  src,
  durationMs,
  loading,
  onRequestLoad,
}: VoiceNoteBubbleProps) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [resolvedSrc, setResolvedSrc] = useState(src);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState((durationMs || 0) / 1000);
  const [speed, setSpeed] = useState<1 | 1.5 | 2>(1);
  const [pendingAutoPlay, setPendingAutoPlay] = useState(false);

  useEffect(() => {
    if (src) setResolvedSrc(src);
  }, [src]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.playbackRate = speed;
  }, [speed]);

  useEffect(() => {
    const handleOtherPlay = (ev: Event) => {
      const detail = (ev as CustomEvent<string>).detail;
      if (detail !== messageId && audioRef.current && !audioRef.current.paused) {
        audioRef.current.pause();
        setPlaying(false);
      }
    };
    window.addEventListener('cipherline-voice-play', handleOtherPlay);
    return () => window.removeEventListener('cipherline-voice-play', handleOtherPlay);
  }, [messageId]);

  const startPlayback = async () => {
    let activeUrl = resolvedSrc;
    if (!activeUrl) {
      setPendingAutoPlay(true);
      const loaded = await onRequestLoad();
      if (!loaded) {
        setPendingAutoPlay(false);
        return;
      }
      activeUrl = loaded;
      setResolvedSrc(loaded);
    }

    const audio = audioRef.current;
    if (!audio) return;
    window.dispatchEvent(new CustomEvent('cipherline-voice-play', { detail: messageId }));
    audio.playbackRate = speed;
    try {
      await audio.play();
      setPlaying(true);
    } catch {
      setPlaying(false);
    }
  };

  useEffect(() => {
    if (!pendingAutoPlay || !resolvedSrc || !audioRef.current) return;
    setPendingAutoPlay(false);
    window.dispatchEvent(new CustomEvent('cipherline-voice-play', { detail: messageId }));
    audioRef.current.playbackRate = speed;
    audioRef.current
      .play()
      .then(() => setPlaying(true))
      .catch(() => setPlaying(false));
  }, [pendingAutoPlay, resolvedSrc, messageId, speed]);

  const startPlaybackRef = useRef(startPlayback);
  startPlaybackRef.current = startPlayback;

  useEffect(() => {
    const handleTriggerPlay = (ev: Event) => {
      const targetId = (ev as CustomEvent<string>).detail;
      if (targetId === messageId) {
        startPlaybackRef.current();
      }
    };
    window.addEventListener('cipherline-voice-trigger-play', handleTriggerPlay);
    return () => window.removeEventListener('cipherline-voice-trigger-play', handleTriggerPlay);
  }, [messageId]);

  const togglePlay = async (e: React.MouseEvent) => {
    e.stopPropagation();
    const audio = audioRef.current;
    if (playing && audio) {
      audio.pause();
      setPlaying(false);
      return;
    }
    await startPlayback();
  };

  const cycleSpeed = (e: React.MouseEvent) => {
    e.stopPropagation();
    setSpeed((prev) => (prev === 1 ? 1.5 : prev === 1.5 ? 2 : 1));
  };

  const pct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

  return (
    <div className="flex items-center gap-2.5 min-w-[205px] sm:min-w-[250px] py-0.5">
      {resolvedSrc && (
        <audio
          ref={audioRef}
          src={resolvedSrc}
          preload="metadata"
          onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
          onLoadedMetadata={(e) => {
            if (isFinite(e.currentTarget.duration) && e.currentTarget.duration > 0) {
              setDuration(e.currentTarget.duration);
            }
          }}
          onEnded={() => {
            setPlaying(false);
            setCurrentTime(0);
            window.dispatchEvent(new CustomEvent('cipherline-voice-ended', { detail: messageId }));
          }}
        />
      )}

      <button
        type="button"
        onClick={togglePlay}
        aria-label={playing ? 'Pause voice message' : 'Play voice message'}
        className="w-10 h-10 rounded-full cl-accent-bg flex items-center justify-center shrink-0 transition-transform active:scale-95"
      >
        {loading ? (
          <Download className="w-4 h-4 animate-bounce" />
        ) : playing ? (
          <Pause className="w-4 h-4 fill-current" />
        ) : (
          <Play className="w-4 h-4 fill-current ml-0.5" />
        )}
      </button>

      <div className="flex-1 min-w-0 space-y-1.5">
        <div
          className="flex items-center gap-[3px] h-6 cursor-pointer"
          onClick={(e) => {
            e.stopPropagation();
            const audio = audioRef.current;
            if (!audio || !duration) return;
            const rect = e.currentTarget.getBoundingClientRect();
            const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
            audio.currentTime = ratio * duration;
            setCurrentTime(audio.currentTime);
          }}
        >
          {WAVE_BARS.map((h, i) => {
            const barPct = ((i + 1) / WAVE_BARS.length) * 100;
            const active = barPct <= pct;
            return (
              <span
                key={i}
                className={`flex-1 rounded-full transition-colors ${
                  active ? 'bg-emerald-500 dark:bg-emerald-400' : 'bg-slate-400/35 dark:bg-white/25'
                }`}
                style={{ height: `${Math.max(22, h)}%` }}
              />
            );
          })}
        </div>

        <div className="flex items-center justify-between text-[10px] font-mono tabular-nums opacity-80">
          <span>
            {playing ? `${formatSec(currentTime)} / ${formatSec(duration)}` : formatSec(duration)}
          </span>
          <button
            type="button"
            onClick={cycleSpeed}
            aria-label={`Change playback speed, currently ${speed}x`}
            title="Tap to cycle speed (1x, 1.5x, 2x)"
            className="min-h-[22px] px-2 py-0.5 rounded-md bg-black/10 dark:bg-white/10 hover:opacity-80 font-semibold transition-opacity"
          >
            {speed}x
          </button>
        </div>
      </div>

      <Mic className="w-3.5 h-3.5 cl-accent-text shrink-0" />
    </div>
  );
}
